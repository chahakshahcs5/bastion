import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST, getThrowableAssetKey } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import { getThrowableById } from '../data/ThrowablesCatalog';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ThrowableType, Vec3Tuple } from '../types/game';
import { dist3D } from '../utils/MathUtils';
import type { VfxManager } from '../vfx/VfxManager';

interface ActiveProjectile {
  type: ThrowableType | 'cluster_sub';
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuseTimer: number;
  bounces: number;
  trailAccum: number;
  trailColor: number;
}

/**
 * Builds a distinct, immediately recognizable 3D visual model for each of the
 * 8 throwables (combining local GLB shells with unmistakable color-coded bands,
 * cooling fins, thermal cores, EMP coils, or recon radar orbs).
 * Reused identically in-flight AND inside the Armory 3D Showroom Preview.
 */
export function buildThrowableVisualGroup(
  type: ThrowableType,
  scaleMult = 1.0,
): THREE.Group {
  const def = getThrowableById(type);
  const root = new THREE.Group();
  const ownedMats: THREE.Material[] = [];

  const accentGlowMat = new THREE.MeshStandardMaterial({
    color: def.accentHex,
    emissive: def.accentHex,
    emissiveIntensity: 1.8,
    roughness: 0.2,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: def.colorHex,
    roughness: 0.38,
    metalness: 0.55,
  });
  ownedMats.push(accentGlowMat, trimMat);

  // Instant silhouette fallback while GLB decodes
  const fallback = new THREE.Group();
  const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.18, 12), trimMat);
  fallback.add(bodyMesh);
  root.add(fallback);

  // Distinct signature 3D hardware details per throwable so NO two throwables look alike
  const badgeGroup = new THREE.Group();
  if (type === 'frag') {
    // Crimson hazard band + heavy steel safety spoon
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.014, 8, 18), accentGlowMat);
    ring.rotation.x = Math.PI / 2;
    const spoon = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.14, 0.04), trimMat);
    spoon.position.set(0.085, 0.02, 0);
    badgeGroup.add(ring, spoon);
  } else if (type === 'flash') {
    // Dual strobe light rings + top vent ports
    for (const y of [-0.045, 0.045]) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.013, 8, 18), accentGlowMat);
      r.rotation.x = Math.PI / 2;
      r.position.y = y;
      badgeGroup.add(r);
    }
  } else if (type === 'smoke') {
    // Tall smoke canister vents + bright emerald stripe
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 14), accentGlowMat);
    const topVent = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.068, 0.04, 12), trimMat);
    topVent.position.y = 0.11;
    badgeGroup.add(band, topVent);
  } else if (type === 'thermite') {
    // Tall molten thermal cell with 4 glowing orange plasma heat-bars
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.17, 0.022), accentGlowMat);
      bar.position.set(Math.cos(a) * 0.072, 0, Math.sin(a) * 0.072);
      badgeGroup.add(bar);
    }
  } else if (type === 'cryo') {
    // Cryogenic frost canister with 3 swept ice fins + glowing cyan core
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.065), accentGlowMat);
      fin.position.set(Math.cos(a) * 0.082, 0, Math.sin(a) * 0.082);
      fin.rotation.y = -a;
      badgeGroup.add(fin);
    }
  } else if (type === 'cluster') {
    // 4 protruding golden sub-munition pods belted around central core
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.044, 0), accentGlowMat);
      pod.position.set(Math.cos(a) * 0.078, 0, Math.sin(a) * 0.078);
      badgeGroup.add(pod);
    }
  } else if (type === 'emp') {
    // Twin tilted gyroscopic electric-violet arc coils
    const coilA = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.012, 8, 20), accentGlowMat);
    coilA.rotation.set(Math.PI / 3, 0, 0);
    const coilB = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.012, 8, 20), accentGlowMat);
    coilB.rotation.set(-Math.PI / 3, Math.PI / 2, 0);
    badgeGroup.add(coilA, coilB);
  } else if (type === 'sensor') {
    // Recon sensor dart spike + glowing emerald radar beacon orb
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 12), accentGlowMat);
    orb.position.y = 0.09;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 8), trimMat);
    spike.rotation.x = Math.PI;
    spike.position.y = -0.1;
    badgeGroup.add(orb, spike);
  }
  root.add(badgeGroup);
  root.scale.setScalar(scaleMult);
  root.userData.ownedMats = ownedMats;

  // Mount real local GLB shell per throwable type
  const assetKey = getThrowableAssetKey(type);
  const url =
    type === 'sensor' ? ASSET_MANIFEST.gadgets.sensorAntenna : ASSET_MANIFEST.throwables[assetKey];
  void assetManager
    .instantiateStatic(url, {
      targetMaxDim: type === 'thermite' || type === 'smoke' ? 0.27 : 0.23,
      groundBottom: false,
      tintHex: def.colorHex,
      tintStrength: 0.58,
      emissiveHex: def.accentHex,
      emissiveIntensity: 0.15,
    })
    .then((model) => {
      if (root.userData.disposed) {
        disposeObjectSafe(model);
        return;
      }
      if (type === 'thermite') {
        model.scale.set(0.86, 1.32, 0.86);
      } else if (type === 'cluster') {
        model.scale.set(1.18, 1.05, 1.18);
      }
      root.add(model);
      fallback.visible = false;
    })
    .catch(() => {});

  return root;
}

