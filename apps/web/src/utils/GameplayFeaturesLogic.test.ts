import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_BOSS_CATALOG,
  GAUNTLET_CARDS,
  OPERATOR_ABILITIES,
  getBiomeBossDefinition,
  getBiomeHazardDefinition,
  getOperatorAbility,
} from '../data/OperatorAbilities';
import { GAME_MODES } from '../data/GameModes';
import {
  addAbilityCharge,
  applyBossPlateDamage,
  canPerformRearTakedown,
  computeGauntletModifiers,
  computeGauntletWaveParams,
  computeJumpPadVelocity,
  computeStealthShotDamage,
  createAbilityRuntime,
  createBiomeHazardRuntime,
  createBossArmorPlates,
  drawGauntletCards,
  interpolateZipline,
  stepAbilityRuntime,
  stepBiomeHazard,
  stepEscortPayloadProgress,
  stepKothHill,
  stepStealthSuspicion,
  stepTurretHeat,
  stepVehicleKinematics,
  tryActivateAbility,
} from './GameplayFeaturesLogic';

test('Operator Abilities: all 9 operators have unique active ultimates & charge/activate cleanly', () => {
  assert.equal(OPERATOR_ABILITIES.length, 9);
  const ghostAbility = getOperatorAbility('ghost');
  assert.equal(ghostAbility.id, 'optical_cloak');

  let rt = createAbilityRuntime('ghost', 80);
  assert.equal(tryActivateAbility(rt).activated, false);

  rt = addAbilityCharge(rt, 30);
  assert.equal(rt.charge, 100);

  const act = tryActivateAbility(rt);
  assert.equal(act.activated, true);
  assert.equal(act.next.charge, 0);
  assert.equal(act.next.activeRemainingSec, ghostAbility.durationSec);

  // Passive charge pauses while active and drains duration
  const ticked = stepAbilityRuntime(act.next, 2.0);
  assert.equal(ticked.activeRemainingSec, ghostAbility.durationSec - 2.0);
  assert.equal(ticked.charge, 0);

  // After expiry, passive recharge resumes
  const expired = stepAbilityRuntime(ticked, ghostAbility.durationSec);
  assert.equal(expired.activeRemainingSec, 0);
  const recharged = stepAbilityRuntime(expired, 5.0, 4.0);
  assert.equal(recharged.charge, 20);
});

test('Roguelike Gauntlet: draws 3 distinct cards and stacks modifiers cleanly', () => {
  assert.ok(GAUNTLET_CARDS.length >= 10);
  const hand = drawGauntletCards(3, [], () => 0.25);
  assert.equal(hand.length, 3);
  assert.equal(new Set(hand.map((c) => c.id)).size, 3);

  const mods = computeGauntletModifiers([
    'vampire_siphon',
    'vampire_siphon',
    'ricochet_rounds',
    'double_jump',
    'executioner_crits',
    'scavenger_surge',
  ]);
  assert.equal(mods.vampireHpOnKill, 32);
  assert.equal(mods.vampireArmorOnKill, 16);
  assert.equal(mods.ricochetDamagePct, 0.45);
  assert.equal(mods.extraAirJumps, 1);
  assert.ok(mods.headshotBonusMult > 1.3);
  assert.equal(mods.autoRefillMagOnKill, true);

  const w3 = computeGauntletWaveParams(3);
  assert.equal(w3.spawnBoss, true);
  assert.ok(w3.hpMult > 1.2);
});

test('Stealth Vision Cones, Suppressed Shot Bonus & Rear Takedown Finisher', () => {
  const enemyPos = { x: 0, y: 0, z: 0 };
  const enemyYaw = 0; // Facing +Z

  // Player directly behind enemy (-Z) crouched: suspicion does NOT rise
  const behindSuspicion = stepStealthSuspicion(0.1, {
    enemyPos,
    enemyYaw,
    playerPos: { x: 0, y: 0, z: -2.2 },
    hasLineOfSight: true,
    playerCrouching: true,
    playerSprinting: false,
    playerCloaked: false,
    detectRange: 26,
    dt: 0.5,
  });
  assert.equal(behindSuspicion, 0);

  // Player directly in front (+Z) standing: suspicion rises quickly
  const frontSuspicion = stepStealthSuspicion(0, {
    enemyPos,
    enemyYaw,
    playerPos: { x: 0, y: 0, z: 8 },
    hasLineOfSight: true,
    playerCrouching: false,
    playerSprinting: false,
    playerCloaked: false,
    detectRange: 26,
    dt: 0.5,
  });
  assert.ok(frontSuspicion > 0.5);

  // Optical Cloak prevents detection even in front
  const cloakedSuspicion = stepStealthSuspicion(0.4, {
    enemyPos,
    enemyYaw,
    playerPos: { x: 0, y: 0, z: 5 },
    hasLineOfSight: true,
    playerCrouching: false,
    playerSprinting: true,
    playerCloaked: true,
    detectRange: 26,
    dt: 0.5,
  });
  assert.ok(cloakedSuspicion < 0.4);

  // Rear takedown allowed behind unalerted enemy within 2.9m, denied in front
  assert.equal(
    canPerformRearTakedown({ x: 0, y: 0, z: -2.0 }, enemyPos, enemyYaw, false, false),
    true,
  );
  assert.equal(
    canPerformRearTakedown({ x: 0, y: 0, z: 2.0 }, enemyPos, enemyYaw, false, false),
    false,
  );
  // Cloaked takedown works from any angle
  assert.equal(
    canPerformRearTakedown({ x: 0, y: 0, z: 2.0 }, enemyPos, enemyYaw, true, true),
    true,
  );

  const suppHit = computeStealthShotDamage(40, true, true, false);
  assert.equal(suppHit.isStealthBonus, true);
  assert.equal(suppHit.damage, 54);
});

