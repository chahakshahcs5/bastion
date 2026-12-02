import type { GameModeId, GlobalLeaderboardEntry, WorldId } from '@bastion/shared';
import { desc, eq } from 'drizzle-orm';
import type { BastionDb } from '../db/index.js';
import { globalLeaderboard, type GlobalLeaderboardDbRow } from '../db/schema.js';

export interface CreateLeaderboardInput {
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
  recordedAt: Date;
  isSeeded: boolean;
}

export interface LeaderboardRepository {
  listTop(limit: number, modeFilter?: GameModeId): Promise<GlobalLeaderboardEntry[]>;
  insert(input: CreateLeaderboardInput): Promise<GlobalLeaderboardEntry>;
}

function toDto(row: GlobalLeaderboardDbRow): GlobalLeaderboardEntry {
  return {
    id: row.id,
    userId: row.userId,
    callsign: row.callsign,
    prestigeLevel: row.prestigeLevel,
    score: row.score,
    kills: row.kills,
    headshots: row.headshots,
    accuracyPercent: row.accuracyPercent,
    modeId: row.modeId as GameModeId,
    worldId: row.worldId as WorldId,
    outcome: row.outcome === 'victory' ? 'victory' : 'defeat',
    timestamp: row.recordedAt.getTime(),
    isSeeded: row.isSeeded,
  };
}

export class DrizzleLeaderboardRepository implements LeaderboardRepository {
  constructor(private readonly db: BastionDb) {}

  public async listTop(limit: number, modeFilter?: GameModeId): Promise<GlobalLeaderboardEntry[]> {
    const query = this.db
      .select()
      .from(globalLeaderboard)
      .where(modeFilter ? eq(globalLeaderboard.modeId, modeFilter) : undefined)
      .orderBy(desc(globalLeaderboard.score), desc(globalLeaderboard.recordedAt))
      .limit(limit);

    const rows = await query;
    return rows.map(toDto);
  }

  public async insert(input: CreateLeaderboardInput): Promise<GlobalLeaderboardEntry> {
    const [row] = await this.db.insert(globalLeaderboard).values(input).returning();
    return toDto(row);
  }
}
