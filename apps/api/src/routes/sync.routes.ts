import { Router } from 'express';
import { createSyncController } from '../controllers/sync.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AuthService } from '../services/auth.service.js';
import type { SyncService } from '../services/sync.service.js';

export function createSyncRouter(authService: AuthService, syncService: SyncService): Router {
  const router = Router();
  const controller = createSyncController(syncService);
  const requireAuth = createRequireAuth(authService);

  router.get('/', requireAuth, asyncHandler(controller.getSave));
  router.put('/', requireAuth, asyncHandler(controller.putSave));

  return router;
}
