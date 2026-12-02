import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  ASSET_MANIFEST,
  selectAnimationClipName,
  type AudioAssetKey,
  type LocomotionClipIntent,
} from './AssetManifest';
import { AsyncConcurrencyQueue } from '../utils/PerformanceUtils';

export interface ModelInstantiateOptions {
  /** Uniformly scale so the model's Y height equals this value (in meters). */
  targetHeight?: number;
  /** Uniformly scale so the model's largest bounding box dimension equals this value. */
  targetMaxDim?: number;
  /** Uniformly scale so the model's Z length equals this value (useful for weapons). */
  targetLengthZ?: number;
  /** Ground the model bottom at y = 0 (true) or center all axes at origin (false). */
  groundBottom?: boolean;
  /** Optional Y-axis rotation applied to the normalized child before centering. */
  rotY?: number;
  /** Optional X-axis rotation applied to the normalized child. */
  rotX?: number;
  /** Optional Z-axis rotation applied to the normalized child. */
  rotZ?: number;
  /** Optional hex tint multiplied onto cloned mesh materials. */
  tintHex?: number;
  /** How strongly tintHex blends with original material color (0..1, default 0.55). */
  tintStrength?: number;
  /** Optional emissive accent applied to glowing/accent sub-meshes if matched. */
  emissiveHex?: number;
  emissiveIntensity?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export interface SkinnedRigBones {
  spine2?: THREE.Object3D;
  head?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  leftHand?: THREE.Object3D;
}

export interface SkinnedModelInstance {
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  clipNames: string[];
  activeAction: THREE.AnimationAction | null;
  playIntent: (
    intent: LocomotionClipIntent,
    fadeSec?: number,
    timeScale?: number,
    loopOnce?: boolean,
  ) => void;
  materials: THREE.Material[];
  meshes: THREE.Mesh[];
  bones: SkinnedRigBones;
}

export interface TextureLoadOptions {
  isColor: boolean;
  repeatX?: number;
  repeatY?: number;
  maxAnisotropy?: number;
  clamp?: boolean;
  noMipmaps?: boolean;
}

/**
 * Safely disposes a THREE.Object3D subtree while skipping geometries & textures
 * marked as shared cached assets (`userData.sharedAssetGeo` / `userData.sharedAssetTex`).
 */
export function disposeObjectSafe(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry && !mesh.userData.sharedAssetGeo) {
        mesh.geometry.dispose();
      }
      if (mesh.userData.ownedAssetMat) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          m?.dispose();
        }
      }
    }
  });
}

// 1x1 neutral off-white PNG fallback for any stale cached GLB referencing an external colormap.png
const FALLBACK_COLORMAP_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const MODEL_CACHE_VERSION = '2';

function createGltfLoadingManager(): THREE.LoadingManager {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((requestedUrl) => {
    if (/(^|\/)Textures\/colormap\.png(\?.*)?$/i.test(requestedUrl)) {
      return FALLBACK_COLORMAP_DATA_URI;
    }
    return requestedUrl;
  });
  return manager;
}

/**
 * Centralized singleton loader & cache for all local GLB models, PBR textures,
 * VFX PNG sprites, and Web Audio sample buffers.
 */
class AssetManagerImpl {
  private readonly gltfLoader = new GLTFLoader(createGltfLoadingManager());
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly gltfQueue = new AsyncConcurrencyQueue(3, 4);

  private readonly gltfPromises = new Map<string, Promise<GLTF>>();
  private readonly gltfCache = new Map<string, GLTF>();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly audioRawPromises = new Map<string, Promise<ArrayBuffer>>();
  private readonly audioRawCache = new Map<string, ArrayBuffer>();
  private preloaded = false;

