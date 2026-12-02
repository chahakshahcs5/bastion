import type { CareerBundle, PlayerProgression } from '@bastion/shared';
import { eq, sql } from 'drizzle-orm';
import type { BastionDb } from '../db/index.js';
import { playerSaves } from '../db/schema.js';

export interface PlayerSaveEntity {
  userId: string;
  progression: PlayerProgression | null;
  career: CareerBundle | null;
  updatedAt: Date;
}

export interface SaveRepository {
  findByUserId(userId: string): Promise<PlayerSaveEntity | null>;
  upsert(
    userId: string,
    progression: PlayerProgression | null,
    career: CareerBundle | null,
    updatedAt: Date,
  ): Promise<PlayerSaveEntity>;
}

export class DrizzleSaveRepository implements SaveRepository {
  constructor(private readonly db: BastionDb) {}

  public async findByUserId(userId: string): Promise<PlayerSaveEntity | null> {
    const [row] = await this.db
      .select()
      .from(playerSaves)
      .where(eq(playerSaves.userId, userId))
      .limit(1);
    return row ?? null;
  }

  public async upsert(
    userId: string,
    progression: PlayerProgression | null,
    career: CareerBundle | null,
    updatedAt: Date,
  ): Promise<PlayerSaveEntity> {
    const [row] = await this.db
      .insert(playerSaves)
      .values({
        userId,
        progression,
        career,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: playerSaves.userId,
        set: {
          progression: sql`COALESCE(EXCLUDED.progression, ${playerSaves.progression})`,
          career: sql`COALESCE(EXCLUDED.career, ${playerSaves.career})`,
          updatedAt,
        },
      })
      .returning();
    return row;
  }
}
