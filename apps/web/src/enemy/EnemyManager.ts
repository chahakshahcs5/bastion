import * as THREE from 'three';
import {
  assetManager,
  disposeObjectSafe,
  poseArmsToHoldWeapon,
  type SkinnedModelInstance,
} from '../assetSystem/AssetManager';
import {
  ASSET_MANIFEST,
  getEnemyCharacterAssetKey,
  getWeaponModelRotY,
  type WeaponAssetKey,
} from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type {
  CoopEnemySyncState,
  EnemyArchetype,
  PatrolRoute,
  RadarBlip,
  SpawnPoint,
  Vec3Tuple,
} from '../types/game';
import { canPerformRearTakedown } from '../utils/GameplayFeaturesLogic';
import { angleDiff, clamp, dist3D, rayIntersectsAABB } from '../utils/MathUtils';
import { ObjectPool, type Poolable } from '../utils/ObjectPool';
import { shouldRefreshEnemyLos } from '../utils/PerformanceUtils';
import type { EnemyHitCheckResult } from '../weapon/WeaponSystem';
import {
  ARCHETYPE_CONFIGS,
  applyBrainDamage,
  createEnemyBrain,
  stepEnemyFSM,
  stunEnemyBrain,
  type EnemyBrainState,
} from './EnemyFSM';

interface EnemyRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  proceduralBody: THREE.Group;
  proceduralWeapon: THREE.Group;
  skinned?: SkinnedModelInstance;
  hasDeathClip?: boolean;
  disposed?: boolean;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  rotors: THREE.Mesh[];
  weaponPivot: THREE.Group;
  rightGripAnchor?: THREE.Object3D;
  leftGripAnchor?: THREE.Object3D;
  rightElbowHint?: THREE.Object3D;
  leftElbowHint?: THREE.Object3D;
  recoilKick?: number;
  muzzlePoint: THREE.Object3D;
  telegraphOrb: THREE.Mesh;
  stunHalo: THREE.Mesh;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  flashTargets: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material | THREE.Material[] }>;
}

interface ManagedEnemy {
  brain: EnemyBrainState;
  rig: EnemyRig;
  spawnIndex: number;
  walkCycle: number;
  hitFlashTimer: number;
  koRollAngle: number;
  koVel: THREE.Vector3;
  koYawVel: number;
  hoverPhase: number;
  lastFiredTime: number;
  slowTimer: number;
  lastLosCheckSec: number;
  cachedHasLos: boolean;
}

interface EnemyTracer extends Poolable {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

export interface EnemyDamageResult {
  enemyId: string;
  killed: boolean;
  label: string;
  archetype: EnemyArchetype;
  bountyCredits: number;
  scoreValue: number;
  position: Vec3Tuple;
}

const MAX_CONCURRENT_ATTACKERS = 3;

export class EnemyManager {
  public readonly group = new THREE.Group();
  private readonly enemies: ManagedEnemy[] = [];
  private enemySpawns: SpawnPoint[] = [];
  private patrolRoutes: Map<string, PatrolRoute> = new Map();
  private readonly materials: MaterialLibrary;
  private readonly tracerPool: ObjectPool<EnemyTracer>;
  private activeAttackTokens = 0;

  private currentHpMult = 1.0;
  private currentDmgMult = 1.0;
  private allowRespawn = true;
  private rangeDummyMode = false;
  private infectedHordeMode = false;
  private simElapsedSec = 0;

  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _targetPos = new THREE.Vector3();
  private readonly _midPos = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _rHandW = new THREE.Vector3();
  private readonly _lHandW = new THREE.Vector3();
  private readonly _rElbowW = new THREE.Vector3();
  private readonly _lElbowW = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    materials: MaterialLibrary,
    spawns: SpawnPoint[],
    routes: Map<string, PatrolRoute>,
  ) {
    this.group.name = 'Enemies';
    this.materials = materials;
    this.enemySpawns = spawns;
    this.patrolRoutes = routes;
    scene.add(this.group);

    const sharedTracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
    this.tracerPool = new ObjectPool<EnemyTracer>(24, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff5c38,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedTracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { active: false, mesh, material: mat, life: 0, maxLife: 0.09 };
    });

