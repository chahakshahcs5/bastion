import * as THREE from 'three';
import { ASSET_MANIFEST, getWorldPbrPreset } from '../assetSystem/AssetManifest';
import { assetManager } from '../assetSystem/AssetManager';
import { ALL_ENEMY_ARCHETYPES, ENEMY_CATALOG } from '../data/EnemyCatalog';
import { WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { EnemyArchetype, WorldLayoutStyle, WorldThemePalette } from '../types/game';
import { createSeededRandom } from '../utils/MathUtils';

export interface MaterialLibrary {
  concreteWall: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  concreteAccent: THREE.MeshStandardMaterial;
  courtyardPaver: THREE.MeshStandardMaterial;
  interiorFloor: THREE.MeshStandardMaterial;
  rooftopDeck: THREE.MeshStandardMaterial;
  stairTread: THREE.MeshStandardMaterial;
  steelDark: THREE.MeshStandardMaterial;
  steelTrim: THREE.MeshStandardMaterial;
  hazardBarrier: THREE.MeshStandardMaterial;
  crateBody: THREE.MeshStandardMaterial;
  canyonRock: THREE.MeshStandardMaterial;
  windowGlass: THREE.MeshPhysicalMaterial;
  oceanWater: THREE.MeshStandardMaterial;
  moltenLava: THREE.MeshStandardMaterial;
  energyShield: THREE.MeshBasicMaterial;
  emissiveLamp: THREE.MeshStandardMaterial;
  emissiveBeacon: THREE.MeshStandardMaterial;
  barrelRed: THREE.MeshStandardMaterial;
  barrelHazard: THREE.MeshStandardMaterial;
  containerBlue: THREE.MeshStandardMaterial;
  containerRust: THREE.MeshStandardMaterial;
  apcHull: THREE.MeshStandardMaterial;
  rubberTire: THREE.MeshStandardMaterial;
  weaponReceiver: THREE.MeshStandardMaterial;
  weaponBarrel: THREE.MeshStandardMaterial;
  weaponPolymer: THREE.MeshStandardMaterial;
  weaponOpticGlow: THREE.MeshBasicMaterial;
  shellBrass: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  enemyMaterials: Record<
    EnemyArchetype,
    {
      armor: THREE.MeshStandardMaterial;
      undersuit: THREE.MeshStandardMaterial;
      visor: THREE.MeshStandardMaterial;
      accent: THREE.MeshStandardMaterial;
    }
  >;
  enemyHitFlash: THREE.MeshStandardMaterial;
  applyWorldPalette: (palette: WorldThemePalette, layoutStyle?: WorldLayoutStyle) => void;
  dispose: () => void;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeConcreteTextures(
  seed: number,
  baseHex: [number, number, number],
  panelGrid: boolean,
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const size = 256;
  const rand = createSeededRandom(seed);

  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  ctx.fillStyle = `rgb(${baseHex[0]}, ${baseHex[1]}, ${baseHex[2]})`;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const delta = Math.floor((rand() - 0.5) * 32);
    const w = 1 + Math.floor(rand() * 2);
    const h = 1 + Math.floor(rand() * 2);
    const r = Math.min(255, Math.max(0, baseHex[0] + delta));
    const g = Math.min(255, Math.max(0, baseHex[1] + delta));
    const b = Math.min(255, Math.max(0, baseHex[2] + delta));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, w, h);

    const bv = Math.min(255, Math.max(0, 128 + delta * 2));
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, w, h);
  }

  for (let i = 0; i < 24; i++) {
    const x = rand() * size;
    const w = 3 + rand() * 14;
    const alpha = 0.03 + rand() * 0.05;
    ctx.fillStyle =
      rand() > 0.5 ? `rgba(25,22,18,${alpha})` : `rgba(245,240,230,${alpha * 0.7})`;
    ctx.fillRect(x, 0, w, size);
  }

  if (panelGrid) {
    ctx.strokeStyle = 'rgba(26,24,22,0.34)';
    ctx.lineWidth = 2;
    bCtx.strokeStyle = 'rgb(52,52,52)';
    bCtx.lineWidth = 2;

    const step = 128;
    for (let p = 0; p < size; p += step) {
      ctx.beginPath();
      ctx.moveTo(0, p + 1);
      ctx.lineTo(size, p + 1);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p + 1, 0);
      ctx.lineTo(p + 1, size);
      ctx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(0, p + 1);
      bCtx.lineTo(size, p + 1);
      bCtx.stroke();

      bCtx.beginPath();
      bCtx.moveTo(p + 1, 0);
      bCtx.lineTo(p + 1, size);
      bCtx.stroke();
    }

    const holes = [
      [32, 32],
      [96, 32],
      [32, 96],
      [96, 96],
      [160, 32],
      [224, 32],
      [160, 96],
      [224, 96],
      [32, 160],
      [96, 160],
      [32, 224],
      [96, 224],
      [160, 160],
      [224, 160],
      [160, 224],
      [224, 224],
    ];
    for (const [hx, hy] of holes) {
      ctx.fillStyle = 'rgba(26,24,22,0.52)';
      ctx.beginPath();
      ctx.arc(hx, hy, 3, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = 'rgb(30,30,30)';
      bCtx.beginPath();
      bCtx.arc(hx, hy, 3, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  return { albedo, bump };
}

function makeCourtyardPaverTextures(
  seed: number,
  groutHex: string,
  tileTint: [number, number, number],
): {
  albedo: HTMLCanvasElement;
  bump: HTMLCanvasElement;
} {
  const size = 256;
  const rand = createSeededRandom(seed);
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  ctx.fillStyle = groutHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(45,45,45)';
  bCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const tileSize = size / tiles;
  const grout = 3;

  for (let row = 0; row < tiles; row++) {
    for (let col = 0; col < tiles; col++) {
      const offset = row % 2 === 1 ? tileSize * 0.5 : 0;
      const x = (col * tileSize + offset) % size;
      const y = row * tileSize;
      const delta = Math.floor((rand() - 0.5) * 18);

      const drawTile = (tx: number, ty: number) => {
        const r = Math.min(255, Math.max(20, tileTint[0] + delta));
        const g = Math.min(255, Math.max(20, tileTint[1] + delta));
        const b = Math.min(255, Math.max(20, tileTint[2] + delta));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(tx + grout, ty + grout, tileSize - grout * 2, tileSize - grout * 2);

        bCtx.fillStyle = 'rgb(168,168,168)';
        bCtx.fillRect(tx + grout, ty + grout, tileSize - grout * 2, tileSize - grout * 2);
      };

      drawTile(x, y);
      if (x + tileSize > size) {
        drawTile(x - size, y);
      }
    }
  }

  for (let i = 0; i < 3400; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = rand() > 0.5 ? 225 : 35;
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.09)`;
    ctx.fillRect(x, y, 2, 2);

    const bv = rand() > 0.5 ? 190 : 105;
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.24)`;
    bCtx.fillRect(x, y, 2, 2);
  }

  return { albedo, bump };
}

function makeBrushedMetalTextures(
  seed: number,
  base: [number, number, number],
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const size = 256;
  const rand = createSeededRandom(seed);
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 650; i++) {
    const y = rand() * size;
    const len = 30 + rand() * 140;
    const x = rand() * size;
    const d = Math.floor((rand() - 0.5) * 26);
    ctx.fillStyle = `rgba(${Math.min(255, Math.max(0, base[0] + d))},${Math.min(255, Math.max(0, base[1] + d))},${Math.min(255, Math.max(0, base[2] + d))},0.35)`;
    ctx.fillRect(x, y, len, 1);

    const bv = Math.min(255, Math.max(0, 128 + d * 2));
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.4)`;
    bCtx.fillRect(x, y, len, 1);
  }

  return { albedo, bump };
}

function makeHazardBarrierTexture(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b857b';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#252629';
  ctx.fillRect(0, 20, size, 44);

  ctx.fillStyle = '#d98a1c';
  for (let x = -size; x < size * 2; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x + 22, 20);
    ctx.lineTo(x + 4, 64);
    ctx.lineTo(x - 18, 64);
    ctx.closePath();
    ctx.fill();
  }

  const rand = createSeededRandom(4401);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(30,28,25,0.12)' : 'rgba(220,210,195,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  return canvas;
}

function makeCrateTexture(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5f634f';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#4c503f';
  for (let y = 36; y < size - 36; y += 28) {
    ctx.fillRect(26, y, size - 52, 12);
  }

  ctx.strokeStyle = '#383b2f';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, size - 18, size - 18);

  ctx.fillStyle = '#2f3235';
  const b = 28;
  ctx.fillRect(0, 0, b, b);
  ctx.fillRect(size - b, 0, b, b);
  ctx.fillRect(0, size - b, b, b);
  ctx.fillRect(size - b, size - b, b, b);

  ctx.fillStyle = '#d49a35';
  ctx.fillRect(36, 118, 72, 12);

  return canvas;
}

function makeContactShadowTexture(): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(10, 10, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(10, 10, 12, 0.34)');
  grad.addColorStop(1, 'rgba(10, 10, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export function createProceduralMaterials(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  initialPalette: WorldThemePalette = WORLDS_CATALOG[0].palette,
): MaterialLibrary {
  const staticTextures: THREE.Texture[] = [];
  let themeTextures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackStaticTex = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    staticTextures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared non-themed textures (only the textures actively bound to materials)
  const hazardMap = trackStaticTex(
    configureTexture(makeHazardBarrierTexture(), 1, 1, true, maxAnisotropy),
  );

  const shadowTex = trackStaticTex(configureTexture(makeContactShadowTexture(), 1, 1, true, 1));
  shadowTex.wrapS = THREE.ClampToEdgeWrapping;
  shadowTex.wrapT = THREE.ClampToEdgeWrapping;

  // Real Poly Haven PBR maps for shared steel, wood, and interior concrete
  const pbrMetalDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.metalDiff, {
    isColor: true,
    repeatX: 2,
    repeatY: 2,
    maxAnisotropy,
  });
  const pbrMetalNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.metalNor, {
    isColor: false,
    repeatX: 2,
    repeatY: 2,
    maxAnisotropy,
  });
  const pbrWoodDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.woodDiff, {
    isColor: true,
    repeatX: 1,
    repeatY: 1,
    maxAnisotropy,
  });
  const pbrWoodNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.woodNor, {
    isColor: false,
    repeatX: 1,
    repeatY: 1,
    maxAnisotropy,
  });
  const pbrInteriorDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.concreteDiff, {
    isColor: true,
    repeatX: 4,
    repeatY: 4,
    maxAnisotropy,
  });
  const pbrInteriorNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.concreteNor, {
    isColor: false,
    repeatX: 4,
    repeatY: 4,
    maxAnisotropy,
  });

  const concreteWall = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const concreteDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.84,
      metalness: 0.06,
    }),
  );

  const concreteAccent = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.05,
    }),
  );

  const courtyardPaver = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  const interiorFloor = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd2da,
      map: pbrInteriorDiff,
      normalMap: pbrInteriorNor,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.65,
      metalness: 0.1,
    }),
  );

  const rooftopDeck = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4cfc7,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.86,
      metalness: 0.06,
    }),
  );

  const stairTread = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2c8d0,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.62,
      metalness: 0.35,
    }),
  );

  const steelDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b7480,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.38,
      metalness: 0.76,
    }),
  );

  const steelTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb2bac4,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.3,
      metalness: 0.84,
    }),
  );

  const hazardBarrier = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hazardMap,
      normalMap: pbrInteriorNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.76,
      metalness: 0.1,
    }),
  );

  const crateBody = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8cdb8,
      map: pbrWoodDiff,
      normalMap: pbrWoodNor,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const canyonRock = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.92,
      metalness: 0.02,
    }),
  );

  // Reflective transparent PBR glass without `transmission` (avoids an expensive full-scene extra opaque render pass per frame)
  const windowGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x9ec5dc,
      roughness: 0.08,
      metalness: 0.18,
      envMapIntensity: isSoftwareGl ? 0.8 : 1.35,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  );

  const oceanWater = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0e4d6e,
      emissive: 0x05283d,
      emissiveIntensity: 0.32,
      roughness: 0.14,
      metalness: 0.42,
      transparent: true,
      opacity: 0.92,
    }),
  );

  const moltenLava = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      emissive: 0xff4500,
      emissiveIntensity: 2.4,
      roughness: 0.35,
      metalness: 0.08,
    }),
  );

  const energyShield = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  const emissiveLamp = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3da,
      emissive: 0xffd28a,
      emissiveIntensity: 2.2,
      roughness: 0.25,
      metalness: 0.1,
    }),
  );

  const emissiveBeacon = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffc864,
      emissive: 0xff8a1c,
      emissiveIntensity: 2.8,
      roughness: 0.2,
      metalness: 0.2,
    }),
  );

  const barrelRed = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc22923,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.42,
      metalness: 0.48,
    }),
  );

  const barrelHazard = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.3,
    }),
  );

  const containerBlue = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6696,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.58,
      metalness: 0.44,
    }),
  );

  const containerRust = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9e4f36,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.65,
      metalness: 0.38,
    }),
  );

  const apcHull = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x626b58,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.54,
      metalness: 0.36,
    }),
  );

  const rubberTire = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c1e22,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );

  const weaponReceiver = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525b68,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.28,
      metalness: 0.82,
    }),
  );

  const weaponBarrel = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7d8896,
      map: pbrMetalDiff,
      normalMap: pbrMetalNor,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.22,
      metalness: 0.92,
    }),
  );

  const weaponPolymer = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.84,
      metalness: 0.08,
    }),
  );

  const weaponOpticGlow = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffa62b,
    }),
  );

  const shellBrass = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdcb45a,
      roughness: 0.25,
      metalness: 0.9,
    }),
  );

  const contactShadow = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  );

  // Build materials for all 6 enemy archetypes from ENEMY_CATALOG
  const enemyMaterials = {} as MaterialLibrary['enemyMaterials'];
  for (const archetype of ALL_ENEMY_ARCHETYPES) {
    const cfg = ENEMY_CATALOG[archetype];
    enemyMaterials[archetype] = {
      armor: trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.colors.armor,
          roughness: archetype === 'heavy' ? 0.36 : 0.48,
          metalness: archetype === 'drone' ? 0.68 : 0.44,
        }),
      ),
      undersuit: trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.colors.undersuit,
          roughness: 0.85,
          metalness: 0.1,
        }),
      ),
      visor: trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.colors.visor,
          emissive: cfg.colors.visor,
          emissiveIntensity: 2.3,
          roughness: 0.14,
          metalness: 0.3,
        }),
      ),
      accent: trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.colors.accent,
          roughness: 0.44,
          metalness: 0.26,
        }),
      ),
    };
  }

  const enemyHitFlash = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff1d6,
      emissiveIntensity: 2.4,
      roughness: 0.25,
      metalness: 0.1,
    }),
  );

  const applyWorldPalette = (
    palette: WorldThemePalette,
    layoutStyle: WorldLayoutStyle = 'courtyard',
  ) => {
    for (const tex of themeTextures) {
      if (!tex.userData.sharedAssetTex) tex.dispose();
    }
    themeTextures = [];

    const pbr = getWorldPbrPreset(layoutStyle);
    const boost = (rgb: [number, number, number], mult = 1.18): THREE.Color =>
      new THREE.Color(
        Math.min(1, (rgb[0] / 255) * mult),
        Math.min(1, (rgb[1] / 255) * mult),
        Math.min(1, (rgb[2] / 255) * mult),
      );

    const wallDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.wallDiff], {
      isColor: true,
      repeatX: 2,
      repeatY: 2,
      maxAnisotropy,
    });
    const wallNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.wallNor], {
      isColor: false,
      repeatX: 2,
      repeatY: 2,
      maxAnisotropy,
    });
    const wallRough = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.wallRough], {
      isColor: false,
      repeatX: 2,
      repeatY: 2,
      maxAnisotropy,
    });

    concreteWall.map = wallDiff;
    concreteWall.normalMap = wallNor;
    concreteWall.roughnessMap = wallRough;
    concreteWall.color.copy(boost(palette.wallRgb, 1.2));
    concreteWall.needsUpdate = true;

    concreteDark.map = wallDiff;
    concreteDark.normalMap = wallNor;
    concreteDark.roughnessMap = wallRough;
    concreteDark.color.copy(boost(palette.darkConcreteRgb, 1.25));
    concreteDark.needsUpdate = true;

    rooftopDeck.map = wallDiff;
    rooftopDeck.normalMap = wallNor;
    rooftopDeck.roughnessMap = wallRough;
    rooftopDeck.color.copy(boost(palette.darkConcreteRgb, 1.32));
    rooftopDeck.needsUpdate = true;

    concreteAccent.map = wallDiff;
    concreteAccent.normalMap = wallNor;
    concreteAccent.roughnessMap = wallRough;
    concreteAccent.color.copy(boost(palette.accentRgb, 1.22));
    concreteAccent.needsUpdate = true;

    const groundRepeat = layoutStyle === 'ruins' || layoutStyle === 'courtyard' ? 22 : 16;
    const groundDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.groundDiff], {
      isColor: true,
      repeatX: groundRepeat,
      repeatY: groundRepeat,
      maxAnisotropy,
    });
    const groundNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.groundNor], {
      isColor: false,
      repeatX: groundRepeat,
      repeatY: groundRepeat,
      maxAnisotropy,
    });
    const groundRough = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.groundRough], {
      isColor: false,
      repeatX: groundRepeat,
      repeatY: groundRepeat,
      maxAnisotropy,
    });
    courtyardPaver.map = groundDiff;
    courtyardPaver.normalMap = groundNor;
    courtyardPaver.roughnessMap = groundRough;
    const groundTintByStyle: Record<WorldLayoutStyle, number> = {
      courtyard: 0xf6dfc0,
      foundry: 0x62524e,
      outpost: 0xf2f8ff,
      citadel: 0x707b94,
      dockyard: 0x8a95a3,
      ruins: 0xa4c98e,
      orbital: 0x7b8ea8,
      range: 0xa2c48c,
    };
    courtyardPaver.color.setHex(groundTintByStyle[layoutStyle] ?? 0xd4cfc7);
    courtyardPaver.roughness = layoutStyle === 'orbital' || layoutStyle === 'citadel' ? 0.52 : 0.92;
    courtyardPaver.metalness = layoutStyle === 'orbital' ? 0.55 : layoutStyle === 'citadel' ? 0.25 : 0.04;
    courtyardPaver.needsUpdate = true;

    const rockDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.rockDiff], {
      isColor: true,
      repeatX: 8,
      repeatY: 8,
      maxAnisotropy,
    });
    const rockNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.rockNor], {
      isColor: false,
      repeatX: 8,
      repeatY: 8,
      maxAnisotropy,
    });
    const rockRough = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures[pbr.rockRough], {
      isColor: false,
      repeatX: 8,
      repeatY: 8,
      maxAnisotropy,
    });
    canyonRock.map = rockDiff;
    canyonRock.normalMap = rockNor;
    canyonRock.roughnessMap = rockRough;
    canyonRock.color.copy(boost(palette.rockRgb, 1.25));
    canyonRock.needsUpdate = true;

    emissiveLamp.color.setHex(palette.lampColor);
    emissiveLamp.emissive.setHex(palette.lampColor);
    emissiveBeacon.color.setHex(palette.beaconColor);
    emissiveBeacon.emissive.setHex(palette.beaconColor);
  };

  applyWorldPalette(initialPalette, 'courtyard');

  return {
    concreteWall,
    concreteDark,
    concreteAccent,
    courtyardPaver,
    interiorFloor,
    rooftopDeck,
    stairTread,
    steelDark,
    steelTrim,
    hazardBarrier,
    crateBody,
    canyonRock,
    windowGlass,
    oceanWater,
    moltenLava,
    energyShield,
    emissiveLamp,
    emissiveBeacon,
    barrelRed,
    barrelHazard,
    containerBlue,
    containerRust,
    apcHull,
    rubberTire,
    weaponReceiver,
    weaponBarrel,
    weaponPolymer,
    weaponOpticGlow,
    shellBrass,
    contactShadow,
    enemyMaterials,
    enemyHitFlash,
    applyWorldPalette,
    dispose: () => {
      staticTextures.forEach((t) => t.dispose());
      themeTextures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
