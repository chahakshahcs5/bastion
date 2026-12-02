import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES } from '../data/GameModes';
import type { BoxColliderDef } from '../types/game';
import {
  FPV_DRONE_COOLDOWN_SEC,
  FPV_DRONE_MAX_BATTERY_SEC,
  OVERCLOCK_COSTS,
  classifyPingTarget,
  createFinalKillcamState,
  createInitialFpvDroneState,
  createInitialStormZone,
  evaluateDayNightCycle,
  findGrappleAnchor,
  formatWeaponOverclockHud,
  getOverclockDamageMultiplier,
  getOverclockRpmMultiplier,
  getStormDamagePerSec,
  isPlayerInDarkPocket,
  isPointOutsideStorm,
  launchFpvDrone,
  rollTieredLootWeapon,
  stepFinalKillcam,
  stepFpvDrone,
  stepGrapplePull,
  stepStormZone,
  upgradeWeaponOverclock,
} from './NextWaveLogic';

test('Grapple Hook finds valid rooftop/wall anchor and pulls player smoothly to arrival', () => {
  const boxes: BoxColliderDef[] = [
    {
      id: 'bunker',
      center: { x: 0, y: 2.5, z: -14 },
      halfExtents: { x: 4, y: 2.5, z: 3 },
      tag: 'building',
    },
  ];
  const miss = findGrappleAnchor({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, boxes);
  assert.equal(miss.hit, false);

  const hit = findGrappleAnchor({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0.25, z: -1 }, boxes);
  assert.equal(hit.hit, true);
  assert.ok(hit.anchor && hit.anchor.z < -9);

  let pos = { x: 0, y: 0, z: 0 };
  let arrived = false;
  for (let i = 0; i < 40 && !arrived; i++) {
    const res = stepGrapplePull(pos, hit.anchor!, 0.05);
    pos = res.nextPos;
    arrived = res.arrived;
  }
  assert.equal(arrived, true);
});

test('Weapon Overclock Bench upgrades STD -> MK.II -> MK.III with elemental mods and credit checks', () => {
  const base = { tier: 0 as const, element: 'none' as const };
  const broke = upgradeWeaponOverclock(base, 200, 1);
  assert.equal(broke.ok, false);

  const mk2 = upgradeWeaponOverclock(base, 1000, 1);
  assert.equal(mk2.ok, true);
  assert.equal(mk2.cost, OVERCLOCK_COSTS[1]);
  assert.equal(mk2.next.tier, 1);
  assert.equal(mk2.next.element, 'cryo');
  assert.equal(getOverclockDamageMultiplier(mk2.next.tier), 1.35);
  assert.equal(getOverclockRpmMultiplier(mk2.next.tier), 1.18);

  const mk3 = upgradeWeaponOverclock(mk2.next, 1000, 2);
  assert.equal(mk3.ok, true);
  assert.equal(mk3.cost, OVERCLOCK_COSTS[2]);
  assert.equal(mk3.next.tier, 2);
  assert.equal(mk3.next.element, 'cryo'); // Preserves chosen elemental infusion
  assert.equal(getOverclockDamageMultiplier(mk3.next.tier), 1.75);

  const maxed = upgradeWeaponOverclock(mk3.next, 5000, 0);
  assert.equal(maxed.ok, false);

  const hud = formatWeaponOverclockHud(mk3.next);
  assert.equal(hud.label, 'MK.III · CRYO');
});

test('Shrinking Storm Zone (Last Operative Standing) shrinks across phases, damages outside ring, and rolls loot', () => {
  assert.equal(GAME_MODES.length, 13);
  assert.ok(GAME_MODES.some((m) => m.id === 'last_standing'));

  let storm = createInitialStormZone(0, 0);
  assert.equal(storm.phase, 1);
  assert.equal(isPointOutsideStorm({ x: 10, y: 0, z: 0 }, storm), false);
  assert.equal(isPointOutsideStorm({ x: 50, y: 0, z: 0 }, storm), true);

  // Advance past initial hold timer -> enters shrinking phase
  storm = stepStormZone(storm, 20);
  assert.equal(storm.shrinking, true);

  // Shrink until phase 2 begins
  for (let i = 0; i < 30; i++) {
    storm = stepStormZone(storm, 0.5);
  }
  assert.ok(storm.phase >= 2);
  assert.ok(storm.radius <= 30.1);
  assert.ok(getStormDamagePerSec(3) > getStormDamagePerSec(1));

  const legendaryGun = rollTieredLootWeapon('legendary', () => 0.1);
  assert.ok(legendaryGun.length > 0);
});

test('FPV Recon Drone launches, flies, drains battery, and enters cooldown', () => {
  const init = createInitialFpvDroneState();
  const launched = launchFpvDrone(init, { x: 0, y: 0, z: 10 }, 0);
  assert.equal(launched.launched, true);
  assert.equal(launched.next.active, true);
  assert.equal(launched.next.batterySec, FPV_DRONE_MAX_BATTERY_SEC);

  const mid = stepFpvDrone(
    launched.next,
    { forward: 1, right: 0, upDown: 1, yawDelta: 0.1, pitchDelta: 0 },
    1.0,
  );
  assert.equal(mid.batteryExpired, false);
  assert.ok(mid.next.position.z < launched.next.position.z);
  assert.ok(mid.next.position.y > launched.next.position.y);

  const expired = stepFpvDrone(
    mid.next,
    { forward: 0, right: 0, upDown: 0, yawDelta: 0, pitchDelta: 0 },
    20.0,
  );
  assert.equal(expired.batteryExpired, true);
  assert.equal(expired.next.active, false);
  assert.equal(expired.next.cooldownSec, FPV_DRONE_COOLDOWN_SEC);

  // Cannot relaunch during cooldown
  const blocked = launchFpvDrone(expired.next, { x: 0, y: 0, z: 10 }, 0);
  assert.equal(blocked.launched, false);
});

test('Day-Night cycle transitions Dusk -> Night and shot-out floodlights create stealth dark pockets', () => {
  const dusk = evaluateDayNightCycle(15, 16.5, 240);
  assert.equal(dusk.phaseLabel, 'DUSK');

  const night = evaluateDayNightCycle(65, 16.5, 240);
  assert.equal(night.phaseLabel, 'NIGHT');
  assert.ok(night.darkness > 0.7);

  const lights = [{ id: 'l1', position: { x: 0, y: 4, z: 0 }, intact: true, radius: 10 }];
  // Standing under intact light -> NOT in dark pocket
  assert.equal(isPlayerInDarkPocket({ x: 1, y: 0, z: 1 }, lights, 0.9, false), false);

  // Shoot out the light -> now in dark stealth pocket (unless flashlight is on!)
  lights[0].intact = false;
  assert.equal(isPlayerInDarkPocket({ x: 1, y: 0, z: 1 }, lights, 0.2, false), true);
  assert.equal(isPlayerInDarkPocket({ x: 1, y: 0, z: 1 }, lights, 0.9, true), false);
});

test('Tactical Ping classification and Slow-Motion Final Killcam lifecycle', () => {
  assert.equal(classifyPingTarget('Heavy Mech', null).kind, 'hostile');
  assert.equal(classifyPingTarget(null, 'Overclock Bench').kind, 'loot');
  assert.equal(classifyPingTarget(null, null).kind, 'move');

  const kc = createFinalKillcamState('VANGUARD-01', 'DUNE BEHEMOTH', 'RAILGUN X-9', true);
  assert.equal(kc.active, true);
  const step1 = stepFinalKillcam(kc, 1.5);
  assert.equal(step1.finished, false);
  const step2 = stepFinalKillcam(step1.next, 2.0);
  assert.equal(step2.finished, true);
  assert.equal(step2.next.active, false);
});
