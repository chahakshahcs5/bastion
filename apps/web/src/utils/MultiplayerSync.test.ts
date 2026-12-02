import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  getAllPvpSpawnSlots,
  getMultiplayerSpawnPoint,
  OPERATOR_COMBAT_SPECS,
  WEAPON_COMBAT_SPECS,
  type LiveRoomState,
  type RemoteRoomPlayer,
} from '@bastion/shared';
import { PLAYER_MODELS } from '../data/PlayerModels';
import { WEAPONS_CATALOG } from '../data/WeaponsCatalog';
import { RemotePlayerManager } from '../engine/RemotePlayerManager';

function makeRemotePlayer(overrides: Partial<RemoteRoomPlayer> = {}): RemoteRoomPlayer {
  return {
    id: 'p_remote_1',
    callsign: 'BRAVO',
    operatorId: 'vanguard',
    weaponId: 'm41_carbine',
    ready: true,
    alive: true,
    hp: 100,
    maxHp: 100,
    armor: 50,
    maxArmor: 50,
    position: { x: 0, y: 0, z: -10 },
    yaw: 0,
    pitch: 0,
    crouching: false,
    downed: false,
    kills: 0,
    deaths: 0,
    ...overrides,
  };
}

test('WEAPON_COMBAT_SPECS and OPERATOR_COMBAT_SPECS stay synchronized with web catalogs', () => {
  for (const w of WEAPONS_CATALOG) {
    const spec = WEAPON_COMBAT_SPECS[w.id];
    assert.ok(spec, `Missing shared combat spec for weapon ${w.id}`);
    assert.equal(spec.damage, w.damage, `Damage mismatch on ${w.id}`);
    assert.equal(spec.headshotMult, w.headshotMult, `Headshot mult mismatch on ${w.id}`);
    assert.equal(spec.pellets, w.pellets, `Pellet count mismatch on ${w.id}`);
    assert.equal(spec.rpm, w.rpm, `RPM mismatch on ${w.id}`);
    assert.equal(spec.falloffStart, w.falloffStart, `falloffStart mismatch on ${w.id}`);
    assert.equal(spec.falloffEnd, w.falloffEnd, `falloffEnd mismatch on ${w.id}`);
  }

  for (const op of PLAYER_MODELS) {
    const spec = OPERATOR_COMBAT_SPECS[op.id];
    assert.ok(spec, `Missing shared combat spec for operator ${op.id}`);
    assert.equal(spec.maxHealth, op.maxHealth, `MaxHealth mismatch on ${op.id}`);
    assert.equal(spec.maxArmor, op.maxArmor, `MaxArmor mismatch on ${op.id}`);
  }
});

test('multiplayer spawn slots sit inside arena bounds with distinct PvP teams', () => {
  const slots = getAllPvpSpawnSlots();
  assert.equal(slots.length, 8);
  const p0 = getMultiplayerSpawnPoint('pvp', 0);
  const p1 = getMultiplayerSpawnPoint('pvp', 1);
  const dx = p0.position.x - p1.position.x;
  const dz = p0.position.z - p1.position.z;
  assert.ok(Math.hypot(dx, dz) > 50, 'First two PvP spawn slots must spawn on opposite sides');

  for (let i = 0; i < 8; i++) {
    const coop = getMultiplayerSpawnPoint('coop', i);
    const pvp = getMultiplayerSpawnPoint('pvp', i);
    assert.ok(Math.abs(coop.position.x) <= 42 && Math.abs(coop.position.z) <= 42);
    assert.ok(Math.abs(pvp.position.x) <= 42 && Math.abs(pvp.position.z) <= 42);
  }
});

test('RemotePlayerManager lowers hitboxes when crouching and detects downed Co-op allies', () => {
  const mgr = new RemotePlayerManager();
  assert.ok(mgr.group instanceof THREE.Group);

  const remoteStanding = makeRemotePlayer({
    id: 'p2',
    position: { x: 0, y: 0, z: -10 },
    crouching: false,
  });
  const room: LiveRoomState = {
    code: 'TST001',
    hostId: 'p1',
    mode: 'pvp',
    worldId: 'bastion_courtyard',
    started: true,
    matchVersion: 1,
    targetPvpKills: 10,
    winnerId: null,
    winnerCallsign: null,
    players: [
      makeRemotePlayer({ id: 'p1', callsign: 'ALPHA', position: { x: 0, y: 0, z: 0 } }),
      remoteStanding,
    ],
  };

  mgr.syncFromRoom(room, 'p1');

  // Standing headshot at y = 1.65 hits head
  const standHead = mgr.raycastPvpTarget({ x: 0, y: 1.65, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.ok(standHead);
  assert.equal(standHead.targetId, 'p2');
  assert.equal(standHead.isHeadshot, true);

  // Standing torso at y = 1.05 hits body
  const standBody = mgr.raycastPvpTarget({ x: 0, y: 1.05, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.ok(standBody);
  assert.equal(standBody.isHeadshot, false);

  // Once crouched, high shot at y = 1.65 misses, while y = 1.05 becomes headshot
  mgr.upsert({ ...remoteStanding, crouching: true }, 'p1', true);
  mgr.update(1.0);
  const crouchMiss = mgr.raycastPvpTarget({ x: 0, y: 1.65, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.equal(crouchMiss, null);
  const crouchHead = mgr.raycastPvpTarget({ x: 0, y: 1.05, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.ok(crouchHead);
  assert.equal(crouchHead.isHeadshot, true);

  // PvP radar blip requires proximity, recent fire, or UAV
  const distantSilent = mgr.getRadarBlips({ x: 0, y: 0, z: 30 }, false);
  assert.equal(distantSilent.length, 0);
  mgr.markPlayerFired('p2');
  const revealedByShot = mgr.getRadarBlips({ x: 0, y: 0, z: 30 }, false);
  assert.equal(revealedByShot.length, 1);

  // Co-op downed ally revive detection & alive targets
  mgr.syncFromRoom({ ...room, mode: 'coop' }, 'p1');
  mgr.upsert({ ...remoteStanding, position: { x: 1.5, y: 0, z: 0 }, downed: true }, 'p1', false);
  mgr.update(1.0);
  const reviveTarget = mgr.findNearestDownedAlly({ x: 0, y: 0, z: 0 }, 3.2);
  assert.ok(reviveTarget);
  assert.equal(reviveTarget.id, 'p2');
  assert.equal(mgr.getAliveCoopTargets().length, 1);
  assert.equal(mgr.getAliveCoopTargets()[0].downed, true);

  mgr.clear();
});
