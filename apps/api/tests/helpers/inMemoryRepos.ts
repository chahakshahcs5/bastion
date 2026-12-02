import crypto from 'node:crypto';
import type { CareerBundle, GameModeId, GlobalLeaderboardEntry, PlayerProgression } from '@bastion/shared';
import { SEEDED_GLOBAL_SCORES } from '../../src/db/seed.js';
import type {
  CreateLeaderboardInput,
  LeaderboardRepository,
} from '../../src/repositories/leaderboard.repository.js';
import type { PlayerSaveEntity, SaveRepository } from '../../src/repositories/save.repository.js';
import type {
  SessionRepository,
  SessionWithUser,
} from '../../src/repositories/session.repository.js';
import type {
  CreateUserInput,
  UserEntity,
  UserRepository,
} from '../../src/repositories/user.repository.js';

export class InMemoryUserRepository implements UserRepository {
  private readonly rows = new Map<string, UserEntity>();

  public async findByCallsignInsensitive(callsign: string): Promise<UserEntity | null> {
    const target = callsign.toLowerCase();
    for (const user of this.rows.values()) {
      if (user.callsign.toLowerCase() === target) {
        return { ...user };
      }
    }
    return null;
  }

  public async findById(id: string): Promise<UserEntity | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  public async create(input: CreateUserInput): Promise<UserEntity> {
    const entity: UserEntity = {
      id: input.id ?? crypto.randomUUID(),
      callsign: input.callsign,
      passwordHash: input.passwordHash,
      passwordSalt: input.passwordSalt,
      createdAt: input.createdAt,
    };
    this.rows.set(entity.id, entity);
    return { ...entity };
  }
}

export class InMemorySessionRepository implements SessionRepository {
  private readonly rows = new Map<string, { userId: string; expiresAt: Date }>();

  constructor(private readonly users: UserRepository) {}

  public async create(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
    this.rows.set(tokenHash, { userId, expiresAt });
  }

  public async findWithUserByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    const session = this.rows.get(tokenHash);
    if (!session) return null;
    const user = await this.users.findById(session.userId);
    if (!user) return null;
    return { user, expiresAt: session.expiresAt };
  }

  public async deleteByTokenHash(tokenHash: string): Promise<void> {
    this.rows.delete(tokenHash);
  }

  public async pruneExpired(now: Date): Promise<void> {
    for (const [hash, s] of this.rows.entries()) {
      if (s.expiresAt.getTime() < now.getTime()) {
        this.rows.delete(hash);
      }
    }
  }
}

export class InMemorySaveRepository implements SaveRepository {
  private readonly rows = new Map<string, PlayerSaveEntity>();

  public async findByUserId(userId: string): Promise<PlayerSaveEntity | null> {
    const row = this.rows.get(userId);
    return row ? { ...row } : null;
  }

  public async upsert(
    userId: string,
    progression: PlayerProgression | null,
    career: CareerBundle | null,
    updatedAt: Date,
  ): Promise<PlayerSaveEntity> {
    const existing = this.rows.get(userId);
    const next: PlayerSaveEntity = {
      userId,
      progression: progression ?? existing?.progression ?? null,
      career: career ?? existing?.career ?? null,
      updatedAt,
    };
    this.rows.set(userId, next);
    return { ...next };
  }
}

export class InMemoryLeaderboardRepository implements LeaderboardRepository {
  private readonly rows: GlobalLeaderboardEntry[] = [];

  constructor(seedDefaults = true) {
    if (seedDefaults) {
      const now = Date.now();
      for (const s of SEEDED_GLOBAL_SCORES) {
        this.rows.push({
          id: s.id,
          userId: null,
          callsign: s.callsign,
          prestigeLevel: s.prestigeLevel,
          score: s.score,
          kills: s.kills,
          headshots: s.headshots,
          accuracyPercent: s.accuracyPercent,
          modeId: s.modeId,
          worldId: s.worldId,
          outcome: s.outcome,
          timestamp: now - s.offsetMs,
          isSeeded: true,
        });
      }
    }
  }

  public async listTop(limit: number, modeFilter?: GameModeId): Promise<GlobalLeaderboardEntry[]> {
    const filtered = modeFilter
      ? this.rows.filter((r) => r.modeId === modeFilter)
      : [...this.rows];

    filtered.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp);
    return filtered.slice(0, limit).map((r) => ({ ...r }));
  }

  public async insert(input: CreateLeaderboardInput): Promise<GlobalLeaderboardEntry> {
    const entry: GlobalLeaderboardEntry = {
      id: input.id,
      userId: input.userId,
      callsign: input.callsign,
      prestigeLevel: input.prestigeLevel,
      score: input.score,
      kills: input.kills,
      headshots: input.headshots,
      accuracyPercent: input.accuracyPercent,
      modeId: input.modeId,
      worldId: input.worldId,
      outcome: input.outcome,
      timestamp: input.recordedAt.getTime(),
      isSeeded: input.isSeeded,
    };
    this.rows.push(entry);
    return { ...entry };
  }
}
