import type { EnemyArchetype, EnemyFSMState } from './combat.js';
import type { MultiplayerMode, Vec3Tuple, WorldId } from './world.js';

export interface PublicRoomSummary {
  code: string;
  mode: MultiplayerMode;
  worldId: WorldId;
  playerCount: number;
  maxPlayers: number;
  started: boolean;
}

export interface RoomPlayerState {
  id: string;
  callsign: string;
  operatorId: string;
  weaponId: string;
  ready: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  position: Vec3Tuple;
  yaw: number;
  pitch: number;
  crouching: boolean;
  downed: boolean;
  kills: number;
  deaths: number;
  joinedAt: number;
}

export interface MultiplayerRoomSnapshot {
  code: string;
  hostId: string;
  mode: MultiplayerMode;
  worldId: WorldId;
  started: boolean;
  matchVersion: number;
  targetPvpKills: number;
  winnerId: string | null;
  winnerCallsign: string | null;
  players: RoomPlayerState[];
  createdAt: number;
}

export type RemoteRoomPlayer = Omit<RoomPlayerState, 'joinedAt'>;

export interface LiveRoomState {
  code: string;
  hostId: string;
  mode: MultiplayerMode;
  worldId: WorldId;
  started: boolean;
  matchVersion: number;
  targetPvpKills: number;
  winnerId: string | null;
  winnerCallsign: string | null;
  players: RemoteRoomPlayer[];
}

export interface PvpStandingsEntry {
  playerId: string;
  callsign: string;
  kills: number;
  deaths: number;
}

export interface CoopEnemySyncState {
  id: string;
  archetype: EnemyArchetype;
  position: Vec3Tuple;
  yaw: number;
  hp: number;
  maxHp: number;
  fsm: EnemyFSMState;
  stunned: boolean;
}

export interface CoopBossSyncState {
  active: boolean;
  worldId: WorldId;
  position: Vec3Tuple;
  yaw: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  plates: Array<{ id: string; hp: number; maxHp: number; destroyed: boolean }>;
}

export interface CoopWorldSyncState {
  wave: number;
  waveIntermissionSec: number;
  boss: CoopBossSyncState | null;
  enemies: CoopEnemySyncState[];
  unavailablePickupIds: string[];
  explodedBarrelIds: string[];
  brokenDestructibleIds: string[];
}

export type CoopEventPayload =
  | {
      kind: 'enemy_hit';
      enemyId: string;
      damage: number;
      isHeadshot: boolean;
      weaponId: string;
      weaponName: string;
      impulseDir?: Vec3Tuple;
    }
  | {
      kind: 'boss_hit';
      damage: number;
      plateId?: string;
      weaponId: string;
      weaponName: string;
    }
  | {
      kind: 'barrel_hit';
      barrelId: string;
      damage: number;
    }
  | {
      kind: 'destructible_hit';
      destructibleId: string;
      damage: number;
    }
  | {
      kind: 'pickup_take';
      pickupId: string;
    }
  | {
      kind: 'revive_player';
      targetId: string;
    }
  | {
      kind: 'player_damage';
      targetId: string;
      damage: number;
      attackerPos: Vec3Tuple;
    }
  | {
      kind: 'kill_credit';
      killerId: string;
      victimLabel: string;
      weaponName: string;
      isHeadshot: boolean;
      bountyCredits: number;
      scoreValue: number;
      position: Vec3Tuple;
    }
  | {
      kind: 'player_revived';
      targetId: string;
      reviverCallsign: string;
    };

const COOP_SPAWN_OFFSETS_X = [0, -2.5, 2.5, -5, 5, -7.5, 7.5, -10] as const;
const PVP_SPAWN_SLOTS: ReadonlyArray<{ position: Vec3Tuple; yaw: number }> = [
  { position: { x: 0, y: 0.05, z: 34 }, yaw: 0 },
  { position: { x: 0, y: 0.05, z: -39.5 }, yaw: Math.PI },
  { position: { x: -7, y: 0.05, z: 34 }, yaw: 0 },
  { position: { x: 7, y: 0.05, z: -39.5 }, yaw: Math.PI },
  { position: { x: 7, y: 0.05, z: 34 }, yaw: 0 },
  { position: { x: -7, y: 0.05, z: -39.5 }, yaw: Math.PI },
  { position: { x: -3.5, y: 0.05, z: 34 }, yaw: 0 },
  { position: { x: 3.5, y: 0.05, z: -39.5 }, yaw: Math.PI },
];

/**
 * Deterministic collision-free spawn points across all 7 combat worlds.
 */
export function getMultiplayerSpawnPoint(
  mode: MultiplayerMode,
  slotIndex: number,
): { position: Vec3Tuple; yaw: number } {
  const safeIdx = Math.max(0, Math.floor(slotIndex));
  if (mode === 'pvp') {
    const slot = PVP_SPAWN_SLOTS[safeIdx % PVP_SPAWN_SLOTS.length];
    return { position: { ...slot.position }, yaw: slot.yaw };
  }
  const offsetX = COOP_SPAWN_OFFSETS_X[safeIdx % COOP_SPAWN_OFFSETS_X.length];
  return { position: { x: offsetX, y: 0.05, z: 34 }, yaw: 0 };
}

export function getAllPvpSpawnSlots(): ReadonlyArray<{ position: Vec3Tuple; yaw: number }> {
  return PVP_SPAWN_SLOTS;
}