  public loadGltf(url: string): Promise<GLTF> {
    const existing = this.gltfPromises.get(url);
    if (existing) return existing;

    const fetchUrl =
      url.startsWith('/assets/models/') && !url.includes('?')
        ? `${url}?v=${MODEL_CACHE_VERSION}`
        : url;

    const promise = this.gltfQueue.enqueue(
      () =>
        new Promise<GLTF>((resolve, reject) => {
          this.gltfLoader.load(
            fetchUrl,
            (gltf) => {
              // Ensure dark PBR materials remain readable once on load so cloned instances can share materials
              gltf.scene.traverse((obj) => {
                const mesh = obj as THREE.Mesh;
                if (!mesh.isMesh || !mesh.material) return;
                const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const m of mats) {
                  if (
                    m instanceof THREE.MeshStandardMaterial &&
                    m.metalness > 0.85 &&
                    m.roughness < 0.25
                  ) {
                    m.roughness = 0.3;
                  }
                }
              });
              this.gltfCache.set(url, gltf);
              resolve(gltf);
            },
            undefined,
            (err) => {
              this.gltfPromises.delete(url);
              reject(err);
            },
          );
        }),
    );
    this.gltfPromises.set(url, promise);
    return promise;
  }

  public getCachedGltf(url: string): GLTF | null {
    return this.gltfCache.get(url) ?? null;
  }

  /**
   * Loads a cached texture (PBR diffuse/normal/roughness or VFX transparent PNG sprite).
   * Returns a lightweight THREE.Texture immediately so materials can bind synchronously
   * and auto-refresh the instant the local image finishes decoding.
   */
  public loadTexture(url: string, opts: TextureLoadOptions): THREE.Texture {
    const cacheKey = `${url}|${opts.isColor ? 'c' : 'd'}|${opts.repeatX ?? 1}x${opts.repeatY ?? 1}|${opts.clamp ? '1' : '0'}|${opts.noMipmaps ? 'nm' : 'm'}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;

    const tex = this.textureLoader.load(url);
    tex.colorSpace = opts.isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (opts.noMipmaps) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
    }
    if (opts.repeatX !== undefined || opts.repeatY !== undefined) {
      tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
    }
    if (opts.maxAnisotropy !== undefined) {
      tex.anisotropy = Math.max(1, opts.maxAnisotropy);
    }
    tex.userData.sharedAssetTex = true;
    this.textureCache.set(cacheKey, tex);
    return tex;
  }

  /**
   * Clones and normalizes a static GLB model (weapon, attachment, pickup, prop, throwable)
   * into a clean wrapper THREE.Group ready to drop into any scene hierarchy.
   */
  public instantiateStaticSync(gltf: GLTF, opts: ModelInstantiateOptions = {}): THREE.Group {
    const wrapper = new THREE.Group();
    let hasSkinned = false;
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        hasSkinned = true;
      }
    });
    const clone = hasSkinned ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
    this.normalizeAndStyle(wrapper, clone, opts, hasSkinned);
    return wrapper;
  }

  public async instantiateStatic(
    url: string,
    opts: ModelInstantiateOptions = {},
  ): Promise<THREE.Group> {
    const gltf = await this.loadGltf(url);
    return this.instantiateStaticSync(gltf, opts);
  }

  /**
   * Clones a rigged/skinned GLB character via SkeletonUtils.clone with its own
   * independent skeleton, THREE.AnimationMixer, and intent-based clip crossfader.
   */
  public instantiateSkinnedSync(
    gltf: GLTF,
    opts: ModelInstantiateOptions = {},
  ): SkinnedModelInstance {
    const wrapper = new THREE.Group();
    const clone = SkeletonUtils.clone(gltf.scene);
    const { materials, meshes } = this.normalizeAndStyle(wrapper, clone, opts, true);

    const mixer = new THREE.AnimationMixer(clone);
    const actions = new Map<string, THREE.AnimationAction>();
    const clipNames: string[] = [];
    for (const clip of gltf.animations) {
      clipNames.push(clip.name);
      actions.set(clip.name, mixer.clipAction(clip));
    }

    const bones: SkinnedRigBones = {};
    clone.traverse((obj) => {
      const n = obj.name || '';
      if (!bones.spine2 && /Spine2$|UpperChest$/i.test(n)) bones.spine2 = obj;
      else if (!bones.head && /Head$/i.test(n)) bones.head = obj;
      else if (!bones.rightArm && /(RightArm|UpperArm\.R)$/i.test(n)) bones.rightArm = obj;
      else if (!bones.rightForeArm && /(RightForeArm|LowerArm\.R)$/i.test(n))
        bones.rightForeArm = obj;
      else if (!bones.rightHand && /(RightHand|Hand\.R)$/i.test(n)) bones.rightHand = obj;
      else if (!bones.leftArm && /(LeftArm|UpperArm\.L)$/i.test(n)) bones.leftArm = obj;
      else if (!bones.leftForeArm && /(LeftForeArm|LowerArm\.L)$/i.test(n)) bones.leftForeArm = obj;
      else if (!bones.leftHand && /(LeftHand|Hand\.L)$/i.test(n)) bones.leftHand = obj;
    });

    const instance: SkinnedModelInstance = {
      group: wrapper,
      modelRoot: clone,
      mixer,
      actions,
      clipNames,
      activeAction: null,
      materials,
      meshes,
      bones,
      playIntent(intent, fadeSec = 0.2, timeScale = 1, loopOnce = false) {
        const clipName = selectAnimationClipName(clipNames, intent);
        if (!clipName) return;
        const next = actions.get(clipName);
        if (!next) return;
        next.timeScale = timeScale;
        if (loopOnce) {
          next.setLoop(THREE.LoopOnce, 1);
          next.clampWhenFinished = true;
        } else {
          next.setLoop(THREE.LoopRepeat, Infinity);
          next.clampWhenFinished = false;
        }
        if (instance.activeAction === next) return;
        if (instance.activeAction) {
          next.reset().play();
          instance.activeAction.crossFadeTo(next, fadeSec, false);
        } else {
          next.reset().play();
        }
        instance.activeAction = next;
      },
    };

    // Start in idle immediately so skinned vertices leave bind/T-pose on frame 1
    instance.playIntent('idle', 0.01);
    mixer.update(0.016);

    return instance;
  }

  public async instantiateSkinned(
    url: string,
    opts: ModelInstantiateOptions = {},
  ): Promise<SkinnedModelInstance> {
    const gltf = await this.loadGltf(url);
    return this.instantiateSkinnedSync(gltf, opts);
  }

  /**
   * Extracts a normalized primary BufferGeometry from a static GLB (e.g. brass shell casing)
   * so pooled meshes can swap geometry seamlessly without extra draw calls.
   */
  public async extractMergedFirstGeometry(
    url: string,
    targetMaxDim: number,
  ): Promise<THREE.BufferGeometry | null> {
    const gltf = await this.loadGltf(url);
    let foundMesh: THREE.Mesh | null = null;
    gltf.scene.traverse((obj) => {
      if (!foundMesh && (obj as THREE.Mesh).isMesh) {
        foundMesh = obj as THREE.Mesh;
      }
    });
    if (!foundMesh) return null;
    const mesh = foundMesh as THREE.Mesh;
    const geo = mesh.geometry.clone();
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (bb) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      bb.getSize(size);
      bb.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
      const scale = targetMaxDim / maxDim;
      geo.translate(-center.x, -center.y, -center.z);
      geo.scale(scale, scale, scale);
    }
    return geo;
  }

  private normalizeAndStyle(
    wrapper: THREE.Group,
    clone: THREE.Object3D,
    opts: ModelInstantiateOptions,
    isSkinned: boolean,
  ): { materials: THREE.Material[]; meshes: THREE.Mesh[] } {
    const pivot = new THREE.Group();
    pivot.add(clone);
    if (opts.rotX) clone.rotation.x += opts.rotX;
    if (opts.rotY) clone.rotation.y += opts.rotY;
    if (opts.rotZ) clone.rotation.z += opts.rotZ;

    pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(pivot);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    let scale = 1;
    if (opts.targetHeight && size.y > 0.00001) {
      scale = opts.targetHeight / size.y;
    } else if (opts.targetLengthZ && size.z > 0.00001) {
      scale = opts.targetLengthZ / size.z;
    } else if (opts.targetMaxDim) {
      const maxDim = Math.max(size.x, size.y, size.z, 0.00001);
      scale = opts.targetMaxDim / maxDim;
    }

    pivot.scale.setScalar(scale);
    if (opts.groundBottom ?? true) {
      pivot.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    } else {
      pivot.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    }
    wrapper.add(pivot);

    const materials: THREE.Material[] = [];
    const meshes: THREE.Mesh[] = [];
    const tintColor = opts.tintHex !== undefined ? new THREE.Color(opts.tintHex) : null;
    const tintStrength = opts.tintStrength ?? 0.52;
    const castShadow = opts.castShadow ?? true;
    const receiveShadow = opts.receiveShadow ?? true;

    const needsMaterialClone = Boolean(tintColor) || opts.emissiveHex !== undefined || isSkinned;

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      mesh.userData.sharedAssetGeo = true;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      if (isSkinned) {
        // Prevent animated skinned characters from popping out of view frustum
        mesh.frustumCulled = false;
      }

      if (needsMaterialClone) {
        const cloneMat = (orig: THREE.Material): THREE.Material => {
          const m = orig.clone();
          if (m instanceof THREE.MeshStandardMaterial) {
            if (tintColor) {
              m.color.lerp(tintColor, tintStrength);
            }
            if (opts.emissiveHex !== undefined) {
              m.emissive.setHex(opts.emissiveHex);
              m.emissiveIntensity = opts.emissiveIntensity ?? 0.22;
            }
            if (m.metalness > 0.85 && m.roughness < 0.25) {
              m.roughness = 0.3;
            }
          }
          materials.push(m);
          return m;
        };

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(cloneMat);
        } else if (mesh.material) {
          mesh.material = cloneMat(mesh.material);
        }
        mesh.userData.ownedAssetMat = true;
      } else {
        // Share cached GLB materials across identical static props to avoid duplicate shaders/memory
        if (Array.isArray(mesh.material)) {
          for (const m of mesh.material) materials.push(m);
        } else if (mesh.material) {
          materials.push(mesh.material);
        }
        mesh.userData.ownedAssetMat = false;
      }
      meshes.push(mesh);
    });

    return { materials, meshes };
  }

  /**
   * Fetches raw audio bytes from local `/assets/audio/...` for later Web Audio decoding.
   */
  public fetchAudioBytes(key: AudioAssetKey): Promise<ArrayBuffer> {
    const url = ASSET_MANIFEST.audio[key];
    const cached = this.audioRawCache.get(url);
    if (cached) return Promise.resolve(cached.slice(0));

    const existing = this.audioRawPromises.get(url);
    if (existing) return existing.then((buf) => buf.slice(0));

    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        this.audioRawCache.set(url, buf);
        return buf.slice(0);
      })
      .catch((err) => {
        this.audioRawPromises.delete(url);
        throw err;
      });
    this.audioRawPromises.set(url, promise);
    return promise;
  }

  /**
   * Lightweight startup warm-up for tiny VFX sprites only.
   * All GLB models, PBR maps, skyboxes, and audio buffers load on-demand and stay
   * cached once requested, avoiding a 100+ MB startup asset storm that hangs the machine.
   */
  public preloadAll(_maxAnisotropy = 4): void {
    if (this.preloaded) return;
    this.preloaded = true;

    for (const url of Object.values(ASSET_MANIFEST.vfxTextures)) {
      this.loadTexture(url, { isColor: true, clamp: true, maxAnisotropy: 1, noMipmaps: true });
    }
  }
}

export const assetManager = new AssetManagerImpl();

// Shared scratch vectors/quaternions for zero-GC two-bone arm IK posing
const _ikPosA = new THREE.Vector3();
const _ikPosB = new THREE.Vector3();
const _ikCurDir = new THREE.Vector3();
const _ikDesDir = new THREE.Vector3();
const _ikDeltaQ = new THREE.Quaternion();
const _ikParentQ = new THREE.Quaternion();
const _ikWorldQ = new THREE.Quaternion();
const _ikIdentityQ = new THREE.Quaternion();
const _ikElbowTarget = new THREE.Vector3();

function aimBoneAtWorldTarget(
  bone: THREE.Object3D,
  childBone: THREE.Object3D,
  targetWorld: THREE.Vector3,
  blend = 1.0,
): void {
  bone.getWorldPosition(_ikPosA);
  childBone.getWorldPosition(_ikPosB);
  _ikCurDir.subVectors(_ikPosB, _ikPosA);
  _ikDesDir.subVectors(targetWorld, _ikPosA);
  if (_ikCurDir.lengthSq() < 1e-6 || _ikDesDir.lengthSq() < 1e-6) return;
  _ikCurDir.normalize();
  _ikDesDir.normalize();

  _ikDeltaQ.setFromUnitVectors(_ikCurDir, _ikDesDir);
  if (blend < 0.999) {
    _ikDeltaQ.slerp(_ikIdentityQ, 1 - blend);
  }
  bone.getWorldQuaternion(_ikWorldQ);
  _ikWorldQ.premultiply(_ikDeltaQ);

  if (bone.parent) {
    bone.parent.getWorldQuaternion(_ikParentQ).invert();
    bone.quaternion.copy(_ikParentQ).multiply(_ikWorldQ);
  } else {
    bone.quaternion.copy(_ikWorldQ);
  }
  bone.updateMatrixWorld(true);
}

/**
 * Axis-agnostic 2-bone tactical weapon hold solver for any Mixamo/rigged humanoid.
 * Call right after `skinned.mixer.update(dt)` so legs continue playing Walk/Run/Idle
 * while both arms cleanly grip the weapon pistol grip and foregrip in world space.
 */
export function poseArmsToHoldWeapon(
  skinned: SkinnedModelInstance,
  rightHandWorld: THREE.Vector3,
  leftHandWorld: THREE.Vector3,
  rightElbowHintWorld: THREE.Vector3,
  leftElbowHintWorld: THREE.Vector3,
): void {
  const b = skinned.bones;
  if (b.rightArm && b.rightForeArm && b.rightHand) {
    // Bend upper arm toward elbow hint, then aim forearm straight into right grip
    _ikElbowTarget.copy(rightElbowHintWorld);
    aimBoneAtWorldTarget(b.rightArm, b.rightForeArm, _ikElbowTarget, 0.92);
    aimBoneAtWorldTarget(b.rightForeArm, b.rightHand, rightHandWorld, 0.96);
  }
  if (b.leftArm && b.leftForeArm && b.leftHand) {
    _ikElbowTarget.copy(leftElbowHintWorld);
    aimBoneAtWorldTarget(b.leftArm, b.leftForeArm, _ikElbowTarget, 0.92);
    aimBoneAtWorldTarget(b.leftForeArm, b.leftHand, leftHandWorld, 0.96);
  }
}
