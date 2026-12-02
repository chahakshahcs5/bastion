import * as THREE from 'three';
import type { WeatherType, WorldDefinition } from '../types/game';

const PARTICLE_COUNT = 380;
const VOLUME_HALF = 26;
const VOLUME_HEIGHT = 18;

/**
 * Dynamic atmospheric weather particles (Clear, Sandstorm, Blizzard, Ash Embers, Night Ops)
 * plus camera-mounted Tactical Flashlight SpotLight ([L]).
 */
export class WeatherManager {
  public readonly group = new THREE.Group();
  private weather: WeatherType = 'clear';
  private readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly material: THREE.PointsMaterial;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashlightTarget: THREE.Object3D;
  public flashlightEnabled = false;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.group.name = 'WeatherSystem';
    scene.add(this.group);

    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * VOLUME_HALF * 2;
      this.positions[i * 3 + 1] = Math.random() * VOLUME_HEIGHT;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * VOLUME_HALF * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.16,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.group.add(this.points);

    // Tactical Flashlight attached to camera (zero cost when disabled)
    this.flashlight = new THREE.SpotLight(0xfff5e0, 0, 48, Math.PI * 0.22, 0.45, 1.2);
    this.flashlight.position.set(0.18, -0.1, -0.2);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, -0.08, -14);
    camera.add(this.flashlight);
    camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
  }

  public setFlashlight(enabled: boolean): void {
    this.flashlightEnabled = enabled;
    this.flashlight.intensity = enabled ? 5.2 : 0;
  }

  private baseSunIntensity = 2.4;
  private lightningTimer = 5.5;
  private lightningFlash = 0;

  public setWeather(
    weather: WeatherType,
    world: WorldDefinition,
    scene: THREE.Scene,
    sunLight: THREE.DirectionalLight,
    hemiLightIntensityBase: number,
  ): { fogColor: number; fogDensity: number; sunIntensity: number; hemiIntensity: number } {
    this.weather = weather;
    const p = world.palette;

    let fogColor = p.fogColor;
    let fogDensity = p.fogDensity;
    let sunIntensity = p.sunIntensity;
    let hemiIntensity = hemiLightIntensityBase;
    sunLight.color.setHex(p.sunColor);

    if (weather === 'clear') {
      this.points.visible = false;
    } else if (weather === 'sandstorm') {
      this.points.visible = true;
      this.material.color.setHex(0xe2b278);
      this.material.size = 0.22;
      this.material.opacity = 0.58;
      this.material.blending = THREE.NormalBlending;
      fogColor = 0xc99662;
      fogDensity = 0.0175;
      sunIntensity = p.sunIntensity * 0.78;
    } else if (weather === 'blizzard') {
      this.points.visible = true;
      this.material.color.setHex(0xf0f8ff);
      this.material.size = 0.2;
      this.material.opacity = 0.85;
      this.material.blending = THREE.NormalBlending;
      fogColor = 0xb8cde0;
      fogDensity = 0.0155;
      sunIntensity = p.sunIntensity * 0.72;
    } else if (weather === 'embers') {
      this.points.visible = true;
      this.material.color.setHex(0xff7b29);
      this.material.size = 0.21;
      this.material.opacity = 0.9;
      this.material.blending = THREE.AdditiveBlending;
      fogColor = 0x3b241d;
      fogDensity = 0.0135;
      sunIntensity = p.sunIntensity * 0.85;
    } else if (weather === 'night') {
      this.points.visible = true;
      this.material.color.setHex(0x88b4e8);
      this.material.size = 0.1;
      this.material.opacity = 0.35;
      this.material.blending = THREE.AdditiveBlending;
      fogColor = 0x090f1d;
      fogDensity = 0.014;
      sunIntensity = Math.min(p.sunIntensity, 0.55);
      hemiIntensity = 0.28;
    } else if (weather === 'rain') {
      this.points.visible = true;
      this.material.color.setHex(0x9ec5fe);
      this.material.size = 0.16;
      this.material.opacity = 0.78;
      this.material.blending = THREE.AdditiveBlending;
      fogColor = 0x263547;
      fogDensity = 0.0145;
      sunIntensity = p.sunIntensity * 0.62;
      hemiIntensity = 0.58;
      this.lightningTimer = 4.5 + Math.random() * 4.5;
      this.lightningFlash = 0;
    } else if (weather === 'toxic_fog') {
      this.points.visible = true;
      this.material.color.setHex(0x4ade80);
      this.material.size = 0.23;
      this.material.opacity = 0.8;
      this.material.blending = THREE.AdditiveBlending;
      fogColor = 0x163829;
      fogDensity = 0.0185;
      sunIntensity = p.sunIntensity * 0.7;
      sunLight.color.setHex(0xbbf7d0);
      hemiIntensity = 0.62;
    } else if (weather === 'eclipse') {
      this.points.visible = true;
      this.material.color.setHex(0xfb7185);
      this.material.size = 0.18;
      this.material.opacity = 0.85;
      this.material.blending = THREE.AdditiveBlending;
      fogColor = 0x2a0c14;
      fogDensity = 0.0138;
      sunIntensity = Math.min(p.sunIntensity, 0.95);
      sunLight.color.setHex(0xff5c77);
      hemiIntensity = 0.42;
    }

    this.baseSunIntensity = sunIntensity;
    scene.background = new THREE.Color(fogColor);
    scene.fog = new THREE.FogExp2(fogColor, fogDensity);
    sunLight.intensity = sunIntensity;

    return { fogColor, fogDensity, sunIntensity, hemiIntensity };
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    sunLight?: THREE.DirectionalLight,
  ): void {
    if (this.weather === 'rain' && sunLight) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.lightningTimer = 5.5 + Math.random() * 6.5;
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 5.2);
        sunLight.intensity = this.baseSunIntensity + this.lightningFlash * 3.8;
      }
    }

    if (!this.points.visible || dt <= 0) return;

    let vx = 0;
    let vy = -3.2;
    let vz = 0;

    if (this.weather === 'sandstorm') {
      vx = 14.5;
      vy = -1.1;
      vz = 5.2;
    } else if (this.weather === 'blizzard') {
      vx = 4.2;
      vy = -4.8;
      vz = 2.6;
    } else if (this.weather === 'embers') {
      vx = 1.6;
      vy = 2.4;
      vz = -1.2;
    } else if (this.weather === 'night') {
      vx = 0.6;
      vy = -0.8;
      vz = 0.4;
    } else if (this.weather === 'rain') {
      vx = 3.2;
      vy = -19.5;
      vz = 1.8;
    } else if (this.weather === 'toxic_fog') {
      vx = 1.4;
      vy = 0.95;
      vz = -0.9;
    } else if (this.weather === 'eclipse') {
      vx = 2.1;
      vy = 1.1;
      vz = 1.5;
    }

    const cx = cameraPos.x;
    const cz = cameraPos.z;
    const attr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const idx = i * 3;
      let x = this.positions[idx] + vx * dt;
      let y = this.positions[idx + 1] + vy * dt;
      let z = this.positions[idx + 2] + vz * dt;

      if (x - cx > VOLUME_HALF) x -= VOLUME_HALF * 2;
      else if (x - cx < -VOLUME_HALF) x += VOLUME_HALF * 2;

      if (z - cz > VOLUME_HALF) z -= VOLUME_HALF * 2;
      else if (z - cz < -VOLUME_HALF) z += VOLUME_HALF * 2;

      if (y < 0.1) y += VOLUME_HEIGHT;
      else if (y > VOLUME_HEIGHT) y -= VOLUME_HEIGHT;

      this.positions[idx] = x;
      this.positions[idx + 1] = y;
      this.positions[idx + 2] = z;
    }
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
