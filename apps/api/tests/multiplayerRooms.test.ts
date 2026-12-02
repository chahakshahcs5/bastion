import assert from 'node:assert/strict';
import test from 'node:test';
import { MultiplayerRoomManager } from '../src/services/multiplayerRooms.service.js';

test('MultiplayerRoomManager creates 6-char rooms, enforces room isolation, and handles host migration', () => {
  const mgr = new MultiplayerRoomManager();
  const created = mgr.createRoom('p1', 'ALPHA', 'coop', 'bastion_courtyard');
  assert.equal(created.ok, true);
  assert.equal(created.room.code.length, 6);
  assert.equal(created.room.hostId, 'p1');
  assert.equal(created.room.players.length, 1);

  const joined = mgr.joinRoom(created.room.code, 'p2', 'BRAVO');
  assert.equal(joined.ok, true);
  if (joined.ok) {
    assert.equal(joined.room.players.length, 2);
  }

  const rejoined = mgr.joinRoom(created.room.code, 'p2', 'BRAVO-2');
  assert.equal(rejoined.ok, true);
  if (rejoined.ok) {
    assert.equal(rejoined.room.players.length, 2);
    assert.equal(rejoined.room.players[1].callsign, 'BRAVO-2');
  }

  const badJoin = mgr.joinRoom('NOPE99', 'p3', 'CHARLIE');
  assert.equal(badJoin.ok, false);

  const left = mgr.leaveRoom('p1');
  assert.ok(left && left.room);
  assert.equal(left.room.hostId, 'p2');
  assert.equal(left.room.players.length, 1);

  const empty = mgr.leaveRoom('p2');
  assert.ok(empty && empty.room === null);
  assert.equal(mgr.getRoomCount(), 0);
});

test('MultiplayerRoomManager enforces server-authoritative PvP hits and kills only in PvP rooms', () => {
  const mgr = new MultiplayerRoomManager();
  const coop = mgr.createRoom('a1', 'COOP-1', 'coop', 'neon_citadel');
  mgr.joinRoom(coop.room.code, 'a2', 'COOP-2');
  const coopHit = mgr.applyPvpHit('a1', 'a2', 40, false, 'M41');
  assert.equal(coopHit.ok, false);

  const pvp = mgr.createRoom('v1', 'DUEL-1', 'pvp', 'neon_citadel');
  mgr.joinRoom(pvp.room.code, 'v2', 'DUEL-2');
  const hit1 = mgr.applyPvpHit('v1', 'v2', 60, false, 'M41');
  assert.equal(hit1.ok, true);
  if (hit1.ok) {
    assert.equal(hit1.killed, false);
    assert.equal(hit1.remainingHp, 40);
  }

  const hit2 = mgr.applyPvpHit('v1', 'v2', 60, true, 'M41');
  assert.equal(hit2.ok, true);
  if (hit2.ok) {
    assert.equal(hit2.killed, true);
    assert.equal(hit2.remainingHp, 100);
    const attacker = hit2.room.players.find((p) => p.id === 'v1');
    const victim = hit2.room.players.find((p) => p.id === 'v2');
    assert.equal(attacker?.kills, 1);
    assert.equal(victim?.deaths, 1);
  }
});
