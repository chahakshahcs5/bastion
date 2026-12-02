import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ASSET_MANIFEST, getWorldSkyboxKey } from '../assetSystem/AssetManifest';
import { assetManager } from '../assetSystem/AssetManager';
import { WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { WorldDefinition } from '../types/game';
import { createProceduralMaterials, type MaterialLibrary } from './ProceduralMaterials';

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RenderEngine {
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly materials: MaterialLibrary;
  public readonly sunLight: THREE.DirectionalLight;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly skyUniforms: {
    uSkyTex: { value: THREE.Texture };
    uDarkness: { value: number };
    uZenithColor: { value: THREE.Color };
    uMidSkyColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
  };

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private envTexture: THREE.Texture;
  private skyMesh: THREE.Mesh;
  private bloomEnabled = true;
  private container: HTMLElement;
  private resizeObserver: ResizeObserver | null = null;
  private contextLost = false;
  private pendingTimerId = 0;
  private lastRenderMs = 0;
  private baseSunIntensity = 2.0;
  private baseHemiIntensity = 0.85;
  private readonly baseZenithColor = new THREE.Color(0x0b1628);
  private readonly baseMidSkyColor = new THREE.Color(0x1e3a5f);
  private readonly baseHorizonColor = new THREE.Color(0x3a5b82);
  private readonly nightZenithColor = new THREE.Color(0x03060f);
  private readonly nightMidSkyColor = new THREE.Color(0x071024);
  private readonly nightHorizonColor = new THREE.Color(0x101c36);

  constructor(container: HTMLElement, initialFov: number, bloomEnabled: boolean) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.bloomEnabled = bloomEnabled;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.dataset.testid = 'game-canvas';

    container.appendChild(this.renderer.domElement);

    const initialWorld = WORLDS_CATALOG[0];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initialWorld.palette.fogColor);
    this.scene.fog = new THREE.FogExp2(
      initialWorld.palette.fogColor,
      initialWorld.palette.fogDensity,
    );

    this.camera = new THREE.PerspectiveCamera(initialFov, width / height, 0.08, 260);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Procedural Environment Reflections (PMREM) on every device
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.55;
    pmremGenerator.dispose();

    // Real CC0 Equirectangular Panorama Sky Dome (with Day-Night atmospheric modulation)
    const initialSkyKey = getWorldSkyboxKey(initialWorld.layoutStyle);
    const initialSkyTex = assetManager.loadTexture(ASSET_MANIFEST.skyboxes[initialSkyKey], {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
      noMipmaps: true,
    });
    this.skyUniforms = {
      uSkyTex: { value: initialSkyTex },
      uDarkness: { value: 0 },
      uZenithColor: { value: new THREE.Color(initialWorld.palette.skyZenith) },
      uMidSkyColor: { value: new THREE.Color(initialWorld.palette.skyMid) },
      uHorizonColor: { value: new THREE.Color(initialWorld.palette.skyHorizon) },
      uSunColor: { value: new THREE.Color(initialWorld.palette.sunColor) },
      uSunDir: { value: new THREE.Vector3(...initialWorld.palette.sunPosition).normalize() },
    };
    this.skyMesh = this.createSkyDome();
    this.scene.add(this.skyMesh);

    // 3-point outdoor lighting rig (single shadow caster)
    this.hemiLight = new THREE.HemisphereLight(
      initialWorld.palette.hemiSky,
      initialWorld.palette.hemiGround,
      initialWorld.palette.hemiIntensity,
    );
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      initialWorld.palette.sunColor,
      initialWorld.palette.sunIntensity,
    );
    this.sunLight.position.set(...initialWorld.palette.sunPosition);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 140;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(initialWorld.palette.rimColor, 0.5);
    this.rimLight.position.set(-40, 22, -36);
    this.scene.add(this.rimLight);

    // Procedural PBR material library
    const maxAnisotropy = this.isSoftwareGl
      ? 1
      : Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.materials = createProceduralMaterials(
      maxAnisotropy,
      this.isSoftwareGl,
      initialWorld.palette,
    );

    // HDR Post-processing pipeline (GPU only; skipped on software WebGL for smooth pacing)
    if (!this.isSoftwareGl) {
      const renderTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      this.composer = new EffectComposer(this.renderer, renderTarget);
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(
          Math.max(128, Math.floor(width / 4)),
          Math.max(96, Math.floor(height / 4)),
        ),
        0.34,
        0.32,
        1.08,
      );
      this.bloomPass.enabled = this.bloomEnabled;
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
      false,
    );

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    }
    window.addEventListener('resize', this.handleResize);
  }

  private createSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(210, 28, 18);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        const float PI = 3.14159265359;
        uniform sampler2D uSkyTex;
        uniform float uDarkness;
        uniform vec3 uZenithColor;
        uniform vec3 uMidSkyColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 d = normalize(vWorldDir);
          vec2 uv = vec2(
            atan(d.z, d.x) / (2.0 * PI) + 0.5,
            asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5
          );
          vec3 texCol = texture2D(uSkyTex, uv).rgb;
          float h = clamp(d.y, 0.0, 1.0);
          vec3 gradCol = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, h));
          gradCol = mix(gradCol, uZenithColor, smoothstep(0.24, 0.85, h));
          // Blend real Poly Haven HDRI panorama with subtle biome tint & day-night darkening
          vec3 col = mix(texCol, texCol * (0.65 + gradCol * 0.65), 0.28);
          col = mix(col, gradCol * 0.35 + vec3(0.02, 0.04, 0.09), clamp(uDarkness * 0.78, 0.0, 0.82));
          float sunDot = max(dot(d, uSunDir), 0.0);
          col += uSunColor * pow(sunDot, 32.0) * 0.22 * (1.0 - uDarkness * 0.7);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  public applyWorldTheme(world: WorldDefinition): void {
    const p = world.palette;
    this.baseZenithColor.setHex(p.skyZenith);
    this.baseMidSkyColor.setHex(p.skyMid);
    this.baseHorizonColor.setHex(p.skyHorizon);
    this.baseSunIntensity = p.sunIntensity;
    this.baseHemiIntensity = p.hemiIntensity;

    const skyKey = getWorldSkyboxKey(world.layoutStyle);
    this.skyUniforms.uSkyTex.value = assetManager.loadTexture(ASSET_MANIFEST.skyboxes[skyKey], {
      isColor: true,
      clamp: true,
      maxAnisotropy: 1,
      noMipmaps: true,
    });
    this.skyUniforms.uDarkness.value = 0;
    this.skyUniforms.uZenithColor.value.setHex(p.skyZenith);
    this.skyUniforms.uMidSkyColor.value.setHex(p.skyMid);
    this.skyUniforms.uHorizonColor.value.setHex(p.skyHorizon);
    this.skyUniforms.uSunColor.value.setHex(p.sunColor);
    this.skyUniforms.uSunDir.value.set(...p.sunPosition).normalize();

    this.scene.background = new THREE.Color(p.fogColor);
    this.scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.position.set(...p.sunPosition);
    this.sunLight.intensity = p.sunIntensity;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.rimLight.color.setHex(p.rimColor);
    this.materials.applyWorldPalette(p, world.layoutStyle);
  }

  public applyDayNightModulation(darkness: number, sunElevationRad: number): void {
    const d = Math.max(0, Math.min(1, darkness));
    this.skyUniforms.uDarkness.value = d;
    this.skyUniforms.uZenithColor.value
      .copy(this.baseZenithColor)
      .lerp(this.nightZenithColor, d * 0.82);
    this.skyUniforms.uMidSkyColor.value
      .copy(this.baseMidSkyColor)
      .lerp(this.nightMidSkyColor, d * 0.8);
    this.skyUniforms.uHorizonColor.value
      .copy(this.baseHorizonColor)
      .lerp(this.nightHorizonColor, d * 0.78);

    const elev = Math.max(0.08, Math.sin(Math.max(-0.2, sunElevationRad)) * 0.85 + 0.35);
    this.skyUniforms.uSunDir.value.set(0.58, elev, -0.42).normalize();
    this.sunLight.intensity = this.baseSunIntensity * (1 - d * 0.62);
    this.hemiLight.intensity = Math.max(0.28, this.baseHemiIntensity * (1 - d * 0.48));
  }

  public setHemiIntensity(intensity: number): void {
    this.hemiLight.intensity = intensity;
  }

  public prewarmShaders(): void {
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
  }

  public render(): void {
    if (this.contextLost) return;
    this.skyMesh.position.copy(this.camera.position);

    if (this.composer && this.bloomEnabled && !this.isSoftwareGl) {
      this.composer.render();
    } else if (this.isSoftwareGl) {
      const t0 = performance.now();
      this.renderer.render(this.scene, this.camera);
      this.lastRenderMs = performance.now() - t0;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public scheduleNextFrame(cb: () => void, menuIdle = false): void {
    if (!this.isSoftwareGl) {
      this.pendingTimerId = requestAnimationFrame(cb);
      return;
    }
    const baseBreather = Math.min(280, Math.max(135, Math.round(this.lastRenderMs * 1.15)));
    const breatherMs = menuIdle ? Math.max(550, baseBreather) : baseBreather;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.pendingTimerId = window.setTimeout(cb, breatherMs);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const deadline = performance.now() + 200;
    const poll = () => {
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED && performance.now() < deadline) {
        this.pendingTimerId = window.setTimeout(poll, 20);
      } else {
        if (sync) gl.deleteSync(sync);
        this.pendingTimerId = window.setTimeout(cb, breatherMs);
      }
    };
    this.pendingTimerId = window.setTimeout(poll, 24);
  }

  public cancelScheduledFrame(): void {
    cancelAnimationFrame(this.pendingTimerId);
    clearTimeout(this.pendingTimerId);
    this.pendingTimerId = 0;
  }

  public getRenderStats(): { drawCalls: number; triangles: number } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  private handleResize = (): void => {
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(
        Math.max(128, Math.floor(width / 4)),
        Math.max(96, Math.floor(height / 4)),
      );
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
  };

  public dispose(): void {
    this.cancelScheduledFrame();
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
    );

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.geometry && !m.userData?.sharedAssetGeo) {
          m.geometry.dispose();
        }
        if (m.userData?.ownedAssetMat) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            mat?.dispose();
          }
        }
      }
    });
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.envTexture.dispose();
    this.materials.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
