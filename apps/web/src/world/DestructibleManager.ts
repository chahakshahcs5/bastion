import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type { BoxColliderDef, Vec3Tuple } from '../types/game';
import { dist3D, rayIntersectsAABB } from '../utils/MathUtils';

export type DestructibleKind = 'crate' | 'glass' | 'concrete';

export interface DestructibleSpawnDef {
  id: string;
  kind: DestructibleKind;
  position: Vec3Tuple;
  size: Vec3Tuple;
}

interface DestructibleItem {
  def: DestructibleSpawnDef;
  mesh: THREE.Group;
  hp: number;
  maxHp: number;
  broken: boolean;
  hitFlashTimer: number;
  flashTargets: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material | THREE.Material[] }>;
}

interface DebrisPiece {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

export interface DestructibleRayHit {
  id: string;
  kind: DestructibleKind;
  distance: number;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

/**
 * Manages breakable 3D wooden crates and tempered glass panels that register
 * real physics colliders and shatter into spinning 3D debris when destroyed,
 * dynamically opening new sightlines and flank paths mid-match.
 */
export class DestructibleManager {
  public readonly group = new THREE.Group();
  private items: DestructibleItem[] = [];
  private spawns: DestructibleSpawnDef[] = [];
  private debris: DebrisPiece[] = [];
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly woodTrimMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly concreteMat: THREE.MeshStandardMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly debrisGeo: THREE.BoxGeometry;

