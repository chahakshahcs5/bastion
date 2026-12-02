import type { GadgetType, ThrowableType, WeaponCustomization } from './combat.js';
import type { PvpStandingsEntry } from './multiplayer.js';
import type { CameraMode, GameModeId, MultiplayerMode, WeatherType, WorldId } from './world.js';

export type CrosshairStyle = 'cross' | 'dot' | 'circle' | 'tpost';
export type ScopeReticleTheme = 'amber' | 'emerald' | 'crimson' | 'cyan';

export type PerkId =
  | 'fast_regen'
  | 'scavenger'
  | 'flak_jacket'
  | 'dead_silence'
  | 'sleight_reload'
  | 'bounty_hunter';

export type MutatorId =
  | 'headshots_only'
  | 'low_gravity'
  | 'one_hit_tactical'
  | 'fog_of_war'
  | 'boss_rush';

export interface LoadoutPreset {
  id: string;
  name: string;
  loadout: [string, string, string];
  perks: PerkId[];
}

export type GyroMode = 'off' | 'ads' | 'always';
export type ControllerPresetId = 'default' | 'tactical' | 'bumper_jumper';
export type CombatMusicIntensity = 'calm' | 'combat' | 'tension' | 'boss';

export type KeybindAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'crouch'
  | 'jump'
  | 'reload'
  | 'melee'
  | 'throwGrenade'
  | 'cycleThrowable'
  | 'leanLeft'
  | 'leanRight'
  | 'zoomCycle'
  | 'buyAmmo'
  | 'cameraToggle'
  | 'armory';

export type KeybindMap = Record<KeybindAction, string>;

export interface WeaponMatchStat {
  weaponId: string;
  weaponName: string;
  shotsFired: number;
  shotsHit: number;
  kills: number;
  headshots: number;
  damageDealt: number;
  accuracyPercent: number;
}

export interface MatchMedal {
  id: string;
  title: string;
  description: string;
  bonusCredits: number;
  tier: 'bronze' | 'silver' | 'gold';
}

export interface BootCampState {
  active: boolean;
  completed: boolean;
  steps: {
    moveSprint: boolean;
    aimAds: boolean;
    switchWeapon: boolean;
    throwGrenade: boolean;
    hitTarget: boolean;
  };
  rewardClaimed: boolean;
}

export interface PlayerProgression {
  credits: number;
  unlockedWeapons: string[];
  unlockedOperators: string[];
  equippedOperatorId: string;
  loadout: [string, string, string];
  loadoutPresets: LoadoutPreset[];
  activePresetIndex: number;
  equippedPerks: PerkId[];
  levelStars: Record<number, number>;
  bootCampCompleted: boolean;
  throwables: Record<ThrowableType, number>;
  activeThrowable: ThrowableType;
  gadgets: Record<GadgetType, number>;
  armorPlates: number;
  selfReviveKits: number;
  unlockedAttachments: string[];
  weaponConfigs: Record<string, WeaponCustomization>;
  weaponKills: Record<string, number>;
  upgrades: {
    extendedMags: boolean;
    sleightOfHand: boolean;
  };
  highestLevel: number;
  bestScore: number;
}

export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface GameSettings {
  mouseSensitivity: number;
  fov: number;
  masterVolume: number;
  invertY: boolean;
  bloomEnabled: boolean;
  showDebugFps: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  weather: WeatherType;
  autoBuyAmmo: boolean;
  gamepadSensitivity: number;
  gamepadDeadzone: number;
  touchControlsMode: TouchControlsMode;
  touchSensitivity: number;
  menuMusicEnabled: boolean;
  musicVolume: number;
  combatMusicEnabled: boolean;
  gyroMode: GyroMode;
  gyroSensitivity: number;
  aimAssistEnabled: boolean;
  autoFireEnabled: boolean;
  controllerPreset: ControllerPresetId;
  crosshairColor: string;
  crosshairStyle: CrosshairStyle;
  crosshairThickness: number;
  crosshairGap: number;
  scopeReticleTheme: ScopeReticleTheme;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  fov: 80,
  masterVolume: 0.75,
  invertY: false,
  bloomEnabled: true,
  showDebugFps: false,
  muted: false,
  cameraMode: 'fps',
  weather: 'clear',
  autoBuyAmmo: false,
  gamepadSensitivity: 1.0,
  gamepadDeadzone: 0.15,
  touchControlsMode: 'auto',
  touchSensitivity: 1.2,
  menuMusicEnabled: true,
  musicVolume: 0.55,
  combatMusicEnabled: true,
  gyroMode: 'off',
  gyroSensitivity: 1.0,
  aimAssistEnabled: true,
  autoFireEnabled: false,
  controllerPreset: 'default',
  crosshairColor: '#f8fafc',
  crosshairStyle: 'cross',
  crosshairThickness: 2,
  crosshairGap: 6,
  scopeReticleTheme: 'amber',
};

export interface RunStats {
  outcome: 'victory' | 'defeat';
  modeId: GameModeId;
  worldId: WorldId;
  levelNumber: number;
  kills: number;
  targetKills: number;
  headshots: number;
  shotsFired: number;
  shotsHit: number;
  accuracyPercent: number;
  damageTaken: number;
  elapsedSeconds: number;
  score: number;
  bestScore: number;
  creditsEarned: number;
  totalCredits: number;
  xpEarned: number;
  bossesSlain: number;
  starsEarned: number;
  newStarBonusCredits: number;
  medals: MatchMedal[];
  weaponStats: WeaponMatchStat[];
  mutatorMultiplier: number;
  prestigeBonusPct: number;
  mpMode?: MultiplayerMode;
  mpStandings?: PvpStandingsEntry[];
}

export interface CareerProfile {
  id: 'primary';
  callsign: string;
  xp: number;
  prestigeLevel: number;
  totalKills: number;
  totalHeadshots: number;
  totalMeleeKills: number;
  totalGadgetKills: number;
  totalBossesSlain: number;
  totalDestructiblesBroken: number;
  totalMatches: number;
  totalWins: number;
  highestStreak: number;
  unlockedAchievements: string[];
  updatedAt: number;
}

export type ContractMetric =
  | 'kills'
  | 'headshots'
  | 'meleeKills'
  | 'destructibles'
  | 'matchesWon'
  | 'gadgetKills';

export interface DailyContract {
  id: string;
  dateKey: string;
  title: string;
  description: string;
  metric: ContractMetric;
  target: number;
  progress: number;
  rewardCredits: number;
  rewardXp: number;
  claimed: boolean;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  rewardCredits: number;
  rewardXp: number;
}

export interface LeaderboardEntry {
  id: string;
  callsign: string;
  score: number;
  kills: number;
  headshots: number;
  accuracyPercent: number;
  modeId: GameModeId;
  worldId: WorldId;
  outcome: 'victory' | 'defeat';
  timestamp: number;
  isSeeded?: boolean;
}
