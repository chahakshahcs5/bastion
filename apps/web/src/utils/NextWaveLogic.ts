import type {
  BoxColliderDef,
  DayCycleHudState,
  FinalKillcamState,
  OverclockElement,
  Vec3Tuple,
  WeaponOverclockHudState,
} from '../types/game';
import { clamp, dist3D } from './MathUtils';

// =========================================================================
// 1. TACTICAL GRAPPLE HOOK SOLVER
// =========================================================================

export const GRAPPLE_MAX_RANGE = 32;
export const GRAPPLE_MIN_RANGE = 4.5;
export const GRAPPLE_COOLDOWN_SEC = 5.0;
export const GRAPPLE_PULL_SPEED = 24.0;

export interface GrappleAnchorResult {
  hit: boolean;
  anchor?: Vec3Tuple;
  distance?: number;
}

/**
 * Ray-marches against world BoxColliderDefs to find a valid rooftop/wall grapple point.
 */
export function findGrappleAnchor(
  origin: Vec3Tuple,
  dir: Vec3Tuple,
  boxes: readonly BoxColliderDef[],
  maxRange = GRAPPLE_MAX_RANGE,
): GrappleAnchorResult {
  const len = Math.hypot(dir.x, dir.y, dir.z);
  if (len < 0.0001) return { hit: false };
  const dx = dir.x / len;
  const dy = dir.y / len;
  const dz = dir.z / len;

  const step = 0.55;
  for (let d = GRAPPLE_MIN_RANGE; d <= maxRange; d += step) {
    const px = origin.x + dx * d;
    const py = origin.y + dy * d;
    const pz = origin.z + dz * d;
    if (py < 0.6) continue;

    for (const b of boxes) {
      if (b.tag === 'ground') continue;
      const minX = b.center.x - b.halfExtents.x - 0.15;
      const maxX = b.center.x + b.halfExtents.x + 0.15;
      const minY = b.center.y - b.halfExtents.y;
      const maxY = b.center.y + b.halfExtents.y + 0.2;
      const minZ = b.center.z - b.halfExtents.z - 0.15;
      const maxZ = b.center.z + b.halfExtents.z + 0.15;

      if (px >= minX && px <= maxX && py >= minY && py <= maxY && pz >= minZ && pz <= maxZ) {
        // Snap anchor slightly above ledge if hitting near top so player crests rooftops cleanly
        const topY = b.center.y + b.halfExtents.y;
        const anchorY = topY - py < 1.3 ? topY + 0.25 : py;
        return {
          hit: true,
          anchor: { x: px, y: anchorY, z: pz },
          distance: d,
        };
      }
    }
  }
  return { hit: false };
}

export function stepGrapplePull(
  playerPos: Vec3Tuple,
  anchor: Vec3Tuple,
  dt: number,
  speed = GRAPPLE_PULL_SPEED,
): { nextPos: Vec3Tuple; arrived: boolean } {
  const dx = anchor.x - playerPos.x;
  const dy = anchor.y - (playerPos.y + 0.8);
  const dz = anchor.z - playerPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 1.65) {
    return {
      nextPos: {
        x: anchor.x - (dx / Math.max(0.01, dist)) * 0.5,
        y: Math.max(playerPos.y, anchor.y - 0.2),
        z: anchor.z - (dz / Math.max(0.01, dist)) * 0.5,
      },
      arrived: true,
    };
  }
  const move = Math.min(dist, speed * dt);
  return {
    nextPos: {
      x: playerPos.x + (dx / dist) * move,
      y: playerPos.y + (dy / dist) * move + 1.8 * dt,
      z: playerPos.z + (dz / dist) * move,
    },
    arrived: false,
  };
}

// =========================================================================
// 2. WEAPON OVERCLOCK BENCH ("PACK-A-PUNCH" MK.I -> MK.II -> MK.III)
// =========================================================================

export const OVERCLOCK_COSTS: Record<1 | 2, number> = {
  1: 450, // Mk.II
  2: 850, // Mk.III
};

export interface WeaponOverclockState {
  tier: 0 | 1 | 2;
  element: OverclockElement;
}

const ELEMENT_CYCLE: readonly OverclockElement[] = ['incendiary', 'cryo', 'shock'];

export function getOverclockDamageMultiplier(tier: 0 | 1 | 2): number {
  if (tier === 2) return 1.75;
  if (tier === 1) return 1.35;
  return 1.0;
}

