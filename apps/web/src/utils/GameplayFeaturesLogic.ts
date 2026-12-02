import {
  GAUNTLET_CARDS,
  getBiomeBossDefinition,
  getBiomeHazardDefinition,
  getOperatorAbility,
  type BiomeHazardDefinition,
  type GauntletCardDef,
  type GauntletCardId,
} from '../data/OperatorAbilities';
import type { Vec3Tuple, WorldId } from '../types/game';
import { clamp } from './MathUtils';

// =========================================================================
// 1. OPERATOR ACTIVE ABILITIES (ULTIMATES)
// =========================================================================

export interface OperatorAbilityRuntime {
  operatorId: string;
  charge: number; // 0..100
  activeRemainingSec: number;
  maxDurationSec: number;
}

export function createAbilityRuntime(operatorId: string, initialCharge = 50): OperatorAbilityRuntime {
  const def = getOperatorAbility(operatorId);
  return {
    operatorId,
    charge: clamp(initialCharge, 0, 100),
    activeRemainingSec: 0,
    maxDurationSec: def.durationSec,
  };
}

export function addAbilityCharge(
  rt: OperatorAbilityRuntime,
  amount: number,
  chargeMult = 1.0,
): OperatorAbilityRuntime {
  if (rt.activeRemainingSec > 0 || amount <= 0) return rt;
  return {
    ...rt,
    charge: clamp(rt.charge + amount * chargeMult, 0, 100),
  };
}

export function tryActivateAbility(
  rt: OperatorAbilityRuntime,
): { activated: boolean; next: OperatorAbilityRuntime } {
  if (rt.charge < 100 || rt.activeRemainingSec > 0) {
    return { activated: false, next: rt };
  }
  const def = getOperatorAbility(rt.operatorId);
  return {
    activated: true,
    next: {
      ...rt,
      charge: 0,
      activeRemainingSec: def.durationSec,
      maxDurationSec: def.durationSec,
    },
  };
}

export function stepAbilityRuntime(
  rt: OperatorAbilityRuntime,
  dt: number,
  passiveRatePerSec = 2.6,
): OperatorAbilityRuntime {
  if (dt <= 0) return rt;
  if (rt.activeRemainingSec > 0) {
    return {
      ...rt,
      activeRemainingSec: Math.max(0, rt.activeRemainingSec - dt),
    };
  }
  return {
    ...rt,
    charge: clamp(rt.charge + passiveRatePerSec * dt, 0, 100),
  };
}

// =========================================================================
// 2. ROGUELIKE GAUNTLET UPGRADE CARDS
// =========================================================================

export interface GauntletModifiers {
  vampireHpOnKill: number;
  vampireArmorOnKill: number;
  ricochetDamagePct: number;
  chainLightningDamage: number;
  extraAirJumps: number;
  speedBonusMult: number;
  explosiveReloadDamage: number;
  cryoSlowSec: number;
  weaponDamageMult: number;
  headshotBonusMult: number;
  abilityChargeMult: number;
  creditBonusMult: number;
  autoRefillMagOnKill: boolean;
}

export function drawGauntletCards(
  count = 3,
  ownedIds: readonly GauntletCardId[] = [],
  rng: () => number = Math.random,
): GauntletCardDef[] {
  const pool = [...GAUNTLET_CARDS];
  // Slight preference for cards not yet maxed (e.g., double_jump only needs 1-2 stacks)
  const weighted = pool.filter((c) => {
    if (c.id === 'double_jump') {
      return ownedIds.filter((o) => o === 'double_jump').length < 2;
    }
    return true;
  });
  const src = weighted.length >= count ? weighted : pool;
  const picked: GauntletCardDef[] = [];
  const remaining = [...src];
  const take = Math.min(count, remaining.length);
  for (let i = 0; i < take; i++) {
    const idx = Math.floor(rng() * remaining.length);
    picked.push(remaining.splice(idx, 1)[0]);
  }
  return picked;
}

export function computeGauntletModifiers(cards: readonly GauntletCardId[]): GauntletModifiers {
  const counts: Partial<Record<GauntletCardId, number>> = {};
  for (const id of cards) {
    counts[id] = (counts[id] ?? 0) + 1;
  }
  const c = (id: GauntletCardId) => counts[id] ?? 0;

  return {
    vampireHpOnKill: c('vampire_siphon') * 16,
    vampireArmorOnKill: c('vampire_siphon') * 8,
    ricochetDamagePct: Math.min(0.9, c('ricochet_rounds') * 0.45),
    chainLightningDamage: c('chain_lightning') * 55,
    extraAirJumps: Math.min(2, c('double_jump')),
    speedBonusMult: 1 + c('double_jump') * 0.1,
    explosiveReloadDamage: c('explosive_reloads') * 75,
    cryoSlowSec: c('cryo_bullets') > 0 ? 2.5 + (c('cryo_bullets') - 1) * 1.0 : 0,
    weaponDamageMult: 1 + c('overclocked_mag') * 0.2 + c('cryo_bullets') * 0.12,
    headshotBonusMult: 1 + c('executioner_crits') * 0.35,
    abilityChargeMult: 1 + c('executioner_crits') * 0.25,
    creditBonusMult: 1 + c('scavenger_surge') * 0.35,
    autoRefillMagOnKill: c('scavenger_surge') > 0,
  };
}

