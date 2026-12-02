import type { Request, Response } from 'express';
import { getAuthUser } from '../middleware/auth.js';
import type { SyncService } from '../services/sync.service.js';

export function createSyncController(syncService: SyncService) {
  return {
    getSave: async (_req: Request, res: Response): Promise<void> => {
      const user = getAuthUser(res);
      const save = await syncService.getPlayerSave(user.id);
      res.json({ ok: true, save });
    },

    putSave: async (req: Request, res: Response): Promise<void> => {
      const user = getAuthUser(res);
      const body = (res.locals.validatedBody ?? req.body ?? {}) as {
        progression?: unknown;
        career?: unknown;
      };
      const result = await syncService.upsertPlayerSave(user.id, body.progression, body.career);
      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, updatedAt: result.updatedAt });
    },
  };
}
