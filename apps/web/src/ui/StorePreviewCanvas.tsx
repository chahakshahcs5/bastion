import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  assetManager,
  disposeObjectSafe,
  poseArmsToHoldWeapon,
  type SkinnedModelInstance,
} from '../assetSystem/AssetManager';
import {
  ASSET_MANIFEST,
  getOperatorCharacterAssetKey,
  getWeaponModelRotY,
  type WeaponAssetKey,
} from '../assetSystem/AssetManifest';
import {
  CAMO_OPTIONS,
  applyAttachmentsToWeapon,
} from '../data/AttachmentsCatalog';
import { getPlayerModelById } from '../data/PlayerModels';
import { getWeaponById } from '../data/WeaponsCatalog';
import type { ThrowableType, WeaponCustomization } from '../types/game';
import { computeStorePreviewCameraDistance } from '../utils/PreviewAndAdsMath';
import { buildThrowableVisualGroup } from '../weapon/ThrowableManager';
import { buildWeaponPreviewModel } from '../weapon/WeaponMeshFactory';

export interface StorePreviewCanvasProps {
  mode: 'weapon' | 'attachment' | 'throwable' | 'operator';
  weaponId?: string;
  weaponCustomization?: WeaponCustomization;
  attachmentSlot?: keyof WeaponCustomization;
  attachmentId?: string;
  throwableType?: ThrowableType;
  operatorId?: string;
  title: string;
  subtitle: string;
  badge?: string;
  heightClass?: string;
  actionControls?: ReactNode;
}

function detectSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(name);
  } catch {
    return false;
  }
}

/**
 * Builds a zoomed-in 3D solo showcase model for any Gunsmith attachment or camo
 * using local GLB attachments (`scope_large`, `scope_small`, `silencer`, `clip_large`)
 * and detailed tactical hardware models for lasers, foregrips, compensators, and camos.
 */