export function getOverclockRpmMultiplier(tier: 0 | 1 | 2): number {
  if (tier === 2) return 1.3;
  if (tier === 1) return 1.18;
  return 1.0;
}

export function upgradeWeaponOverclock(
  current: WeaponOverclockState,
  credits: number,
  seedIndex = 0,
): { ok: boolean; next: WeaponOverclockState; cost: number; error?: string } {
  if (current.tier >= 2) {
    return { ok: false, next: current, cost: 0, error: 'Weapon already maxed at MK.III!' };
  }
  const nextTier = (current.tier + 1) as 1 | 2;
  const cost = OVERCLOCK_COSTS[nextTier];
  if (credits < cost) {
    return {
      ok: false,
      next: current,
      cost: 0,
      error: `Need $${cost} CR to overclock to MK.${nextTier === 1 ? 'II' : 'III'}.`,
    };
  }
  const element =
    current.element !== 'none'
      ? current.element
      : ELEMENT_CYCLE[Math.abs(seedIndex) % ELEMENT_CYCLE.length];
  return {
    ok: true,
    next: { tier: nextTier, element },
    cost,
  };
}

export function formatWeaponOverclockHud(state: WeaponOverclockState): WeaponOverclockHudState {
  if (state.tier === 0) {
    return { tier: 0, element: 'none', label: 'STD', accentHex: '#94a3b8' };
  }
  const roman = state.tier === 2 ? 'MK.III' : 'MK.II';
  const elLabel = state.element.toUpperCase();
  const accentHex =
    state.element === 'incendiary' ? '#f97316' : state.element === 'cryo' ? '#38bdf8' : '#a855f7';
  return {
    tier: state.tier,
    element: state.element,
    label: `${roman} · ${elLabel}`,
    accentHex,
  };
}

// =========================================================================
// 3. SHRINKING PLASMA STORM ZONE ("LAST OPERATIVE STANDING")
// =========================================================================

export interface StormZonePureState {
  phase: number; // 1..4
  radius: number;
  targetRadius: number;
  holdTimerSec: number;
  shrinking: boolean;
  centerX: number;
  centerZ: number;
}

const STORM_PHASE_RADII = [44, 30, 18, 8.5, 4.5] as const;

export function createInitialStormZone(centerX = 0, centerZ = 0): StormZonePureState {
  return {
    phase: 1,
    radius: STORM_PHASE_RADII[0],
    targetRadius: STORM_PHASE_RADII[1],
    holdTimerSec: 18,
    shrinking: false,
    centerX,
    centerZ,
  };
}

export function stepStormZone(state: StormZonePureState, dt: number): StormZonePureState {
  if (!state.shrinking) {
    const nextHold = state.holdTimerSec - dt;
    if (nextHold <= 0) {
      return { ...state, holdTimerSec: 0, shrinking: true };
    }
    return { ...state, holdTimerSec: nextHold };
  }

  const shrinkRate = 1.65; // meters/sec
  const nextRadius = Math.max(state.targetRadius, state.radius - shrinkRate * dt);
  if (nextRadius <= state.targetRadius + 0.01) {
    const nextPhase = Math.min(4, state.phase + 1);
    const nextTarget = STORM_PHASE_RADII[Math.min(STORM_PHASE_RADII.length - 1, nextPhase)];
    return {
      ...state,
      phase: nextPhase,
      radius: state.targetRadius,
      targetRadius: nextTarget,
      holdTimerSec: nextPhase >= 4 ? 999 : 14,
      shrinking: false,
    };
  }
  return { ...state, radius: nextRadius };
}

export function isPointOutsideStorm(
  pos: Vec3Tuple,
  storm: Pick<StormZonePureState, 'centerX' | 'centerZ' | 'radius'>,
): boolean {
  const dist = Math.hypot(pos.x - storm.centerX, pos.z - storm.centerZ);
  return dist > storm.radius;
}

export function getStormDamagePerSec(phase: number): number {
  return 5 + Math.max(0, phase - 1) * 3.5;
}

export type LootTier = 'rare' | 'epic' | 'legendary';

export function rollTieredLootWeapon(tier: LootTier, rng = Math.random): string {
  const pools: Record<LootTier, readonly string[]> = {
    rare: ['m41_carbine', 'ak47_vanguard', 'mp9_smg', 'm870_breacher', 'p90_pdw'],
    epic: ['scar_h', 'kriss_vector', 'aa12_auto', 'm249_saw', 'mk14_ebr'],
    legendary: ['railgun_x9', 'barrett_m82', 'minigun_m134', 'plasma_rifle', 'intervention_m200'],
  };
  const pool = pools[tier];
  const idx = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[idx];
}

