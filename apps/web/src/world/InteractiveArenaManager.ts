import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST, type PropAssetKey } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { InputSnapshot } from '../input/InputManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type {
  BiomeHazardHudState,
  MountedTurretHudState,
  RadarBlip,
  Vec3Tuple,
  VehicleHudState,
  WorldId,
} from '../types/game';
import {
  computeJumpPadVelocity,
  createBiomeHazardRuntime,
  interpolateZipline,
  stepBiomeHazard,
  stepTurretHeat,
  stepVehicleKinematics,
  type BiomeHazardRuntime,
} from '../utils/GameplayFeaturesLogic';
import { clamp, dist3D } from '../utils/MathUtils';
import type { VfxManager } from '../vfx/VfxManager';

interface JumpPadEntity {
  id: string;
  pos: Vec3Tuple;
  group: THREE.Group;
  ring: THREE.Mesh;
  cooldown: number;
}

interface ZiplineEntity {
  id: string;
  start: Vec3Tuple;
  end: Vec3Tuple;
  group: THREE.Group;
}

interface HackTerminalEntity {
  id: string;
  pos: Vec3Tuple;
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  hackProgress: number; // 0..1
  hacked: boolean;
  cooldown: number;
}

export interface InteractiveTickEvents {
  turretFiredOrigin?: Vec3Tuple;
  turretFiredDir?: Vec3Tuple;
  vehicleCannonOrigin?: Vec3Tuple;
  vehicleCannonDir?: Vec3Tuple;
  terminalHackedPos?: Vec3Tuple;
  hazardEmpTriggered?: boolean;
  hazardDamagePlayer?: number;
  notice?: string;
}

/**
 * Manages all interactive arena traversal, emplacements, vehicles, energy shields,
 * and dynamic mid-match biome hazards across every world.
 */
export class InteractiveArenaManager {
  public readonly group = new THREE.Group();
  private worldId: WorldId = 'bastion_courtyard';
  private disposed = false;

  // 1. Jump Pads
  private jumpPads: JumpPadEntity[] = [];

  // 2. Zip-Line
  private ziplines: ZiplineEntity[] = [];
  public isZiplining = false;
  private activeZipline: ZiplineEntity | null = null;
  private ziplineProgress = 0;

  // 3. Hackable Security Terminal
  private terminal: HackTerminalEntity | null = null;

  // 4. Mounted Heavy Minigun Nest
  private turretGroup = new THREE.Group();
  private turretHeadPivot = new THREE.Group();
  private turretBarrelSpin = new THREE.Group();
  private turretPos: Vec3Tuple = { x: 11.5, y: 0, z: 6.5 };
  public isMountedOnTurret = false;
  private turretHeat = 0;
  private turretOverheated = false;
  private turretFireCooldown = 0;

  // 5. Pilotable Tactical Vehicle (Tank / Snow Rover / APC)
  private vehicleGroup = new THREE.Group();
  private vehicleModelHolder = new THREE.Group();
  private vehiclePos: Vec3Tuple = { x: -13.5, y: 0, z: 16.5 };
  private vehicleYaw = 0;
  private vehicleSpeed = 0;
  private vehicleName = 'DESERT TANK';
  public isDrivingVehicle = false;
  public vehicleHullHp = 450;
  public vehicleMaxHullHp = 450;
  private vehicleCannonCooldown = 0;

  // 6. Aegis Deployable Energy Shield
  private shieldMesh: THREE.Mesh;
  private shieldMat: THREE.MeshBasicMaterial;
  private shieldPos: Vec3Tuple = { x: 0, y: 0, z: 0 };
  private shieldTimer = 0;

  // 7. Dynamic Biome Hazard
  private hazardRuntime: BiomeHazardRuntime;
  private hazardZoneMesh: THREE.Mesh;
  private hazardZoneMat: THREE.MeshBasicMaterial;
  private hazardDamageTick = 0;

  // Active contextual interaction prompt
  public interactionPrompt: string | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = 'InteractiveArena';
    scene.add(this.group);

