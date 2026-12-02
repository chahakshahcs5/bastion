import crypto from 'node:crypto';
import {
  MAX_MULTIPLAYER_ROOMS,
  MAX_PLAYERS_PER_ROOM,
  PVP_TARGET_KILLS,
  WEAPON_COMBAT_SPECS,
  WORLD_IDS,
  applyArmorAndHealthDamage,
  calculateDamage,
  getAllPvpSpawnSlots,
  getMultiplayerSpawnPoint,
  getOperatorCombatSpec,
  getWeaponCombatSpec,
  type MultiplayerMode,
  type MultiplayerRoomSnapshot,
  type PublicRoomSummary,
  type PvpStandingsEntry,
  type RoomPlayerState,
  type Vec3Tuple,
  type WorldId,
} from '@bastion/shared';

const AUXILIARY_PVP_SOURCES = new Set<string>([
  'combat_knife',
  'frag',
  'cluster',
  'thermite',
  'cryo',
  'emp',
  'flash',
  'underbarrel_he',
  'barrel',
  'fpv_drone',
  'airstrike',
  'orbital',
  'claymore',
  'turret',
]);

function sanitizeEquippedWeaponId(raw: unknown): string {
  if (typeof raw === 'string' && raw in WEAPON_COMBAT_SPECS && !AUXILIARY_PVP_SOURCES.has(raw)) {
    return raw;
  }
  return 'm41_carbine';
}

const VALID_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_WORLD_SET = new Set<string>(WORLD_IDS);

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

function sanitizeWorldId(raw: unknown): WorldId {
  if (typeof raw === 'string' && VALID_WORLD_SET.has(raw) && raw !== 'target_range') {
    return raw as WorldId;
  }
  return 'bastion_courtyard';
}