// =========================================================================
// 4. FPV RECON / EXPLOSIVE MICRO-DRONE STATE
// =========================================================================

export const FPV_DRONE_MAX_BATTERY_SEC = 16.0;
export const FPV_DRONE_COOLDOWN_SEC = 18.0;
export const FPV_DRONE_TAG_RADIUS = 26.0;
export const FPV_DRONE_BLAST_RADIUS = 7.5;
export const FPV_DRONE_BLAST_DAMAGE = 145;

export interface FpvDronePureState {
  active: boolean;
  batterySec: number;
  cooldownSec: number;
  position: Vec3Tuple;
  yaw: number;
  pitch: number;
}

export function createInitialFpvDroneState(): FpvDronePureState {
  return {
    active: false,
    batterySec: FPV_DRONE_MAX_BATTERY_SEC,
    cooldownSec: 0,
    position: { x: 0, y: 2.5, z: 0 },
    yaw: 0,
    pitch: 0,
  };
}

export function launchFpvDrone(
  state: FpvDronePureState,
  playerPos: Vec3Tuple,
  playerYaw: number,
): { launched: boolean; next: FpvDronePureState } {
  if (state.active || state.cooldownSec > 0) {
    return { launched: false, next: state };
  }
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  return {
    launched: true,
    next: {
      active: true,
      batterySec: FPV_DRONE_MAX_BATTERY_SEC,
      cooldownSec: 0,
      position: {
        x: clamp(playerPos.x + fwdX * 1.4, -40, 40),
        y: clamp(playerPos.y + 2.2, 1.4, 20),
        z: clamp(playerPos.z + fwdZ * 1.4, -40, 40),
      },
      yaw: playerYaw,
      pitch: -0.12,
    },
  };
}

export function stepFpvDrone(
  state: FpvDronePureState,
  input: { forward: number; right: number; upDown: number; yawDelta: number; pitchDelta: number },
  dt: number,
): { next: FpvDronePureState; batteryExpired: boolean } {
  if (!state.active) {
    return {
      next: { ...state, cooldownSec: Math.max(0, state.cooldownSec - dt) },
      batteryExpired: false,
    };
  }
  const nextBattery = Math.max(0, state.batterySec - dt);
  if (nextBattery <= 0) {
    return {
      next: {
        ...state,
        active: false,
        batterySec: 0,
        cooldownSec: FPV_DRONE_COOLDOWN_SEC,
      },
      batteryExpired: true,
    };
  }

  const nextYaw = state.yaw + input.yawDelta;
  const nextPitch = clamp(state.pitch + input.pitchDelta, -1.15, 0.85);
  const fwdX = -Math.sin(nextYaw);
  const fwdZ = -Math.cos(nextYaw);
  const rightX = Math.cos(nextYaw);
  const rightZ = -Math.sin(nextYaw);
  const speed = 15.5;

  const nextPos: Vec3Tuple = {
    x: clamp(
      state.position.x + (fwdX * input.forward + rightX * input.right) * speed * dt,
      -42,
      42,
    ),
    y: clamp(state.position.y + input.upDown * 9.5 * dt, 1.2, 22),
    z: clamp(
      state.position.z + (fwdZ * input.forward + rightZ * input.right) * speed * dt,
      -42,
      42,
    ),
  };

  return {
    next: {
      ...state,
      batterySec: nextBattery,
      position: nextPos,
      yaw: nextYaw,
      pitch: nextPitch,
    },
    batteryExpired: false,
  };
}

// =========================================================================
// 5. DYNAMIC DAY-TO-NIGHT CYCLE & SHOOTABLE FLOODLIGHT STEALTH
// =========================================================================

export interface DayCycleEvaluation {
  hour24: number;
  timeLabel: string;
  phaseLabel: 'DAY' | 'DUSK' | 'NIGHT' | 'DAWN';
  darkness: number; // 0 (noon) .. 1 (midnight)
  sunElevationRad: number;
}

/**
 * Evaluates a smooth 24-hour tactical clock cycle (1 full day-night pass = 240s by default).
 * Starts at golden afternoon (16.5h) so matches naturally transition through dusk into midnight.
 */
