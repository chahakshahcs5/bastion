import http from 'node:http';
import { createApp } from './app.js';
import { getEnv, parseTrustProxy } from './config/env.js';
import { createDatabase } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { seedLeaderboardIfEmpty } from './db/seed.js';
import { DrizzleLeaderboardRepository } from './repositories/leaderboard.repository.js';
import { DrizzleSaveRepository } from './repositories/save.repository.js';
import { DrizzleSessionRepository } from './repositories/session.repository.js';
import { DrizzleUserRepository } from './repositories/user.repository.js';
import { AuthService } from './services/auth.service.js';
import { LeaderboardService } from './services/leaderboard.service.js';
import { MultiplayerRoomManager } from './services/multiplayerRooms.service.js';
import { SyncService } from './services/sync.service.js';
import { attachMultiplayerGateway } from './ws/multiplayer.gateway.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const dbConn = createDatabase(env.DATABASE_URL, {
    rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED,
    ca: env.DATABASE_SSL_CA,
  });

  if (env.AUTO_MIGRATE) {
    await runMigrations(dbConn.db);
  }
  if (env.AUTO_SEED) {
    await seedLeaderboardIfEmpty(dbConn.db);
  }

  const userRepo = new DrizzleUserRepository(dbConn.db);
  const sessionRepo = new DrizzleSessionRepository(dbConn.db);
  const saveRepo = new DrizzleSaveRepository(dbConn.db);
  const leaderboardRepo = new DrizzleLeaderboardRepository(dbConn.db);

  const authService = new AuthService(userRepo, sessionRepo);
  const syncService = new SyncService(saveRepo);
  const leaderboardService = new LeaderboardService(leaderboardRepo);
  const roomManager = new MultiplayerRoomManager();

  const app = createApp({
    checkDbHealth: dbConn.checkHealth,
    authService,
    syncService,
    leaderboardService,
    roomManager,
    security: {
      corsOrigin: env.CORS_ORIGIN,
      trustProxy: parseTrustProxy(env.TRUST_PROXY),
      rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
      rateLimitMax: env.RATE_LIMIT_MAX,
      authRateLimitMax: env.AUTH_RATE_LIMIT_MAX,
      enableRateLimit: env.NODE_ENV !== 'test',
    },
  });

  const httpServer = http.createServer(app);
  const gateway = attachMultiplayerGateway(httpServer, roomManager);

  await new Promise<void>((resolve) => {
    httpServer.listen(env.PORT, env.HOST, () => {
      console.log(`BASTION API+WS listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
      resolve();
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down BASTION API gracefully...`);
    await gateway.close();
    httpServer.closeIdleConnections?.();
    const forceCloseTimer = setTimeout(() => {
      httpServer.closeAllConnections?.();
    }, 5_000);
    forceCloseTimer.unref();
    await new Promise<void>((resolve) => {
      httpServer.close(() => {
        clearTimeout(forceCloseTimer);
        resolve();
      });
    });
    await dbConn.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start BASTION API:', err);
  process.exit(1);
});
