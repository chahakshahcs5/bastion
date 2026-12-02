import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { SESSION_TTL_MS, sanitizeCallsign, type ServerAccountUser } from '@bastion/shared';
import type { SessionRepository } from '../repositories/session.repository.js';
import type { UserEntity, UserRepository } from '../repositories/user.repository.js';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

// Dummy hash parameters used when callsign does not exist to equalize scrypt work
const DUMMY_SALT = '00000000000000000000000000000000';
const DUMMY_HASH_HEX = '0'.repeat(128);

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const derived = await scryptAsync(password, saltHex, 64);
  return derived.toString('hex');
}

async function verifyPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): Promise<boolean> {
  const actual = await scryptAsync(password, saltHex, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function toUserDto(entity: UserEntity): ServerAccountUser {
  return {
    id: entity.id,
    callsign: entity.callsign,
    createdAt: entity.createdAt.getTime(),
  };
}

export type AuthResult =
  | { ok: true; user: ServerAccountUser; token: string }
  | { ok: false; error: string; status: number };

export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
  ) {}

  public async register(rawCallsign: unknown, rawPassword: unknown): Promise<AuthResult> {
    const callsign = sanitizeCallsign(rawCallsign);
    if (!callsign) {
      return {
        ok: false,
        error: 'Callsign must be 3-20 characters (letters, numbers, spaces, _ or -).',
        status: 400,
      };
    }
    if (typeof rawPassword !== 'string' || rawPassword.length < 6 || rawPassword.length > 72) {
      return {
        ok: false,
        error: 'Passcode must be 6-72 characters.',
        status: 400,
      };
    }

    const existing = await this.users.findByCallsignInsensitive(callsign);
    if (existing) {
      return { ok: false, error: 'Callsign is already registered.', status: 409 };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = await hashPassword(rawPassword, salt);

    try {
      const created = await this.users.create({
        id: crypto.randomUUID(),
        callsign,
        passwordHash: pwHash,
        passwordSalt: salt,
        createdAt: new Date(),
      });
      const token = await this.createSession(created.id);
      return { ok: true, user: toUserDto(created), token };
    } catch (err: unknown) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === '23505') {
        return { ok: false, error: 'Callsign is already registered.', status: 409 };
      }
      throw err;
    }
  }

  public async login(rawCallsign: unknown, rawPassword: unknown): Promise<AuthResult> {
    const callsign = sanitizeCallsign(rawCallsign);
    if (
      !callsign ||
      typeof rawPassword !== 'string' ||
      rawPassword.length < 1 ||
      rawPassword.length > 72
    ) {
      return { ok: false, error: 'Invalid callsign or passcode.', status: 401 };
    }

    const user = await this.users.findByCallsignInsensitive(callsign);
    if (!user) {
      await verifyPassword(rawPassword, DUMMY_SALT, DUMMY_HASH_HEX);
      return { ok: false, error: 'Invalid callsign or passcode.', status: 401 };
    }
    const valid = await verifyPassword(rawPassword, user.passwordSalt, user.passwordHash);
    if (!valid) {
      return { ok: false, error: 'Invalid callsign or passcode.', status: 401 };
    }

    const token = await this.createSession(user.id);
    return { ok: true, user: toUserDto(user), token };
  }

  public async verifySession(
    rawToken: string | null | undefined,
  ): Promise<ServerAccountUser | null> {
    if (
      !rawToken ||
      typeof rawToken !== 'string' ||
      rawToken.length < 16 ||
      rawToken.length > 128
    ) {
      return null;
    }

    const hashed = hashToken(rawToken);
    const match = await this.sessions.findWithUserByTokenHash(hashed);
    if (!match) return null;

    if (match.expiresAt.getTime() < Date.now()) {
      await this.sessions.deleteByTokenHash(hashed);
      return null;
    }

    return toUserDto(match.user);
  }

  public async logout(rawToken: string | null | undefined): Promise<void> {
    if (!rawToken || typeof rawToken !== 'string') return;
    await this.sessions.deleteByTokenHash(hashToken(rawToken));
  }

  private async createSession(userId: string): Promise<string> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const hashed = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    await this.sessions.pruneExpired(now);
    await this.sessions.create(hashed, userId, expiresAt);
    return rawToken;
  }
}