export function evaluateDayNightCycle(
  elapsedSec: number,
  startHour = 16.5,
  fullCycleSec = 240,
): DayCycleEvaluation {
  const hour24 = (startHour + (elapsedSec / fullCycleSec) * 24) % 24;
  const hh = Math.floor(hour24);
  const mm = Math.floor((hour24 - hh) * 60);
  const timeLabel = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  // Sun angle: noon (12:00) = +PI/2, midnight (0:00) = -PI/2
  const sunElevationRad = Math.sin(((hour24 - 6) / 24) * Math.PI * 2) * (Math.PI * 0.45);
  // Darkness: 0 at daylight (elevation > 0.25), 1 at deep night (elevation < -0.15)
  const darkness = clamp((0.25 - sunElevationRad) / 0.5, 0, 1);

  let phaseLabel: 'DAY' | 'DUSK' | 'NIGHT' | 'DAWN' = 'DAY';
  if (hour24 >= 17.5 && hour24 < 20.5) phaseLabel = 'DUSK';
  else if (hour24 >= 20.5 || hour24 < 5.0) phaseLabel = 'NIGHT';
  else if (hour24 >= 5.0 && hour24 < 7.5) phaseLabel = 'DAWN';

  return {
    hour24,
    timeLabel,
    phaseLabel,
    darkness,
    sunElevationRad,
  };
}

export interface ArenaLightNode {
  id: string;
  position: Vec3Tuple;
  intact: boolean;
  radius: number;
}

/**
 * Returns true if the player is currently standing in a shadowed/dark stealth pocket
 * (either due to night darkness or because nearby floodlights have been shot out).
 */
export function isPlayerInDarkPocket(
  playerPos: Vec3Tuple,
  lights: readonly ArenaLightNode[],
  cycleDarkness: number,
  flashlightOn: boolean,
): boolean {
  if (flashlightOn) return false;
  let nearIntactLight = false;
  let nearBrokenLight = false;
  for (const light of lights) {
    const d = dist3D(playerPos, light.position);
    if (d <= light.radius) {
      if (light.intact) nearIntactLight = true;
      else nearBrokenLight = true;
    }
  }
  if (nearIntactLight) return false;
  return nearBrokenLight || cycleDarkness >= 0.55;
}

export function buildDayCycleHud(
  evalData: DayCycleEvaluation,
  lights: readonly ArenaLightNode[],
  inDarkPocket: boolean,
): DayCycleHudState {
  return {
    timeLabel: evalData.timeLabel,
    phaseLabel: evalData.phaseLabel,
    darkness: evalData.darkness,
    lightsIntact: lights.filter((l) => l.intact).length,
    lightsTotal: lights.length,
    inDarkPocket,
  };
}

// =========================================================================
// 6. 3D TACTICAL PING CLASSIFICATION & FINAL KILLCAM
// =========================================================================

export interface TacticalPingEntry {
  id: string;
  kind: 'hostile' | 'loot' | 'move';
  label: string;
  position: Vec3Tuple;
  remainingSec: number;
  sender?: string;
}

export function classifyPingTarget(
  hitEnemyName: string | null,
  hitPoiLabel: string | null,
): { kind: 'hostile' | 'loot' | 'move'; label: string } {
  if (hitEnemyName) {
    return { kind: 'hostile', label: `HOSTILE · ${hitEnemyName.toUpperCase()}` };
  }
  if (hitPoiLabel) {
    return { kind: 'loot', label: hitPoiLabel.toUpperCase() };
  }
  return { kind: 'move', label: 'MOVE / WATCH HERE' };
}

export const FINAL_KILLCAM_DURATION_SEC = 3.0;
export const FINAL_KILLCAM_TIMESCALE = 0.24;

export function createFinalKillcamState(
  attackerName: string,
  victimName: string,
  weaponName: string,
  isHeadshot: boolean,
): FinalKillcamState {
  return {
    active: true,
    attackerName,
    victimName,
    weaponName,
    isHeadshot,
    remainingSec: FINAL_KILLCAM_DURATION_SEC,
  };
}

export function stepFinalKillcam(
  state: FinalKillcamState,
  realDt: number,
): { next: FinalKillcamState; finished: boolean } {
  if (!state.active) return { next: state, finished: false };
  const remaining = Math.max(0, state.remainingSec - realDt);
  if (remaining <= 0) {
    return {
      next: { ...state, active: false, remainingSec: 0 },
      finished: true,
    };
  }
  return {
    next: { ...state, remainingSec: remaining },
    finished: false,
  };
}
