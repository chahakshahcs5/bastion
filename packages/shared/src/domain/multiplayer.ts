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
  position: Vec3Tuple;
  yaw: number;
  pitch: number;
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
  players: RemoteRoomPlayer[];
}
