import * as THREE from 'three';
import { disposeObjectSafe } from '../../assetSystem/AssetManager';
import { getWorldById } from '../../data/WorldsCatalog';
import type { MaterialLibrary } from '../../rendering/ProceduralMaterials';
import type {
  BoxColliderDef,
  CustomArenaBlueprint,
  PatrolRoute,
  PickupSpawn,
  RampColliderDef,
  SpawnPoint,
  Vec3Tuple,
  WorldDefinition,
} from '../../types/game';
import { gridCellToWorldXZ } from '../../utils/TacticalExpansionLogic';
import type { DestructibleSpawnDef } from '../DestructibleManager';
import { buildExplosiveBarrel, type ExplosiveBarrelEntity } from '../PropFactory';
import type { BuiltWorldData, RadarFootprint } from '../WorldBuilder';

/**
 * Builds a complete, immediately playable 3D Arena from a user-authored
 * Arena Forge CustomArenaBlueprint.
 */
export function buildCustomArenaWorld(
  blueprint: CustomArenaBlueprint,
  materials: MaterialLibrary,
): BuiltWorldData {
  const baseWorld = getWorldById(blueprint.biomeWorldId);
  const world: WorldDefinition = {
    ...baseWorld,
    name: `${blueprint.name} (Forge)`,
  };
  const group = new THREE.Group();
  group.name = `CustomArena_${blueprint.id}`;

  const boxes: BoxColliderDef[] = [];
  const ramps: RampColliderDef[] = [];
  const explosiveBarrels: ExplosiveBarrelEntity[] = [];
  const destructibleSpawns: DestructibleSpawnDef[] = [];
  const customBreachDoors: Vec3Tuple[] = [];
  const customGenerators: Vec3Tuple[] = [];
  const customJumpPads: Vec3Tuple[] = [];
  let boxId = 0;

  // 1. Arena ground plane & perimeter containment walls
  const arenaHalf = 32;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 12, arenaHalf * 2 + 12),
    materials.courtyardPaver,
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const wallSpecs: Array<[number, number, number, number, number, number]> = [
    [0, 3.2, -arenaHalf, arenaHalf * 2, 6.4, 1.4],
    [0, 3.2, arenaHalf, arenaHalf * 2, 6.4, 1.4],
    [-arenaHalf, 3.2, 0, 1.4, 6.4, arenaHalf * 2],
    [arenaHalf, 3.2, 0, 1.4, 6.4, arenaHalf * 2],
  ];
  wallSpecs.forEach(([x, y, z, w, h, d]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.concreteWall);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
    boxes.push({
      id: `forge_perim_${++boxId}`,
      center: { x, y, z },
      halfExtents: { x: w * 0.5, y: h * 0.5, z: d * 0.5 },
      tag: 'wall',
    });
  });

  let playerSpawn: SpawnPoint = { position: { x: 0, y: 0.05, z: 21 }, yaw: 0 };
  const enemySpawns: SpawnPoint[] = [];
  const patrolRoutes: PatrolRoute[] = [];

  // 2. Materialize every placed Forge grid cell into real 3D geometry + colliders
  blueprint.items.forEach((item, idx) => {
    const { x, z } = gridCellToWorldXZ(item.gx, item.gz, blueprint.gridSize);
    if (item.kind === 'player_spawn') {
      playerSpawn = { position: { x, y: 0.05, z }, yaw: 0 };
    } else if (item.kind === 'enemy_spawn') {
      const routeId = `forge_route_${idx}`;
      const archCycle: Array<SpawnPoint['archetype']> = [
        'trooper',
        'rusher',
        'marksman',
        'heavy',
        'drone',
      ];
      const archetype = archCycle[enemySpawns.length % archCycle.length] ?? 'trooper';
      enemySpawns.push({
        position: { x, y: archetype === 'drone' ? 4.8 : 0, z },
        yaw: 0,
        archetype,
        routeId,
      });
      patrolRoutes.push({
        id: routeId,
        archetype,
        waypoints: [
          { x, y: archetype === 'drone' ? 4.8 : 0, z },
          { x: x * 0.4, y: archetype === 'drone' ? 4.8 : 0, z: z * 0.4 },
        ],
      });
    } else if (item.kind === 'wall') {
      const w = 3.1;
      const h = 3.6;
      const d = 3.1;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials.concreteWall);
      mesh.position.set(x, h * 0.5, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      boxes.push({
        id: `forge_wall_${++boxId}`,
        center: { x, y: h * 0.5, z },
        halfExtents: { x: w * 0.5, y: h * 0.5, z: d * 0.5 },
        tag: 'building',
      });
    } else if (item.kind === 'crate') {
      destructibleSpawns.push({
        id: `forge_crate_${idx}`,
        kind: 'crate',
        position: { x, y: 0.72, z },
        size: { x: 1.45, y: 1.45, z: 1.45 },
      });
    } else if (item.kind === 'glass') {
      destructibleSpawns.push({
        id: `forge_glass_${idx}`,
        kind: 'glass',
        position: { x, y: 1.35, z },
        size: { x: 2.8, y: 2.6, z: 0.2 },
      });
    } else if (item.kind === 'concrete_cover') {
      destructibleSpawns.push({
        id: `forge_conc_${idx}`,
        kind: 'concrete',
        position: { x, y: 0.72, z },
        size: { x: 2.4, y: 1.4, z: 0.85 },
      });
    } else if (item.kind === 'barrel') {
      const barrel = buildExplosiveBarrel(`forge_barrel_${idx}`, { x, y: 0, z }, materials);
      group.add(barrel.meshGroup);
      explosiveBarrels.push(barrel);
    } else if (item.kind === 'breach_door') {
      customBreachDoors.push({ x, y: 0, z });
    } else if (item.kind === 'shield_generator') {
      customGenerators.push({ x, y: 0, z });
    } else if (item.kind === 'jump_pad') {
      customJumpPads.push({ x, y: 0, z });
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.3, 0.16, 16),
        materials.emissiveBeacon,
      );
      pad.position.set(x, 0.08, z);
      group.add(pad);
    }
  });

  if (enemySpawns.length === 0) {
    enemySpawns.push(
      { position: { x: -10, y: 0, z: -12 }, yaw: 0, archetype: 'trooper', routeId: 'forge_def_1' },
      { position: { x: 10, y: 0, z: -12 }, yaw: 0, archetype: 'rusher', routeId: 'forge_def_2' },
      { position: { x: 0, y: 0, z: -16 }, yaw: 0, archetype: 'heavy', routeId: 'forge_def_3' },
    );
    patrolRoutes.push(
      {
        id: 'forge_def_1',
        archetype: 'trooper',
        waypoints: [
          { x: -10, y: 0, z: -12 },
          { x: -4, y: 0, z: -4 },
        ],
      },
      {
        id: 'forge_def_2',
        archetype: 'rusher',
        waypoints: [
          { x: 10, y: 0, z: -12 },
          { x: 4, y: 0, z: -4 },
        ],
      },
      {
        id: 'forge_def_3',
        archetype: 'heavy',
        waypoints: [
          { x: 0, y: 0, z: -16 },
          { x: 0, y: 0, z: -6 },
        ],
      },
    );
  }

  const pickups: PickupSpawn[] = [
    { id: 'forge_pk_med', type: 'medkit', position: { x: -12, y: 0, z: 16 } },
    { id: 'forge_pk_ammo', type: 'ammo', position: { x: 12, y: 0, z: 16 } },
    { id: 'forge_pk_armor', type: 'armor', position: { x: 0, y: 0, z: 0 } },
    { id: 'forge_pk_over', type: 'overdrive', position: { x: 0, y: 0, z: -12 } },
  ];

  const beaconMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    materials.emissiveBeacon,
  );
  beaconMesh.position.set(0, 7.5, 0);
  group.add(beaconMesh);

  const radarFootprints: RadarFootprint[] = boxes
    .filter((b) => b.tag === 'building' || b.tag === 'cover')
    .map((b) => ({
      x: b.center.x,
      z: b.center.z,
      w: b.halfExtents.x * 2,
      d: b.halfExtents.z * 2,
    }));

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
    customBreachDoors,
    customGenerators,
    customJumpPads,
    dispose: () => {
      group.traverse((obj) => {
        obj.userData.disposed = true;
      });
      disposeObjectSafe(group);
    },
  };
}