interface ActiveSmokeCloud {
  mesh: THREE.Group;
  center: Vec3Tuple;
  radius: number;
  timer: number;
  maxTime: number;
}

interface ActiveThermitePool {
  mesh: THREE.Mesh;
  center: Vec3Tuple;
  radius: number;
  dps: number;
  timer: number;
  tickAccum: number;
  emberAccum: number;
}

interface ActiveCryoField {
  mesh: THREE.Mesh;
  center: Vec3Tuple;
  radius: number;
  timer: number;
  tickAccum: number;
  mistAccum: number;
}

interface ActiveSensorBeacon {
  mesh: THREE.Group;
  center: Vec3Tuple;
  radius: number;
  timer: number;
  pulseAccum: number;
}

export interface ThrowableCallbacks {
  onFragExplode: (pos: Vec3Tuple, radius: number, damage: number) => void;
  onFlashDetonate: (pos: Vec3Tuple, radius: number, damage: number) => void;
  onThermiteTick: (pos: Vec3Tuple, radius: number, damage: number) => void;
  onCryoFreeze: (pos: Vec3Tuple, radius: number, damage: number) => void;
  onEmpDetonate: (pos: Vec3Tuple, radius: number, damage: number) => void;
  onSensorPulse: (pos: Vec3Tuple, radius: number) => void;
}

/**
 * Manages all 8 tactical throwables (Frag, Flashbang, Smoke, Thermite,
 * Cryo Cell, Cluster Frag, EMP Disruptor, Recon Sensor Dart) with
 * physics-bouncing arcs, sub-munition splitting, volumetric smoke LOS blocking,
 * incendiary thermite pools, cryogenic slow fields, and pulsing recon darts.
 */
export class ThrowableManager {
  public readonly group = new THREE.Group();
  private readonly projectiles: ActiveProjectile[] = [];
  private readonly smokes: ActiveSmokeCloud[] = [];
  private readonly thermites: ActiveThermitePool[] = [];
  private readonly cryos: ActiveCryoField[] = [];
  private readonly sensors: ActiveSensorBeacon[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private readonly bodyGeo: THREE.CylinderGeometry;
  private readonly capGeo: THREE.CylinderGeometry;
  private readonly subGeo: THREE.OctahedronGeometry;
  private readonly discGeo: THREE.CircleGeometry;
  private readonly sensorGeo: THREE.CylinderGeometry;
  private readonly thermiteMat: THREE.MeshBasicMaterial;
  private readonly cryoMat: THREE.MeshBasicMaterial;
  private readonly sensorMat: THREE.MeshBasicMaterial;
  private readonly smokeSpriteMatA: THREE.SpriteMaterial;
  private readonly smokeSpriteMatB: THREE.SpriteMaterial;

  constructor(scene: THREE.Scene) {
    this.group.name = 'Throwables';
    scene.add(this.group);

    this.bodyGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.17, 10);
    this.capGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.04, 8);
    this.subGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.discGeo = new THREE.CircleGeometry(1.0, 22);
    this.sensorGeo = new THREE.CylinderGeometry(0.08, 0.12, 0.24, 10);
    this.sharedGeos.push(
      this.bodyGeo,
      this.capGeo,
      this.subGeo,
      this.discGeo,
      this.sensorGeo,
    );

