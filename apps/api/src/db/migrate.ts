import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { getEnv } from '../config/env.js';
import { createDatabase, type BastionDb } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrations(db: BastionDb): Promise<void> {
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  await migrate(db, { migrationsFolder });
}

async function main(): Promise<void> {
  const env = getEnv();
  const conn = createDatabase(env.DATABASE_URL, {
    rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED,
    ca: env.DATABASE_SSL_CA,
  });
  try {
    console.log('Running Drizzle migrations...');
    await runMigrations(conn.db);
    console.log('Database migrations completed successfully.');
  } finally {
    await conn.close();
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Database migration failed:', err);
    process.exit(1);
  });
}