    this.hazardRuntime = createBiomeHazardRuntime(this.worldId);

    // Aegis deployable ballistic energy shield
    this.shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.3, 0.16), this.shieldMat);
    this.shieldMesh.visible = false;
    this.group.add(this.shieldMesh);

    // Center-floor biome hazard telegraph ring (Magma Surge / Toxic Spore Bloom)
    this.hazardZoneMat = new THREE.MeshBasicMaterial({
      color: 0xff3b1f,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hazardZoneMesh = new THREE.Mesh(new THREE.RingGeometry(1.2, 11.5, 36), this.hazardZoneMat);
    this.hazardZoneMesh.rotation.x = -Math.PI / 2;
    this.hazardZoneMesh.position.set(0, 0.09, -4);
    this.hazardZoneMesh.visible = false;
    this.group.add(this.hazardZoneMesh);

    this.buildStaticEmplacements();
    this.configureForWorld('bastion_courtyard');
  }

  private buildStaticEmplacements(): void {
    // 2 Kinetic Jump Pads
    const padCoords: Array<{ id: string; pos: Vec3Tuple }> = [
      { id: 'jp_left', pos: { x: -16.5, y: 0.04, z: -2.5 } },
      { id: 'jp_right', pos: { x: 16.5, y: 0.04, z: -8.5 } },
    ];
    for (const def of padCoords) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.35, 1.55, 0.16, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.75 }),
      );
      base.position.y = 0.08;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.08, 0.09, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.22;
      const core = new THREE.Mesh(
        new THREE.CircleGeometry(0.95, 18),
        new THREE.MeshBasicMaterial({
          color: 0x06b6d4,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        }),
      );
      core.rotation.x = -Math.PI / 2;
      core.position.y = 0.18;
      g.add(base, ring, core);
      g.position.set(def.pos.x, def.pos.y, def.pos.z);
      this.group.add(g);
      this.jumpPads.push({ id: def.id, pos: def.pos, group: g, ring, cooldown: 0 });
    }

    // 1 Overhead Tactical Zip-Line across the mid-arena
    const zipDefs: Array<{ id: string; start: Vec3Tuple; end: Vec3Tuple }> = [
      {
        id: 'zip_main',
        start: { x: -15.5, y: 1.8, z: 14.0 },
        end: { x: 15.5, y: 4.2, z: -18.0 },
      },
    ];
    for (const zDef of zipDefs) {
      const zg = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

      for (const pt of [zDef.start, zDef.end]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, pt.y + 1.2, 8), postMat);
        post.position.set(pt.x, (pt.y + 1.2) * 0.5, pt.z);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), beaconMat);
        cap.position.set(pt.x, pt.y + 1.2, pt.z);
        zg.add(post, cap);
      }

      // Cable mesh connecting start to end
      const sVec = new THREE.Vector3(zDef.start.x, zDef.start.y + 1.15, zDef.start.z);
      const eVec = new THREE.Vector3(zDef.end.x, zDef.end.y + 1.15, zDef.end.z);
      const dist = sVec.distanceTo(eVec);
      const cable = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, dist, 6),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
      );
      cable.position.copy(sVec).lerp(eVec, 0.5);
      cable.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        eVec.clone().sub(sVec).normalize(),
      );
      zg.add(cable);
      this.group.add(zg);
      this.ziplines.push({ id: zDef.id, start: zDef.start, end: zDef.end, group: zg });
    }

    // Hackable Security Terminal
    const termGroup = new THREE.Group();
    const termPos: Vec3Tuple = { x: 0, y: 0, z: 8.5 };
    const pedestal = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.35, 0.72),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.7 }),
    );
    pedestal.position.y = 0.68;
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.45, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x10b981 }),
    );
    screen.position.set(0, 1.12, 0.36);
    const termRingMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const termRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.05, 24), termRingMat);
    termRing.rotation.x = -Math.PI / 2;
    termRing.position.y = 0.06;
    termGroup.add(pedestal, screen, termRing);
    termGroup.position.set(termPos.x, 0, termPos.z);
    this.group.add(termGroup);

    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.computerConsole, {
        targetHeight: 1.55,
        groundBottom: true,
        tintHex: 0x10b981,
        tintStrength: 0.16,
      })
      .then((model) => {
        if (this.disposed) {
          disposeObjectSafe(model);
          return;
        }
        pedestal.visible = false;
        screen.visible = false;
        termGroup.add(model);
      })
      .catch(() => {});

    this.terminal = {
      id: 'sec_term_1',
      pos: termPos,
      group: termGroup,
      ringMat: termRingMat,
      hackProgress: 0,
      hacked: false,
      cooldown: 0,
    };

    // Mounted Heavy Minigun Nest
    const tripod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.72, 1.15, 8),
      new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.8 }),
    );
    tripod.position.y = 0.58;
    const gunShield = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.95, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.4, metalness: 0.78 }),
    );
    gunShield.position.set(0, 1.38, -0.45);
    this.turretHeadPivot.position.set(0, 1.32, 0);
    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.36, 0.95),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45, metalness: 0.85 }),
    );
    this.turretHeadPivot.add(receiver, gunShield, this.turretBarrelSpin);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 1.15, 6),
        new THREE.MeshStandardMaterial({ color: 0x71717a, metalness: 0.9, roughness: 0.25 }),
      );
      b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(ang) * 0.085, Math.sin(ang) * 0.085, -0.82);
      this.turretBarrelSpin.add(b);
    }
    const turretRing = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 1.9, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    turretRing.rotation.x = -Math.PI / 2;
    turretRing.position.y = 0.05;
    this.turretGroup.add(tripod, this.turretHeadPivot, turretRing);
    this.turretGroup.position.set(this.turretPos.x, 0, this.turretPos.z);
    this.group.add(this.turretGroup);

    // Pilotable Tactical Vehicle root
    this.vehicleGroup.add(this.vehicleModelHolder);
    const vehRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 2.95, 28),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    vehRing.rotation.x = -Math.PI / 2;
    vehRing.position.y = 0.07;
    this.vehicleGroup.add(vehRing);
    this.group.add(this.vehicleGroup);
  }

  public configureForWorld(worldId: WorldId): void {
    this.worldId = worldId;
    const isRange = worldId === 'target_range';
    this.group.visible = !isRange;
    this.resetForMatch();

    // Swap pilotable tactical vehicle GLB to match the arena biome
    while (this.vehicleModelHolder.children.length > 0) {
      const child = this.vehicleModelHolder.children[0];
      disposeObjectSafe(child);
      this.vehicleModelHolder.remove(child);
    }

    let propKey: PropAssetKey = 'tankApc';
    let label = 'STRIKER APC';
    let tint = 0x475569;
    if (worldId === 'bastion_courtyard' || worldId === 'obsidian_foundry') {
      propKey = 'tankDesert';
      label = worldId === 'obsidian_foundry' ? 'FORGE TANK' : 'DESERT TANK';
      tint = worldId === 'obsidian_foundry' ? 0x3f231e : 0xc29b61;
    } else if (worldId === 'frostbite_outpost') {
      propKey = 'snowRover';
      label = 'ARCTIC ROVER';
      tint = 0xe2e8f0;
    } else if (worldId === 'orbital_deck') {
      propKey = 'cyberTank';
      label = 'ORBITAL ROVER';
      tint = 0x38bdf8;
    }
    this.vehicleName = label;

    // Immediate procedural chassis fallback while GLB decodes
    const fallbackHull = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.15, 4.4),
      new THREE.MeshStandardMaterial({ color: tint, roughness: 0.5, metalness: 0.65 }),
    );
    hull.position.y = 0.85;
    const turret = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.72, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 }),
    );
    turret.position.set(0, 1.65, -0.15);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.3 }),
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 1.65, -2.1);
    fallbackHull.add(hull, turret, barrel);
    this.vehicleModelHolder.add(fallbackHull);

    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props[propKey], {
        targetHeight: 2.35,
        groundBottom: true,
        rotY: Math.PI,
        tintHex: tint,
        tintStrength: 0.14,
      })
      .then((model) => {
        if (this.disposed || this.worldId !== worldId) {
          disposeObjectSafe(model);
          return;
        }
        fallbackHull.visible = false;
        this.vehicleModelHolder.add(model);
      })
      .catch(() => {});
  }

  public resetForMatch(): void {
    this.isZiplining = false;
    this.activeZipline = null;
    this.ziplineProgress = 0;

    this.isMountedOnTurret = false;
    this.turretHeat = 0;
    this.turretOverheated = false;
    this.turretFireCooldown = 0;

    this.isDrivingVehicle = false;
    this.vehiclePos = { x: -13.5, y: 0, z: 16.5 };
    this.vehicleYaw = 0;
    this.vehicleSpeed = 0;
    this.vehicleHullHp = this.vehicleMaxHullHp;
    this.vehicleCannonCooldown = 0;
    this.vehicleGroup.position.set(this.vehiclePos.x, 0, this.vehiclePos.z);
    this.vehicleGroup.rotation.y = this.vehicleYaw;

    if (this.terminal) {
      this.terminal.hacked = false;
      this.terminal.hackProgress = 0;
      this.terminal.cooldown = 0;
      this.terminal.ringMat.color.setHex(0x10b981);
    }

    this.shieldTimer = 0;
    this.shieldMesh.visible = false;

    this.hazardRuntime = createBiomeHazardRuntime(this.worldId);
    this.hazardZoneMesh.visible = false;
    this.hazardDamageTick = 0;
    this.interactionPrompt = null;
  }

  public deployEnergyShield(playerPos: Vec3Tuple, playerYaw: number, durationSec = 10): void {
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    this.shieldPos = {
      x: playerPos.x + fwdX * 3.2,
      y: playerPos.y + 1.15,
      z: playerPos.z + fwdZ * 3.2,
    };
    this.shieldMesh.position.set(this.shieldPos.x, this.shieldPos.y, this.shieldPos.z);
    this.shieldMesh.rotation.y = playerYaw;
    this.shieldMesh.visible = true;
    this.shieldTimer = durationSec;
  }

  public isProtectedByEnergyShield(playerPos: Vec3Tuple): boolean {
    if (this.shieldTimer <= 0) return false;
    return dist3D(playerPos, this.shieldPos) < 4.5;
  }

  public absorbVehicleDamage(amount: number): boolean {
    if (!this.isDrivingVehicle) return false;
    this.vehicleHullHp = Math.max(0, this.vehicleHullHp - amount);
    if (this.vehicleHullHp <= 0) {
      this.isDrivingVehicle = false;
      return false;
    }
    return true;
  }

  public update(
    dt: number,
    realDt: number,
    input: InputSnapshot,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    audio: AudioEngine,
    vfx: VfxManager,
  ): InteractiveTickEvents {
    const events: InteractiveTickEvents = {};
    this.interactionPrompt = null;

    if (this.worldId === 'target_range') {
      player.setHazardGravity(1.0);
      return events;
    }

    // 1. Update Aegis Deployable Energy Shield
    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      this.shieldMat.opacity = 0.34 + Math.sin(performance.now() * 0.01) * 0.12;
      if (this.shieldTimer <= 0) {
        this.shieldMesh.visible = false;
      }
    }

    // 2. Dynamic Mid-Match Biome Hazard Scheduler
    if (dt > 0) {
      const hzStep = stepBiomeHazard(this.hazardRuntime, dt);
      this.hazardRuntime = hzStep.next;
      if (hzStep.phaseChanged) {
        if (this.hazardRuntime.phase === 'warning') {
          events.notice = this.hazardRuntime.definition.warningText;
        } else if (this.hazardRuntime.phase === 'active') {
          events.notice = this.hazardRuntime.definition.activeText;
          if (this.hazardRuntime.definition.effectKind === 'emp_surge') {
            events.hazardEmpTriggered = true;
          }
        }
      }

      const kind = this.hazardRuntime.definition.effectKind;
      const showFloorRing =
        (kind === 'lava_surge' || kind === 'acid_spores') &&
        (this.hazardRuntime.phase === 'warning' || this.hazardRuntime.phase === 'active');
      this.hazardZoneMesh.visible = showFloorRing;
      if (showFloorRing) {
        this.hazardZoneMat.color.setHex(this.hazardRuntime.definition.colorHex);
        this.hazardZoneMat.opacity =
          this.hazardRuntime.phase === 'active'
            ? 0.42 + Math.sin(performance.now() * 0.015) * 0.18
            : 0.22 + Math.sin(performance.now() * 0.01) * 0.1;
      }

      if (this.hazardRuntime.phase === 'active') {
        if (kind === 'low_gravity') {
          player.setHazardGravity(0.45);
        } else {
          player.setHazardGravity(1.0);
        }

        if (kind === 'lava_surge' || kind === 'acid_spores') {
          const dCenter = Math.hypot(player.position.x, player.position.z + 4);
          if (dCenter < 11.2 && player.position.y < 1.3 && !this.isDrivingVehicle) {
            this.hazardDamageTick += dt;
            if (this.hazardDamageTick >= 0.8) {
              this.hazardDamageTick = 0;
              events.hazardDamagePlayer = 8;
            }
          }
        }
      } else {
        player.setHazardGravity(1.0);
      }
    }

    // 3. Kinetic Jump Pads
    for (const pad of this.jumpPads) {
      pad.ring.position.y = 0.22 + Math.sin(performance.now() * 0.006) * 0.08;
      if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (
        !this.isZiplining &&
        !this.isMountedOnTurret &&
        !this.isDrivingVehicle &&
        pad.cooldown <= 0 &&
        Math.hypot(player.position.x - pad.pos.x, player.position.z - pad.pos.z) < 1.45 &&
        Math.abs(player.position.y - pad.pos.y) < 1.2
      ) {
        pad.cooldown = 1.2;
        const vel = computeJumpPadVelocity(17.8, 7.2, player.yaw);
        player.applyLaunchVelocity(vel);
        audio.playJump();
        vfx.spawnEnergyRing(pad.pos, 0x22d3ee);
        events.notice = 'KINETIC JUMP PAD LAUNCH!';
      }
    }

    // 4. Zip-Line Active Ride
    if (this.isZiplining && this.activeZipline) {
      this.ziplineProgress += dt * 0.55;
      const pt = interpolateZipline(
        this.activeZipline.start,
        this.activeZipline.end,
        this.ziplineProgress,
      );
      player.position = { x: pt.x, y: pt.y, z: pt.z };
      player.velocity = { x: 0, y: 0, z: 0 };
      player.grounded = false;
      this.interactionPrompt = '[SPACE] DETACH ZIP-LINE';
      if (this.ziplineProgress >= 1 || input.jumpJustPressed) {
        this.isZiplining = false;
        this.activeZipline = null;
        player.applyLaunchVelocity(computeJumpPadVelocity(6.5, 5.5, player.yaw));
      }
      return events;
    }

    // 5. Mounted Heavy Minigun Nest Active Control
    if (this.isMountedOnTurret) {
      this.interactionPrompt = '[E] DISMOUNT MINIGUN';
      if (input.interactJustPressed) {
        this.isMountedOnTurret = false;
        player.position = {
          x: this.turretPos.x,
          y: 0,
          z: this.turretPos.z + 1.8,
        };
        events.notice = 'DISMOUNTED HEAVY MINIGUN';
        return events;
      }

      player.position = { x: this.turretPos.x, y: 0, z: this.turretPos.z + 0.95 };
      player.velocity = { x: 0, y: 0, z: 0 };
      this.turretHeadPivot.rotation.y = player.yaw;

      const heatRes = stepTurretHeat(
        this.turretHeat,
        this.turretOverheated,
        input.fireHeld,
        dt,
      );
      this.turretHeat = heatRes.heat;
      this.turretOverheated = heatRes.overheated;

      if (this.turretFireCooldown > 0) this.turretFireCooldown -= dt;
      if (input.fireHeld && heatRes.canFire) {
        this.turretBarrelSpin.rotation.z += realDt * 28;
        if (this.turretFireCooldown <= 0) {
          this.turretFireCooldown = 0.085;
          const dirVec = new THREE.Vector3();
          camera.getWorldDirection(dirVec);
          events.turretFiredOrigin = {
            x: this.turretPos.x - Math.sin(player.yaw) * 1.1,
            y: 1.48,
            z: this.turretPos.z - Math.cos(player.yaw) * 1.1,
          };
          events.turretFiredDir = { x: dirVec.x, y: dirVec.y, z: dirVec.z };
        }
      }
      return events;
    }

    // 6. Pilotable Tactical Vehicle Active Control
    if (this.isDrivingVehicle) {
      this.interactionPrompt = `[E] EXIT ${this.vehicleName} · [LMB] FIRE CANNON`;
      if (input.interactJustPressed) {
        this.isDrivingVehicle = false;
        player.position = {
          x: clamp(this.vehiclePos.x + Math.cos(this.vehicleYaw) * 2.8, -36, 36),
          y: 0,
          z: clamp(this.vehiclePos.z - Math.sin(this.vehicleYaw) * 2.8, -36, 36),
        };
        events.notice = `EXITED ${this.vehicleName}`;
        return events;
      }

      const kin = stepVehicleKinematics(
        this.vehiclePos,
        this.vehicleYaw,
        this.vehicleSpeed,
        input.moveForward,
        input.moveRight,
        dt,
        35,
      );
      const resolved = physics.resolveEnemyHorizontal(kin.pos, 1.8);
      this.vehiclePos = { x: resolved.x, y: 0, z: resolved.z };
      this.vehicleYaw = kin.yaw;
      this.vehicleSpeed = kin.speed;
      this.vehicleGroup.position.set(this.vehiclePos.x, 0, this.vehiclePos.z);
      this.vehicleGroup.rotation.y = this.vehicleYaw;

      player.position = { x: this.vehiclePos.x, y: 1.0, z: this.vehiclePos.z };
      player.velocity = { x: 0, y: 0, z: 0 };

      // Elevated tactical vehicle chase camera
      const backX = Math.sin(player.yaw) * 6.4;
      const backZ = Math.cos(player.yaw) * 6.4;
      camera.position.set(
        this.vehiclePos.x + backX,
        3.9 - Math.sin(player.pitch) * 1.4,
        this.vehiclePos.z + backZ,
      );

      if (this.vehicleCannonCooldown > 0) this.vehicleCannonCooldown -= dt;
      if (input.fireHeld && this.vehicleCannonCooldown <= 0) {
        this.vehicleCannonCooldown = 0.65;
        const dirVec = new THREE.Vector3();
        camera.getWorldDirection(dirVec);
        events.vehicleCannonOrigin = {
          x: this.vehiclePos.x + dirVec.x * 2.2,
          y: 2.1,
          z: this.vehiclePos.z + dirVec.z * 2.2,
        };
        events.vehicleCannonDir = { x: dirVec.x, y: dirVec.y, z: dirVec.z };
      }
      return events;
    }

    // 7. Contextual Proximity Interactions when on foot
    // Check Vehicle entry
    if (
      this.vehicleHullHp > 0 &&
      dist3D(player.position, this.vehiclePos) <= 3.9
    ) {
      this.interactionPrompt = `[E] PILOT ${this.vehicleName}`;
      if (input.interactJustPressed) {
        this.isDrivingVehicle = true;
        events.notice = `PILOTING ${this.vehicleName} — WASD DRIVE · LMB CANNON`;
        audio.playWeaponSwitch();
        return events;
      }
    }

    // Check Mounted Minigun Nest
    if (dist3D(player.position, this.turretPos) <= 2.6) {
      this.interactionPrompt = '[E] MOUNT HEAVY MINIGUN';
      if (input.interactJustPressed) {
        this.isMountedOnTurret = true;
        events.notice = 'MOUNTED HEAVY MINIGUN NEST';
        audio.playWeaponSwitch();
        return events;
      }
    }

    // Check Zip-Line start pylon
    for (const z of this.ziplines) {
      const dStart = Math.hypot(player.position.x - z.start.x, player.position.z - z.start.z);
      if (dStart <= 2.8) {
        this.interactionPrompt = '[E] RIDE ZIP-LINE';
        if (input.interactJustPressed) {
          this.isZiplining = true;
          this.activeZipline = z;
          this.ziplineProgress = 0;
          audio.playSlideWhoosh();
          events.notice = 'ZIP-LINE ENGAGED!';
          return events;
        }
      }
    }

    // Check Hackable Security Terminal
    if (this.terminal) {
      if (this.terminal.hacked) {
        this.terminal.cooldown -= dt;
        if (this.terminal.cooldown <= 0) {
          this.terminal.hacked = false;
          this.terminal.hackProgress = 0;
          this.terminal.ringMat.color.setHex(0x10b981);
        }
      } else if (dist3D(player.position, this.terminal.pos) <= 2.8) {
        this.interactionPrompt =
          this.terminal.hackProgress > 0
            ? `HACKING SECURITY TERMINAL... ${Math.round(this.terminal.hackProgress * 100)}%`
            : 'HOLD [E] TO HACK SECURITY TERMINAL (+TURRET & $200 CR)';
        if (input.interactHeld) {
          this.terminal.hackProgress = clamp(this.terminal.hackProgress + dt / 2.2, 0, 1);
          this.terminal.ringMat.color.setHex(0x38bdf8);
          if (this.terminal.hackProgress >= 1) {
            this.terminal.hacked = true;
            this.terminal.cooldown = 45;
            this.terminal.ringMat.color.setHex(0x64748b);
            events.terminalHackedPos = { ...this.terminal.pos };
            events.notice = 'SECURITY TERMINAL HACKED — ALLIED TURRET + $200 CR!';
            audio.playDefuseComplete();
          }
        } else {
          this.terminal.hackProgress = Math.max(0, this.terminal.hackProgress - dt * 0.4);
        }
      }
    }

    return events;
  }

  public getVehicleHudState(): VehicleHudState {
    return {
      active: this.isDrivingVehicle,
      name: this.vehicleName,
      hullHp: Math.ceil(this.vehicleHullHp),
      maxHullHp: this.vehicleMaxHullHp,
      speedKmh: Math.round(Math.abs(this.vehicleSpeed) * 3.6),
    };
  }

  public getMountedTurretHudState(): MountedTurretHudState {
    return {
      active: this.isMountedOnTurret,
      heat: this.turretHeat,
      overheated: this.turretOverheated,
    };
  }

  public getHazardHudState(): BiomeHazardHudState {
    const def = this.hazardRuntime.definition;
    return {
      phase: this.hazardRuntime.phase,
      name: def.name,
      bannerText:
        this.hazardRuntime.phase === 'warning'
          ? def.warningText
          : this.hazardRuntime.phase === 'active'
            ? def.activeText
            : '',
      accentHex: def.accentHex,
      remainingSec: Math.ceil(this.hazardRuntime.timerSec),
    };
  }

  public getRadarBlips(): RadarBlip[] {
    if (this.worldId === 'target_range') return [];
    const blips: RadarBlip[] = [];
    for (const z of this.ziplines) {
      blips.push({ x: z.start.x, z: z.start.z, kind: 'zipline', label: 'ZIP' });
    }
    if (this.vehicleHullHp > 0 && !this.isDrivingVehicle) {
      blips.push({ x: this.vehiclePos.x, z: this.vehiclePos.z, kind: 'turret', label: 'VEH' });
    }
    return blips;
  }

  public dispose(): void {
    this.disposed = true;
    disposeObjectSafe(this.group);
    this.shieldMat.dispose();
    this.hazardZoneMat.dispose();
  }
}
