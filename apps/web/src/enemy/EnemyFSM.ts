import { ENEMY_CATALOG, type EnemyArchetypeConfig } from '../data/EnemyCatalog';
import type { EnemyArchetype, EnemyFSMState, Vec3Tuple } from '../types/game';
import { stepStealthSuspicion } from '../utils/GameplayFeaturesLogic';
import { dist3D, distSqXZ } from '../utils/MathUtils';

export const ARCHETYPE_CONFIGS: Record<EnemyArchetype, EnemyArchetypeConfig> = ENEMY_CATALOG;

export interface EnemyBrainState {
  id: string;
  archetype: EnemyArchetype;
  fsm: EnemyFSMState;
  hp: number;
  maxHp: number;
  position: Vec3Tuple;
  yaw: number;
  waypoints: Vec3Tuple[];
  waypointIndex: number;
  stateTimer: number;
  stunTimer: number;
  attackCooldown: number;
  burstRemaining: number;
  burstTimer: number;
  strafeSign: 1 | -1;
  hasAttackToken: boolean;
  lastKnownPlayerPos: Vec3Tuple | null;
  alertMemoryTimer: number;
  suspicion: number; // 0..1 stealth awareness meter
}

export interface EnemyTickInput {
  dt: number;
  playerPos: Vec3Tuple;
  playerAlive: boolean;
  hasLineOfSight: boolean;
  allowRespawn?: boolean;
  playerCrouching?: boolean;
  playerSprinting?: boolean;
  playerCloaked?: boolean;
  meleeHordeOnly?: boolean;
  canAcquireAttackToken: () => boolean;
  releaseAttackToken: () => void;
}

export interface EnemyTickOutput {
  moveDirX: number;
  moveDirZ: number;
  moveSpeed: number;
  desiredYaw: number;
  enteredWindup: boolean;
  fireShot: boolean;
  readyToRespawn: boolean;
}

export function createEnemyBrain(
  id: string,
  archetype: EnemyArchetype,
  spawnPos: Vec3Tuple,
  spawnYaw: number,
  waypoints: Vec3Tuple[],
  hpMult = 1.0,
): EnemyBrainState {
  const cfg = ARCHETYPE_CONFIGS[archetype];
  const scaledHp = Math.round(cfg.maxHp * hpMult);
  return {
    id,
    archetype,
    fsm: 'PATROL',
    hp: scaledHp,
    maxHp: scaledHp,
    position: { ...spawnPos },
    yaw: spawnYaw,
    waypoints: waypoints.length > 0 ? waypoints.map((w) => ({ ...w })) : [{ ...spawnPos }],
    waypointIndex: 0,
    stateTimer: 0,
    stunTimer: 0,
    attackCooldown: 0.6,
    burstRemaining: 0,
    burstTimer: 0,
    strafeSign: Math.random() > 0.5 ? 1 : -1,
    hasAttackToken: false,
    lastKnownPlayerPos: null,
    alertMemoryTimer: 0,
    suspicion: 0,
  };
}

export function stunEnemyBrain(
  brain: EnemyBrainState,
  durationSec: number,
  releaseToken: () => void,
): boolean {
  if (brain.fsm === 'DEAD' || brain.fsm === 'RESPAWN') return false;
  if (brain.hasAttackToken) {
    brain.hasAttackToken = false;
    releaseToken();
  }
  brain.fsm = 'STUNNED';
  brain.stunTimer = Math.max(brain.stunTimer, durationSec);
  brain.stateTimer = 0;
  brain.burstRemaining = 0;
  return true;
}

export function applyBrainDamage(
  brain: EnemyBrainState,
  damage: number,
  attackerPos: Vec3Tuple,
  releaseToken: () => void,
): { killed: boolean } {
  if (brain.fsm === 'DEAD' || brain.fsm === 'RESPAWN') {
    return { killed: false };
  }
  brain.hp = Math.max(0, brain.hp - damage);
  brain.lastKnownPlayerPos = { ...attackerPos };
  brain.alertMemoryTimer = 6.0;

  if (brain.hp <= 0) {
    brain.fsm = 'DEAD';
    brain.stateTimer = 0;
    brain.stunTimer = 0;
    if (brain.hasAttackToken) {
      brain.hasAttackToken = false;
      releaseToken();
    }
    return { killed: true };
  }

  if (brain.fsm === 'PATROL') {
    brain.fsm = 'ALERT';
    brain.suspicion = 1;
    brain.stateTimer = 0;
  }
  return { killed: false };
}

