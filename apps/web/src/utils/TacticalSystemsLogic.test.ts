import test from 'node:test';
import assert from 'node:assert/strict';
import type { BoxColliderDef } from '../types/game';
import {
  advanceExtractionFlare,
  advanceScorestreakOnKill,
  applyArmorPlateRestore,
  applySelfReviveRecovery,
  canStartArmorPlating,
  collectExtractionIntel,
  computeSquadAllyTarget,
  consumeScorestreak,
  createInitialScorestreakState,
  evaluateLethalHitWithSelfRevive,
  findVaultTarget,
} from './TacticalSystemsLogic';

test('findVaultTarget detects climbable 0.55m-1.85m crates and rejects walls or obstructed ledges', () => {
  const boxes: BoxColliderDef[] = [
    {
      id: 'crate_1',
      center: { x: 0, y: 0.6, z: -1.0 },
      halfExtents: { x: 0.8, y: 0.6, z: 0.6 },
      tag: 'cover',
    },
    {
      id: 'tall_wall',
      center: { x: 5, y: 2.0, z: -1.0 },
      halfExtents: { x: 0.8, y: 2.0, z: 0.6 },
      tag: 'wall',
    },
  ];

  // Facing crate_1 along -Z (height 1.2m -> valid vault)
  const hit = findVaultTarget({ x: 0, y: 0, z: 0 }, 0, -1, boxes);
  assert.equal(hit.canVault, true);
  assert.equal(hit.boxId, 'crate_1');
  assert.ok(hit.landingPos && hit.landingPos.y >= 1.2);

  // Facing tall_wall (height 4.0m -> rejected)
  const wallHit = findVaultTarget({ x: 5, y: 0, z: 0 }, 0, -1, boxes);
  assert.equal(wallHit.canVault, false);

  // Add an overhead ceiling obstacle above crate_1 -> must reject vault
  const blockedBoxes: BoxColliderDef[] = [
    ...boxes,
    {
      id: 'low_ceiling',
      center: { x: 0, y: 2.1, z: -1.0 },
      halfExtents: { x: 1.0, y: 0.2, z: 1.0 },
      tag: 'building',
    },
  ];
  const blocked = findVaultTarget({ x: 0, y: 0, z: 0 }, 0, -1, blockedBoxes);
  assert.equal(blocked.canVault, false);
});

test('scorestreaks unlock at 3 (EMP), 5 (Supply Drop), 7 (Airstrike) and consume cleanly', () => {
  let state = createInitialScorestreakState();
  let lastUnlocked: string | null = null;
  for (let i = 1; i <= 7; i++) {
    const res = advanceScorestreakOnKill(state);
    state = res.next;
    if (res.newlyUnlocked) lastUnlocked = res.newlyUnlocked;
    if (i === 3) assert.equal(res.newlyUnlocked, 'emp');
    if (i === 5) assert.equal(res.newlyUnlocked, 'supply_drop');
    if (i === 7) assert.equal(res.newlyUnlocked, 'airstrike');
  }
  assert.equal(lastUnlocked, 'airstrike');
  assert.equal(state.empReady, true);
  assert.equal(state.supplyDropReady, true);
  assert.equal(state.airstrikeReady, true);

  const empUse = consumeScorestreak(state, 'emp');
  assert.equal(empUse.ok, true);
  assert.equal(empUse.next.empReady, false);
  assert.equal(empUse.next.empActiveSec, 6.0);

  // Double-consumption rejected
  const empAgain = consumeScorestreak(empUse.next, 'emp');
  assert.equal(empAgain.ok, false);
});

test('armor plates and self-revive last stand transitions work accurately', () => {
  assert.equal(canStartArmorPlating(50, 50, 2, false, false), false);
  assert.equal(canStartArmorPlating(10, 50, 0, false, false), false);
  assert.equal(canStartArmorPlating(10, 50, 2, true, false), false);
  assert.equal(canStartArmorPlating(10, 50, 2, false, false), true);

  const plated = applyArmorPlateRestore(20, 50, 2);
  assert.equal(plated.armor, 50);
  assert.equal(plated.armorPlates, 1);
  assert.equal(plated.restored, 30);

  // Lethal hit with self-revive kit enters downed state instead of instant defeat
  assert.equal(evaluateLethalHitWithSelfRevive(0, 1, false).outcome, 'downed');
  assert.equal(evaluateLethalHitWithSelfRevive(0, 0, false).outcome, 'defeat');
  assert.equal(evaluateLethalHitWithSelfRevive(0, 1, true).outcome, 'defeat');

  const revived = applySelfReviveRecovery(100, 50, 1);
  assert.equal(revived.health, 60);
  assert.equal(revived.armor, 25);
  assert.equal(revived.selfReviveKits, 0);
});

test('extraction raid collects 3 intel crates, activates flare, and extracts after 6s hold', () => {
  let st = {
    intelCollected: 0,
    intelTotal: 3,
    extractionActive: false,
    extractionProgress: 0,
    extracted: false,
  };
  let bonusTotal = 0;
  for (let i = 0; i < 3; i++) {
    const res = collectExtractionIntel(st);
    st = res.next;
    bonusTotal += res.creditBonus;
    assert.equal(res.flareActivated, i === 2);
  }
  assert.equal(bonusTotal, 900);
  assert.equal(st.extractionActive, true);

  const half = advanceExtractionFlare(st, true, 3.0);
  assert.equal(half.justExtracted, false);
  assert.ok(half.next.extractionProgress >= 0.49 && half.next.extractionProgress <= 0.51);

  const done = advanceExtractionFlare(half.next, true, 3.2);
  assert.equal(done.justExtracted, true);
  assert.equal(done.next.extracted, true);
});

test('squad AI target solver computes distinct tactical positions for follow, hold, flank, revive', () => {
  const playerPos = { x: 0, y: 0, z: 10 };
  const follow0 = computeSquadAllyTarget('follow', playerPos, 0, 0, null, null);
  const follow1 = computeSquadAllyTarget('follow', playerPos, 0, 1, null, null);
  assert.ok(follow0.x < 0 && follow1.x > 0);
  assert.ok(follow0.z > playerPos.z);

  const hold = computeSquadAllyTarget('hold', playerPos, 0, 0, { x: 12, y: 0, z: -8 }, null);
  assert.ok(Math.abs(hold.x - 9.8) < 0.01);

  const flank = computeSquadAllyTarget('flank', playerPos, 0, 0, null, { x: 0, y: 0, z: -20 });
  assert.ok(flank.z < 0);

  const revive = computeSquadAllyTarget('revive', playerPos, 0, 0, null, null);
  assert.ok(Math.hypot(revive.x - playerPos.x, revive.z - playerPos.z) < 2.5);
});
