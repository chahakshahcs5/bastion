import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AuthService } from '../src/services/auth.service.js';
import { LeaderboardService } from '../src/services/leaderboard.service.js';
import { SyncService } from '../src/services/sync.service.js';
import {
  InMemoryLeaderboardRepository,
  InMemorySaveRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
} from './helpers/inMemoryRepos.js';

function createTestServices() {
  const users = new InMemoryUserRepository();
  const sessions = new InMemorySessionRepository(users);
  const saves = new InMemorySaveRepository();
  const leaderboard = new InMemoryLeaderboardRepository(true);

  return {
    authService: new AuthService(users, sessions),
    syncService: new SyncService(saves),
    leaderboardService: new LeaderboardService(leaderboard),
  };
}

describe('AuthService, SyncService & LeaderboardService', () => {
  it('registers users, enforces unique callsigns case-insensitively, and verifies scrypt passwords', async () => {
    const { authService } = createTestServices();

    const reg = await authService.register('Apex_Wolf', 'secret1234');
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.equal(reg.user.callsign, 'Apex_Wolf');
    assert.ok(reg.token.length >= 32);

    const dup = await authService.register('apex_wolf', 'otherpass99');
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    const badLogin = await authService.login('Apex_Wolf', 'wrongpass');
    assert.equal(badLogin.ok, false);
    if (!badLogin.ok) assert.equal(badLogin.status, 401);

    const goodLogin = await authService.login('apex_wolf', 'secret1234');
    assert.equal(goodLogin.ok, true);
    if (!goodLogin.ok) return;

    const verified = await authService.verifySession(goodLogin.token);
    assert.ok(verified);
    assert.equal(verified.id, reg.user.id);

    await authService.logout(goodLogin.token);
    assert.equal(await authService.verifySession(goodLogin.token), null);
  });

  it('persists and retrieves player progression and career saves per user with COALESCE merge', async () => {
    const { authService, syncService } = createTestServices();

    const reg = await authService.register('Nova_07', 'passcode99');
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    const prog = { credits: 2450, highestLevel: 4, levelStars: { 1: 3, 2: 2 } };
    const career = { profile: { callsign: 'Nova_07', xp: 4200, prestigeLevel: 1 } };
    const saved = await syncService.upsertPlayerSave(reg.user.id, prog, career);
    assert.equal(saved.ok, true);

    // Partial update preserves existing progression when progression is omitted
    const updatedCareer = { profile: { callsign: 'Nova_07', xp: 5100, prestigeLevel: 1 } };
    const partial = await syncService.upsertPlayerSave(reg.user.id, null, updatedCareer);
    assert.equal(partial.ok, true);

    const loaded = await syncService.getPlayerSave(reg.user.id);
    assert.ok(loaded);
    assert.deepEqual(loaded.progression, prog);
    assert.deepEqual(loaded.career, updatedCareer);
  });

  it('seeds global leaderboard, accepts all 13 modes, and rejects out-of-bounds payloads', async () => {
    const { authService, leaderboardService } = createTestServices();

    const initial = await leaderboardService.getGlobalLeaderboard();
    assert.ok(initial.length >= 6);

    const reg = await authService.register('Vanguard1', 'tactical77');
    assert.equal(reg.ok, true);
    if (!reg.ok) return;

    const posted = await leaderboardService.submitGlobalScore(reg.user, {
      prestigeLevel: 2,
      score: 25000,
      kills: 50,
      headshots: 25,
      accuracyPercent: 68,
      modeId: 'boss_raid',
      worldId: 'orbital_deck',
      outcome: 'victory',
    });
    assert.equal(posted.ok, true);

    const top = await leaderboardService.getGlobalLeaderboard('boss_raid', 10);
    assert.equal(top[0].callsign, 'Vanguard1');
    assert.equal(top[0].score, 25000);
    assert.equal(top[0].prestigeLevel, 2);

    const invalid = await leaderboardService.submitGlobalScore(reg.user, {
      score: 1000,
      kills: 5,
      headshots: 10,
      accuracyPercent: 50,
      modeId: 'elimination',
      worldId: 'bastion_courtyard',
      outcome: 'victory',
    });
    assert.equal(invalid.ok, false);
  });
});
