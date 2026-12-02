import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { BossManager } from '../enemy/BossManager';
import type { EnemyManager } from '../enemy/EnemyManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { GadgetType, RadarBlip, Vec3Tuple } from '../types/game';
import { clamp, dist3D } from '../utils/MathUtils';
import type { VfxManager } from '../vfx/VfxManager';
import type { DestructibleManager } from '../world/DestructibleManager';

interface DeployedTurret {
  group: THREE.Group;
  head: THREE.Group;
  muzzle: THREE.Object3D;
  pos: Vec3Tuple;
  life: number;
  fireCooldown: number;
}

interface DeployedClaymore {
  group: THREE.Group;
  pos: Vec3Tuple;
  armDelay: number;
}

interface ActiveOrbitalStrike {
  beam: THREE.Mesh;
  beaconGroup: THREE.Group;
  beamMat: THREE.MeshBasicMaterial;
  pos: Vec3Tuple;
  warningTimer: number;
  salvosLeft: number;
  salvoCooldown: number;
}

interface TurretTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
}

/**
 * Manages deployed 3D tactical gadgets & killstreak support:
 * [4] Auto-Turret (28s autonomous LOS firing sentry)
 * [5] Recon UAV Pulse (14s full radar + wallhack markers)
 * [6] Claymore Mine (dual-laser floor tripwire blast)
 * [7] Orbital Strike Beacon (targeting column + 3 staggered plasma salvos)
 */
export class GadgetManager {
  public readonly group = new THREE.Group();
  public uavTimer = 0;

  private turrets: DeployedTurret[] = [];
  private claymores: DeployedClaymore[] = [];
  private orbitals: ActiveOrbitalStrike[] = [];
  private tracers: TurretTracer[] = [];