  constructor(scene: THREE.Scene, _materials: MaterialLibrary) {
    this.group.name = 'Destructibles';
    scene.add(this.group);

    const woodDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.woodDiff, {
      isColor: true,
      repeatX: 1,
      repeatY: 1,
    });
    const woodNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.woodNor, {
      isColor: false,
      repeatX: 1,
      repeatY: 1,
    });
    const woodRough = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.woodRough, {
      isColor: false,
      repeatX: 1,
      repeatY: 1,
    });
    const concDiff = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.concreteDiff, {
      isColor: true,
      repeatX: 1,
      repeatY: 1,
    });
    const concNor = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.concreteNor, {
      isColor: false,
      repeatX: 1,
      repeatY: 1,
    });
    const concRough = assetManager.loadTexture(ASSET_MANIFEST.pbrTextures.concreteRough, {
      isColor: false,
      repeatX: 1,
      repeatY: 1,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0xd6b089,
      map: woodDiff,
      normalMap: woodNor,
      roughnessMap: woodRough,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.85,
      metalness: 0.08,
    });
    this.woodTrimMat = new THREE.MeshStandardMaterial({
      color: 0x8f6945,
      map: woodDiff,
      normalMap: woodNor,
      roughnessMap: woodRough,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.88,
      metalness: 0.14,
    });
    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0x99d9f2,
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.44,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      map: concDiff,
      normalMap: concNor,
      roughnessMap: concRough,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.92,
      metalness: 0.06,
    });
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
    this.debrisGeo = new THREE.BoxGeometry(0.24, 0.08, 0.36);

    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.woodMat);
      m.visible = false;
      this.group.add(m);
      this.debris.push({
        mesh: m,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.2,
        active: false,
      });
    }
  }

  public setWorldSpawns(spawns: DestructibleSpawnDef[], physics: PhysicsWorld): void {
    this.spawns = spawns;
    this.reset(physics);
  }

  public reset(physics: PhysicsWorld): void {
    for (const item of this.items) {
      physics.removeBoxCollider(item.def.id, true);
      item.mesh.userData.disposed = true;
      disposeObjectSafe(item.mesh);
      this.group.remove(item.mesh);
    }
    this.items = [];

    for (const d of this.debris) {
      d.active = false;
      d.mesh.visible = false;
    }

    for (const sp of this.spawns) {
      const g = new THREE.Group();
      g.position.set(sp.position.x, sp.position.y, sp.position.z);

      const flashTargets: Array<{ mesh: THREE.Mesh; baseMat: THREE.Material | THREE.Material[] }> = [];
      if (sp.kind === 'crate') {
        const fallback = new THREE.Group();
        g.add(fallback);

        const primaryMesh = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x, sp.size.y, sp.size.z),
          this.woodMat,
        );
        primaryMesh.castShadow = true;
        primaryMesh.receiveShadow = true;
        fallback.add(primaryMesh);
        flashTargets.push({ mesh: primaryMesh, baseMat: this.woodMat });

        // Diagonal reinforcement slats (fallback)
        const brace = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x * 1.03, sp.size.y * 0.16, sp.size.z * 1.03),
          this.woodTrimMat,
        );
        brace.position.y = sp.size.y * 0.32;
        fallback.add(brace);

        const braceBot = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x * 1.03, sp.size.y * 0.16, sp.size.z * 1.03),
          this.woodTrimMat,
        );
        braceBot.position.y = -sp.size.y * 0.32;
        fallback.add(braceBot);

        // Mount real 3D Wooden Supply Crate GLB
        void assetManager
          .instantiateStatic(ASSET_MANIFEST.props.crateWood, {
            targetMaxDim: sp.size.x,
            groundBottom: false,
          })
          .then((model) => {
            if (g.userData.disposed) {
              disposeObjectSafe(model);
              return;
            }
            g.add(model);
            fallback.visible = false;
            model.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh) {
                flashTargets.push({ mesh: m, baseMat: m.material });
              }
            });
          })
          .catch(() => {});
      } else if (sp.kind === 'concrete') {
        const fallbackConc = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x, sp.size.y, sp.size.z),
          this.concreteMat,
        );
        fallbackConc.castShadow = true;
        fallbackConc.receiveShadow = true;
        g.add(fallbackConc);
        flashTargets.push({ mesh: fallbackConc, baseMat: this.concreteMat });

        // Mount real CC0 Jersey Barrier GLB scaled to fit destructible cover chunk
        void assetManager
          .instantiateStatic(ASSET_MANIFEST.props.barrier, {
            targetMaxDim: Math.max(sp.size.x, sp.size.z),
            groundBottom: false,
          })
          .then((model) => {
            if (g.userData.disposed) {
              disposeObjectSafe(model);
              return;
            }
            g.add(model);
            fallbackConc.visible = false;
            model.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh) {
                flashTargets.push({ mesh: m, baseMat: m.material });
              }
            });
          })
          .catch(() => {});
      } else {
        const primaryMesh = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x, sp.size.y, sp.size.z),
          this.glassMat,
        );
        g.add(primaryMesh);
        flashTargets.push({ mesh: primaryMesh, baseMat: this.glassMat });

        // Metallic frame border
        const frameTop = new THREE.Mesh(
          new THREE.BoxGeometry(sp.size.x + 0.08, 0.09, sp.size.z + 0.08),
          this.woodTrimMat,
        );
        frameTop.position.y = sp.size.y * 0.5;
        g.add(frameTop);
      }

      this.group.add(g);

      const boxCol: BoxColliderDef = {
        id: sp.id,
        center: { ...sp.position },
        halfExtents: {
          x: sp.size.x * 0.5,
          y: sp.size.y * 0.5,
          z: sp.size.z * 0.5,
        },
        tag: 'destructible',
      };
      physics.addBoxCollider(boxCol, true);

      const maxHp = sp.kind === 'concrete' ? 115 : sp.kind === 'crate' ? 65 : 32;
      this.items.push({
        def: sp,
        mesh: g,
        hp: maxHp,
        maxHp,
        broken: false,
        hitFlashTimer: 0,
        flashTargets,
      });
    }
    physics.flushStaticChanges();
  }

  public raycastDestructibles(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ): DestructibleRayHit | null {
    let best: DestructibleRayHit | null = null;
    let bestDist = maxDist;
    for (const item of this.items) {
      if (item.broken) continue;
      const c = item.def.position;
      const hx = item.def.size.x * 0.5;
      const hy = item.def.size.y * 0.5;
      const hz = item.def.size.z * 0.5;
      const d = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        c.x - hx,
        c.y - hy,
        c.z - hz,
        c.x + hx,
        c.y + hy,
        c.z + hz,
        bestDist,
      );
      if (d >= 0 && d < bestDist) {
        bestDist = d;
        best = {
          id: item.def.id,
          kind: item.def.kind,
          distance: d,
          point: {
            x: origin.x + dir.x * d,
            y: origin.y + dir.y * d,
            z: origin.z + dir.z * d,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
      }
    }
    return best;
  }

  public damageDestructible(
    id: string,
    damage: number,
    physics: PhysicsWorld,
    audio: AudioEngine,
  ): { broken: boolean; kind: DestructibleKind; position: Vec3Tuple } | null {
    const item = this.items.find((it) => it.def.id === id && !it.broken);
    if (!item) return null;

    item.hp -= damage;
    item.hitFlashTimer = 0.06;
    for (const part of item.flashTargets) {
      part.mesh.material = this.flashMat;
    }

    if (item.hp <= 0) {
      item.broken = true;
      item.mesh.visible = false;
      physics.removeBoxCollider(item.def.id);
      if (item.def.kind === 'crate') audio.playCrateBreak();
      else if (item.def.kind === 'concrete') audio.playBreachBlast();
      else audio.playGlassShatter();
      this.spawnDebrisBurst(item.def.position, item.def.kind);
      return { broken: true, kind: item.def.kind, position: { ...item.def.position } };
    }
    return { broken: false, kind: item.def.kind, position: { ...item.def.position } };
  }

  public findIdsInRadius(center: Vec3Tuple, radius: number): string[] {
    const ids: string[] = [];
    for (const item of this.items) {
      if (item.broken) continue;
      if (dist3D(center, item.def.position) <= radius + 0.8) {
        ids.push(item.def.id);
      }
    }
    return ids;
  }

  public damageInRadius(
    center: Vec3Tuple,
    radius: number,
    damage: number,
    physics: PhysicsWorld,
    audio: AudioEngine,
  ): number {
    let brokenCount = 0;
    for (const item of this.items) {
      if (item.broken) continue;
      if (dist3D(center, item.def.position) <= radius + 0.8) {
        const res = this.damageDestructible(item.def.id, damage, physics, audio);
        if (res?.broken) brokenCount++;
      }
    }
    return brokenCount;
  }

  private spawnDebrisBurst(pos: Vec3Tuple, kind: DestructibleKind): void {
    let spawned = 0;
    for (const d of this.debris) {
      if (d.active) continue;
      d.active = true;
      d.life = 0;
      d.maxLife = 0.9 + Math.random() * 0.65;
      d.mesh.material =
        kind === 'crate'
          ? this.woodMat
          : kind === 'concrete'
            ? this.concreteMat
            : this.glassMat;
      d.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.8,
        pos.y + (Math.random() - 0.5) * 0.8,
        pos.z + (Math.random() - 0.5) * 0.8,
      );
      d.mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      d.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.vel.set(
        (Math.random() - 0.5) * 9,
        2.5 + Math.random() * 5.2,
        (Math.random() - 0.5) * 9,
      );
      d.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
      d.mesh.visible = true;
      spawned++;
      if (spawned >= 10) break;
    }
  }

  public getBrokenIds(): string[] {
    return this.items.filter((it) => it.broken).map((it) => it.def.id);
  }

  public applyBrokenIds(ids: ReadonlyArray<string>, physics: PhysicsWorld): void {
    const brokenSet = new Set(ids);
    for (const item of this.items) {
      if (brokenSet.has(item.def.id) && !item.broken) {
        item.broken = true;
        item.hp = 0;
        item.mesh.visible = false;
        physics.removeBoxCollider(item.def.id);
        this.spawnDebrisBurst(item.def.position, item.def.kind);
      }
    }
  }

  public update(dt: number): void {
    for (const item of this.items) {
      if (item.hitFlashTimer > 0) {
        item.hitFlashTimer -= dt;
        if (item.hitFlashTimer <= 0 && !item.broken) {
          for (const part of item.flashTargets) {
            part.mesh.material = part.baseMat;
          }
        }
      }
    }

    for (const d of this.debris) {
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vel.y -= 18 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      d.mesh.rotation.z += d.rotVel.z * dt;
      if (d.mesh.position.y < 0.06) {
        d.mesh.position.y = 0.06;
        d.vel.y *= -0.35;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
      }
      const fade = 1 - d.life / d.maxLife;
      d.mesh.scale.setScalar(Math.max(0.05, fade));
    }
  }

  public dispose(): void {
    this.debrisGeo.dispose();
    this.woodMat.dispose();
    this.woodTrimMat.dispose();
    this.glassMat.dispose();
    this.concreteMat.dispose();
    this.flashMat.dispose();
  }
}
