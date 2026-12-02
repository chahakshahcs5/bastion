import { GUN_GAME_LADDER } from '../data/WeaponsCatalog';
import {
  DEFAULT_SETTINGS,
  type GameModeId,
  type GameSettings,
  type WeatherType,
  type WorldId,
} from '../types/game';
import { clamp } from './MathUtils';

export const TARGET_KILLS = 12;
export const PLAYER_MAX_HEALTH = 100;
export const AR_MAG_SIZE = 30;
export const AR_START_RESERVE = 150;
export const AR_MAX_RESERVE = 240;
export const AR_BASE_DAMAGE = 26;
export const AR_HEADSHOT_MULTIPLIER = 2.0;

export interface AmmoState {
  inMag: number;
  reserve: number;
  magSize: number;
}

export function calculateDamage(
  baseDamage: number,
  isHeadshot: boolean,
  distance: number,
  headshotMult: number = AR_HEADSHOT_MULTIPLIER,
  falloffStart = 32,
  falloffEnd = 75,
): number {
  let falloff = 1.0;
  if (distance > falloffStart) {
    const t = clamp((distance - falloffStart) / Math.max(1, falloffEnd - falloffStart), 0, 1);
    falloff = 1.0 - t * 0.35;
  }
  const mult = isHeadshot ? headshotMult : 1.0;
  return Math.max(1, Math.round(baseDamage * mult * falloff));
}

export function computeDamageWithFalloff(
  weapon: {
    damage: number;
    headshotMult: number;
    falloffStart: number;
    falloffEnd: number;
  },
  distance: number,
  isHeadshot: boolean,
  operatorHeadshotBonus = 1.0,
): number {
  return calculateDamage(
    weapon.damage,
    isHeadshot,
    distance,
    weapon.headshotMult * operatorHeadshotBonus,
    weapon.falloffStart,
    weapon.falloffEnd,
  );
}

export function computePenetrationDamage(
  rawDamage: number,
  penetrationPower = 0.62,
): number {
  const factor = clamp(penetrationPower, 0.25, 0.85);
  return Math.max(1, Math.round(rawDamage * factor));
}

export function computeSlideSpeed(baseSprintSpeed: number, slideProgress: number): number {
  const t = clamp(slideProgress, 0, 1);
  // Burst starts at 1.48x sprint speed and decays smoothly to 0.55x crouch speed
  const mult = 1.48 * (1 - t * t) + 0.52 * t;
  return baseSprintSpeed * mult;
}

export function calculateKillScore(isHeadshot: boolean, streak: number, base = 100): number {
  const headBonus = isHeadshot ? 50 : 0;
  const streakBonus = Math.min(Math.max(0, streak - 1) * 25, 175);
  return base + headBonus + streakBonus;
}

export function calculateKillCredits(
  baseBounty: number,
  isHeadshot: boolean,
  streak: number,
  operatorCreditMult = 1.0,
): number {
  const hs = isHeadshot ? 50 : 0;
  const streakBonus = Math.min(Math.max(0, streak - 1) * 15, 90);
  return Math.round((baseBounty + hs + streakBonus) * operatorCreditMult);
}

/**
 * Splits incoming damage across Ballistic Armor (absorbs 65% of damage) and Health.
 */
export function applyArmorAndHealthDamage(
  health: number,
  armor: number,
  incomingDamage: number,
): { health: number; armor: number; defeated: boolean } {
  if (incomingDamage <= 0 || health <= 0) {
    return { health, armor, defeated: health <= 0 };
  }
  let remaining = incomingDamage;
  let nextArmor = armor;
  if (nextArmor > 0) {
    const absorbed = Math.min(nextArmor, Math.ceil(incomingDamage * 0.65));
    nextArmor = Math.max(0, nextArmor - absorbed);
    remaining = Math.max(1, incomingDamage - absorbed);
  }
  const nextHealth = Math.max(0, health - remaining);
  return {
    health: nextHealth,
    armor: nextArmor,
    defeated: nextHealth <= 0,
  };
}

export function canReload(ammo: AmmoState): boolean {
  return ammo.inMag < ammo.magSize && ammo.reserve > 0;
}

export function applyReload(ammo: AmmoState): AmmoState {
  if (!canReload(ammo)) return ammo;
  const needed = ammo.magSize - ammo.inMag;
  const transfer = Math.min(needed, ammo.reserve);
  return {
    inMag: ammo.inMag + transfer,
    reserve: ammo.reserve - transfer,
    magSize: ammo.magSize,
  };
}

export function computeAccuracyPercent(shotsFired: number, shotsHit: number): number {
  if (shotsFired <= 0) return 0;
  return Math.round(clamp((shotsHit / shotsFired) * 100, 0, 100));
}

export function getGunGameWeaponId(kills: number): { weaponId: string; step: number; total: number } {
  const step = Math.min(GUN_GAME_LADDER.length - 1, Math.floor(Math.max(0, kills) / 2));
  return {
    weaponId: GUN_GAME_LADDER[step],
    step: step + 1,
    total: GUN_GAME_LADDER.length,
  };
}