test('Destructible Boss Weakpoints & Multi-Biome Boss Catalog', () => {
  const worlds = [
    'bastion_courtyard',
    'obsidian_foundry',
    'frostbite_outpost',
    'neon_citadel',
    'neon_dockyard',
    'verdant_ruins',
    'orbital_deck',
  ] as const;
  const bossNames = new Set(worlds.map((w) => getBiomeBossDefinition(w).name));
  assert.equal(bossNames.size, 7);
  assert.ok(BIOME_BOSS_CATALOG.orbital_deck.assetKey === 'spaceGunship');

  const plates = createBossArmorPlates('obsidian_foundry', 1.0);
  assert.equal(plates.length, 3);
  const hit1 = applyBossPlateDamage(plates, 'plate_left', 100);
  assert.equal(hit1.shattered, false);
  assert.equal(hit1.remainingPlates, 3);

  const hit2 = applyBossPlateDamage(plates, 'plate_left', 200);
  assert.equal(hit2.shattered, true);
  assert.equal(hit2.remainingPlates, 2);
  assert.ok(hit2.bossHpDamage > 150);

  // Shattering all plates exposes core for 2x damage
  applyBossPlateDamage(plates, 'plate_right', 400);
  applyBossPlateDamage(plates, 'plate_core', 400);
  const exposedHit = applyBossPlateDamage(plates, 'plate_core', 100);
  assert.equal(exposedHit.remainingPlates, 0);
  assert.equal(exposedHit.bossHpDamage, 200);
});

test('Dynamic Biome Hazards cycle idle -> warning -> active -> idle', () => {
  assert.equal(getBiomeHazardDefinition('orbital_deck').effectKind, 'low_gravity');
  const hz = createBiomeHazardRuntime('obsidian_foundry');
  assert.equal(hz.phase, 'idle');

  const toWarn = stepBiomeHazard(hz, 25);
  assert.equal(toWarn.phaseChanged, true);
  assert.equal(toWarn.next.phase, 'warning');

  const toActive = stepBiomeHazard(toWarn.next, 6);
  assert.equal(toActive.phaseChanged, true);
  assert.equal(toActive.next.phase, 'active');

  const toIdle = stepBiomeHazard(toActive.next, 15);
  assert.equal(toIdle.phaseChanged, true);
  assert.equal(toIdle.next.phase, 'idle');
});

test('Interactive Mechanics: Jump Pad, Zipline, Turret Overheat & Vehicle Driving', () => {
  const launch = computeJumpPadVelocity(18, 6, 0);
  assert.equal(launch.y, 18);
  assert.ok(launch.z < -5);

  const mid = interpolateZipline({ x: 0, y: 6, z: 0 }, { x: 20, y: 6, z: 0 }, 0.5);
  assert.equal(mid.x, 10);
  assert.ok(mid.y < 6); // Slight cable sag

  // Turret overheats then cools back below 25% to unlock
  let heat = 0;
  let overheated = false;
  for (let i = 0; i < 40; i++) {
    const step = stepTurretHeat(heat, overheated, true, 0.1);
    heat = step.heat;
    overheated = step.overheated;
  }
  assert.equal(overheated, true);
  for (let i = 0; i < 30; i++) {
    const step = stepTurretHeat(heat, overheated, false, 0.1);
    heat = step.heat;
    overheated = step.overheated;
  }
  assert.equal(overheated, false);

  // Vehicle drives forward & steers smoothly within arena bounds
  const v = stepVehicleKinematics({ x: 0, y: 0, z: 0 }, 0, 0, 1, 0.5, 0.5, 36);
  assert.ok(v.speed > 0);
  assert.ok(v.pos.z < 0);
  assert.notEqual(v.yaw, 0);
});

test('New Game Modes: 13 total modes, Escort payload progress & KOTH hill rotation', () => {
  assert.equal(GAME_MODES.length, 13);
  const p1 = stepEscortPayloadProgress(0, true, false, 10);
  assert.equal(p1, 0.25);
  const pBlocked = stepEscortPayloadProgress(p1, true, true, 10);
  assert.equal(pBlocked, p1);

  const k1 = stepKothHill(
    { hillIndex: 0, hillCount: 4, rotationTimerSec: 5, playerScore: 10, enemyScore: 0 },
    true,
    false,
    2,
  );
  assert.equal(k1.hillRotated, false);
  assert.equal(k1.playerScore, 19);

  const kRotate = stepKothHill(
    { hillIndex: 0, hillCount: 4, rotationTimerSec: 1, playerScore: 19, enemyScore: 0 },
    false,
    false,
    2,
  );
  assert.equal(kRotate.hillRotated, true);
  assert.equal(kRotate.hillIndex, 1);
  assert.equal(kRotate.rotationTimerSec, 30);
});
