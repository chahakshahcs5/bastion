import * as THREE from 'three';
import type { BossManager } from '../enemy/BossManager';
import type { EnemyManager } from '../enemy/EnemyManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type {
  GameSettings,
  RangeTelemetry,
  SoundCue,
  Vec3Tuple,
  WallhackMarker,
  WorldId,
} from '../types/game';
import { clamp, dist3D } from '../utils/MathUtils';

/**
 * Tracks 3-second rolling DPS and hit telemetry inside the Ballistic Target Range.
 */
export class RangeDpsTracker {
  private hitSamples: Array<{ time: number; dmg: number }> = [];
  private lastHitDamage = 0;
  private totalDamage = 0;
  private targetsHit = 0;
  private headshots = 0;

  public reset(): void {
    this.hitSamples = [];
    this.lastHitDamage = 0;
    this.totalDamage = 0;
    this.targetsHit = 0;
    this.headshots = 0;
  }

  public recordHit(dmg: number, isHeadshot: boolean): void {
    const now = performance.now() * 0.001;
    this.hitSamples.push({ time: now, dmg });
    this.lastHitDamage = dmg;
    this.totalDamage += dmg;
    this.targetsHit++;
    if (isHeadshot) this.headshots++;
  }

  public getTelemetry(worldId: WorldId): RangeTelemetry {
    if (worldId !== 'target_range') {
      return {
        active: false,
        dps: 0,
        lastHitDamage: 0,
        totalDamage: 0,
        targetsHit: 0,
        headshots: 0,
      };
    }
    const now = performance.now() * 0.001;
    this.hitSamples = this.hitSamples.filter((s) => now - s.time <= 3.0);
    const sum3s = this.hitSamples.reduce((acc, s) => acc + s.dmg, 0);
    return {
      active: true,
      dps: Math.round(sum3s / 3.0),
      lastHitDamage: this.lastHitDamage,
      totalDamage: this.totalDamage,
      targetsHit: this.targetsHit,
      headshots: this.headshots,
    };
  }
}

/**
 * Applies soft reticle magnetism and optional auto-fire target lock.
 * Returns true if auto-fire engaged on a hostile this tick.
 */
export function applyReticleAimAssistAndAutoFire(params: {
  dt: number;
  settings: GameSettings;
  camera: THREE.Camera;
  camDirScratch: THREE.Vector3;
  player: PlayerController;
  enemies: EnemyManager;
  boss: BossManager;
  physics: PhysicsWorld;
  weaponBusy: boolean;
  inputSnap: { fireHeld: boolean; fireJustPressed: boolean; aimHeld: boolean };
}): boolean {
  const {
    dt,
    settings,
    camera,
    camDirScratch,
    player,
    enemies,
    boss,
    physics,
    weaponBusy,
    inputSnap,
  } = params;

  const camPos = camera.position;
  camera.getWorldDirection(camDirScratch);
  const origin: Vec3Tuple = { x: camPos.x, y: camPos.y, z: camPos.z };
  const dir: Vec3Tuple = { x: camDirScratch.x, y: camDirScratch.y, z: camDirScratch.z };

  if (
    settings.aimAssistEnabled &&
    (inputSnap.aimHeld || inputSnap.fireHeld || settings.autoFireEnabled)
  ) {
    let bestTarget: Vec3Tuple | null = null;
    let bestDot = Math.cos((6.5 * Math.PI) / 180);

    for (const t of enemies.getAliveTargets()) {
      const aimPt: Vec3Tuple = { x: t.position.x, y: t.headY - 0.35, z: t.position.z };
      const dx = aimPt.x - origin.x;
      const dy = aimPt.y - origin.y;
      const dz = aimPt.z - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1.2 || dist > 68) continue;
      const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / dist;
      if (dot > bestDot) {
        const wallHit = physics.castWorldRay(
          origin,
          { x: dx / dist, y: dy / dist, z: dz / dist },
          dist - 0.3,
        );
        if (!wallHit) {
          bestDot = dot;
          bestTarget = aimPt;
        }
      }
    }

    if (bestTarget) {
      const dx = bestTarget.x - origin.x;
      const dy = bestTarget.y - origin.y;
      const dz = bestTarget.z - origin.z;
      const horiz = Math.max(0.001, Math.hypot(dx, dz));
      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = clamp(Math.atan2(dy, horiz), -Math.PI * 0.44, Math.PI * 0.44);

      let yawDiff = targetYaw - player.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const pitchDiff = targetPitch - player.pitch;

      const pullRate = inputSnap.aimHeld ? 5.2 : 3.2;
      const step = Math.min(1, pullRate * dt);
      player.yaw += yawDiff * step;
      player.pitch = clamp(player.pitch + pitchDiff * step, -Math.PI * 0.46, Math.PI * 0.46);
    }
  }

  if (settings.autoFireEnabled && !weaponBusy) {
    const worldHit = physics.castWorldRay(origin, dir, 90);
    const maxDist = worldHit ? worldHit.distance : 90;
    const enemyHit = enemies.raycastEnemies(origin, dir, maxDist);
    const bossHit = boss.raycastBoss(origin, dir, maxDist);
    if (enemyHit || bossHit) {
      inputSnap.fireHeld = true;
      inputSnap.fireJustPressed = true;
      return true;
    }
  }

  return false;
}

