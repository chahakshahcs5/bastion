import type {
  BootCampState,
  CameraMode,
  GadgetType,
  GameModeId,
  MultiplayerMode,
  MutatorId,
  OverclockElement,
  PerkId,
  ScopeType,
  SquadOrder,
  ThrowableType,
  Vec3Tuple,
  WeaponCategory,
  WeatherType,
  WorldId,
} from '@bastion/shared';

export interface SoundCue {
  id: string;
  angleRad: number; // relative to player forward (0 = ahead, +PI/2 = right, -PI/2 = left)
  kind: 'footstep' | 'gunfire' | 'grenade';
  intensity: number; // 0..1
}

export interface RadarBlip {
  x: number;
  z: number;
  kind:
    | 'enemy'
    | 'boss'
    | 'pickup'
    | 'barrel'
    | 'turret'
    | 'claymore'
    | 'objective'
    | 'ally'
    | 'supply_drop'
    | 'remote_player'
    | 'zipline'
    | 'overclock'
    | 'ping'
    | 'loot_crate'
    | 'bounty'
    | 'generator'
    | 'breach_door'
    | 'a_wall';
  label?: string;
  owner?: 'neutral' | 'player' | 'enemy';
}

export interface WallhackMarker {
  id: string;
  screenX: number; // 0..100%
  screenY: number; // 0..100%
  distance: number;
  isBoss: boolean;
}

