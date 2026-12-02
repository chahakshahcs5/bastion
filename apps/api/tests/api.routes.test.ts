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
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).expect(200);
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);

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

  it('handles WS late-join match_started, room switching broadcast, and session reconnect', async () => {
    const { app, roomManager } = createTestServerApp(true);
    const server = http.createServer(app);
    const gateway = attachMultiplayerGateway(server, roomManager);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

    const connectWs = () =>
      new Promise<{
        ws: WebSocket;
        welcome: { playerId: string; reconnectToken: string };
        queue: Array<Record<string, unknown>>;
        nextMessage: (
          predicate: (m: Record<string, unknown>) => boolean,
        ) => Promise<Record<string, unknown>>;
      }>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const queue: Array<Record<string, unknown>> = [];
        const waiters: Array<{
          pred: (m: Record<string, unknown>) => boolean;
          resolve: (m: Record<string, unknown>) => void;
        }> = [];
        const nextMessage = (pred: (m: Record<string, unknown>) => boolean) => {
          const existingIdx = queue.findIndex(pred);
          if (existingIdx >= 0) {
            const [item] = queue.splice(existingIdx, 1);
            return Promise.resolve(item);
          }
          return new Promise<Record<string, unknown>>((res) => {
            waiters.push({ pred, resolve: res });
          });
        };
        ws.on('error', reject);
        ws.on('message', (raw) => {
          const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
          if (parsed.type === 'welcome') {
            resolve({
              ws,
              welcome: {
                playerId: String(parsed.playerId),
                reconnectToken: String(parsed.reconnectToken),
              },
              queue,
              nextMessage,
            });
            return;
          }
          const waiterIdx = waiters.findIndex((w) => w.pred(parsed));
          if (waiterIdx >= 0) {
            const [w] = waiters.splice(waiterIdx, 1);
            w.resolve(parsed);
          } else {
            queue.push(parsed);
          }
        });
      });

    const host = await connectWs();
    const guest = await connectWs();
    let reconnectedGuest: Awaited<ReturnType<typeof connectWs>> | null = null;

    try {
      // Host creates a Co-op room and starts match before guest joins
      host.ws.send(
        JSON.stringify({
          type: 'create_room',
          callsign: 'HOST_1',
          mode: 'coop',
          worldId: 'bastion_courtyard',
        }),
      );
      const createdMsg = await host.nextMessage((m) => m.type === 'room_state');
      const roomCode = (createdMsg.room as { code: string }).code;

      host.ws.send(JSON.stringify({ type: 'start_match' }));
      await host.nextMessage((m) => m.type === 'match_started');

      // Late-joining guest receives room_state AND match_started
      guest.ws.send(
        JSON.stringify({
          type: 'join_room',
          code: roomCode,
          callsign: 'GUEST_2',
        }),
      );
      const guestStarted = await guest.nextMessage((m) => m.type === 'match_started');
      assert.equal((guestStarted.room as { code: string }).code, roomCode);

      // Guest temporarily drops socket during started match, reconnects and resumes exact playerId
      guest.ws.close();
      await new Promise((r) => setTimeout(r, 40));
      reconnectedGuest = await connectWs();
      reconnectedGuest.ws.send(
        JSON.stringify({
          type: 'resume_session',
          reconnectToken: guest.welcome.reconnectToken,
        }),
      );
      const resumed = await reconnectedGuest.nextMessage((m) => m.type === 'session_resumed');
      assert.equal(resumed.playerId, guest.welcome.playerId);
      assert.equal((resumed.room as { code: string }).code, roomCode);

      // Host switches to a brand new room -> guest in old room gets room_state with host migrated
      host.ws.send(
        JSON.stringify({
          type: 'create_room',
          callsign: 'HOST_1',
          mode: 'pvp',
          worldId: 'neon_citadel',
        }),
      );
      const migratedState = await reconnectedGuest.nextMessage(
        (m) => m.type === 'room_state' && (m.room as { code: string }).code === roomCode,
      );
      assert.equal((migratedState.room as { hostId: string }).hostId, guest.welcome.playerId);

      // Expired / unknown resume token returns session_expired cleanly without crashing server
      reconnectedGuest.ws.send(
        JSON.stringify({
          type: 'resume_session',
          reconnectToken: 'invalid_expired_token_1234',
        }),
      );
      const expired = await reconnectedGuest.nextMessage((m) => m.type === 'session_expired');
      assert.equal(expired.type, 'session_expired');
    } finally {
      host.ws.close();
      guest.ws.close();
      reconnectedGuest?.ws.close();
      await gateway.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects invalid Zod payloads cleanly across auth, sync, and leaderboard routes', async () => {
    const { app } = createTestServerApp(true);

    // Invalid registration returns 400
    await request(app)
      .post('/api/auth/register')
      .send({ callsign: 'x', password: '123' })
      .expect(400);

    // Invalid login returns 401
    await request(app).post('/api/auth/login').send({ callsign: '!!', password: '' }).expect(401);

    const regRes = await request(app)
      .post('/api/auth/register')
      .send({ callsign: 'Validator_1', password: 'password123' })
      .expect(201);
    const token = regRes.body.token as string;

    // Invalid array payload on PUT /api/sync returns 400
    await request(app)
      .put('/api/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({ progression: ['bad'] })
      .expect(400);

    // Invalid leaderboard query limit returns 400
    await request(app).get('/api/leaderboard?limit=999').expect(400);

    // Headshots exceeding kills on POST /api/leaderboard returns 400
    await request(app)
      .post('/api/leaderboard')
      .set('Authorization', `Bearer ${token}`)
      .send({
        prestigeLevel: 0,
        score: 500,
        kills: 2,
        headshots: 5,
        accuracyPercent: 50,
        modeId: 'elimination',
        worldId: 'bastion_courtyard',
        outcome: 'victory',
      })
      .expect(400);
  });
});