/**
 * Computes directional visual sound cues for footsteps, gunfire, and boss movement.
 */
export function collectEngineSoundCues(
  playerPos: Vec3Tuple,
  playerYaw: number,
  enemies: EnemyManager,
  boss: BossManager,
): SoundCue[] {
  const cues: SoundCue[] = [];
  const px = playerPos.x;
  const pz = playerPos.z;

  for (const target of enemies.getAliveTargets()) {
    const dx = target.position.x - px;
    const dz = target.position.z - pz;
    const d = Math.hypot(dx, dz);
    if (d > 26 || d < 0.8) continue;
    const worldAngle = Math.atan2(dx, -dz);
    cues.push({
      id: `cue_${target.id}`,
      angleRad: worldAngle + playerYaw,
      kind: d < 12 ? 'gunfire' : 'footstep',
      intensity: clamp(1 - d / 26, 0.2, 1),
    });
  }

  if (boss.isActive()) {
    const bp = boss.getWorldPosition();
    const dx = bp.x - px;
    const dz = bp.z - pz;
    const d = Math.hypot(dx, dz);
    if (d < 42) {
      const worldAngle = Math.atan2(dx, -dz);
      cues.push({
        id: 'cue_boss',
        angleRad: worldAngle + playerYaw,
        kind: 'grenade',
        intensity: clamp(1 - d / 42, 0.45, 1),
      });
    }
  }

  cues.sort((a, b) => b.intensity - a.intensity);
  return cues.slice(0, 6);
}

/**
 * Projects UAV / FPV-Drone tagged enemies and active boss into normalized screen space.
 */
export function projectWallhackMarkers(params: {
  uavActive: boolean;
  droneTags: ReadonlySet<string>;
  camera: THREE.Camera;
  projVecScratch: THREE.Vector3;
  playerPos: Vec3Tuple;
  enemies: EnemyManager;
  boss: BossManager;
}): WallhackMarker[] {
  const { uavActive, droneTags, camera, projVecScratch, playerPos, enemies, boss } = params;
  if (!uavActive && droneTags.size === 0) return [];
  const markers: WallhackMarker[] = [];

  const projectTarget = (id: string, pos: Vec3Tuple, isBoss: boolean) => {
    projVecScratch.set(pos.x, pos.y, pos.z).project(camera);
    if (projVecScratch.z < -1 || projVecScratch.z > 1) return;
    const sx = (projVecScratch.x * 0.5 + 0.5) * 100;
    const sy = (-projVecScratch.y * 0.5 + 0.5) * 100;
    if (sx < 2 || sx > 98 || sy < 4 || sy > 96) return;
    markers.push({
      id,
      screenX: sx,
      screenY: sy,
      distance: Math.round(dist3D(playerPos, pos)),
      isBoss,
    });
  };

  for (const target of enemies.getAliveTargets()) {
    if (uavActive || droneTags.has(target.id)) {
      projectTarget(
        target.id,
        { x: target.position.x, y: target.headY - 0.3, z: target.position.z },
        false,
      );
    }
  }
  if (boss.isActive() && uavActive) {
    projectTarget('boss_titan', boss.getWorldPosition(), true);
  }
  return markers;
}

/**
 * Computes optical rangefinder distance in meters when scoped in.
 */
export function computeOpticalScopeRange(params: {
  adsFactor: number;
  camera: THREE.Camera;
  camDirScratch: THREE.Vector3;
  physics: PhysicsWorld;
  enemies: EnemyManager;
  boss: BossManager;
}): number | null {
  const { adsFactor, camera, camDirScratch, physics, enemies, boss } = params;
  if (adsFactor <= 0.72) return null;
  camera.getWorldDirection(camDirScratch);
  const camPos = camera.position;
  const origin: Vec3Tuple = { x: camPos.x, y: camPos.y, z: camPos.z };
  const dir: Vec3Tuple = { x: camDirScratch.x, y: camDirScratch.y, z: camDirScratch.z };
  let minDist = 180;
  let found = false;

  const worldHit = physics.castWorldRay(origin, dir, minDist);
  if (worldHit && worldHit.distance < minDist) {
    minDist = worldHit.distance;
    found = true;
  }
  const enemyHit = enemies.raycastEnemies(origin, dir, minDist);
  if (enemyHit && enemyHit.distance < minDist) {
    minDist = enemyHit.distance;
    found = true;
  }
  const bossHit = boss.raycastBoss(origin, dir, minDist);
  if (bossHit && bossHit.distance < minDist) {
    minDist = bossHit.distance;
    found = true;
  }
  return found ? Number(minDist.toFixed(1)) : null;
}
