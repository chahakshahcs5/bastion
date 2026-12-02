import type {
  BoxColliderDef,
  ScorestreakHudState,
  ScorestreakId,
  SquadOrder,
  Vec3Tuple,
} from '../types/game';
import { clamp } from './MathUtils';

// =========================================================================
// 1. VAULTING & MANTLING DETECTION (0.55m - 1.85m climbable ledges)
// =========================================================================

export interface VaultTargetResult {
  canVault: boolean;
  boxId?: string;
  landingPos?: Vec3Tuple;
  ledgeHeight?: number;
}

/**
 * Pure geometric vault/mantle check.
 * Detects a climbable cover/crate/obstacle ledge 0.55m-1.85m above the player's feet
 * directly ahead of the player and verifies there is standing clearance on top.
 */
export function findVaultTarget(
  feetPos: Vec3Tuple,
  forwardX: number,
  forwardZ: number,
  boxes: readonly BoxColliderDef[],
  playerHeight = 1.8,
  playerRadius = 0.38,
): VaultTargetResult {
  const fLen = Math.hypot(forwardX, forwardZ);
  if (fLen < 0.001) return { canVault: false };
  const dirX = forwardX / fLen;
  const dirZ = forwardZ / fLen;

  // Probe points 0.55m to 1.25m ahead of the player
  const probeDistances = [0.65, 0.95, 1.25];
  let bestCandidate: VaultTargetResult | null = null;
  let bestDist = Infinity;

  for (const box of boxes) {
    if (box.tag === 'ground') continue;
    const topY = box.center.y + box.halfExtents.y;
    const ledgeHeight = topY - feetPos.y;
    if (ledgeHeight < 0.55 || ledgeHeight > 1.85) continue;

    const minX = box.center.x - box.halfExtents.x;
    const maxX = box.center.x + box.halfExtents.x;
    const minZ = box.center.z - box.halfExtents.z;
    const maxZ = box.center.z + box.halfExtents.z;

    for (const d of probeDistances) {
      const px = feetPos.x + dirX * d;
      const pz = feetPos.z + dirZ * d;
      if (px >= minX - 0.12 && px <= maxX + 0.12 && pz >= minZ - 0.12 && pz <= maxZ + 0.12) {
        // Compute a safe landing spot slightly onto the top surface
        const landX = clamp(feetPos.x + dirX * (d + 0.32), minX + 0.18, maxX - 0.18);
        const landZ = clamp(feetPos.z + dirZ * (d + 0.32), minZ + 0.18, maxZ - 0.18);
        const landingPos: Vec3Tuple = { x: landX, y: topY + 0.03, z: landZ };

        // Verify standing clearance above the landing spot against all other solid boxes
        let obstructed = false;
        for (const other of boxes) {
          if (other.id === box.id || other.tag === 'ground') continue;
          const oMinX = other.center.x - other.halfExtents.x - playerRadius * 0.7;
          const oMaxX = other.center.x + other.halfExtents.x + playerRadius * 0.7;
          const oMinY = other.center.y - other.halfExtents.y;
          const oMaxY = other.center.y + other.halfExtents.y;
          const oMinZ = other.center.z - other.halfExtents.z - playerRadius * 0.7;
          const oMaxZ = other.center.z + other.halfExtents.z + playerRadius * 0.7;
          if (
            landingPos.x > oMinX &&
            landingPos.x < oMaxX &&
            landingPos.z > oMinZ &&
            landingPos.z < oMaxZ &&
            landingPos.y + playerHeight > oMinY + 0.05 &&
            landingPos.y < oMaxY - 0.05
          ) {
            obstructed = true;
            break;
          }
        }

        if (!obstructed && d < bestDist) {
          bestDist = d;
          bestCandidate = {
            canVault: true,
            boxId: box.id,
            landingPos,
            ledgeHeight,
          };
        }
        break;
      }
    }
  }

  return bestCandidate ?? { canVault: false };
}

// =========================================================================
// 2. SCORESTREAKS (3-Kill EMP, 5-Kill Supply Drop, 7-Kill Carpet Airstrike)
// =========================================================================

export const SCORESTREAK_THRESHOLDS: Record<ScorestreakId, number> = {
  emp: 3,
  supply_drop: 5,
  airstrike: 7,
};