export interface BossArmorPlateHud {
  id: string;
  label: string;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface BossHudState {
  active: boolean;
  name: string;
  subtitle?: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  armorPlates?: BossArmorPlateHud[];
}

export interface OperatorAbilityHudState {
  id: string;
  name: string;
  charge: number; // 0..100
  ready: boolean;
  activeRemainingSec: number;
  accentHex: string;
}

export interface VehicleHudState {
  active: boolean;
  name: string;
  hullHp: number;
  maxHullHp: number;
  speedKmh: number;
}

export interface MountedTurretHudState {
  active: boolean;
  heat: number; // 0..1
  overheated: boolean;
}

export interface BiomeHazardHudState {
  phase: 'idle' | 'warning' | 'active';
  name: string;
  bannerText: string;
  accentHex: string;
  remainingSec: number;
}

export interface StealthHudState {
  cloaked: boolean;
  maxSuspicion: number; // 0..1
  takedownTargetAvailable: boolean;
}

export interface ObjectiveHudState {
  kind: 'none' | 'domination' | 'defusal' | 'extraction' | 'escort' | 'koth' | 'infected';
  playerScore: number;
  enemyScore: number;
  points: Array<{ id: string; owner: 'neutral' | 'player' | 'enemy'; progress: number }>;
  capturingPointId: string | null;
  bombTimerSec: number;
  defuseProgress: number; // 0..1
  inDefuseZone: boolean;
  bombDefused: boolean;
  intelCollected?: number;
  intelTotal?: number;
  extractionActive?: boolean;
  extractionProgress?: number; // 0..1
  inExtractionZone?: boolean;
  escortProgress?: number; // 0..100
  escortMoving?: boolean;
  escortContested?: boolean;
  kothHillLabel?: string;
  kothRotateSec?: number;
  barricadesIntact?: number;
  barricadesTotal?: number;
  mysteryBoxCost?: number;
  objectiveBearingRad: number | null;
}

export interface ScorestreakHudState {
  streakKills: number;
  empReady: boolean;
  supplyDropReady: boolean;
  airstrikeReady: boolean;
  empActiveSec: number;
  nextMilestone?: number | null;
}

export interface SquadAllyHudStatus {
  id: string;
  callsign: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  stateLabel: string;
}

export interface FinalKillcamState {
  active: boolean;
  attackerName: string;
  victimName: string;
  weaponName: string;
  isHeadshot: boolean;
  remainingSec: number;
}

export interface MultiplayerRoomHudState {
  connected: boolean;
  roomCode: string | null;
  mode: MultiplayerMode;
  isHost: boolean;
  playerCount: number;
  targetPvpKills: number;
  pvpKills: number;
  pvpDeaths: number;
  players: Array<{
    id: string;
    callsign: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    downed: boolean;
    kills: number;
    deaths: number;
  }>;
}

export interface GrappleHudState {
  active: boolean;
  ready: boolean;
  cooldownSec: number;
}

export interface FpvDroneHudState {
  active: boolean;
  ready: boolean;
  cooldownSec: number;
  batteryPct: number;
  taggedCount: number;
  altitude: number;
}

export interface WeaponOverclockHudState {
  tier: 0 | 1 | 2;
  element: OverclockElement;
  label: string;
  accentHex: string;
}

export interface StormZoneHudState {
  active: boolean;
  phase: number;
  radius: number;
  targetRadius: number;
  nextShrinkSec: number;
  inStorm: boolean;
  aliveCount: number;
  lootOpened?: number;
  lootTotal?: number;
}

export interface DayCycleHudState {
  timeLabel: string;
  phaseLabel: 'DAY' | 'DUSK' | 'NIGHT' | 'DAWN';
  darkness: number; // 0..1
  lightsIntact: number;
  lightsTotal: number;
  inDarkPocket: boolean;
}

export interface ActivePingHudState {
  id: string;
  kind: 'hostile' | 'loot' | 'move';
  label: string;
  distance: number;
  screenX: number; // 0..100
  screenY: number; // 0..100
  visible: boolean;
  sender?: string;
}

export interface RangeTelemetry {
  active: boolean;
  dps: number;
  lastHitDamage: number;
  totalDamage: number;
  targetsHit: number;
  headshots: number;
}

export interface HudSnapshot {
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  damageFlash: number;
  damageDirectionAngle: number | null;
  playerYaw: number;
  playerPos: Vec3Tuple;
  radarBlips: RadarBlip[];
  uavActiveSec: number;
  wallhackMarkers: WallhackMarker[];
  nightVisionEnabled: boolean;
  flashlightEnabled: boolean;
  weather: WeatherType;
  weaponId: string;
  weaponName: string;
  weaponCategory: WeaponCategory;
  activeSlot: number; // 0, 1, 2
  loadoutNames: [string, string, string];
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
  isReloading: boolean;
  reloadProgress: number;
  isAiming: boolean;
  adsFactor: number; // 0..1
  scopeType: ScopeType;
  zoomFovMult: number;
  zoomLevels: number[];
  activeZoomIndex: number;
  scopeRangeMeters: number | null;
  activeThrowable: ThrowableType;
  throwableCounts: Record<ThrowableType, number>;
  gadgetCounts: Record<GadgetType, number>;
  modeId: GameModeId;
  worldId: WorldId;
  levelNumber: number;
  kills: number;
  targetKills: number;
  wave: number;
  maxWaves: number;
  waveIntermissionSec: number;
  timeRemainingSec: number;
  gunGameStep: number;
  gunGameTotal: number;
  activeEnemies: number;
  score: number;
  credits: number;
  streak: number;
  overdriveSec: number;
  quadDamageSec: number;
  ammoPackPrice: number;
  autoBuyAmmo: boolean;
  gamepadConnected: boolean;
  boss: BossHudState;
  objective: ObjectiveHudState;
  rangeTelemetry: RangeTelemetry;
  crosshairSpread: number;
  hitMarkerType: 'none' | 'body' | 'head' | 'kill';
  hitMarkerAlpha: number;
  isSprinting: boolean;
  isCrouching: boolean;
  isSliding: boolean;
  isInspecting: boolean;
  isPointerLocked: boolean;
  pickupNotice: string | null;
  killFeedText: string | null;
  operatorName: string;
  cameraMode: CameraMode;
  leanAmount: number;
  soundCues: SoundCue[];
  activeMutators: MutatorId[];
  activePerks: PerkId[];
  autoFireLocked: boolean;
  bootCamp: BootCampState;
  armorPlates?: number;
  platingProgress?: number;
  selfReviveKits?: number;
  isDowned?: boolean;
  reviveProgress?: number;
  bleedoutSec?: number;
  isVaulting?: boolean;
  isZiplining?: boolean;
  interactionPrompt?: string | null;
  scorestreaks?: ScorestreakHudState;
  squadOrder?: SquadOrder;
  squadAllies?: SquadAllyHudStatus[];
  finalKillcam?: FinalKillcamState;
  mpRoom?: MultiplayerRoomHudState;
  ability?: OperatorAbilityHudState;
  vehicle?: VehicleHudState;
  mountedTurret?: MountedTurretHudState;
  hazard?: BiomeHazardHudState;
  stealth?: StealthHudState;
  gauntletCards?: Array<{ id: string; name: string; count: number; accentHex: string }>;
  gauntletWave?: number;
  grapple?: GrappleHudState;
  fpvDrone?: FpvDroneHudState;
  overclock?: WeaponOverclockHudState;
  stormZone?: StormZoneHudState;
  dayCycle?: DayCycleHudState;
  activePings?: ActivePingHudState[];
  jetpack?: {
    fuelPct: number;
    active: boolean;
    wallRunning: boolean;
    wallSide: -1 | 0 | 1;
  };
  altFire?: {
    label: string;
    akimboActive: boolean;
    grenadeCooldownSec: number;
    modeLabel: string;
  };
  aWall?: {
    active: boolean;
    ready: boolean;
    cooldownSec: number;
    hpPct: number;
  };
  bounty?: {
    active: boolean;
    kind: 'hvt' | 'uplink' | 'cache';
    title: string;
    remainingSec: number;
    rewardCredits: number;
    distanceMeters: number;
  };
  bossRaid?: {
    active: boolean;
    phase: 1 | 2 | 3;
    generatorsDestroyed: number;
    generatorsTotal: number;
    vaultBreached: boolean;
    phaseTitle: string;
    objectiveText: string;
  };
  missileLock?: {
    active: boolean;
    progress: number;
    locked: boolean;
    targetLabel: string;
  };
  beamHeat?: {
    active: boolean;
    heatPct: number;
    overheated: boolean;
  };
  breachCharges?: number;
  riotShieldBlocking?: boolean;
}

export interface DebugSnapshot {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  posX: number;
  posY: number;
  posZ: number;
  speed: number;
  grounded: boolean;
  stance: 'STAND' | 'CROUCH' | 'SLIDE' | 'AIR';
  activeEnemies: number;
  physicsBackend: 'RAPIER' | 'FALLBACK';
  isSoftwareGl: boolean;
  worldId: WorldId;
  modeId: GameModeId;
  levelNumber: number;
}
