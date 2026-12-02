import { eq, lt } from 'drizzle-orm';
import type { BastionDb } from '../db/index.js';
import { sessions, users } from '../db/schema.js';
import type { UserEntity } from './user.repository.js';

export interface SessionWithUser {
  user: UserEntity;
  expiresAt: Date;
}

export interface SessionRepository {
  create(tokenHash: string, userId: string, expiresAt: Date): Promise<void>;
  findWithUserByTokenHash(tokenHash: string): Promise<SessionWithUser | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  pruneExpired(now: Date): Promise<void>;
}

export class DrizzleSessionRepository implements SessionRepository {
  constructor(private readonly db: BastionDb) {}

  public async create(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
    await this.db.insert(sessions).values({
      tokenHash,
      userId,
      expiresAt,
    });
  }

  public async findWithUserByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    const [row] = await this.db
      .select({
        user: users,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  public async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  public async pruneExpired(now: Date): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, now));
  }
}
