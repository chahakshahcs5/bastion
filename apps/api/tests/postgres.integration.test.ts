import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { getEnv } from '../src/config/env.js';
import { buildPgPoolConfig, createDatabase } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { globalLeaderboard, users } from '../src/db/schema.js';
import { seedLeaderboardIfEmpty } from '../src/db/seed.js';
import { DrizzleLeaderboardRepository } from '../src/repositories/leaderboard.repository.js';
import { DrizzleSaveRepository } from '../src/repositories/save.repository.js';
import { DrizzleSessionRepository } from '../src/repositories/session.repository.js';
import { DrizzleUserRepository } from '../src/repositories/user.repository.js';
import { AuthService } from '../src/services/auth.service.js';
import { LeaderboardService } from '../src/services/leaderboard.service.js';
import { SyncService } from '../src/services/sync.service.js';

const SHOULD_RUN_PG = process.env.RUN_PG_TESTS === 'true';

describe('buildPgPoolConfig SSL resolution', () => {
  it('configures TLS cleanly for sslmode=require without throwing on provider CA chains', () => {
    const cfg = buildPgPoolConfig('postgres://user:pass@pg-host:11976/defaultdb?sslmode=require');
    assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
    assert.equal(cfg.connectionString?.includes('sslmode='), false);

    const strictCfg = buildPgPoolConfig('postgres://user:pass@pg-host:5432/db?sslmode=verify-full');
    assert.deepEqual(strictCfg.ssl, { rejectUnauthorized: true });

    const disabledCfg = buildPgPoolConfig('postgres://user:pass@localhost:5432/db?sslmode=disable');
    assert.equal(disabledCfg.ssl, false);
  });
});

describe('PostgreSQL + Drizzle ORM integration', { skip: !SHOULD_RUN_PG }, () => {
  it('runs migrations, seeds leaderboard, and persists auth/save/leaderboard in Postgres', async () => {
    const env = getEnv();
    const conn = createDatabase(env.DATABASE_URL, {
      rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED,
      ca: env.DATABASE_SSL_CA,
    });

    const callsign = `PGTest_${Date.now().toString().slice(-6)}`;
    let createdUserId: string | null = null;
    let createdScoreId: string | null = null;

    try {
      assert.equal(await conn.checkHealth(), true);
      await runMigrations(conn.db);
      await seedLeaderboardIfEmpty(conn.db);

      const authService = new AuthService(
        new DrizzleUserRepository(conn.db),
        new DrizzleSessionRepository(conn.db),
      );
      const syncService = new SyncService(new DrizzleSaveRepository(conn.db));
      const leaderboardService = new LeaderboardService(
        new DrizzleLeaderboardRepository(conn.db),
      );

      const reg = await authService.register(callsign, 'pgpass123');
      assert.equal(reg.ok, true);
      if (!reg.ok) return;
      createdUserId = reg.user.id;

      const saveRes = await syncService.upsertPlayerSave(
        reg.user.id,
        { credits: 999 },
        { profile: { callsign } },
      );
      assert.equal(saveRes.ok, true);

      const pulled = await syncService.getPlayerSave(reg.user.id);
      assert.equal((pulled?.progression as { credits?: number } | null)?.credits, 999);

      const posted = await leaderboardService.submitGlobalScore(reg.user, {
        prestigeLevel: 0,
        score: 1500,
        kills: 10,
        headshots: 4,
        accuracyPercent: 50,
        modeId: 'elimination',
        worldId: 'bastion_courtyard',
        outcome: 'victory',
      });
      assert.equal(posted.ok, true);
      if (posted.ok) createdScoreId = posted.entry.id;

      const board = await leaderboardService.getGlobalLeaderboard('elimination', 20);
      assert.ok(board.some((e) => e.callsign === callsign));
    } finally {
      if (createdScoreId) {
        await conn.db.delete(globalLeaderboard).where(eq(globalLeaderboard.id, createdScoreId));
      }
      if (createdUserId) {
        await conn.db.delete(users).where(eq(users.id, createdUserId));
      }
      await conn.close();
    }
  });
});
