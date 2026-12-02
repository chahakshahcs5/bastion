import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import type { GauntletCardDef, GauntletCardId } from '../data/OperatorAbilities';
import type { BossManager } from '../enemy/BossManager';
import type { EnemyDamageResult, EnemyManager } from '../enemy/EnemyManager';
import type { InputManager } from '../input/InputManager';
import type {
  LiveRoomState,
  MultiplayerClient,
  PvpStandingsEntry,
} from '../multiplayer/MultiplayerClient';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerAvatar } from '../player/PlayerAvatar';
import type { PlayerController } from '../player/PlayerController';
import type { RenderEngine } from '../rendering/RenderEngine';
import type { CareerBundle, LocalCareerDB } from '../storage/LocalCareerDB';
import type {
  BootCampState,
  CombatMusicIntensity,
  DebugSnapshot,
  FinalKillcamState,
  GadgetType,
  GameModeId,
  GameSettings,
  GameState,
  HudSnapshot,
  MutatorId,
  PickupType,
  PlayerProgression,
  RunStats,
  SoundCue,
  StormZoneHudState,
  Vec3Tuple,
  WorldId,
} from '../types/game';
import {
  computeGauntletModifiers,
  createAbilityRuntime,
  type GauntletModifiers,
  type OperatorAbilityRuntime,
} from '../utils/GameplayFeaturesLogic';
import type { VfxManager } from '../vfx/VfxManager';
import type { GadgetManager } from '../weapon/GadgetManager';
import type { ThrowableManager } from '../weapon/ThrowableManager';
import type { WeaponSystem } from '../weapon/WeaponSystem';
import type { DestructibleManager } from '../world/DestructibleManager';
import type { InteractiveArenaManager } from '../world/InteractiveArenaManager';
import type { NextWaveArenaManager } from '../world/NextWaveArenaManager';
import type { ObjectiveManager } from '../world/ObjectiveManager';
import type { PickupManager } from '../world/PickupManager';
import type { ScorestreakManager } from '../world/ScorestreakManager';
import type { SquadAllyManager } from '../world/SquadAllyManager';
import type { TacticalExpansionManager } from '../world/TacticalExpansionManager';
import type { WeatherManager } from '../world/WeatherManager';
import type { BuiltWorldData, RadarFootprint } from '../world/WorldBuilder';
import type { RangeDpsTracker } from './EngineTelemetryHelpers';
import type { EngineWeaponStatsTracker } from './EngineWeaponStatsTracker';
import type { RemotePlayerManager } from './RemotePlayerManager';
import { GUN_GAME_LADDER } from '../data/WeaponsCatalog';

export const MAX_SURVIVAL_WAVES = 5;
export const GADGET_ORDER: readonly GadgetType[] = ['turret', 'uav', 'claymore', 'orbital'];

export interface EngineCallbacks {
  onStateChange: (state: GameState) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onDebugUpdate: (debug: DebugSnapshot) => void;
  onRunEnd: (stats: RunStats) => void;
  onSettingsSync: (settings: GameSettings) => void;
  onProgressionSync: (progression: PlayerProgression) => void;
  onMatchConfigSync: (config: {
    worldId: WorldId;
    modeId: GameModeId;
    levelNumber: number;
    mutators: MutatorId[];
  }) => void;
  onCareerSync: (bundle: CareerBundle) => void;
  onRadarFootprintsSync: (footprints: RadarFootprint[]) => void;
  onGauntletChoicesSync?: (choices: GauntletCardDef[]) => void;
}

export interface EngineMatchState {
  gameState: GameState;
  previousStateBeforeModal: GameState;
  worldId: WorldId;
  modeId: GameModeId;
  levelNumber: number;
  activeMutators: MutatorId[];
  disposed: boolean;
  elapsedTotal: number;

  // Match telemetry
  kills: number;
  targetKills: number;
  headshots: number;
  meleeKillsRun: number;
  gadgetKillsRun: number;
  bossesSlainRun: number;
  bossRaidCompleted: boolean;
  destructiblesBrokenRun: number;
  bossSpawnedThisMatch: boolean;
  score: number;
  creditsEarnedRun: number;
  streak: number;
  maxStreakRun: number;
  wave: number;
  waveIntermissionTimer: number;
  timeRemainingSec: number;
  gunGameStep: number;
  gunGameTotal: number;
  matchElapsed: number;
  hitstopTimer: number;
  pickupNotice: string | null;
  pickupNoticeTimer: number;
  killFeedText: string | null;
  killFeedTimer: number;