export function createInitialScorestreakState(): ScorestreakHudState {
  return {
    streakKills: 0,
    empReady: false,
    supplyDropReady: false,
    airstrikeReady: false,
    empActiveSec: 0,
  };
}

export function advanceScorestreakOnKill(prev: ScorestreakHudState): {
  next: ScorestreakHudState;
  newlyUnlocked: ScorestreakId | null;
} {
  const streakKills = prev.streakKills + 1;
  let newlyUnlocked: ScorestreakId | null = null;
  let empReady = prev.empReady;
  let supplyDropReady = prev.supplyDropReady;
  let airstrikeReady = prev.airstrikeReady;

  if (streakKills === SCORESTREAK_THRESHOLDS.emp && !empReady) {
    empReady = true;
    newlyUnlocked = 'emp';
  } else if (streakKills === SCORESTREAK_THRESHOLDS.supply_drop && !supplyDropReady) {
    supplyDropReady = true;
    newlyUnlocked = 'supply_drop';
  } else if (streakKills === SCORESTREAK_THRESHOLDS.airstrike && !airstrikeReady) {
    airstrikeReady = true;
    newlyUnlocked = 'airstrike';
  }

  return {
    next: {
      ...prev,
      streakKills,
      empReady,
      supplyDropReady,
      airstrikeReady,
    },
    newlyUnlocked,
  };
}

export function consumeScorestreak(
  prev: ScorestreakHudState,
  id: ScorestreakId,
): { ok: boolean; next: ScorestreakHudState } {
  if (id === 'emp') {
    if (!prev.empReady) return { ok: false, next: prev };
    return {
      ok: true,
      next: { ...prev, empReady: false, empActiveSec: 6.0 },
    };
  }
  if (id === 'supply_drop') {
    if (!prev.supplyDropReady) return { ok: false, next: prev };
    return {
      ok: true,
      next: { ...prev, supplyDropReady: false },
    };
  }
  if (!prev.airstrikeReady) return { ok: false, next: prev };
  return {
    ok: true,
    next: { ...prev, airstrikeReady: false },
  };
}

// =========================================================================
// 3. ARMOR PLATING & SELF-REVIVE / LAST STAND STATE TRANSITIONS
// =========================================================================

export const ARMOR_PLATE_RESTORE = 50;
export const ARMOR_PLATE_DURATION_SEC = 1.4;
export const SELF_REVIVE_DURATION_SEC = 2.8;
export const LAST_STAND_BLEEDOUT_SEC = 14.0;

export function canStartArmorPlating(
  armor: number,
  maxArmor: number,
  armorPlates: number,
  isDowned: boolean,
  isAlreadyPlating: boolean,
): boolean {
  return !isDowned && !isAlreadyPlating && armorPlates > 0 && armor < maxArmor;
}

export function applyArmorPlateRestore(
  armor: number,
  maxArmor: number,
  armorPlates: number,
): { armor: number; armorPlates: number; restored: number } {
  if (armorPlates <= 0 || armor >= maxArmor) {
    return { armor, armorPlates, restored: 0 };
  }
  const nextArmor = Math.min(maxArmor, armor + ARMOR_PLATE_RESTORE);
  return {
    armor: nextArmor,
    armorPlates: armorPlates - 1,
    restored: nextArmor - armor,
  };
}

export function evaluateLethalHitWithSelfRevive(
  healthAfterHit: number,
  selfReviveKits: number,
  alreadyDowned: boolean,
): { outcome: 'alive' | 'downed' | 'defeat' } {
  if (healthAfterHit > 0) return { outcome: 'alive' };
  if (!alreadyDowned && selfReviveKits > 0) return { outcome: 'downed' };
  return { outcome: 'defeat' };
}

export function applySelfReviveRecovery(
  maxHealth: number,
  maxArmor: number,
  selfReviveKits: number,
): { health: number; armor: number; selfReviveKits: number } {
  return {
    health: Math.min(maxHealth, 60),
    armor: Math.min(maxArmor, 25),
    selfReviveKits: Math.max(0, selfReviveKits - 1),
  };
}

