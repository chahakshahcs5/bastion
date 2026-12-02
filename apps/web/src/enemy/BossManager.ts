import * as THREE from 'three';
import {
  assetManager,
  disposeObjectSafe,
  type SkinnedModelInstance,
} from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import { getBiomeBossDefinition, type BiomeBossDefinition } from '../data/OperatorAbilities';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { BossHudState, CoopBossSyncState, RadarBlip, Vec3Tuple, WorldId } from '../types/game';
import {
  applyBossPlateDamage,
  createBossArmorPlates,
  type BossArmorPlateState,
} from '../utils/GameplayFeaturesLogic';
import { clamp, dist3D, rayIntersectsAABB } from '../utils/MathUtils';
import type { VfxManager } from '../vfx/VfxManager';

interface RocketTelegraph {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  pos: Vec3Tuple;
  timer: number;
  maxTime: number;
  active: boolean;
}

export interface BossHitResult {
  distance: number;
  isHeadshot: boolean;
  plateId?: string;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

/**
 * Multi-Biome Boss Manager with 7 distinct biome bosses and 3 physical
 * Destructible Armor Plates / Weakpoints per boss.
 * Shattering plates triggers explosion VFX, staggers the boss, and exposes the core for 2x damage.
 */
export class BossManager {
  public readonly group = new THREE.Group();
  private readonly mechRoot = new THREE.Group();
  private readonly proceduralGroup = new THREE.Group();
  private readonly skinnedHolder = new THREE.Group();
  private readonly plateHolder = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly shieldRing: THREE.Mesh;
  private readonly shieldRingMat: THREE.MeshBasicMaterial;
  private readonly reactorMat: THREE.MeshBasicMaterial;
  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly darkMat: THREE.MeshStandardMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly flashTargets: Array<{
    mesh: THREE.Mesh;
    baseMat: THREE.Material | THREE.Material[];
  }> = [];
  private skinnedBoss: SkinnedModelInstance | null = null;
  private loadedAssetKey: string | null = null;
  private disposed = false;

  private active = false;
  private worldId: WorldId = 'bastion_courtyard';
  private bossDef: BiomeBossDefinition = getBiomeBossDefinition('bastion_courtyard');
  private name = 'DUNE BEHEMOTH';
  private subtitle = 'Siege Walker';
  private hp = 1400;
  private maxHp = 1400;
  private phase: 1 | 2 = 1;
  private pos: Vec3Tuple = { x: 0, y: 0, z: -22 };
  private yaw = 0;
  private walkCycle = 0;
  private fireTimer = 1.4;
  private barrageTimer = 4.2;
  private staggerTimer = 0;
  private attackAnimTimer = 0;
  private hitFlashTimer = 0;
  private readonly telegraphs: RocketTelegraph[] = [];

  // Destructible Armor Weakpoints
  private armorPlates: BossArmorPlateState[] = [];
  private plateMeshes = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();

  constructor(scene: THREE.Scene) {
    this.group.name = 'BossMech';
    scene.add(this.group);
    this.mechRoot.add(this.proceduralGroup, this.skinnedHolder, this.plateHolder);

    this.armorMat = new THREE.MeshStandardMaterial({
      color: 0x2c3340,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.darkMat = new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.55,
      metalness: 0.8,
    });
    this.reactorMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    const addPart = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      flash = true,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      if (flash && mat === this.armorMat) {
        this.flashTargets.push({ mesh: m, baseMat: mat });
      }
      return m;
    };

    const buildLeg = (legGroup: THREE.Group, sideX: number) => {
      legGroup.position.set(sideX, 1.55, 0);
      addPart(legGroup, new THREE.BoxGeometry(0.62, 1.1, 0.72), this.darkMat, 0, -0.45, 0, false);
      addPart(legGroup, new THREE.BoxGeometry(0.76, 0.95, 0.85), this.armorMat, 0, -1.05, 0.08);
      addPart(
        legGroup,
        new THREE.BoxGeometry(0.95, 0.28, 1.25),
        this.darkMat,
        0,
        -1.42,
        0.18,
        false,
      );
      this.proceduralGroup.add(legGroup);
    };
    buildLeg(this.leftLeg, -0.82);
    buildLeg(this.rightLeg, 0.82);