  // Medals, combat music & boot camp
  recentKillTimes: number[];
  doubleKillsRun: number;
  tripleKillsRun: number;
  longshotsRun: number;
  clutchDefuseRun: boolean;
  lastCombatActivityTime: number;
  autoFireLocked: boolean;
  activeSoundCues: SoundCue[];
  bootCamp: BootCampState;

  // Night-vision & 8 gameplay systems
  nightVisionEnabled: boolean;
  abilityRuntime: OperatorAbilityRuntime;
  activeTimeScale: number;
  gauntletOwnedCards: GauntletCardId[];
  pendingGauntletChoices: GauntletCardDef[];
  gauntletMods: GauntletModifiers;
  activeMpRoom: LiveRoomState | null;
  mpMatchVersion: number;
  mpEndStandings?: PvpStandingsEntry[];
  latestInteractionPrompt: string | null;
  rearTakedownReady: boolean;

  // Next-Wave 10-feature tactical runtime
  armorPlates: number;
  platingTimer: number;
  selfReviveKits: number;
  isDowned: boolean;
  bleedoutSec: number;
  reviveProgress: number;
  stormDmgAccum: number;
  latestStormHud: StormZoneHudState | undefined;
  overclockCountRun: number;
  finalKillcam: FinalKillcamState;
  finalKillcamCompleted: boolean;
  lastKillInfo: { victimName: string; weaponName: string; isHeadshot: boolean };

  // UI throttles & perf
  hudEmitAccum: number;
  smoothFps: number;
  smoothFrameMs: number;
}

export function createInitialMatchState(): EngineMatchState {
  return {
    gameState: 'title',
    previousStateBeforeModal: 'title',
    worldId: 'bastion_courtyard',
    modeId: 'elimination',
    levelNumber: 1,
    activeMutators: [],
    disposed: false,
    elapsedTotal: 0,

    kills: 0,
    targetKills: 12,
    headshots: 0,
    meleeKillsRun: 0,
    gadgetKillsRun: 0,
    bossesSlainRun: 0,
    bossRaidCompleted: false,
    destructiblesBrokenRun: 0,
    bossSpawnedThisMatch: false,
    score: 0,
    creditsEarnedRun: 0,
    streak: 0,
    maxStreakRun: 0,
    wave: 1,
    waveIntermissionTimer: 0,
    timeRemainingSec: 90,
    gunGameStep: 1,
    gunGameTotal: GUN_GAME_LADDER.length,
    matchElapsed: 0,
    hitstopTimer: 0,
    pickupNotice: null,
    pickupNoticeTimer: 0,
    killFeedText: null,
    killFeedTimer: 0,

    recentKillTimes: [],
    doubleKillsRun: 0,
    tripleKillsRun: 0,
    longshotsRun: 0,
    clutchDefuseRun: false,
    lastCombatActivityTime: -99,
    autoFireLocked: false,
    activeSoundCues: [],
    bootCamp: {
      active: false,
      completed: false,
      steps: {
        moveSprint: false,
        aimAds: false,
        switchWeapon: false,
        throwGrenade: false,
        hitTarget: false,
      },
      rewardClaimed: false,
    },

    nightVisionEnabled: false,
    abilityRuntime: createAbilityRuntime('vanguard', 65),
    activeTimeScale: 1.0,
    gauntletOwnedCards: [],
    pendingGauntletChoices: [],
    gauntletMods: computeGauntletModifiers([]),
    activeMpRoom: null,
    mpMatchVersion: 0,
    mpEndStandings: undefined,
    latestInteractionPrompt: null,
    rearTakedownReady: false,

    armorPlates: 3,
    platingTimer: 0,
    selfReviveKits: 1,
    isDowned: false,
    bleedoutSec: 0,
    reviveProgress: 0,
    stormDmgAccum: 0,
    latestStormHud: undefined,
    overclockCountRun: 0,
    finalKillcam: {
      active: false,
      attackerName: '',
      victimName: '',
      weaponName: '',
      isHeadshot: false,
      remainingSec: 0,
    },
    finalKillcamCompleted: false,
    lastKillInfo: { victimName: 'Hostile', weaponName: 'Rifle', isHeadshot: false },

    hudEmitAccum: 0,
    smoothFps: 60,
    smoothFrameMs: 16.6,
  };
}

