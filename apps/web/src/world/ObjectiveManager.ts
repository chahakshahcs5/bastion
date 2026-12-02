import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { GameModeId, ObjectiveHudState, RadarBlip, Vec3Tuple } from '../types/game';
import { stepEscortPayloadProgress, stepKothHill } from '../utils/GameplayFeaturesLogic';
import { clamp, dist3D } from '../utils/MathUtils';

interface DomPoint {
  id: 'A' | 'B' | 'C';
  pos: Vec3Tuple;
  owner: 'neutral' | 'player' | 'enemy';
  progress: number;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  beaconMesh: THREE.Mesh;
  beaconMat: THREE.MeshBasicMaterial;
}

interface BarricadeEntity {
  id: string;
  pos: Vec3Tuple;
  hp: number;
  maxHp: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
}

interface IntelCrateEntity {
  id: string;
  pos: Vec3Tuple;
  collected: boolean;
  mesh: THREE.Mesh;
}

const ESCORT_WAYPOINTS: readonly Vec3Tuple[] = [
  { x: -16, y: 0, z: 22 },
  { x: -12, y: 0, z: 4 },
  { x: 4, y: 0, z: -6 },
  { x: 14, y: 0, z: -20 },
];

const KOTH_HILLS: readonly { label: string; pos: Vec3Tuple }[] = [
  { label: 'ALPHA HILL', pos: { x: 0, y: 0.06, z: -5 } },
  { label: 'BRAVO RIDGE', pos: { x: -14, y: 0.06, z: 8 } },
  { label: 'CHARLIE DECK', pos: { x: 14, y: 0.06, z: -14 } },
  { label: 'DELTA PLAZA', pos: { x: 12, y: 0.06, z: 12 } },
];

export const MYSTERY_BOX_COST = 250;

export interface ObjectiveTickCallbacks {
  onDomCaptured?: (pointId: string) => void;
  onBombDefused?: () => void;
  onIntelCollected?: (collected: number, total: number) => void;
  onExtractionComplete?: () => void;
  onEscortComplete?: () => void;
  onKothRotated?: (label: string) => void;
  onBarricadeRepaired?: () => void;
  onMysteryBoxRoll?: () => void;
}

/**
 * Manages procedural 3D objectives for Domination, Bomb Defusal, Extraction Raid,
 * Escort Payload Convoy, King of the Hill, and Infected Horde (Barricades + Mystery Box).
 */
export class ObjectiveManager {
  public readonly group = new THREE.Group();
  private modeId: GameModeId = 'elimination';
  private disposed = false;

  // Domination state
  private points: DomPoint[] = [];
  public playerScore = 0;
  public enemyScore = 0;
  private capturingPointId: string | null = null;
  private enemyContestTimer = 0;

  // Bomb Defusal state
  private bombGroup: THREE.Group;
  private bombPos: Vec3Tuple = { x: 0, y: 0, z: -18 };
  private bombLedMat: THREE.MeshBasicMaterial;
  private bombRingMat: THREE.MeshBasicMaterial;
  public bombTimerSec = 75;
  public defuseProgress = 0;
  public inDefuseZone = false;
  public bombDefused = false;
  private beepAccum = 0;

  // Extraction Raid state
  private extractionGroup = new THREE.Group();
  private intelCrates: IntelCrateEntity[] = [];
  private flareZoneMesh: THREE.Mesh;
  private flareZonePos: Vec3Tuple = { x: 0, y: 0.06, z: 24 };
  public intelCollected = 0;
  public extractionProgress = 0;
  public extractionCompleted = false;
  public inExtractionZone = false;

  // Escort Payload state
  private escortGroup = new THREE.Group();
  private escortRingMat: THREE.MeshBasicMaterial;
  public escortProgress01 = 0;
  public escortPos: Vec3Tuple = { ...ESCORT_WAYPOINTS[0] };
  public escortMoving = false;
  public escortContested = false;

  // King of the Hill state
  private kothGroup = new THREE.Group();
  private kothRingMat: THREE.MeshBasicMaterial;
  private kothBeaconMat: THREE.MeshBasicMaterial;
  private kothHillIndex = 0;
  public kothRotateSec = 30;
  public kothPlayerScore = 0;
  public kothEnemyScore = 0;

