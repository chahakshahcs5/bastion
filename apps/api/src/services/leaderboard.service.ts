import crypto from 'node:crypto';
import {
  GAME_MODE_IDS,
  submitLeaderboardSchema,
  type GameModeId,
  type GlobalLeaderboardEntry,
  type ServerAccountUser,
} from '@bastion/shared';
import type { LeaderboardRepository } from '../repositories/leaderboard.repository.js';

const VALID_MODES = new Set<string>(GAME_MODE_IDS);

export type SubmitScoreResult =
  | { ok: true; entry: GlobalLeaderboardEntry }
  | { ok: false; error: string };

export class LeaderboardService {
  constructor(private readonly leaderboard: LeaderboardRepository) {}

  public async getGlobalLeaderboard(
    modeFilter?: string,
    limit = 50,
  ): Promise<GlobalLeaderboardEntry[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
    const validMode =
      modeFilter && VALID_MODES.has(modeFilter) ? (modeFilter as GameModeId) : undefined;
    return this.leaderboard.listTop(safeLimit, validMode);
  }

  public async submitGlobalScore(
    user: ServerAccountUser,
    payload: unknown,
  ): Promise<SubmitScoreResult> {
    const parsed = submitLeaderboardSchema.safeParse(payload);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return { ok: false, error: firstIssue?.message || 'Invalid leaderboard payload.' };
    }

    const data = parsed.data;
    const id = `glb_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const entry = await this.leaderboard.insert({
      id,
      userId: user.id,
      callsign: user.callsign,
      prestigeLevel: data.prestigeLevel,
      score: data.score,
      kills: data.kills,
      headshots: data.headshots,
      accuracyPercent: data.accuracyPercent,
      modeId: data.modeId,
      worldId: data.worldId,
      outcome: data.outcome,
      recordedAt: new Date(),
      isSeeded: false,
    });

    return { ok: true, entry };
  }
}
