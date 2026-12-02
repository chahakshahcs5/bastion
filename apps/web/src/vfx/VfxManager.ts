import * as THREE from 'three';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import { assetManager } from '../assetSystem/AssetManager';
import type { Vec3Tuple } from '../types/game';
import { ObjectPool, type Poolable } from '../utils/ObjectPool';

interface ParticleItem extends Poolable {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  gravity: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  rotSpeed: number;
}

interface ShockwaveItem extends Poolable {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface FireballItem extends Poolable {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
  rotSpeed: number;
}

interface BeamItem extends Poolable {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  baseRadius: number;
}

interface DecalItem {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  active: boolean;
}

/**
 * Pooled zero-GC Visual Effects system powered by real CC0 transparent PNG VFX sprites
 * (fire, flame, smoke, sparks, flares, shockwave rings, bullet/crack/frost decals, plasma beams).
 */
export class VfxManager {
  public readonly group = new THREE.Group();
  private readonly particles: ObjectPool<ParticleItem>;
  private readonly shockwaves: ObjectPool<ShockwaveItem>;
  private readonly fireballs: ObjectPool<FireballItem>;
  private readonly beams: ObjectPool<BeamItem>;
  private readonly decals: DecalItem[] = [];
  private decalCursor = 0;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];

  private readonly texSmoke1: THREE.Texture;
  private readonly texSmoke4: THREE.Texture;
  private readonly texFire1: THREE.Texture;
  private readonly texFlame1: THREE.Texture;
  private readonly texSpark1: THREE.Texture;
  private readonly texSpark5: THREE.Texture;
  private readonly texCircle2: THREE.Texture;
  private readonly texFlare1: THREE.Texture;
  private readonly texDecalBullet: THREE.Texture;
  private readonly texDecalCrack: THREE.Texture;
  private readonly texDecalFrost: THREE.Texture;
  private readonly texBeamGlow: THREE.Texture;
  private readonly texMuzzlePlasma: THREE.Texture;

  private readonly tmpStart = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpNorm = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    this.group.name = 'VfxEffects';
    scene.add(this.group);

