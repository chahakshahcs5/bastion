import fs from 'node:fs';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.js';

export type BastionDb = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  pool: Pool;
  db: BastionDb;
  checkHealth: () => Promise<boolean>;
  close: () => Promise<void>;
}

export interface PgSslOptions {
  rejectUnauthorized?: boolean;
  ca?: string;
}

export function buildPgPoolConfig(
  connectionString: string,
  sslOptions: PgSslOptions = {},
): PoolConfig {
  const url = new URL(connectionString);
  const sslMode = url.searchParams.get('sslmode')?.toLowerCase();

  let ssl: PoolConfig['ssl'];
  if (sslMode === 'disable') {
    ssl = false;
    url.searchParams.delete('sslmode');
  } else if (sslMode || sslOptions.ca || sslOptions.rejectUnauthorized !== undefined) {
    url.searchParams.delete('sslmode');
    url.searchParams.delete('uselibpqcompat');

    const caValue = sslOptions.ca
      ? fs.existsSync(sslOptions.ca)
        ? fs.readFileSync(sslOptions.ca, 'utf8')
        : sslOptions.ca
      : undefined;

    const rejectUnauthorized =
      sslOptions.rejectUnauthorized ?? (sslMode === 'verify-full' || Boolean(caValue));

    ssl = caValue ? { ca: caValue, rejectUnauthorized } : { rejectUnauthorized };
  }

  return {
    connectionString: url.toString(),
    ...(ssl !== undefined ? { ssl } : {}),
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
}

export function createDatabase(
  connectionString: string,
  sslOptions: PgSslOptions = {},
): DatabaseConnection {
  const pool = new Pool(buildPgPoolConfig(connectionString, sslOptions));
  pool.on('error', (err) => {
    console.error('PostgreSQL pool error:', err);
  });
  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    async checkHealth(): Promise<boolean> {
      try {
        await db.execute(sql`SELECT 1`);
        return true;
      } catch {
        return false;
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}