// =========================================================================
// 3. TACTICAL STEALTH, VISION CONES & REAR TAKEDOWNS
// =========================================================================

export interface StealthSampleInput {
  enemyPos: Vec3Tuple;
  enemyYaw: number;
  playerPos: Vec3Tuple;
  hasLineOfSight: boolean;
  playerCrouching: boolean;
  playerSprinting: boolean;
  playerCloaked: boolean;
  detectRange: number;
  dt: number;
}

/**
 * Computes how quickly an unalerted enemy builds suspicion (0..1) based on
 * vision cone angle, distance, stance (crouch vs sprint), and Optical Cloak.
 */
export function stepStealthSuspicion(currentSuspicion: number, input: StealthSampleInput): number {
  if (input.playerCloaked || !input.hasLineOfSight) {
    return Math.max(0, currentSuspicion - input.dt * 0.55);
  }
  const dx = input.playerPos.x - input.enemyPos.x;
  const dz = input.playerPos.z - input.enemyPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > input.detectRange) {
    return Math.max(0, currentSuspicion - input.dt * 0.45);
  }

  // Enemy forward in Three.js humanoid convention (+Z at yaw=0)
  const fwdX = Math.sin(input.enemyYaw);
  const fwdZ = Math.cos(input.enemyYaw);
  const dirLen = Math.max(0.001, dist);
  const dot = (dx * fwdX + dz * fwdZ) / dirLen;

  // Front 110° cone (dot > 0.57) detects rapidly; flank peripheral detects slowly; rear blind spot
  // only detects if player sprints loudly very close (< 4.2m)
  const inFrontCone = dot >= 0.57;
  const inPeripheral = dot >= 0.15 && dot < 0.57;
  const loudRearClose = !input.playerCrouching && input.playerSprinting && dist < 4.4;

  if (!inFrontCone && !inPeripheral && !loudRearClose) {
    return Math.max(0, currentSuspicion - input.dt * 0.35);
  }

  const distFactor = clamp(1.35 - dist / Math.max(6, input.detectRange), 0.35, 1.35);
  const stanceMult = input.playerCrouching ? 0.52 : input.playerSprinting ? 1.55 : 1.0;
  const coneMult = inFrontCone ? 1.55 : inPeripheral ? 0.72 : 1.25;
  const gain = input.dt * distFactor * stanceMult * coneMult;
  return clamp(currentSuspicion + gain, 0, 1);
}

/**
 * Checks whether the player is behind (or close-flank to) an unalerted/stunned enemy
 * and within melee takedown lunge range.
 */
export function canPerformRearTakedown(
  playerPos: Vec3Tuple,
  enemyPos: Vec3Tuple,
  enemyYaw: number,
  enemyAlerted: boolean,
  playerCloaked = false,
  maxDist = 2.9,
): boolean {
  const dx = playerPos.x - enemyPos.x;
  const dy = Math.abs(playerPos.y - enemyPos.y);
  const dz = playerPos.z - enemyPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist > maxDist || dy > 1.6) return false;
  if (playerCloaked) return true;

  // Vector from enemy to player vs enemy facing forward (+Z at yaw=0)
  const fwdX = Math.sin(enemyYaw);
  const fwdZ = Math.cos(enemyYaw);
  const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.001, dist);
  // dot < 0.15 means player is behind or flanking the enemy
  return !enemyAlerted && dot < 0.15;
}

export function computeStealthShotDamage(
  baseDamage: number,
  isSuppressed: boolean,
  enemyUnalerted: boolean,
  playerCloaked: boolean,
): { damage: number; isStealthBonus: boolean } {
  if (playerCloaked) {
    return { damage: Math.round(baseDamage * 1.45), isStealthBonus: true };
  }
  if (isSuppressed && enemyUnalerted) {
    return { damage: Math.round(baseDamage * 1.35), isStealthBonus: true };
  }
  return { damage: baseDamage, isStealthBonus: false };
}

// =========================================================================
// 4. DESTRUCTIBLE BOSS ARMOR PLATES & WEAKPOINTS
// =========================================================================

