import crypto from 'node:crypto';
import {
  MAX_PLAYERS_PER_ROOM,
  type MultiplayerMode,
  type MultiplayerRoomSnapshot,
  type PublicRoomSummary,
  type RoomPlayerState,
  type Vec3Tuple,
  type WorldId,
} from '@bastion/shared';

const VALID_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += VALID_CODE_CHARS[bytes[i] % VALID_CODE_CHARS.length];
  }
  return code;
}

function sanitizeRoomCallsign(raw: unknown): string {
  if (typeof raw !== 'string') return 'OPERATIVE';
  const clean = raw
    .trim()
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .slice(0, 18);
  return clean.length >= 2 ? clean : 'OPERATIVE';
}

function clampCoord(val: unknown, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, n));
}

/**
 * Server-authoritative multiplayer room manager for real-time WebSocket Co-Op & PvP matches.
 * Enforces room isolation, bounded coordinates, idempotent join/leave, and authoritative PvP damage/kills.
 */
export class MultiplayerRoomManager {
  private readonly rooms = new Map<string, MultiplayerRoomSnapshot>();
  private readonly playerToRoom = new Map<string, string>();

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public listPublicRooms(): PublicRoomSummary[] {
    return Array.from(this.rooms.values()).map((r) => ({
      code: r.code,
      mode: r.mode,
      worldId: r.worldId,
      playerCount: r.players.length,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      started: r.started,
    }));
  }

  public getRoom(code: string): MultiplayerRoomSnapshot | null {
    return this.rooms.get(code.toUpperCase()) ?? null;
  }

  public getPlayerRoomCode(playerId: string): string | null {
    return this.playerToRoom.get(playerId) ?? null;
  }

