import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { RadarBlip, Vec3Tuple } from '../types/game';
import { dist3D, rayIntersectsAABB } from '../utils/MathUtils';
import {
  A_WALL_AMP_MULTIPLIER,
  advanceBossRaidGeneratorDestroyed,
  advanceBossRaidVaultBreached,
  createBountyContractSpec,
  createInitialBossRaidState,
  evaluateAWallSegment,
  getBossRaidHudCopy,
  type AWallBarrierDef,
  type BossRaidState,
  type BountyContractSpec,
} from '../utils/TacticalExpansionLogic';

interface BreachDoorEntity {
  id: string;
  colliderId: string;
  position: Vec3Tuple;
  isVaultDoor: boolean;
  group: THREE.Group;
  c4Light: THREE.Mesh;
  breached: boolean;
  armed: boolean;
  fuseSec: number;
}

interface ShieldGeneratorEntity {
  id: string;
  position: Vec3Tuple;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

interface ActiveBountyEntity {
  spec: BountyContractSpec;
  position: Vec3Tuple;
  remainingSec: number;
  targetEnemyId: string | null;
  group: THREE.Group;
  beaconRing: THREE.Mesh;
}

interface HomingMissileEntity {
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  targetId: string | null;
  age: number;
  damage: number;
  active: boolean;
}

interface RaidGunshipFlyby {
  group: THREE.Group;
  angle: number;
  active: boolean;
  beamTimer: number;
}

/**
 * 3D Arena Subsystem powering the Tactical Expansion Gameplay Features:
 * 1. Deployable One-Way Amped Energy A-Wall ([,] — blocks enemy bullets, +35% player amp)
 * 2. Breachable Reinforced Blast Doors (breach_door.glb) + C4 Charge Planting ([E] or [.])
 * 3. Dynamic Mid-Match Bounty Contracts (HVT Officer / Recon Uplink bounty_uplink.glb / Supply Cache)
 * 4. Structured 3-Phase Colossus Boss Raid (3x shield_generator.glb -> Vault Breach -> Colossus + Gunship)
 * 5. Curving 3D Homing Missile Projectiles (Hydra Lock-On Launcher)
 * 6. Arena Forge Custom Jump Pads
 */
export class TacticalExpansionManager {
  public readonly root = new THREE.Group();

  // 1. Deployable A-Wall
  private aWallDef: AWallBarrierDef | null = null;
  private aWallGroup: THREE.Group | null = null;
  private aWallRemainingSec = 0;
  private aWallCooldownSec = 0;

  // 2. Breachable Blast Doors & C4 Charges
  private breachDoors: BreachDoorEntity[] = [];
  public breachCharges = 3;

  // 3. Shield Generators (Boss Raid Phase 1 or Forge custom)
  private generators: ShieldGeneratorEntity[] = [];

  // 4. Boss Raid 3-Phase State & Telegraphed Hazards + Gunship Flyby
  private bossRaidActive = false;
  private bossRaidState: BossRaidState = createInitialBossRaidState(3);
  private gunship: RaidGunshipFlyby | null = null;
  private raidShockwaveMesh: THREE.Mesh;
  private raidShockwaveMat: THREE.MeshBasicMaterial;
  private raidShockwaveRadius = 0;
  private raidShockwaveActive = false;
  private raidShockwaveCooldown = 6.5;
  private raidShockwaveHitThisPulse = false;

  // 5. Dynamic Bounty Contracts
  private bounty: ActiveBountyEntity | null = null;
  private bountyCooldownSec = 10;
  private bountyIndex = 0;

  // 6. Curving 3D Homing Missiles
  private missiles: HomingMissileEntity[] = [];

  // 7. Arena Forge Jump Pads
  private customJumpPads: Vec3Tuple[] = [];
  private jumpPadCooldown = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = 'TacticalExpansionRoot';
    scene.add(this.root);