    this.texSmoke1 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.smoke01, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texSmoke4 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.smoke04, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texFire1 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.fire01, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texFlame1 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.flame01, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texSpark1 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.spark01, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texSpark5 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.spark05, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texCircle2 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.circle02, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texFlare1 = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.flare01, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texDecalBullet = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.decalBullet, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texDecalCrack = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.decalCrack, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texDecalFrost = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.decalFrost, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texBeamGlow = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.beamGlow, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });
    this.texMuzzlePlasma = assetManager.loadTexture(ASSET_MANIFEST.vfxTextures.muzzlePlasma, {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
    });

    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    this.ownedGeos.push(ringGeo, beamGeo, decalGeo);

    // 28 pooled surface decals (bullet holes, blast cracks, frost splatters)
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.texDecalBullet,
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const mesh = new THREE.Mesh(decalGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.decals.push({ mesh, material: mat, life: 0, maxLife: 12, active: false });
    }

    this.particles = new ObjectPool<ParticleItem>(220, () => {
      const material = new THREE.SpriteMaterial({
        map: this.texSpark1,
        color: 0xffb84d,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.group.add(sprite);
      return {
        active: false,
        sprite,
        material,
        vel: new THREE.Vector3(),
        gravity: 12,
        life: 0,
        maxLife: 0.4,
        startScale: 0.3,
        endScale: 0.05,
        rotSpeed: 0,
      };
    });

    this.shockwaves = new ObjectPool<ShockwaveItem>(18, () => {
      const material = new THREE.MeshBasicMaterial({
        map: this.texCircle2,
        color: 0xffb44c,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.group.add(mesh);
      return {
        active: false,
        mesh,
        material,
        life: 0,
        maxLife: 0.4,
        maxScale: 5,
      };
    });

    this.fireballs = new ObjectPool<FireballItem>(14, () => {
      const material = new THREE.SpriteMaterial({
        map: this.texFire1,
        color: 0xff7b29,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.group.add(sprite);
      return {
        active: false,
        sprite,
        material,
        life: 0,
        maxLife: 0.35,
        maxScale: 4,
        rotSpeed: 1.4,
      };
    });

    this.beams = new ObjectPool<BeamItem>(12, () => {
      const material = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(beamGeo, material);
      mesh.visible = false;
      this.group.add(mesh);
      return {
        active: false,
        mesh,
        material,
        life: 0,
        maxLife: 0.35,
        baseRadius: 0.045,
      };
    });
  }

  public spawnThrowableTrail(pos: Vec3Tuple, colorHex: number): void {
    const p = this.particles.acquire();
    p.sprite.position.set(pos.x, pos.y, pos.z);
    p.material.map = this.texFlare1;
    p.material.color.setHex(colorHex);
    p.material.blending = THREE.AdditiveBlending;
    p.material.rotation = Math.random() * Math.PI * 2;
    p.vel.set(
      (Math.random() - 0.5) * 0.35,
      0.25 + Math.random() * 0.25,
      (Math.random() - 0.5) * 0.35,
    );
    p.gravity = 0.6;
    p.life = 0;
    p.maxLife = 0.26;
    p.startScale = 0.24;
    p.endScale = 0.03;
    p.rotSpeed = 2.0;
    p.sprite.scale.setScalar(0.24);
    p.sprite.visible = true;
  }

  public spawnImpactBurst(
    pos: Vec3Tuple,
    normal: Vec3Tuple,
    kind: 'concrete' | 'enemy' | 'headshot',
    weaponStyle: 'standard' | 'energy' | 'shotgun' | 'sniper' | 'lmg' | 'suppressed' = 'standard',
  ): void {
    const isEnergy = weaponStyle === 'energy';
    const isShotgun = weaponStyle === 'shotgun';
    const isSniper = weaponStyle === 'sniper';
    const isSuppressed = weaponStyle === 'suppressed';

    const count =
      kind === 'headshot'
        ? 18
        : isEnergy || isSniper
          ? 14
          : isShotgun
            ? 12
            : isSuppressed
              ? 6
              : kind === 'enemy'
                ? 11
                : 8;

    const primaryColor = isEnergy
      ? 0x38bdf8
      : kind === 'headshot'
        ? 0xfacc15
        : isShotgun
          ? 0xff7a29
          : isSniper
            ? 0xfff0b3
            : kind === 'enemy'
              ? 0xff4d2e
              : 0xd0c7b8;

    // Distinct expanding impact shockwave ring for headshots, energy weapons, and heavy snipers
    if (kind === 'headshot' || isEnergy || isSniper) {
      const sw = this.shockwaves.acquire();
      sw.mesh.position.set(
        pos.x + normal.x * 0.04,
        pos.y + normal.y * 0.04,
        pos.z + normal.z * 0.04,
      );
      sw.material.color.setHex(isEnergy ? 0x38bdf8 : kind === 'headshot' ? 0xfde047 : 0xffd27a);
      sw.life = 0;
      sw.maxLife = isEnergy ? 0.28 : 0.22;
      sw.maxScale = isEnergy ? 1.55 : isSniper ? 1.4 : 1.25;
      sw.mesh.scale.setScalar(0.18);
      sw.mesh.visible = true;
    }

    // Fiery blast sprite for shotgun / heavy LMG impacts
    if (isShotgun || (weaponStyle === 'lmg' && kind !== 'concrete')) {
      const fb = this.fireballs.acquire();
      fb.sprite.position.set(pos.x, pos.y, pos.z);
      fb.material.map = this.texFlame1;
      fb.material.color.setHex(0xff8c2b);
      fb.life = 0;
      fb.maxLife = 0.16;
      fb.maxScale = isShotgun ? 0.85 : 0.55;
      fb.rotSpeed = 3.2;
      fb.sprite.scale.setScalar(0.22);
      fb.sprite.visible = true;
    }

    for (let i = 0; i < count; i++) {
      const p = this.particles.acquire();
      const isSpark = (kind === 'concrete' && i < (isShotgun ? 8 : 5)) || isEnergy || isSniper;
      const isDust = kind === 'concrete' && !isSpark;
      p.sprite.position.set(pos.x, pos.y, pos.z);
      p.material.map = isEnergy
        ? i % 2 === 0
          ? this.texFlare1
          : this.texSpark5
        : isDust
          ? this.texSmoke1
          : kind === 'headshot' && i % 3 === 0
            ? this.texFlare1
            : isShotgun && i % 2 === 0
              ? this.texFire1
              : i % 2 === 0
                ? this.texSpark1
                : this.texSpark5;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(
        isEnergy
          ? i % 3 === 0
            ? 0xe0f2fe
            : 0x38bdf8
          : isShotgun && i % 2 === 0
            ? 0xff922b
            : isSpark
              ? 0xffd27d
              : kind === 'headshot' && i % 3 === 0
                ? 0xffffff
                : primaryColor,
      );
      p.material.blending = isDust ? THREE.NormalBlending : THREE.AdditiveBlending;
      const spread = isShotgun ? 7.2 : isEnergy ? 6.4 : 5.2;
      p.vel.set(
        normal.x * (isSpark ? 5.6 : 3.4) + (Math.random() - 0.5) * spread,
        normal.y * 3.4 + 1.4 + Math.random() * (isSniper ? 4.8 : 3.6),
        normal.z * (isSpark ? 5.6 : 3.4) + (Math.random() - 0.5) * spread,
      );
      p.gravity = isEnergy ? 3.5 : isDust ? 6 : 14;
      p.life = 0;
      p.maxLife = isEnergy
        ? 0.28 + Math.random() * 0.16
        : isSpark
          ? 0.22 + Math.random() * 0.14
          : isDust
            ? 0.38 + Math.random() * 0.22
            : 0.24 + Math.random() * 0.18;
      p.startScale = isEnergy ? 0.34 : isShotgun ? 0.36 : isSpark ? 0.26 : isDust ? 0.45 : 0.36;
      p.endScale = isDust ? 0.95 : 0.04;
      p.rotSpeed = (Math.random() - 0.5) * 4;
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
    }
  }

  public spawnRailTrail(
    start: Vec3Tuple,
    end: Vec3Tuple,
    colorHex = 0x38bdf8,
    radius = 0.045,
  ): void {
    this.tmpStart.set(start.x, start.y, start.z);
    this.tmpEnd.set(end.x, end.y, end.z);
    const dist = this.tmpStart.distanceTo(this.tmpEnd);
    if (dist < 0.2) return;

    const b = this.beams.acquire();
    this.tmpMid.copy(this.tmpStart).add(this.tmpEnd).multiplyScalar(0.5);
    this.tmpDir.copy(this.tmpEnd).sub(this.tmpStart).normalize();

    b.mesh.position.copy(this.tmpMid);
    b.mesh.quaternion.setFromUnitVectors(this.upAxis, this.tmpDir);
    b.mesh.scale.set(radius, dist, radius);
    b.material.color.setHex(colorHex);
    b.material.opacity = 0.9;
    b.baseRadius = radius;
    b.life = 0;
    b.maxLife = 0.36;
    b.mesh.visible = true;
  }

  public spawnExplosion(pos: Vec3Tuple, radius: number): void {
    // Inner incandescent flare core
    const core = this.fireballs.acquire();
    core.sprite.position.set(pos.x, pos.y + 0.65, pos.z);
    core.material.map = this.texFlare1;
    core.material.color.setHex(0xfff5d6);
    core.material.rotation = Math.random() * Math.PI * 2;
    core.life = 0;
    core.maxLife = 0.24;
    core.maxScale = Math.max(3.6, radius * 0.72);
    core.rotSpeed = 2.4;
    core.sprite.scale.setScalar(0.65);
    core.sprite.visible = true;

    // Outer fireball plume
    const fb = this.fireballs.acquire();
    fb.sprite.position.set(pos.x, pos.y + 0.85, pos.z);
    fb.material.map = this.texFire1;
    fb.material.color.setHex(0xff7722);
    fb.material.rotation = Math.random() * Math.PI * 2;
    fb.life = 0;
    fb.maxLife = 0.52;
    fb.maxScale = Math.max(5.2, radius * 1.15);
    fb.rotSpeed = -1.6;
    fb.sprite.scale.setScalar(0.9);
    fb.sprite.visible = true;

    // Primary blast shockwave ring
    const sw = this.shockwaves.acquire();
    sw.mesh.position.set(pos.x, pos.y + 0.14, pos.z);
    sw.material.color.setHex(0xffb44c);
    sw.life = 0;
    sw.maxLife = 0.48;
    sw.maxScale = Math.max(5.0, radius * 1.15);
    sw.mesh.scale.setScalar(0.3);
    sw.mesh.visible = true;

    // Secondary crisp white pressure wave
    const sw2 = this.shockwaves.acquire();
    sw2.mesh.position.set(pos.x, pos.y + 0.3, pos.z);
    sw2.material.color.setHex(0xfff1c9);
    sw2.life = 0;
    sw2.maxLife = 0.3;
    sw2.maxScale = Math.max(3.6, radius * 0.82);
    sw2.mesh.scale.setScalar(0.25);
    sw2.mesh.visible = true;

    // Fiery shrapnel, hot sparks & billowing dark smoke sprites
    for (let i = 0; i < 32; i++) {
      const p = this.particles.acquire();
      const isSmoke = i >= 20;
      const isEmber = i < 10;
      p.sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.9,
        pos.y + 0.35 + Math.random() * 0.6,
        pos.z + (Math.random() - 0.5) * 0.9,
      );
      p.material.map = isSmoke
        ? i % 2 === 0
          ? this.texSmoke1
          : this.texSmoke4
        : isEmber
          ? this.texSpark5
          : this.texFlame1;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(
        isSmoke ? 0x383c44 : isEmber ? 0xffe082 : i % 2 === 0 ? 0xff9a2e : 0xff3d14,
      );
      p.material.blending = isSmoke ? THREE.NormalBlending : THREE.AdditiveBlending;
      const angle = Math.random() * Math.PI * 2;
      const spd = isSmoke ? 1.8 + Math.random() * 2.8 : (isEmber ? 8 : 5) + Math.random() * 12;
      p.vel.set(
        Math.cos(angle) * spd,
        (isSmoke ? 3.8 : 5.2) + Math.random() * 7.2,
        Math.sin(angle) * spd,
      );
      p.gravity = isSmoke ? -1.6 : isEmber ? 18 : 15;
      p.life = 0;
      p.maxLife = isSmoke ? 1.15 + Math.random() * 0.5 : 0.4 + Math.random() * 0.38;
      p.startScale = isSmoke ? 1.2 : isEmber ? 0.35 : 0.72;
      p.endScale = isSmoke ? 3.6 : 0.08;
      p.rotSpeed = (Math.random() - 0.5) * 3.0;
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
    }
  }

  public spawnCryoBurst(pos: Vec3Tuple, radius: number): void {
    const fb = this.fireballs.acquire();
    fb.sprite.position.set(pos.x, pos.y + 0.65, pos.z);
    fb.material.map = this.texFlare1;
    fb.material.color.setHex(0x67e8f9);
    fb.life = 0;
    fb.maxLife = 0.42;
    fb.maxScale = Math.max(4.4, radius * 0.9);
    fb.rotSpeed = 1.8;
    fb.sprite.scale.setScalar(0.6);
    fb.sprite.visible = true;

    const sw = this.shockwaves.acquire();
    sw.mesh.position.set(pos.x, pos.y + 0.12, pos.z);
    sw.material.color.setHex(0x22d3ee);
    sw.life = 0;
    sw.maxLife = 0.55;
    sw.maxScale = Math.max(4.5, radius * 1.1);
    sw.mesh.scale.setScalar(0.3);
    sw.mesh.visible = true;

    for (let i = 0; i < 20; i++) {
      const p = this.particles.acquire();
      p.sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.8,
        pos.y + 0.35 + Math.random() * 0.4,
        pos.z + (Math.random() - 0.5) * 0.8,
      );
      p.material.map = i % 2 === 0 ? this.texSmoke4 : this.texSpark1;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(i % 2 === 0 ? 0xa5f3fc : 0x06b6d4);
      p.material.blending = THREE.AdditiveBlending;
      const a = Math.random() * Math.PI * 2;
      const s = 3.2 + Math.random() * 6.5;
      p.vel.set(Math.cos(a) * s, 2.2 + Math.random() * 4.5, Math.sin(a) * s);
      p.gravity = 6;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.35;
      p.startScale = 0.55;
      p.endScale = 0.14;
      p.rotSpeed = (Math.random() - 0.5) * 3;
      p.sprite.scale.setScalar(0.55);
      p.sprite.visible = true;
    }
  }

  public spawnCryoMist(pos: Vec3Tuple, radius: number): void {
    for (let i = 0; i < 3; i++) {
      const p = this.particles.acquire();
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.82;
      p.sprite.position.set(pos.x + Math.cos(a) * r, pos.y + 0.2, pos.z + Math.sin(a) * r);
      p.material.map = this.texSmoke4;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(i % 2 === 0 ? 0x67e8f9 : 0xe0f2fe);
      p.material.blending = THREE.AdditiveBlending;
      p.vel.set(
        (Math.random() - 0.5) * 0.9,
        1.1 + Math.random() * 1.4,
        (Math.random() - 0.5) * 0.9,
      );
      p.gravity = 0.4;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.25;
      p.startScale = 0.65;
      p.endScale = 1.45;
      p.rotSpeed = (Math.random() - 0.5) * 1.5;
      p.sprite.scale.setScalar(0.65);
      p.sprite.visible = true;
    }
  }

  public spawnEmpBurst(pos: Vec3Tuple, radius: number): void {
    const fb = this.fireballs.acquire();
    fb.sprite.position.set(pos.x, pos.y + 0.7, pos.z);
    fb.material.map = this.texFlare1;
    fb.material.color.setHex(0x60a5fa);
    fb.life = 0;
    fb.maxLife = 0.36;
    fb.maxScale = Math.max(5.5, radius * 1.1);
    fb.rotSpeed = 3.0;
    fb.sprite.scale.setScalar(0.8);
    fb.sprite.visible = true;

    for (let r = 0; r < 2; r++) {
      const sw = this.shockwaves.acquire();
      sw.mesh.position.set(pos.x, pos.y + 0.16 + r * 0.45, pos.z);
      sw.material.color.setHex(r === 0 ? 0x3b82f6 : 0x93c5fd);
      sw.life = 0;
      sw.maxLife = 0.45 + r * 0.12;
      sw.maxScale = Math.max(5.5, radius * (1.05 + r * 0.15));
      sw.mesh.scale.setScalar(0.35);
      sw.mesh.visible = true;
    }

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.3;
      const reach = Math.min(5.5, radius * 0.65);
      this.spawnRailTrail(
        { x: pos.x, y: pos.y + 0.5, z: pos.z },
        {
          x: pos.x + Math.cos(a) * reach,
          y: pos.y + 0.4 + Math.random() * 2.2,
          z: pos.z + Math.sin(a) * reach,
        },
        0x93c5fd,
        0.04,
      );
    }
  }

  public spawnSensorPulse(pos: Vec3Tuple, radius: number): void {
    const sw = this.shockwaves.acquire();
    sw.mesh.position.set(pos.x, pos.y + 0.2, pos.z);
    sw.material.color.setHex(0x34d399);
    sw.life = 0;
    sw.maxLife = 0.85;
    sw.maxScale = Math.max(8, radius * 0.75);
    sw.mesh.scale.setScalar(0.3);
    sw.mesh.visible = true;
  }

  public spawnFlashNova(pos: Vec3Tuple): void {
    const fb = this.fireballs.acquire();
    fb.sprite.position.set(pos.x, pos.y + 0.65, pos.z);
    fb.material.map = this.texFlare1;
    fb.material.color.setHex(0xd8f4ff);
    fb.life = 0;
    fb.maxLife = 0.35;
    fb.maxScale = 8.5;
    fb.rotSpeed = 2.5;
    fb.sprite.scale.setScalar(0.8);
    fb.sprite.visible = true;

    const sw = this.shockwaves.acquire();
    sw.mesh.position.set(pos.x, pos.y + 0.15, pos.z);
    sw.material.color.setHex(0x7dd3fc);
    sw.life = 0;
    sw.maxLife = 0.38;
    sw.maxScale = 8.5;
    sw.mesh.scale.setScalar(0.4);
    sw.mesh.visible = true;
  }

  public spawnThermiteEmbers(pos: Vec3Tuple, radius: number): void {
    for (let i = 0; i < 5; i++) {
      const p = this.particles.acquire();
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * radius * 0.78;
      p.sprite.position.set(pos.x + Math.cos(angle) * r, pos.y + 0.15, pos.z + Math.sin(angle) * r);
      p.material.map = i % 2 === 0 ? this.texFlame1 : this.texSpark5;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(i % 2 === 0 ? 0xff7a1a : 0xffd15c);
      p.material.blending = THREE.AdditiveBlending;
      p.vel.set(
        (Math.random() - 0.5) * 1.4,
        2.4 + Math.random() * 2.8,
        (Math.random() - 0.5) * 1.4,
      );
      p.gravity = 1.5;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.25;
      p.startScale = 0.65;
      p.endScale = 0.12;
      p.rotSpeed = (Math.random() - 0.5) * 2.5;
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
    }
  }

  public spawnEnergyRing(pos: Vec3Tuple, colorHex: number): void {
    const sw = this.shockwaves.acquire();
    sw.mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    sw.material.color.setHex(colorHex);
    sw.life = 0;
    sw.maxLife = 0.42;
    sw.maxScale = 2.6;
    sw.mesh.scale.setScalar(0.25);
    sw.mesh.visible = true;
  }

  public spawnFootstepDust(pos: Vec3Tuple): void {
    this.spawnFootstepDustInternal(pos);
  }

  private spawnFootstepDustInternal(pos: Vec3Tuple): void {
    for (let i = 0; i < 3; i++) {
      const p = this.particles.acquire();
      p.sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.35,
        pos.y + 0.12,
        pos.z + (Math.random() - 0.5) * 0.35,
      );
      p.material.map = this.texSmoke1;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.material.color.setHex(0xb8afa2);
      p.material.blending = THREE.NormalBlending;
      p.vel.set(
        (Math.random() - 0.5) * 1.1,
        0.7 + Math.random() * 0.8,
        (Math.random() - 0.5) * 1.1,
      );
      p.gravity = 2.5;
      p.life = 0;
      p.maxLife = 0.34;
      p.startScale = 0.32;
      p.endScale = 0.82;
      p.rotSpeed = (Math.random() - 0.5) * 1.6;
      p.sprite.scale.setScalar(p.startScale);
      p.sprite.visible = true;
    }
  }

  public spawnSurfaceDecal(
    pos: Vec3Tuple,
    normal: Vec3Tuple,
    kind: 'bullet' | 'crack' | 'frost' = 'bullet',
  ): void {
    const d = this.decals[this.decalCursor % this.decals.length];
    this.decalCursor++;
    d.active = true;
    d.life = 0;
    d.maxLife = kind === 'bullet' ? 14 : 18;
    d.material.map =
      kind === 'crack'
        ? this.texDecalCrack
        : kind === 'frost'
          ? this.texDecalFrost
          : this.texDecalBullet;
    d.material.color.setHex(kind === 'frost' ? 0x99f6e4 : kind === 'crack' ? 0x1f2937 : 0x111827);
    d.material.opacity = kind === 'frost' ? 0.72 : 0.85;
    d.material.needsUpdate = true;

    this.tmpNorm.set(normal.x, normal.y, normal.z);
    if (this.tmpNorm.lengthSq() < 0.01) this.tmpNorm.set(0, 1, 0);
    this.tmpNorm.normalize();

    d.mesh.position.set(
      pos.x + this.tmpNorm.x * 0.025,
      pos.y + this.tmpNorm.y * 0.025,
      pos.z + this.tmpNorm.z * 0.025,
    );
    d.mesh.quaternion.setFromUnitVectors(this.zAxis, this.tmpNorm);
    d.mesh.rotateZ(Math.random() * Math.PI * 2);
    const sz = kind === 'crack' ? 1.45 : kind === 'frost' ? 2.1 : 0.26;
    d.mesh.scale.setScalar(sz);
    d.mesh.visible = true;
  }

  public spawnPlasmaBeamPulse(start: Vec3Tuple, end: Vec3Tuple, colorHex = 0x22d3ee): void {
    this.tmpStart.set(start.x, start.y, start.z);
    this.tmpEnd.set(end.x, end.y, end.z);
    this.tmpDir.subVectors(this.tmpEnd, this.tmpStart);
    const len = this.tmpDir.length();
    if (len < 0.1) return;
    this.tmpMid.addVectors(this.tmpStart, this.tmpEnd).multiplyScalar(0.5);

    const b = this.beams.acquire();
    b.mesh.position.copy(this.tmpMid);
    b.mesh.scale.set(0.055, len, 0.055);
    b.mesh.quaternion.setFromUnitVectors(this.upAxis, this.tmpDir.normalize());
    b.material.map = this.texBeamGlow;
    b.material.color.setHex(colorHex);
    b.material.opacity = 0.92;
    b.material.needsUpdate = true;
    b.baseRadius = 0.055;
    b.life = 0;
    b.maxLife = 0.12;
    b.mesh.visible = true;

    // Impact plasma flare
    const p = this.particles.acquire();
    p.sprite.position.set(end.x, end.y, end.z);
    p.material.map = this.texMuzzlePlasma;
    p.material.color.setHex(colorHex);
    p.material.blending = THREE.AdditiveBlending;
    p.vel.set((Math.random() - 0.5) * 1.5, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 1.5);
    p.gravity = 2;
    p.life = 0;
    p.maxLife = 0.22;
    p.startScale = 0.45;
    p.endScale = 0.08;
    p.rotSpeed = 3.2;
    p.sprite.scale.setScalar(0.45);
    p.sprite.visible = true;
  }

  public update(dt: number): void {
    for (const p of this.particles.items) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      if (p.sprite.position.y < 0.05) {
        p.sprite.position.y = 0.05;
        p.vel.y *= -0.3;
      }
      const s = p.startScale + (p.endScale - p.startScale) * t;
      p.sprite.scale.setScalar(Math.max(0.04, s));
      p.material.rotation += p.rotSpeed * dt;
      p.material.opacity = (1 - t) * 0.9;
    }

    for (const sw of this.shockwaves.items) {
      if (!sw.active) continue;
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const t = sw.life / sw.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      sw.mesh.scale.setScalar(0.3 + eased * sw.maxScale);
      sw.material.opacity = (1 - t) * 0.88;
    }

    for (const fb of this.fireballs.items) {
      if (!fb.active) continue;
      fb.life += dt;
      if (fb.life >= fb.maxLife) {
        fb.active = false;
        fb.sprite.visible = false;
        continue;
      }
      const t = fb.life / fb.maxLife;
      const eased = 1 - Math.pow(1 - t, 2);
      fb.sprite.scale.setScalar(0.5 + eased * fb.maxScale);
      fb.material.rotation += fb.rotSpeed * dt;
      fb.material.opacity = (1 - t) * 0.92;
    }

    for (const b of this.beams.items) {
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.maxLife) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      const t = b.life / b.maxLife;
      const rad = b.baseRadius * (1 + t * 1.4);
      b.mesh.scale.x = rad;
      b.mesh.scale.z = rad;
      b.material.opacity = (1 - t) * 0.85;
    }

    for (const d of this.decals) {
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const rem = d.maxLife - d.life;
      if (rem < 2.0) {
        d.material.opacity = Math.max(0, (rem / 2.0) * 0.82);
      }
    }
  }

  public reset(): void {
    this.particles.releaseAll((p) => {
      p.sprite.visible = false;
    });
    this.shockwaves.releaseAll((sw) => {
      sw.mesh.visible = false;
    });
    this.fireballs.releaseAll((fb) => {
      fb.sprite.visible = false;
    });
    this.beams.releaseAll((b) => {
      b.mesh.visible = false;
    });
    for (const d of this.decals) {
      d.active = false;
      d.mesh.visible = false;
    }
  }

  public dispose(): void {
    this.particles.items.forEach((p) => p.material.dispose());
    this.shockwaves.items.forEach((sw) => sw.material.dispose());
    this.fireballs.items.forEach((fb) => fb.material.dispose());
    this.beams.items.forEach((b) => b.material.dispose());
    this.decals.forEach((d) => d.material.dispose());
    this.ownedGeos.forEach((g) => g.dispose());
  }
}
