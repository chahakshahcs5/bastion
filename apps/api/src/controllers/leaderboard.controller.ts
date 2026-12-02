import type { Request, Response } from 'express';
import { getAuthUser } from '../middleware/auth.js';
import type { LeaderboardService } from '../services/leaderboard.service.js';

export function createLeaderboardController(leaderboardService: LeaderboardService) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      const q = res.locals.validatedQuery as { mode?: string; limit?: number } | undefined;
      const mode = q?.mode ?? (typeof req.query.mode === 'string' ? req.query.mode : undefined);
      const limit =
        q?.limit ?? (typeof req.query.limit === 'string' ? Number(req.query.limit) : 50);
      const entries = await leaderboardService.getGlobalLeaderboard(mode, limit);
      res.json({ ok: true, entries });
    },

    submit: async (req: Request, res: Response): Promise<void> => {
      const user = getAuthUser(res);
      const result = await leaderboardService.submitGlobalScore(
        user,
        res.locals.validatedBody ?? req.body ?? {},
      );
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, entry: result.entry });
    },
  };
}