export interface BossArmorPlateState {
  id: string;
  label: string;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  localOffset: Vec3Tuple;
  halfExtents: Vec3Tuple;
}

export function createBossArmorPlates(
  worldId: WorldId,
  levelScale = 1.0,
): BossArmorPlateState[] {
  const def = getBiomeBossDefinition(worldId);
  const plateHp = Math.round(240 * levelScale);
  return [
    {
      id: 'plate_left',
      label: def.plateNames[0],
      hp: plateHp,
      maxHp: plateHp,
      destroyed: false,
      localOffset: { x: -1.38, y: 2.65, z: 0.2 },
      halfExtents: { x: 0.52, y: 0.58, z: 0.55 },
    },
    {
      id: 'plate_right',
      label: def.plateNames[1],
      hp: plateHp,
      maxHp: plateHp,
      destroyed: false,
      localOffset: { x: 1.38, y: 2.65, z: 0.2 },
      halfExtents: { x: 0.52, y: 0.58, z: 0.55 },
    },
    {
      id: 'plate_core',
      label: def.plateNames[2],
      hp: Math.round(plateHp * 1.15),
      maxHp: Math.round(plateHp * 1.15),
      destroyed: false,
      localOffset: { x: 0, y: 2.45, z: 0.92 },
      halfExtents: { x: 0.55, y: 0.52, z: 0.45 },
    },
  ];
}

export function applyBossPlateDamage(
  plates: BossArmorPlateState[],
  plateId: string,
  rawDamage: number,
): {
  shattered: boolean;
  shatteredLabel: string | null;
  bossHpDamage: number;
  remainingPlates: number;
} {
  const plate = plates.find((p) => p.id === plateId);
  if (!plate || plate.destroyed) {
    // Exposed weakpoint deals 2.0x damage directly to boss core!
    const remaining = plates.filter((p) => !p.destroyed).length;
    return {
      shattered: false,
      shatteredLabel: null,
      bossHpDamage: Math.round(rawDamage * (remaining === 0 ? 2.0 : 1.5)),
      remainingPlates: remaining,
    };
  }

  plate.hp = Math.max(0, plate.hp - rawDamage);
  let shattered = false;
  let shatteredLabel: string | null = null;
  if (plate.hp <= 0) {
    plate.destroyed = true;
    shattered = true;
    shatteredLabel = plate.label;
  }

  const remainingPlates = plates.filter((p) => !p.destroyed).length;
  // Shattering a plate deals a bonus shock chunk directly to boss HP
  const bossHpDamage = Math.round(rawDamage * 0.75) + (shattered ? 110 : 0);
  return { shattered, shatteredLabel, bossHpDamage, remainingPlates };
}

// =========================================================================
// 5. DYNAMIC MID-MATCH BIOME HAZARD SCHEDULER
// =========================================================================

export interface BiomeHazardRuntime {
  worldId: WorldId;
  phase: 'idle' | 'warning' | 'active';
  timerSec: number;
  definition: BiomeHazardDefinition;
}

export function createBiomeHazardRuntime(worldId: WorldId): BiomeHazardRuntime {
  return {
    worldId,
    phase: 'idle',
    timerSec: 22, // First hazard telegraphs 22s into match
    definition: getBiomeHazardDefinition(worldId),
  };
}

export function stepBiomeHazard(
  rt: BiomeHazardRuntime,
  dt: number,
): { next: BiomeHazardRuntime; phaseChanged: boolean } {
  if (dt <= 0 || rt.definition.effectKind === 'none') {
    return { next: rt, phaseChanged: false };
  }
  const nextTimer = rt.timerSec - dt;
  if (nextTimer > 0) {
    return { next: { ...rt, timerSec: nextTimer }, phaseChanged: false };
  }
  if (rt.phase === 'idle') {
    return {
      next: { ...rt, phase: 'warning', timerSec: 5.0 },
      phaseChanged: true,
    };
  }
  if (rt.phase === 'warning') {
    return {
      next: { ...rt, phase: 'active', timerSec: 12.0 },
      phaseChanged: true,
    };
  }
  return {
    next: { ...rt, phase: 'idle', timerSec: 28.0 },
    phaseChanged: true,
  };
}

// =========================================================================
// 6. INTERACTIVE ARENA: JUMP PADS, ZIPLINE, MOUNTED TURRET & VEHICLE MATH
// =========================================================================

export function computeJumpPadVelocity(launchUp = 17.5, forwardBoost = 6.5, yaw = 0): Vec3Tuple {
  return {
    x: -Math.sin(yaw) * forwardBoost,
    y: launchUp,
    z: -Math.cos(yaw) * forwardBoost,
  };
}