function buildSoloAttachmentVisual(
  slot: keyof WeaponCustomization,
  id: string,
  onAsyncReady: () => void,
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const ownedMats: THREE.Material[] = [];
  let disposed = false;

  const track = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  const steelDark = track(
    new THREE.MeshStandardMaterial({ color: 0x222730, roughness: 0.3, metalness: 0.85 }),
  );
  const steelTrim = track(
    new THREE.MeshStandardMaterial({ color: 0x7b8696, roughness: 0.22, metalness: 0.92 }),
  );
  const polymer = track(
    new THREE.MeshStandardMaterial({ color: 0x1b2026, roughness: 0.62, metalness: 0.25 }),
  );

  const mountGlb = (url: string, targetMaxDim: number, tintHex = 0x222832, tintStrength = 0.45) => {
    void assetManager
      .instantiateStatic(url, {
        targetMaxDim,
        groundBottom: false,
        rotY: Math.PI / 2,
        tintHex,
        tintStrength,
        castShadow: false,
        receiveShadow: false,
      })
      .then((model) => {
        if (disposed) {
          disposeObjectSafe(model);
          return;
        }
        group.add(model);
        onAsyncReady();
      })
      .catch(() => {});
  };

  if (slot === 'optic') {
    const isLarge = id === 'sniper6x' || id === 'variable8x' || id === 'thermal4x';
    if (id === 'iron' || id === 'default') {
      const baseRail = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.032, 0.08), steelDark);
      const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 10, 18), steelTrim);
      rearRing.rotation.y = Math.PI / 2;
      rearRing.position.set(-0.12, 0.065, 0);
      const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.085, 0.018), steelTrim);
      frontPost.position.set(0.13, 0.055, 0);
      const glowDot = new THREE.Mesh(
        new THREE.SphereGeometry(0.012, 10, 10),
        track(new THREE.MeshBasicMaterial({ color: 0x22c55e })),
      );
      glowDot.position.set(0.13, 0.095, 0);
      group.add(baseRail, rearRing, frontPost, glowDot);
    } else if (isLarge) {
      mountGlb(
        ASSET_MANIFEST.attachments.scopeLarge,
        0.54,
        id === 'thermal4x' ? 0x134e4a : 0x1f252f,
        id === 'thermal4x' ? 0.65 : 0.45,
      );
      if (id === 'thermal4x') {
        const irLens = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, 0.025, 16),
          track(
            new THREE.MeshStandardMaterial({
              color: 0x10b981,
              emissive: 0x10b981,
              emissiveIntensity: 1.8,
              roughness: 0.15,
            }),
          ),
        );
        irLens.rotation.z = Math.PI / 2;
        irLens.position.set(0.24, 0.02, 0);
        group.add(irLens);
      }
    } else {
      mountGlb(ASSET_MANIFEST.attachments.scopeSmall, 0.38, 0x1f2630, 0.48);
      if (id === 'hybrid3x') {
        const magTube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.042, 0.042, 0.18, 14),
          steelDark,
        );
        magTube.rotation.z = Math.PI / 2;
        magTube.position.set(-0.18, 0.01, 0.02);
        group.add(magTube);
      }
    }
  } else if (slot === 'muzzle') {
    if (id === 'suppressor') {
      mountGlb(ASSET_MANIFEST.attachments.silencer, 0.56, 0x1c2128, 0.52);
    } else if (id === 'compensator') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.11), steelTrim);
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.14, 14),
        steelDark,
      );
      collar.rotation.z = Math.PI / 2;
      collar.position.set(-0.2, 0, 0);
      group.add(body, collar);
      for (const sx of [-0.07, 0.03, 0.12]) {
        const port = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.118, 0.118), steelDark);
        port.position.set(sx, 0, 0);
        group.add(port);
      }
    } else {
      const brake = new THREE.Mesh(
        new THREE.CylinderGeometry(0.064, 0.056, 0.28, 14),
        steelTrim,
      );
      brake.rotation.z = Math.PI / 2;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.064, 0.012, 8, 16),
        steelDark,
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.set(0.08, 0, 0);
      group.add(brake, ring);
    }
  } else if (slot === 'mag') {
    if (id === 'extended') {
      mountGlb(ASSET_MANIFEST.attachments.clipLarge, 0.44, 0x1f252f, 0.5);
    } else if (id === 'fastmag') {
      const accent = track(
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3 }),
      );
      const magA = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.075), polymer);
      magA.position.set(0, 0, -0.048);
      magA.rotation.z = -0.14;
      const magB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.075), polymer);
      magB.position.set(0, 0, 0.048);
      magB.rotation.z = -0.14;
      const clampBand = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.075, 0.19), accent);
      const pullLoop = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 8, 16), accent);
      pullLoop.position.set(0.03, -0.2, 0);
      group.add(magA, magB, clampBand, pullLoop);
    } else {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.08), polymer);
      mag.rotation.z = -0.15;
      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.092), steelTrim);
      basePlate.position.set(0.025, -0.16, 0);
      group.add(mag, basePlate);
    }
  } else if (slot === 'rail') {
    if (id === 'laser') {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.14), steelDark);
      const turret = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.034, 0.06, 12),
        steelTrim,
      );
      turret.rotation.z = Math.PI / 2;
      turret.position.set(0.15, 0.015, 0.025);
      const emitter = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 10, 10),
        track(new THREE.MeshBasicMaterial({ color: 0xff2b2b })),
      );
      emitter.position.set(0.18, 0.015, 0.025);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.007, 0.007, 0.52, 8),
        track(
          new THREE.MeshBasicMaterial({
            color: 0xff2b2b,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        ),
      );
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0.44, 0.015, 0.025);
      group.add(housing, turret, emitter, beam);
    } else if (id === 'foregrip') {
      const clampMount = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.052, 0.11), steelDark);
      clampMount.position.set(0, 0.13, 0);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.095), polymer);
      handle.rotation.z = -0.24;
      handle.position.set(0.02, -0.02, 0);
      const gripCap = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.032, 0.105), steelTrim);
      gripCap.position.set(0.052, -0.155, 0);
      gripCap.rotation.z = -0.24;
      group.add(clampMount, handle, gripCap);
    } else {
      const railBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.048, 0.11), steelDark);
      group.add(railBar);
      for (let i = -3; i <= 3; i++) {
        const lug = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 0.116), steelTrim);
        lug.position.set(i * 0.056, 0.032, 0);
        group.add(lug);
      }
    }
  } else if (slot === 'camo') {
    const camo = CAMO_OPTIONS.find((c) => c.id === id) ?? CAMO_OPTIONS[0];
    const mainMat = track(
      new THREE.MeshStandardMaterial({
        color: camo.chassisColor ?? 0x454d58,
        roughness: 0.26,
        metalness: 0.78,
      }),
    );
    const secondaryMat = track(
      new THREE.MeshStandardMaterial({
        color: camo.barrelColor ?? 0x737d89,
        roughness: 0.22,
        metalness: 0.88,
      }),
    );
    const accentMat = track(
      new THREE.MeshStandardMaterial({
        color: camo.accentColor ?? 0xf59e0b,
        emissive: camo.accentColor ?? 0xf59e0b,
        emissiveIntensity: 0.35,
        roughness: 0.24,
        metalness: 0.55,
      }),
    );
    const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(0.17, 28, 20), mainMat);
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.024, 12, 28), secondaryMat);
    ringA.rotation.x = Math.PI / 3;
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.015, 10, 28), accentMat);
    ringB.rotation.set(-Math.PI / 3, Math.PI / 4, 0);
    group.add(coreSphere, ringA, ringB);
  }

  return {
    group,
    dispose: () => {
      disposed = true;
      disposeObjectSafe(group);
      ownedMats.forEach((m) => m.dispose());
    },
  };
}