    addPart(
      this.proceduralGroup,
      new THREE.BoxGeometry(2.1, 0.48, 1.25),
      this.darkMat,
      0,
      1.62,
      0,
      false,
    );
    this.torsoPivot.position.set(0, 1.9, 0);
    this.proceduralGroup.add(this.torsoPivot);
    addPart(this.torsoPivot, new THREE.BoxGeometry(2.35, 1.45, 1.45), this.armorMat, 0, 0.78, 0);
    addPart(
      this.torsoPivot,
      new THREE.OctahedronGeometry(0.42, 1),
      this.reactorMat,
      0,
      0.86,
      0.76,
      false,
    );
    addPart(this.torsoPivot, new THREE.BoxGeometry(0.86, 0.56, 0.82), this.armorMat, 0, 1.72, 0.08);
    addPart(
      this.torsoPivot,
      new THREE.BoxGeometry(0.68, 0.16, 0.18),
      this.reactorMat,
      0,
      1.74,
      0.48,
      false,
    );

    // Phase 2 Energy Shield Ring
    this.shieldRingMat = new THREE.MeshBasicMaterial({
      color: 0xff2d2d,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
    });
    this.shieldRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.09, 8, 28), this.shieldRingMat);
    this.shieldRing.rotation.x = Math.PI / 2;
    this.shieldRing.position.y = 1.9;
    this.shieldRing.visible = false;
    this.mechRoot.add(this.shieldRing);

    this.mechRoot.visible = false;
    this.group.add(this.mechRoot);

    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.4, 3.2, 24), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.group.add(mesh);
      this.telegraphs.push({
        mesh,
        mat,
        pos: { x: 0, y: 0.08, z: 0 },
        timer: 0,
        maxTime: 1.45,
        active: false,
      });
    }
  }

  private mountBiomeBossModel(def: BiomeBossDefinition): void {
    const keySignature = `${def.assetKey}:${def.tintHex}`;
    if (this.loadedAssetKey === keySignature && this.skinnedBoss) return;
    this.loadedAssetKey = keySignature;

    if (this.skinnedBoss) {
      const oldMeshes = new Set<THREE.Mesh>(this.skinnedBoss.meshes);
      for (let i = this.flashTargets.length - 1; i >= 0; i--) {
        if (oldMeshes.has(this.flashTargets[i].mesh)) {
          this.flashTargets.splice(i, 1);
        }
      }
      this.skinnedBoss.mixer.stopAllAction();
      disposeObjectSafe(this.skinnedBoss.group);
      this.skinnedHolder.remove(this.skinnedBoss.group);
      this.skinnedBoss = null;
    }
    this.proceduralGroup.visible = true;

    const url = ASSET_MANIFEST.characters[def.assetKey];
    void assetManager
      .instantiateSkinned(url, {
        targetHeight: def.targetHeight,
        groundBottom: true,
        rotY: 0,
        tintHex: def.tintHex,
        tintStrength: 0.34,
        emissiveHex: def.emissiveHex,
        emissiveIntensity: 0.16,
      })
      .then((skinned) => {
        if (this.disposed || this.loadedAssetKey !== keySignature) {
          skinned.mixer.stopAllAction();
          disposeObjectSafe(skinned.group);
          return;
        }
        this.skinnedBoss = skinned;
        this.skinnedHolder.add(skinned.group);
        this.proceduralGroup.visible = false;
        for (const m of skinned.meshes) {
          this.flashTargets.push({ mesh: m, baseMat: m.material });
        }
      })
      .catch(() => {});
  }

  private rebuildArmorPlateMeshes(def: BiomeBossDefinition): void {
    for (const entry of this.plateMeshes.values()) {
      entry.mesh.geometry.dispose();
      entry.mat.dispose();
      this.plateHolder.remove(entry.mesh);
    }
    this.plateMeshes.clear();

    for (const plate of this.armorPlates) {
      const mat = new THREE.MeshBasicMaterial({
        color: def.emissiveHex,
        transparent: true,
        opacity: 0.72,
        wireframe: false,
      });
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          plate.halfExtents.x * 1.65,
          plate.halfExtents.y * 1.65,
          plate.halfExtents.z * 0.85,
        ),
        mat,
      );
      mesh.position.set(plate.localOffset.x, plate.localOffset.y, plate.localOffset.z);
      this.plateHolder.add(mesh);
      this.plateMeshes.set(plate.id, { mesh, mat });
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getWorldPosition(): Vec3Tuple {
    return { x: this.pos.x, y: this.pos.y + 2.2, z: this.pos.z };
  }

  public getBossName(): string {
    return this.name;
  }

  public spawnBoss(
    spawnPos: Vec3Tuple,
    levelScale = 1.0,
    audio?: AudioEngine,
    worldId: WorldId = 'bastion_courtyard',
  ): void {
    this.worldId = worldId;
    this.bossDef = getBiomeBossDefinition(worldId);
    this.name = this.bossDef.name;
    this.subtitle = this.bossDef.subtitle;
    this.active = true;
    this.maxHp = Math.round(this.bossDef.baseHp * levelScale);
    this.hp = this.maxHp;
    this.phase = 1;
    this.pos = { x: spawnPos.x, y: 0, z: spawnPos.z };
    this.yaw = 0;
    this.fireTimer = 1.2;
    this.barrageTimer = 4.0;
    this.staggerTimer = 0;
    this.hitFlashTimer = 0;
    this.armorMat.color.setHex(this.bossDef.tintHex);
    this.reactorMat.color.setHex(this.bossDef.emissiveHex);
    this.shieldRing.visible = false;

    this.armorPlates = createBossArmorPlates(worldId, levelScale);
    this.rebuildArmorPlateMeshes(this.bossDef);
    this.mountBiomeBossModel(this.bossDef);

    this.mechRoot.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.mechRoot.visible = true;
    audio?.playBossRoar();
  }

  public reset(): void {
    this.active = false;
    this.mechRoot.visible = false;
    for (const t of this.telegraphs) {
      t.active = false;
      t.mesh.visible = false;
    }
  }

  public raycastBoss(origin: Vec3Tuple, dir: Vec3Tuple, maxDist: number): BossHitResult | null {
    if (!this.active) return null;
    const p = this.pos;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // 1. Check physical Destructible Armor Plates first!
    for (const plate of this.armorPlates) {
      if (plate.destroyed) continue;
      const wx = p.x + plate.localOffset.x * cosY + plate.localOffset.z * sinY;
      const wy = p.y + plate.localOffset.y;
      const wz = p.z - plate.localOffset.x * sinY + plate.localOffset.z * cosY;
      const d = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        wx - plate.halfExtents.x,
        wy - plate.halfExtents.y,
        wz - plate.halfExtents.z,
        wx + plate.halfExtents.x,
        wy + plate.halfExtents.y,
        wz + plate.halfExtents.z,
        maxDist,
      );
      if (d >= 0 && d < maxDist) {
        return {
          distance: d,
          isHeadshot: true,
          plateId: plate.id,
          point: {
            x: origin.x + dir.x * d,
            y: origin.y + dir.y * d,
            z: origin.z + dir.z * d,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
      }
    }

    // 2. Critical Weakpoint (head / exposed reactor core)
    const critDist = rayIntersectsAABB(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      p.x - 0.65,
      p.y + 2.45,
      p.z - 0.65,
      p.x + 0.65,
      p.y + 3.95,
      p.z + 0.65,
      maxDist,
    );
    if (critDist >= 0 && critDist < maxDist) {
      return {
        distance: critDist,
        isHeadshot: true,
        point: {
          x: origin.x + dir.x * critDist,
          y: origin.y + dir.y * critDist,
          z: origin.z + dir.z * critDist,
        },
        normal: { x: -dir.x, y: -dir.y, z: -dir.z },
      };
    }

    // 3. Armored Chassis Body
    const bodyDist = rayIntersectsAABB(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      p.x - 1.55,
      p.y,
      p.z - 1.25,
      p.x + 1.55,
      p.y + 3.6,
      p.z + 1.25,
      maxDist,
    );
    if (bodyDist >= 0 && bodyDist < maxDist) {
      return {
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
    return null;
  }

  public damageBoss(
    damage: number,
    vfx: VfxManager,
    audio: AudioEngine,
    plateId?: string,
  ): {
    killed: boolean;
    enteredPhase2: boolean;
    shatteredPlateLabel: string | null;
    position: Vec3Tuple;
  } {
    if (!this.active) {
      return {
        killed: false,
        enteredPhase2: false,
        shatteredPlateLabel: null,
        position: { ...this.pos },
      };
    }

    let finalDamage = damage;
    let shatteredPlateLabel: string | null = null;

    if (plateId) {
      const pRes = applyBossPlateDamage(this.armorPlates, plateId, damage);
      finalDamage = pRes.bossHpDamage;
      if (pRes.shattered) {
        shatteredPlateLabel = pRes.shatteredLabel;
        this.staggerTimer = 1.65;
        const entry = this.plateMeshes.get(plateId);
        if (entry) entry.mesh.visible = false;
        vfx.spawnExplosion({ x: this.pos.x, y: 2.5, z: this.pos.z }, 5.5);
        audio.playExplosion(5);
      }
    } else {
      // Exposed core multiplier when all 3 armor plates are shattered!
      const intact = this.armorPlates.filter((p) => !p.destroyed).length;
      if (intact === 0) {
        finalDamage = Math.round(damage * 1.75);
      }
    }

    this.hp = Math.max(0, this.hp - finalDamage);
    this.hitFlashTimer = 0.055;
    for (const part of this.flashTargets) part.mesh.material = this.flashMat;

    let enteredPhase2 = false;
    if (this.phase === 1 && this.hp > 0 && this.hp <= this.maxHp * 0.5) {
      this.phase = 2;
      enteredPhase2 = true;
      this.reactorMat.color.setHex(0xff2626);
      this.shieldRing.visible = true;
      vfx.spawnEnergyRing({ x: this.pos.x, y: 0.4, z: this.pos.z }, 0xff2d2d);
      audio.playBossRoar();
    }

    if (this.hp <= 0) {
      this.active = false;
      this.mechRoot.visible = false;
      for (const t of this.telegraphs) {
        t.active = false;
        t.mesh.visible = false;
      }
      vfx.spawnExplosion({ x: this.pos.x, y: 1.5, z: this.pos.z }, 11);
      audio.playExplosion(4);
      return { killed: true, enteredPhase2, shatteredPlateLabel, position: { ...this.pos } };
    }
    return { killed: false, enteredPhase2, shatteredPlateLabel, position: { ...this.pos } };
  }

  public damageBossInRadius(
    center: Vec3Tuple,
    radius: number,
    maxDamage: number,
    vfx: VfxManager,
    audio: AudioEngine,
  ): { hit: boolean; killed: boolean; enteredPhase2: boolean; shatteredPlateLabel: string | null } {
    if (!this.active) {
      return { hit: false, killed: false, enteredPhase2: false, shatteredPlateLabel: null };
    }
    const d = dist3D(center, this.pos);
    if (d <= radius + 1.5) {
      const dmg = Math.round(maxDamage * clamp(1 - d / (radius + 2.5), 0.35, 1));
      const res = this.damageBoss(dmg, vfx, audio);
      return {
        hit: true,
        killed: res.killed,
        enteredPhase2: res.enteredPhase2,
        shatteredPlateLabel: res.shatteredPlateLabel,
      };
    }
    return { hit: false, killed: false, enteredPhase2: false, shatteredPlateLabel: null };
  }

  public update(
    dt: number,
    player: PlayerController,
    physics: PhysicsWorld,
    vfx: VfxManager,
    audio: AudioEngine,
    allowCombat: boolean,
  ): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        for (const part of this.flashTargets) part.mesh.material = part.baseMat;
      }
    }

    // Pulse remaining armor weakpoint plates
    for (const plate of this.armorPlates) {
      const entry = this.plateMeshes.get(plate.id);
      if (!entry) continue;
      entry.mesh.visible = !plate.destroyed;
      if (!plate.destroyed) {
        const hpFrac = plate.hp / Math.max(1, plate.maxHp);
        entry.mat.opacity = 0.48 + Math.sin(performance.now() * 0.009) * 0.18;
        entry.mat.color.setHex(hpFrac < 0.4 ? 0xff2d2d : this.bossDef.emissiveHex);
      }
    }

    for (const t of this.telegraphs) {
      if (!t.active) continue;
      t.timer -= dt;
      const frac = clamp(1 - t.timer / t.maxTime, 0, 1);
      t.mesh.scale.setScalar(0.35 + frac * 0.65);
      t.mat.opacity = 0.35 + Math.sin(performance.now() * 0.03) * 0.25 + frac * 0.3;
      if (t.timer <= 0) {
        t.active = false;
        t.mesh.visible = false;
        vfx.spawnExplosion(t.pos, 4.5);
        audio.playExplosion(dist3D(t.pos, player.position));
        if (allowCombat && dist3D(t.pos, player.position) < 4.2) {
          player.takeDamage(24, t.pos, audio);
          player.addTrauma(0.55);
        }
      }
    }

    if (!this.active || dt <= 0) return;

    this.skinnedBoss?.mixer.update(dt);
    if (this.attackAnimTimer > 0) this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
    if (this.staggerTimer > 0) {
      this.staggerTimer = Math.max(0, this.staggerTimer - dt);
      return;
    }

    const dx = player.position.x - this.pos.x;
    const dz = player.position.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.yaw = Math.atan2(dx, dz);
    this.mechRoot.rotation.y = this.yaw;

    if (this.shieldRing.visible) {
      this.shieldRing.rotation.z += dt * 2.8;
    }

    let isAdvancing = false;
    if (allowCombat && dist > 13 && !player.isCloaked) {
      isAdvancing = true;
      const spd = (this.phase === 2 ? 3.5 : 2.35) * this.bossDef.speedMult;
      const nx = this.pos.x + (dx / dist) * spd * dt;
      const nz = this.pos.z + (dz / dist) * spd * dt;
      const resolved = physics.resolveEnemyHorizontal({ x: nx, y: 0, z: nz }, 1.5);
      this.pos.x = resolved.x;
      this.pos.z = resolved.z;
      this.walkCycle += dt * spd * 1.4;
      const swing = Math.sin(this.walkCycle) * 0.42;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
    } else {
      this.leftLeg.rotation.x *= 0.85;
      this.rightLeg.rotation.x *= 0.85;
    }
    this.mechRoot.position.set(this.pos.x, this.pos.y, this.pos.z);

    if (this.skinnedBoss) {
      if (this.attackAnimTimer > 0) {
        this.skinnedBoss.playIntent('attack', 0.12, 1.15);
      } else if (isAdvancing) {
        this.skinnedBoss.playIntent(
          this.phase === 2 ? 'run' : 'walk',
          0.2,
          this.phase === 2 ? 1.1 : 0.9,
        );
      } else {
        this.skinnedBoss.playIntent('idle', 0.22, 1.0);
      }
    }

    if (!allowCombat || player.health <= 0 || player.isCloaked) return;

    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      this.fireTimer = this.phase === 2 ? 0.95 : 1.45;
      const bossEye: Vec3Tuple = { x: this.pos.x, y: 2.6, z: this.pos.z };
      const playerEye = player.getEyePosition();
      if (physics.hasLineOfSight(bossEye, playerEye)) {
        this.attackAnimTimer = 0.5;
        audio.playEnemyShot(dist);
        const hitChance = player.isSliding ? 0.25 : player.isSprinting ? 0.42 : 0.65;
        if (Math.random() < hitChance) {
          player.takeDamage(this.phase === 2 ? 12 : 9, this.pos, audio);
        }
      }
    }

    this.barrageTimer -= dt;
    if (this.barrageTimer <= 0) {
      this.barrageTimer = this.phase === 2 ? 3.8 : 6.0;
      const count = this.phase === 2 ? 2 : 1;
      let launched = 0;
      for (const t of this.telegraphs) {
        if (t.active) continue;
        t.active = true;
        t.timer = t.maxTime;
        t.pos = {
          x: clamp(player.position.x + (Math.random() - 0.5) * 4.5, -36, 36),
          y: 0.08,
          z: clamp(player.position.z + (Math.random() - 0.5) * 4.5, -36, 36),
        };
        t.mesh.position.set(t.pos.x, 0.08, t.pos.z);
        t.mesh.visible = true;
        launched++;
        if (launched >= count) break;
      }
      if (launched > 0) {
        this.attackAnimTimer = 0.7;
        audio.playEnemyWindup('heavy', dist);
      }
    }
  }

  public getSyncSnapshot(): CoopBossSyncState | null {
    if (!this.active) return null;
    return {
      active: this.active,
      worldId: this.worldId,
      position: { ...this.pos },
      yaw: this.yaw,
      hp: Math.ceil(this.hp),
      maxHp: this.maxHp,
      phase: this.phase,
      plates: this.armorPlates.map((p) => ({
        id: p.id,
        hp: Math.ceil(p.hp),
        maxHp: p.maxHp,
        destroyed: p.destroyed,
      })),
    };
  }

  public applySyncSnapshot(
    snap: CoopBossSyncState | null,
    audio: AudioEngine,
    vfx: VfxManager,
  ): void {
    if (!snap || !snap.active) {
      if (this.active) {
        this.active = false;
        this.mechRoot.visible = false;
        vfx.spawnExplosion({ x: this.pos.x, y: 1.5, z: this.pos.z }, 9);
        audio.playExplosion(4);
      }
      return;
    }

    if (!this.active || this.worldId !== snap.worldId) {
      this.spawnBoss(snap.position, 1.0, audio, snap.worldId);
    }

    this.maxHp = snap.maxHp;
    this.hp = snap.hp;
    if (this.phase === 1 && snap.phase === 2) {
      this.reactorMat.color.setHex(0xff2626);
      this.shieldRing.visible = true;
      audio.playBossRoar();
    }
    this.phase = snap.phase;
    this.pos = { ...snap.position };
    this.yaw = snap.yaw;

    for (const sp of snap.plates) {
      const local = this.armorPlates.find((p) => p.id === sp.id);
      if (local) {
        local.hp = sp.hp;
        local.maxHp = sp.maxHp;
        local.destroyed = sp.destroyed;
      }
    }
  }

  public updateRemoteDisplay(realDt: number): void {
    if (!this.active) return;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= realDt;
      if (this.hitFlashTimer <= 0) {
        for (const part of this.flashTargets) part.mesh.material = part.baseMat;
      }
    }
    this.mechRoot.position.lerp(
      new THREE.Vector3(this.pos.x, this.pos.y, this.pos.z),
      Math.min(1, realDt * 12),
    );
    this.mechRoot.rotation.y = this.yaw;
    this.mechRoot.visible = true;
    this.skinnedBoss?.mixer.update(realDt);
    this.shieldRing.rotation.z += realDt * 2.5;
    for (const plate of this.armorPlates) {
      const entry = this.plateMeshes.get(plate.id);
      if (!entry) continue;
      entry.mesh.visible = !plate.destroyed;
      if (!plate.destroyed) {
        const hpFrac = plate.hp / Math.max(1, plate.maxHp);
        entry.mat.opacity = 0.48 + Math.sin(performance.now() * 0.009) * 0.18;
        entry.mat.color.setHex(hpFrac < 0.4 ? 0xff2d2d : this.bossDef.emissiveHex);
      }
    }
  }

  public getHudState(): BossHudState {
    return {
      active: this.active,
      name: this.name,
      subtitle: this.subtitle,
      hp: Math.ceil(this.hp),
      maxHp: this.maxHp,
      phase: this.phase,
      armorPlates: this.armorPlates.map((p) => ({
        id: p.id,
        label: p.label,
        hp: Math.ceil(p.hp),
        maxHp: p.maxHp,
        destroyed: p.destroyed,
      })),
    };
  }

  public getRadarBlip(): RadarBlip | null {
    if (!this.active) return null;
    return {
      x: this.pos.x,
      z: this.pos.z,
      kind: 'boss',
      label: 'BOSS',
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.skinnedBoss?.mixer.stopAllAction();
    for (const entry of this.plateMeshes.values()) {
      entry.mesh.geometry.dispose();
      entry.mat.dispose();
      this.plateHolder.remove(entry.mesh);
    }
    this.plateMeshes.clear();
    this.flashTargets.length = 0;
    this.shieldRing.geometry.dispose();
    this.shieldRingMat.dispose();
    disposeObjectSafe(this.group);
    this.armorMat.dispose();
    this.darkMat.dispose();
    this.reactorMat.dispose();
    this.flashMat.dispose();
    for (const t of this.telegraphs) t.mat.dispose();
  }
}