export function interpolateZipline(
  start: Vec3Tuple,
  end: Vec3Tuple,
  progress01: number,
): Vec3Tuple {
  const t = clamp(progress01, 0, 1);
  // Slight catenary dip in the middle for authentic cable tension
  const sag = Math.sin(t * Math.PI) * 0.45;
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t - sag,
    z: start.z + (end.z - start.z) * t,
  };
}

export function stepTurretHeat(
  currentHeat: number,
  overheated: boolean,
  isFiring: boolean,
  dt: number,
): { heat: number; overheated: boolean; canFire: boolean } {
  let heat = currentHeat;
  let locked = overheated;
  if (isFiring && !locked) {
    heat = clamp(heat + dt * 0.28, 0, 1);
    if (heat >= 1) {
      locked = true;
    }
  } else {
    const coolRate = locked ? 0.34 : 0.42;
    heat = clamp(heat - dt * coolRate, 0, 1);
    if (locked && heat <= 0.25) {
      locked = false;
    }
  }
  return { heat, overheated: locked, canFire: !locked };
}

export function stepVehicleKinematics(
  pos: Vec3Tuple,
  yaw: number,
  speed: number,
  throttle: number,
  steer: number,
  dt: number,
  arenaLimit = 36,
): { pos: Vec3Tuple; yaw: number; speed: number } {
  const maxFwd = 13.5;
  const maxRev = -6.5;
  const accel = throttle !== 0 ? 18.0 : 12.0;
  const targetSpeed = throttle > 0 ? throttle * maxFwd : throttle * Math.abs(maxRev);
  const nextSpeed =
    speed + clamp(targetSpeed - speed, -accel * dt, accel * dt);

  const steerSign = nextSpeed >= -0.2 ? 1 : -1;
  const turnSpeed = Math.abs(nextSpeed) > 0.35 ? 1.85 : 1.05;
  const nextYaw = yaw - steer * turnSpeed * steerSign * dt;

  const nextX = clamp(pos.x - Math.sin(nextYaw) * nextSpeed * dt, -arenaLimit, arenaLimit);
  const nextZ = clamp(pos.z - Math.cos(nextYaw) * nextSpeed * dt, -arenaLimit, arenaLimit);

  return {
    pos: { x: nextX, y: pos.y, z: nextZ },
    yaw: nextYaw,
    speed: nextSpeed,
  };
}

// =========================================================================
// 7. NEW GAME MODES PURE RULES (ESCORT, KOTH, INFECTED, GAUNTLET)
// =========================================================================

export function stepEscortPayloadProgress(
  currentProgress01: number,
  playerInRadius: boolean,
  contestedByEnemy: boolean,
  dt: number,
): number {
  if (currentProgress01 >= 1) return 1;
  if (!playerInRadius || contestedByEnemy) return currentProgress01;
  // ~40 seconds of uncontested pushing completes full escort
  return clamp(currentProgress01 + dt * 0.025, 0, 1);
}

export function stepKothHill(
  state: {
    hillIndex: number;
    hillCount: number;
    rotationTimerSec: number;
    playerScore: number;
    enemyScore: number;
  },
  playerInHill: boolean,
  enemyInHill: boolean,
  dt: number,
): {
  hillIndex: number;
  rotationTimerSec: number;
  playerScore: number;
  enemyScore: number;
  hillRotated: boolean;
} {
  let hillIndex = state.hillIndex;
  let rotationTimerSec = state.rotationTimerSec - dt;
  let hillRotated = false;
  if (rotationTimerSec <= 0) {
    hillIndex = (hillIndex + 1) % Math.max(1, state.hillCount);
    rotationTimerSec = 30;
    hillRotated = true;
  }

  let playerScore = state.playerScore;
  let enemyScore = state.enemyScore;
  if (playerInHill && !enemyInHill) {
    playerScore = Math.min(100, playerScore + dt * 4.5);
  } else if (enemyInHill && !playerInHill) {
    enemyScore = Math.min(100, enemyScore + dt * 2.2);
  }

  return { hillIndex, rotationTimerSec, playerScore, enemyScore, hillRotated };
}

export function computeGauntletWaveParams(wave: number): {
  squadSize: number;
  hpMult: number;
  dmgMult: number;
  spawnBoss: boolean;
} {
  const safeWave = Math.max(1, Math.floor(wave));
  return {
    squadSize: Math.min(10, 4 + Math.floor(safeWave * 0.85)),
    hpMult: 1 + (safeWave - 1) * 0.16,
    dmgMult: 1 + (safeWave - 1) * 0.09,
    spawnBoss: safeWave % 3 === 0,
  };
}
