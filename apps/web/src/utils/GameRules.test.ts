import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ENEMY_ARCHETYPES, ENEMY_CATALOG } from '../data/EnemyCatalog';
import { GAME_MODES } from '../data/GameModes';
import { PLAYER_MODELS } from '../data/PlayerModels';
import { THROWABLES_CATALOG } from '../data/ThrowablesCatalog';
import { WEAPONS_CATALOG, getWeaponById } from '../data/WeaponsCatalog';
import { LEVEL_TIERS, WEATHER_CATALOG, WORLDS_CATALOG } from '../data/WorldsCatalog';
import {
  buyOrEquipOperator,
  buyThrowable,
  buyUpgrade,
  buyWeapon,
  createDefaultProgression,
  equipWeaponToSlot,
  getAmmoPackPrice,
  getAmmoPackRounds,
} from './EconomySystem';
import {
  advanceHighestUnlockedLevel,
  applyArmorAndHealthDamage,
  applyReload,
  calculateDamage,
  calculateKillCredits,
  calculateKillScore,
  canReload,
  clampUnlockedLevel,
  computeAccuracyPercent,
  evaluateMatchOutcome,
  getGunGameWeaponId,
  isLevelUnlocked,
  sanitizeSettings,
} from './GameRules';
import { damp, rayIntersectsAABB } from './MathUtils';

test('catalog integrity: 34 weapons, 9 operators, 10 enemies, 8 worlds, 8 weathers, 10 levels, 8 throwables', () => {
  assert.equal(WEAPONS_CATALOG.length, 34, `Expected 34 weapons, got ${WEAPONS_CATALOG.length}`);
  assert.equal(PLAYER_MODELS.length, 9);
  assert.equal(Object.keys(ENEMY_CATALOG).length, 10);
  assert.equal(ALL_ENEMY_ARCHETYPES.length, 10);
  assert.equal(WORLDS_CATALOG.length, 8);
  assert.equal(WEATHER_CATALOG.length, 8);
  assert.equal(LEVEL_TIERS.length, 10);
  assert.equal(GAME_MODES.length, 13);
  assert.equal(THROWABLES_CATALOG.length, 8);

  // Ensure all weapon IDs are unique
  const ids = new Set(WEAPONS_CATALOG.map((w) => w.id));
  assert.equal(ids.size, WEAPONS_CATALOG.length);

  // Ensure all 10 levels deploy across distinct worlds & weathers with unique briefings
  const worldIds = new Set(WORLDS_CATALOG.map((w) => w.id));
  const levelWorlds = new Set(LEVEL_TIERS.map((t) => t.worldId));
  const levelBriefings = new Set(LEVEL_TIERS.map((t) => t.briefing));
  const levelCombos = new Set(LEVEL_TIERS.map((t) => `${t.worldId}|${t.weather}`));
  for (const tier of LEVEL_TIERS) {
    assert.ok(worldIds.has(tier.worldId), `Level ${tier.level} worldId ${tier.worldId} must exist`);
    assert.ok(tier.briefing.length > 20, `Level ${tier.level} must have a briefing`);
    assert.ok(tier.arenaAccentLabel.length > 3, `Level ${tier.level} must have an accent label`);
  }
  assert.ok(
    levelWorlds.size >= 7,
    `Expected >=7 distinct worlds across 10 levels, got ${levelWorlds.size}`,
  );
  assert.equal(levelBriefings.size, 10, 'All 10 levels must have unique briefings');
  assert.equal(levelCombos.size, 10, 'All 10 levels must have unique world+weather combinations');
  assert.ok(
    (LEVEL_TIERS[6].gravityMult ?? 1) < 1,
    'Level 7 Orbital Zero-G should have reduced gravity',
  );
});

test('ammo economy helpers compute category prices and reserve round packs', () => {
  assert.equal(getAmmoPackPrice('pistol'), 45);
  assert.equal(getAmmoPackPrice('assault'), 75);
  assert.equal(getAmmoPackPrice('sniper'), 115);
  const ar = getWeaponById('m41_carbine');
  assert.equal(getAmmoPackRounds(ar), Math.max(ar.magSize * 2, Math.round(ar.maxReserve * 0.5)));
});

test('economy: buying weapons, equipping slots, throwables, operators, upgrades', () => {
  let prog = createDefaultProgression();
  const startCredits = prog.credits;

  const buyRes = buyWeapon(prog, 'ak74_raider');
  assert.equal(buyRes.ok, true);
  assert.equal(buyRes.next.credits, startCredits - 750);
  assert.ok(buyRes.next.unlockedWeapons.includes('ak74_raider'));
  prog = buyRes.next;

  const equipRes = equipWeaponToSlot(prog, 'ak74_raider', 0);
  assert.equal(equipRes.ok, true);
  assert.equal(equipRes.next.loadout[0], 'ak74_raider');
  prog = equipRes.next;

  const nadeRes = buyThrowable(prog, 'frag');
  assert.equal(nadeRes.ok, true);
  assert.equal(nadeRes.next.throwables.frag, 3);
  prog = nadeRes.next;

  // Should reject buying expensive sniper without enough credits
  const failRes = buyWeapon(prog, 'awm_titan');
  assert.equal(failRes.ok, false);

  // Give credits and unlock operator + upgrade
  prog = { ...prog, credits: 5000 };
  const opRes = buyOrEquipOperator(prog, 'wraith');
  assert.equal(opRes.ok, true);
  assert.equal(opRes.next.equippedOperatorId, 'wraith');
  prog = opRes.next;

  const upgRes = buyUpgrade(prog, 'extendedMags');
  assert.equal(upgRes.ok, true);
  assert.equal(upgRes.next.upgrades.extendedMags, true);
});