/**
 * Interactive 3D Tactical Showroom viewport rendered with real local GLB models
 * (Weapons + live Gunsmith attachments & camos, Solo 3D Attachments, all 8 distinct
 * Throwables, and rigged animated 3D Operators). Supports click-and-drag 360° orbit
 * inspection, automatic turntable spin, studio RoomEnvironment PBR lighting, and
 * software-WebGL frame pacing so headless verification never stalls.
 */
export function StorePreviewCanvas({
  mode,
  weaponId = 'm41_carbine',
  weaponCustomization,
  attachmentSlot = 'optic',
  attachmentId = 'default',
  throwableType = 'frag',
  operatorId = 'vanguard',
  title,
  subtitle,
  badge,
  heightClass = 'h-52 sm:h-60',
  actionControls,
}: StorePreviewCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [autoSpin, setAutoSpin] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const autoSpinRef = useRef(true);
  autoSpinRef.current = autoSpin;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const dragRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    yaw: number;
    pitch: number;
    zoomScale: number;
    requestRender: (() => void) | null;
  }>({
    active: false,
    lastX: 0,
    lastY: 0,
    yaw: 0.42,
    pitch: 0.14,
    zoomScale: 1,
    requestRender: null,
  });

  const customSig = weaponCustomization
    ? `${weaponCustomization.optic}|${weaponCustomization.muzzle}|${weaponCustomization.mag}|${weaponCustomization.rail}|${weaponCustomization.camo}`
    : 'default';

  const stageRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    pedestalGroup: THREE.Group;
    ringMat: THREE.MeshBasicMaterial;
    subjectPivot: THREE.Group;
    lookTarget: THREE.Vector3;
    camDist: number;
    camHeight: number;
    mode: StorePreviewCanvasProps['mode'];
    skinnedOperator: SkinnedModelInstance | null;
    operatorWeaponAnchors: {
      rHand: THREE.Object3D;
      lHand: THREE.Object3D;
      rElbow: THREE.Object3D;
      lElbow: THREE.Object3D;
    } | null;
    renderFrame: () => void;
    isSwGl: boolean;
  } | null>(null);

  // Effect 1: Mount WebGLRenderer, Scene, RoomEnvironment PMREM & loop ONCE (reused across every item click!)
  useEffect(() => {
    if (collapsed) return;
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    const width = Math.max(260, container.clientWidth || 560);
    const height = Math.max(170, container.clientHeight || 220);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const isSwGl = detectSoftwareGl(renderer);
    renderer.setPixelRatio(isSwGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'w-full h-full block select-none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);

    // Studio IBL reflections via RoomEnvironment (computed ONCE per open)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envTarget.texture;
    envScene.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 40);

    // 3-Point Tactical Studio Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e2430, 0.72);
    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.25);
    keyLight.position.set(3.2, 4.4, 3.6);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
    rimLight.position.set(-3.4, 2.2, -2.8);
    const fillLight = new THREE.DirectionalLight(0xf59e0b, 0.55);
    fillLight.position.set(1.8, 0.8, -2.5);
    scene.add(hemi, keyLight, rimLight, fillLight);

    // Turntable Pedestal + Subtle Tactical Ring
    const pedestalGroup = new THREE.Group();
    const discGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.07, 36);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x151a24,
      roughness: 0.42,
      metalness: 0.72,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.035;
    const ringGeo = new THREE.RingGeometry(0.86, 0.9, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    pedestalGroup.add(disc, ring);
    scene.add(pedestalGroup);

    const subjectPivot = new THREE.Group();
    scene.add(subjectPivot);

    const _rH = new THREE.Vector3();
    const _lH = new THREE.Vector3();
    const _rE = new THREE.Vector3();
    const _lE = new THREE.Vector3();

    const stage = {
      renderer,
      scene,
      camera,
      pedestalGroup,
      ringMat,
      subjectPivot,
      lookTarget: new THREE.Vector3(0, 0, 0),
      camDist: 1.05,
      camHeight: 0.22,
      mode: mode as StorePreviewCanvasProps['mode'],
      skinnedOperator: null as SkinnedModelInstance | null,
      operatorWeaponAnchors: null as {
        rHand: THREE.Object3D;
        lHand: THREE.Object3D;
        rElbow: THREE.Object3D;
        lElbow: THREE.Object3D;
      } | null,
      renderFrame: () => {},
      isSwGl,
    };

    const renderFrame = () => {
      if (disposed || document.hidden) return;
      const yaw = dragRef.current.yaw;
      const pitch = dragRef.current.pitch;
      subjectPivot.rotation.y = yaw;
      subjectPivot.rotation.x = stage.mode === 'operator' ? 0 : pitch * 0.42;

      if (stage.skinnedOperator && stage.operatorWeaponAnchors) {
        subjectPivot.updateMatrixWorld(true);
        stage.operatorWeaponAnchors.rHand.getWorldPosition(_rH);
        stage.operatorWeaponAnchors.lHand.getWorldPosition(_lH);
        stage.operatorWeaponAnchors.rElbow.getWorldPosition(_rE);
        stage.operatorWeaponAnchors.lElbow.getWorldPosition(_lE);
        poseArmsToHoldWeapon(stage.skinnedOperator, _rH, _lH, _rE, _lE);
      }

      const effectiveCamDist = computeStorePreviewCameraDistance(
        stage.camDist,
        stage.mode,
        camera.aspect,
        dragRef.current.zoomScale,
      );
      camera.position.set(
        Math.sin(0.2) * effectiveCamDist,
        stage.camHeight + (stage.mode === 'operator' ? pitch * 0.28 : 0),
        Math.cos(0.2) * effectiveCamDist,
      );
      camera.lookAt(stage.lookTarget);
      renderer.render(scene, camera);
    };

    stage.renderFrame = renderFrame;
    stageRef.current = stage;
    dragRef.current.requestRender = renderFrame;

    let rafId = 0;
    let swIntervalId = 0;
    let lastTime = performance.now();

    if (isSwGl) {
      swIntervalId = window.setInterval(() => {
        if (disposed || document.hidden) return;
        const spinning = autoSpinRef.current && !dragRef.current.active;
        if (!spinning && !stage.skinnedOperator) return;
        if (spinning) {
          dragRef.current.yaw += 0.08;
        }
        stage.skinnedOperator?.mixer.update(0.18);
        renderFrame();
      }, 260);
    } else {
      const tick = (now: number) => {
        if (disposed) return;
        rafId = window.requestAnimationFrame(tick);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        // Cap turntable preview at ~30fps to stay smooth while keeping GPU cool
        if (dt < 0.03) return;
        lastTime = now;
        const spinning = autoSpinRef.current && !dragRef.current.active;
        if (!spinning && !stage.skinnedOperator) return;
        if (spinning) {
          dragRef.current.yaw += dt * 0.58;
        }
        if (stage.skinnedOperator) {
          stage.skinnedOperator.mixer.update(dt);
        }
        renderFrame();
      };
      rafId = window.requestAnimationFrame(tick);
    }

    const onResize = () => {
      if (disposed || !container) return;
      const w = Math.max(220, container.clientWidth || 320);
      const h = Math.max(130, container.clientHeight || 170);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderFrame();
    };
    window.addEventListener('resize', onResize);
    const resizeObs =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObs?.observe(container);

    return () => {
      disposed = true;
      stageRef.current = null;
      dragRef.current.requestRender = null;
      window.removeEventListener('resize', onResize);
      resizeObs?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      if (swIntervalId) window.clearInterval(swIntervalId);
      if (stage.skinnedOperator) {
        stage.skinnedOperator.mixer.stopAllAction();
        disposeObjectSafe(stage.skinnedOperator.group);
        stage.skinnedOperator = null;
      }
      disposeObjectSafe(subjectPivot);
      discGeo.dispose();
      discMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed]);

  // Effect 2: Swap only the 3D subject inside subjectPivot when selection changes (instant, zero WebGL context churn)
  useEffect(() => {
    if (collapsed) return;
    const stage = stageRef.current;
    if (!stage) return;

    let cancelled = false;
    const ownedDisposables: (() => void)[] = [];
    const { subjectPivot, pedestalGroup, ringMat, lookTarget, renderFrame } = stage;

    stage.mode = mode;
    stage.skinnedOperator = null;
    stage.operatorWeaponAnchors = null;
    ringMat.color.setHex(mode === 'throwable' || mode === 'attachment' ? 0x38bdf8 : 0xf59e0b);
    dragRef.current.zoomScale = 1;

    if (mode === 'weapon') {
      const base = getWeaponById(weaponId);
      const eff = applyAttachmentsToWeapon(base, weaponCustomization);
      const built = buildWeaponPreviewModel(eff, weaponCustomization);
      built.group.rotation.y = -Math.PI / 2;
      built.group.position.y = 0.28;
      subjectPivot.add(built.group);
      ownedDisposables.push(() => built.dispose());

      pedestalGroup.position.y = 0.0;
      pedestalGroup.scale.setScalar(0.62);
      const isPistol = eff.category === 'pistol';
      const isLong = eff.category === 'sniper' || eff.category === 'lmg';
      stage.camDist = isPistol ? 0.62 : isLong ? 1.24 : 1.02;
      stage.camHeight = 0.36;
      lookTarget.set(0, 0.26, 0);
      dragRef.current.yaw = 0.35;
      dragRef.current.pitch = 0.1;
    } else if (mode === 'attachment') {
      const built = buildSoloAttachmentVisual(attachmentSlot, attachmentId, renderFrame);
      built.group.position.y = 0.28;
      subjectPivot.add(built.group);
      ownedDisposables.push(() => built.dispose());

      pedestalGroup.position.y = 0.0;
      pedestalGroup.scale.setScalar(0.46);
      stage.camDist = 1.02;
      stage.camHeight = 0.4;
      lookTarget.set(0, 0.27, 0);
      dragRef.current.yaw = 0.48;
      dragRef.current.pitch = 0.16;
    } else if (mode === 'throwable') {
      const visual = buildThrowableVisualGroup(throwableType, 1.85);
      visual.position.y = 0.28;
      subjectPivot.add(visual);
      ownedDisposables.push(() => disposeObjectSafe(visual));

      pedestalGroup.position.y = 0.0;
      pedestalGroup.scale.setScalar(0.45);
      stage.camDist = 1.12;
      stage.camHeight = 0.44;
      lookTarget.set(0, 0.27, 0);
      dragRef.current.yaw = 0.5;
      dragRef.current.pitch = 0.14;
    } else {
      const op = getPlayerModelById(operatorId);
      const charKey = getOperatorCharacterAssetKey(op.id);
      const charUrl = ASSET_MANIFEST.characters[charKey];
      pedestalGroup.position.y = 0.0;
      pedestalGroup.scale.setScalar(0.84);
      stage.camDist = 3.05;
      stage.camHeight = 1.18;
      lookTarget.set(0, 0.92, 0);
      dragRef.current.yaw = 0.28;
      dragRef.current.pitch = 0;

      const rifleHolder = new THREE.Group();
      rifleHolder.position.set(0.14, 1.24, 0.24);
      rifleHolder.rotation.y = Math.PI;
      subjectPivot.add(rifleHolder);

      const rHand = new THREE.Object3D();
      rHand.position.set(0.0, -0.05, 0.08);
      const lHand = new THREE.Object3D();
      lHand.position.set(-0.02, -0.03, -0.22);
      rifleHolder.add(rHand, lHand);

      const rElbow = new THREE.Object3D();
      rElbow.position.set(0.36, 1.06, 0.05);
      const lElbow = new THREE.Object3D();
      lElbow.position.set(-0.34, 1.06, 0.1);
      subjectPivot.add(rElbow, lElbow);
      stage.operatorWeaponAnchors = { rHand, lHand, rElbow, lElbow };

      const opWeaponKey: WeaponAssetKey =
        op.id === 'aegis'
          ? 'qLauncher2'
          : op.id === 'pyro'
            ? 'qLauncher1'
            : op.id === 'wraith'
              ? 'qSniper2'
              : op.id === 'specter'
                ? 'qSmg2'
                : op.id === 'ghost'
                  ? 'qAr5'
                  : op.id === 'ronin'
                    ? 'qCrossbow1'
                    : op.id === 'striker'
                      ? 'qAr3'
                      : op.id === 'medic'
                        ? 'qAr4'
                        : 'qAr1';
      void assetManager
        .instantiateStatic(ASSET_MANIFEST.weapons[opWeaponKey], {
          targetLengthZ: 0.78,
          groundBottom: false,
          rotY: getWeaponModelRotY(opWeaponKey, false),
          tintHex: op.cuffAccent,
          tintStrength: 0.18,
          castShadow: false,
          receiveShadow: false,
        })
        .then((gun) => {
          if (cancelled) {
            disposeObjectSafe(gun);
            return;
          }
          gun.position.set(0, 0, -0.06);
          rifleHolder.add(gun);
          renderFrame();
        })
        .catch(() => {});

      void assetManager
        .instantiateSkinned(charUrl, {
          targetHeight: op.id === 'aegis' || op.id === 'pyro' ? 1.92 : 1.82,
          groundBottom: true,
          rotY: charKey === 'soldier' ? Math.PI : 0,
          tintHex: op.sleeveColor,
          tintStrength: charKey === 'soldier' || charKey === 'xbot' ? 0.34 : 0.15,
        })
        .then((skinned) => {
          if (cancelled) {
            skinned.mixer.stopAllAction();
            disposeObjectSafe(skinned.group);
            return;
          }
          stage.skinnedOperator = skinned;
          subjectPivot.add(skinned.group);
          skinned.mixer.update(0.016);
          renderFrame();
        })
        .catch(() => {});
    }

    renderFrame();
    const settleTimers = [160, 460].map((ms) =>
      window.setTimeout(() => {
        if (!cancelled) {
          stage.skinnedOperator?.mixer.update(0.05);
          renderFrame();
        }
      }, ms),
    );

    return () => {
      cancelled = true;
      settleTimers.forEach((id) => window.clearTimeout(id));
      if (stage.skinnedOperator) {
        stage.skinnedOperator.mixer.stopAllAction();
        disposeObjectSafe(stage.skinnedOperator.group);
        stage.skinnedOperator = null;
      }
      stage.operatorWeaponAnchors = null;
      ownedDisposables.forEach((fn) => fn());
      while (subjectPivot.children.length > 0) {
        const child = subjectPivot.children[0];
        subjectPivot.remove(child);
        disposeObjectSafe(child);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, weaponId, customSig, attachmentSlot, attachmentId, throwableType, operatorId, collapsed]);

  const adjustZoom = (delta: number) => {
    dragRef.current.zoomScale = Math.max(
      0.62,
      Math.min(1.65, dragRef.current.zoomScale + delta),
    );
    dragRef.current.requestRender?.();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragRef.current.active = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      pinchStartDistRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchStartDistRef.current = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoomRef.current = dragRef.current.zoomScale;
      dragRef.current.active = false;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartDistRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / Math.max(10, pinchStartDistRef.current);
      dragRef.current.zoomScale = Math.max(
        0.62,
        Math.min(1.65, pinchStartZoomRef.current * ratio),
      );
      dragRef.current.requestRender?.();
      return;
    }

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    dragRef.current.yaw += dx * 0.013;
    dragRef.current.pitch = Math.max(-0.55, Math.min(0.55, dragRef.current.pitch + dy * 0.008));
    dragRef.current.requestRender?.();
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartDistRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragRef.current.active = true;
      dragRef.current.lastX = remaining.x;
      dragRef.current.lastY = remaining.y;
    } else {
      dragRef.current.active = false;
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 1) return;
    adjustZoom(e.deltaY < 0 ? 0.12 : -0.12);
  };

  return (
    <div
      className="w-full bg-zinc-950 border border-zinc-800 overflow-hidden shrink-0"
      data-testid={`store-preview-3d-${mode}`}
    >
      {/* Mobile-Dedicated Zero-Overlap Header Bar (<640px) */}
      <div className="flex sm:hidden flex-col gap-1.5 px-2.5 py-2 bg-zinc-900/85 border-b border-zinc-800">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-display font-bold text-xs text-zinc-100 uppercase tracking-wide truncate">
              {title}
            </span>
            {badge && (
              <span className="px-1.5 py-0.5 bg-amber-500/20 border border-amber-500/40 font-mono text-[9px] font-bold text-amber-300 uppercase shrink-0">
                {badge}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            data-testid="toggle-preview-collapse"
            className="flex items-center gap-1 px-2 py-1 bg-zinc-950 border border-zinc-700 font-mono text-[9px] text-zinc-300 uppercase shrink-0 cursor-pointer"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3 h-3 text-amber-400" />
                Show 3D
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3 text-zinc-400" />
                Hide
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-mono text-[9px] text-zinc-400 uppercase tracking-wider truncate max-w-[56%]">
            {subtitle}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {actionControls}
            <button
              type="button"
              onClick={() => setAutoSpin((s) => !s)}
              aria-label={autoSpin ? 'Pause 3D rotation' : 'Resume 3D rotation'}
              className="flex items-center gap-1 px-2 py-1 bg-zinc-950 border border-zinc-700 font-mono text-[9px] text-zinc-300 uppercase cursor-pointer"
            >
              <RotateCw className={`w-3 h-3 ${autoSpin ? 'text-amber-400' : 'text-zinc-500'}`} />
              {autoSpin ? 'Spin' : 'Paused'}
            </button>
          </div>
        </div>
      </div>

      {/* 3D Interactive Stage */}
      {!collapsed && (
        <div className={`relative w-full ${heightClass} max-h-[36dvh] bg-zinc-950 overflow-hidden`}>
          <div
            ref={containerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
          />

          {/* Desktop Floating Corner Info & Action Controls (>=640px) */}
          <div className="hidden sm:flex pointer-events-none absolute top-2.5 left-3 right-3 items-start justify-between gap-2">
            <div className="bg-zinc-950/88 border border-zinc-800 px-3 py-1.5 max-w-[36%]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display font-bold text-sm sm:text-base text-zinc-100 uppercase tracking-wide truncate">
                  {title}
                </span>
                {badge && (
                  <span className="px-1.5 py-0.5 bg-amber-500/20 border border-amber-500/40 font-mono text-[10px] font-bold text-amber-300 uppercase shrink-0">
                    {badge}
                  </span>
                )}
              </div>
              <div className="font-mono text-[10px] text-zinc-400 uppercase tracking-wider mt-0.5 truncate">
                {subtitle}
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              {actionControls}
              <button
                type="button"
                onClick={() => setAutoSpin((s) => !s)}
                aria-label={autoSpin ? 'Pause 3D rotation' : 'Resume 3D rotation'}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-zinc-300 uppercase cursor-pointer"
              >
                <RotateCw className={`w-3 h-3 ${autoSpin ? 'text-amber-400' : 'text-zinc-500'}`} />
                {autoSpin ? 'Spin On' : 'Spin Off'}
              </button>
            </div>
          </div>

          {/* Bottom-Left Touch / Desktop Gesture Hint */}
          <div className="pointer-events-none absolute bottom-1.5 left-2.5 sm:bottom-2 sm:left-3 font-mono text-[9px] sm:text-[10px] text-zinc-500 uppercase tracking-wider">
            <span className="sm:hidden">Swipe 360° · Pinch Zoom</span>
            <span className="hidden sm:inline">Click items below to preview</span>
          </div>

          {/* Bottom-Right Zoom Controls + Orbit Hint */}
          <div className="absolute bottom-1.5 right-2 sm:bottom-2 sm:right-3 flex items-center gap-1.5">
            <span className="pointer-events-none hidden sm:inline font-mono text-[10px] text-zinc-500 uppercase tracking-wider mr-1">
              Drag 360°
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(-0.18)}
              aria-label="Zoom out 3D preview"
              data-testid="preview-zoom-out"
              className="p-1.5 sm:p-1 bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 text-zinc-300 cursor-pointer touch-manipulation"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.18)}
              aria-label="Zoom in 3D preview"
              data-testid="preview-zoom-in"
              className="p-1.5 sm:p-1 bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 text-zinc-300 cursor-pointer touch-manipulation"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
