import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type {
  ActivePingHudState,
  BoxColliderDef,
  DayCycleHudState,
  FpvDroneHudState,
  GrappleHudState,
  OverclockElement,
  RadarBlip,
  StormZoneHudState,
  Vec3Tuple,
} from '../types/game';
import { clamp, rayIntersectsAABB } from '../utils/MathUtils';
import {
  buildDayCycleHud,
  createInitialFpvDroneState,
  createInitialStormZone,
  evaluateDayNightCycle,
  findGrappleAnchor,
  FPV_DRONE_BLAST_DAMAGE,
  FPV_DRONE_BLAST_RADIUS,
  FPV_DRONE_COOLDOWN_SEC,
  FPV_DRONE_MAX_BATTERY_SEC,
  FPV_DRONE_TAG_RADIUS,
  getStormDamagePerSec,
  GRAPPLE_COOLDOWN_SEC,
  isPlayerInDarkPocket,
  isPointOutsideStorm,
  launchFpvDrone,
  rollTieredLootWeapon,
  stepFpvDrone,
  stepGrapplePull,
  stepStormZone,
  type ArenaLightNode,
  type FpvDronePureState,
  type LootTier,
  type StormZonePureState,
  type TacticalPingEntry,
} from '../utils/NextWaveLogic';

interface FloodlightEntity extends ArenaLightNode {
  group: THREE.Group;
  lampMesh: THREE.Mesh;
  lampMat: THREE.MeshStandardMaterial;
  poolMesh: THREE.Mesh;
}

interface LootCrateEntity {
  id: string;
  tier: LootTier;
  position: Vec3Tuple;
  group: THREE.Group;
  opened: boolean;
}

interface ActivePingVisual {
  entry: TacticalPingEntry;
  group: THREE.Group;
  diamond: THREE.Mesh;
}

const _projVec = new THREE.Vector3();
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
const _droneEuler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Modular 3D arena subsystem encapsulating:
 * - Tactical Grapple Hook tether & pull physics
 * - Flyable FPV Recon / Explosive Micro-Drone quadcopter
 * - In-Match Weapon Overclock Bench ("Pack-a-Punch")
 * - Shrinking 3D Plasma Storm Zone & Tiered Loot Crates ("Last Operative Standing")
 * - 3D Tactical Ping Beacons (singleplayer + WebSocket multiplayer relay)
 * - Shootable Arena Floodlight Towers & Dynamic Day-to-Night Cycle
 */
export class NextWaveArenaManager {
  public readonly root = new THREE.Group();

  // Grapple Hook state & 3D tether
  private grappleActive = false;
  private grappleAnchor: Vec3Tuple | null = null;
  private grappleCooldownSec = 0;
  private grappleElapsed = 0;
  private readonly grappleBeam: THREE.Mesh;
  private readonly grappleAnchorOrb: THREE.Mesh;

  // FPV Drone state & 3D quadcopter
  private droneState: FpvDronePureState = createInitialFpvDroneState();
  private readonly droneGroup: THREE.Group;
  private readonly droneRotors: THREE.Mesh[] = [];
  private droneTaggedIds = new Set<string>();

  // Overclock Bench
  public readonly benchPosition: Vec3Tuple = { x: -13.5, y: 0, z: 16.5 };
  private readonly benchGroup: THREE.Group;
  private readonly benchCrystal: THREE.Mesh;

  // Storm Zone ("Last Operative Standing")
  private stormEnabled = false;
  private stormState: StormZonePureState = createInitialStormZone(0, 0);
  private readonly stormCylinder: THREE.Mesh;
  private readonly stormMat: THREE.MeshBasicMaterial;
  private readonly lootCrates: LootCrateEntity[] = [];

  // 3D Tactical Pings
  private readonly activePings: ActivePingVisual[] = [];
  private pingSeq = 0;

