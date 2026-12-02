import type {
  CareerProfile,
  DailyContract,
  LeaderboardEntry,
  PlayerProgression,
} from './progression.js';
import type { GameModeId, WorldId } from './world.js';

export interface CareerBundle {
  profile: CareerProfile;
  contracts: DailyContract[];
  weeklyContracts: DailyContract[];
  leaderboard: LeaderboardEntry[];
  storageEngine: 'IndexedDB' | 'LocalStorage';
}

export interface ServerAccountUser {
  id: string;
  callsign: string;
  createdAt: number;
}

export interface GlobalLeaderboardEntry {
  id: string;
  userId: string | null;
  callsign: string;
  prestigeLevel: number;
  score: number;
  kills: number;
  headshots: number;
  accuracyPercent: number;
  modeId: GameModeId;
  worldId: WorldId;
  outcome: 'victory' | 'defeat';
  timestamp: number;
  isSeeded?: boolean;
}

export interface CloudSavePayload {
  progression: PlayerProgression | null;
  career: CareerBundle | null;
  updatedAt: number;
}

export interface HealthCheckResponse {
  ok: boolean;
  db: 'postgresql';
  dbConnected: boolean;
  ws: boolean;
  activeRooms: number;
  timestamp: number;
}

export interface AuthResponse {
  ok: true;
  user: ServerAccountUser;
  token: string;
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
}