/**
 * Pure, deterministic Finite State Machine step for a single enemy across
 * all 6 archetypes (including flashbang STUNNED state and wave non-respawn).
 */
export function stepEnemyFSM(brain: EnemyBrainState, input: EnemyTickInput): EnemyTickOutput {
  const cfg = ARCHETYPE_CONFIGS[brain.archetype];
  const out: EnemyTickOutput = {
    moveDirX: 0,
    moveDirZ: 0,
    moveSpeed: 0,
    desiredYaw: brain.yaw,
    enteredWindup: false,
    fireShot: false,
    readyToRespawn: false,
  };

  brain.stateTimer += input.dt;
  brain.attackCooldown = Math.max(0, brain.attackCooldown - input.dt);

  if (brain.fsm === 'DEAD') {
    if (brain.stateTimer >= 0.55) {
      brain.fsm = 'RESPAWN';
      brain.stateTimer = 0;
    }
    return out;
  }

  if (brain.fsm === 'RESPAWN') {
    if ((input.allowRespawn ?? true) && brain.stateTimer >= cfg.respawnDelay) {
      out.readyToRespawn = true;
    }
    return out;
  }

  // Flashbang stun lockout
  if (brain.fsm === 'STUNNED') {
    brain.stunTimer -= input.dt;
    if (brain.stunTimer <= 0) {
      brain.stunTimer = 0;
      brain.fsm = 'CHASE';
      brain.stateTimer = 0;
    }
    return out;
  }

  const distToPlayer = dist3D(brain.position, input.playerPos);
  const playerCloaked = Boolean(input.playerCloaked);
  const meleeHorde = Boolean(input.meleeHordeOnly);
  const canDetect =
    input.playerAlive &&
    !playerCloaked &&
    (meleeHorde || (input.hasLineOfSight && distToPlayer <= cfg.detectRange));

  if (canDetect && (brain.fsm !== 'PATROL' || meleeHorde)) {
    brain.lastKnownPlayerPos = { ...input.playerPos };
    brain.alertMemoryTimer = 6.0;
  } else {
    brain.alertMemoryTimer = Math.max(0, brain.alertMemoryTimer - input.dt);
  }

  const dxToPlayer = input.playerPos.x - brain.position.x;
  const dzToPlayer = input.playerPos.z - brain.position.z;
  const yawToPlayer = Math.atan2(dxToPlayer, dzToPlayer);

  switch (brain.fsm) {
    case 'PATROL': {
      if (meleeHorde && input.playerAlive && !playerCloaked) {
        brain.suspicion = 1;
        brain.lastKnownPlayerPos = { ...input.playerPos };
        brain.alertMemoryTimer = 8.0;
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
        out.desiredYaw = yawToPlayer;
        break;
      }

      if (input.playerAlive && !playerCloaked) {
        brain.suspicion = stepStealthSuspicion(brain.suspicion, {
          enemyPos: brain.position,
          enemyYaw: brain.yaw,
          playerPos: input.playerPos,
          hasLineOfSight: input.hasLineOfSight,
          playerCrouching: Boolean(input.playerCrouching),
          playerSprinting: Boolean(input.playerSprinting),
          playerCloaked,
          detectRange: cfg.detectRange,
          dt: input.dt,
        });
        if (brain.suspicion >= 1.0) {
          brain.lastKnownPlayerPos = { ...input.playerPos };
          brain.alertMemoryTimer = 6.0;
          brain.fsm = 'ALERT';
          brain.stateTimer = 0;
          out.desiredYaw = yawToPlayer;
          break;
        }
      } else {
        brain.suspicion = Math.max(0, brain.suspicion - input.dt * 0.6);
      }

      const target = brain.waypoints[brain.waypointIndex];
      const dx = target.x - brain.position.x;
      const dz = target.z - brain.position.z;
      const dSq = distSqXZ(brain.position, target);
      if (dSq < 0.75) {
        brain.waypointIndex = (brain.waypointIndex + 1) % brain.waypoints.length;
      } else {
        const len = Math.sqrt(dSq);
        out.moveDirX = dx / len;
        out.moveDirZ = dz / len;
        out.moveSpeed = cfg.patrolSpeed;
        out.desiredYaw = Math.atan2(dx, dz);
      }
      break;
    }

    case 'ALERT': {
      out.desiredYaw = yawToPlayer;
      if (!input.playerAlive || playerCloaked) {
        brain.fsm = 'PATROL';
        brain.suspicion = 0.25;
        brain.stateTimer = 0;
        break;
      }
      if (brain.stateTimer >= 0.28) {
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
      }
      break;
    }

    case 'CHASE': {
      if (!input.playerAlive || brain.alertMemoryTimer <= 0 || playerCloaked) {
        brain.fsm = 'PATROL';
        brain.suspicion = Math.min(brain.suspicion, 0.25);
        brain.stateTimer = 0;
        break;
      }

      const goal = brain.lastKnownPlayerPos ?? input.playerPos;
      const gdx = goal.x - brain.position.x;
      const gdz = goal.z - brain.position.z;
      const gLen = Math.hypot(gdx, gdz);
      out.desiredYaw = canDetect ? yawToPlayer : gLen > 0.1 ? Math.atan2(gdx, gdz) : brain.yaw;

      const attackMaxDist = meleeHorde ? 2.6 : cfg.preferredMaxDist;
      const attackMinDist = meleeHorde ? 1.1 : cfg.preferredMinDist;
      const chaseSpeed = meleeHorde ? cfg.combatSpeed * 1.24 : cfg.combatSpeed;

      if (canDetect && distToPlayer <= attackMaxDist && brain.attackCooldown <= 0) {
        if (brain.hasAttackToken || input.canAcquireAttackToken()) {
          brain.hasAttackToken = true;
          brain.fsm = 'WINDUP';
          brain.stateTimer = 0;
          out.enteredWindup = true;
          break;
        } else {
          brain.fsm = 'STRAFE';
          brain.stateTimer = 0;
          brain.strafeSign = Math.random() > 0.5 ? 1 : -1;
          break;
        }
      }

      if (!meleeHorde && canDetect && distToPlayer < attackMinDist) {
        if (gLen > 0.1) {
          out.moveDirX = -gdx / gLen;
          out.moveDirZ = -gdz / gLen;
          out.moveSpeed = chaseSpeed * 0.72;
        }
      } else if (gLen > Math.max(1.2, attackMinDist)) {
        out.moveDirX = gdx / gLen;
        out.moveDirZ = gdz / gLen;
        out.moveSpeed = chaseSpeed;
      } else if (canDetect) {
        brain.fsm = 'STRAFE';
        brain.stateTimer = 0;
      }
      break;
    }

    case 'WINDUP': {
      out.desiredYaw = yawToPlayer;
      if (!input.playerAlive || !canDetect) {
        if (brain.hasAttackToken) {
          brain.hasAttackToken = false;
          input.releaseAttackToken();
        }
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
        break;
      }
      if (brain.stateTimer >= cfg.windupDuration) {
        brain.fsm = 'ATTACK';
        brain.stateTimer = 0;
        brain.burstRemaining = cfg.burstCount;
        brain.burstTimer = 0;
      }
      break;
    }

    case 'ATTACK': {
      out.desiredYaw = yawToPlayer;
      if (!input.playerAlive || !canDetect) {
        if (brain.hasAttackToken) {
          brain.hasAttackToken = false;
          input.releaseAttackToken();
        }
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
        break;
      }

      brain.burstTimer -= input.dt;
      if (brain.burstRemaining > 0 && brain.burstTimer <= 0) {
        out.fireShot = true;
        brain.burstRemaining--;
        brain.burstTimer = cfg.burstInterval;
      }

      if (brain.archetype !== 'marksman' && distToPlayer > 2.5) {
        const perpX = Math.cos(yawToPlayer) * brain.strafeSign;
        const perpZ = -Math.sin(yawToPlayer) * brain.strafeSign;
        out.moveDirX = perpX;
        out.moveDirZ = perpZ;
        out.moveSpeed = cfg.combatSpeed * 0.42;
      }

      if (brain.burstRemaining <= 0 && brain.burstTimer <= 0) {
        if (brain.hasAttackToken) {
          brain.hasAttackToken = false;
          input.releaseAttackToken();
        }
        brain.attackCooldown = cfg.attackCooldown;
        brain.strafeSign = brain.strafeSign === 1 ? -1 : 1;
        brain.fsm = 'STRAFE';
        brain.stateTimer = 0;
      }
      break;
    }

    case 'STRAFE': {
      out.desiredYaw = yawToPlayer;
      if (!input.playerAlive || !canDetect) {
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
        break;
      }
      const perpX = Math.cos(yawToPlayer) * brain.strafeSign;
      const perpZ = -Math.sin(yawToPlayer) * brain.strafeSign;
      out.moveDirX = perpX;
      out.moveDirZ = perpZ;
      out.moveSpeed = cfg.combatSpeed * 0.7;

      if (brain.stateTimer >= 0.85) {
        brain.fsm = 'CHASE';
        brain.stateTimer = 0;
      }
      break;
    }
  }

  return out;
}
