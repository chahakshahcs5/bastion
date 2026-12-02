import {
  GAME_MODE_IDS,
  WORLD_IDS,
  type AchievementDef,
  type CareerBundle,
  type CareerProfile,
  type ContractMetric,
  type DailyContract,
  type GameModeId,
  type LeaderboardEntry,
  type WorldId,
} from '@bastion/shared';

export type { CareerBundle };

const DB_NAME = 'bastion_career_db_v1';
const DB_VERSION = 1;
const FALLBACK_KEY = 'bastion_local_career_db_fallback_v1';

export const RANK_TITLES: readonly { rank: number; title: string; minXp: number }[] = [
  { rank: 1, title: 'Recruit', minXp: 0 },
  { rank: 2, title: 'Private', minXp: 400 },
  { rank: 3, title: 'Corporal', minXp: 1000 },
  { rank: 4, title: 'Sergeant', minXp: 1900 },
  { rank: 5, title: 'Lieutenant', minXp: 3100 },
  { rank: 6, title: 'Captain', minXp: 4600 },
  { rank: 7, title: 'Major', minXp: 6500 },
  { rank: 8, title: 'Commander', minXp: 9000 },
  { rank: 9, title: 'Vanguard Legend', minXp: 12500 },
];

export const ACHIEVEMENTS_CATALOG: readonly AchievementDef[] = [
  {
    id: 'first_blood',
    title: 'First Blood',
    description: 'Record your first career elimination.',
    rewardCredits: 150,
    rewardXp: 120,
  },
  {
    id: 'sharpshooter',
    title: 'Sharpshooter',
    description: 'Land 10 career headshots.',
    rewardCredits: 300,
    rewardXp: 240,
  },
  {
    id: 'blade_runner',
    title: 'Blade Runner',
    description: 'Eliminate a hostile with a melee knife strike.',
    rewardCredits: 250,
    rewardXp: 200,
  },
  {
    id: 'demolitionist',
    title: 'Demolitionist',
    description: 'Shatter 6 destructible crates or glass panels.',
    rewardCredits: 220,
    rewardXp: 180,
  },
  {
    id: 'tactical_engineer',
    title: 'Tactical Engineer',
    description: 'Score 3 eliminations using gadgets or killstreaks.',
    rewardCredits: 350,
    rewardXp: 260,
  },
  {
    id: 'boss_slayer',
    title: 'Titan Slayer',
    description: 'Defeat the TITAN-X Armored Mech Boss.',
    rewardCredits: 600,
    rewardXp: 500,
  },
  {
    id: 'unstoppable',
    title: 'Unstoppable',
    description: 'Achieve a 5+ elimination streak in a single run.',
    rewardCredits: 320,
    rewardXp: 250,
  },
  {
    id: 'victor',
    title: 'Sector Cleared',
    description: 'Win 3 career matches in any mode.',
    rewardCredits: 400,
    rewardXp: 320,
  },
  {
    id: 'century_club',
    title: 'Century Club',
    description: 'Reach 50 total career eliminations.',
    rewardCredits: 500,
    rewardXp: 400,
  },
  {
    id: 'veteran_officer',
    title: 'Veteran Officer',
    description: 'Reach Career Rank 5 (Lieutenant).',
    rewardCredits: 550,
    rewardXp: 350,
  },
];

export const PRESTIGE_XP_REQUIREMENT = 12500;
export const PRESTIGE_BONUS_PER_LEVEL = 0.15; // +15% CR & XP per Prestige

export function getPrestigeMultiplier(prestigeLevel: number): number {
  const safe = Math.max(0, Math.min(50, Math.floor(prestigeLevel || 0)));
  return Number((1 + safe * PRESTIGE_BONUS_PER_LEVEL).toFixed(2));
}

export function canEnterPrestige(profile: CareerProfile): boolean {
  return profile.xp >= PRESTIGE_XP_REQUIREMENT;
}