// =========================================================================
// 4. EXTRACTION RAID PROGRESSION
// =========================================================================

export const EXTRACTION_HOLD_SEC = 6.0;
export const EXTRACTION_INTEL_CREDIT_BONUS = 300;

export interface ExtractionPureState {
  intelCollected: number;
  intelTotal: number;
  extractionActive: boolean;
  extractionProgress: number; // 0..1
  extracted: boolean;
}

export function collectExtractionIntel(state: ExtractionPureState): {
  next: ExtractionPureState;
  flareActivated: boolean;
  creditBonus: number;
} {
  if (state.extracted) {
    return { next: state, flareActivated: false, creditBonus: 0 };
  }
  const nextCount = Math.min(state.intelTotal, state.intelCollected + 1);
  const flareActivated = !state.extractionActive && nextCount >= state.intelTotal;
  return {
    next: {
      ...state,
      intelCollected: nextCount,
      extractionActive: state.extractionActive || nextCount >= state.intelTotal,
    },
    flareActivated,
    creditBonus: nextCount > state.intelCollected ? EXTRACTION_INTEL_CREDIT_BONUS : 0,
  };
}

export function advanceExtractionFlare(
  state: ExtractionPureState,
  inZone: boolean,
  dt: number,
): { next: ExtractionPureState; justExtracted: boolean } {
  if (!state.extractionActive || state.extracted) {
    return { next: state, justExtracted: false };
  }
  const nextProgress = inZone
    ? clamp(state.extractionProgress + dt / EXTRACTION_HOLD_SEC, 0, 1)
    : Math.max(0, state.extractionProgress - dt * 0.28);
  const justExtracted = nextProgress >= 1;
  return {
    next: {
      ...state,
      extractionProgress: nextProgress,
      extracted: justExtracted,
    },
    justExtracted,
  };
}

// =========================================================================
// 5. SQUAD AI COMMAND TARGET SOLVER
// =========================================================================

export function computeSquadAllyTarget(
  order: SquadOrder,
  playerPos: Vec3Tuple,
  playerYaw: number,
  allyIndex: number,
  holdAnchor: Vec3Tuple | null,
  nearestEnemyPos: Vec3Tuple | null,
): Vec3Tuple {
  const sideSign = allyIndex % 2 === 0 ? -1 : 1;
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);
  const forwardX = -Math.sin(playerYaw);
  const forwardZ = -Math.cos(playerYaw);

  if (order === 'revive') {
    return {
      x: clamp(playerPos.x + sideSign * 1.4, -40, 40),
      y: playerPos.y,
      z: clamp(playerPos.z + 1.2, -40, 40),
    };
  }

  if (order === 'hold' && holdAnchor) {
    return {
      x: clamp(holdAnchor.x + sideSign * 2.2, -40, 40),
      y: holdAnchor.y,
      z: clamp(holdAnchor.z + (allyIndex === 0 ? -1.0 : 1.0), -40, 40),
    };
  }

  if (order === 'flank') {
    if (nearestEnemyPos) {
      const dx = nearestEnemyPos.x - playerPos.x;
      const dz = nearestEnemyPos.z - playerPos.z;
      const d = Math.max(0.001, Math.hypot(dx, dz));
      const perpX = (-dz / d) * sideSign;
      const perpZ = (dx / d) * sideSign;
      return {
        x: clamp(nearestEnemyPos.x + perpX * 7.5 - (dx / d) * 6.5, -40, 40),
        y: 0,
        z: clamp(nearestEnemyPos.z + perpZ * 7.5 - (dz / d) * 6.5, -40, 40),
      };
    }
    return {
      x: clamp(playerPos.x + forwardX * 10 + rightX * sideSign * 6, -40, 40),
      y: playerPos.y,
      z: clamp(playerPos.z + forwardZ * 10 + rightZ * sideSign * 6, -40, 40),
    };
  }

  // Default: 'follow' — tactical echelon flank behind and beside player
  return {
    x: clamp(playerPos.x - forwardX * 3.4 + rightX * sideSign * 2.8, -40, 40),
    y: playerPos.y,
    z: clamp(playerPos.z - forwardZ * 3.4 + rightZ * sideSign * 2.8, -40, 40),
  };
}
