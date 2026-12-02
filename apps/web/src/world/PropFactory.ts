import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type { Vec3Tuple } from '../types/game';

export interface ExplosiveBarrelEntity {
  id: string;
  position: Vec3Tuple;
  meshGroup: THREE.Group;
  hp: number;
  maxHp: number;
  exploded: boolean;
  respawnTimer: number;
}

/**
 * Reusable composite 3D prop builders powered by real downloaded GLB models
 * (`barrel_red.glb`, `tank_apc.glb`, `radar_antenna.glb`) with instant
 * procedural fallbacks while assets decode.
 */
export function buildExplosiveBarrel(
  id: string,
  pos: Vec3Tuple,
  materials: MaterialLibrary,
): ExplosiveBarrelEntity {
  const g = new THREE.Group();
  g.position.set(pos.x, pos.y, pos.z);
  g.userData.barrelId = id;

  const fallback = new THREE.Group();
  g.add(fallback);

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 1.12, 12),
    materials.barrelRed,
  );
  body.position.y = 0.56;
  body.castShadow = true;
  body.receiveShadow = true;
  body.userData.barrelId = id;
  fallback.add(body);

  // Two dark steel reinforcement hoops
  for (const ry of [0.24, 0.88]) {
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.385, 0.385, 0.06, 12),
      materials.steelDark,
    );
    rim.position.y = ry;
    rim.userData.barrelId = id;
    fallback.add(rim);
  }

  // Hazard band around middle
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.372, 0.372, 0.16, 12),
    materials.barrelHazard,
  );
  band.position.y = 0.56;
  band.userData.barrelId = id;
  fallback.add(band);

  // Top filler cap
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.05, 8),
    materials.steelTrim,
  );
  cap.position.set(0.14, 1.14, 0.05);
  fallback.add(cap);

  void assetManager
    .instantiateStatic(ASSET_MANIFEST.props.barrelRed, {
      targetHeight: 1.15,
      groundBottom: true,
      tintHex: 0xc92a24,
      tintStrength: 0.45,
    })
    .then((model) => {
      if (g.userData.disposed) {
        disposeObjectSafe(model);
        return;
      }
      model.traverse((child) => {
        child.userData.barrelId = id;
      });
      g.add(model);
      fallback.visible = false;
    })
    .catch(() => {});

  return {
    id,
    position: { ...pos },
    meshGroup: g,
    hp: 38,
    maxHp: 38,
    exploded: false,
    respawnTimer: 0,
  };
}

export function buildArmoredAPC(
  materials: MaterialLibrary,
  x: number,
  y: number,
  z: number,
  rotY: number,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const fallback = new THREE.Group();
  g.add(fallback);

  // Lower armored hull
  const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.9, 5.8), materials.apcHull);
  lowerHull.position.y = 1.0;
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  fallback.add(lowerHull);

  // Sloped upper crew cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.72, 3.6), materials.apcHull);
  cabin.position.set(0, 1.76, -0.3);
  cabin.castShadow = true;
  fallback.add(cabin);

  // Armored windshield strip
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.36, 0.12), materials.windowGlass);
  glass.position.set(0, 1.78, 1.52);
  fallback.add(glass);

  // Roof remote turret + barrel
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 0.34, 8), materials.steelDark);
  turret.position.set(0, 2.28, -0.2);
  fallback.add(turret);

  const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 1.85, 8), materials.steelTrim);
  cannon.rotation.x = Math.PI / 2;
  cannon.position.set(0, 2.32, 0.9);
  fallback.add(cannon);

  // Front headlights
  for (const sx of [-0.95, 0.95]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), materials.emissiveLamp);
    light.position.set(sx, 1.15, 2.92);
    fallback.add(light);
  }

  // 6 heavy off-road tires (3 per side)
  const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.44, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.48, 8);
  hubGeo.rotateZ(Math.PI / 2);

  for (const sx of [-1.42, 1.42]) {
    for (const wz of [-1.85, 0.0, 1.85]) {
      const wheel = new THREE.Mesh(wheelGeo, materials.rubberTire);
      wheel.position.set(sx, 0.56, wz);
      wheel.castShadow = true;
      fallback.add(wheel);

      const hub = new THREE.Mesh(hubGeo, materials.steelTrim);
      hub.position.set(sx, 0.56, wz);
      fallback.add(hub);
    }
  }

  void assetManager
    .instantiateStatic(ASSET_MANIFEST.props.tankApc, {
      targetMaxDim: 6.2,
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

  return g;
}

export function buildRadarDish(
  materials: MaterialLibrary,
  x: number,
  y: number,
  z: number,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  const fallback = new THREE.Group();
  g.add(fallback);

  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 1.25, 2.2, 8),
    materials.concreteDark,
  );
  pedestal.position.y = 1.1;
  fallback.add(pedestal);

  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 0.5), materials.steelDark);
  yoke.position.y = 2.6;
  fallback.add(yoke);

  const dishHolder = new THREE.Group();
  dishHolder.position.y = 3.2;
  dishHolder.rotation.x = -0.45;
  const dish = new THREE.Mesh(
    new THREE.CylinderGeometry(2.3, 0.5, 0.55, 14),
    materials.steelTrim,
  );
  dish.rotation.x = Math.PI / 2;
  dishHolder.add(dish);

  const emitter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.16, 1.45, 8),
    materials.emissiveBeacon,
  );
  emitter.rotation.x = Math.PI / 2;
  emitter.position.z = 0.75;
  dishHolder.add(emitter);

  fallback.add(dishHolder);

  void assetManager
    .instantiateStatic(ASSET_MANIFEST.props.radarAntenna, {
      targetHeight: 5.2,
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

  return g;
}
