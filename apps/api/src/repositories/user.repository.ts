import { eq, sql } from 'drizzle-orm';
import type { BastionDb } from '../db/index.js';
import { users } from '../db/schema.js';

export interface UserEntity {
  id: string;
  callsign: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: Date;
}

export interface CreateUserInput {
  id?: string;
  callsign: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: Date;
}

export interface UserRepository {
  findByCallsignInsensitive(callsign: string): Promise<UserEntity | null>;
  findById(id: string): Promise<UserEntity | null>;
  create(input: CreateUserInput): Promise<UserEntity>;
}

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: BastionDb) {}

  public async findByCallsignInsensitive(callsign: string): Promise<UserEntity | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.callsign}) = lower(${callsign})`)
      .limit(1);
    return row ?? null;
  }

  public async findById(id: string): Promise<UserEntity | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  }

  public async create(input: CreateUserInput): Promise<UserEntity> {
    const [row] = await this.db
      .insert(users)
      .values({
        ...(input.id ? { id: input.id } : {}),
        callsign: input.callsign,
        passwordHash: input.passwordHash,
        passwordSalt: input.passwordSalt,
        createdAt: input.createdAt,
      })
      .returning();
    return row;
  }
}