test('damage calculation, armor absorption, and credit payouts', () => {
  assert.equal(calculateDamage(26, false, 10), 26);
  assert.equal(calculateDamage(26, true, 10), 52);
  const farBody = calculateDamage(26, false, 80);
  assert.ok(farBody < 26 && farBody >= 16);

  const armoredHit = applyArmorAndHealthDamage(100, 50, 20);
  assert.equal(armoredHit.armor, 37);
  assert.equal(armoredHit.health, 93);
  assert.equal(armoredHit.defeated, false);

  const lethalHit = applyArmorAndHealthDamage(10, 0, 20);
  assert.equal(lethalHit.defeated, true);

  assert.ok(calculateKillCredits(120, true, 2, 1.25) > 200);
});

test('reload transfers exact rounds from reserve without exceeding mag size', () => {
  assert.equal(canReload({ inMag: 30, reserve: 90, magSize: 30 }), false);
  assert.equal(canReload({ inMag: 10, reserve: 0, magSize: 30 }), false);
  assert.equal(canReload({ inMag: 12, reserve: 40, magSize: 30 }), true);

  const fullReload = applyReload({ inMag: 12, reserve: 40, magSize: 30 });
  assert.deepEqual(fullReload, { inMag: 30, reserve: 22, magSize: 30 });
});

test('game mode match outcomes and gun game progression', () => {
  assert.equal(evaluateMatchOutcome(100, 12, 12, 'elimination'), 'victory');
  assert.equal(evaluateMatchOutcome(0, 12, 12, 'elimination'), 'defeat');
  assert.equal(evaluateMatchOutcome(80, 5, 12, 'time_attack', 0), 'defeat');
  assert.equal(evaluateMatchOutcome(80, 12, 12, 'time_attack', 20), 'victory');
  assert.equal(evaluateMatchOutcome(80, 0, 12, 'survival', 60, 6, 5), 'victory');
  assert.equal(
    evaluateMatchOutcome(80, 2, 12, 'extraction', 60, 1, 5, { extractionCompleted: false }),
    'ongoing',
  );
  assert.equal(
    evaluateMatchOutcome(80, 2, 12, 'extraction', 60, 1, 5, { extractionCompleted: true }),
    'victory',
  );

  const g0 = getGunGameWeaponId(0);
  const g4 = getGunGameWeaponId(4);
  assert.equal(g0.step, 1);
  assert.equal(g4.step, 3);
  assert.notEqual(g0.weaponId, g4.weaponId);
});

test('accuracy, score, settings sanitizer (incl. 8 weathers, gamepad & opt-in autoBuyAmmo), raycast, and damp', () => {
  assert.equal(calculateKillScore(true, 1), 150);
  assert.equal(computeAccuracyPercent(20, 15), 75);
  const s = sanitizeSettings({
    mouseSensitivity: 99,
    fov: 10,
    cameraMode: 'tps',
    weather: 'eclipse',
    autoBuyAmmo: true,
    gamepadSensitivity: 8,
    gamepadDeadzone: 0.01,
    touchControlsMode: 'on',
    touchSensitivity: 9.5,
    menuMusicEnabled: false,
    musicVolume: 4.2,
  });
  assert.equal(s.mouseSensitivity, 2.5);
  assert.equal(s.fov, 65);
  assert.equal(s.cameraMode, 'tps');
  assert.equal(s.weather, 'eclipse');
  assert.equal(s.autoBuyAmmo, true);
  assert.equal(s.gamepadSensitivity, 3.0);
  assert.equal(s.gamepadDeadzone, 0.05);
  assert.equal(s.touchControlsMode, 'on');
  assert.equal(s.touchSensitivity, 3.0);
  assert.equal(s.menuMusicEnabled, false);
  assert.equal(s.musicVolume, 1.0);

  const defSettings = sanitizeSettings({});
  assert.equal(defSettings.autoBuyAmmo, false);
  assert.equal(defSettings.touchControlsMode, 'auto');
  assert.equal(defSettings.touchSensitivity, 1.2);
  assert.equal(defSettings.menuMusicEnabled, true);
  assert.equal(defSettings.musicVolume, 0.55);

  const hit = rayIntersectsAABB(0, 1, 5, 0, 0, -1, -1, 0, -1, 1, 2, 1, 50);
  assert.ok(Math.abs(hit - 4) < 1e-5);
  assert.ok(damp(0, 10, 8, 0.016) > 0);
});

test('sequential level locking prevents selecting uncleared tiers and unlocks next level on clear', () => {
  assert.equal(isLevelUnlocked(1, 1), true);
  assert.equal(isLevelUnlocked(2, 1), false);
  assert.equal(isLevelUnlocked(10, 1), false);
  assert.equal(clampUnlockedLevel(5, 1), 1);

  const afterClear1 = advanceHighestUnlockedLevel(1, 1);
  assert.equal(afterClear1, 2);
  assert.equal(isLevelUnlocked(2, afterClear1), true);
  assert.equal(isLevelUnlocked(3, afterClear1), false);
  assert.equal(clampUnlockedLevel(4, afterClear1), 2);

  // Replaying an earlier cleared level does not regress highest unlocked
  assert.equal(advanceHighestUnlockedLevel(1, 4), 4);
  // Clearing max level stays capped at 10
  assert.equal(advanceHighestUnlockedLevel(10, 10), 10);
});
