import assert from 'node:assert/strict';
import test from 'node:test';
import { PVP_TARGET_KILLS } from '@bastion/shared';
import {
  MultiplayerRoomManager,
  type PvpHitResult,
} from '../src/services/multiplayerRooms.service.js';

test('MultiplayerRoomManager creates 6-char rooms, enforces room isolation, switching, and host migration', () => {
  const mgr = new MultiplayerRoomManager();
  const created = mgr.createRoom(
    'p1',
    'ALPHA',
    'coop',
    'bastion_courtyard',
    'aegis',
    'ak74_raider',
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.room.code.length, 6);
  assert.equal(created.room.hostId, 'p1');
  assert.equal(created.room.players.length, 1);
  assert.equal(created.room.players[0].maxHp, 125);
  assert.equal(created.room.players[0].maxArmor, 100);

  const joined = mgr.joinRoom(created.room.code, 'p2', 'BRAVO', 'vanguard', 'm41_carbine');
  assert.equal(joined.ok, true);
  if (joined.ok) {
    assert.equal(joined.room.players.length, 2);
  }

  const rejoined = mgr.joinRoom(created.room.code, 'p2', 'BRAVO-2', 'specter', 'mp9_viper');
  assert.equal(rejoined.ok, true);
  if (rejoined.ok) {
    assert.equal(rejoined.room.players.length, 2);
    assert.equal(rejoined.room.players[1].callsign, 'BRAVO-2');
    assert.equal(rejoined.room.players[1].operatorId, 'specter');
    assert.equal(rejoined.room.players[1].weaponId, 'mp9_viper');
  }

  const badJoin = mgr.joinRoom('NOPE99', 'p3', 'CHARLIE');
  assert.equal(badJoin.ok, false);

  // Switching rooms returns previous room snapshot for host migration notification
  const switched = mgr.createRoom('p1', 'ALPHA', 'pvp', 'neon_citadel');
  assert.equal(switched.ok, true);
  if (!switched.ok) return;
  assert.ok(switched.leftPrevious?.room);
  assert.equal(switched.leftPrevious.room.hostId, 'p2');
  assert.equal(switched.leftPrevious.room.players.length, 1);

  const emptyOld = mgr.leaveRoom('p2');
  assert.ok(emptyOld && emptyOld.room === null);
  const emptyNew = mgr.leaveRoom('p1');
  assert.ok(emptyNew && emptyNew.room === null);
  assert.equal(mgr.getRoomCount(), 0);
});

test('MultiplayerRoomManager enforces started state, server-authoritative weapon/armor PvP hits, respawns, and win condition', () => {
  const mgr = new MultiplayerRoomManager();
  const coop = mgr.createRoom('a1', 'COOP-1', 'coop', 'neon_citadel');
  assert.equal(coop.ok, true);
  if (!coop.ok) return;
  mgr.joinRoom(coop.room.code, 'a2', 'COOP-2');
  mgr.startMatch('a1');
  const coopHit = mgr.applyPvpHit('a1', 'a2', { weaponId: 'm41_carbine', distance: 10 });
  assert.equal(coopHit.ok, false);

  const pvp = mgr.createRoom('v1', 'DUEL-1', 'pvp', 'neon_citadel', 'vanguard', 'awm_titan');
  assert.equal(pvp.ok, true);
  if (!pvp.ok) return;
  mgr.joinRoom(pvp.room.code, 'v2', 'DUEL-2', 'vanguard', 'm41_carbine');

  // Cannot apply PvP hits in lobby before match starts
  const preStartHit = mgr.applyPvpHit('v1', 'v2', {
    weaponId: 'awm_titan',
    distance: 20,
    isHeadshot: true,
  });
  assert.equal(preStartHit.ok, false);

  const started = mgr.startMatch('v1');
  assert.equal(started.ok, true);

  // First hit uses AWM Titan (135 base) against Vanguard (100 HP / 50 Armor):
  // Armor absorbs min(50, ceil(135*0.65)=88) = 50 -> remaining HP damage = 85 -> HP = 15, Armor = 0
  const hit1 = mgr.applyPvpHit('v1', 'v2', {
    weaponId: 'awm_titan',
    distance: 20,
    isHeadshot: false,
    nowMs: 1_000,
  });
  assert.equal(hit1.ok, true);
  if (hit1.ok) {
    assert.equal(hit1.killed, false);
    assert.equal(hit1.damage, 135);
    assert.equal(hit1.remainingArmor, 0);
    assert.equal(hit1.remainingHp, 15);
  }

  // Immediate follow-up inside bolt-action cooldown is rejected
  const tooFast = mgr.applyPvpHit('v1', 'v2', {
    weaponId: 'awm_titan',
    distance: 20,
    isHeadshot: true,
    nowMs: 1_100,
  });
  assert.equal(tooFast.ok, false);

  // Lethal hit after cooldown kills victim, increments scores, and assigns a safe respawn
  const hit2 = mgr.applyPvpHit('v1', 'v2', {
    weaponId: 'awm_titan',
    distance: 20,
    isHeadshot: true,
    nowMs: 3_000,
  });
  assert.equal(hit2.ok, true);
  if (hit2.ok) {
    assert.equal(hit2.killed, true);
    assert.equal(hit2.remainingHp, 100);
    assert.equal(hit2.remainingArmor, 50);
    assert.ok(hit2.respawnPosition !== null);
    assert.equal(hit2.matchEnded, false);
    const attacker = hit2.room.players.find((p) => p.id === 'v1');
    const victim = hit2.room.players.find((p) => p.id === 'v2');
    assert.equal(attacker?.kills, 1);
    assert.equal(victim?.deaths, 1);
  }

  // Simulate reaching PVP_TARGET_KILLS to trigger authoritative match victory
  let t = 5_000;
  let finalRes: PvpHitResult = hit2;
  for (let k = 1; k < PVP_TARGET_KILLS; k++) {
    t += 3_000;
    finalRes = mgr.applyPvpHit('v1', 'v2', {
      weaponId: 'awm_titan',
      distance: 15,
      isHeadshot: true,
      nowMs: t,
    });
    assert.equal(finalRes.ok, true);
  }
  assert.equal(finalRes.ok, true);
  if (finalRes.ok) {
    assert.equal(finalRes.matchEnded, true);
    assert.equal(finalRes.winnerId, 'v1');
    assert.equal(finalRes.room.started, false);
  }
});