  private readonly metalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.72,
  });
  private readonly cyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  private readonly oliveMat = new THREE.MeshStandardMaterial({
    color: 0x3f523a,
    roughness: 0.7,
    metalness: 0.25,
  });
  private readonly laserMat = new THREE.MeshBasicMaterial({
    color: 0xff2b2b,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly _up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    this.group.name = 'TacticalGadgets';
    scene.add(this.group);
  }

  public deployGadget(
    type: GadgetType,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    vfx: VfxManager,
    audio: AudioEngine,
  ): string {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);

    if (type === 'uav') {
      this.uavTimer = Math.max(this.uavTimer, 14.0);
      vfx.spawnEnergyRing(player.position, 0x38bdf8);
      audio.playUavPing();
      return 'RECON UAV ACTIVE (14s) — HOSTILES TAGGED';
    }

    if (type === 'turret') {
      const placeX = clamp(player.position.x + fwd.x * 2.2, -40, 40);
      const placeZ = clamp(player.position.z + fwd.z * 2.2, -40, 40);
      const placeY = physics.sampleGroundHeight(placeX, placeZ, player.position.y);

      const g = new THREE.Group();
      g.position.set(placeX, placeY, placeZ);

      // Procedural tripod fallback
      const fallbackBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.48, 0.55, 6),
        this.metalMat,
      );
      fallbackBase.position.y = 0.28;
      g.add(fallbackBase);

      const head = new THREE.Group();
      const fallbackHead = new THREE.Group();
      fallbackHead.position.y = 0.78;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.52), this.metalMat);
      const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.08), this.cyanMat);
      sensor.position.set(0, 0.14, 0.24);
      const barrelL = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.58, 6),
        this.metalMat,
      );
      barrelL.rotation.x = Math.PI / 2;
      barrelL.position.set(-0.11, 0, 0.44);
      const barrelR = barrelL.clone();
      barrelR.position.x = 0.11;
      fallbackHead.add(body, sensor, barrelL, barrelR);

      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, 0.78, 0.74);
      head.add(fallbackHead, muzzle);
      g.add(head);

      // Mount real 3D Auto-Turret GLB
      void assetManager
        .instantiateStatic(ASSET_MANIFEST.gadgets.turret, {
          targetHeight: 1.08,
          groundBottom: true,
          tintHex: 0x475569,
          tintStrength: 0.25,
        })
        .then((model) => {
          if (g.userData.disposed) {
            disposeObjectSafe(model);
            return;
          }
          head.add(model);
          fallbackBase.visible = false;
          fallbackHead.visible = false;
        })
        .catch(() => {});

      this.group.add(g);
      this.turrets.push({
        group: g,
        head,
        muzzle,
        pos: { x: placeX, y: placeY, z: placeZ },
        life: 28,
        fireCooldown: 0.35,
      });
      vfx.spawnEnergyRing({ x: placeX, y: placeY, z: placeZ }, 0x38bdf8);
      audio.playWeaponSwitch();
      return 'AUTO-TURRET DEPLOYED (28s)';
    }

    if (type === 'claymore') {
      const placeX = clamp(player.position.x + fwd.x * 1.6, -40, 40);
      const placeZ = clamp(player.position.z + fwd.z * 1.6, -40, 40);
      const placeY = physics.sampleGroundHeight(placeX, placeZ, player.position.y);

      const g = new THREE.Group();
      g.position.set(placeX, placeY, placeZ);
      g.rotation.y = player.yaw + Math.PI;

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.08), this.oliveMat);
      body.position.y = 0.14;
      g.add(body);

      // Mount real 3D Claymore Mine GLB while keeping laser tripwires
      void assetManager
        .instantiateStatic(ASSET_MANIFEST.gadgets.claymore, {
          targetMaxDim: 0.44,
          groundBottom: true,
        })
        .then((model) => {
          if (g.userData.disposed) {
            disposeObjectSafe(model);
            return;
          }
          g.add(model);
          body.visible = false;
        })
        .catch(() => {});

      // Dual red laser tripwire beams
      for (const ang of [-0.32, 0.32]) {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 3.0, 5),
          this.laserMat,
        );
        beam.rotation.x = Math.PI / 2;
        beam.rotation.z = ang;
        beam.position.set(Math.sin(ang) * 1.45, 0.18, Math.cos(ang) * 1.45);
        g.add(beam);
      }

      this.group.add(g);
      this.claymores.push({
        group: g,
        pos: { x: placeX, y: placeY, z: placeZ },
        armDelay: 0.65,
      });
      audio.playWeaponSwitch();
      return 'CLAYMORE MINE ARMED';
    }

    // Orbital Strike Beacon [7]
    const eye = player.getEyePosition();
    const hit = physics.castWorldRay(eye, { x: fwd.x, y: fwd.y, z: fwd.z }, 68);
    const targetPos: Vec3Tuple = hit
      ? { x: clamp(hit.point.x, -38, 38), y: hit.point.y, z: clamp(hit.point.z, -38, 38) }
      : {
          x: clamp(player.position.x + fwd.x * 18, -38, 38),
          y: 0,
          z: clamp(player.position.z + fwd.z * 18, -38, 38),
        };

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xff2d2d,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.65, 42, 12), beamMat);
    beam.position.set(targetPos.x, targetPos.y + 21, targetPos.z);
    this.group.add(beam);

    const beaconGroup = new THREE.Group();
    beaconGroup.position.set(targetPos.x, targetPos.y, targetPos.z);
    this.group.add(beaconGroup);
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.gadgets.sensorAntenna, {
        targetHeight: 0.72,
        groundBottom: true,
        tintHex: 0xff2d2d,
        tintStrength: 0.45,
      })
      .then((model) => {
        if (beaconGroup.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        beaconGroup.add(model);
      })
      .catch(() => {});

    this.orbitals.push({
      beam,
      beaconGroup,
      beamMat,
      pos: targetPos,
      warningTimer: 1.5,
      salvosLeft: 3,
      salvoCooldown: 0,
    });
    audio.playOrbitalWarning();
    return 'ORBITAL STRIKE DESIGNATED — CLEAR TARGET ZONE!';
  }

  public update(
    dt: number,
    player: PlayerController,
    enemies: EnemyManager,
    boss: BossManager,
    destructibles: DestructibleManager,
    physics: PhysicsWorld,
    vfx: VfxManager,
    audio: AudioEngine,
    onGadgetKill: (
      label: string,
      bountyCredits: number,
      scoreValue: number,
      pos: Vec3Tuple,
    ) => void,
    onBossDamaged: (killed: boolean, enteredPhase2: boolean) => void,
    onDestructiblesBroken: (count: number) => void,
  ): void {
    // Update tracer fades
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.group.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.mat.opacity = t.life / 0.08;
      }
    }

    if (dt <= 0) return;

    if (this.uavTimer > 0) {
      this.uavTimer = Math.max(0, this.uavTimer - dt);
    }

    const aliveEnemies = enemies.getAliveTargets();

    // 1. Update Auto-Turrets
    for (let i = this.turrets.length - 1; i >= 0; i--) {
      const t = this.turrets[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.disposeObject(t.group);
        this.group.remove(t.group);
        this.turrets.splice(i, 1);
        continue;
      }
      t.fireCooldown = Math.max(0, t.fireCooldown - dt);

      // Acquire nearest target in LOS (or boss)
      const turretEye: Vec3Tuple = { x: t.pos.x, y: t.pos.y + 0.85, z: t.pos.z };
      let bestTargetPos: Vec3Tuple | null = null;
      let bestEnemyId: string | null = null;
      let bestIsBoss = false;
      let bestDist = 34;

      if (boss.isActive()) {
        const bp = boss.getWorldPosition();
        const bd = dist3D(turretEye, bp);
        if (bd < bestDist && physics.hasLineOfSight(turretEye, bp)) {
          bestDist = bd;
          bestTargetPos = bp;
          bestIsBoss = true;
        }
      }

      for (const ae of aliveEnemies) {
        const aimPos: Vec3Tuple = { x: ae.position.x, y: ae.headY - 0.35, z: ae.position.z };
        const d = dist3D(turretEye, aimPos);
        if (d < bestDist && physics.hasLineOfSight(turretEye, aimPos)) {
          bestDist = d;
          bestTargetPos = aimPos;
          bestEnemyId = ae.id;
          bestIsBoss = false;
        }
      }

      if (bestTargetPos) {
        const targetYaw = Math.atan2(bestTargetPos.x - t.pos.x, bestTargetPos.z - t.pos.z);
        t.head.rotation.y = targetYaw;
        if (t.fireCooldown <= 0) {
          t.fireCooldown = 0.28;
          audio.playTurretShot();
          const start = new THREE.Vector3();
          t.muzzle.getWorldPosition(start);
          const end = new THREE.Vector3(bestTargetPos.x, bestTargetPos.y, bestTargetPos.z);
          this.spawnTurretTracer(start, end);
          vfx.spawnImpactBurst(bestTargetPos, { x: 0, y: 1, z: 0 }, 'enemy');

          if (bestIsBoss) {
            const bRes = boss.damageBoss(28, vfx, audio);
            onBossDamaged(bRes.killed, bRes.enteredPhase2);
          } else if (bestEnemyId) {
            const res = enemies.damageEnemy(bestEnemyId, 30, player.position);
            if (res.killed) {
              onGadgetKill(res.label, res.bountyCredits, res.scoreValue, res.position);
            }
          }
        }
      } else {
        t.head.rotation.y += dt * 0.9;
      }
    }

    // 2. Update Claymores
    for (let i = this.claymores.length - 1; i >= 0; i--) {
      const c = this.claymores[i];
      if (c.armDelay > 0) {
        c.armDelay -= dt;
        continue;
      }
      let triggered = false;
      if (boss.isActive() && dist3D(c.pos, boss.getWorldPosition()) <= 3.6) {
        triggered = true;
      }
      if (!triggered) {
        for (const ae of aliveEnemies) {
          if (dist3D(c.pos, ae.position) <= 3.2) {
            triggered = true;
            break;
          }
        }
      }
      if (triggered) {
        audio.playClaymoreTrip();
        vfx.spawnExplosion(c.pos, 5.2);
        audio.playExplosion(dist3D(c.pos, player.position));
        player.addTrauma(0.32);

        const hits = enemies.damageEnemiesInRadius(c.pos, 5.4, 165, player.position);
        for (const h of hits) {
          if (h.killed) onGadgetKill(h.label, h.bountyCredits, h.scoreValue, h.position);
        }
        const bRes = boss.damageBossInRadius(c.pos, 5.4, 180, vfx, audio);
        if (bRes.hit) onBossDamaged(bRes.killed, bRes.enteredPhase2);
        const broken = destructibles.damageInRadius(c.pos, 5.4, 140, physics, audio);
        if (broken > 0) onDestructiblesBroken(broken);

        this.disposeObject(c.group);
        this.group.remove(c.group);
        this.claymores.splice(i, 1);
      }
    }

    // 3. Update Orbital Strikes
    for (let i = this.orbitals.length - 1; i >= 0; i--) {
      const o = this.orbitals[i];
      if (o.warningTimer > 0) {
        o.warningTimer -= dt;
        o.beamMat.opacity = 0.35 + Math.sin(performance.now() * 0.03) * 0.3;
        continue;
      }
      o.salvoCooldown -= dt;
      if (o.salvoCooldown <= 0 && o.salvosLeft > 0) {
        o.salvosLeft--;
        o.salvoCooldown = 0.48;
        const strikePos: Vec3Tuple = {
          x: o.pos.x + (Math.random() - 0.5) * 4.5,
          y: o.pos.y,
          z: o.pos.z + (Math.random() - 0.5) * 4.5,
        };
        vfx.spawnExplosion(strikePos, 9.5);
        audio.playOrbitalImpact();
        player.addTrauma(0.65);

        const hits = enemies.damageEnemiesInRadius(strikePos, 9.5, 220, player.position);
        for (const h of hits) {
          if (h.killed) onGadgetKill(h.label, h.bountyCredits, h.scoreValue, h.position);
        }
        const bRes = boss.damageBossInRadius(strikePos, 9.5, 260, vfx, audio);
        if (bRes.hit) onBossDamaged(bRes.killed, bRes.enteredPhase2);
        const broken = destructibles.damageInRadius(strikePos, 9.5, 200, physics, audio);
        if (broken > 0) onDestructiblesBroken(broken);
      }

      if (o.salvosLeft <= 0) {
        this.group.remove(o.beam);
        o.beam.geometry.dispose();
        o.beamMat.dispose();
        this.disposeObject(o.beaconGroup);
        this.group.remove(o.beaconGroup);
        this.orbitals.splice(i, 1);
      }
    }
  }

  private spawnTurretTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const len = start.distanceTo(end);
    if (len < 0.2) return;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, len, 5), mat);
    mesh.position.addVectors(start, end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(this._up, end.clone().sub(start).normalize());
    this.group.add(mesh);
    this.tracers.push({ mesh, mat, life: 0.08 });
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    for (const t of this.turrets) {
      blips.push({ x: t.pos.x, z: t.pos.z, kind: 'turret', label: 'T' });
    }
    for (const c of this.claymores) {
      blips.push({ x: c.pos.x, z: c.pos.z, kind: 'claymore', label: 'M' });
    }
    return blips;
  }

  public reset(): void {
    this.uavTimer = 0;
    for (const t of this.turrets) {
      this.disposeObject(t.group);
      this.group.remove(t.group);
    }
    this.turrets = [];
    for (const c of this.claymores) {
      this.disposeObject(c.group);
      this.group.remove(c.group);
    }
    this.claymores = [];
    for (const o of this.orbitals) {
      this.group.remove(o.beam);
      o.beam.geometry.dispose();
      o.beamMat.dispose();
      this.disposeObject(o.beaconGroup);
      this.group.remove(o.beaconGroup);
    }
    this.orbitals = [];
    for (const tr of this.tracers) {
      this.group.remove(tr.mesh);
      tr.mesh.geometry.dispose();
      tr.mat.dispose();
    }
    this.tracers = [];
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.userData.disposed = true;
    disposeObjectSafe(obj);
  }

  public dispose(): void {
    this.reset();
    this.metalMat.dispose();
    this.cyanMat.dispose();
    this.oliveMat.dispose();
    this.laserMat.dispose();
  }
}