/**
 * Shared typed dependency bag passed into modular engine controllers.
 */
export interface EngineContext {
  readonly renderEngine: RenderEngine;
  readonly physics: PhysicsWorld;
  readonly input: InputManager;
  readonly audio: AudioEngine;
  readonly player: PlayerController;
  readonly playerAvatar: PlayerAvatar;
  readonly weapon: WeaponSystem;
  readonly throwables: ThrowableManager;
  readonly gadgets: GadgetManager;
  readonly vfx: VfxManager;
  readonly enemies: EnemyManager;
  readonly boss: BossManager;
  readonly pickups: PickupManager;
  readonly destructibles: DestructibleManager;
  readonly weather: WeatherManager;
  readonly objectives: ObjectiveManager;
  readonly interactive: InteractiveArenaManager;
  readonly squadAllies: SquadAllyManager;
  readonly scorestreaks: ScorestreakManager;
  readonly nextWave: NextWaveArenaManager;
  readonly tactical: TacticalExpansionManager;
  readonly mpClient: MultiplayerClient;
  readonly remotePlayers: RemotePlayerManager;
  readonly weaponStats: EngineWeaponStatsTracker;
  readonly rangeDps: RangeDpsTracker;
  readonly careerDb: LocalCareerDB;
  readonly callbacks: EngineCallbacks;
  readonly state: EngineMatchState;

  // Scratch vectors reused across ticks
  readonly scratchTpsMuzzle: THREE.Vector3;
  readonly scratchCamDir: THREE.Vector3;
  readonly scratchProjVec: THREE.Vector3;

  // Mutable top-level handles
  getBuiltWorld: () => BuiltWorldData;
  setBuiltWorld: (w: BuiltWorldData) => void;
  getSettings: () => GameSettings;
  setSettings: (s: GameSettings) => void;
  getProgression: () => PlayerProgression;
  setProgression: (p: PlayerProgression) => void;

  // Cross-module callbacks
  setState: (next: GameState) => void;
  syncWeaponUpgradesAndPerks: () => void;
  emitMatchConfig: () => void;
  syncAvatarWeapon: () => void;
  syncCameraPerspectiveVisibility: () => void;
  applyWorldWeather: () => void;
  showPickupNotice: (text: string) => void;
  awardCredits: (amount: number) => void;
  emitHud: () => void;
  computeCombatMusicIntensity: () => CombatMusicIntensity;
  buyActiveWeaponAmmo: (isAuto?: boolean) => { ok: boolean; message: string };
  selectWorld: (worldId: WorldId) => void;
  selectMode: (modeId: GameModeId) => void;
  setWeather: (weather: GameSettings['weather']) => void;
  startNewMatch: (requestLock?: boolean, preserveBootCamp?: boolean) => void;
  spawnEnemiesForCurrentWave: () => void;
  finishMatch: (outcome: 'victory' | 'defeat') => void;
  checkBootCampCompletion: () => void;
  handleEnemyKilled: (
    res: EnemyDamageResult,
    isHeadshot: boolean,
    weaponName: string,
    fromGadget?: boolean,
    weaponIdForMastery?: string,
  ) => void;
  handleBossDamageResult: (
    killed: boolean,
    enteredPhase2: boolean,
    sourceName: string,
    shatteredPlateLabel?: string | null,
  ) => void;
  applyRadialExplosion: (
    center: Vec3Tuple,
    radius: number,
    maxDamage: number,
    sourceName: string,
    weaponIdForPvp?: string,
  ) => void;
  damageExplosiveBarrel: (barrelId: string, damage: number) => void;
  fireHeavyMountedShot: (
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    damage: number,
    explosiveCannon: boolean,
  ) => void;
  applyPickup: (type: PickupType) => { collected: boolean; notice: string; colorHex: number };
  completePlayerRevive: (notice: string, hp?: number, armor?: number) => void;
}
