import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAttachmentsToWeapon,
  DEFAULT_WEAPON_CUSTOMIZATION,
} from '../data/AttachmentsCatalog';
import { getWeaponById } from '../data/WeaponsCatalog';
import {
  applyMatchToCareer,
  claimDailyContract,
  createDefaultProfile,
  createSeededLeaderboard,
  generateDailyContracts,
  getRankInfo,
  type CareerBundle,
} from '../storage/LocalCareerDB';
import {
  buyGadget,
  buyOrEquipAttachment,
  createDefaultProgression,
  recordWeaponKill,
} from './EconomySystem';
import {
  computePenetrationDamage,
  computeSlideSpeed,
  evaluateMatchOutcome,
  sanitizeSettings,
} from './GameRules';

test('applyAttachmentsToWeapon modifies optic, muzzle, magazine, rail, and procedural camo', () => {
  const base = getWeaponById('m41_carbine');
  const modded = applyAttachmentsToWeapon(base, {
    ...DEFAULT_WEAPON_CUSTOMIZATION,
    optic: 'acog',
    muzzle: 'suppressor',
    mag: 'extended',
    rail: 'laser',
    camo: 'obsidian_gold',
  });

  assert.equal(modded.scopeType, 'acog');
  assert.equal(modded.zoomFovMult, 2.2);
  assert.equal(modded.suppressed, true);
  assert.equal(modded.laserSight, true);
  assert.ok(modded.magSize > base.magSize, 'extended mag should boost mag size');
  assert.ok(modded.spreadHip < base.spreadHip, 'laser sight should tighten hip spread');
  assert.equal(modded.visual.accentColor, 0xfacc15);

  const varScope = applyAttachmentsToWeapon(base, {
    ...DEFAULT_WEAPON_CUSTOMIZATION,
    optic: 'variable8x',
  });
  assert.equal(varScope.scopeType, 'sniper');
  assert.deepEqual(varScope.zoomLevels, [3.0, 6.0, 10.0]);

  const thermalScope = applyAttachmentsToWeapon(base, {
    ...DEFAULT_WEAPON_CUSTOMIZATION,
    optic: 'thermal4x',
  });
  assert.equal(thermalScope.scopeType, 'thermal');
  assert.deepEqual(thermalScope.zoomLevels, [2.0, 4.5]);
});

test('buyGadget, buyOrEquipAttachment, and recordWeaponKill enforce credits and mastery locks', () => {
  let prog = createDefaultProgression();
  const startCredits = prog.credits;

  const gRes = buyGadget(prog, 'uav');
  assert.equal(gRes.ok, true);
  assert.equal(gRes.next.gadgets.uav, prog.gadgets.uav + 1);
  assert.equal(gRes.next.credits, startCredits - 250);
  prog = gRes.next;

  // Enforce mastery lock when masteryKillsRequired > current weapon kills
  const lockedRes = buyOrEquipAttachment(prog, 'm41_carbine', 'camo', 'cobalt_chrome', 0, 5);
  assert.equal(lockedRes.ok, false);

  for (let i = 0; i < 5; i++) {
    prog = recordWeaponKill(prog, 'm41_carbine');
  }
  assert.equal(prog.weaponKills.m41_carbine, 5);

  const unlockedRes = buyOrEquipAttachment(prog, 'm41_carbine', 'camo', 'cobalt_chrome', 0, 5);
  assert.equal(unlockedRes.ok, true);
  assert.equal(unlockedRes.next.weaponConfigs.m41_carbine?.camo, 'cobalt_chrome');
});

test('computePenetrationDamage, computeSlideSpeed, and new mode outcomes behave deterministically', () => {
  assert.equal(computePenetrationDamage(100, 0.65), 65);
  assert.ok(computeSlideSpeed(9, 0) > 12, 'initial slide speed should burst above sprint');
  assert.ok(computeSlideSpeed(9, 1) < 6, 'end of slide should decay smoothly');

  assert.equal(
    evaluateMatchOutcome(100, 0, 12, 'domination', 90, 1, 5, {
      domPlayerScore: 100,
      domEnemyScore: 40,
    }),
    'victory',
  );
  assert.equal(
    evaluateMatchOutcome(100, 0, 12, 'domination', 90, 1, 5, {
      domPlayerScore: 45,
      domEnemyScore: 100,
    }),
    'defeat',
  );
  assert.equal(
    evaluateMatchOutcome(100, 0, 12, 'defusal', 90, 1, 5, {
      bombDefused: true,
      bombTimerSec: 22,
    }),
    'victory',
  );
  assert.equal(
    evaluateMatchOutcome(100, 0, 12, 'defusal', 90, 1, 5, {
      bombDefused: false,
      bombTimerSec: 0,
    }),
    'defeat',
  );
  assert.equal(
    evaluateMatchOutcome(100, 99, 12, 'elimination', 90, 1, 5, {
      worldId: 'target_range',
    }),
    'ongoing',
  );

  const sanitized = sanitizeSettings({ weather: 'blizzard' });
  assert.equal(sanitized.weather, 'blizzard');
});

test('LocalCareerDB pure career progression, daily contracts, achievements, and leaderboard', () => {
  const initial: CareerBundle = {
    profile: createDefaultProfile(),
    contracts: generateDailyContracts('2026-11-25'),
    weeklyContracts: [],
    leaderboard: createSeededLeaderboard(),
    storageEngine: 'LocalStorage',
  };
  assert.equal(initial.contracts.length, 3);
  assert.equal(getRankInfo(0).rank, 1);
  assert.equal(getRankInfo(3200).rank, 5);

  const matchRes = applyMatchToCareer(initial, {
    kills: 16,
    headshots: 10,
    meleeKills: 2,
    gadgetKills: 3,
    bossesSlain: 1,
    destructiblesBroken: 6,
    streak: 6,
    won: true,
    score: 7200,
    accuracyPercent: 62,
    modeId: 'survival',
    worldId: 'bastion_courtyard',
  });

  assert.ok(matchRes.xpEarned > 500);
  assert.ok(matchRes.newlyUnlockedAchievements.some((a) => a.id === 'boss_slayer'));
  assert.ok(matchRes.newlyUnlockedAchievements.some((a) => a.id === 'blade_runner'));
  assert.equal(matchRes.next.leaderboard[0].score, 7200);
  assert.equal(matchRes.next.leaderboard[0].callsign, 'VANGUARD-01');

  const readyContract = matchRes.next.contracts.find((c) => c.progress >= c.target);
  assert.ok(readyContract, 'at least one daily contract should be completed');
  const claimRes = claimDailyContract(matchRes.next, readyContract.id);
  assert.equal(claimRes.ok, true);
  assert.ok(claimRes.credits > 0);
  assert.equal(
    claimRes.next.contracts.find((c) => c.id === readyContract.id)?.claimed,
    true,
  );
});
