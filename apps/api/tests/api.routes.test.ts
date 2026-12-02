import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/services/auth.service.js';
import { LeaderboardService } from '../src/services/leaderboard.service.js';
import { MultiplayerRoomManager } from '../src/services/multiplayerRooms.service.js';
import { SyncService } from '../src/services/sync.service.js';
import { attachMultiplayerGateway } from '../src/ws/multiplayer.gateway.js';
import {
  InMemoryLeaderboardRepository,
  InMemorySaveRepository,
  InMemorySessionRepository,
  InMemoryUserRepository,
} from './helpers/inMemoryRepos.js';

function createTestServerApp(dbHealthy = true) {
  const users = new InMemoryUserRepository();
  const sessions = new InMemorySessionRepository(users);
  const saves = new InMemorySaveRepository();
  const leaderboard = new InMemoryLeaderboardRepository(true);
  const roomManager = new MultiplayerRoomManager();

  const app = createApp({
    checkDbHealth: async () => dbHealthy,
    authService: new AuthService(users, sessions),
    syncService: new SyncService(saves),
    leaderboardService: new LeaderboardService(leaderboard),
    roomManager,
    security: { enableRateLimit: false },
  });

  return { app, roomManager };
}

describe('HTTP API routes & WebSocket gateway', () => {
  it('serves health, auth lifecycle, cloud sync, leaderboard, and 404 responses', async () => {
    const { app } = createTestServerApp(true);

    const health = await request(app).get('/api/health').expect(200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.db, 'postgresql');
    assert.equal(health.body.dbConnected, true);

    const v1Health = await request(app).get('/api/v1/health').expect(200);
    assert.equal(v1Health.body.ok, true);

    // Unauthenticated sync & leaderboard submission rejected
    await request(app).get('/api/sync').expect(401);
    await request(app).post('/api/leaderboard').send({}).expect(401);

    // Register & verify /me
    const regRes = await request(app)
      .post('/api/auth/register')
      .send({ callsign: 'Ghost_01', password: 'password123' })
      .expect(201);
    assert.equal(regRes.body.ok, true);
    assert.equal(regRes.body.user.callsign, 'Ghost_01');
    const token = regRes.body.token as string;

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assert.equal(meRes.body.user.callsign, 'Ghost_01');

    // Sync save round-trip
    await request(app)
      .put('/api/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({ progression: { credits: 500 }, career: { profile: { callsign: 'Ghost_01' } } })
      .expect(200);

    const pullRes = await request(app)
      .get('/api/sync')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assert.equal(pullRes.body.save.progression.credits, 500);

    // Post global leaderboard score
    const scoreRes = await request(app)
      .post('/api/leaderboard')
      .set('Authorization', `Bearer ${token}`)
      .send({
        prestigeLevel: 1,
        score: 22000,
        kills: 40,
        headshots: 20,
        accuracyPercent: 60,
        modeId: 'gauntlet',
        worldId: 'bastion_courtyard',
        outcome: 'victory',
      })
      .expect(201);
    assert.equal(scoreRes.body.entry.modeId, 'gauntlet');

    const boardRes = await request(app).get('/api/leaderboard?mode=gauntlet').expect(200);
    assert.equal(boardRes.body.entries[0].callsign, 'Ghost_01');

    // Logout revokes token
    await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    // Unknown API route returns 404 JSON
    const notFound = await request(app).get('/api/does-not-exist').expect(404);
    assert.equal(notFound.body.ok, false);
  });

  it('returns 503 on /api/health when PostgreSQL is unreachable', async () => {
    const { app } = createTestServerApp(false);
    const res = await request(app).get('/api/health').expect(503);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.dbConnected, false);
  });

  it('handles real-time WebSocket room creation and public /api/rooms listing', async () => {
    const { app, roomManager } = createTestServerApp(true);
    const server = http.createServer(app);
    const gateway = attachMultiplayerGateway(server, roomManager);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');

    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);

    try {
      const messages: Array<Record<string, unknown>> = [];
      await new Promise<void>((resolve, reject) => {
        ws.on('error', reject);
        ws.on('message', (data) => {
          const parsed = JSON.parse(String(data)) as Record<string, unknown>;
          messages.push(parsed);
          if (parsed.type === 'welcome') {
            ws.send(
              JSON.stringify({
                type: 'create_room',
                callsign: 'VIPER',
                mode: 'coop',
                worldId: 'neon_citadel',
              }),
            );
          } else if (parsed.type === 'room_state') {
            resolve();
          }
        });
      });

      const roomsRes = await request(app).get('/api/rooms').expect(200);
      assert.equal(roomsRes.body.rooms.length, 1);
      assert.equal(roomsRes.body.rooms[0].worldId, 'neon_citadel');
      assert.ok(messages.some((m) => m.type === 'room_state'));
    } finally {
      ws.close();
      await gateway.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