  public createRoom(
    playerId: string,
    callsign: unknown,
    mode: MultiplayerMode = 'coop',
    worldId: WorldId = 'bastion_courtyard',
    operatorId = 'vanguard',
    weaponId = 'm41_carbine',
  ): { ok: true; room: MultiplayerRoomSnapshot } {
    this.leaveRoom(playerId);

    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const player: RoomPlayerState = {
      id: playerId,
      callsign: sanitizeRoomCallsign(callsign),
      operatorId: typeof operatorId === 'string' ? operatorId.slice(0, 32) : 'vanguard',
      weaponId: typeof weaponId === 'string' ? weaponId.slice(0, 32) : 'm41_carbine',
      ready: true,
      alive: true,
      hp: 100,
      position: { x: 0, y: 0, z: 34 },
      yaw: 0,
      pitch: 0,
      kills: 0,
      deaths: 0,
      joinedAt: Date.now(),
    };

    const room: MultiplayerRoomSnapshot = {
      code,
      hostId: playerId,
      mode: mode === 'pvp' ? 'pvp' : 'coop',
      worldId,
      started: false,
      players: [player],
      createdAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.playerToRoom.set(playerId, code);
    return { ok: true, room: this.cloneRoom(room) };
  }

  public joinRoom(
    rawCode: unknown,
    playerId: string,
    callsign: unknown,
    operatorId = 'vanguard',
    weaponId = 'm41_carbine',
  ): { ok: true; room: MultiplayerRoomSnapshot } | { ok: false; error: string } {
    if (typeof rawCode !== 'string') {
      return { ok: false, error: 'Invalid room code.' };
    }
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` };
    }

    const existing = room.players.find((p) => p.id === playerId);
    if (existing) {
      existing.callsign = sanitizeRoomCallsign(callsign);
      return { ok: true, room: this.cloneRoom(room) };
    }

    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      return { ok: false, error: `Room is full (${MAX_PLAYERS_PER_ROOM}/${MAX_PLAYERS_PER_ROOM}).` };
    }

    this.leaveRoom(playerId);

    const spawnOffset = room.players.length * 2.5 - 3;
    const player: RoomPlayerState = {
      id: playerId,
      callsign: sanitizeRoomCallsign(callsign),
      operatorId: typeof operatorId === 'string' ? operatorId.slice(0, 32) : 'vanguard',
      weaponId: typeof weaponId === 'string' ? weaponId.slice(0, 32) : 'm41_carbine',
      ready: false,
      alive: true,
      hp: 100,
      position: { x: spawnOffset, y: 0, z: room.mode === 'pvp' ? -28 : 34 },
      yaw: room.mode === 'pvp' ? Math.PI : 0,
      pitch: 0,
      kills: 0,
      deaths: 0,
      joinedAt: Date.now(),
    };

    room.players.push(player);
    this.playerToRoom.set(playerId, code);
    return { ok: true, room: this.cloneRoom(room) };
  }

  public leaveRoom(
    playerId: string,
  ): { roomCode: string; room: MultiplayerRoomSnapshot | null } | null {
    const code = this.playerToRoom.get(playerId);
    if (!code) return null;
    this.playerToRoom.delete(playerId);

    const room = this.rooms.get(code);
    if (!room) return null;

    room.players = room.players.filter((p) => p.id !== playerId);
    if (room.players.length === 0) {
      this.rooms.delete(code);
      return { roomCode: code, room: null };
    }
    if (room.hostId === playerId) {
      room.hostId = room.players[0].id;
    }
    return { roomCode: code, room: this.cloneRoom(room) };
  }

  public setPlayerReady(playerId: string, ready: boolean): MultiplayerRoomSnapshot | null {
    const code = this.playerToRoom.get(playerId);
    if (!code) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    const p = room.players.find((pl) => pl.id === playerId);
    if (!p) return null;
    p.ready = Boolean(ready);
    return this.cloneRoom(room);
  }

  public startMatch(
    playerId: string,
  ): { ok: true; room: MultiplayerRoomSnapshot } | { ok: false; error: string } {
    const code = this.playerToRoom.get(playerId);
    if (!code) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== playerId) {
      return { ok: false, error: 'Only the room host can launch the match.' };
    }
    room.started = true;
    for (const p of room.players) {
      p.hp = 100;
      p.alive = true;
    }
    return { ok: true, room: this.cloneRoom(room) };
  }

  public updatePlayerState(
    playerId: string,
    payload: {
      position?: Partial<Vec3Tuple>;
      yaw?: unknown;
      pitch?: unknown;
      weaponId?: unknown;
      operatorId?: unknown;
      hp?: unknown;
    },
  ): { roomCode: string; state: RoomPlayerState } | null {
    const code = this.playerToRoom.get(playerId);
    if (!code) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    const p = room.players.find((pl) => pl.id === playerId);
    if (!p) return null;

    if (payload.position) {
      p.position = {
        x: clampCoord(payload.position.x, -48, 48),
        y: clampCoord(payload.position.y, -2, 30),
        z: clampCoord(payload.position.z, -48, 48),
      };
    }
    if (payload.yaw !== undefined) {
      p.yaw = clampCoord(payload.yaw, -100, 100);
    }
    if (payload.pitch !== undefined) {
      p.pitch = clampCoord(payload.pitch, -1.6, 1.6);
    }
    if (typeof payload.weaponId === 'string' && payload.weaponId.length > 0) {
      p.weaponId = payload.weaponId.slice(0, 32);
    }
    if (typeof payload.operatorId === 'string' && payload.operatorId.length > 0) {
      p.operatorId = payload.operatorId.slice(0, 32);
    }
    if (room.mode === 'coop' && payload.hp !== undefined) {
      p.hp = clampCoord(payload.hp, 0, 200);
      p.alive = p.hp > 0;
    }

    return { roomCode: code, state: { ...p, position: { ...p.position } } };
  }

  public applyPvpHit(
    attackerId: string,
    targetId: string,
    rawDamage: unknown,
    isHeadshot: boolean,
    weaponName: unknown,
  ):
    | {
        ok: true;
        roomCode: string;
        attackerCallsign: string;
        targetId: string;
        targetCallsign: string;
        damage: number;
        remainingHp: number;
        killed: boolean;
        isHeadshot: boolean;
        weaponName: string;
        room: MultiplayerRoomSnapshot;
      }
    | { ok: false; error: string } {
    const code = this.playerToRoom.get(attackerId);
    if (!code || this.playerToRoom.get(targetId) !== code || attackerId === targetId) {
      return { ok: false, error: 'Invalid PvP target.' };
    }
    const room = this.rooms.get(code);
    if (!room || room.mode !== 'pvp') {
      return { ok: false, error: 'PvP damage is only active in PvP Duel rooms.' };
    }

    const attacker = room.players.find((p) => p.id === attackerId);
    const target = room.players.find((p) => p.id === targetId);
    if (!attacker || !target) {
      return { ok: false, error: 'Player not found.' };
    }

    const damage = Math.round(clampCoord(rawDamage, 1, 150));
    target.hp = Math.max(0, target.hp - damage);
    let killed = false;
    if (target.hp <= 0) {
      killed = true;
      attacker.kills += 1;
      target.deaths += 1;
      target.hp = 100;
      target.alive = true;
    }

    return {
      ok: true,
      roomCode: code,
      attackerCallsign: attacker.callsign,
      targetId: target.id,
      targetCallsign: target.callsign,
      damage,
      remainingHp: target.hp,
      killed,
      isHeadshot: Boolean(isHeadshot),
      weaponName: typeof weaponName === 'string' ? weaponName.slice(0, 32) : 'Rifle',
      room: this.cloneRoom(room),
    };
  }

  private cloneRoom(room: MultiplayerRoomSnapshot): MultiplayerRoomSnapshot {
    return {
      ...room,
      players: room.players.map((p) => ({
        ...p,
        position: { ...p.position },
      })),
    };
  }
}