    this.thermiteMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.cryoMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sensorMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.9,
    });
    this.smokeSpriteMatA = new THREE.SpriteMaterial({
      color: 0xd4d8de,
      map: assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.smoke01, {
        isColor: true,
        clamp: true,
        maxAnisotropy: 1,
      }),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.smokeSpriteMatB = new THREE.SpriteMaterial({
      color: 0xcbd2db,
      map: assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.smoke04, {
        isColor: true,
        clamp: true,
        maxAnisotropy: 1,
      }),
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    this.sharedMats.push(
      this.thermiteMat,
      this.cryoMat,
      this.sensorMat,
      this.smokeSpriteMatA,
      this.smokeSpriteMatB,
    );
  }

  public throwItem(
    type: ThrowableType,
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    audio: AudioEngine,
    physics?: PhysicsWorld,
  ): void {
    const def = getThrowableById(type);
    const holder = buildThrowableVisualGroup(type, 1.0);

    // Compute right-hand throw release point safely clamped before nearby walls
    const dirVec = new THREE.Vector3(dir.x, dir.y, dir.z).normalize();
    const rightVec = new THREE.Vector3(0, 1, 0).cross(dirVec);
    if (rightVec.lengthSq() < 0.001) {
      rightVec.set(1, 0, 0);
    } else {
      rightVec.normalize().negate(); // camera right
    }
    const desiredStart = new THREE.Vector3(
      origin.x + rightVec.x * 0.16 + dirVec.x * 0.42,
      origin.y - 0.08 + dirVec.y * 0.42,
      origin.z + rightVec.z * 0.16 + dirVec.z * 0.42,
    );

    if (physics) {
      const toStart = desiredStart.clone().sub(new THREE.Vector3(origin.x, origin.y, origin.z));
      const dLen = toStart.length();
      if (dLen > 0.01) {
        const n = toStart.clone().divideScalar(dLen);
        const wallHit = physics.castWorldRay(origin, { x: n.x, y: n.y, z: n.z }, dLen + 0.12);
        if (wallHit) {
          const safeDist = Math.max(0.08, wallHit.distance - 0.12);
          desiredStart.set(
            origin.x + n.x * safeDist,
            origin.y + n.y * safeDist,
            origin.z + n.z * safeDist,
          );
        }
      }
    }

    holder.position.copy(desiredStart);
    this.group.add(holder);

    // Natural ballistic parabola: smooth pitch-aware lob lift that respects aiming down/up
    const throwSpeed =
      type === 'sensor'
        ? 23.5
        : type === 'thermite' || type === 'cryo'
          ? 19.2
          : 17.8;
    const horizontalFactor = Math.max(0, 1 - Math.abs(dirVec.y) * 1.15);
    const upwardLift = type === 'sensor' ? 1.4 * horizontalFactor : 2.35 * horizontalFactor;
    const vel = new THREE.Vector3(
      dirVec.x * throwSpeed,
      dirVec.y * throwSpeed + upwardLift,
      dirVec.z * throwSpeed,
    );

    this.projectiles.push({
      type,
      mesh: holder,
      pos: desiredStart,
      vel,
      fuseTimer: def.fuseTime,
      bounces: 0,
      trailAccum: 0,
      trailColor: def.accentHex,
    });

    audio.playGrenadeThrow();
  }

  private spawnClusterBomblets(pos: Vec3Tuple): void {
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.random() * 0.4;
      const holder = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      const mesh = new THREE.Mesh(this.subGeo, mat);
      holder.add(mesh);
      holder.userData.ownedMats = [mat];
      const start = new THREE.Vector3(pos.x, pos.y + 0.35, pos.z);
      holder.position.copy(start);
      this.group.add(holder);

      this.projectiles.push({
        type: 'cluster_sub',
        mesh: holder,
        pos: start,
        vel: new THREE.Vector3(
          Math.cos(angle) * (5.5 + Math.random() * 2.5),
          5.8 + Math.random() * 2.4,
          Math.sin(angle) * (5.5 + Math.random() * 2.5),
        ),
        fuseTimer: 0.48 + i * 0.08,
        bounces: 0,
        trailAccum: 0,
        trailColor: 0xfacc15,
      });
    }
  }

  public isRayBlockedBySmoke(from: Vec3Tuple, to: Vec3Tuple): boolean {
    if (this.smokes.length === 0) return false;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq < 0.001) return false;

    for (const s of this.smokes) {
      const t = Math.max(
        0,
        Math.min(
          1,
          ((s.center.x - from.x) * dx +
            (s.center.y + 1.4 - from.y) * dy +
            (s.center.z - from.z) * dz) /
            lenSq,
        ),
      );
      const px = from.x + dx * t;
      const py = from.y + dy * t;
      const pz = from.z + dz * t;
      if (
        dist3D(
          { x: px, y: py, z: pz },
          { x: s.center.x, y: s.center.y + 1.4, z: s.center.z },
        ) <
        s.radius * 0.72
      ) {
        return true;
      }
    }
    return false;
  }

  public update(
    dt: number,
    physics: PhysicsWorld,
    audio: AudioEngine,
    vfx: VfxManager,
    callbacks: ThrowableCallbacks,
  ): void {
    // 1. Update flying/bouncing projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.fuseTimer -= dt;
      p.vel.y -= 18.8 * dt;

      const impactDetonates =
        p.type === 'thermite' || p.type === 'cryo' || p.type === 'sensor';

      const stepDist = p.vel.length() * dt;
      if (stepDist > 0.001) {
        const dir = p.vel.clone().normalize();
        const hit = physics.castWorldRay(
          { x: p.pos.x, y: p.pos.y, z: p.pos.z },
          { x: dir.x, y: dir.y, z: dir.z },
          stepDist + 0.11,
        );
        if (hit) {
          p.pos.set(
            hit.point.x + hit.normal.x * 0.09,
            hit.point.y + hit.normal.y * 0.09,
            hit.point.z + hit.normal.z * 0.09,
          );
          const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
          p.vel.reflect(n).multiplyScalar(0.42);
          if (p.vel.length() > 1.6 && p.bounces < 4) {
            audio.playGrenadeBounce();
          }
          p.bounces++;

          if (impactDetonates) {
            p.fuseTimer = 0;
          }
        } else {
          p.pos.addScaledVector(p.vel, dt);
        }
      }

      if (p.pos.y < 0.09) {
        p.pos.y = 0.09;
        if (p.vel.y < -1.4) {
          p.vel.y = -p.vel.y * 0.38;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
          if (p.bounces < 4) audio.playGrenadeBounce();
          p.bounces++;
        } else {
          p.vel.y = 0;
          p.vel.x *= 0.84;
          p.vel.z *= 0.84;
        }
        if (impactDetonates) p.fuseTimer = 0;
      }

      p.mesh.position.copy(p.pos);
      if (p.vel.lengthSq() > 0.2) {
        p.mesh.rotation.x += dt * 7.5;
        p.mesh.rotation.z += dt * 4.5;
      }

      // Distinct color-coded flight arc trail
      p.trailAccum += dt;
      if (p.trailAccum >= 0.032 && p.vel.lengthSq() > 1.2) {
        p.trailAccum = 0;
        vfx.spawnThrowableTrail({ x: p.pos.x, y: p.pos.y, z: p.pos.z }, p.trailColor);
      }

      if (p.fuseTimer <= 0) {
        const posTuple: Vec3Tuple = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
        this.detonate(p.type, posTuple, audio, vfx, callbacks);
        this.disposeProjectileMesh(p.mesh);
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 2. Update volumetric smoke clouds
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.timer -= dt;
      if (s.timer <= 0) {
        this.group.remove(s.mesh);
        this.smokes.splice(i, 1);
        continue;
      }
      const age = s.maxTime - s.timer;
      const grow = Math.min(1, age / 0.7);
      const fade = Math.min(1, s.timer / 1.4);
      const scale = s.radius * 0.42 * (0.35 + grow * 0.65) * (0.7 + fade * 0.3);
      s.mesh.scale.setScalar(scale);
      s.mesh.rotation.y += dt * 0.22;
    }

    // 3. Update burning thermite pools
    for (let i = this.thermites.length - 1; i >= 0; i--) {
      const th = this.thermites[i];
      th.timer -= dt;
      if (th.timer <= 0) {
        this.group.remove(th.mesh);
        this.thermites.splice(i, 1);
        continue;
      }
      th.tickAccum += dt;
      if (th.tickAccum >= 0.35) {
        th.tickAccum = 0;
        callbacks.onThermiteTick(th.center, th.radius, th.dps * 0.35);
      }
      th.emberAccum += dt;
      if (th.emberAccum >= 0.14) {
        th.emberAccum = 0;
        vfx.spawnThermiteEmbers(th.center, th.radius);
      }
      const pulse = 0.94 + Math.sin(performance.now() * 0.015) * 0.08;
      th.mesh.scale.setScalar(th.radius * pulse);
    }

    // 4. Update cryogenic slow fields
    for (let i = this.cryos.length - 1; i >= 0; i--) {
      const c = this.cryos[i];
      c.timer -= dt;
      if (c.timer <= 0) {
        this.group.remove(c.mesh);
        this.cryos.splice(i, 1);
        continue;
      }
      c.tickAccum += dt;
      if (c.tickAccum >= 0.45) {
        c.tickAccum = 0;
        callbacks.onCryoFreeze(c.center, c.radius, 7);
      }
      c.mistAccum += dt;
      if (c.mistAccum >= 0.18) {
        c.mistAccum = 0;
        vfx.spawnCryoMist(c.center, c.radius);
      }
      const pulse = 0.95 + Math.sin(performance.now() * 0.008) * 0.05;
      c.mesh.scale.setScalar(c.radius * pulse);
    }

    // 5. Update active sensor beacons
    for (let i = this.sensors.length - 1; i >= 0; i--) {
      const sn = this.sensors[i];
      sn.timer -= dt;
      if (sn.timer <= 0) {
        sn.mesh.userData.disposed = true;
        disposeObjectSafe(sn.mesh);
        this.group.remove(sn.mesh);
        this.sensors.splice(i, 1);
        continue;
      }
      sn.mesh.rotation.y += dt * 4.5;
      sn.pulseAccum += dt;
      if (sn.pulseAccum >= 2.2) {
        sn.pulseAccum = 0;
        vfx.spawnSensorPulse(sn.center, sn.radius);
        callbacks.onSensorPulse(sn.center, sn.radius);
      }
    }
  }

  private detonate(
    type: ThrowableType | 'cluster_sub',
    pos: Vec3Tuple,
    audio: AudioEngine,
    vfx: VfxManager,
    callbacks: ThrowableCallbacks,
  ): void {
    if (type === 'cluster_sub') {
      audio.playExplosion();
      vfx.spawnExplosion(pos, 4.8);
      callbacks.onFragExplode(pos, 5.2, 80);
      return;
    }

    const def = getThrowableById(type);
    if (type === 'frag') {
      audio.playExplosion();
      vfx.spawnExplosion(pos, def.radius);
      callbacks.onFragExplode(pos, def.radius, def.damage);
    } else if (type === 'cluster') {
      audio.playExplosion();
      vfx.spawnExplosion(pos, def.radius);
      callbacks.onFragExplode(pos, def.radius, def.damage);
      this.spawnClusterBomblets(pos);
    } else if (type === 'flash') {
      audio.playFlashbang();
      vfx.spawnFlashNova(pos);
      callbacks.onFlashDetonate(pos, def.radius, def.damage);
    } else if (type === 'smoke') {
      audio.playSmokeDeploy();
      this.spawnSmokeCloud(pos, def.radius);
    } else if (type === 'thermite') {
      audio.playThermiteIgnite();
      this.spawnThermitePool(pos, def.radius, def.damage);
    } else if (type === 'cryo') {
      audio.playFlashbang();
      vfx.spawnCryoBurst(pos, def.radius);
      callbacks.onCryoFreeze(pos, def.radius, def.damage);
      this.spawnCryoField(pos, def.radius);
    } else if (type === 'emp') {
      audio.playFlashbang();
      vfx.spawnEmpBurst(pos, def.radius);
      callbacks.onEmpDetonate(pos, def.radius, def.damage);
    } else if (type === 'sensor') {
      audio.playSmokeDeploy();
      vfx.spawnSensorPulse(pos, def.radius);
      callbacks.onSensorPulse(pos, def.radius);
      this.spawnSensorBeacon(pos, def.radius);
    }
  }

  private spawnSmokeCloud(pos: Vec3Tuple, radius: number): void {
    const cluster = new THREE.Group();
    cluster.position.set(pos.x, pos.y + 1.35, pos.z);
    const offsets: [number, number, number, number][] = [
      [0, 0.1, 0, 3.2],
      [0.9, -0.15, 0.55, 2.7],
      [-0.85, -0.1, 0.65, 2.7],
      [0.5, 0.45, -0.8, 2.55],
      [-0.65, 0.35, -0.7, 2.45],
      [0.1, 0.75, 0.15, 2.3],
    ];
    offsets.forEach(([ox, oy, oz, sc], idx) => {
      const sprite = new THREE.Sprite(idx % 2 === 0 ? this.smokeSpriteMatA : this.smokeSpriteMatB);
      sprite.position.set(ox, oy, oz);
      sprite.scale.set(sc, sc, 1);
      cluster.add(sprite);
    });
    this.group.add(cluster);
    this.smokes.push({
      mesh: cluster,
      center: { ...pos },
      radius,
      timer: 8.0,
      maxTime: 8.0,
    });
  }

  private spawnThermitePool(pos: Vec3Tuple, radius: number, dps: number): void {
    const disc = new THREE.Mesh(this.discGeo, this.thermiteMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(pos.x, pos.y + 0.06, pos.z);
    disc.scale.setScalar(radius);
    this.group.add(disc);
    this.thermites.push({
      mesh: disc,
      center: { ...pos },
      radius,
      dps,
      timer: 5.5,
      tickAccum: 0,
      emberAccum: 0,
    });
  }

  private spawnCryoField(pos: Vec3Tuple, radius: number): void {
    const disc = new THREE.Mesh(this.discGeo, this.cryoMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(pos.x, pos.y + 0.07, pos.z);
    disc.scale.setScalar(radius);
    this.group.add(disc);
    this.cryos.push({
      mesh: disc,
      center: { ...pos },
      radius,
      timer: 5.5,
      tickAccum: 0,
      mistAccum: 0,
    });
  }

  private spawnSensorBeacon(pos: Vec3Tuple, radius: number): void {
    const holder = new THREE.Group();
    const fallback = new THREE.Mesh(this.sensorGeo, this.sensorMat);
    fallback.position.y = 0.12;
    holder.add(fallback);
    holder.position.set(pos.x, pos.y + 0.02, pos.z);
    this.group.add(holder);

    void assetManager
      .instantiateStatic(ASSET_MANIFEST.gadgets.sensorAntenna, {
        targetHeight: 0.65,
        groundBottom: true,
        tintHex: 0x34d399,
        tintStrength: 0.35,
      })
      .then((model) => {
        if (holder.userData.disposed) {
          disposeObjectSafe(model);
          return;
        }
        holder.add(model);
        fallback.visible = false;
      })
      .catch(() => {});

    this.sensors.push({
      mesh: holder,
      center: { ...pos },
      radius,
      timer: 9.0,
      pulseAccum: 0,
    });
  }

  private disposeProjectileMesh(g: THREE.Group): void {
    g.userData.disposed = true;
    disposeObjectSafe(g);
    const mats = g.userData.ownedMats as THREE.Material[] | undefined;
    mats?.forEach((m) => m.dispose());
  }

  public reset(): void {
    for (const p of this.projectiles) {
      this.disposeProjectileMesh(p.mesh);
      this.group.remove(p.mesh);
    }
    this.projectiles.length = 0;

    for (const s of this.smokes) this.group.remove(s.mesh);
    this.smokes.length = 0;

    for (const th of this.thermites) this.group.remove(th.mesh);
    this.thermites.length = 0;

    for (const c of this.cryos) this.group.remove(c.mesh);
    this.cryos.length = 0;

    for (const sn of this.sensors) {
      sn.mesh.userData.disposed = true;
      disposeObjectSafe(sn.mesh);
      this.group.remove(sn.mesh);
    }
    this.sensors.length = 0;
  }

  public dispose(): void {
    this.reset();
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
  }
}
