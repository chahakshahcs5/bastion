import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST, getPickupAssetKey } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type { PickupSpawn, PickupType, RadarBlip, Vec3Tuple } from '../types/game';
import { dist3D } from '../utils/MathUtils';

interface ActivePickup {
  def: PickupSpawn;
  holder: THREE.Group;
  meshGroup: THREE.Group;
  available: boolean;
  respawnTimer: number;
  baseY: number;
}

export interface PickupCollectedEvent {
  type: PickupType;
  position: Vec3Tuple;
  notice: string;
  colorHex: number;
}

const RESPAWN_SECONDS = 18;

/**
 * Manages 6 distinct procedural 3D pickup types (Medkit, Armor Plate, Ammo Crate,
 * Grenade Satchel, Credit Bounty Cache, Overdrive Stim) with hover animations
 * and clean world-switch rebuilding.
 */
export class PickupManager {
  public readonly group = new THREE.Group();
  private readonly items: ActivePickup[] = [];
  private readonly ownedMaterials: Record<string, THREE.Material> = {};
  private readonly sharedMaterials: MaterialLibrary;

  constructor(scene: THREE.Scene, materials: MaterialLibrary, defs: PickupSpawn[]) {
    this.sharedMaterials = materials;
    this.group.name = 'Pickups';
    scene.add(this.group);

    this.ownedMaterials.medWhite = new THREE.MeshStandardMaterial({
      color: 0xeae6de,
      roughness: 0.45,
      metalness: 0.1,
    });
    this.ownedMaterials.medCross = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    });
    this.ownedMaterials.armorPlate = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.35,
      metalness: 0.65,
    });
    this.ownedMaterials.armorGlow = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    this.ownedMaterials.ammoCase = new THREE.MeshStandardMaterial({
      color: 0x4b533e,
      roughness: 0.65,
      metalness: 0.25,
    });
    this.ownedMaterials.ammoStripe = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    this.ownedMaterials.grenadeBody = new THREE.MeshStandardMaterial({
      color: 0x3b4d36,
      roughness: 0.55,
      metalness: 0.35,
    });
    this.ownedMaterials.grenadeGlow = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.7,
      roughness: 0.25,
    });
    this.ownedMaterials.creditGold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 1.4,
      roughness: 0.22,
      metalness: 0.85,
    });
    this.ownedMaterials.overdriveViolet = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0x9333ea,
      emissiveIntensity: 2.0,
      roughness: 0.18,
      metalness: 0.4,
    });
    this.ownedMaterials.quadCore = new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      emissive: 0xea580c,
      emissiveIntensity: 2.4,
      roughness: 0.15,
      metalness: 0.75,
    });
    this.ownedMaterials.gadgetCyan = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x0891b2,
      emissiveIntensity: 1.9,
      roughness: 0.2,
      metalness: 0.55,
    });
    this.ownedMaterials.adrenalineGreen = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.35,
    });
    this.ownedMaterials.intelDark = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.7,
    });

    this.rebuild(defs);
  }

  public rebuild(defs: PickupSpawn[]): void {
    for (const item of this.items) {
      item.holder.userData.disposed = true;
      item.meshGroup.userData.disposed = true;
      disposeObjectSafe(item.holder);
      this.group.remove(item.holder);
    }
    this.items.length = 0;

    for (const def of defs) {
      const holder = new THREE.Group();
      holder.position.set(def.position.x, def.position.y, def.position.z);

      const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(0.55, 14),
        this.sharedMaterials.contactShadow,
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.025;
      holder.add(shadow);

      const meshGroup = this.buildPickupVisual(def.type);
      meshGroup.position.y = 0.5;
      holder.add(meshGroup);
      this.group.add(holder);

      this.items.push({
        def,
        holder,
        meshGroup,
        available: true,
        respawnTimer: 0,
        baseY: 0.5,
      });
    }
  }

  private buildPickupVisual(type: PickupType): THREE.Group {
    const g = new THREE.Group();
    const fallback = new THREE.Group();
    g.add(fallback);

    const haloMat =
      type === 'medkit'
        ? this.ownedMaterials.medCross
        : type === 'armor'
          ? this.ownedMaterials.armorGlow
          : type === 'ammo'
            ? this.ownedMaterials.ammoStripe
            : type === 'grenade'
              ? this.ownedMaterials.grenadeGlow
              : type === 'credits' || type === 'intel_cache'
                ? this.ownedMaterials.creditGold
                : type === 'quad_damage'
                  ? this.ownedMaterials.quadCore
                  : type === 'gadget_pack'
                    ? this.ownedMaterials.gadgetCyan
                    : type === 'adrenaline'
                      ? this.ownedMaterials.adrenalineGreen
                      : this.ownedMaterials.overdriveViolet;

    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.024, 6, 20), haloMat);
    haloRing.rotation.x = Math.PI / 2;
    haloRing.position.y = -0.32;
    g.add(haloRing);

    const ref = getPickupAssetKey(type);
    const assetUrl =
      ref.category === 'pickups'
        ? ASSET_MANIFEST.pickups[ref.key as keyof typeof ASSET_MANIFEST.pickups]
        : ASSET_MANIFEST.throwables[ref.key as keyof typeof ASSET_MANIFEST.throwables];

    void assetManager
      .instantiateStatic(assetUrl, {
        targetMaxDim: 0.68,
        groundBottom: false,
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

    if (type === 'medkit') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.34, 0.42),
        this.ownedMaterials.medWhite,
      );
      box.castShadow = true;
      const hBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.45),
        this.ownedMaterials.medCross,
      );
      const vBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.22, 0.45),
        this.ownedMaterials.medCross,
      );
      fallback.add(box, hBar, vBar);
    } else if (type === 'armor') {
      // Tactical ballistic plate vest icon
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.54, 0.16),
        this.ownedMaterials.armorPlate,
      );
      plate.castShadow = true;
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.1, 0.2),
        this.ownedMaterials.armorGlow,
      );
      trim.position.y = 0.08;
      const buckleL = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.14, 0.18),
        this.sharedMaterials.steelTrim,
      );
      buckleL.position.set(-0.14, 0.28, 0);
      const buckleR = buckleL.clone();
      buckleR.position.x = 0.14;
      fallback.add(plate, trim, buckleL, buckleR);
    } else if (type === 'ammo') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.32, 0.38),
        this.ownedMaterials.ammoCase,
      );
      box.castShadow = true;
      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(0.61, 0.06, 0.41),
        this.sharedMaterials.steelDark,
      );
      lid.position.y = 0.16;
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.07, 0.4),
        this.ownedMaterials.ammoStripe,
      );
      fallback.add(box, lid, stripe);
    } else if (type === 'grenade') {
      // Twin frag canister satchel
      const pouch = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.34, 0.28),
        this.ownedMaterials.grenadeBody,
      );
      pouch.castShadow = true;
      const orbL = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 10, 8),
        this.ownedMaterials.grenadeGlow,
      );
      orbL.position.set(-0.12, 0.22, 0);
      const orbR = orbL.clone();
      orbR.position.x = 0.12;
      fallback.add(pouch, orbL, orbR);
    } else if (type === 'credits') {
      // Gold tactical credit bar stack
      const bar1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.14, 0.28),
        this.ownedMaterials.creditGold,
      );
      bar1.position.y = -0.06;
      const bar2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.14, 0.24),
        this.ownedMaterials.creditGold,
      );
      bar2.position.set(0, 0.08, 0);
      bar2.rotation.y = 0.24;
      const halo = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        this.ownedMaterials.creditGold,
      );
      halo.position.y = 0.28;
      fallback.add(bar1, bar2, halo);
    } else if (type === 'quad_damage') {
      // Twin golden-orange damage core with gyroscopic rings
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        this.ownedMaterials.quadCore,
      );
      const ringA = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.032, 8, 20),
        this.ownedMaterials.creditGold,
      );
      const ringB = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.032, 8, 20),
        this.ownedMaterials.quadCore,
      );
      ringB.rotation.x = Math.PI * 0.5;
      fallback.add(core, ringA, ringB);
    } else if (type === 'gadget_pack') {
      // Tactical drone/gadget tech case with twin glowing antennas
      const caseBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.32, 0.36),
        this.ownedMaterials.intelDark,
      );
      caseBox.castShadow = true;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.08, 0.38),
        this.ownedMaterials.gadgetCyan,
      );
      const antL = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.34, 6),
        this.ownedMaterials.gadgetCyan,
      );
      antL.position.set(-0.16, 0.28, 0);
      const antR = antL.clone();
      antR.position.x = 0.16;
      fallback.add(caseBox, strip, antL, antR);
    } else if (type === 'adrenaline') {
      // Twin emerald adrenaline stim vials
      const vialL = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.48, 10),
        this.ownedMaterials.adrenalineGreen,
      );
      vialL.position.x = -0.1;
      const vialR = vialL.clone();
      vialR.position.x = 0.1;
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.12, 0.16),
        this.sharedMaterials.steelTrim,
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.03, 8, 18),
        this.ownedMaterials.adrenalineGreen,
      );
      ring.rotation.x = Math.PI * 0.5;
      fallback.add(vialL, vialR, brace, ring);
    } else if (type === 'intel_cache') {
      // Classified gold-trimmed tactical server briefcase
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.4, 0.24),
        this.ownedMaterials.intelDark,
      );
      body.castShadow = true;
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.08),
        this.ownedMaterials.creditGold,
      );
      handle.position.y = 0.25;
      const lock = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.09, 0.27),
        this.ownedMaterials.creditGold,
      );
      fallback.add(body, handle, lock);
    } else {
      // Overdrive combat stim crystal injector
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.56, 10),
        this.ownedMaterials.overdriveViolet,
      );
      cyl.rotation.z = 0.35;
      const capTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10),
        this.sharedMaterials.steelTrim,
      );
      capTop.position.set(-0.08, 0.24, 0);
      capTop.rotation.z = 0.35;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.035, 8, 18),
        this.ownedMaterials.overdriveViolet,
      );
      fallback.add(cyl, capTop, ring);
    }
    return g;
  }

  public reset(): void {
    for (const item of this.items) {
      item.available = true;
      item.respawnTimer = 0;
      item.meshGroup.visible = true;
    }
  }

  public getUnavailableIds(): string[] {
    return this.items.filter((it) => !it.available).map((it) => it.def.id);
  }

  public applyUnavailableIds(ids: ReadonlyArray<string>): void {
    const unavailSet = new Set(ids);
    for (const item of this.items) {
      const shouldBeAvailable = !unavailSet.has(item.def.id);
      if (item.available !== shouldBeAvailable) {
        item.available = shouldBeAvailable;
        item.respawnTimer = shouldBeAvailable ? 0 : RESPAWN_SECONDS;
        item.meshGroup.visible = shouldBeAvailable;
      }
    }
  }

  public tryCollectById(id: string): boolean {
    const item = this.items.find((it) => it.def.id === id);
    if (!item || !item.available) return false;
    item.available = false;
    item.respawnTimer = RESPAWN_SECONDS;
    item.meshGroup.visible = false;
    return true;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: Vec3Tuple,
    tryApply: (type: PickupType) => { collected: boolean; notice: string; colorHex: number },
    audio: AudioEngine,
    onCollectedId?: (pickupId: string) => void,
  ): PickupCollectedEvent | null {
    let event: PickupCollectedEvent | null = null;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (!item.available) {
        item.respawnTimer -= dt;
        if (item.respawnTimer <= 0) {
          item.available = true;
          item.meshGroup.visible = true;
        }
        continue;
      }

      item.meshGroup.rotation.y = elapsed * 1.45 + i;
      item.meshGroup.position.y = item.baseY + Math.sin(elapsed * 2.6 + i) * 0.08;

      if (dist3D(playerPos, item.def.position) < 1.65) {
        const res = tryApply(item.def.type);
        if (res.collected) {
          item.available = false;
          item.respawnTimer = RESPAWN_SECONDS;
          item.meshGroup.visible = false;
          audio.playPickup(item.def.type);
          onCollectedId?.(item.def.id);
          event = {
            type: item.def.type,
            position: item.def.position,
            notice: res.notice,
            colorHex: res.colorHex,
          };
        }
      }
    }
    return event;
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    for (const item of this.items) {
      if (!item.available) continue;
      blips.push({
        x: item.def.position.x,
        z: item.def.position.z,
        kind: 'pickup',
      });
    }
    return blips;
  }

  public dispose(): void {
    for (const item of this.items) {
      item.holder.userData.disposed = true;
      item.meshGroup.userData.disposed = true;
      disposeObjectSafe(item.holder);
    }
    Object.values(this.ownedMaterials).forEach((m) => m.dispose());
  }
}
