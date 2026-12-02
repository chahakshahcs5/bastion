import crypto from 'node:crypto';
import type http from 'node:http';
import {
  WORLD_IDS,
  WS_MAX_PAYLOAD_BYTES,
  WS_RECONNECT_GRACE_MS,
  wsClientMessageSchema,
  type MultiplayerMode,
  type WorldId,
} from '@bastion/shared';
import { WebSocket, WebSocketServer } from 'ws';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';

const VALID_WORLD_SET = new Set<string>(WORLD_IDS);
const RATE_WINDOW_MS = 2_000;
const RATE_MAX_MESSAGES = 180;
const CONTROL_RATE_WINDOW_MS = 5_000;
const CONTROL_RATE_MAX_OPS = 15;

export interface MultiplayerGateway {
  wss: WebSocketServer;
  close: () => Promise<void>;
}

interface PendingDisconnect {
  playerId: string;
  reconnectToken: string;
  timer: ReturnType<typeof setTimeout>;
}

export function attachMultiplayerGateway(
  httpServer: http.Server,
  roomManager: MultiplayerRoomManager,
): MultiplayerGateway {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
  });
  wss.on('error', (err) => {
    console.error('WebSocket server error:', err);
  });
  const clientSockets = new Map<string, WebSocket>();
  const aliveFlags = new WeakMap<WebSocket, boolean>();
  const pendingDisconnects = new Map<string, PendingDisconnect>();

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

  const broadcastRoomsList = (): void => {
    const rooms = roomManager.listPublicRooms();
    const raw = JSON.stringify({ type: 'rooms_list', rooms });
    for (const [pid, sock] of clientSockets.entries()) {
      if (sock.readyState !== WebSocket.OPEN) continue;
      const roomCode = roomManager.getPlayerRoomCode(pid);
      if (roomCode) {
        const room = roomManager.getRoom(roomCode);
        if (room?.started) continue;
      }
      sock.send(raw);
    }
  };

  const notifyLeftRoom = (
    left: { roomCode: string; room: ReturnType<MultiplayerRoomManager['getRoom']> } | null,
  ): void => {
    if (!left) return;
    if (left.room) {
      broadcastToRoom(left.roomCode, { type: 'room_state', room: left.room });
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
    let activePlayerId = `op_${crypto.randomBytes(6).toString('hex')}`;
    let activeToken = crypto.randomBytes(16).toString('hex');
    clientSockets.set(activePlayerId, ws);
    aliveFlags.set(ws, true);

    let rateWindowStart = Date.now();
    let rateMsgCount = 0;
    let controlWindowStart = Date.now();
    let controlOpCount = 0;
    let socketClosed = false;

    const cleanupConnection = (): void => {
      if (socketClosed) return;
      socketClosed = true;
      if (clientSockets.get(activePlayerId) === ws) {
        clientSockets.delete(activePlayerId);
      }

      const code = roomManager.getPlayerRoomCode(activePlayerId);
      const room = code ? roomManager.getRoom(code) : null;
      if (room && room.started) {
        const savedId = activePlayerId;
        const savedToken = activeToken;
        const timer = setTimeout(() => {
          pendingDisconnects.delete(savedToken);
          const left = roomManager.leaveRoom(savedId);
          notifyLeftRoom(left);
          broadcastRoomsList();
        }, WS_RECONNECT_GRACE_MS);
        timer.unref();
        pendingDisconnects.set(savedToken, {
          playerId: savedId,
          reconnectToken: savedToken,
          timer,
        });
      } else {
        const left = roomManager.leaveRoom(activePlayerId);
        notifyLeftRoom(left);
        broadcastRoomsList();
      }
    };

    ws.on('error', (err) => {
      console.warn('WebSocket client error:', err.message);
      cleanupConnection();
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.terminate();
      }
    });

    ws.on('pong', () => {
      aliveFlags.set(ws, true);
    });

    sendToSocket(ws, {
      type: 'welcome',
      playerId: activePlayerId,
      reconnectToken: activeToken,
      rooms: roomManager.listPublicRooms(),
    });

    ws.on('message', (rawData) => {
      const now = Date.now();
      if (now - rateWindowStart > RATE_WINDOW_MS) {
        rateWindowStart = now;
        rateMsgCount = 0;
      }
      rateMsgCount += 1;
      if (rateMsgCount > RATE_MAX_MESSAGES) {
        sendToSocket(ws, { type: 'error', error: 'Message rate limit exceeded.' });
        return;
      }

      let rawJson: unknown;
      try {
        rawJson = JSON.parse(String(rawData));
      } catch {
        return;
      }

      const parsed = wsClientMessageSchema.safeParse(rawJson);
      if (!parsed.success) {
        return;
      }
      const msg = parsed.data;

      if (msg.type === 'list_rooms' || msg.type === 'create_room' || msg.type === 'join_room') {
        if (now - controlWindowStart > CONTROL_RATE_WINDOW_MS) {
          controlWindowStart = now;
          controlOpCount = 0;
        }
        controlOpCount += 1;
        if (controlOpCount > CONTROL_RATE_MAX_OPS) {
          sendToSocket(ws, { type: 'error', error: 'Room action rate limit exceeded.' });
          return;
        }
      }

      if (msg.type === 'list_rooms') {
        sendToSocket(ws, { type: 'rooms_list', rooms: roomManager.listPublicRooms() });
        return;
      }

      if (msg.type === 'resume_session') {
        const pending = pendingDisconnects.get(msg.reconnectToken);
        if (!pending) {
          sendToSocket(ws, { type: 'session_expired' });
          return;
        }
        clearTimeout(pending.timer);
        pendingDisconnects.delete(msg.reconnectToken);

        const code = roomManager.getPlayerRoomCode(pending.playerId);
        const room = code ? roomManager.getRoom(code) : null;
        if (!room) {
          sendToSocket(ws, { type: 'session_expired' });
          return;
        }

        // Clean up any temporary room the newly opened socket joined before resuming
        const tempLeft = roomManager.leaveRoom(activePlayerId);
        if (tempLeft) {
          notifyLeftRoom(tempLeft);
          broadcastRoomsList();
        }
        if (clientSockets.get(activePlayerId) === ws) {
          clientSockets.delete(activePlayerId);
        }

        activePlayerId = pending.playerId;
        activeToken = pending.reconnectToken;
        clientSockets.set(activePlayerId, ws);

        sendToSocket(ws, {
          type: 'session_resumed',
          playerId: activePlayerId,
          reconnectToken: activeToken,
          room,
        });
        broadcastToRoom(room.code, { type: 'room_state', room }, activePlayerId);
        return;
      }

      if (msg.type === 'create_room') {
        const mode: MultiplayerMode = msg.mode === 'pvp' ? 'pvp' : 'coop';
        const rawWorld = typeof msg.worldId === 'string' ? msg.worldId : 'bastion_courtyard';
        const worldId: WorldId = VALID_WORLD_SET.has(rawWorld)
          ? (rawWorld as WorldId)
          : 'bastion_courtyard';
        const operatorId = typeof msg.operatorId === 'string' ? msg.operatorId : 'vanguard';
        const weaponId = typeof msg.weaponId === 'string' ? msg.weaponId : 'm41_carbine';
        const res = roomManager.createRoom(
          activePlayerId,
          msg.callsign,
          mode,
          worldId,
          operatorId,
          weaponId,
        );
        if (!res.ok) {
          sendToSocket(ws, { type: 'error', error: res.error });
          return;
        }
        notifyLeftRoom(res.leftPrevious);
        broadcastToRoom(res.room.code, { type: 'room_state', room: res.room });
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'join_room') {
        const operatorId = typeof msg.operatorId === 'string' ? msg.operatorId : 'vanguard';
        const weaponId = typeof msg.weaponId === 'string' ? msg.weaponId : 'm41_carbine';
        const res = roomManager.joinRoom(
          msg.code,
          activePlayerId,
          msg.callsign,
          operatorId,
          weaponId,
        );
        if (!res.ok) {
          sendToSocket(ws, { type: 'error', error: res.error });
          return;
        }
        notifyLeftRoom(res.leftPrevious);
        broadcastToRoom(res.room.code, { type: 'room_state', room: res.room });
        if (res.alreadyStarted) {
          sendToSocket(ws, { type: 'match_started', room: res.room });
        }
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'leave_room') {
        const left = roomManager.leaveRoom(activePlayerId);
        notifyLeftRoom(left);
        sendToSocket(ws, { type: 'left_room' });
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'toggle_ready') {
        const updated = roomManager.setPlayerReady(activePlayerId, Boolean(msg.ready));
        if (updated) {
          broadcastToRoom(updated.code, { type: 'room_state', room: updated });
        }
        return;
      }

      if (msg.type === 'start_match' || msg.type === 'restart_match') {
        const res = roomManager.startMatch(activePlayerId);
        if (!res.ok) {
          sendToSocket(ws, { type: 'error', error: res.error });
          return;
        }
        broadcastToRoom(res.room.code, { type: 'match_started', room: res.room });
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'player_state') {
        const updated = roomManager.updatePlayerState(activePlayerId, {
          position: msg.position,
          yaw: msg.yaw,
          pitch: msg.pitch,
          weaponId: msg.weaponId,
          operatorId: msg.operatorId,
          hp: msg.hp,
          armor: msg.armor,
          crouching: msg.crouching,
          downed: msg.downed,
        });
        if (updated) {
          broadcastToRoom(
            updated.roomCode,
            { type: 'player_state', player: updated.state },
            activePlayerId,
          );
        }
        return;
      }

      if (msg.type === 'player_fired') {
        const code = roomManager.getPlayerRoomCode(activePlayerId);
        if (!code) return;
        broadcastToRoom(
          code,
          {
            type: 'player_fired',
            playerId: activePlayerId,
            origin: msg.origin,
            dir: msg.dir,
            endPoint: msg.endPoint,
            weaponId: msg.weaponId,
          },
          activePlayerId,
        );
        return;
      }

      if (msg.type === 'player_ping') {
        const code = roomManager.getPlayerRoomCode(activePlayerId);
        if (!code) return;
        broadcastToRoom(
          code,
          {
            type: 'player_ping',
            playerId: activePlayerId,
            position: msg.position,
            kind: msg.kind === 'hostile' || msg.kind === 'loot' ? msg.kind : 'move',
            label: typeof msg.label === 'string' ? msg.label.slice(0, 40) : 'PING',
            sender: typeof msg.sender === 'string' ? msg.sender.slice(0, 20) : 'ALLY',
          },
          activePlayerId,
        );
        return;
      }

      if (msg.type === 'pvp_hit') {
        const res = roomManager.applyPvpHit(activePlayerId, msg.targetId, {
          weaponId: msg.weaponId,
          weaponName: msg.weaponName,
          distance: msg.distance,
          pelletHits: msg.pelletHits,
          isHeadshot: Boolean(msg.isHeadshot),
        });
        if (!res.ok) return;
        broadcastToRoom(res.roomCode, {
          type: res.killed ? 'pvp_kill' : 'pvp_hit',
          attackerId: res.attackerId,
          attackerCallsign: res.attackerCallsign,
          attackerPosition: res.attackerPosition,
          targetId: res.targetId,
          targetCallsign: res.targetCallsign,
          damage: res.damage,
          remainingHp: res.remainingHp,
          remainingArmor: res.remainingArmor,
          killed: res.killed,
          respawnPosition: res.respawnPosition,
          respawnYaw: res.respawnYaw,
          isHeadshot: res.isHeadshot,
          weaponName: res.weaponName,
          room: res.room,
        });
        if (res.matchEnded) {
          broadcastToRoom(res.roomCode, {
            type: 'match_ended',
            winnerId: res.winnerId,
            winnerCallsign: res.winnerCallsign,
            standings: res.standings,
            room: res.room,
          });
          broadcastRoomsList();
        }
        return;
      }

      if (msg.type === 'coop_state') {
        const code = roomManager.getPlayerRoomCode(activePlayerId);
        if (!code) return;
        const room = roomManager.getRoom(code);
        if (!room || room.mode !== 'coop' || !room.started || room.hostId !== activePlayerId) {
          return;
        }
        broadcastToRoom(code, { type: 'coop_state', state: msg.state }, activePlayerId);
        return;
      }

      if (msg.type === 'coop_event') {
        const code = roomManager.getPlayerRoomCode(activePlayerId);
        if (!code) return;
        const room = roomManager.getRoom(code);
        if (!room || room.mode !== 'coop' || !room.started) return;
        const sender = room.players.find((p) => p.id === activePlayerId);
        if (!sender) return;

        const evt = msg.event;
        if (
          evt.kind === 'player_damage' ||
          evt.kind === 'kill_credit' ||
          evt.kind === 'player_revived'
        ) {
          if (room.hostId !== activePlayerId) return;
          if (evt.kind === 'player_damage') {
            const targetSock = clientSockets.get(evt.targetId);
            if (targetSock) {
              sendToSocket(targetSock, {
                type: 'coop_event',
                senderId: activePlayerId,
                senderCallsign: sender.callsign,
                event: evt,
              });
            }
          } else {
            broadcastToRoom(
              code,
              {
                type: 'coop_event',
                senderId: activePlayerId,
                senderCallsign: sender.callsign,
                event: evt,
              },
              activePlayerId,
            );
          }
          return;
        }

        // Client -> Host authoritative Co-op action request
        const hostSock = clientSockets.get(room.hostId);
        if (hostSock) {
          sendToSocket(hostSock, {
            type: 'coop_event',
            senderId: activePlayerId,
            senderCallsign: sender.callsign,
            event: evt,
          });
        }
        return;
      }

      if (msg.type === 'coop_match_end') {
        const res = roomManager.endCoopMatch(activePlayerId);
        if (!res.ok) return;
        broadcastToRoom(res.roomCode, {
          type: 'coop_match_end',
          outcome: msg.outcome,
          room: res.room,
        });
        broadcastRoomsList();
      }
    });

    ws.on('close', cleanupConnection);
  });

  return {
    wss,
    close: async () => {
      clearInterval(heartbeatInterval);
      for (const pending of pendingDisconnects.values()) {
        clearTimeout(pending.timer);
      }
      pendingDisconnects.clear();
      for (const client of wss.clients) {
        client.close();
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
