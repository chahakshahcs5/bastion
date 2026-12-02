import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { count } from 'drizzle-orm';
import { getEnv } from '../config/env.js';
import { createDatabase, type BastionDb } from './index.js';
import { globalLeaderboard } from './schema.js';

const __filename = fileURLToPath(import.meta.url);

export const SEEDED_GLOBAL_SCORES = [
  {
    id: 'seed_global_1',
    callsign: 'CMDR. VALKYRIE',
    prestigeLevel: 3,
    score: 18450,
    kills: 48,
    headshots: 24,
    accuracyPercent: 64,
    modeId: 'survival',
    worldId: 'orbital_deck',
    outcome: 'victory',
    offsetMs: 86_400_000 * 4,
  },
  {
    id: 'seed_global_2',
    callsign: 'SPECTRE-9',
    prestigeLevel: 2,
    score: 14920,
    kills: 37,
    headshots: 21,
    accuracyPercent: 59,
    modeId: 'elimination',
    worldId: 'neon_citadel',
    outcome: 'victory',
    offsetMs: 86_400_000 * 3,
  },
  {
    id: 'seed_global_3',
    callsign: 'IRONCLAD-7',
    prestigeLevel: 1,
    score: 12180,
    kills: 34,
    headshots: 14,
    accuracyPercent: 52,
    modeId: 'domination',
    worldId: 'obsidian_foundry',
    outcome: 'victory',
    offsetMs: 86_400_000 * 2,
  },
  {
    id: 'seed_global_4',
    callsign: 'FROSTBITE',
    prestigeLevel: 1,
    score: 10640,
    kills: 29,
    headshots: 17,
    accuracyPercent: 61,
    modeId: 'defusal',
    worldId: 'frostbite_outpost',
    outcome: 'victory',
    offsetMs: 86_400_000,
  },
  {
    id: 'seed_global_5',
    callsign: 'ZERO-VECTOR',
    prestigeLevel: 0,
    score: 8950,
    kills: 25,
    headshots: 12,
    accuracyPercent: 54,
    modeId: 'time_attack',
    worldId: 'neon_dockyard',
    outcome: 'victory',
    offsetMs: 43_200_000,
  },
  {
    id: 'seed_global_6',
    callsign: 'KESTREL-04',
    prestigeLevel: 0,
    score: 7420,
    kills: 20,
    headshots: 9,
    accuracyPercent: 48,
    modeId: 'elimination',
    worldId: 'bastion_courtyard',
    outcome: 'victory',
    offsetMs: 21_600_000,
  },
] as const;

export async function seedLeaderboardIfEmpty(db: BastionDb): Promise<number> {
  const [countRow] = await db.select({ total: count() }).from(globalLeaderboard);
  if ((countRow?.total ?? 0) > 0) {
    return 0;
  }

  const now = Date.now();
  await db
    .insert(globalLeaderboard)
    .values(
      SEEDED_GLOBAL_SCORES.map((row) => ({
        id: row.id,
        userId: null,
        callsign: row.callsign,
        prestigeLevel: row.prestigeLevel,
        score: row.score,
        kills: row.kills,
        headshots: row.headshots,
        accuracyPercent: row.accuracyPercent,
        modeId: row.modeId,
        worldId: row.worldId,
        outcome: row.outcome,
        recordedAt: new Date(now - row.offsetMs),
        isSeeded: true,
      })),
    )
    .onConflictDoNothing();

  return SEEDED_GLOBAL_SCORES.length;
}

async function main(): Promise<void> {
  const env = getEnv();
  const conn = createDatabase(env.DATABASE_URL, {
    rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED,
    ca: env.DATABASE_SSL_CA,
  });
  try {
    const inserted = await seedLeaderboardIfEmpty(conn.db);
    console.log(`Seed complete (inserted ${inserted} default leaderboard rows).`);
  } finally {
    await conn.close();
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Database seed failed:', err);
    process.exit(1);
  });
}
