import * as THREE from 'three';
import type {
  RadarBlip,
  ScorestreakHudState,
  ScorestreakId,
  Vec3Tuple,
} from '../types/game';
import { clamp } from '../utils/MathUtils';
import {
  advanceScorestreakOnKill,
  consumeScorestreak,
  createInitialScorestreakState,
  SCORESTREAK_THRESHOLDS,
} from '../utils/TacticalSystemsLogic';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';

interface ActiveSupplyDrop {
  group: THREE.Group;
  canopy: THREE.Group;
  beaconRing: THREE.Mesh;
  position: THREE.Vector3;
  landed: boolean;
  collected: boolean;
  age: number;
}

interface ActiveAirstrike {
  jetGroup: THREE.Group;
  flareGroup: THREE.Group;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  targetCenter: THREE.Vector3;
  dirX: number;
  dirZ: number;
  elapsed: number;
  duration: number;
  nextBombIndex: number;
}

/**
 * Manages 3 Killstreak / Scorestreak call-ins:
 * - [8] 3 Kills: EMP Pulse (expanding cyan electromagnetic dome + 6s hostile stun)
 * - [9] 5 Kills: Parachute Supply Drop (3D canopy crate descending with armor/plates/self-revive/ammo)
 * - [0] 7 Kills: Precision Carpet Airstrike (red target flare + composite jet flyover + 5 carpet blasts)
 */
export class ScorestreakManager {
  public readonly root = new THREE.Group();
  private state: ScorestreakHudState = createInitialScorestreakState();

  // EMP Dome visual
  private readonly empDome: THREE.Mesh;
  private readonly empMat: THREE.MeshBasicMaterial;
  private empVisualTimer = 0;

  // Supply Drop & Airstrike instances
  private supplyDrop: ActiveSupplyDrop | null = null;
  private airstrike: ActiveAirstrike | null = null;