    this.spawnSquad(spawns, routes, ['trooper', 'rusher', 'marksman'], 6, 1.0, 1.0, true);
  }

  public spawnSquad(
    spawns: SpawnPoint[],
    routes: Map<string, PatrolRoute>,
    archetypePool: readonly EnemyArchetype[],
    squadSize: number,
    hpMult: number,
    damageMult: number,
    allowRespawn: boolean,
  ): void {
    this.clearEnemies();
    this.enemySpawns = spawns;
    this.patrolRoutes = routes;
    this.currentHpMult = hpMult;
    this.currentDmgMult = damageMult;
    this.allowRespawn = allowRespawn;
    this.activeAttackTokens = 0;

    const count = Math.min(Math.max(1, squadSize), Math.max(spawns.length, 1));
    for (let i = 0; i < count; i++) {
      const sp = spawns[i % spawns.length];
      // Prefer spawn's native archetype if in pool, otherwise pick deterministically from pool
      const archetype: EnemyArchetype =
        sp.archetype && archetypePool.includes(sp.archetype)
          ? sp.archetype
          : archetypePool[i % archetypePool.length];
      const route = sp.routeId ? routes.get(sp.routeId) : undefined;
      const waypoints = route ? route.waypoints : [sp.position];
      const cfg = ARCHETYPE_CONFIGS[archetype];
      const spawnPos: Vec3Tuple = cfg.isAerial
        ? { x: sp.position.x, y: Math.max(4.5, sp.position.y + 4.2), z: sp.position.z }
        : { ...sp.position };

      const brain = createEnemyBrain(`enemy_${i}`, archetype, spawnPos, sp.yaw, waypoints, hpMult);
      const rig = cfg.isAerial ? this.createDroneRig(archetype) : this.createHumanoidRig(archetype);
      rig.root.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
      rig.root.rotation.y = sp.yaw;
      this.group.add(rig.root);

      this.enemies.push({
        brain,
        rig,
        spawnIndex: i % spawns.length,
        walkCycle: i * 1.1,
        hitFlashTimer: 0,
        koRollAngle: 0,
        koVel: new THREE.Vector3(),
        koYawVel: 0,
        hoverPhase: i * 1.4,
        lastFiredTime: -10,
        slowTimer: 0,
        lastLosCheckSec: -1,
        cachedHasLos: false,
      });
    }
  }

  public setRangeDummyMode(enabled: boolean): void {
    this.rangeDummyMode = enabled;
  }

  public setInfectedHordeMode(enabled: boolean): void {
    this.infectedHordeMode = enabled;
  }

  public isEnemyUnalerted(enemyId: string): boolean {
    const e = this.enemies.find((item) => item.brain.id === enemyId);
    if (!e) return false;
    return e.brain.fsm === 'PATROL' || e.brain.fsm === 'STUNNED';
  }

  public getMaxSuspicion(): number {
    let maxS = 0;
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      if (e.brain.fsm === 'PATROL') {
        maxS = Math.max(maxS, e.brain.suspicion);
      } else {
        maxS = 1;
      }
    }
    return maxS;
  }

  public findRearTakedownTarget(
    playerPos: Vec3Tuple,
    playerCloaked: boolean,
  ): { id: string; position: Vec3Tuple; label: string } | null {
    if (this.rangeDummyMode) return null;
    let best: { id: string; position: Vec3Tuple; label: string } | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
      if (cfg.isAerial) continue;
      const alerted = e.brain.fsm !== 'PATROL' && e.brain.fsm !== 'STUNNED';
      if (
        canPerformRearTakedown(
          playerPos,
          e.brain.position,
          e.brain.yaw,
          alerted,
          playerCloaked,
          3.0,
        )
      ) {
        const d = dist3D(playerPos, e.brain.position);
        if (d < bestDist) {
          bestDist = d;
          best = { id: e.brain.id, position: { ...e.brain.position }, label: cfg.label };
        }
      }
    }
    return best;
  }

  public findNearbyEnemies(
    excludeId: string | null,
    origin: Vec3Tuple,
    radius: number,
    limit: number,
  ): Array<{ id: string; position: Vec3Tuple }> {
    const matches: Array<{ id: string; position: Vec3Tuple; dist: number }> = [];
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      if (excludeId && e.brain.id === excludeId) continue;
      const d = dist3D(origin, e.brain.position);
      if (d <= radius) {
        matches.push({ id: e.brain.id, position: { ...e.brain.position }, dist: d });
      }
    }
    matches.sort((a, b) => a.dist - b.dist);
    return matches.slice(0, limit).map(({ id, position }) => ({ id, position }));
  }

  public getAlivePositions(): Vec3Tuple[] {
    const out: Vec3Tuple[] = [];
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      out.push({ ...e.brain.position });
    }
    return out;
  }

  public slowEnemyById(enemyId: string, durationSec: number): void {
    const e = this.enemies.find((item) => item.brain.id === enemyId);
    if (!e || e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') return;
    e.slowTimer = Math.max(e.slowTimer, durationSec);
  }

  public getRadarBlips(playerPos: Vec3Tuple, uavActive: boolean): RadarBlip[] {
    const now = performance.now() * 0.001;
    const blips: RadarBlip[] = [];
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      const dist = dist3D(playerPos, e.brain.position);
      const recentlyFired = now - e.lastFiredTime < 2.6;
      if (uavActive || recentlyFired || dist <= 15.5 || this.rangeDummyMode) {
        blips.push({
          x: e.brain.position.x,
          z: e.brain.position.z,
          kind: 'enemy',
        });
      }
    }
    return blips;
  }

  public getAliveTargets(): Array<{ id: string; position: Vec3Tuple; headY: number }> {
    const out: Array<{ id: string; position: Vec3Tuple; headY: number }> = [];
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
      out.push({
        id: e.brain.id,
        position: { ...e.brain.position },
        headY: cfg.isAerial ? e.brain.position.y + 0.35 : e.brain.position.y + 1.55 * cfg.scale,
      });
    }
    return out;
  }

  public clearAllEnemies(): void {
    this.clearEnemies();
  }

  public getSyncSnapshot(): CoopEnemySyncState[] {
    return this.enemies.map((e) => ({
      id: e.brain.id,
      archetype: e.brain.archetype,
      position: { ...e.brain.position },
      yaw: e.brain.yaw,
      hp: Math.ceil(e.brain.hp),
      maxHp: e.brain.maxHp,
      fsm: e.brain.fsm,
      stunned: e.brain.fsm === 'STUNNED' || e.slowTimer > 0,
    }));
  }

  public applySyncSnapshot(list: ReadonlyArray<CoopEnemySyncState>): void {
    const keepIds = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const snap = list[i];
      keepIds.add(snap.id);
      const cfg = ARCHETYPE_CONFIGS[snap.archetype];
      let existing = this.enemies.find((e) => e.brain.id === snap.id);
      if (!existing) {
        const brain = createEnemyBrain(
          snap.id,
          snap.archetype,
          snap.position,
          snap.yaw,
          [snap.position],
          1.0,
        );
        brain.hp = snap.hp;
        brain.maxHp = snap.maxHp;
        brain.fsm = snap.fsm;
        const rig = cfg.isAerial
          ? this.createDroneRig(snap.archetype)
          : this.createHumanoidRig(snap.archetype);
        rig.root.position.set(snap.position.x, snap.position.y, snap.position.z);
        rig.root.rotation.y = snap.yaw;
        this.group.add(rig.root);
        existing = {
          brain,
          rig,
          spawnIndex: i % Math.max(1, this.enemySpawns.length),
          walkCycle: i * 1.1,
          hitFlashTimer: 0,
          koRollAngle: 0,
          koVel: new THREE.Vector3(),
          koYawVel: 0,
          hoverPhase: i * 1.4,
          lastFiredTime: -10,
          slowTimer: snap.stunned ? 1 : 0,
          lastLosCheckSec: -1,
          cachedHasLos: false,
        };
        this.enemies.push(existing);
      } else {
        const wasAlive = existing.brain.fsm !== 'DEAD' && existing.brain.fsm !== 'RESPAWN';
        const nowAlive = snap.fsm !== 'DEAD' && snap.fsm !== 'RESPAWN';
        if (!wasAlive && nowAlive) {
          existing.koRollAngle = 0;
          existing.rig.bodyPivot.rotation.set(0, 0, 0);
          existing.rig.bodyPivot.position.set(0, 0, 0);
          existing.rig.skinned?.playIntent('idle', 0.05, 1.0, false);
          this.restoreMaterials(existing);
        }
        if (snap.hp < existing.brain.hp) {
          existing.hitFlashTimer = 0.055;
          for (const part of existing.rig.flashTargets) {
            part.mesh.material = this.materials.enemyHitFlash;
          }
        }
        existing.brain.position = { ...snap.position };
        existing.brain.yaw = snap.yaw;
        existing.brain.hp = snap.hp;
        existing.brain.maxHp = snap.maxHp;
        existing.brain.fsm = snap.fsm;
        existing.slowTimer = snap.stunned ? 1 : 0;
      }

      const hpRatio = clamp(snap.hp / Math.max(1, snap.maxHp), 0, 1);
      existing.rig.hpBarBg.visible =
        snap.fsm !== 'DEAD' && snap.fsm !== 'RESPAWN' && hpRatio < 0.99;
      existing.rig.hpBarFill.scale.x = Math.max(0.001, hpRatio);
      existing.rig.hpBarFill.position.x = -(1 - hpRatio) * 0.36;
      existing.rig.root.visible = snap.fsm !== 'RESPAWN';
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!keepIds.has(e.brain.id)) {
        e.rig.disposed = true;
        e.rig.skinned?.mixer.stopAllAction();
        disposeObjectSafe(e.rig.root);
        this.group.remove(e.rig.root);
        this.enemies.splice(i, 1);
      }
    }
  }

  public updateRemoteDisplay(realDt: number, cameraPos: Vec3Tuple): void {
    for (const t of this.tracerPool.items) {
      if (!t.active) continue;
      t.life += realDt;
      if (t.life >= t.maxLife) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.material.opacity = (1 - t.life / t.maxLife) * 0.85;
      }
    }

    const alpha = Math.min(1, realDt * 14);
    for (const e of this.enemies) {
      const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= realDt;
        if (e.hitFlashTimer <= 0) this.restoreMaterials(e);
      }
      if (e.rig.hpBarBg.visible) {
        e.rig.hpBarBg.lookAt(cameraPos.x, cameraPos.y, cameraPos.z);
      }
      if (e.brain.fsm === 'RESPAWN') {
        e.rig.root.visible = false;
        continue;
      }
      e.rig.root.visible = true;
      e.rig.skinned?.mixer.update(realDt);

      if (e.brain.fsm === 'DEAD') {
        if (e.rig.skinned && e.rig.hasDeathClip) {
          e.rig.skinned.playIntent('death', 0.1, 1.0, true);
        } else {
          e.koRollAngle = Math.min(Math.PI * 0.49, e.koRollAngle + realDt * 5.2);
          e.rig.bodyPivot.rotation.x = -e.koRollAngle;
          if (!cfg.isAerial) {
            e.rig.bodyPivot.position.y = Math.sin(e.koRollAngle) * 0.14;
          }
        }
        e.rig.telegraphOrb.visible = false;
        e.rig.stunHalo.visible = false;
        e.rig.hpBarBg.visible = false;
        continue;
      }

      const prevX = e.rig.root.position.x;
      const prevZ = e.rig.root.position.z;
      e.rig.root.position.x += (e.brain.position.x - prevX) * alpha;
      e.rig.root.position.z += (e.brain.position.z - prevZ) * alpha;
      if (cfg.isAerial) {
        e.hoverPhase += realDt * 3.2;
        e.rig.root.position.y = e.brain.position.y + Math.sin(e.hoverPhase) * 0.25;
        for (const r of e.rig.rotors) r.rotation.y += realDt * 24;
      } else {
        e.rig.root.position.y += (e.brain.position.y - e.rig.root.position.y) * alpha;
      }

      const movedDist = Math.hypot(e.rig.root.position.x - prevX, e.rig.root.position.z - prevZ);
      const approxSpeed = realDt > 0.001 ? movedDist / realDt : 0;
      e.rig.root.rotation.y += angleDiff(e.rig.root.rotation.y, e.brain.yaw) * alpha;
      e.rig.stunHalo.visible = e.brain.fsm === 'STUNNED' || e.slowTimer > 0;
      e.rig.telegraphOrb.visible = e.brain.fsm === 'WINDUP';

      if (!cfg.isAerial) {
        if (approxSpeed > 0.35) {
          e.walkCycle += approxSpeed * realDt * 2.6;
          const swing = Math.sin(e.walkCycle) * 0.55;
          e.rig.leftLeg.rotation.x = swing;
          e.rig.rightLeg.rotation.x = -swing;
        } else {
          e.rig.leftLeg.rotation.x *= 0.85;
          e.rig.rightLeg.rotation.x *= 0.85;
        }
      }

      if (e.rig.skinned) {
        if (e.brain.fsm === 'WINDUP') {
          e.rig.skinned.playIntent('attack', 0.12, 1.25);
        } else if (approxSpeed > 3.6) {
          e.rig.skinned.playIntent('run', 0.18, 1.0);
        } else if (approxSpeed > 0.35) {
          e.rig.skinned.playIntent('walk', 0.18, 1.0);
        } else {
          e.rig.skinned.playIntent('idle', 0.22, 1.0);
        }
      }
    }
  }

  private clearEnemies(): void {
    this.tracerPool.releaseAll((t) => {
      t.mesh.visible = false;
    });
    for (const e of this.enemies) {
      e.rig.disposed = true;
      e.rig.skinned?.mixer.stopAllAction();
      disposeObjectSafe(e.rig.root);
      this.group.remove(e.rig.root);
    }
    this.enemies.length = 0;
  }

  private attachSkinnedEnemyModel(rig: EnemyRig, archetype: EnemyArchetype): void {
    const cfg = ARCHETYPE_CONFIGS[archetype];
    const charKey = getEnemyCharacterAssetKey(archetype);
    const charUrl = ASSET_MANIFEST.characters[charKey];
    void assetManager
      .instantiateSkinned(charUrl, {
        targetHeight: cfg.isAerial
          ? 1.24
          : archetype === 'heavy' || archetype === 'pyro'
            ? 2.02
            : 1.84,
        groundBottom: !cfg.isAerial,
        rotY: charKey === 'soldier' ? Math.PI : 0,
        tintHex: cfg.colors.armor,
        tintStrength: charKey === 'soldier' || charKey === 'xbot' ? 0.38 : 0.18,
        emissiveHex: cfg.colors.visor,
        emissiveIntensity: 0.14,
      })
      .then((skinned) => {
        if (rig.disposed) {
          skinned.mixer.stopAllAction();
          disposeObjectSafe(skinned.group);
          return;
        }
        rig.skinned = skinned;
        rig.hasDeathClip = skinned.clipNames.some((n) => /death|dead|die/i.test(n));
        rig.bodyPivot.add(skinned.group);
        rig.proceduralBody.visible = false;
        rig.proceduralWeapon.visible = false;
        for (const m of skinned.meshes) {
          rig.flashTargets.push({ mesh: m, baseMat: m.material });
        }
      })
      .catch(() => {
        // Keep procedural fallback rig visible
      });

    // Attach clearly visible real 3D weapon GLB on EVERY ground enemy archetype
    if (!cfg.isAerial) {
      const gunKey: WeaponAssetKey =
        archetype === 'marksman'
          ? 'qSniper2'
          : archetype === 'rusher'
            ? 'survShotgun1'
            : archetype === 'heavy'
              ? 'qLauncher2'
              : archetype === 'pyro'
                ? 'qLauncher1'
                : archetype === 'cryo'
                  ? 'qCrossbow1'
                  : archetype === 'stalker'
                    ? 'qSmg2'
                    : archetype === 'medic'
                      ? 'qAr5'
                      : 'qAr2';
      const gunUrl = ASSET_MANIFEST.weapons[gunKey];
      const gunLen =
        archetype === 'marksman'
          ? 1.18
          : archetype === 'heavy' || archetype === 'pyro' || archetype === 'cryo'
            ? 1.06
            : archetype === 'rusher'
              ? 0.92
              : 0.92;
      void assetManager
        .instantiateStatic(gunUrl, {
          targetLengthZ: gunLen,
          groundBottom: false,
          rotY: getWeaponModelRotY(gunKey, true),
          tintHex:
            archetype === 'pyro'
              ? 0xf97316
              : archetype === 'cryo'
                ? 0x38bdf8
                : archetype === 'marksman'
                  ? 0x334155
                  : 0x475569,
          tintStrength: archetype === 'pyro' || archetype === 'cryo' ? 0.35 : 0.18,
          emissiveHex: cfg.colors.visor,
          emissiveIntensity: 0.14,
        })
        .then((gunGroup) => {
          if (rig.disposed) {
            disposeObjectSafe(gunGroup);
            return;
          }
          gunGroup.position.set(0, 0.02, 0.28);
          rig.weaponPivot.add(gunGroup);

          // Add glowing tactical accent / sniper scope / marksman laser beam so weapons read from across the courtyard
          if (archetype === 'marksman') {
            const laserMat = new THREE.MeshBasicMaterial({
              color: 0xff2b2b,
              transparent: true,
              opacity: 0.55,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            const laser = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 12, 5), laserMat);
            laser.rotation.x = Math.PI / 2;
            laser.position.set(0, 0.03, 0.28 + gunLen * 0.5 + 6.0);
            laser.userData.ownedAssetMat = true;
            rig.weaponPivot.add(laser);
          } else if (archetype === 'pyro' || archetype === 'cryo' || archetype === 'heavy') {
            const coreMat = new THREE.MeshBasicMaterial({
              color: cfg.colors.visor,
              transparent: true,
              opacity: 0.9,
            });
            const core = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 8), coreMat);
            core.rotation.x = Math.PI / 2;
            core.position.set(0, 0.05, 0.34);
            core.userData.ownedAssetMat = true;
            rig.weaponPivot.add(core);
          }
        })
        .catch(() => {});
    }
  }

  /**
   * Hover Recon Drone rig powered by `enemy_drone.glb` with procedural fallback.
   */
  private createDroneRig(archetype: EnemyArchetype): EnemyRig {
    const mats = this.materials.enemyMaterials[archetype];
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    const proceduralBody = new THREE.Group();
    const proceduralWeapon = new THREE.Group();
    bodyPivot.add(proceduralBody);
    root.add(bodyPivot);

    const flashTargets: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material | THREE.Material[] }> =
      [];
    const regMesh = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      flashTargets.push({ mesh: m, baseMat: mat });
      return m;
    };

    // Central armored chassis sphere
    const core = regMesh(new THREE.OctahedronGeometry(0.42, 1), mats.armor);
    core.scale.set(1.15, 0.65, 1.25);
    proceduralBody.add(core);

    // Glowing front scanner eye
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), mats.visor);
    eye.position.set(0, 0, 0.42);
    proceduralBody.add(eye);

    if (archetype === 'striker_drone') {
      // Heavy gunship swept wings + twin rocket pods
      const wing = regMesh(new THREE.BoxGeometry(1.75, 0.08, 0.42), mats.armor);
      wing.position.set(0, 0.02, -0.05);
      proceduralBody.add(wing);
      for (const sx of [-0.72, 0.72]) {
        const pod = regMesh(new THREE.CylinderGeometry(0.12, 0.12, 0.55, 8), mats.accent);
        pod.rotation.x = Math.PI / 2;
        pod.position.set(sx, -0.14, 0.05);
        proceduralBody.add(pod);
      }
    }

    // 4 rotor booms + spinning blades
    const rotors: THREE.Mesh[] = [];
    const arms: [number, number][] = [
      [-0.58, -0.52],
      [0.58, -0.52],
      [-0.58, 0.52],
      [0.58, 0.52],
    ];
    for (const [ax, az] of arms) {
      const boom = regMesh(new THREE.BoxGeometry(0.1, 0.08, 0.72), mats.undersuit);
      boom.position.set(ax * 0.5, 0.06, az * 0.5);
      boom.rotation.y = Math.atan2(ax, az);
      proceduralBody.add(boom);

      const pod = regMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 8), mats.accent);
      pod.position.set(ax, 0.1, az);
      proceduralBody.add(pod);

      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.02, 0.06),
        this.materials.steelTrim,
      );
      blade.position.set(ax, 0.19, az);
      proceduralBody.add(blade);
      rotors.push(blade);
    }

    const weaponPivot = new THREE.Group();
    weaponPivot.position.set(0, -0.32, 0.15);
    bodyPivot.add(weaponPivot);
    weaponPivot.add(proceduralWeapon);

    const turret = regMesh(new THREE.BoxGeometry(0.16, 0.14, 0.42), this.materials.steelDark);
    proceduralWeapon.add(turret);

    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0, 0.3);
    weaponPivot.add(muzzlePoint);

    const telegraphOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
      }),
    );
    telegraphOrb.position.copy(muzzlePoint.position);
    telegraphOrb.visible = false;
    weaponPivot.add(telegraphOrb);

    const stunHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.04, 8, 16),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    stunHalo.rotation.x = Math.PI / 2;
    stunHalo.position.y = 0.52;
    stunHalo.visible = false;
    root.add(stunHalo);

    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x121417, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, 0.82, 0);
    hpBarBg.visible = false;
    root.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.055),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 0, 0.006);
    hpBarBg.add(hpBarFill);

    const rig: EnemyRig = {
      root,
      bodyPivot,
      proceduralBody,
      proceduralWeapon,
      leftLeg: new THREE.Group(),
      rightLeg: new THREE.Group(),
      rotors,
      weaponPivot,
      muzzlePoint,
      telegraphOrb,
      stunHalo,
      hpBarBg,
      hpBarFill,
      flashTargets,
    };
    this.attachSkinnedEnemyModel(rig, archetype);
    return rig;
  }

  /**
   * Builds a rigged humanoid enemy powered by real GLB characters (`soldier.glb`, `xbot.glb`,
   * `enemy_heavy.glb`) with procedural fallback while assets decode.
   */
  private createHumanoidRig(archetype: EnemyArchetype): EnemyRig {
    const cfg = ARCHETYPE_CONFIGS[archetype];
    const mats = this.materials.enemyMaterials[archetype];
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    const proceduralBody = new THREE.Group();
    const proceduralWeapon = new THREE.Group();
    bodyPivot.scale.setScalar(cfg.scale);
    bodyPivot.add(proceduralBody);
    root.add(bodyPivot);

    const flashTargets: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material | THREE.Material[] }> =
      [];
    const regMesh = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      flashTargets.push({ mesh: m, baseMat: mat });
      return m;
    };

    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.62 * cfg.scale, 16),
      this.materials.contactShadow,
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    root.add(shadowDisc);

    const torsoW =
      archetype === 'heavy'
        ? 0.64
        : archetype === 'rusher'
          ? 0.56
          : archetype === 'marksman'
            ? 0.44
            : 0.5;
    const shoulderW = archetype === 'heavy' ? 0.28 : archetype === 'rusher' ? 0.23 : 0.18;

    const torso = regMesh(new THREE.BoxGeometry(torsoW, 0.58, 0.32), mats.armor);
    torso.position.set(0, 1.15, 0);
    proceduralBody.add(torso);

    const chestPlate = regMesh(new THREE.BoxGeometry(torsoW * 0.78, 0.34, 0.35), mats.accent);
    chestPlate.position.set(0, 1.2, 0.02);
    proceduralBody.add(chestPlate);

    const pack = regMesh(new THREE.BoxGeometry(0.32, 0.42, 0.18), mats.undersuit);
    pack.position.set(0, 1.18, -0.21);
    proceduralBody.add(pack);

    if (archetype === 'marksman' || archetype === 'medic') {
      const whip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.015, 0.55, 6),
        this.materials.steelTrim,
      );
      whip.position.set(0.11, 1.62, -0.2);
      proceduralBody.add(whip);
    }
    if (archetype === 'heavy') {
      // Heavy blast collar
      const collar = regMesh(new THREE.BoxGeometry(0.56, 0.18, 0.42), mats.armor);
      collar.position.set(0, 1.5, -0.02);
      proceduralBody.add(collar);
    } else if (archetype === 'cryo' || archetype === 'pyro') {
      // Twin pressurized back tanks (frost cyan for Cryo, thermal orange for Pyro)
      for (const tx of [-0.11, 0.11]) {
        const tank = regMesh(new THREE.CylinderGeometry(0.085, 0.085, 0.5, 8), mats.visor);
        tank.position.set(tx, 1.24, -0.26);
        proceduralBody.add(tank);
      }
    } else if (archetype === 'stalker') {
      // Twin swept cyber stealth blades on shoulders
      for (const side of [-1, 1]) {
        const fin = regMesh(new THREE.BoxGeometry(0.05, 0.42, 0.14), mats.visor);
        fin.position.set(side * 0.24, 1.54, -0.18);
        fin.rotation.z = side * -0.32;
        proceduralBody.add(fin);
      }
    }

    const pelvis = regMesh(new THREE.BoxGeometry(torsoW * 0.9, 0.18, 0.26), mats.undersuit);
    pelvis.position.set(0, 0.8, 0);
    proceduralBody.add(pelvis);

    const helmet = regMesh(new THREE.BoxGeometry(0.28, 0.29, 0.3), mats.armor);
    helmet.position.set(0, 1.62, 0);
    proceduralBody.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.095, 0.08), mats.visor);
    visor.position.set(0, 1.63, 0.13);
    proceduralBody.add(visor);

    const lShoulder = regMesh(new THREE.BoxGeometry(shoulderW, 0.2, 0.26), mats.armor);
    lShoulder.position.set(-(torsoW * 0.5 + shoulderW * 0.45), 1.36, 0);
    proceduralBody.add(lShoulder);

    const rShoulder = regMesh(new THREE.BoxGeometry(shoulderW, 0.2, 0.26), mats.armor);
    rShoulder.position.set(torsoW * 0.5 + shoulderW * 0.45, 1.36, 0);
    proceduralBody.add(rShoulder);

    const makeLeg = (offsetX: number): THREE.Group => {
      const hip = new THREE.Group();
      hip.position.set(offsetX, 0.74, 0);
      const thigh = regMesh(new THREE.BoxGeometry(0.17, 0.56, 0.19), mats.undersuit);
      thigh.position.set(0, -0.28, 0);
      hip.add(thigh);
      const boot = regMesh(new THREE.BoxGeometry(0.19, 0.22, 0.27), mats.armor);
      boot.position.set(0, -0.63, 0.03);
      hip.add(boot);
      return hip;
    };
    const leftLeg = makeLeg(-0.14);
    const rightLeg = makeLeg(0.14);
    proceduralBody.add(leftLeg, rightLeg);

    const weaponPivot = new THREE.Group();
    weaponPivot.position.set(-0.16, 1.26, 0.24);
    bodyPivot.add(weaponPivot);
    weaponPivot.add(proceduralWeapon);

    const rightGripAnchor = new THREE.Object3D();
    rightGripAnchor.position.set(0, -0.04, 0.08);
    const leftGripAnchor = new THREE.Object3D();
    leftGripAnchor.position.set(0.04, -0.02, 0.38);
    weaponPivot.add(rightGripAnchor, leftGripAnchor);

    const rightElbowHint = new THREE.Object3D();
    rightElbowHint.position.set(-0.36, 1.1, 0.06);
    const leftElbowHint = new THREE.Object3D();
    leftElbowHint.position.set(0.34, 1.1, 0.1);
    bodyPivot.add(rightElbowHint, leftElbowHint);

    const rArm = regMesh(new THREE.BoxGeometry(0.13, 0.14, 0.42), mats.undersuit);
    rArm.position.set(0, 0, 0.16);
    proceduralWeapon.add(rArm);

    const rifleLen = archetype === 'marksman' ? 1.12 : archetype === 'heavy' ? 1.0 : 0.85;
    const rifleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(archetype === 'heavy' ? 0.13 : 0.08, 0.12, rifleLen),
      this.materials.steelDark,
    );
    rifleMesh.position.set(0, 0.02, 0.28);
    rifleMesh.castShadow = true;
    proceduralWeapon.add(rifleMesh);

    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0.03, 0.28 + rifleLen * 0.55);
    weaponPivot.add(muzzlePoint);

    const telegraphOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 8, 8),
      new THREE.MeshBasicMaterial({
        color: cfg.colors.visor,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
      }),
    );
    telegraphOrb.position.copy(muzzlePoint.position);
    telegraphOrb.visible = false;
    weaponPivot.add(telegraphOrb);

    const stunHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.035, 8, 16),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    stunHalo.rotation.x = Math.PI / 2;
    stunHalo.position.y = 1.98 * cfg.scale;
    stunHalo.visible = false;
    root.add(stunHalo);

    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.078),
      new THREE.MeshBasicMaterial({ color: 0x121417, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, 2.08 * cfg.scale, 0);
    hpBarBg.visible = false;
    root.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.052),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 0, 0.006);
    hpBarBg.add(hpBarFill);

    const rig: EnemyRig = {
      root,
      bodyPivot,
      proceduralBody,
      proceduralWeapon,
      leftLeg: new THREE.Group(),
      rightLeg: new THREE.Group(),
      rotors: [],
      weaponPivot,
      rightGripAnchor,
      leftGripAnchor,
      rightElbowHint,
      leftElbowHint,
      recoilKick: 0,
      muzzlePoint,
      telegraphOrb,
      stunHalo,
      hpBarBg,
      hpBarFill,
      flashTargets,
    };
    rig.leftLeg = leftLeg;
    rig.rightLeg = rightLeg;
    this.attachSkinnedEnemyModel(rig, archetype);
    return rig;
  }

  public getActiveCount(): number {
    let count = 0;
    for (const e of this.enemies) {
      if (e.brain.fsm !== 'DEAD' && e.brain.fsm !== 'RESPAWN') count++;
    }
    return count;
  }

  public raycastEnemies(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ): EnemyHitCheckResult | null {
    let best: EnemyHitCheckResult | null = null;
    let bestDist = maxDist;

    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      const p = e.brain.position;
      const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];

      if (cfg.isAerial) {
        // Drone bounding box centered at p
        const dHit = rayIntersectsAABB(
          origin.x,
          origin.y,
          origin.z,
          dir.x,
          dir.y,
          dir.z,
          p.x - 0.65,
          p.y - 0.45,
          p.z - 0.65,
          p.x + 0.65,
          p.y + 0.45,
          p.z + 0.65,
          bestDist,
        );
        if (dHit >= 0 && dHit < bestDist) {
          bestDist = dHit;
          best = {
            enemyId: e.brain.id,
            distance: dHit,
            isHeadshot: true, // Center core counts as critical hit
            point: {
              x: origin.x + dir.x * dHit,
              y: origin.y + dir.y * dHit,
              z: origin.z + dir.z * dHit,
            },
            normal: { x: -dir.x, y: -dir.y, z: -dir.z },
          };
        }
        continue;
      }

      const sc = cfg.scale;
      // Head hitbox
      const headDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.25 * sc,
        p.y + 1.44 * sc,
        p.z - 0.25 * sc,
        p.x + 0.25 * sc,
        p.y + 1.86 * sc,
        p.z + 0.25 * sc,
        bestDist,
      );
      if (headDist >= 0 && headDist < bestDist) {
        bestDist = headDist;
        best = {
          enemyId: e.brain.id,
          distance: headDist,
          isHeadshot: true,
          point: {
            x: origin.x + dir.x * headDist,
            y: origin.y + dir.y * headDist,
            z: origin.z + dir.z * headDist,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
        continue;
      }

      // Body hitbox
      const bodyDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.44 * sc,
        p.y,
        p.z - 0.44 * sc,
        p.x + 0.44 * sc,
        p.y + 1.44 * sc,
        p.z + 0.44 * sc,
        bestDist,
      );
      if (bodyDist >= 0 && bodyDist < bestDist) {
        bestDist = bodyDist;
        best = {
          enemyId: e.brain.id,
          distance: bodyDist,
          isHeadshot: false,
          point: {
            x: origin.x + dir.x * bodyDist,
            y: origin.y + dir.y * bodyDist,
            z: origin.z + dir.z * bodyDist,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
      }
    }

    return best;
  }

  public damageEnemy(
    enemyId: string,
    damage: number,
    playerPos: Vec3Tuple,
    impulseDir?: Vec3Tuple,
    impulseForce = 5.2,
  ): EnemyDamageResult {
    const target = this.enemies.find((e) => e.brain.id === enemyId);
    if (!target) {
      return {
        enemyId,
        killed: false,
        label: 'Hostile',
        archetype: 'trooper',
        bountyCredits: 100,
        scoreValue: 100,
        position: { x: 0, y: 0, z: 0 },
      };
    }

    const cfg = ARCHETYPE_CONFIGS[target.brain.archetype];

    // In Target Range Dummy Mode, armored targets flash & report damage then auto-reset HP if depleted
    if (this.rangeDummyMode) {
      target.hitFlashTimer = 0.08;
      for (const part of target.rig.flashTargets) {
        part.mesh.material = this.materials.enemyHitFlash;
      }
      target.brain.hp -= damage;
      const defeated = target.brain.hp <= 0;
      if (defeated) {
        target.brain.hp = target.brain.maxHp;
      }
      const hpRatio = clamp(target.brain.hp / target.brain.maxHp, 0, 1);
      target.rig.hpBarBg.visible = true;
      target.rig.hpBarFill.scale.x = Math.max(0.001, hpRatio);
      target.rig.hpBarFill.position.x = -(1 - hpRatio) * 0.36;
      return {
        enemyId: target.brain.id,
        killed: false,
        label: `${cfg.label} Dummy`,
        archetype: target.brain.archetype,
        bountyCredits: 0,
        scoreValue: 0,
        position: { ...target.brain.position },
      };
    }

    const res = applyBrainDamage(target.brain, damage, playerPos, () => {
      this.activeAttackTokens = Math.max(0, this.activeAttackTokens - 1);
    });

    target.hitFlashTimer = 0.055;
    for (const part of target.rig.flashTargets) {
      part.mesh.material = this.materials.enemyHitFlash;
    }

    const hpRatio = clamp(target.brain.hp / target.brain.maxHp, 0, 1);
    target.rig.hpBarBg.visible = !res.killed && hpRatio < 0.99;
    target.rig.hpBarFill.scale.x = Math.max(0.001, hpRatio);
    target.rig.hpBarFill.position.x = -(1 - hpRatio) * 0.36;

    if (res.killed) {
      target.koRollAngle = 0;
      const dx = impulseDir ? impulseDir.x : target.brain.position.x - playerPos.x;
      const dz = impulseDir ? impulseDir.z : target.brain.position.z - playerPos.z;
      const len = Math.hypot(dx, dz) || 1;
      target.koVel.set(
        (dx / len) * impulseForce,
        2.6 + Math.min(3.5, impulseForce * 0.35),
        (dz / len) * impulseForce,
      );
      target.koYawVel = (Math.random() - 0.5) * 6.5;
      target.rig.telegraphOrb.visible = false;
      target.rig.stunHalo.visible = false;
      target.rig.hpBarBg.visible = false;
    }

    return {
      enemyId: target.brain.id,
      killed: res.killed,
      label: cfg.label,
      archetype: target.brain.archetype,
      bountyCredits: cfg.bountyCredits,
      scoreValue: cfg.scoreValue,
      position: { ...target.brain.position },
    };
  }

  public damageEnemiesInRadius(
    center: Vec3Tuple,
    radius: number,
    maxDamage: number,
    playerPos: Vec3Tuple,
    empBonusOnAerial = false,
  ): EnemyDamageResult[] {
    const results: EnemyDamageResult[] = [];
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      const d = dist3D(center, e.brain.position);
      if (d <= radius) {
        const falloff = clamp(1 - (d / radius) * 0.65, 0.35, 1.0);
        const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
        const mult = empBonusOnAerial && cfg.isAerial ? 3.0 : 1.0;
        results.push(
          this.damageEnemy(e.brain.id, Math.round(maxDamage * falloff * mult), playerPos),
        );
      }
    }
    return results;
  }

  public slowEnemiesInRadius(center: Vec3Tuple, radius: number, durationSec: number): number {
    let slowed = 0;
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      if (dist3D(center, e.brain.position) <= radius) {
        e.slowTimer = Math.max(e.slowTimer, durationSec);
        slowed++;
      }
    }
    return slowed;
  }

  public stunEnemiesInRadius(center: Vec3Tuple, radius: number, durationSec: number): number {
    let stunned = 0;
    for (const e of this.enemies) {
      if (e.brain.fsm === 'DEAD' || e.brain.fsm === 'RESPAWN') continue;
      if (dist3D(center, e.brain.position) <= radius) {
        if (
          stunEnemyBrain(e.brain, durationSec, () => {
            this.activeAttackTokens = Math.max(0, this.activeAttackTokens - 1);
          })
        ) {
          stunned++;
        }
      }
    }
    return stunned;
  }

  public update(
    dt: number,
    realDt: number,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    audio: AudioEngine,
    allowCombat: boolean,
    isRayBlockedBySmoke: (from: Vec3Tuple, to: Vec3Tuple) => boolean,
    absorbIncomingDamage?: (dmg: number, attackerPos?: Vec3Tuple) => boolean,
    coopRemoteTargets?: {
      targets: Array<{ id: string; position: Vec3Tuple; downed: boolean }>;
      onDamageRemotePlayer: (playerId: string, damage: number, attackerPos: Vec3Tuple) => void;
    },
  ): void {
    for (const t of this.tracerPool.items) {
      if (!t.active) continue;
      t.life += realDt;
      if (t.life >= t.maxLife) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.material.opacity = (1 - t.life / t.maxLife) * 0.85;
      }
    }

    const playerEye = player.getEyePosition();
    const playerAlive = allowCombat && player.health > 0;
    if (dt > 0) this.simElapsedSec += dt;

    for (let enemyIdx = 0; enemyIdx < this.enemies.length; enemyIdx++) {
      const e = this.enemies[enemyIdx];
      const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];

      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= realDt;
        if (e.hitFlashTimer <= 0) this.restoreMaterials(e);
      }

      if (e.rig.hpBarBg.visible) {
        e.rig.hpBarBg.lookAt(camera.position);
      }

      // Spin drone rotors continuously & advance real skeletal animations
      if (
        cfg.isAerial &&
        e.rig.rotors.length > 0 &&
        e.brain.fsm !== 'DEAD' &&
        e.brain.fsm !== 'RESPAWN'
      ) {
        for (const r of e.rig.rotors) r.rotation.y += realDt * 24;
      }
      if (e.rig.skinned && e.brain.fsm !== 'RESPAWN') {
        e.rig.skinned.mixer.update(realDt);
      }

      if (dt <= 0) continue;

      const enemyEye: Vec3Tuple = {
        x: e.brain.position.x,
        y: cfg.isAerial ? e.brain.position.y : e.brain.position.y + 1.55 * cfg.scale,
        z: e.brain.position.z,
      };

      // Pick nearest alive target among local host player and Co-op remote squadmates
      let targetId = 'local';
      let targetPos = player.position;
      let targetEye = playerEye;
      let targetAlive = playerAlive;
      let targetCrouching = player.isCrouching;
      let targetSprinting = player.isSprinting;
      let targetCloaked = player.isCloaked;
      let targetHeight = player.isCrouching ? 1.15 : 1.8;
      let targetSpreadPenalty = player.isSprinting ? 0.038 : player.horizontalSpeed > 2 ? 0.02 : 0;

      if (allowCombat && coopRemoteTargets && coopRemoteTargets.targets.length > 0) {
        let bestTargetDist =
          playerAlive && !player.isDowned ? dist3D(enemyEye, playerEye) : Infinity;
        for (const rt of coopRemoteTargets.targets) {
          if (rt.downed) continue;
          const rtEye: Vec3Tuple = { x: rt.position.x, y: rt.position.y + 1.5, z: rt.position.z };
          const rd = dist3D(enemyEye, rtEye);
          if (rd < bestTargetDist) {
            bestTargetDist = rd;
            targetId = rt.id;
            targetPos = rt.position;
            targetEye = rtEye;
            targetAlive = true;
            targetCrouching = false;
            targetSprinting = false;
            targetCloaked = false;
            targetHeight = 1.8;
            targetSpreadPenalty = 0.015;
          }
        }
      }

      const dist = dist3D(enemyEye, targetEye);
      let hasLOS = false;
      if (targetAlive && dist < cfg.detectRange + 4) {
        if (shouldRefreshEnemyLos(enemyIdx, this.simElapsedSec, e.lastLosCheckSec, 0.12)) {
          e.lastLosCheckSec = this.simElapsedSec;
          e.cachedHasLos =
            physics.hasLineOfSight(enemyEye, targetEye) &&
            !isRayBlockedBySmoke(enemyEye, targetEye);
        }
        hasLOS = e.cachedHasLos;
      } else {
        e.cachedHasLos = false;
      }

      // In Target Range Dummy Mode, move smoothly back-and-forth along rails without attacking
      if (this.rangeDummyMode) {
        let movedDummy = false;
        const wps = e.brain.waypoints;
        if (wps.length >= 2) {
          const targetWp = wps[e.brain.waypointIndex % wps.length];
          const dx = targetWp.x - e.brain.position.x;
          const dz = targetWp.z - e.brain.position.z;
          const d = Math.hypot(dx, dz);
          const spd = cfg.isAerial ? 4.2 : 3.2;
          if (d < 0.35) {
            e.brain.waypointIndex = (e.brain.waypointIndex + 1) % wps.length;
          } else {
            movedDummy = true;
            e.brain.position.x += (dx / d) * spd * dt;
            e.brain.position.z += (dz / d) * spd * dt;
            e.walkCycle += spd * dt * 2.2;
            const swing = Math.sin(e.walkCycle) * 0.45;
            e.rig.leftLeg.rotation.x = swing;
            e.rig.rightLeg.rotation.x = -swing;
          }
        }
        e.rig.skinned?.playIntent(movedDummy ? 'walk' : 'idle', 0.2, 1.0);
        e.rig.root.position.set(
          e.brain.position.x,
          cfg.isAerial
            ? e.brain.position.y + Math.sin(performance.now() * 0.003 + e.hoverPhase) * 0.25
            : e.brain.position.y,
          e.brain.position.z,
        );
        // Face south toward firing line (+Z)
        e.rig.root.rotation.y = 0;
        continue;
      }

      const stepOut = stepEnemyFSM(e.brain, {
        dt,
        playerPos: targetPos,
        playerAlive: targetAlive,
        hasLineOfSight: hasLOS,
        allowRespawn: this.allowRespawn,
        playerCrouching: targetCrouching,
        playerSprinting: targetSprinting,
        playerCloaked: targetCloaked,
        meleeHordeOnly: this.infectedHordeMode,
        canAcquireAttackToken: () => {
          if (this.activeAttackTokens < MAX_CONCURRENT_ATTACKERS) {
            this.activeAttackTokens++;
            return true;
          }
          return false;
        },
        releaseAttackToken: () => {
          this.activeAttackTokens = Math.max(0, this.activeAttackTokens - 1);
        },
      });

      if (e.brain.fsm === 'DEAD') {
        if (e.rig.skinned && e.rig.hasDeathClip) {
          e.rig.skinned.playIntent('death', 0.1, 1.0, true);
        }
        // Physical ragdoll knockback arc + floor bounce + spin
        e.koVel.y -= 17.5 * dt;
        const nextPos: Vec3Tuple = {
          x: clamp(e.brain.position.x + e.koVel.x * dt, -42, 42),
          y: e.brain.position.y + e.koVel.y * dt,
          z: clamp(e.brain.position.z + e.koVel.z * dt, -42, 42),
        };
        const floorY = cfg.isAerial
          ? 0.35
          : physics.sampleGroundHeight(nextPos.x, nextPos.z, e.brain.position.y);
        if (nextPos.y <= floorY) {
          nextPos.y = floorY;
          if (Math.abs(e.koVel.y) > 1.2) {
            e.koVel.y *= -0.28;
          } else {
            e.koVel.y = 0;
          }
          e.koVel.x *= 0.72;
          e.koVel.z *= 0.72;
          e.koYawVel *= 0.76;
        }
        e.brain.position = nextPos;
        e.rig.root.position.set(nextPos.x, nextPos.y, nextPos.z);
        e.rig.root.rotation.y += e.koYawVel * dt;

        if (!e.rig.hasDeathClip) {
          e.koRollAngle = Math.min(Math.PI * 0.49, e.koRollAngle + dt * 5.2);
          e.rig.bodyPivot.rotation.x = -e.koRollAngle;
          if (!cfg.isAerial) {
            e.rig.bodyPivot.position.y = Math.sin(e.koRollAngle) * 0.14;
          }
        }
        continue;
      }

      if (e.brain.fsm === 'RESPAWN') {
        e.rig.root.visible = false;
        if (stepOut.readyToRespawn) {
          this.respawnEnemy(e, player.position);
        }
        continue;
      }

      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
      }
      const speedMult = e.slowTimer > 0 ? 0.4 : 1.0;
      const effMoveSpeed = stepOut.moveSpeed * speedMult;

      e.rig.root.visible = true;
      e.rig.stunHalo.visible = e.brain.fsm === 'STUNNED' || e.slowTimer > 0;
      if (e.rig.stunHalo.visible) {
        e.rig.stunHalo.rotation.z += dt * (e.slowTimer > 0 ? 2.5 : 5);
      }

      const diff = angleDiff(e.brain.yaw, stepOut.desiredYaw);
      e.brain.yaw += diff * Math.min(1, dt * 8.5);
      e.rig.root.rotation.y = e.brain.yaw;

      if (cfg.isAerial) {
        e.hoverPhase += dt * 3.2;
        if (effMoveSpeed > 0.05) {
          const nx = clamp(e.brain.position.x + stepOut.moveDirX * effMoveSpeed * dt, -38, 38);
          const nz = clamp(e.brain.position.z + stepOut.moveDirZ * effMoveSpeed * dt, -38, 38);
          e.brain.position.x = nx;
          e.brain.position.z = nz;
        }
        e.rig.root.position.set(
          e.brain.position.x,
          e.brain.position.y + Math.sin(e.hoverPhase) * 0.25,
          e.brain.position.z,
        );
      } else {
        if (effMoveSpeed > 0.05) {
          const nextRaw: Vec3Tuple = {
            x: e.brain.position.x + stepOut.moveDirX * effMoveSpeed * dt,
            y: e.brain.position.y,
            z: e.brain.position.z + stepOut.moveDirZ * effMoveSpeed * dt,
          };
          const resolved = physics.resolveEnemyHorizontal(nextRaw, 0.45 * cfg.scale);
          resolved.y = physics.sampleGroundHeight(resolved.x, resolved.z, e.brain.position.y);
          e.brain.position = resolved;

          e.walkCycle += effMoveSpeed * dt * 2.6;
          const swing = Math.sin(e.walkCycle) * 0.55;
          e.rig.leftLeg.rotation.x = swing;
          e.rig.rightLeg.rotation.x = -swing;
          if (!e.rig.skinned) {
            e.rig.bodyPivot.position.y = Math.abs(Math.sin(e.walkCycle)) * 0.05;
          }
        } else {
          e.rig.leftLeg.rotation.x *= 0.85;
          e.rig.rightLeg.rotation.x *= 0.85;
          e.rig.bodyPivot.position.y *= 0.85;
        }
        e.rig.root.position.set(e.brain.position.x, e.brain.position.y, e.brain.position.z);
      }

      if (e.rig.skinned) {
        if (e.brain.fsm === 'WINDUP') {
          e.rig.skinned.playIntent('attack', 0.12, 1.25);
        } else if (effMoveSpeed > 3.6) {
          e.rig.skinned.playIntent('run', 0.18, clamp(effMoveSpeed / 5.2, 0.8, 1.4));
        } else if (effMoveSpeed > 0.1) {
          e.rig.skinned.playIntent('walk', 0.18, clamp(effMoveSpeed / 3.0, 0.75, 1.35));
        } else {
          e.rig.skinned.playIntent('idle', 0.22, 1.0);
        }
      }

      // Animate enemy weapon recoil & pose both arms onto their weapon grip
      if (!cfg.isAerial) {
        e.rig.recoilKick = Math.max(0, (e.rig.recoilKick ?? 0) - realDt * 4.5);
        const kick = e.rig.recoilKick;
        e.rig.weaponPivot.position.set(-0.16, 1.26, 0.24 - kick * 0.14);
        e.rig.weaponPivot.rotation.set(-kick * 0.25, 0, 0);

        if (
          dist < 32 &&
          e.rig.skinned &&
          e.rig.rightGripAnchor &&
          e.rig.leftGripAnchor &&
          e.rig.rightElbowHint &&
          e.rig.leftElbowHint
        ) {
          e.rig.root.updateMatrixWorld(true);
          e.rig.rightGripAnchor.getWorldPosition(this._rHandW);
          e.rig.leftGripAnchor.getWorldPosition(this._lHandW);
          e.rig.rightElbowHint.getWorldPosition(this._rElbowW);
          e.rig.leftElbowHint.getWorldPosition(this._lElbowW);
          poseArmsToHoldWeapon(
            e.rig.skinned,
            this._rHandW,
            this._lHandW,
            this._rElbowW,
            this._lElbowW,
          );
        }
      }

      if (stepOut.enteredWindup) {
        audio.playEnemyWindup(e.brain.archetype, dist);
      }
      if (e.brain.fsm === 'WINDUP') {
        e.rig.telegraphOrb.visible = true;
        const pulse = 0.75 + Math.sin(performance.now() * 0.032) * 0.4;
        e.rig.telegraphOrb.scale.setScalar(pulse);
      } else {
        e.rig.telegraphOrb.visible = false;
      }

      if (stepOut.fireShot && targetAlive) {
        e.rig.recoilKick = 0.85;
        const applyHit = (dmg: number) => {
          if (targetId === 'local') {
            if (!absorbIncomingDamage?.(dmg, e.brain.position)) {
              player.takeDamage(dmg, e.brain.position, audio);
            }
          } else {
            coopRemoteTargets?.onDamageRemotePlayer(targetId, dmg, e.brain.position);
          }
        };

        if (this.infectedHordeMode) {
          if (dist <= 3.1) {
            applyHit(Math.round(14 * this.currentDmgMult));
          }
        } else {
          this.fireEnemyShot(
            e,
            targetPos,
            targetEye,
            targetHeight,
            targetSpreadPenalty,
            physics,
            audio,
            dist,
            applyHit,
          );
        }
      }
    }
  }

  private fireEnemyShot(
    e: ManagedEnemy,
    targetPos: Vec3Tuple,
    targetEye: Vec3Tuple,
    targetHeight: number,
    spreadPenalty: number,
    physics: PhysicsWorld,
    audio: AudioEngine,
    dist: number,
    onHitTarget: (dmg: number) => void,
  ): void {
    const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
    e.lastFiredTime = performance.now() * 0.001;
    audio.playEnemyShot(dist);

    e.rig.muzzlePoint.getWorldPosition(this._muzzlePos);
    this._targetPos.set(targetEye.x, targetEye.y - 0.25, targetEye.z);

    const spread = cfg.spreadRad + spreadPenalty;
    this._dir.subVectors(this._targetPos, this._muzzlePos).normalize();
    this._dir.x += (Math.random() - 0.5) * spread * 2;
    this._dir.y += (Math.random() - 0.5) * spread * 1.4;
    this._dir.z += (Math.random() - 0.5) * spread * 2;
    this._dir.normalize();

    const originTuple: Vec3Tuple = {
      x: this._muzzlePos.x,
      y: this._muzzlePos.y,
      z: this._muzzlePos.z,
    };
    const dirTuple: Vec3Tuple = {
      x: this._dir.x,
      y: this._dir.y,
      z: this._dir.z,
    };

    const worldHit = physics.castWorldRay(originTuple, dirTuple, dist + 6);
    const hitDist = worldHit ? worldHit.distance : dist + 6;

    const p = targetPos;
    const playerRayHit = rayIntersectsAABB(
      originTuple.x,
      originTuple.y,
      originTuple.z,
      dirTuple.x,
      dirTuple.y,
      dirTuple.z,
      p.x - 0.44,
      p.y,
      p.z - 0.44,
      p.x + 0.44,
      p.y + targetHeight,
      p.z + 0.44,
      hitDist,
    );

    let tracerEnd: THREE.Vector3;
    if (playerRayHit >= 0 && playerRayHit <= hitDist) {
      const dmg = Math.round(cfg.damagePerShot * this.currentDmgMult);
      onHitTarget(dmg);
      tracerEnd = this._muzzlePos.clone().addScaledVector(this._dir, playerRayHit);
    } else if (worldHit) {
      tracerEnd = new THREE.Vector3(worldHit.point.x, worldHit.point.y, worldHit.point.z);
    } else {
      tracerEnd = this._muzzlePos.clone().addScaledVector(this._dir, 40);
    }

    const tracer = this.tracerPool.acquire();
    const len = this._muzzlePos.distanceTo(tracerEnd);
    this._midPos.addVectors(this._muzzlePos, tracerEnd).multiplyScalar(0.5);
    this._dir.subVectors(tracerEnd, this._muzzlePos).normalize();
    tracer.mesh.position.copy(this._midPos);
    tracer.mesh.scale.set(1, Math.max(0.2, len), 1);
    tracer.mesh.quaternion.setFromUnitVectors(this._up, this._dir);
    tracer.mesh.visible = true;
    tracer.material.opacity = 0.92;
    tracer.life = 0;
    tracer.maxLife = 0.095;
  }

  private respawnEnemy(e: ManagedEnemy, playerPos: Vec3Tuple): void {
    let bestSpawn = this.enemySpawns[e.spawnIndex % this.enemySpawns.length];
    let bestDist = -1;
    for (const sp of this.enemySpawns) {
      const d = dist3D(sp.position, playerPos);
      if (d > bestDist) {
        bestDist = d;
        bestSpawn = sp;
      }
    }

    const cfg = ARCHETYPE_CONFIGS[e.brain.archetype];
    const spawnPos: Vec3Tuple = cfg.isAerial
      ? {
          x: bestSpawn.position.x,
          y: Math.max(4.5, bestSpawn.position.y + 4.2),
          z: bestSpawn.position.z,
        }
      : { ...bestSpawn.position };

    const route = bestSpawn.routeId ? this.patrolRoutes.get(bestSpawn.routeId) : undefined;
    e.brain = createEnemyBrain(
      e.brain.id,
      e.brain.archetype,
      spawnPos,
      bestSpawn.yaw,
      route ? route.waypoints : [spawnPos],
      this.currentHpMult,
    );
    e.koRollAngle = 0;
    e.hitFlashTimer = 0;
    e.rig.root.visible = true;
    e.rig.root.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
    e.rig.root.rotation.y = bestSpawn.yaw;
    e.rig.bodyPivot.rotation.set(0, 0, 0);
    e.rig.bodyPivot.position.set(0, 0, 0);
    e.rig.hpBarBg.visible = false;
    e.rig.telegraphOrb.visible = false;
    e.rig.stunHalo.visible = false;
    e.rig.skinned?.playIntent('idle', 0.05, 1.0, false);
    this.restoreMaterials(e);
  }

  private restoreMaterials(e: ManagedEnemy): void {
    for (const part of e.rig.flashTargets) {
      part.mesh.material = part.baseMat;
    }
  }

  public dispose(): void {
    this.clearEnemies();
    this.tracerPool.items.forEach((t) => t.material.dispose());
  }
}