function clampCoord(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function dist3(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export interface PvpHitInput {
  weaponId?: unknown;
  weaponName?: unknown;
  distance?: unknown;
  pelletHits?: unknown;
  isHeadshot?: unknown;
  nowMs?: number;
}

export type PvpHitResult =
  | {
      ok: true;
      roomCode: string;
      attackerId: string;
      attackerCallsign: string;
      attackerPosition: Vec3Tuple;
      targetId: string;
      targetCallsign: string;
      damage: number;
      remainingHp: number;
      remainingArmor: number;
      killed: boolean;
      respawnPosition: Vec3Tuple | null;
      respawnYaw: number | null;
      matchEnded: boolean;
      winnerId: string | null;
      winnerCallsign: string | null;
      standings: PvpStandingsEntry[];
      isHeadshot: boolean;
      weaponName: string;
      room: MultiplayerRoomSnapshot;
    }
  | { ok: false; error: string };

/**
 * Server-authoritative multiplayer room manager for real-time WebSocket Co-Op & PvP matches.
 * Enforces room isolation, bounded coordinates, idempotent join/leave, clean room switching,
 * operator HP/armor pools, and server-authoritative PvP weapon damage, respawns, and win conditions.
 */
export class MultiplayerRoomManager {
  private readonly rooms = new Map<string, MultiplayerRoomSnapshot>();
  private readonly playerToRoom = new Map<string, string>();
  private readonly lastAttackAt = new Map<string, number>();

  constructor(private readonly maxRooms: number = MAX_MULTIPLAYER_ROOMS) {}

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
  ):
    | {
        ok: true;
        room: MultiplayerRoomSnapshot;
        leftPrevious: { roomCode: string; room: MultiplayerRoomSnapshot | null } | null;
      }
    | { ok: false; error: string } {
    const existingCode = this.playerToRoom.get(playerId);
    const existingRoom = existingCode ? this.rooms.get(existingCode) : null;
    const willVacateOldRoom = Boolean(existingRoom && existingRoom.players.length <= 1);
    if (!willVacateOldRoom && this.rooms.size >= this.maxRooms) {
      return { ok: false, error: 'Server room capacity reached. Please try again shortly.' };
    }

    const leftPrevious = this.leaveRoom(playerId);

    let code = generateRoomCode();
    let attempts = 0;
    while (this.rooms.has(code) && attempts < 64) {
      code = generateRoomCode();
      attempts += 1;
    }
    if (this.rooms.has(code)) {
      return { ok: false, error: 'Unable to allocate room code. Please try again.' };
    }

    const safeMode: MultiplayerMode = mode === 'pvp' ? 'pvp' : 'coop';
    const safeWorld = sanitizeWorldId(worldId);
    const opSpec = getOperatorCombatSpec(operatorId);
    const spawn = getMultiplayerSpawnPoint(safeMode, 0);

    const player: RoomPlayerState = {
      id: playerId,
      callsign: sanitizeRoomCallsign(callsign),
      operatorId: opSpec.id,
      weaponId: sanitizeEquippedWeaponId(weaponId),
      ready: true,
      alive: true,
      hp: opSpec.maxHealth,
      maxHp: opSpec.maxHealth,
      armor: opSpec.maxArmor,
      maxArmor: opSpec.maxArmor,
      position: spawn.position,
      yaw: spawn.yaw,
      pitch: 0,
      crouching: false,
      downed: false,
      kills: 0,
      deaths: 0,
      joinedAt: Date.now(),
    };

    const room: MultiplayerRoomSnapshot = {
      code,
      hostId: playerId,
      mode: safeMode,
      worldId: safeWorld,
      started: false,
      matchVersion: 0,
      targetPvpKills: PVP_TARGET_KILLS,
      winnerId: null,
      winnerCallsign: null,
      players: [player],
      createdAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.playerToRoom.set(playerId, code);
    return { ok: true, room: this.cloneRoom(room), leftPrevious };
  }

  public joinRoom(
    rawCode: unknown,
    playerId: string,
    callsign: unknown,
    operatorId = 'vanguard',
    weaponId = 'm41_carbine',
  ):
    | {
        ok: true;
        room: MultiplayerRoomSnapshot;
        leftPrevious: { roomCode: string; room: MultiplayerRoomSnapshot | null } | null;
        alreadyStarted: boolean;
      }
    | { ok: false; error: string } {
    if (typeof rawCode !== 'string') {
      return { ok: false, error: 'Invalid room code.' };
    }
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room "${code}" not found.` };
    }

    const opSpec = getOperatorCombatSpec(operatorId);
    const cleanWeapon = sanitizeEquippedWeaponId(weaponId);

    const existing = room.players.find((p) => p.id === playerId);
    if (existing) {
      existing.callsign = sanitizeRoomCallsign(callsign);
      existing.operatorId = opSpec.id;
      existing.weaponId = cleanWeapon;
      if (!room.started) {
        existing.maxHp = opSpec.maxHealth;
        existing.hp = opSpec.maxHealth;
        existing.maxArmor = opSpec.maxArmor;
        existing.armor = opSpec.maxArmor;
      }
      return {
        ok: true,
        room: this.cloneRoom(room),
        leftPrevious: null,
        alreadyStarted: room.started,
      };
    }

    if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
      return {
        ok: false,
        error: `Room is full (${MAX_PLAYERS_PER_ROOM}/${MAX_PLAYERS_PER_ROOM}).`,
      };
    }

    const leftPrevious = this.leaveRoom(playerId);
    const spawn = getMultiplayerSpawnPoint(room.mode, room.players.length);

    const player: RoomPlayerState = {
      id: playerId,
      callsign: sanitizeRoomCallsign(callsign),
      operatorId: opSpec.id,
      weaponId: cleanWeapon,
      ready: false,
      alive: true,
      hp: opSpec.maxHealth,
      maxHp: opSpec.maxHealth,
      armor: opSpec.maxArmor,
      maxArmor: opSpec.maxArmor,
      position: spawn.position,
      yaw: spawn.yaw,
      pitch: 0,
      crouching: false,
      downed: false,
      kills: 0,
      deaths: 0,
      joinedAt: Date.now(),
    };

    room.players.push(player);
    this.playerToRoom.set(playerId, code);
    return {
      ok: true,
      room: this.cloneRoom(room),
      leftPrevious,
      alreadyStarted: room.started,
    };
  }

  public leaveRoom(
    playerId: string,
  ): { roomCode: string; room: MultiplayerRoomSnapshot | null } | null {
    const code = this.playerToRoom.get(playerId);
    this.clearPlayerAttackTimestamps(playerId);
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
    room.matchVersion += 1;
    room.winnerId = null;
    room.winnerCallsign = null;

    for (let i = 0; i < room.players.length; i++) {
      const p = room.players[i];
      const spawn = getMultiplayerSpawnPoint(room.mode, i);
      const opSpec = getOperatorCombatSpec(p.operatorId);
      p.maxHp = opSpec.maxHealth;
      p.hp = opSpec.maxHealth;
      p.maxArmor = opSpec.maxArmor;
      p.armor = opSpec.maxArmor;
      p.alive = true;
      p.downed = false;
      p.crouching = false;
      p.kills = 0;
      p.deaths = 0;
      p.position = spawn.position;
      p.yaw = spawn.yaw;
      p.pitch = 0;
      this.clearPlayerAttackTimestamps(p.id);
    }

    return { ok: true, room: this.cloneRoom(room) };
  }

  public endCoopMatch(
    playerId: string,
  ): { ok: true; roomCode: string; room: MultiplayerRoomSnapshot } | { ok: false; error: string } {
    const code = this.playerToRoom.get(playerId);
    if (!code) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(code);
    if (!room || room.mode !== 'coop') {
      return { ok: false, error: 'Not in a Co-op room.' };
    }
    if (room.hostId !== playerId) {
      return { ok: false, error: 'Only the host can conclude the Co-op match.' };
    }
    room.started = false;
    return { ok: true, roomCode: code, room: this.cloneRoom(room) };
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
      armor?: unknown;
      crouching?: unknown;
      downed?: unknown;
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
        x: clampCoord(payload.position.x, -48, 48, p.position.x),
        y: clampCoord(payload.position.y, -2, 30, p.position.y),
        z: clampCoord(payload.position.z, -48, 48, p.position.z),
      };
    }
    if (payload.yaw !== undefined) {
      p.yaw = clampCoord(payload.yaw, -1000, 1000, p.yaw);
    }
    if (payload.pitch !== undefined) {
      p.pitch = clampCoord(payload.pitch, -1.6, 1.6, p.pitch);
    }
    if (typeof payload.weaponId === 'string' && payload.weaponId in WEAPON_COMBAT_SPECS) {
      if (!AUXILIARY_PVP_SOURCES.has(payload.weaponId)) {
        p.weaponId = payload.weaponId;
      }
    }
    if (typeof payload.operatorId === 'string' && payload.operatorId.length > 0) {
      const opSpec = getOperatorCombatSpec(payload.operatorId);
      p.operatorId = opSpec.id;
      if (!room.started) {
        p.maxHp = opSpec.maxHealth;
        p.hp = opSpec.maxHealth;
        p.maxArmor = opSpec.maxArmor;
        p.armor = opSpec.maxArmor;
      }
    }
    if (payload.crouching !== undefined) {
      p.crouching = Boolean(payload.crouching);
    }
    if (room.mode === 'coop') {
      if (payload.hp !== undefined) {
        p.hp = clampCoord(payload.hp, 0, Math.max(200, p.maxHp), p.hp);
        p.alive = p.hp > 0;
      }
      if (payload.armor !== undefined) {
        p.armor = clampCoord(payload.armor, 0, Math.max(200, p.maxArmor), p.armor);
      }
      if (payload.downed !== undefined) {
        p.downed = Boolean(payload.downed) && p.alive;
      }
    }

    return { roomCode: code, state: { ...p, position: { ...p.position } } };
  }

  public applyPvpHit(attackerId: string, targetId: string, input: PvpHitInput): PvpHitResult {
    const code = this.playerToRoom.get(attackerId);
    if (!code || this.playerToRoom.get(targetId) !== code || attackerId === targetId) {
      return { ok: false, error: 'Invalid PvP target.' };
    }
    const room = this.rooms.get(code);
    if (!room || room.mode !== 'pvp') {
      return { ok: false, error: 'PvP damage is only active in PvP Skirmish rooms.' };
    }
    if (!room.started || room.winnerId) {
      return { ok: false, error: 'PvP match is not currently active.' };
    }

    const attacker = room.players.find((p) => p.id === attackerId);
    const target = room.players.find((p) => p.id === targetId);
    if (!attacker || !target) {
      return { ok: false, error: 'Player not found.' };
    }
    if (!attacker.alive || !target.alive) {
      return { ok: false, error: 'Target or attacker is not alive.' };
    }

    const requestedWeapon = typeof input.weaponId === 'string' ? input.weaponId : '';
    const isAuxSource = AUXILIARY_PVP_SOURCES.has(requestedWeapon);
    const weaponKey = isAuxSource ? requestedWeapon : attacker.weaponId;
    const spec = getWeaponCombatSpec(weaponKey);

    const nowMs = input.nowMs ?? Date.now();
    const rateKey = `${attackerId}:${spec.id}`;
    const minIntervalMs = spec.isExplosive
      ? 120
      : Math.max(30, Math.floor((60_000 / Math.max(30, spec.rpm)) * 0.65));
    const prevAt = this.lastAttackAt.get(rateKey) ?? 0;
    if (nowMs - prevAt < minIntervalMs) {
      return { ok: false, error: 'Fire rate exceeded.' };
    }
    if (!isAuxSource) {
      const gunKey = `${attackerId}:__gun__`;
      const prevGunAt = this.lastAttackAt.get(gunKey) ?? 0;
      if (nowMs - prevGunAt < minIntervalMs) {
        return { ok: false, error: 'Fire rate exceeded.' };
      }
    }

    const actualDist = dist3(attacker.position, target.position);
    if (spec.isMelee && actualDist > spec.falloffEnd + 5.5) {
      return { ok: false, error: 'Melee target out of range.' };
    }
    if (!spec.isMelee && !spec.isExplosive && actualDist > spec.falloffEnd + 75) {
      return { ok: false, error: 'Target out of weapon range.' };
    }
    if (spec.isExplosive && actualDist > spec.falloffEnd + 40) {
      return { ok: false, error: 'Explosive target out of range.' };
    }

    const rawInputDist =
      typeof input.distance === 'number' && Number.isFinite(input.distance)
        ? Math.max(0, input.distance)
        : actualDist;

    let totalDamage: number;
    const isHeadshot = Boolean(input.isHeadshot) && !spec.isExplosive;

    if (spec.isExplosive && spec.id !== 'hydra_homing') {
      const blastDist = clampCoord(rawInputDist, 0, spec.falloffStart, 0);
      const falloff = Math.max(
        0.35,
        Math.min(1.0, 1 - (blastDist / Math.max(1, spec.falloffStart)) * 0.65),
      );
      totalDamage = Math.max(1, Math.round(spec.damage * falloff));
    } else {
      const effectiveDist = clampCoord(
        rawInputDist,
        Math.max(0, actualDist - 12),
        actualDist + 12,
        actualDist,
      );
      const pellets = Math.max(
        1,
        Math.min(spec.pellets, Math.floor(Number(input.pelletHits ?? 1) || 1)),
      );
      const opSpec = getOperatorCombatSpec(attacker.operatorId);
      const perPellet = calculateDamage(
        spec.damage,
        isHeadshot,
        effectiveDist,
        spec.headshotMult * opSpec.headshotBonusMult,
        spec.falloffStart,
        spec.falloffEnd,
      );
      totalDamage = Math.min(350, perPellet * pellets);
    }

    this.lastAttackAt.set(rateKey, nowMs);
    if (!isAuxSource) {
      this.lastAttackAt.set(`${attackerId}:__gun__`, nowMs);
    }

    const dmgRes = applyArmorAndHealthDamage(target.hp, target.armor, totalDamage);
    target.hp = dmgRes.health;
    target.armor = dmgRes.armor;

    let killed = false;
    let respawnPosition: Vec3Tuple | null = null;
    let respawnYaw: number | null = null;
    let matchEnded = false;

    if (dmgRes.defeated) {
      killed = true;
      attacker.kills += 1;
      target.deaths += 1;

      const respawn = this.pickFarthestPvpSpawn(room, target.id);
      target.hp = target.maxHp;
      target.armor = target.maxArmor;
      target.alive = true;
      target.position = { ...respawn.position };
      target.yaw = respawn.yaw;
      respawnPosition = { ...respawn.position };
      respawnYaw = respawn.yaw;

      if (attacker.kills >= room.targetPvpKills) {
        room.winnerId = attacker.id;
        room.winnerCallsign = attacker.callsign;
        room.started = false;
        matchEnded = true;
      }
    }

    const standings: PvpStandingsEntry[] = [...room.players]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map((pl) => ({
        playerId: pl.id,
        callsign: pl.callsign,
        kills: pl.kills,
        deaths: pl.deaths,
      }));

    return {
      ok: true,
      roomCode: code,
      attackerId: attacker.id,
      attackerCallsign: attacker.callsign,
      attackerPosition: { ...attacker.position },
      targetId: target.id,
      targetCallsign: target.callsign,
      damage: totalDamage,
      remainingHp: target.hp,
      remainingArmor: target.armor,
      killed,
      respawnPosition,
      respawnYaw,
      matchEnded,
      winnerId: room.winnerId,
      winnerCallsign: room.winnerCallsign,
      standings,
      isHeadshot,
      weaponName: spec.name,
      room: this.cloneRoom(room),
    };
  }

  private pickFarthestPvpSpawn(
    room: MultiplayerRoomSnapshot,
    targetId: string,
  ): { position: Vec3Tuple; yaw: number } {
    const slots = getAllPvpSpawnSlots();
    const others = room.players.filter((p) => p.id !== targetId && p.alive);
    if (others.length === 0) {
      return getMultiplayerSpawnPoint('pvp', 0);
    }

    let bestSlot = slots[0];
    let bestMinDist = -1;
    for (const slot of slots) {
      let minDist = Infinity;
      for (const other of others) {
        const d = dist3(slot.position, other.position);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestSlot = slot;
      }
    }
    return { position: { ...bestSlot.position }, yaw: bestSlot.yaw };
  }

  private clearPlayerAttackTimestamps(playerId: string): void {
    const prefix = `${playerId}:`;
    for (const k of this.lastAttackAt.keys()) {
      if (k.startsWith(prefix)) {
        this.lastAttackAt.delete(k);
      }
    }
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
