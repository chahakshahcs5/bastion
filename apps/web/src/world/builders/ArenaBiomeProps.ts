import type { ModelInstantiateOptions } from '../../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../../assetSystem/AssetManifest';
import type { WorldDefinition } from '../../types/game';
import type { DestructibleSpawnDef } from '../DestructibleManager';

export type AddPropModelFn = (
  url: string,
  x: number,
  y: number,
  z: number,
  rotY?: number,
  opts?: ModelInstantiateOptions & {
    colliderSize?: [number, number, number];
    noCollider?: boolean;
    pitchX?: number;
    rollZ?: number;
  },
) => void;

/**
 * Places biome-authentic real CC0 GLB props and destructible concrete cover
 * chunks across standard combat arenas.
 */
export function populateTacticalBiomeProps(
  world: WorldDefinition,
  addPropModel: AddPropModelFn,
  destructibleSpawns: DestructibleSpawnDef[],
): void {
  if (world.layoutStyle === 'range') return;

  const concreteCoords: Array<[number, number, number]> = [
    [-8.5, 0.72, 10.5],
    [8.5, 0.72, 10.5],
    [-6.5, 0.72, -10.5],
    [6.5, 0.72, -10.5],
  ];
  concreteCoords.forEach(([cx, cy, cz], idx) => {
    destructibleSpawns.push({
      id: `destr_conc_${idx + 1}`,
      kind: 'concrete',
      position: { x: cx, y: cy, z: cz },
      size: { x: 2.2, y: 1.4, z: 0.75 },
    });
  });

  if (world.layoutStyle === 'courtyard') {
    addPropModel(ASSET_MANIFEST.props.reconBuggy, -23, 0, 17, 0.45, {
      targetMaxDim: 4.8,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.props.crateStack, 22, 0, 16, 0.3, {
      targetMaxDim: 2.6,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.props.fuelCanister, -11, 0, -14, 0, {
      targetMaxDim: 1.2,
      groundBottom: true,
      noCollider: true,
    });
  } else if (world.layoutStyle === 'citadel' || world.layoutStyle === 'dockyard') {
    addPropModel(ASSET_MANIFEST.props.holoBillboard, -22, 4.5, -18, 0.5, {
      targetMaxDim: 4.4,
      groundBottom: false,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.holoBillboard, 22, 4.5, -18, -0.5, {
      targetMaxDim: 4.4,
      groundBottom: false,
      noCollider: true,
    });
    addPropModel(ASSET_MANIFEST.props.crateStack, -23, 0, 14, 0.2, {
      targetMaxDim: 2.5,
      groundBottom: true,
    });
  } else if (world.layoutStyle === 'ruins') {
    addPropModel(ASSET_MANIFEST.props.ancientObelisk, -23, 0, -17, 0.2, {
      targetMaxDim: 5.5,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.props.ancientObelisk, 23, 0, -17, -0.2, {
      targetMaxDim: 5.5,
      groundBottom: true,
    });
  } else if (world.layoutStyle === 'orbital' || world.layoutStyle === 'foundry') {
    addPropModel(ASSET_MANIFEST.gadgets.flakTurret, -23, 0, -16, 0.6, {
      targetMaxDim: 3.2,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.gadgets.flakTurret, 23, 0, -16, -0.6, {
      targetMaxDim: 3.2,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.props.fuelCanister, 12, 0, 12, 0.4, {
      targetMaxDim: 1.3,
      groundBottom: true,
      noCollider: true,
    });
  } else if (world.layoutStyle === 'outpost') {
    addPropModel(ASSET_MANIFEST.props.reconBuggy, 22, 0, 17, -0.5, {
      targetMaxDim: 4.6,
      groundBottom: true,
    });
    addPropModel(ASSET_MANIFEST.props.crateStack, -22, 0, 16, 0.1, {
      targetMaxDim: 2.5,
      groundBottom: true,
    });
  }
}
