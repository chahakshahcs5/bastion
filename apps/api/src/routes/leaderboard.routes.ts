import { Router } from 'express';
import { createLeaderboardController } from '../controllers/leaderboard.controller.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AuthService } from '../services/auth.service.js';
import type { LeaderboardService } from '../services/leaderboard.service.js';

export function createLeaderboardRouter(
  authService: AuthService,
  leaderboardService: LeaderboardService,
): Router {
  const router = Router();
  const controller = createLeaderboardController(leaderboardService);
  const requireAuth = createRequireAuth(
    authService,
    'Sign in required to post global scores.',
  );

  router.get('/', asyncHandler(controller.list));
  router.post('/', requireAuth, asyncHandler(controller.submit));

  return router;
}