    this.raidShockwaveMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.raidShockwaveMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.0, 32),
      this.raidShockwaveMat,
    );
    this.raidShockwaveMesh.rotation.x = -Math.PI / 2;
    this.raidShockwaveMesh.position.y = 0.14;
    this.raidShockwaveMesh.visible = false;
    this.root.add(this.raidShockwaveMesh);
  }

  public reset(opts: {
    physics: PhysicsWorld;
    isBossRaid: boolean;
    isRange: boolean;
    customBreachDoors?: Vec3Tuple[];
    customGenerators?: Vec3Tuple[];
    customJumpPads?: Vec3Tuple[];
  }): void {
    this.clearAWall();
    this.clearBreachDoors(opts.physics);
    this.clearGenerators();
    this.clearBounty();
    this.clearMissiles();
    this.clearGunship();

    this.aWallCooldownSec = 0;
    this.breachCharges = opts.isBossRaid ? 4 : 3;
    this.bossRaidActive = opts.isBossRaid;
    this.bossRaidState = createInitialBossRaidState(3);
    this.bountyCooldownSec = opts.isRange ? 9999 : 12;
    this.bountyIndex = 0;
    this.customJumpPads = opts.customJumpPads ? [...opts.customJumpPads] : [];
    this.jumpPadCooldown = 0;
    this.raidShockwaveActive = false;
    this.raidShockwaveMesh.visible = false;
    this.raidShockwaveCooldown = 6.0;

    if (opts.isRange) return;

    // Spawn Breach Doors (custom Forge doors, Boss Raid Vault door, or standard tactical flank doors)
    if (opts.customBreachDoors && opts.customBreachDoors.length > 0) {
      opts.customBreachDoors.forEach((pos, idx) => {
        this.spawnBreachDoor(`breach_custom_${idx}`, pos, false, opts.physics);
      });
    } else if (opts.isBossRaid) {
      this.spawnBreachDoor('raid_vault_door', { x: 0, y: 0, z: -13.5 }, true, opts.physics);
      this.spawnBreachDoor('raid_flank_w', { x: -14.5, y: 0, z: 4 }, false, opts.physics);
    } else {
      this.spawnBreachDoor('breach_flank_w', { x: -14.5, y: 0, z: 2.5 }, false, opts.physics);
      this.spawnBreachDoor('breach_flank_e', { x: 14.5, y: 0, z: 2.5 }, false, opts.physics);
    }

    // Spawn Shield Generators for Boss Raid Phase 1 or Custom Forge Arena
    if (opts.isBossRaid) {
      const genCoords: Vec3Tuple[] = [
        { x: -16, y: 0, z: -6 },
        { x: 16, y: 0, z: -6 },
        { x: 0, y: 0, z: 4 },
      ];
      genCoords.forEach((pos, idx) => {
        this.spawnShieldGenerator(`raid_gen_${idx + 1}`, pos);
      });
    } else if (opts.customGenerators && opts.customGenerators.length > 0) {
      opts.customGenerators.forEach((pos, idx) => {
        this.spawnShieldGenerator(`forge_gen_${idx + 1}`, pos);
      });
    }
  }

  // =========================================================================
  // 1. AMPED ENERGY A-WALL
  // =========================================================================

  public deployAWall(
    playerPos: Vec3Tuple,
    playerYaw: number,
    audio: AudioEngine,
  ): { deployed: boolean; notice: string } {
    if (this.aWallCooldownSec > 0) {
      return {
        deployed: false,
        notice: `A-WALL RECHARGING (${this.aWallCooldownSec.toFixed(1)}s)`,
      };
    }
    this.clearAWall();
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const cx = playerPos.x + fwdX * 2.4;
    const cy = playerPos.y;
    const cz = playerPos.z + fwdZ * 2.4;

    this.aWallDef = {
      centerX: cx,
      centerY: cy,
      centerZ: cz,
      normalX: fwdX,
      normalZ: fwdZ,
      halfWidth: 2.1,
      height: 2.45,
      hp: 380,
      maxHp: 380,
    };
    this.aWallRemainingSec = 16;
    this.aWallCooldownSec = 20;

    const g = new THREE.Group();
    g.position.set(cx, cy, cz);
    g.rotation.y = playerYaw;

    const shieldTex = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.decalShieldRing, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    const fieldMat = new THREE.MeshBasicMaterial({
      map: shieldTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const field = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.35), fieldMat);
    field.position.y = 1.22;
    g.add(field);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.8,
    });
    const baseBar = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.16, 0.28), frameMat);
    baseBar.position.y = 0.08;
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.22), frameMat);
    postL.position.set(-2.1, 1.2, 0);
    const postR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.22), frameMat);
    postR.position.set(2.1, 1.2, 0);
    g.add(baseBar, postL, postR);

    this.aWallGroup = g;
    this.root.add(g);
    audio.playShieldBlock();
    return {
      deployed: true,
      notice: 'AMPED A-WALL DEPLOYED · OUTGOING SHOTS +35% DMG · BLOCKS ENEMY FIRE',
    };
  }

  public evaluatePlayerShotAmp(
    origin: Vec3Tuple,
    end: Vec3Tuple,
  ): { amped: boolean; mult: number } {
    const res = evaluateAWallSegment(this.aWallDef, origin, end);
    if (res.crossed && res.outgoing) {
      return { amped: true, mult: A_WALL_AMP_MULTIPLIER };
    }
    return { amped: false, mult: 1.0 };
  }

  public tryBlockEnemyShotWithAWall(
    attackerPos: Vec3Tuple,
    playerPos: Vec3Tuple,
    damage: number,
    audio: AudioEngine,
  ): boolean {
    const res = evaluateAWallSegment(this.aWallDef, attackerPos, playerPos);
    if (res.crossed && !res.outgoing && this.aWallDef) {
      this.aWallDef.hp = Math.max(0, this.aWallDef.hp - damage);
      audio.playShieldBlock();
      if (this.aWallDef.hp <= 0) {
        this.clearAWall();
      }
      return true;
    }
    return false;
  }

  private clearAWall(): void {
    if (this.aWallGroup) {
      this.aWallGroup.userData.disposed = true;
      disposeObjectSafe(this.aWallGroup);
      this.root.remove(this.aWallGroup);
      this.aWallGroup = null;
    }
    this.aWallDef = null;
    this.aWallRemainingSec = 0;
  }

  // =========================================================================
  // 2. BREACHABLE BLAST DOORS & C4 BREACHING CHARGES
  // =========================================================================

  private spawnBreachDoor(
    id: string,
    pos: Vec3Tuple,
    isVaultDoor: boolean,
    physics: PhysicsWorld,
  ): void {
    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);

    const w = isVaultDoor ? 4.4 : 2.8;
    const h = isVaultDoor ? 3.8 : 2.9;

    const fallback = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.45),
      new THREE.MeshStandardMaterial({
        color: isVaultDoor ? 0x334155 : 0x475569,
        roughness: 0.42,
        metalness: 0.78,
      }),
    );
    fallback.position.y = h * 0.5;
    g.add(fallback);

    // Mount real CC0 Reinforced Breach Door GLB
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.breachDoor, {
        targetMaxDim: Math.max(w, h),
        groundBottom: true,
      })
      .then((model) => {
        if (g.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        g.add(model);
        fallback.visible = false;
      })
      .catch(() => {});

    // C4 charge beacon indicator on door center
    const c4Light = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.22, 0.54),
      new THREE.MeshBasicMaterial({ color: isVaultDoor ? 0xf59e0b : 0x38bdf8 }),
    );
    c4Light.position.set(0, 1.45, 0);
    g.add(c4Light);

    const colliderId = `col_${id}`;
    physics.addBoxCollider({
      id: colliderId,
      center: { x: pos.x, y: h * 0.5, z: pos.z },
      halfExtents: { x: w * 0.5, y: h * 0.5, z: 0.35 },
      tag: 'wall',
    });

    this.root.add(g);
    this.breachDoors.push({
      id,
      colliderId,
      position: { ...pos },
      isVaultDoor,
      group: g,
      c4Light,
      breached: false,
      armed: false,
      fuseSec: 2.0,
    });
  }

  public findNearestBreachDoor(playerPos: Vec3Tuple, maxDist = 4.6): BreachDoorEntity | null {
    let best: BreachDoorEntity | null = null;
    let bestDist = maxDist;
    for (const d of this.breachDoors) {
      if (d.breached || d.armed) continue;
      if (d.isVaultDoor && this.bossRaidActive && this.bossRaidState.phase < 2) continue;
      const dist = dist3D(playerPos, d.position);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  public tryPlantBreachC4(
    playerPos: Vec3Tuple,
    audio: AudioEngine,
  ): { planted: boolean; notice: string } {
    const door = this.findNearestBreachDoor(playerPos, 5.2);
    if (!door) {
      return { planted: false, notice: 'Approach a Reinforced Breach Door to plant C4.' };
    }
    if (this.breachCharges <= 0 && !door.isVaultDoor) {
      return { planted: false, notice: 'No C4 Breach Charges remaining!' };
    }
    if (!door.isVaultDoor) {
      this.breachCharges = Math.max(0, this.breachCharges - 1);
    }
    door.armed = true;
    door.fuseSec = 2.0;
    audio.playDefuseBeep();
    audio.playVoiceCallout('voFireInTheHole');
    return {
      planted: true,
      notice: door.isVaultDoor
        ? 'VAULT C4 ARMED — STAND BACK! DETONATING IN 2.0s'
        : 'BREACH C4 PLANTED — STAND CLEAR! (2.0s)',
    };
  }

  private clearBreachDoors(physics: PhysicsWorld): void {
    for (const d of this.breachDoors) {
      physics.removeBoxCollider(d.colliderId);
      d.group.userData.disposed = true;
      disposeObjectSafe(d.group);
      this.root.remove(d.group);
    }
    this.breachDoors = [];
  }

  // =========================================================================
  // 3. BOSS RAID SHIELD GENERATORS & 3-PHASE RAID PROGRESSION
  // =========================================================================

  private spawnShieldGenerator(id: string, pos: Vec3Tuple): void {
    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);

    const fallback = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.9, 2.2, 10),
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.35,
        metalness: 0.78,
      }),
    );
    fallback.position.y = 1.1;
    g.add(fallback);

    const coreMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    coreMesh.position.y = 2.6;
    g.add(coreMesh);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.38, 20),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    // Mount real CC0 Sci-Fi Shield Generator GLB
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.shieldGenerator, {
        targetMaxDim: 2.6,
        groundBottom: true,
      })
      .then((model) => {
        if (g.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        g.add(model);
        fallback.visible = false;
      })
      .catch(() => {});

    this.root.add(g);
    this.generators.push({
      id,
      position: { ...pos },
      group: g,
      coreMesh,
      hp: 260,
      maxHp: 260,
      destroyed: false,
    });
  }

  public raycastGenerators(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ): { id: string; distance: number; point: Vec3Tuple } | null {
    let best: { id: string; distance: number; point: Vec3Tuple } | null = null;
    let bestDist = maxDist;
    for (const gen of this.generators) {
      if (gen.destroyed) continue;
      const d = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        gen.position.x - 1.1,
        gen.position.y,
        gen.position.z - 1.1,
        gen.position.x + 1.1,
        gen.position.y + 3.2,
        gen.position.z + 1.1,
        bestDist,
      );
      if (d >= 0 && d < bestDist) {
        bestDist = d;
        best = {
          id: gen.id,
          distance: d,
          point: {
            x: origin.x + dir.x * d,
            y: origin.y + dir.y * d,
            z: origin.z + dir.z * d,
          },
        };
      }
    }
    return best;
  }

  public damageGenerator(
    id: string,
    damage: number,
    audio: AudioEngine,
  ): { destroyed: boolean; position: Vec3Tuple; phaseAdvancedTo2: boolean } | null {
    const gen = this.generators.find((g) => g.id === id && !g.destroyed);
    if (!gen) return null;
    gen.hp -= damage;
    if (gen.hp <= 0) {
      gen.destroyed = true;
      gen.group.visible = false;
      audio.playBreachBlast();
      let phaseAdvancedTo2 = false;
      if (this.bossRaidActive) {
        const prevPhase = this.bossRaidState.phase;
        this.bossRaidState = advanceBossRaidGeneratorDestroyed(this.bossRaidState);
        phaseAdvancedTo2 = prevPhase === 1 && this.bossRaidState.phase === 2;
        if (phaseAdvancedTo2) {
          audio.playVoiceCallout('voObjectiveAchieved', true);
        } else {
          audio.playVoiceCallout('voTargetDestroyed');
        }
      }
      return { destroyed: true, position: { ...gen.position }, phaseAdvancedTo2 };
    }
    return { destroyed: false, position: { ...gen.position }, phaseAdvancedTo2: false };
  }

  public damageGeneratorsInRadius(
    center: Vec3Tuple,
    radius: number,
    damage: number,
    audio: AudioEngine,
  ): { destroyedPositions: Vec3Tuple[]; phaseAdvancedTo2: boolean } {
    const destroyedPositions: Vec3Tuple[] = [];
    let phaseAdvancedTo2 = false;
    for (const gen of this.generators) {
      if (gen.destroyed) continue;
      if (dist3D(center, gen.position) <= radius + 1.2) {
        const res = this.damageGenerator(gen.id, damage, audio);
        if (res?.destroyed) {
          destroyedPositions.push(res.position);
          if (res.phaseAdvancedTo2) phaseAdvancedTo2 = true;
        }
      }
    }
    return { destroyedPositions, phaseAdvancedTo2 };
  }

  private clearGenerators(): void {
    for (const g of this.generators) {
      g.group.userData.disposed = true;
      disposeObjectSafe(g.group);
      this.root.remove(g.group);
    }
    this.generators = [];
  }

  public isBossRaidActive(): boolean {
    return this.bossRaidActive;
  }

  public getBossRaidPhase(): 1 | 2 | 3 {
    return this.bossRaidState.phase;
  }

  private spawnRaidGunship(audio: AudioEngine): void {
    this.clearGunship();
    const g = new THREE.Group();
    const fallback = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 1.4, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.78 }),
    );
    g.add(fallback);
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.dropshipGunship, {
        targetMaxDim: 8.4,
        groundBottom: false,
      })
      .then((model) => {
        if (g.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        g.add(model);
        fallback.visible = false;
      })
      .catch(() => {});
    g.position.set(22, 16, -22);
    this.root.add(g);
    this.gunship = { group: g, angle: 0, active: true, beamTimer: 0 };
    audio.playJetFlyby();
  }

  private clearGunship(): void {
    if (this.gunship) {
      this.gunship.group.userData.disposed = true;
      disposeObjectSafe(this.gunship.group);
      this.root.remove(this.gunship.group);
      this.gunship = null;
    }
  }

  // =========================================================================
  // 4. DYNAMIC IN-MATCH BOUNTY CONTRACTS
  // =========================================================================

  private spawnNextBounty(
    pickHvtEnemy: () => { id: string; position: Vec3Tuple } | null,
    audio: AudioEngine,
  ): string | null {
    this.clearBounty();
    const spec = createBountyContractSpec(this.bountyIndex++);
    let pos: Vec3Tuple = { x: (Math.random() - 0.5) * 28, y: 0, z: (Math.random() - 0.5) * 24 };
    let targetEnemyId: string | null = null;

    if (spec.kind === 'hvt') {
      const target = pickHvtEnemy();
      if (!target) return null;
      targetEnemyId = target.id;
      pos = { ...target.position };
    }

    const g = new THREE.Group();
    g.position.set(pos.x, pos.y, pos.z);

    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 22),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.06;
    g.add(beaconRing);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.14, 7.5, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pillar.position.y = 3.8;
    g.add(pillar);

    if (spec.kind === 'uplink' || spec.kind === 'cache') {
      const assetUrl =
        spec.kind === 'uplink'
          ? ASSET_MANIFEST.props.bountyUplink
          : ASSET_MANIFEST.props.supplyCrate;
      void assetManager
        .instantiateStatic(assetUrl, {
          targetMaxDim: 1.65,
          groundBottom: true,
        })
        .then((model) => {
          if (g.userData.disposed) {
            disposeObjectSafe(model);
            return;
          }
          g.add(model);
        })
        .catch(() => {});
    }

    this.root.add(g);
    this.bounty = {
      spec,
      position: pos,
      remainingSec: spec.durationSec,
      targetEnemyId,
      group: g,
      beaconRing,
    };
    audio.playRadioCallout();
    return `BOUNTY CONTRACT: ${spec.title} (+$${spec.rewardCredits} CR)`;
  }

  public onEnemyKilled(enemyId: string): BountyContractSpec | null {
    if (!this.bounty || this.bounty.spec.kind !== 'hvt') return null;
    if (this.bounty.targetEnemyId !== enemyId) return null;
    const completed = this.bounty.spec;
    this.clearBounty();
    this.bountyCooldownSec = 26;
    return completed;
  }

  public tryInteractBounty(playerPos: Vec3Tuple): BountyContractSpec | null {
    if (!this.bounty || this.bounty.spec.kind === 'hvt') return null;
    if (dist3D(playerPos, this.bounty.position) <= 3.6) {
      const completed = this.bounty.spec;
      this.clearBounty();
      this.bountyCooldownSec = 26;
      return completed;
    }
    return null;
  }

  public isNearInteractableBounty(playerPos: Vec3Tuple): string | null {
    if (!this.bounty || this.bounty.spec.kind === 'hvt') return null;
    if (dist3D(playerPos, this.bounty.position) <= 3.8) {
      return this.bounty.spec.kind === 'uplink'
        ? '[E] SECURE RECON UPLINK BOUNTY'
        : '[E] INTERCEPT SUPPLY CACHE BOUNTY';
    }
    return null;
  }

  private clearBounty(): void {
    if (this.bounty) {
      this.bounty.group.userData.disposed = true;
      disposeObjectSafe(this.bounty.group);
      this.root.remove(this.bounty.group);
      this.bounty = null;
    }
  }

  // =========================================================================
  // 5. CURVING 3D HOMING MISSILES
  // =========================================================================

  public launchHomingMissile(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    targetId: string | null,
    damage: number,
  ): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 0.65, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.78 }),
    );
    body.rotation.x = Math.PI / 2;
    const warhead = new THREE.Mesh(
      new THREE.ConeGeometry(0.065, 0.18, 8),
      new THREE.MeshBasicMaterial({ color: 0xf97316 }),
    );
    warhead.rotation.x = Math.PI / 2;
    warhead.position.z = 0.4;
    const flare = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xfde047 }),
    );
    flare.position.z = -0.35;
    g.add(body, warhead, flare);

    const pos = new THREE.Vector3(origin.x, origin.y, origin.z);
    const vel = new THREE.Vector3(dir.x, dir.y, dir.z).normalize().multiplyScalar(28);
    g.position.copy(pos);
    g.lookAt(pos.clone().add(vel));
    this.root.add(g);

    this.missiles.push({
      mesh: g,
      position: pos,
      velocity: vel,
      targetId,
      age: 0,
      damage,
      active: true,
    });
  }

  private clearMissiles(): void {
    for (const m of this.missiles) {
      disposeObjectSafe(m.mesh);
      this.root.remove(m.mesh);
    }
    this.missiles = [];
  }

  // =========================================================================
  // FRAME UPDATE
  // =========================================================================

  public update(opts: {
    dt: number;
    playerPos: Vec3Tuple;
    physics: PhysicsWorld;
    audio: AudioEngine;
    getTargetPosById: (id: string) => Vec3Tuple | null;
    pickHvtEnemy: () => { id: string; position: Vec3Tuple } | null;
    bossActivePos: Vec3Tuple | null;
    onBreachDetonated: (pos: Vec3Tuple, isVaultDoor: boolean) => void;
    onVaultBreachedStartBoss: () => void;
    onMissileDetonate: (pos: Vec3Tuple, damage: number) => void;
    onRaidShockwaveHitPlayer: (origin: Vec3Tuple, damage: number) => void;
    onJumpPadLaunch: () => void;
    onNotice: (text: string) => void;
  }): void {
    const { dt, playerPos, physics, audio } = opts;

    // 1. A-Wall lifetime & cooldown
    if (this.aWallCooldownSec > 0) {
      this.aWallCooldownSec = Math.max(0, this.aWallCooldownSec - dt);
    }
    if (this.aWallRemainingSec > 0) {
      this.aWallRemainingSec -= dt;
      if (this.aWallRemainingSec <= 0) {
        this.clearAWall();
      }
    }

    // 2. Armed Breach Doors C4 countdown
    for (const d of this.breachDoors) {
      if (d.breached) continue;
      if (d.armed) {
        d.fuseSec -= dt;
        const blink = Math.sin(d.fuseSec * 22) > 0;
        (d.c4Light.material as THREE.MeshBasicMaterial).color.setHex(blink ? 0xef4444 : 0xfde047);
        if (d.fuseSec <= 0) {
          d.breached = true;
          d.armed = false;
          d.group.visible = false;
          physics.removeBoxCollider(d.colliderId);
          audio.playBreachBlast();
          opts.onBreachDetonated(d.position, d.isVaultDoor);
          if (d.isVaultDoor && this.bossRaidActive && this.bossRaidState.phase === 2) {
            this.bossRaidState = advanceBossRaidVaultBreached(this.bossRaidState);
            this.spawnRaidGunship(audio);
            audio.playVoiceCallout('voFinalRound', true);
            opts.onVaultBreachedStartBoss();
          }
        }
      }
    }

    // 3. Spin Shield Generator Cores
    for (const gen of this.generators) {
      if (gen.destroyed) continue;
      gen.coreMesh.rotation.y += dt * 2.2;
      gen.coreMesh.position.y = 2.6 + Math.sin(performance.now() * 0.004) * 0.16;
    }

    // 4. Boss Raid Phase 3 Gunship Orbit & Telegraphed Shockwave Slam
    if (this.bossRaidActive && this.bossRaidState.phase === 3) {
      if (this.gunship?.active) {
        this.gunship.angle += dt * 0.45;
        const r = 24;
        const gx = Math.cos(this.gunship.angle) * r;
        const gz = Math.sin(this.gunship.angle) * r;
        this.gunship.group.position.set(gx, 16.5 + Math.sin(this.gunship.angle * 2) * 1.4, gz);
        this.gunship.group.lookAt(0, 12, 0);
      }
      if (opts.bossActivePos) {
        if (!this.raidShockwaveActive) {
          this.raidShockwaveCooldown -= dt;
          if (this.raidShockwaveCooldown <= 0) {
            this.raidShockwaveActive = true;
            this.raidShockwaveRadius = 1.2;
            this.raidShockwaveHitThisPulse = false;
            this.raidShockwaveMesh.position.set(opts.bossActivePos.x, 0.16, opts.bossActivePos.z);
            this.raidShockwaveMesh.visible = true;
            audio.playVoiceCallout('voLookOut');
          }
        } else {
          this.raidShockwaveRadius += dt * 13.5;
          this.raidShockwaveMesh.scale.setScalar(this.raidShockwaveRadius);
          this.raidShockwaveMat.opacity = Math.max(0, 1 - this.raidShockwaveRadius / 20);
          const distToRing = Math.abs(
            Math.hypot(
              playerPos.x - this.raidShockwaveMesh.position.x,
              playerPos.z - this.raidShockwaveMesh.position.z,
            ) - this.raidShockwaveRadius,
          );
          if (!this.raidShockwaveHitThisPulse && distToRing < 1.15 && playerPos.y < 1.25) {
            this.raidShockwaveHitThisPulse = true;
            opts.onRaidShockwaveHitPlayer(
              {
                x: this.raidShockwaveMesh.position.x,
                y: 0.5,
                z: this.raidShockwaveMesh.position.z,
              },
              22,
            );
          }
          if (this.raidShockwaveRadius >= 20) {
            this.raidShockwaveActive = false;
            this.raidShockwaveMesh.visible = false;
            this.raidShockwaveCooldown = 7.5;
          }
        }
      }
    }

    // 5. Dynamic Bounty Contracts
    if (this.bounty) {
      this.bounty.remainingSec -= dt;
      this.bounty.beaconRing.rotation.z += dt * 1.8;
      if (this.bounty.spec.kind === 'hvt' && this.bounty.targetEnemyId) {
        const livePos = opts.getTargetPosById(this.bounty.targetEnemyId);
        if (livePos) {
          this.bounty.position = { ...livePos };
          this.bounty.group.position.set(livePos.x, livePos.y, livePos.z);
        }
      }
      if (this.bounty.remainingSec <= 0) {
        this.clearBounty();
        this.bountyCooldownSec = 22;
        opts.onNotice('BOUNTY CONTRACT EXPIRED — STANDBY FOR NEXT TARGET');
      }
    } else if (!this.bossRaidActive) {
      this.bountyCooldownSec -= dt;
      if (this.bountyCooldownSec <= 0) {
        const msg = this.spawnNextBounty(opts.pickHvtEnemy, audio);
        if (msg) {
          opts.onNotice(msg);
        } else {
          this.bountyCooldownSec = 6;
        }
      }
    }

    // 6. Curving 3D Homing Missiles
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      if (!m.active) continue;
      m.age += dt;
      let targetPos: Vec3Tuple | null = null;
      if (m.targetId) {
        const gen = this.generators.find((g) => g.id === m.targetId && !g.destroyed);
        targetPos = gen
          ? { x: gen.position.x, y: gen.position.y + 1.5, z: gen.position.z }
          : opts.getTargetPosById(m.targetId);
      }
      if (targetPos) {
        const desired = new THREE.Vector3(
          targetPos.x - m.position.x,
          targetPos.y - m.position.y,
          targetPos.z - m.position.z,
        ).normalize();
        const currentDir = m.velocity.clone().normalize();
        currentDir.lerp(desired, Math.min(1, dt * 7.5)).normalize();
        m.velocity.copy(currentDir).multiplyScalar(32);
      }
      const stepDist = m.velocity.length() * dt;
      const stepDir = m.velocity.clone().normalize();
      const wallHit = physics.castWorldRay(
        { x: m.position.x, y: m.position.y, z: m.position.z },
        { x: stepDir.x, y: stepDir.y, z: stepDir.z },
        stepDist + 0.45,
      );
      m.position.addScaledVector(m.velocity, dt);
      m.mesh.position.copy(m.position);
      m.mesh.lookAt(m.position.clone().add(m.velocity));

      const closeToTarget =
        targetPos !== null &&
        dist3D({ x: m.position.x, y: m.position.y, z: m.position.z }, targetPos) < 1.45;
      if (wallHit || closeToTarget || m.age >= 4.5) {
        m.active = false;
        opts.onMissileDetonate({ x: m.position.x, y: m.position.y, z: m.position.z }, m.damage);
        disposeObjectSafe(m.mesh);
        this.root.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }

    // 7. Arena Forge Custom Jump Pads
    if (this.jumpPadCooldown > 0) this.jumpPadCooldown = Math.max(0, this.jumpPadCooldown - dt);
    if (this.jumpPadCooldown <= 0 && this.customJumpPads.length > 0) {
      for (const jp of this.customJumpPads) {
        if (Math.hypot(playerPos.x - jp.x, playerPos.z - jp.z) < 1.6 && playerPos.y < 1.2) {
          this.jumpPadCooldown = 0.85;
          opts.onJumpPadLaunch();
          break;
        }
      }
    }
  }

  public getHudState(playerPos: Vec3Tuple): {
    aWall: { active: boolean; ready: boolean; cooldownSec: number; hpPct: number };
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
    breachCharges: number;
  } {
    const aWall = {
      active: Boolean(this.aWallDef && this.aWallDef.hp > 0),
      ready: this.aWallCooldownSec <= 0,
      cooldownSec: Number(this.aWallCooldownSec.toFixed(1)),
      hpPct: this.aWallDef ? Math.round((this.aWallDef.hp / this.aWallDef.maxHp) * 100) : 0,
    };

    const bounty = this.bounty
      ? {
          active: true,
          kind: this.bounty.spec.kind,
          title: this.bounty.spec.title,
          remainingSec: Math.max(0, Math.ceil(this.bounty.remainingSec)),
          rewardCredits: this.bounty.spec.rewardCredits,
          distanceMeters: Math.round(dist3D(playerPos, this.bounty.position)),
        }
      : undefined;

    const copy = getBossRaidHudCopy(this.bossRaidState);
    const bossRaid = this.bossRaidActive
      ? {
          active: true,
          phase: this.bossRaidState.phase,
          generatorsDestroyed: this.bossRaidState.generatorsDestroyed,
          generatorsTotal: this.bossRaidState.generatorsTotal,
          vaultBreached: this.bossRaidState.vaultBreached,
          phaseTitle: copy.phaseTitle,
          objectiveText: copy.objectiveText,
        }
      : undefined;

    return { aWall, bounty, bossRaid, breachCharges: this.breachCharges };
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    if (this.aWallDef) {
      blips.push({
        x: this.aWallDef.centerX,
        z: this.aWallDef.centerZ,
        kind: 'a_wall',
        label: 'A-W',
      });
    }
    if (this.bounty) {
      blips.push({
        x: this.bounty.position.x,
        z: this.bounty.position.z,
        kind: 'bounty',
        label: 'HVT',
      });
    }
    for (const g of this.generators) {
      if (!g.destroyed) {
        blips.push({ x: g.position.x, z: g.position.z, kind: 'generator', label: 'GEN' });
      }
    }
    for (const d of this.breachDoors) {
      if (!d.breached) {
        blips.push({
          x: d.position.x,
          z: d.position.z,
          kind: 'breach_door',
          label: d.isVaultDoor ? 'VLT' : 'C4',
        });
      }
    }
    return blips;
  }

  public getLockableGeneratorTargets(): Array<{ id: string; label: string; position: Vec3Tuple }> {
    return this.generators
      .filter((g) => !g.destroyed)
      .map((g, i) => ({
        id: g.id,
        label: `SHIELD GEN #${i + 1}`,
        position: { x: g.position.x, y: g.position.y + 1.6, z: g.position.z },
      }));
  }

  public dispose(): void {
    this.clearAWall();
    this.clearGenerators();
    this.clearBounty();
    this.clearMissiles();
    this.clearGunship();
    this.raidShockwaveMesh.geometry.dispose();
    this.raidShockwaveMat.dispose();
  }
}
