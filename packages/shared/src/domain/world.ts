import type { EnemyArchetype } from './combat.js';
import type { GAME_MODE_IDS, WORLD_IDS } from './constants.js';

export type GameState = 'title' | 'playing' | 'paused' | 'store' | 'career' | 'victory' | 'defeat';

export type CameraMode = 'fps' | 'tps';

export type WeatherType =
  | 'clear'
  | 'sandstorm'
  | 'blizzard'
  | 'embers'
  | 'night'
  | 'rain'
  | 'toxic_fog'
  | 'eclipse';

export type WorldId = (typeof WORLD_IDS)[number];
export type GameModeId = (typeof GAME_MODE_IDS)[number];

export type SquadOrder = 'follow' | 'hold' | 'flank' | 'revive';
export type ScorestreakId = 'emp' | 'supply_drop' | 'airstrike';
export type MultiplayerMode = 'coop' | 'pvp';

export type PickupType =
  | 'medkit'
  | 'armor'
  | 'ammo'
  | 'grenade'
  | 'credits'
  | 'overdrive'
  | 'quad_damage'
  | 'gadget_pack'
  | 'adrenaline'
  | 'intel_cache';

export type CustomArenaItemKind =
  | 'wall'
  | 'crate'
  | 'glass'
  | 'concrete_cover'
  | 'barrel'
  | 'breach_door'
  | 'shield_generator'
  | 'jump_pad'
  | 'enemy_spawn'
  | 'player_spawn';

export interface CustomArenaItem {
  id: string;
  kind: CustomArenaItemKind;
  gx: number;
  gz: number;
  rotY?: number;
}

export interface CustomArenaBlueprint {
  id: string;
  name: string;
  biomeWorldId: WorldId;
  gridSize: number;
  items: CustomArenaItem[];
  updatedAt: number;
}

export interface WorldThemePalette {
  skyZenith: number;
  skyMid: number;
  skyHorizon: number;
  sunColor: number;
  sunPosition: [number, number, number];
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  fogColor: number;
  fogDensity: number;
  wallRgb: [number, number, number];
  darkConcreteRgb: [number, number, number];
  accentRgb: [number, number, number];
  paverBaseHex: string;
  rockRgb: [number, number, number];
  lampColor: number;
  beaconColor: number;
}

export type WorldLayoutStyle =
  | 'courtyard'
  | 'foundry'
  | 'outpost'
  | 'citadel'
  | 'range'
  | 'dockyard'
  | 'ruins'
  | 'orbital';

export interface WorldDefinition {
  id: WorldId;
  name: string;
  environmentTag: string;
  description: string;
  palette: WorldThemePalette;
  layoutStyle: WorldLayoutStyle;
}

export interface GameModeDefinition {
  id: GameModeId;
  name: string;
  shortDesc: string;
  objectiveLabel: string;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface BoxColliderDef {
  id: string;
  center: Vec3Tuple;
  halfExtents: Vec3Tuple;
  tag: 'ground' | 'wall' | 'cover' | 'building' | 'rooftop' | 'ramp' | 'obstacle' | 'destructible';
}

export interface RampColliderDef {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  axis: 'x' | 'z';
  direction: 1 | -1;
}

export interface PatrolRoute {
  id: string;
  archetype: EnemyArchetype;
  waypoints: Vec3Tuple[];
}

export interface SpawnPoint {
  position: Vec3Tuple;
  yaw: number;
  archetype?: EnemyArchetype;
  routeId?: string;
}

export interface PickupSpawn {
  id: string;
  type: PickupType;
  position: Vec3Tuple;
}
