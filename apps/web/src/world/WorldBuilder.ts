import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  assetManager,
  disposeObjectSafe,
  type ModelInstantiateOptions,
} from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type {
  BoxColliderDef,
  PatrolRoute,
  PickupSpawn,
  RampColliderDef,
  SpawnPoint,
  Vec3Tuple,
  WorldDefinition,
} from '../types/game';
import {
  buildArmoredAPC,
  buildExplosiveBarrel,
  buildRadarDish,
  type ExplosiveBarrelEntity,
} from './PropFactory';
import { populateTacticalBiomeProps } from './builders/ArenaBiomeProps';
export { buildCustomArenaWorld } from './builders/CustomArenaBuilder';

import type { DestructibleSpawnDef } from './DestructibleManager';

export interface RadarFootprint {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface BuiltWorldData {
  world: WorldDefinition;
  group: THREE.Group;
  boxes: BoxColliderDef[];
  ramps: RampColliderDef[];
  playerSpawn: SpawnPoint;
  enemySpawns: SpawnPoint[];
  patrolRoutes: PatrolRoute[];
  pickups: PickupSpawn[];
  explosiveBarrels: ExplosiveBarrelEntity[];
  destructibleSpawns: DestructibleSpawnDef[];
  radarFootprints: RadarFootprint[];
  beaconMesh: THREE.Mesh;
  customBreachDoors?: Vec3Tuple[];
  customGenerators?: Vec3Tuple[];
  customJumpPads?: Vec3Tuple[];
  dispose: () => void;
}

/**
 * Generates any of the 8 genuinely distinct 3D FPS biome worlds with unique
 * natural terrain/waters/space vistas, biome-specific perimeter framing,
 * real downloaded 3D GLB landmarks & foliage, multi-tier walkways,
 * destructibles, explosive barrels, and batched static geometry.
 */
export function buildProceduralWorld(
  world: WorldDefinition,
  materials: MaterialLibrary,
): BuiltWorldData {
  const group = new THREE.Group();
  group.name = `World_${world.id}`;

  const boxes: BoxColliderDef[] = [];
  const ramps: RampColliderDef[] = [];
  const explosiveBarrels: ExplosiveBarrelEntity[] = [];
  const destructibleSpawns: DestructibleSpawnDef[] = [];
  let boxCounter = 0;
  let rampCounter = 0;
  let destrCounter = 0;
  let worldDisposed = false;

  const addPropModel = (
    url: string,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    opts: ModelInstantiateOptions & {
      colliderSize?: [number, number, number];
      noCollider?: boolean;
      pitchX?: number;
      rollZ?: number;
    } = {},
  ): void => {
    const { colliderSize, noCollider, pitchX = 0, rollZ = 0, ...modelOpts } = opts;
    if (!noCollider) {
      let sx = colliderSize?.[0] ?? 1.6;
      let sy = colliderSize?.[1] ?? modelOpts.targetHeight ?? 1.6;
      let sz = colliderSize?.[2] ?? 1.6;
      if (!colliderSize) {
        if (url === ASSET_MANIFEST.props.rockA || url === ASSET_MANIFEST.props.rockB) {
          const d = (modelOpts.targetMaxDim ?? 4.0) * 0.72;
          sx = d;
          sy = d * 0.68;
          sz = d;
        } else if (url === ASSET_MANIFEST.props.container) {
          sx = 6.2;
          sy = 2.6;
          sz = 2.5;
        } else if (url === ASSET_MANIFEST.props.barrier) {
          sx = 2.1;
          sy = modelOpts.targetHeight ?? 1.15;
          sz = 0.7;
        } else if (url === ASSET_MANIFEST.props.computerConsole) {
          sx = 1.25;
          sy = modelOpts.targetHeight ?? 1.45;
          sz = 0.95;
        } else if (url === ASSET_MANIFEST.props.propaneTank) {
          sx = 0.85;
          sy = modelOpts.targetHeight ?? 1.2;
          sz = 0.85;
        }
      }
      const c = Math.abs(Math.cos(rotY));
      const s = Math.abs(Math.sin(rotY));
      const rx = sx * c + sz * s;
      const rz = sx * s + sz * c;
      boxes.push({
        id: `b_${++boxCounter}`,
        center: { x, y: y + sy * 0.5, z },
        halfExtents: { x: rx * 0.5, y: sy * 0.5, z: rz * 0.5 },
        tag: 'obstacle',
      });
    }

    const isDistantDecor = Boolean(noCollider && (Math.abs(x) > 38 || Math.abs(z) > 38));
    const finalModelOpts: ModelInstantiateOptions = isDistantDecor
      ? { groundBottom: true, castShadow: false, receiveShadow: false, ...modelOpts }
      : { groundBottom: true, ...modelOpts };

    void assetManager
      .instantiateStatic(url, finalModelOpts)
      .then((model) => {
        if (worldDisposed) {
          disposeObjectSafe(model);
          return;
        }
        model.position.set(x, y, z);
        model.rotation.set(pitchX, rotY, rollZ);
        group.add(model);
      })
      .catch(() => {});
  };

  const addDestructibleCrate = (x: number, y: number, z: number, size = 1.25): void => {
    destructibleSpawns.push({
      id: `destr_crate_${++destrCounter}`,
      kind: 'crate',
      position: { x, y: y + size * 0.5, z },
      size: { x: size, y: size, z: size },
    });
  };

  const addDestructibleGlass = (
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    destructibleSpawns.push({
      id: `destr_glass_${++destrCounter}`,
      kind: 'glass',
      position: { x, y: y + sy * 0.5, z },
      size: { x: sx, y: sy, z: sz },
    });
  };

  interface BatchBucket {
    mat: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geos: THREE.BufferGeometry[];
  }
  const batchBuckets = new Map<string, BatchBucket>();

  const queueStaticGeo = (
    rawGeo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot: [number, number, number] | null,
    castShadow: boolean,
    receiveShadow: boolean,
  ): void => {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (rot) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
      g.applyMatrix4(m);
    }
    g.translate(pos[0], pos[1], pos[2]);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    const key = `${mat.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}`;
    let bucket = batchBuckets.get(key);
    if (!bucket) {
      bucket = { mat, castShadow, receiveShadow, geos: [] };
      batchBuckets.set(key, bucket);
    }
    bucket.geos.push(g);
    if (g !== rawGeo) rawGeo.dispose();
  };

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
    tag: BoxColliderDef['tag'] | null = 'building',
    castShadow = true,
    receiveShadow = true,
  ): void => {
    queueStaticGeo(
      new THREE.BoxGeometry(sx, sy, sz),
      mat,
      [cx, cy, cz],
      null,
      castShadow,
      receiveShadow,
    );
    if (tag !== null) {
      boxes.push({
        id: `b_${++boxCounter}`,
        center: { x: cx, y: cy, z: cz },
        halfExtents: { x: sx * 0.5, y: sy * 0.5, z: sz * 0.5 },
        tag,
      });
    }
  };

  const addInvisibleWall = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    boxes.push({
      id: `b_${++boxCounter}`,
      center: { x: cx, y: cy, z: cz },
      halfExtents: { x: sx * 0.5, y: sy * 0.5, z: sz * 0.5 },
      tag: 'wall',
    });
  };

  const addVisualCyl = (
    cx: number,
    cy: number,
    cz: number,
    rt: number,
    rb: number,
    h: number,
    seg: number,
    mat: THREE.Material,
    castShadow = true,
    rot: [number, number, number] | null = null,
  ): void => {
    queueStaticGeo(
      new THREE.CylinderGeometry(rt, rb, h, seg),
      mat,
      [cx, cy, cz],
      rot,
      castShadow,
      true,
    );
  };

  const addStaircase = (
    cx: number,
    cz: number,
    width: number,
    length: number,
    yStart: number,
    yEnd: number,
    axis: 'x' | 'z',
    direction: 1 | -1,
    steps = 12,
  ): void => {
    const minX = axis === 'x' ? cx - length * 0.5 : cx - width * 0.5;
    const maxX = axis === 'x' ? cx + length * 0.5 : cx + width * 0.5;
    const minZ = axis === 'z' ? cz - length * 0.5 : cz - width * 0.5;
    const maxZ = axis === 'z' ? cz + length * 0.5 : cz + width * 0.5;

    ramps.push({
      id: `r_${++rampCounter}`,
      minX,
      maxX,
      minZ,
      maxZ,
      yStart,
      yEnd,
      axis,
      direction,
    });

    const stepHeight = (yEnd - yStart) / steps;
    const stepDepth = length / steps;
    for (let i = 0; i < steps; i++) {
      const h = (i + 1) * stepHeight;
      const offset = -length * 0.5 + (i + 0.5) * stepDepth;
      const signed = direction === 1 ? offset : -offset;
      const sx = axis === 'x' ? stepDepth + 0.04 : width;
      const sz = axis === 'z' ? stepDepth + 0.04 : width;
      const x = axis === 'x' ? cx + signed : cx;
      const z = axis === 'z' ? cz + signed : cz;
      addBox(x, yStart + h * 0.5, z, sx, h, sz, materials.stairTread, null, true, true);
    }

    const railH = 0.95;
    if (axis === 'z') {
      addBox(
        minX + 0.08,
        (yStart + yEnd) * 0.5 + railH * 0.5,
        cz,
        0.14,
        yEnd - yStart + railH,
        length,
        materials.steelDark,
        null,
        false,
        true,
      );
      addBox(
        maxX - 0.08,
        (yStart + yEnd) * 0.5 + railH * 0.5,
        cz,
        0.14,
        yEnd - yStart + railH,
        length,
        materials.steelDark,
        null,
        false,
        true,
      );
    } else {
      addBox(
        cx,
        (yStart + yEnd) * 0.5 + railH * 0.5,
        minZ + 0.08,
        length,
        yEnd - yStart + railH,
        0.14,
        materials.steelDark,
        null,
        false,
        true,
      );
      addBox(
        cx,
        (yStart + yEnd) * 0.5 + railH * 0.5,
        maxZ - 0.08,
        length,
        yEnd - yStart + railH,
        0.14,
        materials.steelDark,
        null,
        false,
        true,
      );
    }
  };

  const addJerseyBarrier = (cx: number, cy: number, cz: number, rotY = 0): void => {
    const alongX = Math.abs(Math.sin(rotY)) < 0.5;
    const sx = alongX ? 3.2 : 0.76;
    const sz = alongX ? 0.76 : 3.2;
    addBox(cx, cy + 0.58, cz, sx, 1.16, sz, materials.hazardBarrier, 'cover', true, true);
    addBox(
      cx,
      cy + 0.16,
      cz,
      sx + 0.14,
      0.32,
      sz + 0.14,
      materials.concreteDark,
      null,
      false,
      true,
    );
  };

  const addSupplyCrate = (cx: number, cy: number, cz: number, scale = 1): void => {
    const s = 1.35 * scale;
    addBox(cx, cy + s * 0.5, cz, s, s, s, materials.crateBody, 'cover', true, true);
  };

  const addContainer = (
    cx: number,
    cy: number,
    cz: number,
    alongX: boolean,
    mat: THREE.Material,
  ): void => {
    const sx = alongX ? 6.4 : 2.6;
    const sz = alongX ? 2.6 : 6.4;
    addBox(cx, cy + 1.4, cz, sx, 2.8, sz, mat, 'obstacle', true, true);
    addBox(cx, cy + 2.84, cz, sx + 0.08, 0.12, sz + 0.08, materials.steelDark, null, false, true);
  };

  const addBarrel = (id: string, x: number, y: number, z: number): void => {
    const b = buildExplosiveBarrel(id, { x, y, z }, materials);
    group.add(b.meshGroup);
    explosiveBarrels.push(b);
    boxes.push({
      id: `barrel_${id}`,
      center: { x, y: y + 0.58, z },
      halfExtents: { x: 0.42, y: 0.58, z: 0.42 },
      tag: 'cover',
    });
  };

  const addLightMast = (x: number, z: number): void => {
    addVisualCyl(x, 4.6, z, 0.14, 0.22, 9.2, 8, materials.steelDark, false);
    addBox(x, 9.3, z, 1.3, 0.26, 0.55, materials.steelTrim, null, false, false);
    addBox(x, 9.14, z, 1.1, 0.14, 0.4, materials.emissiveLamp, null, false, false);
  };

  // =========================================================================
  // PLAYABLE GROUND SLAB + INVISIBLE ARENA PHYSICS BOUNDS (±45m)
  // (Visual perimeter & surrounding environment are 100% biome-specific!)
  // =========================================================================
  addBox(0, -0.5, 0, 92, 1.0, 92, materials.courtyardPaver, 'ground', false, true);

  // Invisible solid arena containment walls so every biome can show open vista
  // (desert dunes, ocean, molten lava lake, snowy pine forest, megacity skyline, deep space)
  addInvisibleWall(0, 7, -45.5, 92, 14, 1.4);
  addInvisibleWall(0, 7, 45.5, 92, 14, 1.4);
  addInvisibleWall(-45.5, 7, 0, 1.4, 14, 92);
  addInvisibleWall(45.5, 7, 0, 1.4, 14, 92);

  // Animated centerpiece beacon (pulsed in GameEngine)
  const beaconMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.65, 0),
    materials.emissiveBeacon,
  );
  beaconMesh.position.set(0, 11.2, 0);
  group.add(beaconMesh);

  let playerSpawn: SpawnPoint;
  let enemySpawns: SpawnPoint[];
  let patrolRoutes: PatrolRoute[];
  let pickups: PickupSpawn[];

  // =========================================================================
  // 8 COMPLETELY DISTINCT BIOME ENVIRONMENTS & ARCHITECTURE
  // =========================================================================
  if (world.layoutStyle === 'courtyard') {
    // =======================================================================
    // 1. DESERT BASTION — Arid Golden Sand Canyon Outpost
    // =======================================================================
    // Vast outer golden desert terrain stretching out to canyon mesas
    addBox(0, -0.58, 0, 260, 0.9, 260, materials.courtyardPaver, null, false, true);

    // Low sandstone desert perimeter walls with open canyon sightlines
    addBox(0, 1.1, -45, 92, 2.2, 1.4, materials.concreteWall, null, true, true);
    addBox(0, 1.1, 45, 92, 2.2, 1.4, materials.concreteWall, null, true, true);
    addBox(-45, 1.1, 0, 1.4, 2.2, 90, materials.concreteWall, null, true, true);
    addBox(45, 1.1, 0, 1.4, 2.2, 90, materials.concreteWall, null, true, true);
    addBox(0, 2.3, -45, 92, 0.25, 1.7, materials.concreteAccent, null, false, true);
    addBox(0, 2.3, 45, 92, 0.25, 1.7, materials.concreteAccent, null, false, true);

    // Central Sandstone Comms Watchtower & Spire
    addBox(0, 0.25, 0, 7.2, 0.5, 7.2, materials.concreteDark, 'obstacle', true, true);
    addBox(0, 4.5, 0, 2.2, 8.2, 2.2, materials.concreteWall, 'obstacle', true, true);
    addBox(0, 8.8, 0, 3.2, 0.45, 3.2, materials.concreteAccent, null, true, true);
    addVisualCyl(0, 10.1, 0, 0.14, 0.22, 2.2, 8, materials.steelTrim, false);
    beaconMesh.position.set(0, 11.6, 0);

    // West Sandstone Operations Bunker (2-story interior + stairs + rooftop)
    const wx = -22;
    addBox(wx, 0.12, 0, 16, 0.24, 22, materials.interiorFloor, null, false, true);
    addBox(wx, 4.4, 0, 16.4, 0.45, 22.4, materials.rooftopDeck, 'rooftop', true, true);
    addBox(wx - 7.7, 2.2, 0, 0.6, 4.4, 22, materials.concreteWall, 'building');
    addBox(wx, 2.2, -10.7, 16, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(wx - 4.6, 2.2, 10.7, 6.8, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(wx + 4.6, 2.2, 10.7, 6.8, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(wx + 7.7, 2.2, -7.2, 0.6, 4.4, 7.2, materials.concreteWall, 'building');
    addBox(wx + 7.7, 2.2, 7.2, 0.6, 4.4, 7.2, materials.concreteWall, 'building');
    addBox(wx + 7.7, 3.75, 0, 0.6, 1.3, 7.4, materials.concreteAccent, 'building');
    addBox(wx - 7.9, 5.1, 0, 0.5, 1.1, 22.4, materials.concreteDark, 'cover');
    addBox(wx, 5.1, -10.9, 16.4, 1.1, 0.5, materials.concreteDark, 'cover');
    addBox(wx + 7.9, 5.1, -7.0, 0.5, 1.1, 8.2, materials.concreteDark, 'cover');
    addBox(wx + 7.9, 5.1, 7.0, 0.5, 1.1, 8.2, materials.concreteDark, 'cover');
    addStaircase(wx + 10.1, 7.2, 2.8, 8.0, 0, 4.62, 'z', -1, 12);

    // East Sandstone Barracks (2-story interior + stairs + rooftop)
    const ex = 22;
    addBox(ex, 0.12, 0, 16, 0.24, 22, materials.interiorFloor, null, false, true);
    addBox(ex, 4.4, 0, 16.4, 0.45, 22.4, materials.rooftopDeck, 'rooftop', true, true);
    addBox(ex + 7.7, 2.2, 0, 0.6, 4.4, 22, materials.concreteWall, 'building');
    addBox(ex, 2.2, -10.7, 16, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(ex - 4.6, 2.2, 10.7, 6.8, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(ex + 4.6, 2.2, 10.7, 6.8, 4.4, 0.6, materials.concreteWall, 'building');
    addBox(ex - 7.7, 2.2, -7.2, 0.6, 4.4, 7.2, materials.concreteWall, 'building');
    addBox(ex - 7.7, 2.2, 7.2, 0.6, 4.4, 7.2, materials.concreteWall, 'building');
    addBox(ex - 7.7, 3.75, 0, 0.6, 1.3, 7.4, materials.concreteAccent, 'building');
    addBox(ex + 7.9, 5.1, 0, 0.5, 1.1, 22.4, materials.concreteDark, 'cover');
    addBox(ex, 5.1, -10.9, 16.4, 1.1, 0.5, materials.concreteDark, 'cover');
    addBox(ex - 7.9, 5.1, -7.0, 0.5, 1.1, 8.2, materials.concreteDark, 'cover');
    addBox(ex - 7.9, 5.1, 7.0, 0.5, 1.1, 8.2, materials.concreteDark, 'cover');
    addStaircase(ex - 10.1, -7.2, 2.8, 8.0, 0, 4.62, 'z', 1, 12);

    // Elevated Steel Skybridge connecting West & East rooftops
    addBox(0, 4.42, -11.6, 28, 0.42, 3.4, materials.steelDark, 'rooftop');
    addBox(0, 5.12, -13.2, 28, 1.0, 0.25, materials.steelTrim, 'cover');
    addBox(0, 5.12, -10.0, 28, 1.0, 0.25, materials.steelTrim, 'cover');

    // North Desert Command Bunker
    addBox(0, 2.1, -30, 18, 4.2, 8.5, materials.concreteWall, 'building');
    addBox(0, 4.4, -30, 18.8, 0.45, 9.2, materials.concreteAccent, 'rooftop');

    // REAL 3D DESERT ASSETS: Desert Battle Tank, Military Field Tents, Watchtower, Oasis Palms & Cacti
    addPropModel(ASSET_MANIFEST.props.tankDesert, -10.5, 0, 21.5, 0.55, {
      targetMaxDim: 7.4,
      colliderSize: [4.2, 2.6, 6.2],
    });
    addPropModel(ASSET_MANIFEST.props.tentCamp, 11.5, 0, 21.5, -0.45, {
      targetMaxDim: 5.6,
      colliderSize: [4.4, 2.6, 4.4],
    });
    addPropModel(ASSET_MANIFEST.props.tentCamp, -35.5, 0, -24, 0.3, {
      targetMaxDim: 5.4,
      colliderSize: [4.2, 2.5, 4.2],
    });
    addPropModel(ASSET_MANIFEST.props.rangeWatchtower, 36.5, 0, -34, -0.6, {
      targetHeight: 8.5,
      colliderSize: [3.2, 8.0, 3.2],
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, -20.5, 0.24, -7.8, 0, {
      targetHeight: 1.45,
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 20.5, 0.24, -7.8, 0, { targetHeight: 1.45 });

    // Desert Flora (Cacti, Palm Trees, Sun-Bleached Dead Trees & Canyon Boulders)
    const desertCacti: [number, number, number][] = [
      [-37, 12, 3.0],
      [-34, -34, 3.4],
      [37, 18, 2.9],
      [35, -18, 3.3],
      [-16, -37, 3.1],
      [17, -37, 2.8],
      [-52, 8, 4.0],
      [54, -14, 4.2],
      [-48, -42, 3.8],
      [48, 36, 3.6],
    ];
    for (let i = 0; i < desertCacti.length; i++) {
      const [cx, cz, h] = desertCacti[i];
      addPropModel(ASSET_MANIFEST.props.cactus, cx, 0, cz, i * 1.1, {
        targetHeight: h,
        noCollider: Math.abs(cx) > 42 || Math.abs(cz) > 42,
        colliderSize: [1.1, h, 1.1],
      });
    }
    const desertPalms: [number, number, number][] = [
      [-38, 31, 7.6],
      [38, 31, 8.2],
      [-39, -36, 7.4],
      [25, -39, 8.0],
      [-56, -24, 9.2],
      [56, 22, 8.8],
    ];
    for (let i = 0; i < desertPalms.length; i++) {
      const [px, pz, h] = desertPalms[i];
      addPropModel(ASSET_MANIFEST.props.palmTree, px, 0, pz, i * 1.7, {
        targetHeight: h,
        noCollider: Math.abs(px) > 42 || Math.abs(pz) > 42,
        colliderSize: [1.0, h, 1.0],
      });
    }
    addPropModel(ASSET_MANIFEST.props.deadTree, -36, 0, -14, 0.8, {
      targetHeight: 4.8,
      colliderSize: [1.4, 4.4, 1.4],
    });
    addPropModel(ASSET_MANIFEST.props.deadTree, 36, 0, 6, 2.1, {
      targetHeight: 4.5,
      colliderSize: [1.4, 4.2, 1.4],
    });
    addPropModel(ASSET_MANIFEST.props.rockA, -35, 0, 22, 0.4, {
      targetMaxDim: 4.8,
      tintHex: 0xc27d4e,
      tintStrength: 0.35,
    });
    addPropModel(ASSET_MANIFEST.props.rockB, 35, 0, -24, 1.7, {
      targetMaxDim: 5.2,
      tintHex: 0xc27d4e,
      tintStrength: 0.35,
    });

    // Cover & Explosive Barrels
    addJerseyBarrier(-7.2, 0, 11, 0);
    addJerseyBarrier(7.2, 0, 11, 0);
    addJerseyBarrier(-7.2, 0, -11, 0);
    addJerseyBarrier(7.2, 0, -11, 0);
    addJerseyBarrier(0, 0, 21, 0);
    addSupplyCrate(-9.5, 0, -18.5, 1.15);
    addSupplyCrate(9.5, 0, -18.5, 1.05);
    addBarrel('bar_1', -5.2, 0, 6.8);
    addBarrel('bar_2', 5.8, 0, -6.5);
    addBarrel('bar_3', -12.5, 0, -15.5);
    addBarrel('bar_4', 12.2, 0, 14.5);
    addBarrel('bar_5', 0, 4.65, -11.6);

    // Towering Terracotta Canyon Mesas ringing the horizon
    const mesas: [number, number, number, number][] = [
      [-74, -66, 22, 26],
      [72, -68, 24, 28],
      [-80, 18, 20, 22],
      [78, 24, 22, 24],
      [0, -82, 30, 30],
      [-64, 76, 20, 18],
      [66, 74, 22, 21],
    ];
    for (const [mx, mz, rad, h] of mesas) {
      addVisualCyl(mx, h * 0.5 - 1, mz, rad * 0.62, rad, h, 7, materials.canyonRock, false);
    }
  } else if (world.layoutStyle === 'foundry') {
    // =======================================================================
    // 2. OBSIDIAN FOUNDRY — Volcanic Magma Lake & Industrial Smelter Fortress
    // =======================================================================
    // Vast glowing molten lava sea surrounding the basalt smelting platform!
    addBox(0, -0.85, 0, 280, 0.4, 280, materials.moltenLava, null, false, false);

    // Glowing magma trench strips inlaid along the basalt deck edges
    addBox(0, 0.02, -43.2, 86, 0.06, 2.2, materials.moltenLava, null, false, false);
    addBox(0, 0.02, 43.2, 86, 0.06, 2.2, materials.moltenLava, null, false, false);
    addBox(-43.2, 0.02, 0, 2.2, 0.06, 86, materials.moltenLava, null, false, false);
    addBox(43.2, 0.02, 0, 2.2, 0.06, 86, materials.moltenLava, null, false, false);

    // Low industrial iron guardrails around the lava moat (open view of molten lava & volcanoes!)
    for (const side of [-1, 1]) {
      addBox(0, 0.65, side * 44.6, 90, 1.3, 0.45, materials.steelDark, null, false, true);
      addBox(side * 44.6, 0.65, 0, 0.45, 1.3, 90, materials.steelDark, null, false, true);
    }

    // Central Molten Furnace Core
    addVisualCyl(0, 2.2, 0, 3.6, 4.2, 4.4, 8, materials.steelDark, true);
    addVisualCyl(0, 6.2, 0, 2.1, 2.5, 4.8, 8, materials.moltenLava, false);
    addVisualCyl(0, 10.6, 0, 2.8, 3.2, 4.0, 8, materials.steelDark, true);
    boxes.push({
      id: `b_${++boxCounter}`,
      center: { x: 0, y: 4.5, z: 0 },
      halfExtents: { x: 3.6, y: 4.5, z: 3.6 },
      tag: 'obstacle',
    });
    beaconMesh.position.set(0, 13.4, 0);

    // Twin Elevated Rusted Steel Catwalk Gantries (West & East)
    addBox(-19, 3.8, 0, 7.5, 0.42, 34, materials.steelDark, 'rooftop');
    addBox(19, 3.8, 0, 7.5, 0.42, 34, materials.steelDark, 'rooftop');
    for (const gz of [-14, 0, 14]) {
      addBox(-19, 1.9, gz, 1.1, 3.8, 1.1, materials.concreteDark, 'obstacle');
      addBox(19, 1.9, gz, 1.1, 3.8, 1.1, materials.concreteDark, 'obstacle');
    }
    addBox(0, 3.8, -17.5, 42, 0.42, 4.2, materials.steelDark, 'rooftop');
    addBox(0, 4.45, -19.5, 42, 0.9, 0.25, materials.steelTrim, 'cover');
    addStaircase(-19, 20.5, 3.4, 7.8, 0, 4.02, 'z', -1, 10);
    addStaircase(19, 20.5, 3.4, 7.8, 0, 4.02, 'z', -1, 10);
    addStaircase(-19, -20.5, 3.4, 7.8, 0, 4.02, 'z', 1, 10);
    addStaircase(19, -20.5, 3.4, 7.8, 0, 4.02, 'z', 1, 10);

    // Overhead Industrial Smelter Crane Beam
    addBox(0, 12.2, 10, 56, 1.1, 1.4, materials.concreteAccent, null, false, false);
    addBox(-28, 6.0, 10, 1.2, 12.2, 1.4, materials.steelDark, 'obstacle');
    addBox(28, 6.0, 10, 1.2, 12.2, 1.4, materials.steelDark, 'obstacle');

    // REAL 3D FOUNDRY ASSETS: Heavy Siege Tank, Lava Spires, Industrial Pipes, Tanks & Turrets
    addPropModel(ASSET_MANIFEST.props.tankHeavy, 0, 0, -29.5, 0, {
      targetMaxDim: 7.8,
      colliderSize: [4.6, 2.8, 6.4],
    });
    addPropModel(ASSET_MANIFEST.props.cyberTank, -33, 0, -26, 0.5, {
      targetHeight: 6.2,
      colliderSize: [3.2, 6.0, 3.2],
    });
    addPropModel(ASSET_MANIFEST.props.cyberTank, 33, 0, -26, -0.5, {
      targetHeight: 6.2,
      colliderSize: [3.2, 6.0, 3.2],
    });
    addPropModel(ASSET_MANIFEST.props.cyberPipe, -32, 0, 10, Math.PI / 2, {
      targetHeight: 4.2,
      colliderSize: [2.2, 4.0, 4.5],
    });
    addPropModel(ASSET_MANIFEST.props.cyberPipe, 32, 0, 10, -Math.PI / 2, {
      targetHeight: 4.2,
      colliderSize: [2.2, 4.0, 4.5],
    });
    addPropModel(ASSET_MANIFEST.props.cyberTurret, -19, 4.02, -13, 0.3, {
      targetHeight: 2.2,
      colliderSize: [1.6, 2.0, 1.6],
    });
    addPropModel(ASSET_MANIFEST.props.cyberTurret, 19, 4.02, -13, -0.3, {
      targetHeight: 2.2,
      colliderSize: [1.6, 2.0, 1.6],
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, -19, 4.02, 12, Math.PI / 2, {
      targetHeight: 1.4,
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 19, 4.02, 12, -Math.PI / 2, {
      targetHeight: 1.4,
    });

    // Glowing Jagged Volcanic Lava Spires rising out of the lava moat around the fortress
    const lavaSpires: [number, number, number][] = [
      [-54, -52, 18],
      [54, -50, 20],
      [-58, 12, 15],
      [58, 16, 17],
      [-52, 54, 14],
      [52, 56, 16],
      [-24, -58, 19],
      [26, -58, 21],
      [-37, -37, 7.5],
      [37, -37, 8.2],
    ];
    for (let i = 0; i < lavaSpires.length; i++) {
      const [lx, lz, h] = lavaSpires[i];
      addPropModel(ASSET_MANIFEST.props.lavaSpire, lx, -0.5, lz, i * 0.9, {
        targetHeight: h,
        noCollider: Math.abs(lx) > 42 || Math.abs(lz) > 42,
        colliderSize: [3.2, h, 3.2],
      });
    }

    // Shipping Container Lanes & Barrels
    addContainer(-8.5, 0, 13.5, false, materials.containerRust);
    addContainer(8.5, 0, 13.5, false, materials.containerRust);
    addContainer(-10.0, 0, -9.5, true, materials.containerBlue);
    addContainer(10.0, 0, -9.5, true, materials.containerRust);
    addJerseyBarrier(0, 0, 22, 0);
    addSupplyCrate(-4.5, 0, 18.5, 1.1);
    addSupplyCrate(5.5, 0, -14.5, 1.1);
    addBarrel('bar_1', -6.2, 0, 8.2);
    addBarrel('bar_2', 6.2, 0, 8.2);
    addBarrel('bar_3', -6.8, 0, -5.5);
    addBarrel('bar_4', 6.8, 0, -5.5);
    addBarrel('bar_5', 0, 4.02, -17.5);
    addBarrel('bar_6', -19, 4.02, 2);

    // Outer Volcanic Basalt Caldera Peaks
    const ridges: [number, number, number, number][] = [
      [-76, -68, 24, 30],
      [76, -68, 26, 32],
      [-82, 30, 20, 24],
      [82, 30, 22, 26],
      [0, -84, 30, 34],
    ];
    for (const [rx, rz, rad, h] of ridges) {
      addVisualCyl(rx, h * 0.5 - 1, rz, rad * 0.35, rad, h, 6, materials.canyonRock, false);
    }
  } else if (world.layoutStyle === 'outpost') {
    // =======================================================================
    // 3. FROSTBITE OUTPOST — Alpine Snowfield, Snow-Pine Forest & Ice Research Base
    // =======================================================================
    // Vast crisp white snowfield extending out to glacial mountains
    addBox(0, -0.58, 0, 280, 0.9, 280, materials.courtyardPaver, null, false, true);

    // Translucent frozen glacier ice ponds on the flanks
    addBox(-34, 0.02, 16, 13, 0.05, 16, materials.windowGlass, null, false, true);
    addBox(34, 0.02, -20, 14, 0.05, 15, materials.windowGlass, null, false, true);

    // Central Arctic Radar Array Platform + Dish
    addBox(0, 0.45, 0, 8.5, 0.9, 8.5, materials.concreteDark, 'obstacle');
    group.add(buildRadarDish(materials, 0, 0.9, 0));
    boxes.push({
      id: `b_${++boxCounter}`,
      center: { x: 0, y: 3.4, z: 0 },
      halfExtents: { x: 1.4, y: 2.5, z: 1.4 },
      tag: 'obstacle',
    });
    beaconMesh.position.set(0, 7.6, 0);

    // West & East White/Blue Arctic Research Bunkers with Glass Lab Windows
    for (const side of [-1, 1]) {
      const bx = side * 21;
      addBox(bx, 2.2, -4, 13, 4.4, 18, materials.concreteWall, 'building');
      addBox(bx, 4.5, -4, 13.8, 0.45, 18.8, materials.rooftopDeck, 'rooftop');
      addBox(bx - side * 6.55, 2.5, -4, 0.14, 1.8, 12.0, materials.windowGlass, null, false, false);
      addBox(bx, 4.05, -4, 13.3, 0.42, 18.3, materials.concreteAccent, null, false, true);
      addBox(bx - side * 6.4, 5.2, -4, 0.45, 1.05, 18.4, materials.concreteDark, 'cover');
      addStaircase(bx, 9.2, 3.2, 8.2, 0, 4.72, 'z', -1, 12);
    }

    // Elevated Glass Research Skybridge connecting both Bunkers
    addBox(0, 4.52, -10.5, 30, 0.45, 4.0, materials.interiorFloor, 'rooftop');
    addBox(0, 6.2, -12.4, 30, 2.8, 0.14, materials.windowGlass, null, false, false);
    addBox(0, 6.2, -8.6, 30, 2.8, 0.14, materials.windowGlass, null, false, false);
    addBox(0, 7.65, -10.5, 30.6, 0.35, 4.4, materials.concreteAccent, null, false, true);

    // REAL 3D ARCTIC ASSETS: Geodesic Lab Domes, Tracked Snow Rover, Dense Snow-Pine Forest!
    addPropModel(ASSET_MANIFEST.props.geodesicDome, 0, 0, -29.5, 0, {
      targetMaxDim: 11.5,
      colliderSize: [9.0, 5.2, 9.0],
    });
    addPropModel(ASSET_MANIFEST.props.geodesicDome, -35, 0, -32, 0.7, {
      targetMaxDim: 8.5,
      colliderSize: [6.8, 4.0, 6.8],
    });
    addPropModel(ASSET_MANIFEST.props.snowRover, 10.5, 0, 20.5, -0.58, {
      targetMaxDim: 6.6,
      colliderSize: [3.2, 2.5, 5.4],
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, -18, 4.72, -10, 0, { targetHeight: 1.45 });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 18, 4.72, -10, 0, { targetHeight: 1.45 });

    // Dense Perimeter Forest of Real Snow-Covered Pine Trees (NO grey concrete perimeter walls!)
    const snowPines: [number, number, number, boolean][] = [
      [-43, -40, 10.5, true],
      [-28, -44, 11.5, false],
      [-14, -45, 9.5, true],
      [14, -45, 10.0, false],
      [28, -44, 11.2, true],
      [43, -40, 10.5, false],
      [-45, -22, 11.0, false],
      [-45, -4, 9.8, true],
      [-45, 16, 10.8, false],
      [-43, 34, 10.2, true],
      [45, -22, 10.4, true],
      [45, -4, 11.4, false],
      [45, 16, 9.6, true],
      [43, 34, 10.8, false],
      [-30, 44, 10.2, false],
      [-15, 45, 9.5, true],
      [15, 45, 10.5, false],
      [30, 44, 9.8, true],
      [-55, -34, 13.0, true],
      [55, -30, 12.5, false],
      [-56, 22, 12.0, false],
      [56, 26, 13.2, true],
      [-34, 28, 7.6, true],
      [34, 28, 8.0, false],
    ];
    for (let i = 0; i < snowPines.length; i++) {
      const [px, pz, h, alt] = snowPines[i];
      addPropModel(
        alt ? ASSET_MANIFEST.props.pineSnow2 : ASSET_MANIFEST.props.pineSnow1,
        px,
        0,
        pz,
        i * 0.85,
        {
          targetHeight: h,
          noCollider: Math.abs(px) > 40 || Math.abs(pz) > 40,
          colliderSize: [1.6, h, 1.6],
        },
      );
    }

    addPropModel(ASSET_MANIFEST.props.rockA, -35, 0, -14, 0.6, {
      targetMaxDim: 5.0,
      tintHex: 0xe0f2fe,
      tintStrength: 0.48,
    });
    addPropModel(ASSET_MANIFEST.props.rockB, 35, 0, 8, 1.9, {
      targetMaxDim: 5.2,
      tintHex: 0xe0f2fe,
      tintStrength: 0.48,
    });

    addJerseyBarrier(-8.5, 0, 14, 0);
    addJerseyBarrier(0, 0, 21.5, 0);
    addJerseyBarrier(-9.5, 0, -20, 0);
    addJerseyBarrier(9.5, 0, -20, 0);
    addSupplyCrate(-9.5, 0, 5.5, 1.15);
    addSupplyCrate(9.5, 0, 5.5, 1.15);
    addBarrel('bar_1', -5.5, 0, 10.5);
    addBarrel('bar_2', 6.5, 0, 9.5);
    addBarrel('bar_3', -10.2, 0, -15.5);
    addBarrel('bar_4', 10.2, 0, -15.5);
    addBarrel('bar_5', 0, 4.75, -10.5);

    // Towering Crisp Snow-Capped Glacial Mountain Peaks surrounding the snow valley
    const peaks: [number, number, number, number][] = [
      [-78, -72, 26, 44],
      [80, -68, 28, 48],
      [-84, 18, 24, 38],
      [84, 22, 25, 40],
      [0, -88, 34, 52],
      [-68, 78, 24, 34],
      [70, 78, 24, 36],
    ];
    for (const [px, pz, rad, h] of peaks) {
      addVisualCyl(px, h * 0.5 - 2, pz, 1.6, rad, h, 5, materials.concreteWall, false);
    }
  } else if (world.layoutStyle === 'citadel') {
    // =======================================================================
    // 4. NEON CITADEL — High-Altitude Cyberpunk Skyscraper Rooftop & Skyline
    // =======================================================================
    // Low transparent glass rooftop safety railings + glowing neon edge trim (open city drop!)
    for (const side of [-1, 1]) {
      addBox(0, 0.72, side * 44.8, 90, 1.35, 0.18, materials.windowGlass, null, false, false);
      addBox(0, 1.44, side * 44.8, 90, 0.14, 0.24, materials.emissiveLamp, null, false, false);
      addBox(side * 44.8, 0.72, 0, 0.18, 1.35, 90, materials.windowGlass, null, false, false);
      addBox(side * 44.8, 1.44, 0, 0.24, 0.14, 90, materials.emissiveLamp, null, false, false);
    }
    addLightMast(-38, -38);
    addLightMast(38, -38);
    addLightMast(-38, 38);
    addLightMast(38, 38);

    // Illuminated Helipad Landing Deck (Center)
    addVisualCyl(0, 0.14, 0, 9.2, 9.6, 0.28, 20, materials.concreteDark, false);
    addBox(-2.2, 0.3, 0, 0.65, 0.06, 6.2, materials.emissiveBeacon, null, false, false);
    addBox(2.2, 0.3, 0, 0.65, 0.06, 6.2, materials.emissiveBeacon, null, false, false);
    addBox(0, 0.3, 0, 4.8, 0.06, 0.65, materials.emissiveBeacon, null, false, false);
    beaconMesh.position.set(0, 9.8, -22);

    // Twin Penthouse Towers (West & East) with Neon Skylight Strips
    for (const side of [-1, 1]) {
      const tx = side * 22;
      addBox(tx, 2.3, -2, 12.5, 4.6, 20, materials.concreteWall, 'building');
      addBox(tx, 4.75, -2, 13.2, 0.4, 20.6, materials.rooftopDeck, 'rooftop');
      addBox(tx, 4.45, -2, 12.8, 0.25, 20.3, materials.emissiveLamp, null, false, false);
      addBox(tx + side * 2.5, 6.6, -2, 5.5, 3.4, 11.5, materials.windowGlass, null, false, false);
      addBox(tx + side * 2.5, 8.4, -2, 6.2, 0.4, 12.2, materials.concreteDark, null, false, true);
      addBox(tx - side * 6.2, 5.4, -2, 0.45, 1.0, 20.0, materials.steelDark, 'cover');
      addStaircase(tx - side * 8.4, 9.0, 3.0, 8.2, 0, 4.95, 'z', -1, 12);
    }

    // North Elevated Helipad Command Deck
    addBox(0, 2.2, -23, 22, 4.4, 8, materials.concreteDark, 'building');
    addBox(0, 4.6, -23, 22.8, 0.4, 8.6, materials.rooftopDeck, 'rooftop');
    addBox(0, 7.0, -23, 2.4, 4.6, 2.4, materials.steelDark, 'obstacle');
    addStaircase(0, -14.8, 3.8, 8.4, 0, 4.8, 'z', -1, 12);
    addBox(-14, 4.65, -16, 6.5, 0.38, 12, materials.steelDark, 'rooftop');
    addBox(14, 4.65, -16, 6.5, 0.38, 12, materials.steelDark, 'rooftop');

    // REAL 3D CYBERPUNK ASSETS: VTOL Dropship on Helipad, Neon Signs, Rooftop AC Units, Antennas, Megacity Towers!
    addPropModel(ASSET_MANIFEST.props.starfighter2, 0, 0.28, -2.5, Math.PI, {
      targetMaxDim: 9.2,
      colliderSize: [5.4, 2.6, 6.8],
    });
    addPropModel(ASSET_MANIFEST.props.cyberSign1, -15.6, 4.95, -2, Math.PI / 2, {
      targetHeight: 4.2,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.cyberSign2, 15.6, 4.95, -2, -Math.PI / 2, {
      targetHeight: 4.2,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.cyberSign1, 0, 4.8, -26.8, 0, {
      targetHeight: 4.8,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.cyberAc, -35, 0, 14, 0.4, {
      targetHeight: 2.2,
      colliderSize: [2.4, 2.2, 2.4],
    });
    addPropModel(ASSET_MANIFEST.props.cyberAc, 35, 0, 14, -0.4, {
      targetHeight: 2.2,
      colliderSize: [2.4, 2.2, 2.4],
    });
    addPropModel(ASSET_MANIFEST.props.cyberAntenna, -24, 4.95, -9, 0, {
      targetHeight: 6.5,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.cyberAntenna, 24, 4.95, -9, 0, {
      targetHeight: 6.5,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.computerConsole, -6.5, 0, -16, 0, { targetHeight: 1.5 });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 6.5, 0, -16, 0, { targetHeight: 1.5 });

    // Ring of 12 Real 3D Skyscraper Towers rising from below the rooftop deck!
    const citySkyline: [number, number, number, boolean][] = [
      [-64, -62, 54, false],
      [-28, -74, 62, true],
      [26, -74, 58, false],
      [64, -62, 64, true],
      [-74, -18, 48, true],
      [74, -18, 52, false],
      [-74, 24, 44, false],
      [74, 24, 48, true],
      [-58, 68, 42, true],
      [58, 68, 46, false],
      [-18, 76, 38, false],
      [22, 76, 40, true],
    ];
    for (let i = 0; i < citySkyline.length; i++) {
      const [cx, cz, h, alt] = citySkyline[i];
      addPropModel(
        alt ? ASSET_MANIFEST.props.cityTower2 : ASSET_MANIFEST.props.cityTower1,
        cx,
        -24,
        cz,
        (i % 4) * (Math.PI / 2),
        {
          targetHeight: h,
          noCollider: true,
        },
      );
      // Glowing neon penthouse crown stripe on each skyscraper
      addBox(
        cx,
        h - 24.5,
        cz,
        11,
        0.55,
        11,
        i % 2 === 0 ? materials.emissiveLamp : materials.emissiveBeacon,
        null,
        false,
        false,
      );
    }

    addJerseyBarrier(-8.5, 0, 12, 0);
    addJerseyBarrier(8.5, 0, 12, 0);
    addJerseyBarrier(0, 0, 21, 0);
    addSupplyCrate(-11, 0, -8, 1.25);
    addSupplyCrate(11, 0, -8, 1.25);
    addBarrel('bar_1', -7.2, 0, 5.5);
    addBarrel('bar_2', 7.2, 0, 5.5);
    addBarrel('bar_3', -8.8, 0, -11.5);
    addBarrel('bar_4', 8.8, 0, -11.5);
    addBarrel('bar_5', 0, 4.8, -20.0);
  } else if (world.layoutStyle === 'dockyard') {
    // =======================================================================
    // 5. HARBOR DOCKYARD — Open-Water Ocean Shipping Pier, Cargo Liner & Cranes
    // =======================================================================
    // Expansive shimmering ocean water surrounding the concrete harbor pier!
    addBox(0, -0.95, 0, 320, 0.5, 320, materials.oceanWater, null, false, true);

    // Heavy harbor pier quay coping & safety bollards (open sea view on all sides!)
    addBox(0, 0.22, -45.2, 92, 0.45, 1.2, materials.concreteAccent, null, false, true);
    addBox(0, 0.22, 45.2, 92, 0.45, 1.2, materials.concreteAccent, null, false, true);
    addBox(-45.2, 0.22, 0, 1.2, 0.45, 92, materials.concreteAccent, null, false, true);
    addBox(45.2, 0.22, 0, 1.2, 0.45, 92, materials.concreteAccent, null, false, true);
    for (let p = -40; p <= 40; p += 16) {
      addVisualCyl(p, 0.65, -45.1, 0.28, 0.34, 0.9, 8, materials.steelDark, false);
      addVisualCyl(-45.1, 0.65, p, 0.28, 0.34, 0.9, 8, materials.steelDark, false);
      addVisualCyl(45.1, 0.65, p, 0.28, 0.34, 0.9, 8, materials.steelDark, false);
    }
    addLightMast(-38, -38);
    addLightMast(38, -38);
    addLightMast(-38, 38);
    addLightMast(38, 38);

    // Central Twin-Leg Gantry Crane Superstructure
    addBox(-11, 5.2, 0, 1.4, 10.4, 1.4, materials.concreteAccent, 'obstacle');
    addBox(11, 5.2, 0, 1.4, 10.4, 1.4, materials.concreteAccent, 'obstacle');
    addBox(0, 10.4, 0, 28, 1.2, 2.2, materials.concreteAccent, null, true, false);
    addBox(0, 9.5, 0, 4.2, 1.0, 2.6, materials.steelDark, null, false, false);
    beaconMesh.position.set(0, 12.2, 0);

    // Multi-Tier Stacked Shipping Container Lanes
    addContainer(-8.5, 0, 12, false, materials.containerBlue);
    addContainer(8.5, 0, 12, false, materials.containerRust);
    addContainer(-8.5, 0, -10, true, materials.containerRust);
    addContainer(8.5, 0, -10, true, materials.containerBlue);
    addContainer(0, 0, 0, true, materials.containerBlue);
    addContainer(-16, 0, -18, false, materials.containerRust);
    addContainer(-16, 2.85, -18, false, materials.containerBlue);
    addContainer(16, 0, -18, false, materials.containerBlue);
    addContainer(16, 2.85, -18, false, materials.containerRust);

    // West & East Dockside Loading Catwalks + Stairs
    for (const side of [-1, 1]) {
      const wx = side * 21;
      addBox(wx, 4.2, 4, 8.2, 0.42, 26, materials.steelDark, 'rooftop');
      for (const cz of [-6, 4, 14]) {
        addBox(wx, 2.1, cz, 1.0, 4.2, 1.0, materials.concreteDark, 'obstacle');
      }
      addBox(wx - side * 3.9, 4.85, 4, 0.3, 0.95, 26, materials.steelTrim, 'cover');
      addStaircase(wx, 20.5, 3.2, 8.0, 0, 4.42, 'z', -1, 11);
    }

    // North Port Control Warehouse
    addBox(0, 2.3, -29, 24, 4.6, 8, materials.concreteWall, 'building');
    addBox(0, 4.7, -29, 24.8, 0.42, 8.6, materials.rooftopDeck, 'rooftop');
    addBox(0, 3.2, -24.9, 14, 1.5, 0.16, materials.windowGlass, null, false, false);

    // REAL 3D HARBOR ASSETS: Giant Moored Cargo Ships & Patrol Boats Floating in the Ocean!
    addPropModel(ASSET_MANIFEST.props.cargoShip, -60, -0.7, -8, 0, {
      targetMaxDim: 46,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.cargoShip, 62, -0.7, -14, Math.PI, {
      targetMaxDim: 44,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.harborBoat, -28, -0.7, -58, 0.4, {
      targetMaxDim: 16,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.harborBoat, 32, -0.7, -60, -0.5, {
      targetMaxDim: 16,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.harborBoat, 58, -0.7, 36, -1.2, {
      targetMaxDim: 15,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.container, -33, 0, -26, Math.PI / 2, { targetMaxDim: 6.4 });
    addPropModel(ASSET_MANIFEST.props.container, 33, 0, -26, Math.PI / 2, { targetMaxDim: 6.4 });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 0, 4.9, -27, 0, { targetHeight: 1.45 });

    // Armored Cargo APC
    group.add(buildArmoredAPC(materials, 0, 0, 20.5, 0.25));
    boxes.push({
      id: `b_${++boxCounter}`,
      center: { x: 0, y: 1.25, z: 20.5 },
      halfExtents: { x: 2.1, y: 1.25, z: 3.1 },
      tag: 'cover',
    });

    addJerseyBarrier(-11.5, 0, 21, 0);
    addJerseyBarrier(11.5, 0, 21, 0);
    addSupplyCrate(-3.5, 0, 8, 1.15);
    addSupplyCrate(3.5, 0, -16, 1.15);
    addBarrel('bar_1', -4.8, 0, 5.2);
    addBarrel('bar_2', 4.8, 0, 5.2);
    addBarrel('bar_3', -5.5, 0, -6.5);
    addBarrel('bar_4', 5.5, 0, -6.5);
    addBarrel('bar_5', -21, 4.45, 4);

    // Distant Harbor Gantry Silhouettes across the bay
    for (const [cx, cz] of [
      [-68, -74],
      [68, -74],
    ]) {
      addBox(cx, 16, cz, 3.2, 34, 3.2, materials.canyonRock, null, false, false);
      addBox(cx, 32, cz, 26, 2.2, 3.6, materials.concreteAccent, null, false, false);
    }
  } else if (world.layoutStyle === 'ruins') {
    // =======================================================================
    // 6. VERDANT SANCTUARY — Overgrown Ancient Jungle Temple & Lush Forest Canopy
    // =======================================================================
    // Expansive lush emerald jungle ground extending out beyond the stone temple plaza
    addBox(0, -0.58, 0, 280, 0.9, 280, materials.courtyardPaver, null, false, true);

    // Central Stepped Ancient Stone Ziggurat Altar
    addBox(0, 0.6, 0, 15, 1.2, 15, materials.concreteDark, 'obstacle');
    addBox(0, 1.8, 0, 10.5, 1.2, 10.5, materials.concreteWall, 'rooftop');
    addBox(0, 3.0, 0, 6.2, 1.2, 6.2, materials.concreteAccent, 'rooftop');
    addStaircase(0, 9.8, 4.0, 5.4, 0, 1.25, 'z', -1, 6);
    addStaircase(0, -9.8, 4.0, 5.4, 0, 1.25, 'z', 1, 6);
    beaconMesh.position.set(0, 7.6, 0);

    // Twin Mossy Stone Temple Watchtowers (West & East)
    for (const side of [-1, 1]) {
      const tx = side * 22;
      addBox(tx, 2.3, -4, 11.5, 4.6, 16, materials.concreteWall, 'building');
      addBox(tx, 4.7, -4, 12.2, 0.42, 16.8, materials.rooftopDeck, 'rooftop');
      addBox(tx - side * 5.8, 5.4, -4, 0.55, 1.15, 16.4, materials.concreteDark, 'cover');
      addStaircase(tx, 8.2, 3.2, 8.4, 0, 4.92, 'z', -1, 12);
    }

    // REAL 3D ANCIENT RUINS ASSETS: Temple Arches, Carved Columns, Guardian Statues & Torches!
    addPropModel(ASSET_MANIFEST.props.ruinArch, 0, 0, -25.5, 0, {
      targetHeight: 8.6,
      noCollider: true,
    });
    // Solid arch side pillars for collision while keeping central archway passable
    addInvisibleWall(-4.2, 3.5, -25.5, 2.0, 7.0, 2.2);
    addInvisibleWall(4.2, 3.5, -25.5, 2.0, 7.0, 2.2);

    addPropModel(ASSET_MANIFEST.props.ruinStatue, -10.5, 0, -21, 0.35, {
      targetHeight: 5.2,
      colliderSize: [2.2, 5.0, 2.2],
    });
    addPropModel(ASSET_MANIFEST.props.ruinStatue, 10.5, 0, -21, -0.35, {
      targetHeight: 5.2,
      colliderSize: [2.2, 5.0, 2.2],
    });

    // Ring of Standing Mossy Stone Obelisks around the Ziggurat
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(a) * 16.2;
      const pz = Math.sin(a) * 16.2;
      addBox(px, 3.2, pz, 1.75, 6.4, 1.75, materials.concreteWall, 'obstacle');
      addBox(px, 6.55, pz, 2.25, 0.45, 2.25, materials.concreteAccent, null, false, true);
    }
    // Real Fallen Broken Stone Columns resting naturally on the outer jungle flanks
    addPropModel(ASSET_MANIFEST.props.ruinColumn, -26, 0, 18, 0.65, {
      targetMaxDim: 5.4,
      colliderSize: [4.8, 1.4, 1.5],
    });
    addPropModel(ASSET_MANIFEST.props.ruinColumn, 26, 0, 18, -0.55, {
      targetMaxDim: 5.4,
      colliderSize: [4.8, 1.4, 1.5],
    });
    addPropModel(ASSET_MANIFEST.props.ruinColumn, -26, 0, -24, 1.2, {
      targetMaxDim: 5.0,
      colliderSize: [4.4, 1.3, 1.4],
    });

    // Flaming Temple Torches flanking the ziggurat steps
    for (const [tx, tz] of [
      [-3.5, 12.8],
      [3.5, 12.8],
      [-3.5, -12.8],
      [3.5, -12.8],
    ]) {
      addPropModel(ASSET_MANIFEST.props.ruinTorch, tx, 0, tz, 0, {
        targetHeight: 2.8,
        noCollider: true,
      });
    }

    // Dense Perimeter Jungle Canopy (Lush Trees & Bushes — NO concrete perimeter walls!)
    const jungleTrees: [number, number, number, boolean][] = [
      [-43, -40, 12.5, false],
      [-26, -44, 13.5, true],
      [-10, -45, 11.5, false],
      [10, -45, 12.0, true],
      [26, -44, 13.2, false],
      [43, -40, 12.8, true],
      [-45, -20, 13.0, true],
      [-45, 0, 11.8, false],
      [-45, 20, 12.6, true],
      [-42, 36, 11.5, false],
      [45, -20, 12.2, false],
      [45, 0, 13.4, true],
      [45, 20, 11.8, false],
      [42, 36, 12.5, true],
      [-28, 44, 11.8, true],
      [-14, 45, 11.0, false],
      [14, 45, 11.4, true],
      [28, 44, 12.2, false],
      [-56, -28, 15.0, false],
      [56, -24, 14.5, true],
      [-56, 26, 14.0, true],
      [56, 28, 15.2, false],
    ];
    for (let i = 0; i < jungleTrees.length; i++) {
      const [jx, jz, h, alt] = jungleTrees[i];
      addPropModel(
        alt ? ASSET_MANIFEST.props.jungleTree2 : ASSET_MANIFEST.props.jungleTree1,
        jx,
        0,
        jz,
        i * 1.15,
        {
          targetHeight: h,
          noCollider: Math.abs(jx) > 40 || Math.abs(jz) > 40,
          colliderSize: [1.8, h, 1.8],
        },
      );
    }
    for (const [bx, bz] of [
      [-34, -22],
      [34, -22],
      [-35, 14],
      [35, 14],
      [-15, 27],
      [15, 27],
      [-30, 32],
      [30, 32],
    ]) {
      addPropModel(ASSET_MANIFEST.props.bushLush, bx, 0, bz, bx * 0.3, {
        targetHeight: 2.2,
        noCollider: true,
      });
    }
    addPropModel(ASSET_MANIFEST.props.rockA, -35, 0, -30, 0.5, {
      targetMaxDim: 5.5,
      tintHex: 0x4f7044,
      tintStrength: 0.4,
    });
    addPropModel(ASSET_MANIFEST.props.rockB, 35, 0, -30, 1.4, {
      targetMaxDim: 5.5,
      tintHex: 0x4f7044,
      tintStrength: 0.4,
    });

    addJerseyBarrier(-7.5, 0, 19, 0);
    addJerseyBarrier(7.5, 0, 19, 0);
    addSupplyCrate(-11, 0, 10, 1.2);
    addSupplyCrate(11, 0, 10, 1.2);
    addSupplyCrate(0, 0, -19, 1.25);
    addBarrel('bar_1', -6.8, 0, 12);
    addBarrel('bar_2', 6.8, 0, 12);
    addBarrel('bar_3', -9.2, 0, -14);
    addBarrel('bar_4', 9.2, 0, -14);

    // Overgrown Jungle Valley Cliffs
    const cliffs: [number, number, number, number][] = [
      [-76, -68, 24, 34],
      [76, -68, 24, 36],
      [-82, 22, 22, 28],
      [82, 22, 22, 30],
      [0, -84, 30, 38],
    ];
    for (const [cx, cz, rad, h] of cliffs) {
      addVisualCyl(cx, h * 0.5 - 1, cz, rad * 0.72, rad, h, 7, materials.canyonRock, false);
    }
  } else if (world.layoutStyle === 'orbital') {
    // =======================================================================
    // 7. AEGIS ORBITAL DECK — Deep-Space Starfighter Hangar, Energy Shields & Planets
    // =======================================================================
    // Glowing Translucent Cyan Hangar Containment Energy Shields (open view into starry space!)
    for (const side of [-1, 1]) {
      addBox(0, 2.4, side * 44.8, 88, 4.6, 0.14, materials.energyShield, null, false, false);
      addBox(0, 4.8, side * 44.8, 90, 0.35, 0.5, materials.steelTrim, null, false, false);
      addBox(0, 0.25, side * 44.8, 90, 0.5, 0.65, materials.steelDark, null, false, true);
      addBox(side * 44.8, 2.4, 0, 0.14, 4.6, 88, materials.energyShield, null, false, false);
      addBox(side * 44.8, 4.8, 0, 0.5, 0.35, 90, materials.steelTrim, null, false, false);
      addBox(side * 44.8, 0.25, 0, 0.65, 0.5, 90, materials.steelDark, null, false, true);
    }

    // Central Glowing Plasma Reactor Core
    addVisualCyl(0, 1.2, 0, 3.2, 3.8, 2.4, 12, materials.steelDark, true);
    addVisualCyl(0, 6.2, 0, 1.7, 1.7, 8.2, 12, materials.emissiveBeacon, false);
    addVisualCyl(0, 10.6, 0, 3.4, 3.0, 1.4, 12, materials.steelTrim, true);
    boxes.push({
      id: `b_${++boxCounter}`,
      center: { x: 0, y: 4.5, z: 0 },
      halfExtents: { x: 3.1, y: 4.5, z: 3.1 },
      tag: 'obstacle',
    });
    beaconMesh.position.set(0, 12.4, 0);

    // Elevated Orbital Ring Catwalk (West, East, North walkways)
    addBox(-19, 4.4, 0, 6.8, 0.4, 34, materials.rooftopDeck, 'rooftop');
    addBox(19, 4.4, 0, 6.8, 0.4, 34, materials.rooftopDeck, 'rooftop');
    addBox(0, 4.4, -18, 44, 0.4, 6.0, materials.rooftopDeck, 'rooftop');
    addBox(-15.6, 4.45, 0, 0.25, 0.2, 34, materials.emissiveLamp, null, false, false);
    addBox(15.6, 4.45, 0, 0.25, 0.2, 34, materials.emissiveLamp, null, false, false);
    addBox(0, 4.45, -15, 36, 0.2, 0.25, materials.emissiveLamp, null, false, false);
    for (const pz of [-14, 0, 14]) {
      addBox(-19, 2.2, pz, 1.2, 4.4, 1.2, materials.steelDark, 'obstacle');
      addBox(19, 2.2, pz, 1.2, 4.4, 1.2, materials.steelDark, 'obstacle');
    }
    addStaircase(-19, 20.5, 3.2, 8.2, 0, 4.6, 'z', -1, 12);
    addStaircase(19, 20.5, 3.2, 8.2, 0, 4.6, 'z', -1, 12);
    addStaircase(-19, -20.5, 3.2, 8.2, 0, 4.6, 'z', 1, 12);
    addStaircase(19, -20.5, 3.2, 8.2, 0, 4.6, 'z', 1, 12);

    // REAL 3D ORBITAL ASSETS: Docked Starfighters, Huge Floating Planets, Solar Arrays & Sci-Fi Columns!
    addPropModel(ASSET_MANIFEST.props.starfighter1, -24, 0, -25, 0.45, {
      targetMaxDim: 10.8,
      colliderSize: [6.8, 2.8, 7.8],
    });
    addPropModel(ASSET_MANIFEST.props.starfighter2, 24, 0, -25, -0.45, {
      targetMaxDim: 10.8,
      colliderSize: [6.8, 2.8, 7.8],
    });
    addPropModel(ASSET_MANIFEST.props.starfighter1, 0, 0, -33, 0, {
      targetMaxDim: 10.2,
      colliderSize: [6.6, 2.8, 7.6],
    });

    // Two Huge Floating Planets suspended in Deep Space outside the hangar shields!
    addPropModel(ASSET_MANIFEST.props.spacePlanet1, -36, 17, -64, 0.4, {
      targetMaxDim: 22,
      groundBottom: false,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.spacePlanet2, 38, 20, -60, 1.2, {
      targetMaxDim: 18,
      groundBottom: false,
      noCollider: true,
    });

    // Station Solar Array Wings flanking the hangar hull in zero-G
    addPropModel(ASSET_MANIFEST.props.solarArray, -62, 6, 12, Math.PI / 2, {
      targetMaxDim: 18,
      groundBottom: false,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.solarArray, 62, 6, 12, -Math.PI / 2, {
      targetMaxDim: 18,
      groundBottom: false,
      noCollider: true,
    });

    // Sci-Fi Support Columns & Hangar Consoles
    for (const [cx, cz] of [
      [-34, 24],
      [34, 24],
      [-34, -34],
      [34, -34],
    ]) {
      addPropModel(ASSET_MANIFEST.props.scifiColumn, cx, 0, cz, 0, {
        targetHeight: 7.5,
        colliderSize: [2.2, 7.2, 2.2],
      });
    }
    addPropModel(ASSET_MANIFEST.props.computerConsole, -6.5, 0, -16, 0, { targetHeight: 1.5 });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 6.5, 0, -16, 0, { targetHeight: 1.5 });

    // Titanium Hangar Blast Bulkheads
    addBox(-9.5, 1.7, 10, 5.2, 3.4, 1.2, materials.concreteWall, 'cover');
    addBox(9.5, 1.7, 10, 5.2, 3.4, 1.2, materials.concreteWall, 'cover');
    addBox(-9.5, 1.7, -9, 5.2, 3.4, 1.2, materials.concreteWall, 'cover');
    addBox(9.5, 1.7, -9, 5.2, 3.4, 1.2, materials.concreteWall, 'cover');
    addBox(0, 1.4, 20, 8.4, 2.8, 1.2, materials.steelDark, 'cover');
    addSupplyCrate(-6, 0, 16, 1.15);
    addSupplyCrate(6, 0, 16, 1.15);
    addBarrel('bar_1', -6.2, 0, 5.5);
    addBarrel('bar_2', 6.2, 0, 5.5);
    addBarrel('bar_3', -6.2, 0, -5.5);
    addBarrel('bar_4', 6.2, 0, -5.5);
    addBarrel('bar_5', 0, 4.62, -18);
  } else if (world.layoutStyle === 'range') {
    // =======================================================================
    // 8. WOODLAND RANGE — Sunlit Pine Meadow Military Proving Ground
    // =======================================================================
    // Expansive green meadow floor extending out into pine forest
    addBox(0, -0.58, 0, 260, 0.9, 260, materials.courtyardPaver, null, false, true);

    // Firing line brick & steel shelter at Z = 28
    addBox(0, 4.6, 29, 30, 0.35, 6.0, materials.steelDark, 'rooftop');
    for (const lx of [-14, -7, 7, 14]) {
      addBox(lx, 2.3, 29, 0.4, 4.6, 5.6, materials.concreteWall, 'obstacle');
    }
    addBox(-10.5, 0.55, 25.0, 5.8, 1.1, 0.9, materials.concreteAccent, 'cover');
    addBox(10.5, 0.55, 25.0, 5.8, 1.1, 0.9, materials.concreteAccent, 'cover');

    // Distance lane markers & overhead gantries (10m, 20m, 35m, 50m downrange)
    const rangeZs = [16, 6, -9, -24];
    for (const rz of rangeZs) {
      addBox(0, 0.03, rz, 34, 0.06, 0.32, materials.emissiveBeacon, null, false, false);
      addBox(-17.5, 2.2, rz, 0.55, 4.4, 0.55, materials.steelTrim, 'obstacle');
      addBox(17.5, 2.2, rz, 0.55, 4.4, 0.55, materials.steelTrim, 'obstacle');
      addBox(0, 4.4, rz, 35.6, 0.35, 0.5, materials.steelDark, null, false, false);
    }

    // Brick & Concrete Bullet-Trap Backstop Berm at North end
    addBox(0, 3.2, -34, 40, 6.4, 2.4, materials.concreteWall, 'building');
    addBox(0, 6.6, -34, 40.8, 0.45, 2.8, materials.concreteAccent, null);
    beaconMesh.position.set(0, 8.6, -34);

    // REAL 3D WOODLAND RANGE ASSETS: Watchtowers, Bullseye Targets, Tank Target, Green Pine Forest!
    addPropModel(ASSET_MANIFEST.props.rangeWatchtower, -26, 0, 22, 0.4, {
      targetHeight: 8.8,
      colliderSize: [3.2, 8.2, 3.2],
    });
    addPropModel(ASSET_MANIFEST.props.rangeWatchtower, 26, 0, 22, -0.4, {
      targetHeight: 8.8,
      colliderSize: [3.2, 8.2, 3.2],
    });
    addPropModel(ASSET_MANIFEST.props.tankDesert, -26, 0, -14, 0.7, {
      targetMaxDim: 7.0,
      colliderSize: [4.2, 2.6, 6.0],
    });
    addPropModel(ASSET_MANIFEST.props.tentCamp, 27, 0, -12, -0.6, {
      targetMaxDim: 5.5,
      colliderSize: [4.2, 2.5, 4.2],
    });
    for (const [tx, tz] of [
      [-11, 14],
      [11, 14],
      [-13, -10],
      [13, -10],
      [-7, -26],
      [7, -26],
    ]) {
      addPropModel(ASSET_MANIFEST.props.rangeTarget, tx, 0, tz, 0, {
        targetHeight: 2.2,
        noCollider: true,
      });
    }
    addPropModel(ASSET_MANIFEST.props.computerConsole, -6.5, 0, 26.8, 0, { targetHeight: 1.35 });
    addPropModel(ASSET_MANIFEST.props.computerConsole, 6.5, 0, 26.8, 0, { targetHeight: 1.35 });

    // Dense Green Pine Forest framing the entire proving ground meadow
    const woodlandPines: [number, number, number][] = [
      [-43, -40, 12.0],
      [-26, -44, 13.0],
      [0, -45, 12.5],
      [26, -44, 13.2],
      [43, -40, 11.8],
      [-44, -18, 12.6],
      [-44, 4, 11.5],
      [-44, 24, 12.2],
      [44, -18, 12.0],
      [44, 4, 13.0],
      [44, 24, 11.8],
      [-34, 42, 11.5],
      [34, 42, 12.0],
      [-55, -26, 14.5],
      [55, -24, 14.0],
      [-55, 18, 13.8],
      [55, 20, 14.2],
    ];
    for (let i = 0; i < woodlandPines.length; i++) {
      const [px, pz, h] = woodlandPines[i];
      addPropModel(ASSET_MANIFEST.props.pineGreen, px, 0, pz, i * 0.9, {
        targetHeight: h,
        noCollider: true,
      });
    }

    addJerseyBarrier(-9.5, 0, 12, 0);
    addJerseyBarrier(9.5, 0, 12, 0);
    addDestructibleCrate(-4.2, 0, 14, 1.25);
    addDestructibleCrate(4.2, 0, 14, 1.25);
    addDestructibleCrate(0, 0, 4, 1.35);
    addDestructibleGlass(-6.5, 0, 8, 3.4, 2.2, 0.16);
    addDestructibleGlass(6.5, 0, 8, 3.4, 2.2, 0.16);
    addDestructibleGlass(0, 0, -4, 4.0, 2.3, 0.16);
    addBarrel('bar_1', -11, 0, 6);
    addBarrel('bar_2', 11, 0, 6);
    addBarrel('bar_3', -8, 0, -14);
    addBarrel('bar_4', 8, 0, -14);
  }

  // Place breakable wooden supply crates & tempered glass panels in all 7 combat worlds
  if (world.layoutStyle !== 'range') {
    addDestructibleCrate(-4.0, 0, 15.5, 1.25);
    addDestructibleCrate(4.0, 0, 15.5, 1.25);
    addDestructibleCrate(-12.5, 0, 2.0, 1.25);
    addDestructibleCrate(12.5, 0, 2.0, 1.25);
    addDestructibleCrate(0, 0, -14.5, 1.3);
    addDestructibleGlass(-6.8, 0, 4.2, 3.2, 2.1, 0.16);
    addDestructibleGlass(6.8, 0, 4.2, 3.2, 2.1, 0.16);
    addDestructibleGlass(0, 0, 14.5, 3.6, 2.0, 0.16);
  }

  // =========================================================================
  // FLUSH STATIC GEOMETRY BATCHES (1 draw call per unique material!)
  // =========================================================================
  for (const bucket of batchBuckets.values()) {
    if (bucket.geos.length === 0) continue;
    const merged = mergeGeometries(bucket.geos, false);
    for (const g of bucket.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    group.add(mesh);
  }

  // =========================================================================
  // SPAWNS, PATROL ROUTES & 10 DIVERSE PICKUPS
  // =========================================================================
  playerSpawn = { position: { x: 0, y: 0.05, z: 34 }, yaw: 0 };

  const roofY =
    world.layoutStyle === 'foundry'
      ? 4.02
      : world.layoutStyle === 'citadel'
        ? 4.95
        : world.layoutStyle === 'dockyard'
          ? 4.42
          : world.layoutStyle === 'ruins'
            ? 4.92
            : world.layoutStyle === 'orbital'
              ? 4.6
              : 4.65;

  patrolRoutes = [
    {
      id: 'route_center_west',
      archetype: 'trooper',
      waypoints: [
        { x: -10, y: 0, z: 4 },
        { x: -10, y: 0, z: -12 },
        { x: -3, y: 0, z: -16 },
        { x: -4, y: 0, z: 6 },
      ],
    },
    {
      id: 'route_center_east',
      archetype: 'trooper',
      waypoints: [
        { x: 10, y: 0, z: 4 },
        { x: 10, y: 0, z: -12 },
        { x: 3, y: 0, z: -16 },
        { x: 4, y: 0, z: 6 },
      ],
    },
    {
      id: 'route_flank_rusher_w',
      archetype: 'rusher',
      waypoints: [
        { x: -13, y: 0, z: 16 },
        { x: -11, y: 0, z: -4 },
        { x: -14, y: 0, z: -22 },
      ],
    },
    {
      id: 'route_flank_rusher_e',
      archetype: 'rusher',
      waypoints: [
        { x: 13, y: 0, z: 16 },
        { x: 11, y: 0, z: -4 },
        { x: 14, y: 0, z: -22 },
      ],
    },
    {
      id: 'route_overwatch_w',
      archetype: 'marksman',
      waypoints: [
        { x: -19, y: roofY, z: -6 },
        { x: -19, y: roofY, z: 5 },
      ],
    },
    {
      id: 'route_overwatch_e',
      archetype: 'marksman',
      waypoints: [
        { x: 19, y: roofY, z: -6 },
        { x: 19, y: roofY, z: 5 },
      ],
    },
    {
      id: 'route_north_heavy',
      archetype: 'heavy',
      waypoints: [
        { x: -6, y: 0, z: -20 },
        { x: 6, y: 0, z: -20 },
        { x: 0, y: 0, z: -14 },
      ],
    },
    {
      id: 'route_aerial_drone',
      archetype: 'drone',
      waypoints: [
        { x: -12, y: 5.2, z: -6 },
        { x: 12, y: 5.2, z: -6 },
        { x: 10, y: 4.8, z: 10 },
        { x: -10, y: 4.8, z: 10 },
      ],
    },
  ];

  enemySpawns = [
    {
      position: { x: -10, y: 0, z: -6 },
      yaw: 0,
      archetype: 'trooper',
      routeId: 'route_center_west',
    },
    {
      position: { x: 10, y: 0, z: -6 },
      yaw: 0,
      archetype: 'trooper',
      routeId: 'route_center_east',
    },
    {
      position: { x: -13, y: 0, z: 8 },
      yaw: 0,
      archetype: 'rusher',
      routeId: 'route_flank_rusher_w',
    },
    {
      position: { x: 13, y: 0, z: 8 },
      yaw: 0,
      archetype: 'rusher',
      routeId: 'route_flank_rusher_e',
    },
    {
      position: { x: -19, y: roofY, z: -2 },
      yaw: Math.PI * 0.5,
      archetype: 'marksman',
      routeId: 'route_overwatch_w',
    },
    {
      position: { x: 19, y: roofY, z: -2 },
      yaw: -Math.PI * 0.5,
      archetype: 'marksman',
      routeId: 'route_overwatch_e',
    },
    { position: { x: 0, y: 0, z: -20 }, yaw: 0, archetype: 'heavy', routeId: 'route_north_heavy' },
    {
      position: { x: 0, y: 5.0, z: -4 },
      yaw: 0,
      archetype: 'drone',
      routeId: 'route_aerial_drone',
    },
  ];

  const pickupCoords: { id: string; type: PickupSpawn['type']; pos: Vec3Tuple }[] = [
    { id: 'pk_med_1', type: 'medkit', pos: { x: -11.5, y: 0, z: 25.5 } },
    { id: 'pk_ammo_1', type: 'ammo', pos: { x: 11.5, y: 0, z: 25.5 } },
    { id: 'pk_armor_1', type: 'armor', pos: { x: -14.0, y: 0, z: -17.0 } },
    { id: 'pk_grenade_1', type: 'grenade', pos: { x: 14.0, y: 0, z: -17.0 } },
    { id: 'pk_credits_1', type: 'credits', pos: { x: -19, y: roofY, z: 0 } },
    { id: 'pk_overdrive_1', type: 'overdrive', pos: { x: 19, y: roofY, z: 0 } },
    { id: 'pk_quad_1', type: 'quad_damage', pos: { x: 0, y: 0, z: -16.5 } },
    { id: 'pk_gadget_1', type: 'gadget_pack', pos: { x: -13.5, y: 0, z: 4.0 } },
    { id: 'pk_adren_1', type: 'adrenaline', pos: { x: 13.5, y: 0, z: 4.0 } },
    { id: 'pk_intel_1', type: 'intel_cache', pos: { x: 0, y: 0, z: 16.5 } },
  ];

  pickups = pickupCoords.map((p) => ({
    id: p.id,
    type: p.type,
    position: p.pos,
  }));

  if (world.layoutStyle === 'range') {
    playerSpawn = { position: { x: 0, y: 0.05, z: 24.5 }, yaw: 0 };
    patrolRoutes = [
      {
        id: 'range_10m',
        archetype: 'trooper',
        waypoints: [
          { x: -10, y: 0, z: 16 },
          { x: 10, y: 0, z: 16 },
        ],
      },
      {
        id: 'range_20m',
        archetype: 'rusher',
        waypoints: [
          { x: 12, y: 0, z: 6 },
          { x: -12, y: 0, z: 6 },
        ],
      },
      {
        id: 'range_35m',
        archetype: 'heavy',
        waypoints: [
          { x: -12, y: 0, z: -9 },
          { x: 12, y: 0, z: -9 },
        ],
      },
      {
        id: 'range_50m',
        archetype: 'marksman',
        waypoints: [
          { x: 10, y: 0, z: -24 },
          { x: -10, y: 0, z: -24 },
        ],
      },
      {
        id: 'range_aerial',
        archetype: 'drone',
        waypoints: [
          { x: -10, y: 4.5, z: -4 },
          { x: 10, y: 4.5, z: -4 },
        ],
      },
    ];
    enemySpawns = [
      { position: { x: -4, y: 0, z: 16 }, yaw: 0, archetype: 'trooper', routeId: 'range_10m' },
      { position: { x: 4, y: 0, z: 6 }, yaw: 0, archetype: 'rusher', routeId: 'range_20m' },
      { position: { x: -2, y: 0, z: -9 }, yaw: 0, archetype: 'heavy', routeId: 'range_35m' },
      { position: { x: 3, y: 0, z: -24 }, yaw: 0, archetype: 'marksman', routeId: 'range_50m' },
      { position: { x: 0, y: 4.5, z: -4 }, yaw: 0, archetype: 'drone', routeId: 'range_aerial' },
    ];
    pickups = [
      { id: 'pk_ammo_r1', type: 'ammo', position: { x: -4.5, y: 0, z: 26.5 } },
      { id: 'pk_grenade_r1', type: 'grenade', position: { x: 4.5, y: 0, z: 26.5 } },
      { id: 'pk_overdrive_r1', type: 'overdrive', position: { x: 0, y: 0, z: 23.0 } },
    ];
  }

  populateTacticalBiomeProps(world, addPropModel, destructibleSpawns);

  const radarFootprints: RadarFootprint[] = boxes
    .filter((b) => b.tag === 'building' || b.tag === 'cover' || b.tag === 'obstacle')
    .map((b) => ({
      x: b.center.x,
      z: b.center.z,
      w: b.halfExtents.x * 2,
      d: b.halfExtents.z * 2,
    }));

  const dispose = () => {
    worldDisposed = true;
    group.traverse((obj) => {
      obj.userData.disposed = true;
    });
    disposeObjectSafe(group);
  };

  return {
    world,
    group,
    boxes,
    ramps,
    playerSpawn,
    enemySpawns,
    patrolRoutes,
    pickups,
    explosiveBarrels,
    destructibleSpawns,
    radarFootprints,
    beaconMesh,
    dispose,
  };
}