export function applyPrestige(bundle: CareerBundle): {
  ok: boolean;
  next: CareerBundle;
  prestigeLevel: number;
  bonusCredits: number;
} {
  if (!canEnterPrestige(bundle.profile)) {
    return {
      ok: false,
      next: bundle,
      prestigeLevel: bundle.profile.prestigeLevel ?? 0,
      bonusCredits: 0,
    };
  }
  const nextPrestige = (bundle.profile.prestigeLevel ?? 0) + 1;
  const bonusCredits = 750 + nextPrestige * 150;
  const nextProfile: CareerProfile = {
    ...bundle.profile,
    xp: 0,
    prestigeLevel: nextPrestige,
    updatedAt: Date.now(),
  };
  return {
    ok: true,
    next: {
      ...bundle,
      profile: nextProfile,
    },
    prestigeLevel: nextPrestige,
    bonusCredits,
  };
}

export function getRankInfo(xp: number): {
  rank: number;
  title: string;
  currentXp: number;
  nextRankXp: number | null;
  progressPct: number;
} {
  let current = RANK_TITLES[0];
  let next: (typeof RANK_TITLES)[number] | null = RANK_TITLES[1];
  for (let i = 0; i < RANK_TITLES.length; i++) {
    if (xp >= RANK_TITLES[i].minXp) {
      current = RANK_TITLES[i];
      next = RANK_TITLES[i + 1] ?? null;
    }
  }
  const progressPct = next
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(((xp - current.minXp) / Math.max(1, next.minXp - current.minXp)) * 100),
        ),
      )
    : 100;
  return {
    rank: current.rank,
    title: current.title,
    currentXp: xp,
    nextRankXp: next ? next.minXp : null,
    progressPct,
  };
}

