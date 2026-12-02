import crypto from 'node:crypto';
import type http from 'node:http';
import { WORLD_IDS, type MultiplayerMode, type WorldId } from '@bastion/shared';
import { WebSocket, WebSocketServer } from 'ws';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';

const VALID_WORLD_SET = new Set<string>(WORLD_IDS);

export interface MultiplayerGateway {
  wss: WebSocketServer;
  close: () => Promise<void>;
}

export function attachMultiplayerGateway(
  httpServer: http.Server,
  roomManager: MultiplayerRoomManager,
): MultiplayerGateway {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const clientSockets = new Map<string, WebSocket>();
  const aliveFlags = new WeakMap<WebSocket, boolean>();

  const sendToSocket = (ws: WebSocket, msg: Record<string, unknown>): void => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  const broadcastToRoom = (
    roomCode: string,
    msg: Record<string, unknown>,
    excludePlayerId?: string,
  ): void => {
    const room = roomManager.getRoom(roomCode);
    if (!room) return;
    const raw = JSON.stringify(msg);
    for (const p of room.players) {
      if (excludePlayerId && p.id === excludePlayerId) continue;
      const sock = clientSockets.get(p.id);
      if (sock && sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
      }
    }
  };

  // Heartbeat to prune dead TCP/WS connections cleanly
  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (aliveFlags.get(ws) === false) {
        ws.terminate();
        continue;
      }
      aliveFlags.set(ws, false);
      ws.ping();
    }
  }, 30_000);
  heartbeatInterval.unref();

  wss.on('connection', (ws: WebSocket) => {
    const playerId = `op_${crypto.randomBytes(6).toString('hex')}`;
    clientSockets.set(playerId, ws);
    aliveFlags.set(ws, true);

    ws.on('pong', () => {
      aliveFlags.set(ws, true);
    });

    sendToSocket(ws, {
      type: 'welcome',
      playerId,
      rooms: roomManager.listPublicRooms(),
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(rawData)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'list_rooms') {
        sendToSocket(ws, { type: 'rooms_list', rooms: roomManager.listPublicRooms() });
        return;
      }

      if (type === 'create_room') {
        const mode: MultiplayerMode = msg.mode === 'pvp' ? 'pvp' : 'coop';
        const rawWorld = typeof msg.worldId === 'string' ? msg.worldId : 'bastion_courtyard';
        const worldId: WorldId = VALID_WORLD_SET.has(rawWorld)
          ? (rawWorld as WorldId)
          : 'bastion_courtyard';
        const operatorId = typeof msg.operatorId === 'string' ? msg.operatorId : 'vanguard';
        const weaponId = typeof msg.weaponId === 'string' ? msg.weaponId : 'm41_carbine';
        const res = roomManager.createRoom(
          playerId,
          msg.callsign,
          mode,
          worldId,
          operatorId,
          weaponId,
        );
        broadcastToRoom(res.room.code, { type: 'room_state', room: res.room });
        return;
      }

      if (type === 'join_room') {
        const operatorId = typeof msg.operatorId === 'string' ? msg.operatorId : 'vanguard';
        const weaponId = typeof msg.weaponId === 'string' ? msg.weaponId : 'm41_carbine';
        const res = roomManager.joinRoom(msg.code, playerId, msg.callsign, operatorId, weaponId);
        if (!res.ok) {
          sendToSocket(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastToRoom(res.room.code, { type: 'room_state', room: res.room });
        return;
      }

      if (type === 'leave_room') {
        const left = roomManager.leaveRoom(playerId);
        if (left?.room) {
          broadcastToRoom(left.roomCode, { type: 'room_state', room: left.room });
        }
        sendToSocket(ws, { type: 'left_room' });
        return;
      }

      if (type === 'toggle_ready') {
        const updated = roomManager.setPlayerReady(playerId, Boolean(msg.ready));
        if (updated) {
          broadcastToRoom(updated.code, { type: 'room_state', room: updated });
        }
        return;
      }

      if (type === 'start_match') {
        const res = roomManager.startMatch(playerId);
        if (!res.ok) {
          sendToSocket(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastToRoom(res.room.code, { type: 'match_started', room: res.room });
        return;
      }

      if (type === 'player_state') {
        const updated = roomManager.updatePlayerState(playerId, {
          position: msg.position as { x?: number; y?: number; z?: number } | undefined,
          yaw: msg.yaw,
          pitch: msg.pitch,
          weaponId: msg.weaponId,
          operatorId: msg.operatorId,
          hp: msg.hp,
        });
        if (updated) {
          broadcastToRoom(
            updated.roomCode,
            { type: 'player_state', player: updated.state },
            playerId,
          );
        }
        return;
      }

      if (type === 'player_fired') {
        const code = roomManager.getPlayerRoomCode(playerId);
        if (!code) return;
        broadcastToRoom(
          code,
          {
            type: 'player_fired',
            playerId,
            origin: msg.origin,
            dir: msg.dir,
            endPoint: msg.endPoint,
            weaponId: msg.weaponId,
          },
          playerId,
        );
        return;
      }

      if (type === 'player_ping') {
        const code = roomManager.getPlayerRoomCode(playerId);
        if (!code) return;
        broadcastToRoom(
          code,
          {
            type: 'player_ping',
            playerId,
            position: msg.position,
            kind: msg.kind === 'hostile' || msg.kind === 'loot' ? msg.kind : 'move',
            label: typeof msg.label === 'string' ? msg.label.slice(0, 40) : 'PING',
            sender: typeof msg.sender === 'string' ? msg.sender.slice(0, 20) : 'ALLY',
          },
          playerId,
        );
        return;
      }

      if (type === 'pvp_hit') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const res = roomManager.applyPvpHit(
          playerId,
          targetId,
          msg.damage,
          Boolean(msg.isHeadshot),
          msg.weaponName,
        );
        if (!res.ok) return;
        broadcastToRoom(res.roomCode, {
          type: res.killed ? 'pvp_kill' : 'pvp_hit',
          attackerId: playerId,
          attackerCallsign: res.attackerCallsign,
          targetId: res.targetId,
          targetCallsign: res.targetCallsign,
          damage: res.damage,
          remainingHp: res.remainingHp,
          killed: res.killed,
          isHeadshot: res.isHeadshot,
          weaponName: res.weaponName,
          room: res.room,
        });
      }
    });

    ws.on('close', () => {
      clientSockets.delete(playerId);
      const left = roomManager.leaveRoom(playerId);
      if (left?.room) {
        broadcastToRoom(left.roomCode, { type: 'room_state', room: left.room });
      }
    });
  });

  return {
    wss,
    close: async () => {
      clearInterval(heartbeatInterval);
      for (const client of wss.clients) {
        client.close();
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