export interface MatchOutcomeExtra {
  worldId?: WorldId;
  domPlayerScore?: number;
  domEnemyScore?: number;
  bombDefused?: boolean;
  bombTimerSec?: number;
  extractionCompleted?: boolean;
  escortProgress?: number;
  kothPlayerScore?: number;
  kothEnemyScore?: number;
  aliveEnemies?: number;
  bossRaidCompleted?: boolean;
}

export function evaluateMatchOutcome(
  playerHealth: number,
  kills: number,
  targetKills: number = TARGET_KILLS,
  modeId: GameModeId = 'elimination',
  timeRemainingSec = 90,
  currentWave = 1,
  maxWaves = 5,
  extra?: MatchOutcomeExtra,
): 'ongoing' | 'victory' | 'defeat' {
  if (playerHealth <= 0) return 'defeat';
  if (extra?.worldId === 'target_range') return 'ongoing';
  if (modeId === 'boss_raid') {
    if (extra?.bossRaidCompleted) return 'victory';
    return 'ongoing';
  }
  if (modeId === 'domination') {
    if ((extra?.domPlayerScore ?? 0) >= 100) return 'victory';
    if ((extra?.domEnemyScore ?? 0) >= 100) return 'defeat';
    return 'ongoing';
  }
  if (modeId === 'koth') {
    if ((extra?.kothPlayerScore ?? 0) >= 100) return 'victory';
    if ((extra?.kothEnemyScore ?? 0) >= 100) return 'defeat';
    return 'ongoing';
  }
  if (modeId === 'escort') {
    if ((extra?.escortProgress ?? 0) >= 100) return 'victory';
    return 'ongoing';
  }
  if (modeId === 'gauntlet' || modeId === 'infected') {
    // Endless roguelike & horde modes run until player falls
    return 'ongoing';
  }
  if (modeId === 'defusal') {
    if (extra?.bombDefused) return 'victory';
    if ((extra?.bombTimerSec ?? 75) <= 0) return 'defeat';
    return 'ongoing';
  }
  if (modeId === 'extraction') {
    if (extra?.extractionCompleted) return 'victory';
    return 'ongoing';
  }
  if (modeId === 'last_standing') {
    if (kills >= targetKills || (typeof extra?.aliveEnemies === 'number' && extra.aliveEnemies <= 0 && kills > 0)) {
      return 'victory';
    }
    return 'ongoing';
  }
  if (modeId === 'time_attack') {
    if (kills >= targetKills) return 'victory';
    if (timeRemainingSec <= 0) return 'defeat';
    return 'ongoing';
  }
  if (modeId === 'survival') {
    if (currentWave > maxWaves) return 'victory';
    return 'ongoing';
  }
  if (modeId === 'gun_game') {
    if (kills >= GUN_GAME_LADDER.length * 2) return 'victory';
    return 'ongoing';
  }
  if (kills >= targetKills) return 'victory';
  return 'ongoing';
}

export const MAX_CAMPAIGN_LEVEL = 10;

export function isLevelUnlocked(levelNumber: number, highestUnlockedLevel: number): boolean {
  const maxUnlocked = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(highestUnlockedLevel)));
  const lv = Math.floor(levelNumber);
  return lv >= 1 && lv <= maxUnlocked;
}

export function clampUnlockedLevel(requestedLevel: number, highestUnlockedLevel: number): number {
  const maxUnlocked = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(highestUnlockedLevel)));
  return Math.max(1, Math.min(maxUnlocked, Math.floor(requestedLevel)));
}

export function advanceHighestUnlockedLevel(clearedLevel: number, currentHighest: number): number {
  const safeCurrent = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(currentHighest)));
  const safeCleared = Math.max(1, Math.min(MAX_CAMPAIGN_LEVEL, Math.floor(clearedLevel)));
  return Math.min(MAX_CAMPAIGN_LEVEL, Math.max(safeCurrent, safeCleared + 1));
}

const VALID_WEATHERS: WeatherType[] = [
  'clear',
  'sandstorm',
  'blizzard',
  'embers',
  'night',
  'rain',
  'toxic_fog',
  'eclipse',
];