test('MultiplayerRoomManager enforces max room cap, weapon ownership, global gun cooldown, and explosive range', () => {
  const capped = new MultiplayerRoomManager(2);
  const r1 = capped.createRoom('u1', 'ONE');
  const r2 = capped.createRoom('u2', 'TWO');
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);

  const rejected = capped.createRoom('u3', 'THREE');
  assert.equal(rejected.ok, false);

  // Player who is solo host in r1 can still switch rooms at cap because old room vacates
  const switched = capped.createRoom('u1', 'ONE_SWITCHED');
  assert.equal(switched.ok, true);

  // Spoofing gauss_rail while holding p220_sidearm falls back to p220_sidearm (24 base, 16 at 73.5m spawn falloff)
  const mgr = new MultiplayerRoomManager();
  const roomRes = mgr.createRoom('p1', 'PISTOL', 'pvp', 'neon_citadel', 'vanguard', 'p220_sidearm');
  assert.equal(roomRes.ok, true);
  if (!roomRes.ok) return;
  mgr.joinRoom(roomRes.room.code, 'p2', 'TARGET', 'vanguard', 'm41_carbine');
  mgr.startMatch('p1');

  const spoofAttempt = mgr.applyPvpHit('p1', 'p2', {
    weaponId: 'gauss_rail',
    distance: 10,
    isHeadshot: false,
    nowMs: 1_000,
  });
  assert.equal(spoofAttempt.ok, true);
  if (spoofAttempt.ok) {
    assert.equal(spoofAttempt.damage, 16);
    assert.equal(spoofAttempt.weaponName, 'P220 Tactical');
  }

  // Attempting to switch spoofed gun weaponId immediately still respects gun cooldown
  const rapidSwap = mgr.applyPvpHit('p1', 'p2', {
    weaponId: 'm107_barrett',
    distance: 10,
    nowMs: 1_020,
  });
  assert.equal(rapidSwap.ok, false);

  // Out-of-range melee rejected even with spoofed short distance
  mgr.updatePlayerState('p1', { position: { x: -20, y: 0, z: 0 } });
  mgr.updatePlayerState('p2', { position: { x: 20, y: 0, z: 0 } });
  const farMelee = mgr.applyPvpHit('p1', 'p2', {
    weaponId: 'combat_knife',
    distance: 1,
    nowMs: 5_000,
  });
  assert.equal(farMelee.ok, false);

  // Valid auxiliary explosive source works when in range
  const fragHit = mgr.applyPvpHit('p1', 'p2', {
    weaponId: 'frag',
    distance: 1,
    nowMs: 5_000,
  });
  assert.equal(fragHit.ok, true);
});