  // Infected Horde state (3 repairable barricades + Mystery Weapon Box)
  private infectedGroup = new THREE.Group();
  private barricades: BarricadeEntity[] = [];
  private mysteryBoxPos: Vec3Tuple = { x: 0, y: 0, z: 15 };
  private mysteryBoxMesh: THREE.Group;
  private mysteryBoxCooldown = 0;

  // Contextual prompt exposed to HUD
  public interactionPrompt: string | null = null;

  constructor(scene: THREE.Scene) {
    this.group.name = 'Objectives';
    scene.add(this.group);

    // 1. Domination A/B/C
    const domDefs: Array<{ id: 'A' | 'B' | 'C'; pos: Vec3Tuple }> = [
      { id: 'A', pos: { x: -13, y: 0.06, z: 12 } },
      { id: 'B', pos: { x: 0, y: 0.06, z: -5.5 } },
      { id: 'C', pos: { x: 13, y: 0.06, z: -16 } },
    ];
    for (const def of domDefs) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 32), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(def.pos.x, def.pos.y, def.pos.z);

      const beaconMat = new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 9.5, 12), beaconMat);
      beaconMesh.position.set(def.pos.x, 4.75, def.pos.z);

      this.group.add(ringMesh, beaconMesh);
      this.points.push({
        id: def.id,
        pos: def.pos,
        owner: 'neutral',
        progress: 0,
        ringMesh,
        ringMat,
        beaconMesh,
        beaconMat,
      });
    }

    // 2. Bomb Defusal C4 Terminal
    this.bombGroup = new THREE.Group();
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.36, 0.54),
      new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.5, metalness: 0.65 }),
    );
    caseMesh.position.y = 0.22;
    this.bombLedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), this.bombLedMat);
    led.position.set(0.24, 0.45, 0.14);
    this.bombRingMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bombRing = new THREE.Mesh(new THREE.RingGeometry(2.8, 3.2, 32), this.bombRingMat);
    bombRing.rotation.x = -Math.PI / 2;
    bombRing.position.y = 0.06;
    this.bombGroup.add(caseMesh, led, bombRing);
    this.bombGroup.position.set(this.bombPos.x, 0, this.bombPos.z);
    this.group.add(this.bombGroup);

    // 3. Extraction Raid (3 Intel Crates + Green Flare Zone)
    const intelPositions: Vec3Tuple[] = [
      { x: -14, y: 0.45, z: -12 },
      { x: 0, y: 0.45, z: -18 },
      { x: 14, y: 0.45, z: -6 },
    ];
    for (let i = 0; i < intelPositions.length; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.55, 0.75),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      );
      m.position.set(intelPositions[i].x, intelPositions[i].y, intelPositions[i].z);
      this.extractionGroup.add(m);
      this.intelCrates.push({
        id: `intel_${i}`,
        pos: intelPositions[i],
        collected: false,
        mesh: m,
      });
    }
    this.flareZoneMesh = new THREE.Mesh(
      new THREE.RingGeometry(3.1, 3.6, 32),
      new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.flareZoneMesh.rotation.x = -Math.PI / 2;
    this.flareZoneMesh.position.set(this.flareZonePos.x, 0.06, this.flareZonePos.z);
    this.extractionGroup.add(this.flareZoneMesh);
    this.group.add(this.extractionGroup);

    // 4. Escort Payload Convoy
    const payloadFallback = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.35, 3.8),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.42, metalness: 0.72 }),
    );
    payloadFallback.position.y = 0.85;
    this.escortRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const escortRing = new THREE.Mesh(new THREE.RingGeometry(5.8, 6.4, 36), this.escortRingMat);
    escortRing.rotation.x = -Math.PI / 2;
    escortRing.position.y = 0.07;
    this.escortGroup.add(payloadFallback, escortRing);
    this.group.add(this.escortGroup);

    void assetManager
      .instantiateStatic(ASSET_MANIFEST.props.tankApc, {
        targetHeight: 2.3,
        groundBottom: true,
        rotY: Math.PI,
        tintHex: 0x38bdf8,
        tintStrength: 0.22,
      })
      .then((model) => {
        if (this.disposed) {
          disposeObjectSafe(model);
          return;
        }
        payloadFallback.visible = false;
        this.escortGroup.add(model);
      })
      .catch(() => {});

    // 5. King of the Hill Rotating Zone
    this.kothRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const kothRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.1, 36), this.kothRingMat);
    kothRing.rotation.x = -Math.PI / 2;
    this.kothBeaconMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const kothBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.75, 11, 14),
      this.kothBeaconMat,
    );
    kothBeacon.position.y = 5.5;
    this.kothGroup.add(kothRing, kothBeacon);
    this.group.add(this.kothGroup);

    // 6. Infected Horde: 3 Repairable Barricades + Mystery Weapon Box
    const barricadeCoords: Vec3Tuple[] = [
      { x: -7.5, y: 0, z: 9.5 },
      { x: 0, y: 0, z: 4.0 },
      { x: 7.5, y: 0, z: 9.5 },
    ];
    for (let i = 0; i < barricadeCoords.length; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xb45309,
        roughness: 0.75,
        metalness: 0.25,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.35, 0.45), mat);
      mesh.position.set(barricadeCoords[i].x, 0.68, barricadeCoords[i].z);
      this.infectedGroup.add(mesh);
      this.barricades.push({
        id: `barricade_${i}`,
        pos: barricadeCoords[i],
        hp: 100,
        maxHp: 100,
        mesh,
        mat,
      });
    }

    this.mysteryBoxMesh = new THREE.Group();
    const boxBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.78, 0.82),
      new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.55, metalness: 0.45 }),
    );
    boxBody.position.y = 0.42;
    const boxGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.14, 0.65),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    );
    boxGlow.position.y = 0.84;
    const boxRing = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.0, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    boxRing.rotation.x = -Math.PI / 2;
    boxRing.position.y = 0.06;
    this.mysteryBoxMesh.add(boxBody, boxGlow, boxRing);
    this.mysteryBoxMesh.position.set(this.mysteryBoxPos.x, 0, this.mysteryBoxPos.z);
    this.infectedGroup.add(this.mysteryBoxMesh);
    this.group.add(this.infectedGroup);

    this.configure('elimination');
  }

  public configure(modeId: GameModeId): void {
    this.modeId = modeId;
    this.playerScore = 0;
    this.enemyScore = 0;
    this.capturingPointId = null;
    this.enemyContestTimer = 0;
    this.interactionPrompt = null;

    this.bombTimerSec = 75;
    this.defuseProgress = 0;
    this.inDefuseZone = false;
    this.bombDefused = false;
    this.beepAccum = 0;

    // Extraction reset
    this.intelCollected = 0;
    this.extractionProgress = 0;
    this.extractionCompleted = false;
    this.inExtractionZone = false;
    for (const c of this.intelCrates) {
      c.collected = false;
      c.mesh.visible = true;
    }

    // Escort reset
    this.escortProgress01 = 0;
    this.escortPos = { ...ESCORT_WAYPOINTS[0] };
    this.escortMoving = false;
    this.escortContested = false;
    this.escortGroup.position.set(this.escortPos.x, 0, this.escortPos.z);

    // KOTH reset
    this.kothHillIndex = 0;
    this.kothRotateSec = 30;
    this.kothPlayerScore = 0;
    this.kothEnemyScore = 0;
    const h0 = KOTH_HILLS[0].pos;
    this.kothGroup.position.set(h0.x, h0.y, h0.z);

    // Infected reset
    this.mysteryBoxCooldown = 0;
    for (const b of this.barricades) {
      b.hp = b.maxHp;
      b.mesh.scale.y = 1;
      b.mat.color.setHex(0xb45309);
    }

    for (const p of this.points) {
      p.owner = p.id === 'C' ? 'enemy' : 'neutral';
      p.progress = p.id === 'C' ? -1 : 0;
      p.ringMesh.visible = modeId === 'domination';
      p.beaconMesh.visible = modeId === 'domination';
      this.syncPointColors(p);
    }

    this.bombGroup.visible = modeId === 'defusal';
    this.extractionGroup.visible = modeId === 'extraction';
    this.escortGroup.visible = modeId === 'escort';
    this.kothGroup.visible = modeId === 'koth';
    this.infectedGroup.visible = modeId === 'infected';
  }

  private syncPointColors(p: DomPoint): void {
    const col = p.owner === 'player' ? 0x22c55e : p.owner === 'enemy' ? 0xef4444 : 0x94a3b8;
    p.ringMat.color.setHex(col);
    p.beaconMat.color.setHex(col);
  }

  private sampleEscortPath(t01: number): { pos: Vec3Tuple; yaw: number } {
    const segCount = ESCORT_WAYPOINTS.length - 1;
    const scaled = clamp(t01, 0, 1) * segCount;
    const idx = Math.min(segCount - 1, Math.floor(scaled));
    const frac = scaled - idx;
    const a = ESCORT_WAYPOINTS[idx];
    const b = ESCORT_WAYPOINTS[idx + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    return {
      pos: { x: a.x + dx * frac, y: 0, z: a.z + dz * frac },
      yaw: Math.atan2(-dx, -dz),
    };
  }

  public update(
    dt: number,
    playerPos: Vec3Tuple,
    interactHeld: boolean,
    interactJustPressed: boolean,
    enemyPositions: readonly Vec3Tuple[],
    playerCredits: number,
    audio: AudioEngine,
    callbacks: ObjectiveTickCallbacks,
  ): void {
    this.interactionPrompt = null;
    if (dt <= 0) return;

    if (this.modeId === 'domination') {
      this.capturingPointId = null;
      let playerOwned = 0;
      let enemyOwned = 0;
      this.enemyContestTimer += dt;
      for (const p of this.points) {
        const dx = playerPos.x - p.pos.x;
        const dz = playerPos.z - p.pos.z;
        const inZone = dx * dx + dz * dz <= 3.5 * 3.5;

        if (inZone) {
          this.capturingPointId = p.id;
          const prevOwner = p.owner;
          p.progress = clamp(p.progress + dt * 0.42, -1, 1);
          if (p.progress >= 1 && prevOwner !== 'player') {
            p.owner = 'player';
            audio.playWaveClear();
            callbacks.onDomCaptured?.(p.id);
          } else if (p.progress > -0.1 && p.owner === 'enemy') {
            p.owner = 'neutral';
          }
          this.syncPointColors(p);
        } else if (p.owner === 'neutral' && p.id !== 'A' && this.enemyContestTimer > 12) {
          p.progress = clamp(p.progress - dt * 0.055, -1, 1);
          if (p.progress <= -1) {
            p.owner = 'enemy';
            this.syncPointColors(p);
          }
        }
        p.beaconMesh.scale.x = 1 + Math.sin(performance.now() * 0.004) * 0.14;
        p.beaconMesh.scale.z = p.beaconMesh.scale.x;

        if (p.owner === 'player') playerOwned++;
        else if (p.owner === 'enemy') enemyOwned++;
      }

      this.playerScore = Math.min(100, this.playerScore + playerOwned * 2.4 * dt);
      this.enemyScore = Math.min(100, this.enemyScore + enemyOwned * 1.45 * dt);
      return;
    }

    if (this.modeId === 'defusal' && !this.bombDefused) {
      this.bombTimerSec = Math.max(0, this.bombTimerSec - dt);
      const dx = playerPos.x - this.bombPos.x;
      const dz = playerPos.z - this.bombPos.z;
      this.inDefuseZone = dx * dx + dz * dz <= 3.5 * 3.5;

      const beepInterval = this.bombTimerSec < 12 ? 0.35 : this.bombTimerSec < 30 ? 0.7 : 1.15;
      this.beepAccum += dt;
      if (this.beepAccum >= beepInterval) {
        this.beepAccum = 0;
        audio.playDefuseBeep();
      }
      const blink = Math.sin(performance.now() * (this.bombTimerSec < 15 ? 0.025 : 0.01)) > 0;
      this.bombLedMat.color.setHex(blink ? 0xff2222 : 0x450a0a);

      if (this.inDefuseZone && interactHeld) {
        this.defuseProgress = clamp(this.defuseProgress + dt / 3.5, 0, 1);
        this.bombRingMat.color.setHex(0x38bdf8);
        if (this.defuseProgress >= 1) {
          this.bombDefused = true;
          this.bombLedMat.color.setHex(0x22c55e);
          this.bombRingMat.color.setHex(0x22c55e);
          audio.playDefuseComplete();
          callbacks.onBombDefused?.();
        }
      } else {
        this.defuseProgress = Math.max(0, this.defuseProgress - dt * 0.35);
        this.bombRingMat.color.setHex(0xef4444);
      }
      return;
    }

    if (this.modeId === 'extraction') {
      for (const c of this.intelCrates) {
        if (c.collected) continue;
        c.mesh.rotation.y += dt * 1.8;
        if (dist3D(playerPos, c.pos) <= 2.4) {
          c.collected = true;
          c.mesh.visible = false;
          this.intelCollected++;
          audio.playWaveClear();
          callbacks.onIntelCollected?.(this.intelCollected, this.intelCrates.length);
        }
      }
      const readyToExtract = this.intelCollected >= this.intelCrates.length;
      this.flareZoneMesh.visible = readyToExtract;
      if (readyToExtract && !this.extractionCompleted) {
        const dFlare = Math.hypot(
          playerPos.x - this.flareZonePos.x,
          playerPos.z - this.flareZonePos.z,
        );
        this.inExtractionZone = dFlare <= 3.8;
        if (this.inExtractionZone) {
          this.extractionProgress = clamp(this.extractionProgress + dt / 6.0, 0, 1);
          if (this.extractionProgress >= 1) {
            this.extractionCompleted = true;
            audio.playDefuseComplete();
            callbacks.onExtractionComplete?.();
          }
        } else {
          this.extractionProgress = Math.max(0, this.extractionProgress - dt * 0.15);
        }
      }
      return;
    }

    if (this.modeId === 'escort') {
      const playerNear =
        Math.hypot(playerPos.x - this.escortPos.x, playerPos.z - this.escortPos.z) <= 6.8;
      const enemyNear = enemyPositions.some(
        (ep) => Math.hypot(ep.x - this.escortPos.x, ep.z - this.escortPos.z) <= 5.2,
      );
      this.escortContested = playerNear && enemyNear;
      const prev = this.escortProgress01;
      this.escortProgress01 = stepEscortPayloadProgress(prev, playerNear, enemyNear, dt);
      this.escortMoving = this.escortProgress01 > prev;

      const sample = this.sampleEscortPath(this.escortProgress01);
      this.escortPos = sample.pos;
      this.escortGroup.position.set(sample.pos.x, 0, sample.pos.z);
      this.escortGroup.rotation.y = sample.yaw;
      this.escortRingMat.color.setHex(
        this.escortContested ? 0xef4444 : this.escortMoving ? 0x22c55e : 0x38bdf8,
      );

      if (prev < 1 && this.escortProgress01 >= 1) {
        audio.playDefuseComplete();
        callbacks.onEscortComplete?.();
      }
      return;
    }

    if (this.modeId === 'koth') {
      const hill = KOTH_HILLS[this.kothHillIndex % KOTH_HILLS.length];
      const playerIn = Math.hypot(playerPos.x - hill.pos.x, playerPos.z - hill.pos.z) <= 4.3;
      const enemyIn = enemyPositions.some(
        (ep) => Math.hypot(ep.x - hill.pos.x, ep.z - hill.pos.z) <= 4.3,
      );
      const next = stepKothHill(
        {
          hillIndex: this.kothHillIndex,
          hillCount: KOTH_HILLS.length,
          rotationTimerSec: this.kothRotateSec,
          playerScore: this.kothPlayerScore,
          enemyScore: this.kothEnemyScore,
        },
        playerIn,
        enemyIn,
        dt,
      );
      this.kothHillIndex = next.hillIndex;
      this.kothRotateSec = next.rotationTimerSec;
      this.kothPlayerScore = next.playerScore;
      this.kothEnemyScore = next.enemyScore;

      const activeHill = KOTH_HILLS[this.kothHillIndex % KOTH_HILLS.length];
      this.kothGroup.position.set(activeHill.pos.x, activeHill.pos.y, activeHill.pos.z);
      const col = playerIn && !enemyIn ? 0x22c55e : enemyIn ? 0xef4444 : 0xf59e0b;
      this.kothRingMat.color.setHex(col);
      this.kothBeaconMat.color.setHex(col);

      if (next.hillRotated) {
        audio.playWaveClear();
        callbacks.onKothRotated?.(activeHill.label);
      }
      return;
    }

    if (this.modeId === 'infected') {
      if (this.mysteryBoxCooldown > 0)
        this.mysteryBoxCooldown = Math.max(0, this.mysteryBoxCooldown - dt);

      // Nearby infected chew down barricades
      for (const b of this.barricades) {
        if (b.hp > 0) {
          const attackers = enemyPositions.filter(
            (ep) => Math.hypot(ep.x - b.pos.x, ep.z - b.pos.z) <= 3.6,
          ).length;
          if (attackers > 0) {
            b.hp = Math.max(0, b.hp - attackers * 14 * dt);
          }
        }
        const frac = clamp(b.hp / b.maxHp, 0.08, 1);
        b.mesh.scale.y = frac;
        b.mesh.position.y = 0.68 * frac;
        b.mat.color.setHex(b.hp > 50 ? 0xb45309 : b.hp > 0 ? 0xd97706 : 0x3f3f46);

        if (b.hp < b.maxHp && dist3D(playerPos, b.pos) <= 3.2) {
          this.interactionPrompt = `[E] REPAIR BARRICADE (${Math.round(b.hp)}%) +$40 CR`;
          if (interactJustPressed) {
            b.hp = b.maxHp;
            audio.playStoreBuy();
            callbacks.onBarricadeRepaired?.();
          }
        }
      }

      // Mystery Weapon Box roll ($250 CR)
      if (dist3D(playerPos, this.mysteryBoxPos) <= 2.9) {
        this.interactionPrompt =
          playerCredits >= MYSTERY_BOX_COST
            ? `[E] MYSTERY WEAPON BOX ($${MYSTERY_BOX_COST} CR)`
            : `MYSTERY WEAPON BOX — NEED $${MYSTERY_BOX_COST} CR`;
        if (
          interactJustPressed &&
          this.mysteryBoxCooldown <= 0 &&
          playerCredits >= MYSTERY_BOX_COST
        ) {
          this.mysteryBoxCooldown = 1.2;
          callbacks.onMysteryBoxRoll?.();
        }
      }
    }
  }

  public getHudState(playerPos: Vec3Tuple): ObjectiveHudState {
    if (this.modeId === 'domination') {
      let targetPos: Vec3Tuple | null = null;
      let bestDist = Infinity;
      for (const p of this.points) {
        if (p.owner === 'player') continue;
        const d = Math.hypot(p.pos.x - playerPos.x, p.pos.z - playerPos.z);
        if (d < bestDist) {
          bestDist = d;
          targetPos = p.pos;
        }
      }
      const bearing = targetPos
        ? Math.atan2(-(targetPos.x - playerPos.x), -(targetPos.z - playerPos.z))
        : null;

      return {
        kind: 'domination',
        playerScore: Math.floor(this.playerScore),
        enemyScore: Math.floor(this.enemyScore),
        points: this.points.map((p) => ({ id: p.id, owner: p.owner, progress: p.progress })),
        capturingPointId: this.capturingPointId,
        bombTimerSec: 0,
        defuseProgress: 0,
        inDefuseZone: false,
        bombDefused: false,
        objectiveBearingRad: bearing,
      };
    }

    if (this.modeId === 'defusal') {
      const bearing = Math.atan2(-(this.bombPos.x - playerPos.x), -(this.bombPos.z - playerPos.z));
      return {
        kind: 'defusal',
        playerScore: 0,
        enemyScore: 0,
        points: [],
        capturingPointId: null,
        bombTimerSec: this.bombTimerSec,
        defuseProgress: this.defuseProgress,
        inDefuseZone: this.inDefuseZone,
        bombDefused: this.bombDefused,
        objectiveBearingRad: bearing,
      };
    }

    if (this.modeId === 'extraction') {
      const nextCrate = this.intelCrates.find((c) => !c.collected);
      const target = nextCrate ? nextCrate.pos : this.flareZonePos;
      return {
        kind: 'extraction',
        playerScore: 0,
        enemyScore: 0,
        points: [],
        capturingPointId: null,
        bombTimerSec: 0,
        defuseProgress: 0,
        inDefuseZone: false,
        bombDefused: false,
        intelCollected: this.intelCollected,
        intelTotal: this.intelCrates.length,
        extractionActive: this.intelCollected >= this.intelCrates.length,
        extractionProgress: this.extractionProgress,
        inExtractionZone: this.inExtractionZone,
        objectiveBearingRad: Math.atan2(-(target.x - playerPos.x), -(target.z - playerPos.z)),
      };
    }

    if (this.modeId === 'escort') {
      return {
        kind: 'escort',
        playerScore: Math.round(this.escortProgress01 * 100),
        enemyScore: 0,
        points: [],
        capturingPointId: null,
        bombTimerSec: 0,
        defuseProgress: 0,
        inDefuseZone: false,
        bombDefused: false,
        escortProgress: Math.round(this.escortProgress01 * 100),
        escortMoving: this.escortMoving,
        escortContested: this.escortContested,
        objectiveBearingRad: Math.atan2(
          -(this.escortPos.x - playerPos.x),
          -(this.escortPos.z - playerPos.z),
        ),
      };
    }

    if (this.modeId === 'koth') {
      const hill = KOTH_HILLS[this.kothHillIndex % KOTH_HILLS.length];
      return {
        kind: 'koth',
        playerScore: Math.floor(this.kothPlayerScore),
        enemyScore: Math.floor(this.kothEnemyScore),
        points: [],
        capturingPointId: null,
        bombTimerSec: 0,
        defuseProgress: 0,
        inDefuseZone: false,
        bombDefused: false,
        kothHillLabel: hill.label,
        kothRotateSec: Math.ceil(this.kothRotateSec),
        objectiveBearingRad: Math.atan2(-(hill.pos.x - playerPos.x), -(hill.pos.z - playerPos.z)),
      };
    }

    if (this.modeId === 'infected') {
      return {
        kind: 'infected',
        playerScore: 0,
        enemyScore: 0,
        points: [],
        capturingPointId: null,
        bombTimerSec: 0,
        defuseProgress: 0,
        inDefuseZone: false,
        bombDefused: false,
        barricadesIntact: this.barricades.filter((b) => b.hp > 0).length,
        barricadesTotal: this.barricades.length,
        mysteryBoxCost: MYSTERY_BOX_COST,
        objectiveBearingRad: Math.atan2(
          -(this.mysteryBoxPos.x - playerPos.x),
          -(this.mysteryBoxPos.z - playerPos.z),
        ),
      };
    }

    return {
      kind: 'none',
      playerScore: 0,
      enemyScore: 0,
      points: [],
      capturingPointId: null,
      bombTimerSec: 0,
      defuseProgress: 0,
      inDefuseZone: false,
      bombDefused: false,
      objectiveBearingRad: null,
    };
  }

  public getRadarBlips(): RadarBlip[] {
    if (this.modeId === 'domination') {
      return this.points.map((p) => ({
        x: p.pos.x,
        z: p.pos.z,
        kind: 'objective',
        label: p.id,
        owner: p.owner,
      }));
    }
    if (this.modeId === 'defusal') {
      return [
        {
          x: this.bombPos.x,
          z: this.bombPos.z,
          kind: 'objective',
          label: 'C4',
          owner: this.bombDefused ? 'player' : 'enemy',
        },
      ];
    }
    if (this.modeId === 'extraction') {
      const blips: RadarBlip[] = this.intelCrates
        .filter((c) => !c.collected)
        .map((c) => ({
          x: c.pos.x,
          z: c.pos.z,
          kind: 'objective',
          label: 'INT',
          owner: 'neutral',
        }));
      if (this.intelCollected >= this.intelCrates.length) {
        blips.push({
          x: this.flareZonePos.x,
          z: this.flareZonePos.z,
          kind: 'objective',
          label: 'EXT',
          owner: 'player',
        });
      }
      return blips;
    }
    if (this.modeId === 'escort') {
      return [
        {
          x: this.escortPos.x,
          z: this.escortPos.z,
          kind: 'objective',
          label: 'APC',
          owner: 'player',
        },
      ];
    }
    if (this.modeId === 'koth') {
      const hill = KOTH_HILLS[this.kothHillIndex % KOTH_HILLS.length];
      return [{ x: hill.pos.x, z: hill.pos.z, kind: 'objective', label: 'HILL', owner: 'neutral' }];
    }
    if (this.modeId === 'infected') {
      return [
        { x: this.mysteryBoxPos.x, z: this.mysteryBoxPos.z, kind: 'supply_drop', label: 'BOX' },
      ];
    }
    return [];
  }

  public dispose(): void {
    this.disposed = true;
    disposeObjectSafe(this.group);
    for (const p of this.points) {
      p.ringMat.dispose();
      p.beaconMat.dispose();
    }
    this.bombLedMat.dispose();
    this.bombRingMat.dispose();
    this.escortRingMat.dispose();
    this.kothRingMat.dispose();
    this.kothBeaconMat.dispose();
    for (const b of this.barricades) b.mat.dispose();
  }
}