  constructor(scene: THREE.Scene) {
    this.root.name = 'ScorestreakRoot';
    scene.add(this.root);

    this.empMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      wireframe: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.empDome = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), this.empMat);
    this.empDome.visible = false;
    this.empDome.renderOrder = 6;
    this.root.add(this.empDome);
  }

  public reset(): void {
    this.state = createInitialScorestreakState();
    this.empVisualTimer = 0;
    this.empDome.visible = false;
    this.clearSupplyDrop();
    this.clearAirstrike();
  }

  public onPlayerKill(): { newlyUnlocked: ScorestreakId | null; state: ScorestreakHudState } {
    const res = advanceScorestreakOnKill(this.state);
    this.state = res.next;
    return { newlyUnlocked: res.newlyUnlocked, state: this.getHudState() };
  }

  public onPlayerDownedOrResetStreak(): void {
    this.state = {
      ...this.state,
      streakKills: 0,
    };
  }

  public getHudState(): ScorestreakHudState {
    let nextMilestone: number | null = null;
    if (this.state.streakKills < SCORESTREAK_THRESHOLDS.emp) {
      nextMilestone = SCORESTREAK_THRESHOLDS.emp;
    } else if (this.state.streakKills < SCORESTREAK_THRESHOLDS.supply_drop) {
      nextMilestone = SCORESTREAK_THRESHOLDS.supply_drop;
    } else if (this.state.streakKills < SCORESTREAK_THRESHOLDS.airstrike) {
      nextMilestone = SCORESTREAK_THRESHOLDS.airstrike;
    }
    return {
      ...this.state,
      nextMilestone,
    };
  }

  public triggerStreak(
    id: ScorestreakId,
    playerPos: Vec3Tuple,
    aimPoint: Vec3Tuple,
    onEmpPulse: (durationSec: number) => void,
  ): { triggered: boolean; notice: string } {
    const res = consumeScorestreak(this.state, id);
    if (!res.ok) {
      const needed = SCORESTREAK_THRESHOLDS[id];
      return {
        triggered: false,
        notice: `Need ${needed}-kill streak to unlock ${id.replace('_', ' ').toUpperCase()}.`,
      };
    }
    this.state = res.next;

    if (id === 'emp') {
      this.empDome.position.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
      this.empDome.scale.setScalar(1);
      this.empDome.visible = true;
      this.empVisualTimer = 1.15;
      onEmpPulse(6.0);
      return { triggered: true, notice: 'EMP PULSE DEPLOYED · HOSTILES STUNNED (6s)' };
    }

    if (id === 'supply_drop') {
      const dropX = clamp(aimPoint.x, -34, 34);
      const dropZ = clamp(aimPoint.z, -34, 34);
      this.spawnSupplyDrop(dropX, dropZ);
      return { triggered: true, notice: 'PARACHUTE SUPPLY DROP INBOUND!' };
    }

    // Carpet Airstrike
    const targetX = clamp(aimPoint.x, -34, 34);
    const targetZ = clamp(aimPoint.z, -34, 34);
    this.spawnAirstrike(playerPos, { x: targetX, y: 0, z: targetZ });
    return { triggered: true, notice: 'PRECISION CARPET AIRSTRIKE INBOUND!' };
  }

  private spawnSupplyDrop(x: number, z: number): void {
    this.clearSupplyDrop();
    const group = new THREE.Group();

    const fallbackCrate = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.65,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.28,
      metalness: 0.72,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
    });
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.86, 1.18), bodyMat);
    crate.position.set(0, 0.43, 0);
    fallbackCrate.add(crate);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 1.26), trimMat);
    lid.position.set(0, 0.9, 0);
    fallbackCrate.add(lid);

    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.36, 1.22),
      new THREE.MeshBasicMaterial({ color: 0xfde047 }),
    );
    core.position.set(0, 0.46, 0);
    fallbackCrate.add(core);
    group.add(fallbackCrate);

    // Mount real CC0 Military Supply Crate GLB
    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.supplyCrate, {
        targetMaxDim: 1.35,
        groundBottom: true,
      })
      .then((model) => {
        if (group.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        group.add(model);
        fallbackCrate.visible = false;
      })
      .catch(() => {});

    // Parachute canopy + 4 shroud cables
    const canopy = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.85,
        metalness: 0.05,
        side: THREE.DoubleSide,
      }),
    );
    dome.position.set(0, 3.6, 0);
    canopy.add(dome);

    const cordMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    const cordGeo = new THREE.CylinderGeometry(0.015, 0.015, 3.3, 4);
    const offsets: Array<[number, number]> = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
      [0.5, 0.5],
    ];
    for (const [ox, oz] of offsets) {
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.set(ox * 1.45, 2.35, oz * 1.45);
      cord.rotation.z = -ox * 0.38;
      cord.rotation.x = oz * 0.38;
      canopy.add(cord);
    }
    group.add(canopy);

    // Ground holographic beacon ring
    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(1.05, 1.38, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.set(0, 0.04, 0);
    group.add(beaconRing);

    group.position.set(x, 26, z);
    this.root.add(group);
    this.supplyDrop = {
      group,
      canopy,
      beaconRing,
      position: group.position,
      landed: false,
      collected: false,
      age: 0,
    };
  }

  private spawnAirstrike(playerPos: Vec3Tuple, target: Vec3Tuple): void {
    this.clearAirstrike();

    let dx = target.x - playerPos.x;
    let dz = target.z - playerPos.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    // Fly perpendicular across the target line for cinematic carpet run
    const flyDirX = -dz;
    const flyDirZ = dx;

    // Real CC0 Dropship / Strike Gunship GLB (with lightweight fallback while loading)
    const jetGroup = new THREE.Group();
    const fallbackJet = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.78,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.65,
    });
    const thrusterMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

    const fuselage = new THREE.Mesh(new THREE.ConeGeometry(0.65, 6.2, 6), hullMat);
    fuselage.rotation.x = Math.PI / 2;
    fallbackJet.add(fuselage);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 2.2), wingMat);
    wing.position.set(0, 0, -0.4);
    fallbackJet.add(wing);

    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 1.2), wingMat);
    tailL.position.set(-1.1, 0.6, -2.3);
    tailL.rotation.z = 0.25;
    const tailR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 1.2), wingMat);
    tailR.position.set(1.1, 0.6, -2.3);
    tailR.rotation.z = -0.25;
    fallbackJet.add(tailL, tailR);

    const glowL = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.6, 8), thrusterMat);
    glowL.rotation.x = Math.PI / 2;
    glowL.position.set(-0.45, 0, -3.1);
    const glowR = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.6, 8), thrusterMat);
    glowR.rotation.x = Math.PI / 2;
    glowR.position.set(0.45, 0, -3.1);
    fallbackJet.add(glowL, glowR);
    jetGroup.add(fallbackJet);

    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.dropshipGunship, {
        targetMaxDim: 7.5,
        groundBottom: false,
      })
      .then((model) => {
        if (jetGroup.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        jetGroup.add(model);
        fallbackJet.visible = false;
      })
      .catch(() => {});

    const startPos = new THREE.Vector3(target.x - flyDirX * 72, 24, target.z - flyDirZ * 72);
    const endPos = new THREE.Vector3(target.x + flyDirX * 72, 24, target.z + flyDirZ * 72);
    jetGroup.position.copy(startPos);
    jetGroup.lookAt(endPos);
    this.root.add(jetGroup);

    // Ground crimson strike designation flare
    const flareGroup = new THREE.Group();
    const flareRing = new THREE.Mesh(
      new THREE.RingGeometry(2.4, 3.0, 28),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    flareRing.rotation.x = -Math.PI / 2;
    flareRing.position.y = 0.05;
    const flarePillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 12, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    flarePillar.position.y = 6;
    flareGroup.add(flareRing, flarePillar);
    flareGroup.position.set(target.x, 0, target.z);
    this.root.add(flareGroup);

    this.airstrike = {
      jetGroup,
      flareGroup,
      startPos,
      endPos,
      targetCenter: new THREE.Vector3(target.x, 0, target.z),
      dirX: flyDirX,
      dirZ: flyDirZ,
      elapsed: 0,
      duration: 2.8,
      nextBombIndex: 0,
    };
  }

  public update(
    dt: number,
    playerPos: Vec3Tuple,
    onSupplyDropCollected: () => void,
    onAirstrikeBombImpact: (pos: Vec3Tuple, radius: number, damage: number) => void,
  ): void {
    // EMP active countdown + expanding dome VFX
    if (this.state.empActiveSec > 0) {
      this.state = {
        ...this.state,
        empActiveSec: Math.max(0, this.state.empActiveSec - dt),
      };
    }

    if (this.empVisualTimer > 0) {
      this.empVisualTimer = Math.max(0, this.empVisualTimer - dt);
      const t = 1 - this.empVisualTimer / 1.15;
      const radius = 2 + t * 52;
      this.empDome.scale.setScalar(radius);
      this.empMat.opacity = (1 - t) * 0.55;
      if (this.empVisualTimer <= 0) {
        this.empDome.visible = false;
      }
    }

    // Parachute Supply Drop descent & pickup
    if (this.supplyDrop && !this.supplyDrop.collected) {
      const sd = this.supplyDrop;
      sd.age += dt;
      if (!sd.landed) {
        sd.position.y = Math.max(0, sd.position.y - 7.5 * dt);
        sd.group.rotation.y += dt * 0.45;
        if (sd.position.y <= 0.01) {
          sd.position.y = 0;
          sd.landed = true;
          sd.canopy.visible = false;
        }
      } else {
        sd.beaconRing.rotation.z += dt * 1.8;
        const dist = Math.hypot(playerPos.x - sd.position.x, playerPos.z - sd.position.z);
        if (dist <= 3.1) {
          sd.collected = true;
          this.clearSupplyDrop();
          onSupplyDropCollected();
        }
      }
    }

    // Precision Carpet Airstrike jet flyover & 5 sequential carpet bombs
    if (this.airstrike) {
      const as = this.airstrike;
      as.elapsed += dt;
      const t = clamp(as.elapsed / as.duration, 0, 1);
      as.jetGroup.position.lerpVectors(as.startPos, as.endPos, t);

      // Drop 5 carpet bombs between t = 0.25 and t = 0.75
      const bombSchedule = [0.28, 0.39, 0.5, 0.61, 0.72];
      while (as.nextBombIndex < bombSchedule.length && t >= bombSchedule[as.nextBombIndex]) {
        const offset = (as.nextBombIndex - 2) * 5.2;
        const bx = clamp(as.targetCenter.x + as.dirX * offset, -40, 40);
        const bz = clamp(as.targetCenter.z + as.dirZ * offset, -40, 40);
        onAirstrikeBombImpact({ x: bx, y: 0.4, z: bz }, 9.2, 220);
        as.nextBombIndex++;
      }

      if (as.elapsed >= as.duration) {
        this.clearAirstrike();
      }
    }
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    if (this.supplyDrop && !this.supplyDrop.collected) {
      blips.push({
        x: this.supplyDrop.position.x,
        z: this.supplyDrop.position.z,
        kind: 'supply_drop',
        label: 'DROP',
      });
    }
    return blips;
  }

  private clearSupplyDrop(): void {
    if (this.supplyDrop) {
      this.root.remove(this.supplyDrop.group);
      disposeObjectSafe(this.supplyDrop.group);
      this.supplyDrop = null;
    }
  }

  private clearAirstrike(): void {
    if (this.airstrike) {
      this.root.remove(this.airstrike.jetGroup);
      this.root.remove(this.airstrike.flareGroup);
      disposeObjectSafe(this.airstrike.jetGroup);
      disposeObjectSafe(this.airstrike.flareGroup);
      this.airstrike = null;
    }
  }

  public dispose(): void {
    this.clearSupplyDrop();
    this.clearAirstrike();
    this.root.remove(this.empDome);
    this.empDome.geometry.dispose();
    this.empMat.dispose();
  }
}
