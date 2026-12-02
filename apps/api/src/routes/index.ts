import { Router } from 'express';
import type { AuthService } from '../services/auth.service.js';
import type { LeaderboardService } from '../services/leaderboard.service.js';
import type { MultiplayerRoomManager } from '../services/multiplayerRooms.service.js';
import type { SyncService } from '../services/sync.service.js';
import { createAuthRouter } from './auth.routes.js';
import { createHealthRouter } from './health.routes.js';
import { createLeaderboardRouter } from './leaderboard.routes.js';
import { createRoomsRouter } from './rooms.routes.js';
import { createSyncRouter } from './sync.routes.js';

export interface ApiRouterDependencies {
  checkDbHealth: () => Promise<boolean>;
  authService: AuthService;
  syncService: SyncService;
  leaderboardService: LeaderboardService;
  roomManager: MultiplayerRoomManager;
}

export function createApiRouter(deps: ApiRouterDependencies): Router {
  const router = Router();

  router.use(
    '/health',
    createHealthRouter({ checkDbHealth: deps.checkDbHealth, roomManager: deps.roomManager }),
  );
  router.use('/rooms', createRoomsRouter(deps.roomManager));
  router.use('/auth', createAuthRouter(deps.authService));
  router.use('/sync', createSyncRouter(deps.authService, deps.syncService));
  router.use('/leaderboard', createLeaderboardRouter(deps.authService, deps.leaderboardService));

  return router;
}
