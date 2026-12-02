import { leaderboardQuerySchema, submitLeaderboardSchema } from '@bastion/shared';
import { Router } from 'express';
import { createLeaderboardController } from '../controllers/leaderboard.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createRequireAuth } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import type { AuthService } from '../services/auth.service.js';
import type { LeaderboardService } from '../services/leaderboard.service.js';

export function createLeaderboardRouter(
  authService: AuthService,
  leaderboardService: LeaderboardService,
): Router {
  const router = Router();
  const controller = createLeaderboardController(leaderboardService);
  const requireAuth = createRequireAuth(authService, 'Sign in required to post global scores.');

  router.get('/', validateQuery(leaderboardQuerySchema), asyncHandler(controller.list));
  router.post(
    '/',
    requireAuth,
    validateBody(submitLeaderboardSchema),
    asyncHandler(controller.submit),
  );

  return router;
}