export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getIsoWeekKey(now = new Date()): string {
  const tmp = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function generateDailyContracts(dateKey: string): DailyContract[] {
  const pool: Array<{
    title: string;
    description: string;
    metric: ContractMetric;
    target: number;
    rewardCredits: number;
    rewardXp: number;
  }> = [
    {
      title: 'Precision Marksman',
      description: 'Score 6 headshots in combat.',
      metric: 'headshots',
      target: 6,
      rewardCredits: 350,
      rewardXp: 240,
    },
    {
      title: 'Sector Sweep',
      description: 'Eliminate 15 hostile combatants.',
      metric: 'kills',
      target: 15,
      rewardCredits: 400,
      rewardXp: 280,
    },
    {
      title: 'Breach & Clear',
      description: 'Destroy 4 crates or glass panels.',
      metric: 'destructibles',
      target: 4,
      rewardCredits: 280,
      rewardXp: 180,
    },
    {
      title: 'Close Quarters',
      description: 'Score 2 melee knife eliminations.',
      metric: 'meleeKills',
      target: 2,
      rewardCredits: 360,
      rewardXp: 250,
    },
    {
      title: 'Tech Superiority',
      description: 'Eliminate 3 hostiles with turrets, mines, or orbital strikes.',
      metric: 'gadgetKills',
      target: 3,
      rewardCredits: 450,
      rewardXp: 300,
    },
    {
      title: 'Mission Accomplished',
      description: 'Win 1 match in any game mode.',
      metric: 'matchesWon',
      target: 1,
      rewardCredits: 420,
      rewardXp: 320,
    },
  ];

  // Deterministic rotation per calendar date
  let seed = 0;
  for (let i = 0; i < dateKey.length; i++) seed = (seed * 31 + dateKey.charCodeAt(i)) >>> 0;
  const picked: DailyContract[] = [];
  for (let i = 0; i < 3; i++) {
    const template = pool[(seed + i * 2) % pool.length];
    picked.push({
      id: `contract_${dateKey}_${i}`,
      dateKey,
      title: template.title,
      description: template.description,
      metric: template.metric,
      target: template.target,
      progress: 0,
      rewardCredits: template.rewardCredits,
      rewardXp: template.rewardXp,
      claimed: false,
    });
  }
  return picked;
}

export function generateWeeklyContracts(weekKey: string): DailyContract[] {
  const pool: Array<{
    title: string;
    description: string;
    metric: ContractMetric;
    target: number;
    rewardCredits: number;
    rewardXp: number;
  }> = [
    {
      title: 'Weekly Vanguard',
      description: 'Eliminate 60 hostile combatants this week.',
      metric: 'kills',
      target: 60,
      rewardCredits: 1100,
      rewardXp: 900,
    },
    {
      title: 'Surgical Precision',
      description: 'Land 24 precision headshots this week.',
      metric: 'headshots',
      target: 24,
      rewardCredits: 1050,
      rewardXp: 850,
    },
    {
      title: 'Campaign Dominance',
      description: 'Win 4 tactical operations this week.',
      metric: 'matchesWon',
      target: 4,
      rewardCredits: 1200,
      rewardXp: 1000,
    },
    {
      title: 'Demolition Spec',
      description: 'Shatter 15 crates or cover panels this week.',
      metric: 'destructibles',
      target: 15,
      rewardCredits: 850,
      rewardXp: 650,
    },
    {
      title: 'Tech Arsenal',
      description: 'Score 10 gadget or killstreak eliminations.',
      metric: 'gadgetKills',
      target: 10,
      rewardCredits: 1150,
      rewardXp: 920,
    },
  ];

  let seed = 0;
  for (let i = 0; i < weekKey.length; i++) seed = (seed * 37 + weekKey.charCodeAt(i)) >>> 0;
  const picked: DailyContract[] = [];
  for (let i = 0; i < 3; i++) {
    const template = pool[(seed + i) % pool.length];
    picked.push({
      id: `weekly_${weekKey}_${i}`,
      dateKey: weekKey,
      title: template.title,
      description: template.description,
      metric: template.metric,
      target: template.target,
      progress: 0,
      rewardCredits: template.rewardCredits,
      rewardXp: template.rewardXp,
      claimed: false,
    });
  }
  return picked;
}

export function createDefaultProfile(): CareerProfile {
  return {
    id: 'primary',
    callsign: 'VANGUARD-01',
    xp: 0,
    prestigeLevel: 0,
    totalKills: 0,
    totalHeadshots: 0,
    totalMeleeKills: 0,
    totalGadgetKills: 0,
    totalBossesSlain: 0,
    totalDestructiblesBroken: 0,
    totalMatches: 0,
    totalWins: 0,
    highestStreak: 0,
    unlockedAchievements: [],
    updatedAt: Date.now(),
  };
}

export function createSeededLeaderboard(): LeaderboardEntry[] {
  const baseTs = Date.now() - 86400 * 1000;
  return [
    {
      id: 'seed_1',
      callsign: 'VALKYRIE',
      score: 6450,
      kills: 32,
      headshots: 14,
      accuracyPercent: 64,
      modeId: 'survival',
      worldId: 'obsidian_foundry',
      outcome: 'victory',
      timestamp: baseTs,
      isSeeded: true,
    },
    {
      id: 'seed_2',
      callsign: 'GHOST-7',
      score: 5120,
      kills: 24,
      headshots: 11,
      accuracyPercent: 58,
      modeId: 'elimination',
      worldId: 'bastion_courtyard',
      outcome: 'victory',
      timestamp: baseTs + 1000,
      isSeeded: true,
    },
    {
      id: 'seed_3',
      callsign: 'IRONCLAD',
      score: 4280,
      kills: 21,
      headshots: 7,
      accuracyPercent: 49,
      modeId: 'domination',
      worldId: 'frostbite_outpost',
      outcome: 'victory',
      timestamp: baseTs + 2000,
      isSeeded: true,
    },
    {
      id: 'seed_4',
      callsign: 'KESTREL',
      score: 3490,
      kills: 18,
      headshots: 9,
      accuracyPercent: 54,
      modeId: 'time_attack',
      worldId: 'neon_citadel',
      outcome: 'victory',
      timestamp: baseTs + 3000,
      isSeeded: true,
    },
    {
      id: 'seed_5',
      callsign: 'CIPHER',
      score: 2740,
      kills: 14,
      headshots: 5,
      accuracyPercent: 46,
      modeId: 'defusal',
      worldId: 'bastion_courtyard',
      outcome: 'victory',
      timestamp: baseTs + 4000,
      isSeeded: true,
    },
    {
      id: 'seed_6',
      callsign: 'NOMAD',
      score: 1850,
      kills: 10,
      headshots: 3,
      accuracyPercent: 41,
      modeId: 'gun_game',
      worldId: 'obsidian_foundry',
      outcome: 'victory',
      timestamp: baseTs + 5000,
      isSeeded: true,
    },
  ];
}

export interface MatchCareerDelta {
  kills: number;
  headshots: number;
  meleeKills: number;
  gadgetKills: number;
  bossesSlain: number;
  destructiblesBroken: number;
  streak: number;
  won: boolean;
  score: number;
  accuracyPercent: number;
  modeId: GameModeId;
  worldId: WorldId;
}

/**
 * Pure career update evaluating XP gain, daily contract increments,
 * newly unlocked achievements, and sorted leaderboard insertion.
 */
export function applyMatchToCareer(
  bundle: CareerBundle,
  delta: MatchCareerDelta & { xpMultiplier?: number },
): {
  next: CareerBundle;
  xpEarned: number;
  newlyUnlockedAchievements: AchievementDef[];
  achievementCredits: number;
} {
  const prestigeMult = getPrestigeMultiplier(bundle.profile.prestigeLevel ?? 0);
  const extraMult =
    typeof delta.xpMultiplier === 'number' && delta.xpMultiplier > 0 ? delta.xpMultiplier : 1;
  const rawBaseXp =
    delta.kills * 35 + delta.headshots * 20 + delta.bossesSlain * 250 + (delta.won ? 220 : 60);
  const baseXp = Math.round(rawBaseXp * prestigeMult * extraMult);

  const p: CareerProfile = {
    ...bundle.profile,
    prestigeLevel: bundle.profile.prestigeLevel ?? 0,
    xp: bundle.profile.xp + baseXp,
    totalKills: bundle.profile.totalKills + delta.kills,
    totalHeadshots: bundle.profile.totalHeadshots + delta.headshots,
    totalMeleeKills: bundle.profile.totalMeleeKills + delta.meleeKills,
    totalGadgetKills: bundle.profile.totalGadgetKills + delta.gadgetKills,
    totalBossesSlain: bundle.profile.totalBossesSlain + delta.bossesSlain,
    totalDestructiblesBroken: bundle.profile.totalDestructiblesBroken + delta.destructiblesBroken,
    totalMatches: bundle.profile.totalMatches + 1,
    totalWins: bundle.profile.totalWins + (delta.won ? 1 : 0),
    highestStreak: Math.max(bundle.profile.highestStreak, delta.streak),
    unlockedAchievements: [...bundle.profile.unlockedAchievements],
    updatedAt: Date.now(),
  };

  // Update Daily & Weekly Contracts
  const metricValues: Record<ContractMetric, number> = {
    kills: delta.kills,
    headshots: delta.headshots,
    meleeKills: delta.meleeKills,
    destructibles: delta.destructiblesBroken,
    matchesWon: delta.won ? 1 : 0,
    gadgetKills: delta.gadgetKills,
  };
  const nextContracts = bundle.contracts.map((c) => ({
    ...c,
    progress: Math.min(c.target, c.progress + (metricValues[c.metric] ?? 0)),
  }));
  const currentWeekly =
    Array.isArray(bundle.weeklyContracts) && bundle.weeklyContracts.length > 0
      ? bundle.weeklyContracts
      : generateWeeklyContracts(getIsoWeekKey());
  const nextWeeklyContracts = currentWeekly.map((c) => ({
    ...c,
    progress: Math.min(c.target, c.progress + (metricValues[c.metric] ?? 0)),
  }));

  // Evaluate achievements
  const newlyUnlocked: AchievementDef[] = [];
  let achievementCredits = 0;
  let achievementXp = 0;

  const checkAch = (id: string, condition: boolean) => {
    if (!condition || p.unlockedAchievements.includes(id)) return;
    const def = ACHIEVEMENTS_CATALOG.find((a) => a.id === id);
    if (!def) return;
    p.unlockedAchievements.push(id);
    newlyUnlocked.push(def);
    achievementCredits += def.rewardCredits;
    achievementXp += def.rewardXp;
  };

  checkAch('first_blood', p.totalKills >= 1);
  checkAch('sharpshooter', p.totalHeadshots >= 10);
  checkAch('blade_runner', p.totalMeleeKills >= 1);
  checkAch('demolitionist', p.totalDestructiblesBroken >= 6);
  checkAch('tactical_engineer', p.totalGadgetKills >= 3);
  checkAch('boss_slayer', p.totalBossesSlain >= 1);
  checkAch('unstoppable', p.highestStreak >= 5);
  checkAch('victor', p.totalWins >= 3);
  checkAch('century_club', p.totalKills >= 50);
  p.xp += achievementXp;
  checkAch('veteran_officer', getRankInfo(p.xp).rank >= 5);

  // Add Leaderboard entry (skip 0-score range runs)
  const nextLeaderboard = [...bundle.leaderboard];
  if (delta.score > 0 || delta.kills > 0) {
    nextLeaderboard.push({
      id: `run_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      callsign: p.callsign,
      score: delta.score,
      kills: delta.kills,
      headshots: delta.headshots,
      accuracyPercent: delta.accuracyPercent,
      modeId: delta.modeId,
      worldId: delta.worldId,
      outcome: delta.won ? 'victory' : 'defeat',
      timestamp: Date.now(),
    });
    nextLeaderboard.sort((a, b) => b.score - a.score);
  }

  return {
    next: {
      ...bundle,
      profile: p,
      contracts: nextContracts,
      weeklyContracts: nextWeeklyContracts,
      leaderboard: nextLeaderboard.slice(0, 40),
    },
    xpEarned: baseXp + achievementXp,
    newlyUnlockedAchievements: newlyUnlocked,
    achievementCredits,
  };
}

export function claimDailyContract(
  bundle: CareerBundle,
  contractId: string,
): { ok: boolean; next: CareerBundle; credits: number; xp: number } {
  const dailyTarget = bundle.contracts.find((c) => c.id === contractId);
  if (dailyTarget && !dailyTarget.claimed && dailyTarget.progress >= dailyTarget.target) {
    const nextContracts = bundle.contracts.map((c) =>
      c.id === contractId ? { ...c, claimed: true } : c,
    );
    const nextProfile: CareerProfile = {
      ...bundle.profile,
      xp: bundle.profile.xp + dailyTarget.rewardXp,
      updatedAt: Date.now(),
    };
    return {
      ok: true,
      next: {
        ...bundle,
        profile: nextProfile,
        contracts: nextContracts,
      },
      credits: dailyTarget.rewardCredits,
      xp: dailyTarget.rewardXp,
    };
  }

  const weeklyTarget = (bundle.weeklyContracts ?? []).find((c) => c.id === contractId);
  if (weeklyTarget && !weeklyTarget.claimed && weeklyTarget.progress >= weeklyTarget.target) {
    const nextWeekly = bundle.weeklyContracts.map((c) =>
      c.id === contractId ? { ...c, claimed: true } : c,
    );
    const nextProfile: CareerProfile = {
      ...bundle.profile,
      xp: bundle.profile.xp + weeklyTarget.rewardXp,
      updatedAt: Date.now(),
    };
    return {
      ok: true,
      next: {
        ...bundle,
        profile: nextProfile,
        weeklyContracts: nextWeekly,
      },
      credits: weeklyTarget.rewardCredits,
      xp: weeklyTarget.rewardXp,
    };
  }

  return { ok: false, next: bundle, credits: 0, xp: 0 };
}

// =========================================================================
// INDEXEDDB STORAGE ENGINE (WITH AUTOMATIC LOCALSTORAGE FALLBACK)
// =========================================================================

function openCareerIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('profile')) {
        db.createObjectStore('profile', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('contracts')) {
        db.createObjectStore('contracts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('leaderboard')) {
        db.createObjectStore('leaderboard', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

function writeBundleToIDB(db: IDBDatabase, bundle: CareerBundle): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['profile', 'contracts', 'leaderboard'], 'readwrite');
    const pStore = tx.objectStore('profile');
    pStore.put(bundle.profile);

    const cStore = tx.objectStore('contracts');
    cStore.clear();
    for (const c of bundle.contracts) cStore.put(c);
    for (const w of bundle.weeklyContracts) cStore.put(w);

    const lStore = tx.objectStore('leaderboard');
    lStore.clear();
    for (const l of bundle.leaderboard) lStore.put(l);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const VALID_MODES = new Set<string>(GAME_MODE_IDS);
const VALID_WORLDS = new Set<string>(WORLD_IDS);
const VALID_CONTRACT_METRICS = new Set<ContractMetric>([
  'kills',
  'headshots',
  'meleeKills',
  'destructibles',
  'matchesWon',
  'gadgetKills',
]);

function nonNegInt(val: unknown, fallback = 0, max = 2_000_000_000): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(val)));
}

function sanitizeContractsList(
  raw: unknown,
  dateKey: string,
  fallbackFn: (key: string) => DailyContract[],
): DailyContract[] {
  if (!Array.isArray(raw) || raw.length !== 3) return fallbackFn(dateKey);
  if ((raw[0] as Partial<DailyContract> | undefined)?.dateKey !== dateKey)
    return fallbackFn(dateKey);
  const out: DailyContract[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<DailyContract> | null | undefined;
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.id !== 'string' ||
      typeof item.title !== 'string' ||
      !VALID_CONTRACT_METRICS.has(item.metric as ContractMetric)
    ) {
      return fallbackFn(dateKey);
    }
    const target = Math.max(1, nonNegInt(item.target, 1, 10_000));
    out.push({
      id: item.id.slice(0, 48),
      dateKey,
      title: item.title.slice(0, 64),
      description: typeof item.description === 'string' ? item.description.slice(0, 140) : '',
      metric: item.metric as ContractMetric,
      target,
      progress: Math.min(target, nonNegInt(item.progress, 0, target)),
      rewardCredits: nonNegInt(item.rewardCredits, 250, 50_000),
      rewardXp: nonNegInt(item.rewardXp, 200, 50_000),
      claimed: Boolean(item.claimed),
    });
  }
  return out;
}

export function sanitizeCareerBundle(
  raw: unknown,
  storageEngine: 'IndexedDB' | 'LocalStorage' = 'LocalStorage',
): CareerBundle {
  const today = getTodayDateKey();
  const weekKey = getIsoWeekKey();
  const defProfile = createDefaultProfile();
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<CareerBundle>) : {};
  const rawProf =
    obj.profile && typeof obj.profile === 'object' && !Array.isArray(obj.profile)
      ? (obj.profile as Partial<CareerProfile>)
      : {};

  const cleanCallsign =
    typeof rawProf.callsign === 'string'
      ? rawProf.callsign
          .trim()
          .replace(/[^A-Za-z0-9 _-]/g, '')
          .slice(0, 20)
      : '';

  const profile: CareerProfile = {
    id: 'primary',
    callsign: cleanCallsign.length >= 2 ? cleanCallsign : defProfile.callsign,
    xp: nonNegInt(rawProf.xp, defProfile.xp, 50_000_000),
    prestigeLevel: nonNegInt(rawProf.prestigeLevel, defProfile.prestigeLevel, 50),
    totalKills: nonNegInt(rawProf.totalKills, 0, 10_000_000),
    totalHeadshots: nonNegInt(rawProf.totalHeadshots, 0, 10_000_000),
    totalMeleeKills: nonNegInt(rawProf.totalMeleeKills, 0, 10_000_000),
    totalGadgetKills: nonNegInt(rawProf.totalGadgetKills, 0, 10_000_000),
    totalBossesSlain: nonNegInt(rawProf.totalBossesSlain, 0, 1_000_000),
    totalDestructiblesBroken: nonNegInt(rawProf.totalDestructiblesBroken, 0, 10_000_000),
    totalMatches: nonNegInt(rawProf.totalMatches, 0, 1_000_000),
    totalWins: nonNegInt(rawProf.totalWins, 0, 1_000_000),
    highestStreak: nonNegInt(rawProf.highestStreak, 0, 100_000),
    unlockedAchievements: Array.isArray(rawProf.unlockedAchievements)
      ? Array.from(
          new Set(
            rawProf.unlockedAchievements.filter(
              (a): a is string => typeof a === 'string' && a.length > 0 && a.length <= 48,
            ),
          ),
        )
      : [],
    updatedAt: nonNegInt(rawProf.updatedAt, Date.now(), 9_999_999_999_999),
  };

  const contracts = sanitizeContractsList(obj.contracts, today, generateDailyContracts);
  const weeklyContracts = sanitizeContractsList(
    obj.weeklyContracts,
    weekKey,
    generateWeeklyContracts,
  );

  const leaderboardRaw = Array.isArray(obj.leaderboard) ? obj.leaderboard : [];
  const leaderboard: LeaderboardEntry[] = [];
  for (const row of leaderboardRaw.slice(0, 60)) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Partial<LeaderboardEntry>;
    if (
      typeof r.id !== 'string' ||
      typeof r.callsign !== 'string' ||
      !VALID_MODES.has(String(r.modeId)) ||
      !VALID_WORLDS.has(String(r.worldId))
    ) {
      continue;
    }
    leaderboard.push({
      id: r.id.slice(0, 48),
      callsign: r.callsign.trim().slice(0, 20) || 'OPERATIVE',
      score: nonNegInt(r.score, 0, 2_000_000),
      kills: nonNegInt(r.kills, 0, 5_000),
      headshots: nonNegInt(r.headshots, 0, 5_000),
      accuracyPercent: Math.min(100, nonNegInt(r.accuracyPercent, 0, 100)),
      modeId: r.modeId as GameModeId,
      worldId: r.worldId as WorldId,
      outcome: r.outcome === 'victory' ? 'victory' : 'defeat',
      timestamp: nonNegInt(r.timestamp, Date.now(), 9_999_999_999_999),
      ...(r.isSeeded ? { isSeeded: true } : {}),
    });
  }

  return {
    profile,
    contracts,
    weeklyContracts,
    leaderboard:
      leaderboard.length > 0
        ? leaderboard.sort((a, b) => b.score - a.score)
        : createSeededLeaderboard(),
    storageEngine,
  };
}

function loadFallbackBundle(): CareerBundle {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      return sanitizeCareerBundle(JSON.parse(raw), 'LocalStorage');
    }
  } catch {
    // Ignore storage errors
  }
  return {
    profile: createDefaultProfile(),
    contracts: generateDailyContracts(getTodayDateKey()),
    weeklyContracts: generateWeeklyContracts(getIsoWeekKey()),
    leaderboard: createSeededLeaderboard(),
    storageEngine: 'LocalStorage',
  };
}

function saveFallbackBundle(bundle: CareerBundle): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore
  }
}

export class LocalCareerDB {
  private db: IDBDatabase | null = null;
  private bundle: CareerBundle = {
    profile: createDefaultProfile(),
    contracts: generateDailyContracts(getTodayDateKey()),
    weeklyContracts: generateWeeklyContracts(getIsoWeekKey()),
    leaderboard: createSeededLeaderboard(),
    storageEngine: 'LocalStorage',
  };

  public async init(): Promise<CareerBundle> {
    const today = getTodayDateKey();
    const weekKey = getIsoWeekKey();
    try {
      this.db = await openCareerIDB();
      const [profiles, allContracts, leaderboard] = await Promise.all([
        readAllFromStore<CareerProfile>(this.db, 'profile'),
        readAllFromStore<DailyContract>(this.db, 'contracts'),
        readAllFromStore<LeaderboardEntry>(this.db, 'leaderboard'),
      ]);

      const profile = profiles[0]
        ? { ...createDefaultProfile(), ...profiles[0] }
        : createDefaultProfile();
      const dailyOnly = allContracts.filter((c) => !c.id.startsWith('weekly_'));
      const weeklyOnly = allContracts.filter((c) => c.id.startsWith('weekly_'));
      const activeContracts =
        dailyOnly.length === 3 && dailyOnly[0].dateKey === today
          ? dailyOnly
          : generateDailyContracts(today);
      const activeWeekly =
        weeklyOnly.length === 3 && weeklyOnly[0].dateKey === weekKey
          ? weeklyOnly
          : generateWeeklyContracts(weekKey);
      const activeLeaderboard =
        leaderboard.length > 0
          ? leaderboard.sort((a, b) => b.score - a.score)
          : createSeededLeaderboard();

      this.bundle = {
        profile,
        contracts: activeContracts,
        weeklyContracts: activeWeekly,
        leaderboard: activeLeaderboard,
        storageEngine: 'IndexedDB',
      };
      await writeBundleToIDB(this.db, this.bundle);
    } catch {
      this.db = null;
      this.bundle = loadFallbackBundle();
    }
    return this.getSnapshot();
  }

  public getSnapshot(): CareerBundle {
    return {
      profile: {
        ...this.bundle.profile,
        unlockedAchievements: [...this.bundle.profile.unlockedAchievements],
      },
      contracts: this.bundle.contracts.map((c) => ({ ...c })),
      weeklyContracts: this.bundle.weeklyContracts.map((c) => ({ ...c })),
      leaderboard: this.bundle.leaderboard.map((l) => ({ ...l })),
      storageEngine: this.bundle.storageEngine,
    };
  }

  public async persist(next: CareerBundle): Promise<CareerBundle> {
    this.bundle = {
      ...next,
      weeklyContracts:
        Array.isArray(next.weeklyContracts) && next.weeklyContracts.length > 0
          ? next.weeklyContracts
          : generateWeeklyContracts(getIsoWeekKey()),
      storageEngine: this.db ? 'IndexedDB' : 'LocalStorage',
    };
    saveFallbackBundle(this.bundle);
    if (this.db) {
      try {
        await writeBundleToIDB(this.db, this.bundle);
      } catch {
        // Fallback already saved
      }
    }
    return this.getSnapshot();
  }

  public async setCallsign(rawCallsign: string): Promise<CareerBundle> {
    const clean =
      rawCallsign
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 14) || 'VANGUARD-01';
    const next: CareerBundle = {
      ...this.bundle,
      profile: { ...this.bundle.profile, callsign: clean, updatedAt: Date.now() },
    };
    return this.persist(next);
  }

  public exportJson(): string {
    return JSON.stringify(this.bundle, null, 2);
  }

  public async importJson(
    jsonText: string,
  ): Promise<{ ok: boolean; bundle: CareerBundle; message: string }> {
    try {
      const parsed = JSON.parse(jsonText) as Partial<CareerBundle>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.profile ||
        typeof parsed.profile.callsign !== 'string'
      ) {
        return { ok: false, bundle: this.getSnapshot(), message: 'Invalid backup file format' };
      }
      const next = sanitizeCareerBundle(parsed, this.db ? 'IndexedDB' : 'LocalStorage');
      const saved = await this.persist(next);
      return { ok: true, bundle: saved, message: 'Career database imported' };
    } catch {
      return { ok: false, bundle: this.getSnapshot(), message: 'Could not parse JSON backup' };
    }
  }
}
