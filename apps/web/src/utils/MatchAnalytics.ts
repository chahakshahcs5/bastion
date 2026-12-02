import type { MatchMedal, WeaponMatchStat } from '../types/game';

export interface StarRatingInput {
  outcome: 'victory' | 'defeat';
  accuracyPercent: number;
  damageTaken: number;
  elapsedSeconds: number;
  headshots: number;
  kills: number;
}

export interface StarRatingResult {
  stars: 0 | 1 | 2 | 3;
  criteria: Array<{ label: string; achieved: boolean }>;
}

/**
 * Evaluates 1-3 star mastery rating for a cleared mission:
 * - 1 Star: Mission cleared (Victory)
 * - 2 Stars: Victory + (Accuracy >= 32% OR Damage Taken <= 140)
 * - 3 Stars: Victory + (Accuracy >= 42% OR Headshot rate >= 25%) AND (Damage Taken <= 110 OR Elapsed <= 150s)
 */
export function evaluateLevelStars(input: StarRatingInput): StarRatingResult {
  const victory = input.outcome === 'victory';
  const hsRate = input.kills > 0 ? input.headshots / input.kills : 0;
  const star2Met = victory && (input.accuracyPercent >= 32 || input.damageTaken <= 140);
  const star3Met =
    victory &&
    (input.accuracyPercent >= 42 || hsRate >= 0.25) &&
    (input.damageTaken <= 110 || input.elapsedSeconds <= 150);

  let stars: 0 | 1 | 2 | 3 = 0;
  if (victory) {
    stars = 1;
    if (star2Met) stars = 2;
    if (star2Met && star3Met) stars = 3;
  }

  return {
    stars,
    criteria: [
      { label: 'Clear Operation', achieved: victory },
      { label: 'Sharp Efficiency (32%+ Acc or <=140 DMG)', achieved: star2Met },
      { label: 'Mastery (42%+ Acc / 25% HS & Swift/Low DMG)', achieved: star2Met && star3Met },
    ],
  };
}

export interface MatchMedalInput {
  outcome: 'victory' | 'defeat';
  kills: number;
  headshots: number;
  accuracyPercent: number;
  damageTaken: number;
  highestStreak: number;
  doubleKills: number;
  tripleKills: number;
  longshots: number;
  bossesSlain: number;
  firstBlood: boolean;
  clutchDefuse: boolean;
}

export function evaluateMatchMedals(input: MatchMedalInput): MatchMedal[] {
  const medals: MatchMedal[] = [];

  if (input.firstBlood) {
    medals.push({
      id: 'first_blood',
      title: 'First Blood',
      description: 'Secured the opening elimination.',
      bonusCredits: 40,
      tier: 'bronze',
    });
  }
  if (input.doubleKills > 0) {
    medals.push({
      id: 'double_kill',
      title: input.doubleKills > 1 ? `Double Kill x${input.doubleKills}` : 'Double Kill',
      description: 'Two eliminations within 4 seconds.',
      bonusCredits: 50 * Math.min(3, input.doubleKills),
      tier: 'bronze',
    });
  }
  if (input.tripleKills > 0) {
    medals.push({
      id: 'triple_kill',
      title: input.tripleKills > 1 ? `Triple Kill x${input.tripleKills}` : 'Triple Kill',
      description: 'Three rapid eliminations in 5 seconds.',
      bonusCredits: 100 * Math.min(3, input.tripleKills),
      tier: 'silver',
    });
  }
  if (input.highestStreak >= 5) {
    medals.push({
      id: 'unstoppable',
      title: 'Unstoppable',
      description: `Achieved a ${input.highestStreak}x elimination streak.`,
      bonusCredits: 120,
      tier: 'gold',
    });
  }
  if (input.kills >= 6 && input.accuracyPercent >= 45) {
    medals.push({
      id: 'sharpshooter',
      title: 'Sharpshooter',
      description: `Maintained ${input.accuracyPercent}% accuracy across the match.`,
      bonusCredits: 90,
      tier: 'silver',
    });
  }
  if (input.headshots >= 5) {
    medals.push({
      id: 'headhunter',
      title: 'Headhunter',
      description: `Landed ${input.headshots} precision headshots.`,
      bonusCredits: 100,
      tier: 'silver',
    });
  }
  if (input.longshots > 0) {
    medals.push({
      id: 'longshot',
      title: input.longshots > 1 ? `Longshot x${input.longshots}` : 'Longshot',
      description: 'Eliminated hostile targets from beyond 35 meters.',
      bonusCredits: 60 * Math.min(3, input.longshots),
      tier: 'bronze',
    });
  }
  if (input.outcome === 'victory' && input.damageTaken === 0 && input.kills >= 4) {
    medals.push({
      id: 'flawless',
      title: 'Flawless',
      description: 'Completed the operation without taking any damage.',
      bonusCredits: 200,
      tier: 'gold',
    });
  }
  if (input.bossesSlain > 0) {
    medals.push({
      id: 'titan_slayer',
      title: 'Titan Slayer',
      description: 'Destroyed the TITAN-X Autonomous Mech.',
      bonusCredits: 180 * Math.min(3, input.bossesSlain),
      tier: 'gold',
    });
  }
  if (input.clutchDefuse) {
    medals.push({
      id: 'clutch_defuse',
      title: 'Clutch Defuse',
      description: 'Disarmed the explosive charge under extreme pressure.',
      bonusCredits: 150,
      tier: 'gold',
    });
  }

  return medals;
}

export function finalizeWeaponMatchStats(
  records: Iterable<{
    weaponId: string;
    weaponName: string;
    shotsFired: number;
    shotsHit: number;
    kills: number;
    headshots: number;
    damageDealt: number;
  }>,
): WeaponMatchStat[] {
  const list: WeaponMatchStat[] = [];
  for (const r of records) {
    if (r.shotsFired <= 0 && r.kills <= 0 && r.damageDealt <= 0) continue;
    list.push({
      weaponId: r.weaponId,
      weaponName: r.weaponName,
      shotsFired: r.shotsFired,
      shotsHit: r.shotsHit,
      kills: r.kills,
      headshots: r.headshots,
      damageDealt: Math.round(r.damageDealt),
      accuracyPercent:
        r.shotsFired > 0 ? Math.min(100, Math.round((r.shotsHit / r.shotsFired) * 100)) : 0,
    });
  }
  list.sort((a, b) => b.kills - a.kills || b.damageDealt - a.damageDealt);
  return list;
}
