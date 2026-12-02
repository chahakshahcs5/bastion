import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeMutatorMultiplier,
  hasPerk,
  sanitizeMutators,
  sanitizePerks,
} from '../data/PerksAndMutators';
import {
  applyMatchToCareer,
  applyPrestige,
  canEnterPrestige,
  claimDailyContract,
  createDefaultProfile,
  createSeededLeaderboard,
  generateDailyContracts,
  generateWeeklyContracts,
  getIsoWeekKey,
  getPrestigeMultiplier,
  getTodayDateKey,
  type CareerBundle,
} from '../storage/LocalCareerDB';
import {
  createDefaultProgression,
  recordLevelStars,
  renameLoadoutPreset,
  selectLoadoutPreset,
  togglePerk,
} from './EconomySystem';
import { DEFAULT_KEYBINDS, formatKeyCode, sanitizeKeybinds } from './KeybindStore';
import {
  evaluateLevelStars,
  evaluateMatchMedals,
  finalizeWeaponMatchStats,
} from './MatchAnalytics';

describe('New BASTION Tactical Systems', () => {
  it('computes mutator reward multipliers and sanitizes unknown IDs', () => {
    const clean = sanitizeMutators(['headshots_only', 'boss_rush', 'invalid_id']);
    assert.deepEqual(clean, ['headshots_only', 'boss_rush']);
    assert.equal(computeMutatorMultiplier(clean), 2.25); // 1 + 0.50 + 0.75
    assert.equal(computeMutatorMultiplier([]), 1);
  });

  it('enforces max 2 perks and syncs loadout presets', () => {
    let prog = createDefaultProgression();
    assert.equal(prog.equippedPerks.length, 2);
    assert.equal(hasPerk(prog.equippedPerks, 'fast_regen'), true);

    // Toggling a 3rd perk swaps oldest slot cleanly
    const swapped = togglePerk(prog, 'bounty_hunter');
    prog = swapped.next;
    assert.equal(prog.equippedPerks.length, 2);
    assert.equal(hasPerk(prog.equippedPerks, 'bounty_hunter'), true);

    prog = renameLoadoutPreset(prog, 0, 'Night Ops');
    assert.equal(prog.loadoutPresets[0].name, 'Night Ops');

    prog = selectLoadoutPreset(prog, 2);
    assert.equal(prog.activePresetIndex, 2);
    assert.equal(hasPerk(prog.equippedPerks, 'flak_jacket'), true);
    assert.equal(sanitizePerks(['a', 'b', 'dead_silence']).length, 1);
  });

  it('evaluates 1-3 star level ratings and awards credits only on new star records', () => {
    const defeat = evaluateLevelStars({
      outcome: 'defeat',
      accuracyPercent: 80,
      damageTaken: 0,
      elapsedSeconds: 40,
      headshots: 10,
      kills: 10,
    });
    assert.equal(defeat.stars, 0);

    const threeStar = evaluateLevelStars({
      outcome: 'victory',
      accuracyPercent: 52,
      damageTaken: 80,
      elapsedSeconds: 95,
      headshots: 6,
      kills: 12,
    });
    assert.equal(threeStar.stars, 3);

    const prog0 = createDefaultProgression();
    const first = recordLevelStars(prog0, 1, 2);
    assert.equal(first.improved, true);
    assert.equal(first.bonusCredits, 200);
    assert.equal(first.next.levelStars[1], 2);

    // Replaying with 2 stars grants 0 bonus; upgrading to 3 stars grants +100
    const repeat = recordLevelStars(first.next, 1, 2);
    assert.equal(repeat.improved, false);
    assert.equal(repeat.bonusCredits, 0);

    const upgrade = recordLevelStars(first.next, 1, 3);
    assert.equal(upgrade.improved, true);
    assert.equal(upgrade.bonusCredits, 100);
    assert.equal(upgrade.next.levelStars[1], 3);
  });

  it('awards combat medals and aggregates per-weapon stats', () => {
    const medals = evaluateMatchMedals({
      outcome: 'victory',
      kills: 12,
      headshots: 6,
      accuracyPercent: 54,
      damageTaken: 0,
      highestStreak: 6,
      doubleKills: 2,
      tripleKills: 1,
      longshots: 1,
      bossesSlain: 1,
      firstBlood: true,
      clutchDefuse: true,
    });
    const ids = medals.map((m) => m.id);
    assert.ok(ids.includes('first_blood'));
    assert.ok(ids.includes('double_kill'));
    assert.ok(ids.includes('triple_kill'));
    assert.ok(ids.includes('unstoppable'));
    assert.ok(ids.includes('sharpshooter'));
    assert.ok(ids.includes('headhunter'));
    assert.ok(ids.includes('longshot'));
    assert.ok(ids.includes('flawless'));
    assert.ok(ids.includes('titan_slayer'));
    assert.ok(ids.includes('clutch_defuse'));

    const stats = finalizeWeaponMatchStats([
      {
        weaponId: 'm41_carbine',
        weaponName: 'M41 CARBINE',
        shotsFired: 40,
        shotsHit: 22,
        kills: 8,
        headshots: 3,
        damageDealt: 940,
      },
      {
        weaponId: 'p220_sidearm',
        weaponName: 'P220 SIDEARM',
        shotsFired: 0,
        shotsHit: 0,
        kills: 0,
        headshots: 0,
        damageDealt: 0,
      },
    ]);
    assert.equal(stats.length, 1);
    assert.equal(stats[0].accuracyPercent, 55);
  });

  it('tracks weekly contracts and executes Prestige Rank reset with permanent multiplier', () => {
    const weekKey = getIsoWeekKey(new Date('2026-11-25T12:00:00Z'));
    assert.match(weekKey, /^\d{4}-W\d{2}$/);

    let bundle: CareerBundle = {
      profile: { ...createDefaultProfile(), xp: 13000 },
      contracts: generateDailyContracts(getTodayDateKey()),
      weeklyContracts: generateWeeklyContracts(weekKey),
      leaderboard: createSeededLeaderboard(),
      storageEngine: 'LocalStorage',
    };

    assert.equal(canEnterPrestige(bundle.profile), true);
    const pRes = applyPrestige(bundle);
    assert.equal(pRes.ok, true);
    assert.equal(pRes.prestigeLevel, 1);
    assert.equal(pRes.next.profile.xp, 0);
    assert.equal(getPrestigeMultiplier(1), 1.15);

    // Match updates weekly contracts and applies prestige XP boost
    bundle = pRes.next;
    const matchRes = applyMatchToCareer(bundle, {
      kills: 60,
      headshots: 24,
      meleeKills: 2,
      gadgetKills: 10,
      bossesSlain: 1,
      destructiblesBroken: 15,
      streak: 6,
      won: true,
      score: 8000,
      accuracyPercent: 60,
      modeId: 'elimination',
      worldId: 'bastion_courtyard',
    });
    const firstWeekly = matchRes.next.weeklyContracts[0];
    assert.equal(firstWeekly.progress, firstWeekly.target);

    const claim = claimDailyContract(matchRes.next, firstWeekly.id);
    assert.equal(claim.ok, true);
    assert.ok(claim.credits >= 800);
  });

  it('sanitizes and formats custom PC keybinds safely', () => {
    const clean = sanitizeKeybinds({ leanLeft: 'KeyQ', leanRight: 'bad key!' });
    assert.equal(clean.leanLeft, 'KeyQ');
    assert.equal(clean.leanRight, DEFAULT_KEYBINDS.leanRight);
    assert.equal(formatKeyCode('KeyZ'), 'Z');
    assert.equal(formatKeyCode('ShiftLeft'), 'L-SHIFT');
  });
});