export function sanitizeSettings(raw: Partial<GameSettings>): GameSettings {
  const weather: WeatherType =
    raw.weather && VALID_WEATHERS.includes(raw.weather) ? raw.weather : DEFAULT_SETTINGS.weather;
  return {
    mouseSensitivity: clamp(
      typeof raw.mouseSensitivity === 'number'
        ? raw.mouseSensitivity
        : DEFAULT_SETTINGS.mouseSensitivity,
      0.2,
      2.5,
    ),
    fov: Math.round(
      clamp(typeof raw.fov === 'number' ? raw.fov : DEFAULT_SETTINGS.fov, 65, 105),
    ),
    masterVolume: clamp(
      typeof raw.masterVolume === 'number' ? raw.masterVolume : DEFAULT_SETTINGS.masterVolume,
      0,
      1,
    ),
    invertY: typeof raw.invertY === 'boolean' ? raw.invertY : DEFAULT_SETTINGS.invertY,
    bloomEnabled:
      typeof raw.bloomEnabled === 'boolean' ? raw.bloomEnabled : DEFAULT_SETTINGS.bloomEnabled,
    showDebugFps:
      typeof raw.showDebugFps === 'boolean' ? raw.showDebugFps : DEFAULT_SETTINGS.showDebugFps,
    muted: typeof raw.muted === 'boolean' ? raw.muted : DEFAULT_SETTINGS.muted,
    cameraMode: raw.cameraMode === 'tps' ? 'tps' : 'fps',
    weather,
    autoBuyAmmo:
      typeof raw.autoBuyAmmo === 'boolean' ? raw.autoBuyAmmo : DEFAULT_SETTINGS.autoBuyAmmo,
    gamepadSensitivity: clamp(
      typeof raw.gamepadSensitivity === 'number'
        ? raw.gamepadSensitivity
        : DEFAULT_SETTINGS.gamepadSensitivity,
      0.3,
      3.0,
    ),
    gamepadDeadzone: clamp(
      typeof raw.gamepadDeadzone === 'number'
        ? raw.gamepadDeadzone
        : DEFAULT_SETTINGS.gamepadDeadzone,
      0.05,
      0.35,
    ),
    touchControlsMode:
      raw.touchControlsMode === 'on' ||
      raw.touchControlsMode === 'off' ||
      raw.touchControlsMode === 'auto'
        ? raw.touchControlsMode
        : DEFAULT_SETTINGS.touchControlsMode,
    touchSensitivity: clamp(
      typeof raw.touchSensitivity === 'number'
        ? raw.touchSensitivity
        : DEFAULT_SETTINGS.touchSensitivity,
      0.3,
      3.0,
    ),
    menuMusicEnabled:
      typeof raw.menuMusicEnabled === 'boolean'
        ? raw.menuMusicEnabled
        : DEFAULT_SETTINGS.menuMusicEnabled,
    musicVolume: clamp(
      typeof raw.musicVolume === 'number' ? raw.musicVolume : DEFAULT_SETTINGS.musicVolume,
      0,
      1,
    ),
    combatMusicEnabled:
      typeof raw.combatMusicEnabled === 'boolean'
        ? raw.combatMusicEnabled
        : DEFAULT_SETTINGS.combatMusicEnabled,
    gyroMode:
      raw.gyroMode === 'off' || raw.gyroMode === 'ads' || raw.gyroMode === 'always'
        ? raw.gyroMode
        : DEFAULT_SETTINGS.gyroMode,
    gyroSensitivity: clamp(
      typeof raw.gyroSensitivity === 'number'
        ? raw.gyroSensitivity
        : DEFAULT_SETTINGS.gyroSensitivity,
      0.3,
      3.0,
    ),
    aimAssistEnabled:
      typeof raw.aimAssistEnabled === 'boolean'
        ? raw.aimAssistEnabled
        : DEFAULT_SETTINGS.aimAssistEnabled,
    autoFireEnabled:
      typeof raw.autoFireEnabled === 'boolean'
        ? raw.autoFireEnabled
        : DEFAULT_SETTINGS.autoFireEnabled,
    controllerPreset:
      raw.controllerPreset === 'default' ||
      raw.controllerPreset === 'tactical' ||
      raw.controllerPreset === 'bumper_jumper'
        ? raw.controllerPreset
        : DEFAULT_SETTINGS.controllerPreset,
    crosshairColor:
      typeof raw.crosshairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.crosshairColor)
        ? raw.crosshairColor
        : DEFAULT_SETTINGS.crosshairColor,
    crosshairStyle:
      raw.crosshairStyle === 'cross' ||
      raw.crosshairStyle === 'dot' ||
      raw.crosshairStyle === 'circle' ||
      raw.crosshairStyle === 'tpost'
        ? raw.crosshairStyle
        : DEFAULT_SETTINGS.crosshairStyle,
    crosshairThickness: clamp(
      typeof raw.crosshairThickness === 'number'
        ? Math.round(raw.crosshairThickness)
        : DEFAULT_SETTINGS.crosshairThickness,
      1,
      4,
    ),
    crosshairGap: clamp(
      typeof raw.crosshairGap === 'number'
        ? Math.round(raw.crosshairGap)
        : DEFAULT_SETTINGS.crosshairGap,
      1,
      14,
    ),
    scopeReticleTheme:
      raw.scopeReticleTheme === 'amber' ||
      raw.scopeReticleTheme === 'emerald' ||
      raw.scopeReticleTheme === 'crimson' ||
      raw.scopeReticleTheme === 'cyan'
        ? raw.scopeReticleTheme
        : DEFAULT_SETTINGS.scopeReticleTheme,
  };
}

const SETTINGS_KEY = 'bastion_fps_settings_v2';
const BEST_SCORE_KEY = 'bastion_fps_best_score_v1';

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw) as Partial<GameSettings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings)));
  } catch {
    // Ignore storage errors
  }
}

export function loadBestScore(): number {
  try {
    const val = Number(localStorage.getItem(BEST_SCORE_KEY));
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): number {
  const prev = loadBestScore();
  const next = Math.max(prev, Math.floor(score));
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