  // Shootable Floodlights & Day-Night Cycle
  private readonly floodlights: FloodlightEntity[] = [];
  private cycleElapsedSec = 0;
  private lastDayCycleHud: DayCycleHudState = {
    timeLabel: '16:30',
    phaseLabel: 'DAY',
    darkness: 0,
    lightsIntact: 6,
    lightsTotal: 6,
    inDarkPocket: false,
  };

  constructor(scene: THREE.Scene) {
    this.root.name = 'NextWaveArenaRoot';
    scene.add(this.root);

    // 1. Grapple Hook beam & anchor orb
    this.grappleBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 1, 6),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
      }),
    );
    this.grappleBeam.visible = false;
    this.grappleBeam.frustumCulled = false;
    this.root.add(this.grappleBeam);

    this.grappleAnchorOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc }),
    );
    this.grappleAnchorOrb.visible = false;
    this.root.add(this.grappleAnchorOrb);

    // 2. Composite FPV Quadcopter Drone
    this.droneGroup = this.buildCompositeDrone();
    this.droneGroup.visible = false;
    this.root.add(this.droneGroup);

    // 3. Composite Weapon Overclock Bench
    const benchBuilt = this.buildOverclockBench();
    this.benchGroup = benchBuilt.group;
    this.benchCrystal = benchBuilt.crystal;
    this.benchGroup.position.set(this.benchPosition.x, 0, this.benchPosition.z);
    this.root.add(this.benchGroup);

    // 4. Shrinking Plasma Storm Cylinder (open-ended, double-sided, depthWrite: false)
    this.stormMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.stormCylinder = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 46, 48, 1, true),
      this.stormMat,
    );
    this.stormCylinder.position.set(0, 23, 0);
    this.stormCylinder.visible = false;
    this.stormCylinder.renderOrder = 5;
    this.root.add(this.stormCylinder);

    // 5. Shootable Perimeter Floodlight Towers
    this.buildFloodlights();
  }

  private buildCompositeDrone(): THREE.Group {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.35,
      metalness: 0.75,
    });
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.55,
      metalness: 0.45,
    });
    const rotorMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const camMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
    const chargeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    const fallback = new THREE.Group();
    // Central armored chassis (lightweight fallback while GLB loads)
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.38), frameMat);
    fallback.add(body);

    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), camMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.01, -0.21);
    fallback.add(lens);

    const payload = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), chargeMat);
    payload.position.set(0, -0.08, 0);
    fallback.add(payload);

    const armOffsets: Array<[number, number]> = [
      [-0.24, -0.24],
      [0.24, -0.24],
      [-0.24, 0.24],
      [0.24, 0.24],
    ];
    const armGeo = new THREE.BoxGeometry(0.34, 0.03, 0.05);
    const rotorGeo = new THREE.CircleGeometry(0.14, 10);
    for (const [ax, az] of armOffsets) {
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.set(ax * 0.55, 0.02, az * 0.55);
      arm.rotation.y = Math.atan2(ax, az);
      fallback.add(arm);

      const rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.rotation.x = -Math.PI / 2;
      rotor.position.set(ax, 0.06, az);
      g.add(rotor);
      this.droneRotors.push(rotor);
    }
    g.add(fallback);

    // Mount real CC0 FPV Drone GLB
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.gadgets.droneFpv, {
        targetMaxDim: 0.78,
        groundBottom: false,
      })
      .then((model) => {
        g.add(model);
        fallback.visible = false;
      })
      .catch(() => {});

    return g;
  }

  private buildOverclockBench(): { group: THREE.Group; crystal: THREE.Mesh } {
    const g = new THREE.Group();
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.7,
    });
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.72,
      metalness: 0.25,
    });
    const plasmaMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x9333ea,
      emissiveIntensity: 1.4,
      roughness: 0.15,
      metalness: 0.2,
    });

    const fallback = new THREE.Group();
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.28, 1.45), baseMat);
    plinth.position.set(0, 0.14, 0);
    fallback.add(plinth);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.88, 1.05), panelMat);
    deck.position.set(0, 0.72, 0);
    fallback.add(deck);

    const pylonGeo = new THREE.BoxGeometry(0.24, 1.5, 0.3);
    const pylonL = new THREE.Mesh(pylonGeo, baseMat);
    pylonL.position.set(-0.92, 1.05, 0);
    const pylonR = new THREE.Mesh(pylonGeo, baseMat);
    pylonR.position.set(0.92, 1.05, 0);
    fallback.add(pylonL, pylonR);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.2, 0.28), baseMat);
    arch.position.set(0, 1.88, 0);
    fallback.add(arch);
    g.add(fallback);

    // Mount real CC0 Overclock Workbench GLB
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.overclockBench, {
        targetMaxDim: 2.35,
        groundBottom: true,
      })
      .then((model) => {
        g.add(model);
        fallback.visible = false;
      })
      .catch(() => {});

    // Floating rotating plasma overclock core
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), plasmaMat);
    crystal.position.set(0, 1.58, 0);
    g.add(crystal);

    // Ground glow pad
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.65, 24),
      new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(0, 0.03, 0);
    g.add(pad);

    return { group: g, crystal };
  }

  private buildFloodlights(): void {
    const positions: Array<[number, number]> = [
      [-26, -24],
      [26, -24],
      [-28, 0],
      [28, 0],
      [-24, 24],
      [24, 24],
    ];
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.6,
      metalness: 0.7,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.75,
    });

    positions.forEach(([x, z], idx) => {
      const group = new THREE.Group();
      const fallbackTower = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.6, 8), housingMat);
      base.position.set(0, 0.3, 0);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 6.2, 8), poleMat);
      pole.position.set(0, 3.1, 0);
      const crossarm = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.22), housingMat);
      crossarm.position.set(0, 6.1, 0);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.52, 0.42), housingMat);
      housing.position.set(0, 5.9, 0.16);
      fallbackTower.add(base, pole, crossarm, housing);

      const lampMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfde68a,
        emissiveIntensity: 2.2,
        roughness: 0.12,
        metalness: 0.1,
      });
      const lampMesh = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.38, 0.14), lampMat);
      lampMesh.position.set(0, 5.9, 0.36);

      // Ground soft illumination pool disc (zero extra real-time shadow lights!)
      const poolMesh = new THREE.Mesh(
        new THREE.CircleGeometry(7.2, 20),
        new THREE.MeshBasicMaterial({
          color: 0xfef3c7,
          transparent: true,
          opacity: 0.08,
          depthWrite: false,
        }),
      );
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.set(0, 0.03, 0);

      group.add(fallbackTower, lampMesh, poolMesh);
      group.position.set(x, 0, z);
      group.lookAt(0, 0, 0);
      this.root.add(group);

      // Mount real CC0 Floodlight Tower GLB
      void assetManager
        .instantiateStatic(ASSET_MANIFEST.props.floodlightTower, {
          targetMaxDim: 6.4,
          groundBottom: true,
        })
        .then((model) => {
          group.add(model);
          fallbackTower.visible = false;
        })
        .catch(() => {});

      this.floodlights.push({
        id: `floodlight_${idx}`,
        position: { x, y: 5.9, z },
        intact: true,
        radius: 13.5,
        group,
        lampMesh,
        lampMat,
        poolMesh,
      });
    });
  }

  public reset(isLastStandingMode: boolean): void {
    // Grapple
    this.grappleActive = false;
    this.grappleAnchor = null;
    this.grappleCooldownSec = 0;
    this.grappleElapsed = 0;
    this.grappleBeam.visible = false;
    this.grappleAnchorOrb.visible = false;

    // Drone
    this.droneState = createInitialFpvDroneState();
    this.droneGroup.visible = false;
    this.droneTaggedIds.clear();

    // Pings
    for (const p of this.activePings) {
      this.root.remove(p.group);
      disposeObjectSafe(p.group);
    }
    this.activePings.length = 0;

    // Floodlights restored
    this.cycleElapsedSec = 0;
    for (const fl of this.floodlights) {
      fl.intact = true;
      fl.lampMat.emissive.setHex(0xfde68a);
      fl.lampMat.emissiveIntensity = 2.2;
      fl.lampMat.color.setHex(0xfef3c7);
      fl.poolMesh.visible = true;
    }

    // Storm Zone & Tiered Loot Crates
    this.stormEnabled = isLastStandingMode;
    this.stormState = createInitialStormZone(0, 0);
    this.stormCylinder.visible = isLastStandingMode;
    this.stormCylinder.scale.set(this.stormState.radius, 1, this.stormState.radius);
    this.clearLootCrates();
    if (isLastStandingMode) {
      this.spawnLootCrates();
    }
  }

  private spawnLootCrates(): void {
    const spots: Array<{ x: number; z: number; tier: LootTier }> = [
      { x: -10, z: 22, tier: 'rare' },
      { x: 10, z: 22, tier: 'rare' },
      { x: -18, z: -2, tier: 'epic' },
      { x: 18, z: -2, tier: 'epic' },
      { x: 0, z: -18, tier: 'legendary' },
      { x: 0, z: 4, tier: 'epic' },
    ];
    spots.forEach((spot, i) => {
      const accent =
        spot.tier === 'legendary' ? 0xf59e0b : spot.tier === 'epic' ? 0xa855f7 : 0x38bdf8;
      const g = new THREE.Group();
      const fallbackCrate = new THREE.Group();
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.65, 0.76),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          roughness: 0.45,
          metalness: 0.65,
        }),
      );
      box.position.y = 0.33;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(1.14, 0.14, 0.8),
        new THREE.MeshBasicMaterial({ color: accent }),
      );
      strip.position.y = 0.62;
      fallbackCrate.add(box, strip);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1.08, 18),
        new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;

      g.add(fallbackCrate, ring);
      g.position.set(spot.x, 0, spot.z);
      this.root.add(g);

      // Mount real CC0 Military Supply Crate GLB
      void assetManager
        .instantiateStatic(ASSET_MANIFEST.props.supplyCrate, {
          targetMaxDim: 1.25,
          groundBottom: true,
        })
        .then((model) => {
          if (g.userData.disposed) {
            disposeObjectSafe(model);
            return;
          }
          g.add(model);
          fallbackCrate.visible = false;
        })
        .catch(() => {});

      this.lootCrates.push({
        id: `loot_${i}`,
        tier: spot.tier,
        position: { x: spot.x, y: 0, z: spot.z },
        group: g,
        opened: false,
      });
    });
  }

  private clearLootCrates(): void {
    for (const c of this.lootCrates) {
      this.root.remove(c.group);
      disposeObjectSafe(c.group);
    }
    this.lootCrates.length = 0;
  }

  // ---- GRAPPLE HOOK ----
  public tryFireGrapple(
    eyeOrigin: Vec3Tuple,
    lookDir: Vec3Tuple,
    boxes: readonly BoxColliderDef[],
  ): { attached: boolean; reason?: string } {
    if (this.grappleActive) {
      this.cancelGrapple();
      return { attached: false };
    }
    if (this.grappleCooldownSec > 0) {
      return {
        attached: false,
        reason: `Grapple recharging (${this.grappleCooldownSec.toFixed(1)}s)`,
      };
    }
    const res = findGrappleAnchor(eyeOrigin, lookDir, boxes);
    if (!res.hit || !res.anchor) {
      return { attached: false, reason: 'Aim at a wall, crate, or rooftop within 32m to Grapple' };
    }
    this.grappleActive = true;
    this.grappleAnchor = res.anchor;
    this.grappleElapsed = 0;
    this.grappleAnchorOrb.position.set(res.anchor.x, res.anchor.y, res.anchor.z);
    this.grappleAnchorOrb.visible = true;
    this.grappleBeam.visible = true;
    return { attached: true };
  }

  public isGrappling(): boolean {
    return this.grappleActive;
  }

  public cancelGrapple(): void {
    if (this.grappleActive) {
      this.grappleCooldownSec = GRAPPLE_COOLDOWN_SEC;
    }
    this.grappleActive = false;
    this.grappleAnchor = null;
    this.grappleBeam.visible = false;
    this.grappleAnchorOrb.visible = false;
  }

  public stepActiveGrapple(
    playerPos: Vec3Tuple,
    dt: number,
  ): { nextPos: Vec3Tuple; finished: boolean } | null {
    if (!this.grappleActive || !this.grappleAnchor) return null;
    this.grappleElapsed += dt;
    const step = stepGrapplePull(playerPos, this.grappleAnchor, dt);

    // Update 3D tether beam from player chest to anchor
    _vStart.set(playerPos.x, playerPos.y + 1.15, playerPos.z);
    _vEnd.set(this.grappleAnchor.x, this.grappleAnchor.y, this.grappleAnchor.z);
    _vDir.subVectors(_vEnd, _vStart);
    const len = _vDir.length();
    if (len > 0.08) {
      _vMid.addVectors(_vStart, _vEnd).multiplyScalar(0.5);
      this.grappleBeam.position.copy(_vMid);
      this.grappleBeam.scale.set(1, len, 1);
      this.grappleBeam.quaternion.setFromUnitVectors(_upY, _vDir.normalize());
    }

    const finished = step.arrived || this.grappleElapsed >= 1.5;
    if (finished) {
      this.cancelGrapple();
    }
    return { nextPos: step.nextPos, finished };
  }

  public getGrappleHud(): GrappleHudState {
    return {
      active: this.grappleActive,
      ready: !this.grappleActive && this.grappleCooldownSec <= 0,
      cooldownSec: Number(this.grappleCooldownSec.toFixed(1)),
    };
  }

  // ---- FPV RECON / EXPLOSIVE DRONE ----
  public isDroneActive(): boolean {
    return this.droneState.active;
  }

  public toggleDrone(playerPos: Vec3Tuple, playerYaw: number): { active: boolean; notice: string } {
    if (this.droneState.active) {
      this.droneState = {
        ...this.droneState,
        active: false,
        cooldownSec: Math.max(4.0, this.droneState.cooldownSec),
      };
      this.droneGroup.visible = false;
      return { active: false, notice: 'FPV DRONE RECALLED' };
    }
    const launched = launchFpvDrone(this.droneState, playerPos, playerYaw);
    if (!launched.launched) {
      return {
        active: false,
        notice: `FPV DRONE RECHARGING (${this.droneState.cooldownSec.toFixed(0)}s)`,
      };
    }
    this.droneState = launched.next;
    this.droneTaggedIds.clear();
    this.droneGroup.visible = true;
    this.droneGroup.position.set(
      this.droneState.position.x,
      this.droneState.position.y,
      this.droneState.position.z,
    );
    return {
      active: true,
      notice: 'FPV DRONE LIVE · [WASD] FLY · [SPACE/C] ALT · [LMB] DETONATE',
    };
  }

  public detonateDrone(onBlast: (pos: Vec3Tuple, radius: number, damage: number) => void): boolean {
    if (!this.droneState.active) return false;
    const blastPos = { ...this.droneState.position };
    this.droneState = {
      ...this.droneState,
      active: false,
      batterySec: 0,
      cooldownSec: FPV_DRONE_COOLDOWN_SEC,
    };
    this.droneGroup.visible = false;
    onBlast(blastPos, FPV_DRONE_BLAST_RADIUS, FPV_DRONE_BLAST_DAMAGE);
    return true;
  }

  public applyDroneCamera(camera: THREE.PerspectiveCamera): void {
    if (!this.droneState.active) return;
    camera.position.set(
      this.droneState.position.x,
      this.droneState.position.y,
      this.droneState.position.z,
    );
    _droneEuler.set(this.droneState.pitch, this.droneState.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(_droneEuler);
  }

  public getDroneTaggedIds(): ReadonlySet<string> {
    return this.droneTaggedIds;
  }

  public getDroneHud(): FpvDroneHudState {
    return {
      active: this.droneState.active,
      ready: !this.droneState.active && this.droneState.cooldownSec <= 0,
      cooldownSec: Number(this.droneState.cooldownSec.toFixed(1)),
      batteryPct: Math.round((this.droneState.batterySec / FPV_DRONE_MAX_BATTERY_SEC) * 100),
      taggedCount: this.droneTaggedIds.size,
      altitude: Number(this.droneState.position.y.toFixed(1)),
    };
  }

  // ---- OVERCLOCK BENCH PROXIMITY ----
  public isPlayerNearOverclockBench(playerPos: Vec3Tuple): boolean {
    return (
      Math.hypot(playerPos.x - this.benchPosition.x, playerPos.z - this.benchPosition.z) <= 3.8
    );
  }

  // ---- 3D TACTICAL PINGS ----
  public addPing(
    position: Vec3Tuple,
    kind: 'hostile' | 'loot' | 'move',
    label: string,
    sender?: string,
  ): void {
    // Cap to 3 active beacons (remove oldest)
    while (this.activePings.length >= 3) {
      const oldest = this.activePings.shift();
      if (oldest) {
        this.root.remove(oldest.group);
        disposeObjectSafe(oldest.group);
      }
    }

    const colorHex = kind === 'hostile' ? 0xef4444 : kind === 'loot' ? 0xf59e0b : 0x38bdf8;
    const g = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.08, 9.0, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 4.5;

    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshBasicMaterial({ color: colorHex }),
    );
    diamond.position.y = 1.9;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.78, 18),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;

    g.add(beam, diamond, ring);
    g.position.set(position.x, Math.max(0, position.y), position.z);
    this.root.add(g);

    this.pingSeq++;
    this.activePings.push({
      entry: {
        id: `ping_${this.pingSeq}`,
        kind,
        label,
        position: { ...position },
        remainingSec: 12.0,
        sender,
      },
      group: g,
      diamond,
    });
  }

  public projectPingsToHud(
    camera: THREE.PerspectiveCamera,
    playerPos: Vec3Tuple,
  ): ActivePingHudState[] {
    const out: ActivePingHudState[] = [];
    for (const pv of this.activePings) {
      const p = pv.entry;
      _projVec.set(p.position.x, p.position.y + 1.85, p.position.z);
      _projVec.project(camera);
      const visible = _projVec.z >= -1 && _projVec.z <= 1;
      const screenX = clamp((_projVec.x * 0.5 + 0.5) * 100, 4, 96);
      const screenY = clamp((-_projVec.y * 0.5 + 0.5) * 100, 6, 92);
      const distance = Math.round(
        Math.hypot(p.position.x - playerPos.x, p.position.z - playerPos.z),
      );
      out.push({
        id: p.id,
        kind: p.kind,
        label: p.label,
        distance,
        screenX,
        screenY,
        visible,
        sender: p.sender,
      });
    }
    return out;
  }

  // ---- SHOOTABLE FLOODLIGHTS ----
  public raycastFloodlights(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ): { id: string; point: Vec3Tuple; distance: number } | null {
    let best: { id: string; point: Vec3Tuple; distance: number } | null = null;
    for (const fl of this.floodlights) {
      if (!fl.intact) continue;
      const d = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        fl.position.x - 0.95,
        fl.position.y - 0.55,
        fl.position.z - 0.95,
        fl.position.x + 0.95,
        fl.position.y + 0.55,
        fl.position.z + 0.95,
        best ? best.distance : maxDist,
      );
      if (d >= 0) {
        best = {
          id: fl.id,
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

  public shatterFloodlight(id: string): Vec3Tuple | null {
    const fl = this.floodlights.find((l) => l.id === id && l.intact);
    if (!fl) return null;
    fl.intact = false;
    fl.lampMat.emissive.setHex(0x000000);
    fl.lampMat.emissiveIntensity = 0;
    fl.lampMat.color.setHex(0x1e293b);
    fl.poolMesh.visible = false;
    return { ...fl.position };
  }

  // ---- FRAME UPDATE ----
  public update(
    dt: number,
    playerPos: Vec3Tuple,
    flashlightOn: boolean,
    droneInput: {
      forward: number;
      right: number;
      upDown: number;
      yawDelta: number;
      pitchDelta: number;
    },
    enemies: ReadonlyArray<{ id: string; position: Vec3Tuple; alive: boolean }>,
    interactJustPressed: boolean,
    onLootCrateOpened: (weaponId: string, tier: LootTier) => void,
    onStormDamageTick: (damage: number) => void,
  ): {
    dayCycleHud: DayCycleHudState;
    darkness: number;
    sunElevationRad: number;
    stormHud: StormZoneHudState | undefined;
    nearbyLootPrompt: string | null;
  } {
    // Grapple cooldown
    if (!this.grappleActive && this.grappleCooldownSec > 0) {
      this.grappleCooldownSec = Math.max(0, this.grappleCooldownSec - dt);
    }

    // Overclock bench crystal spin
    this.benchCrystal.rotation.y += dt * 1.65;
    this.benchCrystal.position.y = 1.46 + Math.sin(performance.now() * 0.003) * 0.08;

    // FPV Drone update & auto-tag
    const droneStep = stepFpvDrone(this.droneState, droneInput, dt);
    this.droneState = droneStep.next;
    if (this.droneState.active) {
      this.droneGroup.visible = true;
      this.droneGroup.position.set(
        this.droneState.position.x,
        this.droneState.position.y,
        this.droneState.position.z,
      );
      this.droneGroup.rotation.y = this.droneState.yaw;
      for (const r of this.droneRotors) {
        r.rotation.z += dt * 28;
      }
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(
          e.position.x - this.droneState.position.x,
          e.position.z - this.droneState.position.z,
        );
        if (d <= FPV_DRONE_TAG_RADIUS) {
          this.droneTaggedIds.add(e.id);
        }
      }
    } else {
      this.droneGroup.visible = false;
    }

    // Active 3D Tactical Pings decay & spin
    for (let i = this.activePings.length - 1; i >= 0; i--) {
      const pv = this.activePings[i];
      pv.entry.remainingSec -= dt;
      pv.diamond.rotation.y += dt * 2.4;
      if (pv.entry.remainingSec <= 0) {
        this.root.remove(pv.group);
        disposeObjectSafe(pv.group);
        this.activePings.splice(i, 1);
      }
    }

    // Dynamic Day-to-Night cycle & floodlight dark pockets
    this.cycleElapsedSec += dt;
    const evalData = evaluateDayNightCycle(this.cycleElapsedSec);
    const inDark = isPlayerInDarkPocket(
      playerPos,
      this.floodlights,
      evalData.darkness,
      flashlightOn,
    );
    this.lastDayCycleHud = buildDayCycleHud(evalData, this.floodlights, inDark);

    // Storm Zone & Tiered Loot Crates ("Last Operative Standing")
    let stormHud: StormZoneHudState | undefined;
    let nearbyLootPrompt: string | null = null;
    if (this.stormEnabled) {
      this.stormState = stepStormZone(this.stormState, dt);
      this.stormCylinder.visible = true;
      this.stormCylinder.scale.set(this.stormState.radius, 1, this.stormState.radius);
      this.stormCylinder.rotation.y += dt * 0.14;

      const inStorm = isPointOutsideStorm(playerPos, this.stormState);
      if (inStorm) {
        onStormDamageTick(getStormDamagePerSec(this.stormState.phase) * dt);
      }

      let openedCount = 0;
      for (const crate of this.lootCrates) {
        if (crate.opened) {
          openedCount++;
          continue;
        }
        const d = Math.hypot(playerPos.x - crate.position.x, playerPos.z - crate.position.z);
        if (d <= 2.9) {
          nearbyLootPrompt = `[E] OPEN ${crate.tier.toUpperCase()} SUPPLY CRATE`;
          if (interactJustPressed || d <= 1.55) {
            crate.opened = true;
            crate.group.visible = false;
            openedCount++;
            const weaponId = rollTieredLootWeapon(crate.tier);
            onLootCrateOpened(weaponId, crate.tier);
            nearbyLootPrompt = null;
          }
        }
      }

      const aliveEnemies = enemies.filter((e) => e.alive).length;
      stormHud = {
        active: true,
        phase: this.stormState.phase,
        radius: Math.round(this.stormState.radius),
        targetRadius: Math.round(this.stormState.targetRadius),
        nextShrinkSec: Math.ceil(this.stormState.holdTimerSec),
        inStorm,
        aliveCount: aliveEnemies + 1,
        lootOpened: openedCount,
        lootTotal: this.lootCrates.length,
      };
    }

    return {
      dayCycleHud: this.lastDayCycleHud,
      darkness: evalData.darkness,
      sunElevationRad: evalData.sunElevationRad,
      stormHud,
      nearbyLootPrompt,
    };
  }

  public getDayCycleHud(): DayCycleHudState {
    return this.lastDayCycleHud;
  }

  public getStormRadius(): number | null {
    return this.stormEnabled ? this.stormState.radius : null;
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [
      {
        x: this.benchPosition.x,
        z: this.benchPosition.z,
        kind: 'overclock',
        label: 'UPG',
      },
    ];
    for (const c of this.lootCrates) {
      if (c.opened) continue;
      blips.push({
        x: c.position.x,
        z: c.position.z,
        kind: 'loot_crate',
        label: c.tier[0].toUpperCase(),
      });
    }
    for (const pv of this.activePings) {
      blips.push({
        x: pv.entry.position.x,
        z: pv.entry.position.z,
        kind: 'ping',
        label: 'PING',
      });
    }
    return blips;
  }

  public getNearestPoiLabelAt(point: Vec3Tuple): string | null {
    if (Math.hypot(point.x - this.benchPosition.x, point.z - this.benchPosition.z) <= 3.2) {
      return 'OVERCLOCK BENCH';
    }
    for (const c of this.lootCrates) {
      if (!c.opened && Math.hypot(point.x - c.position.x, point.z - c.position.z) <= 2.6) {
        return `${c.tier.toUpperCase()} LOOT CRATE`;
      }
    }
    return null;
  }

  public getElementalColorHex(element: OverclockElement): number {
    if (element === 'incendiary') return 0xf97316;
    if (element === 'cryo') return 0x38bdf8;
    if (element === 'shock') return 0xa855f7;
    return 0xffd27a;
  }

  public dispose(): void {
    this.clearLootCrates();
    for (const pv of this.activePings) {
      this.root.remove(pv.group);
      disposeObjectSafe(pv.group);
    }
    this.activePings.length = 0;
    for (const fl of this.floodlights) {
      this.root.remove(fl.group);
      disposeObjectSafe(fl.group);
    }
    this.floodlights.length = 0;
    this.root.remove(this.benchGroup);
    disposeObjectSafe(this.benchGroup);
    this.root.remove(this.droneGroup);
    disposeObjectSafe(this.droneGroup);
    this.root.remove(this.stormCylinder);
    this.stormCylinder.geometry.dispose();
    this.stormMat.dispose();
    this.root.remove(this.grappleBeam);
    this.grappleBeam.geometry.dispose();
    (this.grappleBeam.material as THREE.Material).dispose();
    this.root.remove(this.grappleAnchorOrb);
    this.grappleAnchorOrb.geometry.dispose();
    (this.grappleAnchorOrb.material as THREE.Material).dispose();
  }
}
