import express, { type Express } from 'express';
import { errorHandler, notFoundApiHandler } from './middleware/errorHandler.js';
import { configureSecurityMiddleware, type SecurityOptions } from './middleware/security.js';
import { createApiRouter, type ApiRouterDependencies } from './routes/index.js';

export interface AppDependencies extends ApiRouterDependencies {
  security?: Partial<SecurityOptions>;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  configureSecurityMiddleware(app, {
    corsOrigin: deps.security?.corsOrigin ?? '*',
    trustProxy: deps.security?.trustProxy,
    rateLimitWindowMs: deps.security?.rateLimitWindowMs ?? 60_000,
    rateLimitMax: deps.security?.rateLimitMax ?? 120,
    authRateLimitMax: deps.security?.authRateLimitMax ?? 20,
    enableRateLimit: deps.security?.enableRateLimit ?? true,
  });

  app.use(express.json({ limit: '256kb' }));

  const apiRouter = createApiRouter({
    checkDbHealth: deps.checkDbHealth,
    authService: deps.authService,
    syncService: deps.syncService,
    leaderboardService: deps.leaderboardService,
    roomManager: deps.roomManager,
  });

  app.use('/api/v1', apiRouter);
  app.use('/api', apiRouter);

  app.use('/api', notFoundApiHandler);
  app.use(errorHandler);

  return app;
}
