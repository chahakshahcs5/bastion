import type { CareerBundle, PlayerProgression } from '@bastion/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    callsign: varchar('callsign', { length: 20 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    passwordSalt: text('password_salt').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_callsign_lower_idx').on(sql`lower(${table.callsign})`)],
);

export const sessions = pgTable(
  'sessions',
  {
    tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_sessions_user').on(table.userId),
    index('idx_sessions_expires_at').on(table.expiresAt),
  ],
);

export const playerSaves = pgTable('player_saves', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  progression: jsonb('progression').$type<PlayerProgression | null>(),
  career: jsonb('career').$type<CareerBundle | null>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const globalLeaderboard = pgTable(
  'global_leaderboard',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    callsign: varchar('callsign', { length: 20 }).notNull(),
    prestigeLevel: integer('prestige_level').notNull().default(0),
    score: integer('score').notNull(),
    kills: integer('kills').notNull(),
    headshots: integer('headshots').notNull(),
    accuracyPercent: integer('accuracy_percent').notNull(),
    modeId: varchar('mode_id', { length: 32 }).notNull(),
    worldId: varchar('world_id', { length: 32 }).notNull(),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    isSeeded: boolean('is_seeded').notNull().default(false),
  },
  (table) => [
    index('idx_leaderboard_score').on(table.score.desc(), table.recordedAt.desc()),
    index('idx_leaderboard_mode').on(table.modeId, table.score.desc()),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type PlayerSaveRow = typeof playerSaves.$inferSelect;
export type GlobalLeaderboardDbRow = typeof globalLeaderboard.$inferSelect;
