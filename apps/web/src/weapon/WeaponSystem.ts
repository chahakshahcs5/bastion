import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import {
  ASSET_MANIFEST,
  getBulletAssetKey,
  type AttachmentAssetKey,
} from '../assetSystem/AssetManifest';
import type { AudioEngine } from '../audio/AudioEngine';
import { applyAttachmentsToWeapon, getWeaponCustomization } from '../data/AttachmentsCatalog';
import { getWeaponById } from '../data/WeaponsCatalog';
import type { BossHitResult } from '../enemy/BossManager';
import type { InputSnapshot } from '../input/InputManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type {
  CameraMode,
  FireMode,
  HudSnapshot,
  OverclockElement,
  PlayerModelDefinition,
  Vec3Tuple,
  WeaponCategory,
  WeaponCustomization,
  WeaponDefinition,
  WeaponOverclockHudState,
} from '../types/game';
import { computeDamageWithFalloff, computePenetrationDamage } from '../utils/GameRules';
import { clamp, damp, rayIntersectsAABB } from '../utils/MathUtils';
import {
  formatWeaponOverclockHud,
  getOverclockDamageMultiplier,
  getOverclockRpmMultiplier,
  type WeaponOverclockState,
} from '../utils/NextWaveLogic';
import { ObjectPool, type Poolable } from '../utils/ObjectPool';
import {
  computeAdsViewmodelPose,
  computeEffectiveAdsZoom,
  isFullOpticalScope,
} from '../utils/PreviewAndAdsMath';
import {
  cycleWeaponFireMode,
  getAkimboModifiers,
  getEffectiveAltFireKind,
  stepBeamHeat,
  stepMissileLock,
  type BeamHeatState,
  type MissileLockState,
} from '../utils/TacticalExpansionLogic';
import type { VfxManager } from '../vfx/VfxManager';
import type { DestructibleRayHit } from '../world/DestructibleManager';
import type { ExplosiveBarrelEntity } from '../world/PropFactory';
import {
  buildCombatKnifeViewmodel,
  buildWeaponViewmodel,
  getWeaponVfxStyle,
  type BuiltWeaponViewmodel,
} from './WeaponMeshFactory';

export interface EnemyHitCheckResult {
  enemyId: string;
  distance: number;
  isHeadshot: boolean;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

export interface TacticalWeaponCallbacks {
  raycastGenerators?: (
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ) => { id: string; point: Vec3Tuple; distance: number } | null;
  raycastPvpTarget?: (
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ) => {
    targetId: string;
    distance: number;
    isHeadshot: boolean;
    point: Vec3Tuple;
    normal: Vec3Tuple;
  } | null;
  evaluateAWallAmp?: (origin: Vec3Tuple, end: Vec3Tuple) => { amped: boolean; mult: number };
  lockTargets?: Array<{ id: string; pos: Vec3Tuple; label: string }>;
}

export interface PvpShotHitRecord {
  targetId: string;
  distance: number;
  isHeadshot: boolean;
  isMelee: boolean;
}

export interface ShotOutcome {
  fired: boolean;
  hitEnemyId: string | null;
  hitIsHeadshot: boolean;
  damageDealt: number;
  hitBarrelId: string | null;
  hitDestructibleId: string | null;
  hitDestructibleDamage: number;
  hitFloodlightId: string | null;
  hitGeneratorId: string | null;
  hitGeneratorDamage: number;
  hitBossDamage: number;
  hitBossHeadshot: boolean;
  hitBossPlateId: string | null;
  meleeTriggered: boolean;
  meleeHitEnemyId: string | null;
  meleeHitBoss: boolean;
  meleeHitDestructibleId: string | null;
  penetratedCover: boolean;
  outOfAmmoAttempted: boolean;
  reloadJustStarted: boolean;
  reloadJustCompleted: boolean;
  isSuppressedShot: boolean;
  shotDir: Vec3Tuple | null;
  lastShotEndPoint: Vec3Tuple | null;
  pvpHits: PvpShotHitRecord[];
  overclockElement: OverclockElement;
  altFireNotice: string | null;
  underbarrelGrenadeFired: boolean;
  homingMissileFired: {
    origin: Vec3Tuple;
    dir: Vec3Tuple;
    targetId: string | null;
    damage: number;
  } | null;
  shieldBashEnemyId: string | null;
  shieldBashDir: Vec3Tuple | null;
  shotAmpedByAWall: boolean;
}

interface SlotAmmoState {
  weaponId: string;
  ammoInMag: number;
  reserveAmmo: number;
}

interface TracerItem extends Poolable {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ShellItem extends Poolable {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

/**
 * Multi-slot procedural weapon system supporting 22 unique weapons across
 * 6 categories (Assault, SMG, Shotgun, Sniper, LMG, Pistol), auto/semi/burst
 * fire modes, multi-pellet buckshot, smooth ADS optic zoom, FPS/TPS view switching,
 * pooled tracers/brass shells, and shootable explosive barrels.
 */
export class WeaponSystem {
  public readonly viewmodelRoot = new THREE.Group();
  public readonly fxGroup = new THREE.Group();

  private slots: [SlotAmmoState, SlotAmmoState, SlotAmmoState];
  public activeSlot = 0;

  public isReloading = false;
  public reloadTimer = 0;
  public reloadDuration = 1.65;
  public adsFactor = 0; // 0 = hip, 1 = full ADS
  public isAiming = false;
  public zoomStepIndex = 0;

  public shotsFiredTotal = 0;
  public shotsHitTotal = 0;
  public hitMarkerType: 'none' | 'body' | 'head' | 'kill' = 'none';
  public hitMarkerAlpha = 0;
  public crosshairSpread = 10;

  private fireCooldown = 0;
  private burstQueue = 0;
  private burstDelay = 0;
  private muzzleFlashTimer = 0;
  private recoilKickZ = 0;
  private recoilKickPitch = 0;
  private recoilKickRoll = 0;
  private equipDrop = 0;
  private emptyClickCooldown = 0;
  private wasAiming = false;
  private cycleAnimTimer = 0;
  private cycleAnimDuration = 0.42;
  private cycleAnimType: 'none' | 'pump' | 'bolt' = 'none';
  private airBobOffset = 0;
  private landingDip = 0;
  private prevGrounded = true;

  // Melee knife & Weapon Inspect state
  private meleeTimer = 0;
  private meleeCooldown = 0;
  private inspectTimer = 0;
  public isInspecting = false;
  private readonly knifeGroup: THREE.Group;

  private extendedMags = false;
  private sleightOfHand = false;
  private gauntletDamageMult = 1.0;
  private gauntletHeadshotMult = 1.0;
  private overclockMap = new Map<string, WeaponOverclockState>();
  private akimboEnabled = new Set<string>();
  private fireModeOverride = new Map<string, FireMode>();
  private underbarrelCooldown = 0;
  private beamHeatState: BeamHeatState = { heat: 0, overheated: false };
  private missileLockState: MissileLockState = { targetId: null, progress: 0, locked: false };
  private missileLockLabel = '';
  private lockBeepTimer = 0;
  private katanaSlashAnim = 0;
  private shieldBashAnim = 0;
  private operator: PlayerModelDefinition;
  private weaponConfigs: Record<string, WeaponCustomization> = {};
  private builtModel: BuiltWeaponViewmodel | null = null;

  private readonly sharedMaterials: MaterialLibrary;
  private readonly tracerPool: ObjectPool<TracerItem>;
  private readonly shellPool: ObjectPool<ShellItem>;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly defaultShellGeo: THREE.BufferGeometry;
  private readonly realShellGeos: Partial<Record<AttachmentAssetKey, THREE.BufferGeometry>> = {};
  private disposed = false;

  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _muzzleWorld = new THREE.Vector3();
  private readonly _ejectWorld = new THREE.Vector3();
  private readonly _mid = new THREE.Vector3();
  private readonly _yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    materials: MaterialLibrary,
    loadout: [string, string, string],
    operator: PlayerModelDefinition,
  ) {
    this.sharedMaterials = materials;
    this.operator = operator;

    this.viewmodelRoot.name = 'WeaponViewmodelRoot';
    this.viewmodelRoot.position.set(0.24, -0.22, -0.44);
    camera.add(this.viewmodelRoot);

    this.knifeGroup = buildCombatKnifeViewmodel(materials);
    camera.add(this.knifeGroup);

    this.fxGroup.name = 'WeaponFX';
    scene.add(this.fxGroup);

    this.slots = [
      this.createSlotState(loadout[0]),
      this.createSlotState(loadout[1]),
      this.createSlotState(loadout[2]),
    ];

    // Pooled tracers
    const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
    this.ownedGeos.push(tracerGeo);
    this.tracerPool = new ObjectPool<TracerItem>(32, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.fxGroup.add(mesh);
      return { active: false, mesh, material: mat, life: 0, maxLife: 0.075 };
    });

    // Pooled brass shells (upgraded asynchronously with real bullet casing / shotgun shell / sniper round GLBs)
    const shellGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6);
    this.defaultShellGeo = shellGeo;
    this.ownedGeos.push(shellGeo);
    this.shellPool = new ObjectPool<ShellItem>(26, () => {
      const mesh = new THREE.Mesh(shellGeo, materials.shellBrass);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      return {
        active: false,
        mesh,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
      };
    });

    const loadShellGeo = (key: AttachmentAssetKey, maxDim: number) => {
      void assetManager
        .extractMergedFirstGeometry(ASSET_MANIFEST.attachments[key], maxDim)
        .then((geo) => {
          if (!geo) return;
          if (this.disposed) {
            geo.dispose();
            return;
          }
          this.realShellGeos[key] = geo;
          this.ownedGeos.push(geo);
          if (key === 'bulletCasing') {
            for (const s of this.shellPool.items) {
              if (!s.active) s.mesh.geometry = geo;
            }
          }
        })
        .catch(() => {});
    };
    loadShellGeo('bulletCasing', 0.04);
    loadShellGeo('bulletShell', 0.056);
    loadShellGeo('bulletSniper', 0.068);

    this.rebuildViewmodel();
  }

  private resolveCustomizedWeapon(weaponId: string): WeaponDefinition {
    const base = getWeaponById(weaponId);
    const custom = getWeaponCustomization(this.weaponConfigs, base.id);
    return applyAttachmentsToWeapon(base, custom);
  }

  public isAkimboActive(weaponId = this.slots[this.activeSlot].weaponId): boolean {
    const def = getWeaponById(weaponId);
    if (getEffectiveAltFireKind(def) !== 'akimbo') return false;
    return this.akimboEnabled.has(weaponId);
  }

  public getEffectiveFireMode(def: WeaponDefinition): FireMode {
    return this.fireModeOverride.get(def.id) ?? def.fireMode;
  }

  public isRiotShieldEquipped(): boolean {
    return this.getActiveDefinition().specialMechanic === 'shield';
  }

  public isRiotShieldBracing(): boolean {
    return this.isRiotShieldEquipped() && (this.isAiming || this.adsFactor > 0.35);
  }

  private getEffectiveMagSize(def: WeaponDefinition): number {
    const base = this.extendedMags ? Math.round(def.magSize * 1.25) : def.magSize;
    const akimbo = getAkimboModifiers(this.isAkimboActive(def.id));
    return Math.round(base * akimbo.magMult);
  }

  private createSlotState(weaponId: string): SlotAmmoState {
    const def = this.resolveCustomizedWeapon(weaponId);
    return {
      weaponId: def.id,
      ammoInMag: this.getEffectiveMagSize(def),
      reserveAmmo: def.startReserve,
    };
  }

  public getActiveDefinition(): WeaponDefinition {
    return this.resolveCustomizedWeapon(this.slots[this.activeSlot].weaponId);
  }

  public toggleAltFire(audio: AudioEngine): { notice: string | null; underbarrelFired: boolean } {
    const def = this.getActiveDefinition();
    const kind = getEffectiveAltFireKind(def);
    if (kind === 'none') {
      return { notice: null, underbarrelFired: false };
    }
    if (kind === 'akimbo') {
      const slot = this.slots[this.activeSlot];
      if (this.akimboEnabled.has(def.id)) {
        this.akimboEnabled.delete(def.id);
        const maxMag = this.getEffectiveMagSize(def);
        slot.ammoInMag = Math.min(slot.ammoInMag, maxMag);
        audio.playWeaponSwitch();
        this.rebuildViewmodel();
        return { notice: `${def.name.toUpperCase()} — SINGLE STANCE`, underbarrelFired: false };
      } else {
        this.akimboEnabled.add(def.id);
        const maxMag = this.getEffectiveMagSize(def);
        const extra = Math.min(maxMag - slot.ammoInMag, slot.reserveAmmo);
        slot.ammoInMag += extra;
        slot.reserveAmmo -= extra;
        audio.playWeaponSwitch();
        this.rebuildViewmodel();
        return {
          notice: `AKIMBO DUAL-WIELD ACTIVE (${def.name.toUpperCase()} x2)`,
          underbarrelFired: false,
        };
      }
    }
    if (kind === 'fire_mode') {
      const current = this.getEffectiveFireMode(def);
      const next = cycleWeaponFireMode(current);
      this.fireModeOverride.set(def.id, next);
      this.burstQueue = 0;
      audio.playWeaponSwitch();
      return {
        notice: `FIRE SELECTOR: ${next.toUpperCase()}`,
        underbarrelFired: false,
      };
    }
    // Underbarrel HE grenade launcher
    if (this.underbarrelCooldown > 0) {
      audio.playEmptyClick();
      return {
        notice: `40MM LAUNCHER RECHARGING (${Math.ceil(this.underbarrelCooldown)}s)`,
        underbarrelFired: false,
      };
    }
    this.underbarrelCooldown = 8.0;
    this.recoilKickZ = Math.min(0.095, this.recoilKickZ + 0.055);
    this.recoilKickPitch = Math.min(0.2, this.recoilKickPitch + 0.14);
    audio.playGrenadeThrow();
    return {
      notice: 'UNDERBARREL 40MM HE LAUNCHED!',
      underbarrelFired: true,
    };
  }

  public getAltFireHud(): NonNullable<HudSnapshot['altFire']> {
    const def = this.getActiveDefinition();
    const kind = getEffectiveAltFireKind(def);
    if (kind === 'akimbo') {
      const akimboActive = this.isAkimboActive(def.id);
      return {
        label: akimboActive ? 'AKIMBO x2' : 'AKIMBO OFF',
        akimboActive,
        grenadeCooldownSec: 0,
        modeLabel: akimboActive ? 'DUAL' : 'SINGLE',
      };
    }
    if (kind === 'grenade_launcher') {
      const cd = Math.ceil(this.underbarrelCooldown);
      return {
        label: cd > 0 ? `40MM ${cd}s` : '40MM HE',
        akimboActive: false,
        grenadeCooldownSec: cd,
        modeLabel: cd > 0 ? 'COOLING' : 'READY',
      };
    }
    if (kind === 'fire_mode') {
      const mode = this.getEffectiveFireMode(def);
      return {
        label: mode.toUpperCase(),
        akimboActive: false,
        grenadeCooldownSec: 0,
        modeLabel: mode.toUpperCase(),
      };
    }
    return {
      label: '',
      akimboActive: false,
      grenadeCooldownSec: 0,
      modeLabel: '',
    };
  }

  public getMissileLockHud(): NonNullable<HudSnapshot['missileLock']> {
    const active = this.getActiveDefinition().specialMechanic === 'homing';
    return {
      active,
      progress: active ? this.missileLockState.progress : 0,
      locked: active && this.missileLockState.locked,
      targetLabel: active ? this.missileLockLabel : '',
    };
  }

  public getBeamHeatHud(): NonNullable<HudSnapshot['beamHeat']> {
    const active = this.getActiveDefinition().specialMechanic === 'beam';
    return {
      active,
      heatPct: active ? Math.round(this.beamHeatState.heat) : 0,
      overheated: active && this.beamHeatState.overheated,
    };
  }

  public getActiveZoomLevels(): number[] {
    const def = this.getActiveDefinition();
    if (def.zoomLevels && def.zoomLevels.length > 0) {
      return def.zoomLevels;
    }
    return [def.zoomFovMult];
  }

  public getCurrentZoomMult(): number {
    const levels = this.getActiveZoomLevels();
    const idx = clamp(this.zoomStepIndex, 0, levels.length - 1);
    const raw = levels[idx] ?? this.getActiveDefinition().zoomFovMult;
    return computeEffectiveAdsZoom(raw);
  }

  public getActiveCustomization(): WeaponCustomization {
    return getWeaponCustomization(this.weaponConfigs, this.slots[this.activeSlot].weaponId);
  }

  public setWeaponConfigs(configs: Record<string, WeaponCustomization>): void {
    this.weaponConfigs = configs;
    // Clamp or bump current mag size smoothly if extended mag was equipped
    for (const s of this.slots) {
      const def = this.resolveCustomizedWeapon(s.weaponId);
      const maxMag = this.getEffectiveMagSize(def);
      if (s.ammoInMag > maxMag) s.ammoInMag = maxMag;
    }
    this.rebuildViewmodel();
  }

  public getLoadoutNames(): [string, string, string] {
    return [
      getWeaponById(this.slots[0].weaponId).name,
      getWeaponById(this.slots[1].weaponId).name,
      getWeaponById(this.slots[2].weaponId).name,
    ];
  }

  public get ammoInMag(): number {
    return this.slots[this.activeSlot].ammoInMag;
  }

  public get magSize(): number {
    return this.getEffectiveMagSize(this.getActiveDefinition());
  }

  public get reserveAmmo(): number {
    return this.slots[this.activeSlot].reserveAmmo;
  }

  public getReloadProgress(): number {
    if (!this.isReloading || this.reloadDuration <= 0) return 0;
    return clamp(1 - this.reloadTimer / this.reloadDuration, 0, 1);
  }

  public setUpgrades(extendedMags: boolean, sleightOfHand: boolean): void {
    const changedExt = this.extendedMags !== extendedMags;
    this.extendedMags = extendedMags;
    this.sleightOfHand = sleightOfHand;
    if (changedExt && extendedMags) {
      for (const s of this.slots) {
        const def = getWeaponById(s.weaponId);
        s.ammoInMag = this.getEffectiveMagSize(def);
      }
    }
  }

  public setOperator(operator: PlayerModelDefinition): void {
    if (this.operator.id === operator.id) return;
    this.operator = operator;
    this.rebuildViewmodel();
  }

  public syncLoadout(loadout: [string, string, string], refillIfChanged = true): void {
    let activeChanged = false;
    for (let i = 0; i < 3; i++) {
      if (this.slots[i].weaponId !== loadout[i]) {
        const def = getWeaponById(loadout[i]);
        this.slots[i] = {
          weaponId: def.id,
          ammoInMag: this.getEffectiveMagSize(def),
          reserveAmmo: refillIfChanged
            ? def.startReserve
            : Math.max(def.magSize * 2, def.startReserve),
        };
        if (i === this.activeSlot) activeChanged = true;
      }
    }
    if (activeChanged) {
      this.isReloading = false;
      this.burstQueue = 0;
      this.equipDrop = 0.22;
      this.rebuildViewmodel();
    }
  }

  public forceWeaponInSlot(slotIdx: number, weaponId: string): void {
    const idx = clamp(slotIdx, 0, 2);
    this.slots[idx] = this.createSlotState(weaponId);
    this.activeSlot = idx;
    this.isReloading = false;
    this.burstQueue = 0;
    this.equipDrop = 0.24;
    this.rebuildViewmodel();
  }

  public isMeleeActive(): boolean {
    return this.meleeTimer > 0;
  }

  public switchSlot(slotIdx: number, audio: AudioEngine): boolean {
    const target = ((slotIdx % 3) + 3) % 3;
    if (target === this.activeSlot) return false;
    this.activeSlot = target;
    this.zoomStepIndex = 0;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.burstQueue = 0;
    this.fireCooldown = 0.16;
    this.equipDrop = 0.24;
    audio.playWeaponSwitch();
    this.rebuildViewmodel();
    return true;
  }

  public resetForMatch(loadout: [string, string, string]): void {
    this.slots = [
      this.createSlotState(loadout[0]),
      this.createSlotState(loadout[1]),
      this.createSlotState(loadout[2]),
    ];
    this.activeSlot = 0;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.burstQueue = 0;
    this.adsFactor = 0;
    this.isAiming = false;
    this.zoomStepIndex = 0;
    this.wasAiming = false;
    this.shotsFiredTotal = 0;
    this.shotsHitTotal = 0;
    this.hitMarkerType = 'none';
    this.hitMarkerAlpha = 0;
    this.recoilKickZ = 0;
    this.recoilKickPitch = 0;
    this.recoilKickRoll = 0;
    this.equipDrop = 0;
    this.cycleAnimTimer = 0;
    this.cycleAnimType = 'none';
    this.airBobOffset = 0;
    this.landingDip = 0;
    this.prevGrounded = true;
    this.overclockMap.clear();
    this.akimboEnabled.clear();
    this.fireModeOverride.clear();
    this.underbarrelCooldown = 0;
    this.beamHeatState = { heat: 0, overheated: false };
    this.missileLockState = { targetId: null, progress: 0, locked: false };
    this.missileLockLabel = '';
    this.katanaSlashAnim = 0;
    this.shieldBashAnim = 0;
    this.tracerPool.releaseAll((t) => {
      t.mesh.visible = false;
    });
    this.shellPool.releaseAll((s) => {
      s.mesh.visible = false;
    });
    this.rebuildViewmodel();
  }

  public getActiveOverclockState(): WeaponOverclockState {
    const id = this.slots[this.activeSlot].weaponId;
    return this.overclockMap.get(id) ?? { tier: 0, element: 'none' };
  }

  public setActiveWeaponOverclock(next: WeaponOverclockState): void {
    const id = this.slots[this.activeSlot].weaponId;
    this.overclockMap.set(id, { ...next });
    this.refillActiveMagInstant();
  }

  public getActiveOverclockHud(): WeaponOverclockHudState {
    return formatWeaponOverclockHud(this.getActiveOverclockState());
  }

  private rebuildViewmodel(): void {
    if (this.builtModel) {
      this.viewmodelRoot.remove(this.builtModel.group);
      this.builtModel.dispose();
      this.builtModel = null;
    }
    const def = this.getActiveDefinition();
    const custom = this.getActiveCustomization();
    const akimbo = this.isAkimboActive(def.id);
    this.builtModel = buildWeaponViewmodel(
      def,
      this.operator,
      this.sharedMaterials,
      custom,
      akimbo,
    );
    this.viewmodelRoot.add(this.builtModel.group);
  }

  public addReserveAmmoToAll(fraction = 0.5): boolean {
    let added = false;
    for (const s of this.slots) {
      const def = getWeaponById(s.weaponId);
      if (s.reserveAmmo < def.maxReserve) {
        s.reserveAmmo = Math.min(
          def.maxReserve,
          s.reserveAmmo + Math.ceil(def.maxReserve * fraction),
        );
        added = true;
      }
    }
    return added;
  }

  public setGauntletMultipliers(damageMult: number, headshotMult: number): void {
    this.gauntletDamageMult = Math.max(0.5, damageMult);
    this.gauntletHeadshotMult = Math.max(0.5, headshotMult);
  }

  public refillActiveMagInstant(): void {
    const slot = this.slots[this.activeSlot];
    const def = this.getActiveDefinition();
    slot.ammoInMag = this.getEffectiveMagSize(def);
    this.isReloading = false;
    this.reloadTimer = 0;
  }

  public refillActiveWeaponReserve(
    rounds: number,
    autoReloadIfEmpty: boolean,
    audio: AudioEngine,
  ): number {
    const slot = this.slots[this.activeSlot];
    const def = this.getActiveDefinition();
    if (slot.reserveAmmo >= def.maxReserve) return 0;
    const before = slot.reserveAmmo;
    slot.reserveAmmo = Math.min(def.maxReserve, slot.reserveAmmo + rounds);
    const added = slot.reserveAmmo - before;
    if (added > 0 && autoReloadIfEmpty && slot.ammoInMag === 0 && !this.isReloading) {
      this.startReload(def, audio);
    }
    return added;
  }

  public triggerHitMarker(type: 'body' | 'head' | 'kill'): void {
    this.hitMarkerType = type;
    this.hitMarkerAlpha = 1.0;
  }

  public update(
    dt: number,
    realDt: number,
    input: InputSnapshot,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    audio: AudioEngine,
    vfx: VfxManager,
    cameraMode: CameraMode,
    tpsMuzzleWorld: THREE.Vector3 | null,
    raycastEnemies: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => EnemyHitCheckResult | null,
    explosiveBarrels: ExplosiveBarrelEntity[],
    allowSlotSwitch = true,
    raycastDestructibles?: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => DestructibleRayHit | null,
    raycastBoss?: (origin: Vec3Tuple, dir: Vec3Tuple, maxDist: number) => BossHitResult | null,
    forceHideViewmodel = false,
    raycastFloodlights?: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => { id: string; point: Vec3Tuple; distance: number } | null,
    tacticalCallbacks?: TacticalWeaponCallbacks,
  ): ShotOutcome {
    const activeOc = this.getActiveOverclockState();
    const outcome: ShotOutcome = {
      fired: false,
      hitEnemyId: null,
      hitIsHeadshot: false,
      damageDealt: 0,
      hitBarrelId: null,
      hitDestructibleId: null,
      hitDestructibleDamage: 0,
      hitFloodlightId: null,
      hitGeneratorId: null,
      hitGeneratorDamage: 0,
      hitBossDamage: 0,
      hitBossHeadshot: false,
      hitBossPlateId: null,
      meleeTriggered: false,
      meleeHitEnemyId: null,
      meleeHitBoss: false,
      meleeHitDestructibleId: null,
      penetratedCover: false,
      outOfAmmoAttempted: false,
      reloadJustStarted: false,
      reloadJustCompleted: false,
      isSuppressedShot: false,
      shotDir: null,
      lastShotEndPoint: null,
      pvpHits: [],
      overclockElement: activeOc.element,
      altFireNotice: null,
      underbarrelGrenadeFired: false,
      homingMissileFired: null,
      shieldBashEnemyId: null,
      shieldBashDir: null,
      shotAmpedByAWall: false,
    };

    // Real-time decay of FX
    this.hitMarkerAlpha = Math.max(0, this.hitMarkerAlpha - realDt * 4.2);
    if (this.hitMarkerAlpha <= 0) this.hitMarkerType = 'none';

    if (this.muzzleFlashTimer > 0 && this.builtModel) {
      this.muzzleFlashTimer -= realDt;
      if (this.muzzleFlashTimer <= 0) {
        this.builtModel.muzzleFlash.visible = false;
        this.builtModel.muzzleLight.intensity = 0;
      }
    }
    this.updateTracersAndShells(realDt);

    if (dt <= 0) return outcome;

    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    if (this.meleeTimer > 0) {
      this.meleeTimer = Math.max(0, this.meleeTimer - dt);
    }

    // 0. Melee Knife Strike [F]
    if (input.meleeJustPressed && this.meleeCooldown <= 0) {
      this.meleeTimer = 0.36;
      this.meleeCooldown = 0.52;
      this.inspectTimer = 0;
      this.isInspecting = false;
      this.isReloading = false;
      this.burstQueue = 0;
      outcome.meleeTriggered = true;
      audio.playMeleeSlash();

      camera.getWorldPosition(this._rayOrigin);
      camera.getWorldDirection(this._rayDir);
      const originTuple: Vec3Tuple = {
        x: this._rayOrigin.x,
        y: this._rayOrigin.y,
        z: this._rayOrigin.z,
      };
      const dirTuple: Vec3Tuple = {
        x: this._rayDir.x,
        y: this._rayDir.y,
        z: this._rayDir.z,
      };
      outcome.shotDir = dirTuple;

      const meleeRange = 2.85;
      const worldMeleeHit = physics.castWorldRay(originTuple, dirTuple, meleeRange);
      const effectiveMeleeRange = worldMeleeHit ? worldMeleeHit.distance : meleeRange;
      const bossHit = raycastBoss?.(originTuple, dirTuple, effectiveMeleeRange) ?? null;
      const enemyHit = raycastEnemies(originTuple, dirTuple, effectiveMeleeRange);
      const pvpMeleeHit =
        tacticalCallbacks?.raycastPvpTarget?.(originTuple, dirTuple, effectiveMeleeRange) ?? null;
      const destrHit = raycastDestructibles?.(originTuple, dirTuple, effectiveMeleeRange) ?? null;

      if (bossHit) {
        outcome.meleeHitBoss = true;
        vfx.spawnImpactBurst(bossHit.point, bossHit.normal, 'headshot');
      } else if (pvpMeleeHit && (!enemyHit || pvpMeleeHit.distance <= enemyHit.distance)) {
        outcome.pvpHits.push({
          targetId: pvpMeleeHit.targetId,
          distance: pvpMeleeHit.distance,
          isHeadshot: pvpMeleeHit.isHeadshot,
          isMelee: true,
        });
        vfx.spawnImpactBurst(pvpMeleeHit.point, pvpMeleeHit.normal, 'headshot');
      } else if (enemyHit) {
        outcome.meleeHitEnemyId = enemyHit.enemyId;
        vfx.spawnImpactBurst(enemyHit.point, enemyHit.normal, 'headshot');
      } else if (destrHit) {
        outcome.meleeHitDestructibleId = destrHit.id;
        vfx.spawnImpactBurst(destrHit.point, destrHit.normal, 'concrete');
      }
    }

    // 0b. Weapon Inspect [I]
    if (input.inspectJustPressed && !this.isReloading && !input.aimHeld && this.meleeTimer <= 0) {
      this.inspectTimer = 2.2;
      this.isInspecting = true;
    }
    if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
      if (this.inspectTimer <= 0 || input.fireHeld || input.aimHeld || this.isReloading) {
        this.inspectTimer = 0;
        this.isInspecting = false;
      }
    }

    // 1. Handle weapon slot switching (1/2/3 or scroll wheel when NOT cycling multi-zoom)
    const activeLevelsPre = this.getActiveZoomLevels();
    const canCycleZoomOnWheel = input.aimHeld && activeLevelsPre.length > 1;
    if (allowSlotSwitch && this.meleeTimer <= 0) {
      if (input.slotSwitchIndex !== null) {
        this.inspectTimer = 0;
        this.isInspecting = false;
        this.switchSlot(input.slotSwitchIndex, audio);
      } else if (input.wheelDelta !== 0 && !canCycleZoomOnWheel) {
        this.inspectTimer = 0;
        this.isInspecting = false;
        this.switchSlot(this.activeSlot + input.wheelDelta, audio);
      }
    }

    const def = this.getActiveDefinition();
    const slot = this.slots[this.activeSlot];
    const effectiveMagSize = this.getEffectiveMagSize(def);
    const zoomLevels = this.getActiveZoomLevels();
    if (this.zoomStepIndex >= zoomLevels.length) {
      this.zoomStepIndex = 0;
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.emptyClickCooldown = Math.max(0, this.emptyClickCooldown - dt);
    this.underbarrelCooldown = Math.max(0, this.underbarrelCooldown - dt);
    this.katanaSlashAnim = Math.max(0, this.katanaSlashAnim - dt);
    this.shieldBashAnim = Math.max(0, this.shieldBashAnim - dt);

    // 1b. Alt-Fire / Akimbo / Underbarrel 40mm Toggle [U]
    if (input.altFireToggleJustPressed && !this.isReloading && this.meleeTimer <= 0) {
      const altRes = this.toggleAltFire(audio);
      if (altRes.notice) outcome.altFireNotice = altRes.notice;
      if (altRes.underbarrelFired) outcome.underbarrelGrenadeFired = true;
    }

    // 1c. Homing Launcher Lock-On Scanner & Plasma Beam Heat Update
    if (def.specialMechanic === 'homing') {
      camera.getWorldPosition(this._rayOrigin);
      camera.getWorldDirection(this._rayDir);
      let bestId: string | null = null;
      let bestLabel = '';
      let bestDot = 0.935;
      for (const tgt of tacticalCallbacks?.lockTargets ?? []) {
        const dx = tgt.pos.x - this._rayOrigin.x;
        const dy = tgt.pos.y - this._rayOrigin.y;
        const dz = tgt.pos.z - this._rayOrigin.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 2.5 || dist > 95) continue;
        const dot = (dx * this._rayDir.x + dy * this._rayDir.y + dz * this._rayDir.z) / dist;
        if (dot > bestDot) {
          bestDot = dot;
          bestId = tgt.id;
          bestLabel = tgt.label;
        }
      }
      const prevLocked = this.missileLockState.locked;
      this.missileLockState = stepMissileLock(this.missileLockState, bestId, dt, 0.85);
      this.missileLockLabel = bestId
        ? bestLabel
        : this.missileLockState.progress > 0
          ? this.missileLockLabel
          : '';
      this.lockBeepTimer = Math.max(0, this.lockBeepTimer - dt);
      if (this.missileLockState.locked && !prevLocked) {
        audio.playMissileLock(true);
        this.lockBeepTimer = 0.55;
      } else if (bestId && this.lockBeepTimer <= 0) {
        audio.playMissileLock(this.missileLockState.locked);
        this.lockBeepTimer = this.missileLockState.locked ? 0.52 : 0.24;
      }
    } else if (this.missileLockState.progress > 0) {
      this.missileLockState = { targetId: null, progress: 0, locked: false };
      this.missileLockLabel = '';
    }

    if (def.specialMechanic === 'beam') {
      const wantsBeam =
        input.fireHeld && !this.isReloading && this.meleeTimer <= 0 && slot.ammoInMag > 0;
      this.beamHeatState = stepBeamHeat(this.beamHeatState, wantsBeam, dt);
    } else if (this.beamHeatState.heat > 0) {
      this.beamHeatState = stepBeamHeat(this.beamHeatState, false, dt);
    }

    // 2. Smooth ADS Zoom state + Multi-stage variable magnification cycling
    const akimboNow = this.isAkimboActive(def.id);
    this.isAiming = input.aimHeld && !this.isReloading && this.meleeTimer <= 0 && !akimboNow;
    if (this.isAiming !== this.wasAiming) {
      audio.playAdsToggle(this.isAiming);
      this.wasAiming = this.isAiming;
    }
    if (this.isAiming && zoomLevels.length > 1) {
      if (input.zoomCycleJustPressed) {
        this.zoomStepIndex = (this.zoomStepIndex + 1) % zoomLevels.length;
        audio.playZoomStep(this.zoomStepIndex);
      } else if (input.wheelDelta !== 0) {
        const dir = input.wheelDelta < 0 ? 1 : -1;
        const nextIdx = clamp(this.zoomStepIndex + dir, 0, zoomLevels.length - 1);
        if (nextIdx !== this.zoomStepIndex) {
          this.zoomStepIndex = nextIdx;
          audio.playZoomStep(this.zoomStepIndex);
        }
      }
    }
    this.adsFactor = damp(this.adsFactor, this.isAiming ? 1 : 0, 16, dt);

    // 3. Reloading
    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const needed = effectiveMagSize - slot.ammoInMag;
        const take = Math.min(needed, slot.reserveAmmo);
        slot.ammoInMag += take;
        slot.reserveAmmo -= take;
        this.isReloading = false;
        outcome.reloadJustCompleted = true;
        audio.playReloadEnd();
      }
    } else if (
      input.reloadJustPressed &&
      this.meleeTimer <= 0 &&
      def.specialMechanic !== 'shield' &&
      def.specialMechanic !== 'katana' &&
      slot.ammoInMag < effectiveMagSize
    ) {
      if (slot.reserveAmmo > 0) {
        this.inspectTimer = 0;
        this.isInspecting = false;
        this.startReload(def, audio);
        outcome.reloadJustStarted = true;
      } else if (slot.ammoInMag === 0) {
        outcome.outOfAmmoAttempted = true;
      }
    }

    // 4. Firing logic (auto, semi, burst + special mechanics)
    const activeFireMode = this.getEffectiveFireMode(def);
    const akimboMods = getAkimboModifiers(akimboNow);
    const overdriveRateMult =
      (player.overdriveTimer > 0 ? 1.22 : 1.0) *
      getOverclockRpmMultiplier(activeOc.tier) *
      akimboMods.rpmMult;
    const shotInterval = 60 / (def.rpm * overdriveRateMult);

    let wantsToShoot = false;
    if (!this.isReloading && this.meleeTimer <= 0) {
      if (def.specialMechanic === 'beam' && this.beamHeatState.overheated) {
        wantsToShoot = false;
      } else if (this.burstQueue > 0) {
        this.burstDelay -= dt;
        if (this.burstDelay <= 0) {
          wantsToShoot = true;
        }
      } else if (this.fireCooldown <= 0) {
        if (activeFireMode === 'auto' && input.fireHeld) {
          wantsToShoot = true;
        } else if (activeFireMode === 'semi' && input.fireJustPressed) {
          wantsToShoot = true;
        } else if (activeFireMode === 'burst' && (input.fireJustPressed || input.fireHeld)) {
          this.burstQueue = 3;
          this.burstDelay = 0;
          wantsToShoot = true;
        }
      }
    }

    if (wantsToShoot) {
      if (def.specialMechanic === 'shield' || def.specialMechanic === 'katana') {
        this.fireSpecialMeleeWeapon(
          def,
          player,
          camera,
          physics,
          audio,
          vfx,
          raycastEnemies,
          outcome,
          raycastDestructibles,
          raycastBoss,
          tacticalCallbacks,
        );
        this.fireCooldown = shotInterval;
      } else if (def.specialMechanic === 'homing') {
        if (slot.ammoInMag > 0) {
          slot.ammoInMag--;
          this.shotsFiredTotal++;
          outcome.fired = true;
          camera.getWorldPosition(this._rayOrigin);
          camera.getWorldDirection(this._rayDir);
          const originTuple: Vec3Tuple = {
            x: this._rayOrigin.x + this._rayDir.x * 0.65,
            y: this._rayOrigin.y + this._rayDir.y * 0.65 - 0.1,
            z: this._rayOrigin.z + this._rayDir.z * 0.65,
          };
          const dirTuple: Vec3Tuple = { x: this._rayDir.x, y: this._rayDir.y, z: this._rayDir.z };
          outcome.shotDir = dirTuple;
          outcome.homingMissileFired = {
            origin: originTuple,
            dir: dirTuple,
            targetId: this.missileLockState.locked ? this.missileLockState.targetId : null,
            damage: Math.round(
              def.damage * (player.quadDamageTimer > 0 ? 2 : 1) * this.gauntletDamageMult,
            ),
          };
          this.recoilKickZ = 0.088;
          this.recoilKickPitch = 0.16;
          player.addCameraRecoil(def.recoilPitch, 0);
          audio.playWeaponShot('shotgun', false);
          this.fireCooldown = shotInterval;
        } else if (slot.reserveAmmo > 0) {
          this.startReload(def, audio);
          outcome.reloadJustStarted = true;
        } else if (this.emptyClickCooldown <= 0) {
          this.emptyClickCooldown = 0.32;
          outcome.outOfAmmoAttempted = true;
          audio.playEmptyClick();
        }
      } else if (slot.ammoInMag > 0) {
        this.fireSingleShot(
          def,
          slot,
          player,
          camera,
          physics,
          audio,
          vfx,
          cameraMode,
          tpsMuzzleWorld,
          raycastEnemies,
          explosiveBarrels,
          outcome,
          raycastDestructibles,
          raycastBoss,
          raycastFloodlights,
          tacticalCallbacks,
        );
        if (activeFireMode === 'burst') {
          this.burstQueue = Math.max(0, this.burstQueue - 1);
          if (this.burstQueue > 0) {
            this.burstDelay = 0.075;
          } else {
            this.fireCooldown = shotInterval * 2.2;
          }
        } else {
          this.fireCooldown = shotInterval;
        }
      } else if (slot.reserveAmmo > 0) {
        this.burstQueue = 0;
        this.startReload(def, audio);
        outcome.reloadJustStarted = true;
      } else if (this.emptyClickCooldown <= 0) {
        this.burstQueue = 0;
        this.emptyClickCooldown = 0.32;
        outcome.outOfAmmoAttempted = true;
        audio.playEmptyClick();
      }
    }

    // 5. Crosshair spread & viewmodel positioning / ADS centering / Melee knife / Inspect / TPS hiding
    const moveSpread =
      (player.horizontalSpeed * 1.45 + (player.grounded ? 0 : 10)) * (1 - this.adsFactor * 0.72);
    const baseSpread =
      (def.category === 'shotgun' ? 24 : def.category === 'sniper' ? 14 : 9) *
      (1 - this.adsFactor * 0.62) *
      (def.laserSight ? 0.7 : 1.0);
    const targetSpread = clamp(baseSpread + moveSpread + this.recoilKickZ * 240, 4, 46);
    this.crosshairSpread = damp(this.crosshairSpread, targetSpread, 14, dt);

    this.recoilKickZ = damp(this.recoilKickZ, 0, 18, dt);
    this.recoilKickPitch = damp(this.recoilKickPitch, 0, 15, dt);
    this.recoilKickRoll = damp(this.recoilKickRoll, 0, 14, dt);
    this.equipDrop = damp(this.equipDrop, 0, 12, dt);
    if (this.cycleAnimTimer > 0) {
      this.cycleAnimTimer = Math.max(0, this.cycleAnimTimer - dt);
      if (this.cycleAnimTimer <= 0) this.cycleAnimType = 'none';
    }

    // Track jump launch & touchdown weapon inertia
    if (!this.prevGrounded && player.grounded) {
      this.landingDip = 0.048;
    }
    this.prevGrounded = player.grounded;
    this.landingDip = damp(this.landingDip, 0, 13, dt);
    const targetAirBob = player.grounded ? 0 : clamp(-player.velocity.y * 0.0055, -0.055, 0.06);
    this.airBobOffset = damp(this.airBobOffset, targetAirBob, 11, dt);

    // Animate 3D Combat Knife diagonal slash
    if (this.meleeTimer > 0 && cameraMode === 'fps') {
      this.knifeGroup.visible = true;
      const p = 1 - this.meleeTimer / 0.36;
      const arc = Math.sin(p * Math.PI);
      this.knifeGroup.position.set(0.32 - p * 0.64, -0.16 + arc * 0.12, -0.42 - arc * 0.16);
      this.knifeGroup.rotation.set(-0.35 + arc * 0.4, 0.55 - p * 1.45, -0.85 + p * 0.65);
    } else {
      this.knifeGroup.visible = false;
    }

    const hasFullScopeOverlay = isFullOpticalScope(def.scopeType, this.zoomStepIndex);
    const hideViewmodel =
      forceHideViewmodel || cameraMode === 'tps' || (hasFullScopeOverlay && this.adsFactor > 0.72);
    this.viewmodelRoot.visible = !hideViewmodel;

    if (!hideViewmodel) {
      const sprintTilt = player.isSprinting ? 1 : 0;
      const slideTilt = player.isSliding ? 1 : 0;
      const meleeDip =
        this.meleeTimer > 0 ? Math.sin((this.meleeTimer / 0.36) * Math.PI) * 0.28 : 0;

      // Multi-phase tactical reload choreography (cant -> mag drop -> mag slam -> bolt rack)
      let reloadX = 0;
      let reloadY = 0;
      let reloadZ = 0;
      let reloadPitch = 0;
      let reloadRoll = 0;
      if (this.isReloading) {
        const p = this.getReloadProgress();
        if (p < 0.22) {
          const k = p / 0.22;
          reloadRoll = 0.58 * k;
          reloadPitch = 0.14 * k;
          reloadY = -0.04 * k;
        } else if (p < 0.54) {
          const k = (p - 0.22) / 0.32;
          const dip = Math.sin(k * Math.PI);
          reloadRoll = 0.58 + 0.12 * dip;
          reloadPitch = 0.14 - 0.36 * dip;
          reloadY = -0.04 - 0.13 * dip;
          reloadX = -0.03 * dip;
        } else if (p < 0.78) {
          const k = (p - 0.54) / 0.24;
          const slam = Math.sin(k * Math.PI);
          reloadRoll = 0.58 * (1 - k * 0.45);
          reloadPitch = 0.14 + 0.16 * slam;
          reloadY = -0.04 + 0.045 * slam;
          reloadZ = 0.025 * slam;
        } else {
          const k = (p - 0.78) / 0.22;
          const rack = Math.sin(k * Math.PI);
          reloadRoll = 0.32 * (1 - k) - 0.12 * rack;
          reloadPitch = 0.08 * (1 - k) + 0.1 * rack;
          reloadY = -0.02 * (1 - k);
          reloadZ = 0.055 * rack;
        }
      }

      // Class-specific post-shot mechanical cycle (Shotgun pump vs Sniper bolt-action)
      let cycleY = 0;
      let cycleZ = 0;
      let cyclePitch = 0;
      let cycleRoll = 0;
      if (this.cycleAnimTimer > 0 && !this.isReloading) {
        const cp = 1 - this.cycleAnimTimer / Math.max(0.01, this.cycleAnimDuration);
        const env = Math.sin(cp * Math.PI);
        if (this.cycleAnimType === 'pump') {
          cycleY = -0.022 * env;
          cycleZ = 0.042 * Math.sin(cp * Math.PI * 1.4);
          cyclePitch = 0.16 * env;
          cycleRoll = 0.24 * env;
        } else if (this.cycleAnimType === 'bolt') {
          cycleY = 0.018 * env;
          cycleZ = 0.048 * env;
          cyclePitch = 0.12 * env;
          cycleRoll = -0.36 * env;
        }
      }

      const walkFreq = player.isSprinting ? 0.0145 : 0.0105;
      const walkAmp = player.isSprinting ? 0.012 : 0.0085;
      const walkBob =
        player.grounded && player.horizontalSpeed > 0.5 && !player.isSliding
          ? Math.sin(performance.now() * walkFreq) * walkAmp * (1 - this.adsFactor * 0.82)
          : 0;

      const hipX = def.category === 'pistol' ? 0.21 : 0.24;
      const hipY = def.category === 'lmg' ? -0.24 : -0.22;
      const hipZ = def.category === 'pistol' ? -0.4 : -0.44;
      const adsPose = computeAdsViewmodelPose(def.category, def.scopeType, this.zoomStepIndex);

      const baseX = hipX + (adsPose.x - hipX) * this.adsFactor;
      const baseY = hipY + (adsPose.y - hipY) * this.adsFactor;
      const baseZ = hipZ + (adsPose.z - hipZ) * this.adsFactor;

      // Weapon Inspect showcase pose
      let inspectOffsetX = 0;
      let inspectOffsetY = 0;
      let inspectRotY = 0;
      let inspectRotZ = 0;
      if (this.inspectTimer > 0) {
        const t = 1 - this.inspectTimer / 2.2;
        const env = Math.sin(t * Math.PI);
        inspectOffsetX = -0.11 * env;
        inspectOffsetY = 0.055 * env;
        inspectRotY = 0.72 * Math.sin(t * Math.PI * 1.15);
        inspectRotZ = 0.42 * env;
      }

      // Special weapon animations (Katana cleave arc / Riot Shield bash lunge)
      let specialX = 0;
      let specialY = 0;
      let specialZ = 0;
      let specialPitch = 0;
      let specialYaw = 0;
      let specialRoll = 0;
      if (this.katanaSlashAnim > 0) {
        const kp = 1 - this.katanaSlashAnim / 0.34;
        const arc = Math.sin(kp * Math.PI);
        specialX = -0.34 * arc;
        specialY = 0.08 * arc;
        specialZ = -0.22 * arc;
        specialYaw = -1.35 * arc;
        specialRoll = 0.95 * arc;
      } else if (this.shieldBashAnim > 0) {
        const sp = 1 - this.shieldBashAnim / 0.36;
        const thrust = Math.sin(sp * Math.PI);
        specialZ = -0.24 * thrust;
        specialPitch = 0.14 * thrust;
        specialRoll = -0.18 * thrust;
      } else if (def.specialMechanic === 'shield' && this.adsFactor > 0.05) {
        // Center Riot Shield tightly in front of viewport when bracing
        specialX = -0.18 * this.adsFactor;
        specialY = 0.07 * this.adsFactor;
        specialZ = 0.08 * this.adsFactor;
      }

      this.viewmodelRoot.position.set(
        baseX + player.swayX + walkBob * 0.65 + reloadX + inspectOffsetX + specialX,
        baseY +
          player.swayY +
          reloadY +
          cycleY +
          this.airBobOffset -
          this.landingDip -
          meleeDip -
          this.equipDrop +
          Math.abs(walkBob) +
          inspectOffsetY +
          specialY,
        baseZ + this.recoilKickZ + reloadZ + cycleZ + specialZ,
      );
      this.viewmodelRoot.rotation.set(
        this.recoilKickPitch +
          reloadPitch +
          cyclePitch +
          adsPose.pitch * this.adsFactor -
          sprintTilt * 0.22 -
          this.equipDrop * 1.2 +
          specialPitch,
        sprintTilt * 0.28 * (1 - this.adsFactor) + player.swayX * 1.3 + inspectRotY + specialYaw,
        this.recoilKickRoll +
          reloadRoll +
          cycleRoll +
          adsPose.roll * this.adsFactor -
          sprintTilt * 0.16 * (1 - this.adsFactor) -
          slideTilt * 0.28 +
          inspectRotZ +
          specialRoll,
      );
    }

    return outcome;
  }

  private startReload(def: WeaponDefinition, audio: AudioEngine): void {
    this.isReloading = true;
    const perkMult = this.operator.reloadMult * (this.sleightOfHand ? 1.22 : 1.0);
    this.reloadDuration = Math.max(0.65, def.reloadTime / perkMult);
    this.reloadTimer = this.reloadDuration;
    this.burstQueue = 0;
    audio.playReloadStart();
  }

  private fireSpecialMeleeWeapon(
    def: WeaponDefinition,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    audio: AudioEngine,
    vfx: VfxManager,
    raycastEnemies: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => EnemyHitCheckResult | null,
    outcome: ShotOutcome,
    raycastDestructibles?: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => DestructibleRayHit | null,
    raycastBoss?: (origin: Vec3Tuple, dir: Vec3Tuple, maxDist: number) => BossHitResult | null,
    tacticalCallbacks?: TacticalWeaponCallbacks,
  ): void {
    outcome.fired = true;
    this.shotsFiredTotal++;

    camera.getWorldPosition(this._rayOrigin);
    camera.getWorldDirection(this._rayDir);
    const originTuple: Vec3Tuple = {
      x: this._rayOrigin.x,
      y: this._rayOrigin.y,
      z: this._rayOrigin.z,
    };
    const dirTuple: Vec3Tuple = { x: this._rayDir.x, y: this._rayDir.y, z: this._rayDir.z };
    outcome.shotDir = dirTuple;

    const isKatana = def.specialMechanic === 'katana';
    if (isKatana) {
      this.katanaSlashAnim = 0.34;
      player.applyForwardLunge(7.4);
      audio.playMeleeSlash();
    } else {
      this.shieldBashAnim = 0.36;
      player.applyForwardLunge(3.6);
      audio.playShieldBlock();
    }

    const range = isKatana ? 5.5 : 4.6;
    const worldHit = physics.castWorldRay(originTuple, dirTuple, range);
    const effRange = worldHit ? worldHit.distance : range;
    const quadMult = (player.quadDamageTimer > 0 ? 2.0 : 1.0) * this.gauntletDamageMult;
    const dmg = Math.round(def.damage * quadMult);

    const bossHit = raycastBoss?.(originTuple, dirTuple, effRange) ?? null;
    const enemyHit = raycastEnemies(originTuple, dirTuple, effRange);
    const pvpHit = tacticalCallbacks?.raycastPvpTarget?.(originTuple, dirTuple, effRange) ?? null;
    const genHit = tacticalCallbacks?.raycastGenerators?.(originTuple, dirTuple, effRange) ?? null;
    const destrHit = raycastDestructibles?.(originTuple, dirTuple, effRange) ?? null;

    if (bossHit) {
      this.shotsHitTotal++;
      outcome.hitBossDamage = dmg;
      outcome.hitBossHeadshot = isKatana;
      vfx.spawnImpactBurst(bossHit.point, bossHit.normal, 'headshot', 'energy');
    } else if (pvpHit && (!enemyHit || pvpHit.distance <= enemyHit.distance)) {
      this.shotsHitTotal++;
      outcome.pvpHits.push({
        targetId: pvpHit.targetId,
        distance: pvpHit.distance,
        isHeadshot: pvpHit.isHeadshot,
        isMelee: false,
      });
      outcome.lastShotEndPoint = pvpHit.point;
      vfx.spawnImpactBurst(
        pvpHit.point,
        pvpHit.normal,
        'headshot',
        isKatana ? 'energy' : 'standard',
      );
    } else if (enemyHit) {
      this.shotsHitTotal++;
      outcome.hitEnemyId = enemyHit.enemyId;
      outcome.hitIsHeadshot = isKatana;
      outcome.damageDealt = dmg;
      if (!isKatana) {
        outcome.shieldBashEnemyId = enemyHit.enemyId;
        outcome.shieldBashDir = dirTuple;
      }
      vfx.spawnImpactBurst(
        enemyHit.point,
        enemyHit.normal,
        'headshot',
        isKatana ? 'energy' : 'standard',
      );
    } else if (genHit) {
      this.shotsHitTotal++;
      outcome.hitGeneratorId = genHit.id;
      outcome.hitGeneratorDamage = dmg;
      vfx.spawnImpactBurst(genHit.point, { x: 0, y: 1, z: 0 }, 'headshot', 'energy');
    } else if (destrHit) {
      outcome.hitDestructibleId = destrHit.id;
      outcome.hitDestructibleDamage = dmg * 1.4;
      vfx.spawnImpactBurst(destrHit.point, destrHit.normal, 'concrete');
    }
  }

  private fireSingleShot(
    def: WeaponDefinition,
    slot: SlotAmmoState,
    player: PlayerController,
    camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    audio: AudioEngine,
    vfx: VfxManager,
    cameraMode: CameraMode,
    tpsMuzzleWorld: THREE.Vector3 | null,
    raycastEnemies: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => EnemyHitCheckResult | null,
    explosiveBarrels: ExplosiveBarrelEntity[],
    outcome: ShotOutcome,
    raycastDestructibles?: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => DestructibleRayHit | null,
    raycastBoss?: (origin: Vec3Tuple, dir: Vec3Tuple, maxDist: number) => BossHitResult | null,
    raycastFloodlights?: (
      origin: Vec3Tuple,
      dir: Vec3Tuple,
      maxDist: number,
    ) => { id: string; point: Vec3Tuple; distance: number } | null,
    tacticalCallbacks?: TacticalWeaponCallbacks,
  ): void {
    slot.ammoInMag--;
    this.shotsFiredTotal++;
    outcome.fired = true;
    outcome.isSuppressedShot = Boolean(def.suppressed);

    if (def.specialMechanic === 'beam') {
      audio.playBeamShot();
    } else {
      audio.playWeaponShot(def.category, Boolean(def.suppressed));
    }

    const weaponStyle = def.specialMechanic === 'beam' ? 'energy' : getWeaponVfxStyle(def);

    // Recoil kick & class-distinct mechanical animations
    const recoilScale = (1 - this.adsFactor * 0.35) * (player.isCrouching ? 0.78 : 1.0);
    const pitchKick = def.recoilPitch * recoilScale;
    const yawKick = (Math.random() - 0.5) * 2 * def.recoilYaw * recoilScale;
    player.addCameraRecoil(pitchKick, yawKick);

    const pitchMult =
      def.category === 'pistol'
        ? 3.2
        : def.category === 'shotgun' || def.category === 'sniper'
          ? 2.85
          : 2.35;
    this.recoilKickZ = clamp(
      this.recoilKickZ +
        Math.min(0.075, def.recoilPitch * (def.category === 'shotgun' ? 2.1 : 1.5)),
      0,
      0.095,
    );
    this.recoilKickPitch = clamp(
      this.recoilKickPitch + Math.min(0.18, def.recoilPitch * pitchMult),
      0,
      0.22,
    );
    const rollAmp = def.category === 'lmg' ? 0.085 : def.category === 'smg' ? 0.055 : 0.032;
    this.recoilKickRoll = clamp(
      this.recoilKickRoll + (Math.random() - 0.5) * 2 * rollAmp,
      -0.14,
      0.14,
    );

    if (def.id === 'm870_breacher' || def.id === 'spas12_tactical' || def.id === 'db_devastator') {
      this.cycleAnimType = 'pump';
      this.cycleAnimDuration = def.id === 'm870_breacher' ? 0.44 : 0.26;
      this.cycleAnimTimer = this.cycleAnimDuration;
    } else if (def.id === 'm24_recon' || def.id === 'awm_titan' || def.id === 'gauss_rail') {
      this.cycleAnimType = 'bolt';
      this.cycleAnimDuration = 0.58;
      this.cycleAnimTimer = this.cycleAnimDuration;
    }

    // Muzzle flash & brass ejection (FPS viewmodel)
    if (this.builtModel) {
      if (cameraMode === 'fps' && this.viewmodelRoot.visible) {
        this.builtModel.muzzleFlash.visible = true;
        this.builtModel.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
        this.builtModel.muzzleLight.intensity =
          weaponStyle === 'suppressed'
            ? 1.2
            : weaponStyle === 'shotgun' || weaponStyle === 'energy'
              ? 6.2
              : weaponStyle === 'sniper'
                ? 5.6
                : 4.2;
        this.muzzleFlashTimer =
          weaponStyle === 'energy' || weaponStyle === 'shotgun'
            ? 0.068
            : weaponStyle === 'suppressed'
              ? 0.032
              : 0.048;
      }
      this.builtModel.muzzleAnchor.getWorldPosition(this._muzzleWorld);
      if (cameraMode === 'fps' && weaponStyle !== 'energy') {
        this.ejectBrassShell(camera, def.category);
      }
    }

    const tracerStart = cameraMode === 'tps' && tpsMuzzleWorld ? tpsMuzzleWorld : this._muzzleWorld;

    camera.getWorldPosition(this._rayOrigin);
    camera.getWorldDirection(this._rayDir);
    this._right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(camera.quaternion);

    const akimboSpreadMult = getAkimboModifiers(this.isAkimboActive(def.id)).spreadMult;
    const spreadBase =
      (def.spreadHip + (def.spreadAds - def.spreadHip) * this.adsFactor) * akimboSpreadMult;
    const moveBonus =
      (player.grounded ? player.horizontalSpeed * 0.0014 : 0.016) * (1 - this.adsFactor * 0.65);
    const spreadRad = spreadBase + moveBonus;

    let anyEnemyHit = false;
    const totalPellets = Math.max(1, def.pellets);

    for (let p = 0; p < totalPellets; p++) {
      const rx = (Math.random() - 0.5) * 2 * spreadRad;
      const ry = (Math.random() - 0.5) * 2 * spreadRad;
      const dirVec = this._rayDir
        .clone()
        .addScaledVector(this._right, rx)
        .addScaledVector(this._up, ry)
        .normalize();

      const originTuple: Vec3Tuple = {
        x: this._rayOrigin.x,
        y: this._rayOrigin.y,
        z: this._rayOrigin.z,
      };
      const dirTuple: Vec3Tuple = { x: dirVec.x, y: dirVec.y, z: dirVec.z };
      outcome.shotDir = dirTuple;

      const maxRange = def.falloffEnd + 45;
      const worldHit = physics.castWorldRay(originTuple, dirTuple, maxRange);
      let closestDist = worldHit ? worldHit.distance : maxRange;

      // Check explosive barrels
      let barrelHit: { id: string; dist: number; point: Vec3Tuple } | null = null;
      for (const b of explosiveBarrels) {
        if (b.exploded) continue;
        const bd = rayIntersectsAABB(
          originTuple.x,
          originTuple.y,
          originTuple.z,
          dirTuple.x,
          dirTuple.y,
          dirTuple.z,
          b.position.x - 0.42,
          b.position.y,
          b.position.z - 0.42,
          b.position.x + 0.42,
          b.position.y + 1.15,
          b.position.z + 0.42,
          closestDist,
        );
        if (bd >= 0 && bd < closestDist) {
          closestDist = bd;
          barrelHit = {
            id: b.id,
            dist: bd,
            point: {
              x: originTuple.x + dirTuple.x * bd,
              y: originTuple.y + dirTuple.y * bd,
              z: originTuple.z + dirTuple.z * bd,
            },
          };
        }
      }

      // Check destructibles, shootable floodlights, Raid Shield Generators, Boss, PvP targets & regular enemies
      const destrHit = raycastDestructibles?.(originTuple, dirTuple, closestDist + 0.12) ?? null;
      const entityLimitDist = destrHit ? Math.min(closestDist, destrHit.distance) : closestDist;
      const floodlightHit = raycastFloodlights?.(originTuple, dirTuple, entityLimitDist) ?? null;
      const generatorHit =
        tacticalCallbacks?.raycastGenerators?.(originTuple, dirTuple, entityLimitDist) ?? null;
      const bossHit = raycastBoss?.(originTuple, dirTuple, entityLimitDist) ?? null;
      const enemyHit = raycastEnemies(originTuple, dirTuple, entityLimitDist);
      const rawPvpHit =
        tacticalCallbacks?.raycastPvpTarget?.(originTuple, dirTuple, entityLimitDist) ?? null;
      // In TPS mode, prevent hitting targets standing behind the player's torso between camera and player
      const pvpHit =
        rawPvpHit &&
        (cameraMode !== 'tps' ||
          (rawPvpHit.point.x - player.position.x) * dirTuple.x +
            (rawPvpHit.point.z - player.position.z) * dirTuple.z >=
            -0.35)
          ? rawPvpHit
          : null;

      const ocState = this.getActiveOverclockState();
      const baseQuadMult =
        (player.quadDamageTimer > 0 ? 2.0 : 1.0) *
        this.gauntletDamageMult *
        getOverclockDamageMultiplier(ocState.tier);
      const effHsMult = this.operator.headshotBonusMult * this.gauntletHeadshotMult;

      const evalAmp = (pt: Vec3Tuple): number => {
        if (!tacticalCallbacks?.evaluateAWallAmp) return 1.0;
        const amp = tacticalCallbacks.evaluateAWallAmp(originTuple, pt);
        if (amp.amped) outcome.shotAmpedByAWall = true;
        return amp.mult;
      };

      let endPoint: THREE.Vector3;
      if (bossHit && (!enemyHit || bossHit.distance <= enemyHit.distance)) {
        endPoint = new THREE.Vector3(bossHit.point.x, bossHit.point.y, bossHit.point.z);
        const quadMult = baseQuadMult * evalAmp(bossHit.point);
        const dmg = Math.round(
          computeDamageWithFalloff(def, bossHit.distance, bossHit.isHeadshot, effHsMult) * quadMult,
        );
        if (!anyEnemyHit) {
          anyEnemyHit = true;
          this.shotsHitTotal++;
        }
        outcome.hitBossDamage += dmg;
        outcome.hitBossHeadshot = outcome.hitBossHeadshot || bossHit.isHeadshot;
        if (bossHit.plateId) {
          outcome.hitBossPlateId = bossHit.plateId;
        }
        vfx.spawnImpactBurst(
          bossHit.point,
          bossHit.normal,
          bossHit.isHeadshot ? 'headshot' : 'enemy',
          weaponStyle,
        );
      } else if (
        pvpHit &&
        (!enemyHit || pvpHit.distance <= enemyHit.distance) &&
        (!destrHit || pvpHit.distance <= destrHit.distance)
      ) {
        endPoint = new THREE.Vector3(pvpHit.point.x, pvpHit.point.y, pvpHit.point.z);
        if (!anyEnemyHit) {
          anyEnemyHit = true;
          this.shotsHitTotal++;
        }
        outcome.pvpHits.push({
          targetId: pvpHit.targetId,
          distance: pvpHit.distance,
          isHeadshot: pvpHit.isHeadshot,
          isMelee: false,
        });
        vfx.spawnImpactBurst(
          pvpHit.point,
          pvpHit.normal,
          pvpHit.isHeadshot ? 'headshot' : 'enemy',
          weaponStyle,
        );
      } else if (enemyHit && enemyHit.distance <= closestDist) {
        endPoint = new THREE.Vector3(enemyHit.point.x, enemyHit.point.y, enemyHit.point.z);
        const quadMult = baseQuadMult * evalAmp(enemyHit.point);
        const dmg = Math.round(
          computeDamageWithFalloff(def, enemyHit.distance, enemyHit.isHeadshot, effHsMult) *
            quadMult,
        );
        if (!anyEnemyHit) {
          anyEnemyHit = true;
          this.shotsHitTotal++;
        }
        outcome.hitEnemyId = enemyHit.enemyId;
        outcome.hitIsHeadshot = outcome.hitIsHeadshot || enemyHit.isHeadshot;
        outcome.damageDealt += dmg;

        vfx.spawnImpactBurst(
          enemyHit.point,
          enemyHit.normal,
          enemyHit.isHeadshot ? 'headshot' : 'enemy',
          weaponStyle,
        );
      } else if (generatorHit && generatorHit.distance <= closestDist) {
        endPoint = new THREE.Vector3(
          generatorHit.point.x,
          generatorHit.point.y,
          generatorHit.point.z,
        );
        const quadMult = baseQuadMult * evalAmp(generatorHit.point);
        if (!anyEnemyHit) {
          anyEnemyHit = true;
          this.shotsHitTotal++;
        }
        outcome.hitGeneratorId = generatorHit.id;
        outcome.hitGeneratorDamage += Math.round(def.damage * quadMult);
        vfx.spawnImpactBurst(generatorHit.point, { x: 0, y: 1, z: 0 }, 'headshot', 'energy');
      } else if (floodlightHit && floodlightHit.distance <= closestDist) {
        endPoint = new THREE.Vector3(
          floodlightHit.point.x,
          floodlightHit.point.y,
          floodlightHit.point.z,
        );
        outcome.hitFloodlightId = floodlightHit.id;
        vfx.spawnImpactBurst(floodlightHit.point, { x: 0, y: -1, z: 0 }, 'headshot', weaponStyle);
      } else if (barrelHit) {
        endPoint = new THREE.Vector3(barrelHit.point.x, barrelHit.point.y, barrelHit.point.z);
        outcome.hitBarrelId = barrelHit.id;
        vfx.spawnImpactBurst(barrelHit.point, { x: 0, y: 1, z: 0 }, 'headshot', weaponStyle);
      } else if (destrHit) {
        endPoint = new THREE.Vector3(destrHit.point.x, destrHit.point.y, destrHit.point.z);
        const quadMult = baseQuadMult * evalAmp(destrHit.point);
        outcome.hitDestructibleId = destrHit.id;
        outcome.hitDestructibleDamage += Math.round(def.damage * quadMult);
        vfx.spawnImpactBurst(destrHit.point, destrHit.normal, 'concrete', weaponStyle);

        // Allow bullet penetration straight through thin glass/crates into enemies, PvP targets, or boss
        const penStart: Vec3Tuple = {
          x: destrHit.point.x + dirTuple.x * 1.45,
          y: destrHit.point.y + dirTuple.y * 1.45,
          z: destrHit.point.z + dirTuple.z * 1.45,
        };
        const behindEnemy = raycastEnemies(penStart, dirTuple, 38);
        const behindPvp = tacticalCallbacks?.raycastPvpTarget?.(penStart, dirTuple, 38) ?? null;
        const behindBoss = raycastBoss?.(penStart, dirTuple, 38) ?? null;
        if (behindPvp && (!behindEnemy || behindPvp.distance <= behindEnemy.distance)) {
          if (!anyEnemyHit) {
            anyEnemyHit = true;
            this.shotsHitTotal++;
          }
          outcome.pvpHits.push({
            targetId: behindPvp.targetId,
            distance: destrHit.distance + 1.45 + behindPvp.distance,
            isHeadshot: behindPvp.isHeadshot,
            isMelee: false,
          });
          outcome.penetratedCover = true;
          vfx.spawnImpactBurst(behindPvp.point, behindPvp.normal, 'enemy', weaponStyle);
        } else if (behindBoss && (!behindEnemy || behindBoss.distance <= behindEnemy.distance)) {
          const rawDmg = computeDamageWithFalloff(
            def,
            destrHit.distance + 1.45 + behindBoss.distance,
            behindBoss.isHeadshot,
            effHsMult,
          );
          const penDmg = Math.round(
            computePenetrationDamage(rawDmg, def.penetrationPower ?? 0.65) * quadMult,
          );
          if (!anyEnemyHit) {
            anyEnemyHit = true;
            this.shotsHitTotal++;
          }
          outcome.hitBossDamage += penDmg;
          outcome.hitBossHeadshot = outcome.hitBossHeadshot || behindBoss.isHeadshot;
          if (behindBoss.plateId) outcome.hitBossPlateId = behindBoss.plateId;
          outcome.penetratedCover = true;
          vfx.spawnImpactBurst(behindBoss.point, behindBoss.normal, 'enemy', weaponStyle);
        } else if (behindEnemy) {
          const rawDmg = computeDamageWithFalloff(
            def,
            destrHit.distance + behindEnemy.distance,
            behindEnemy.isHeadshot,
            this.operator.headshotBonusMult,
          );
          const penDmg = Math.round(
            computePenetrationDamage(rawDmg, def.penetrationPower ?? 0.65) * quadMult,
          );
          if (!anyEnemyHit) {
            anyEnemyHit = true;
            this.shotsHitTotal++;
          }
          outcome.hitEnemyId = behindEnemy.enemyId;
          outcome.hitIsHeadshot = outcome.hitIsHeadshot || behindEnemy.isHeadshot;
          outcome.damageDealt += penDmg;
          outcome.penetratedCover = true;
          vfx.spawnImpactBurst(behindEnemy.point, behindEnemy.normal, 'enemy', weaponStyle);
        }
      } else if (worldHit) {
        endPoint = new THREE.Vector3(worldHit.point.x, worldHit.point.y, worldHit.point.z);
        const quadMult = baseQuadMult * evalAmp(worldHit.point);
        if (p < 3) {
          vfx.spawnImpactBurst(worldHit.point, worldHit.normal, 'concrete', weaponStyle);
          if (p === 0) {
            vfx.spawnSurfaceDecal(worldHit.point, worldHit.normal, 'bullet');
          }
        }

        // Bullet Penetration through thin concrete/metal cover (<= 1.45m thick)
        const penPower = def.penetrationPower ?? 0.6;
        if (
          (worldHit.tag === 'cover' || worldHit.tag === 'destructible') &&
          (worldHit.boxThickness ?? 99) <= 1.45 &&
          penPower > 0.2
        ) {
          const skip = (worldHit.boxThickness ?? 0.85) + 0.18;
          const exitOrigin: Vec3Tuple = {
            x: worldHit.point.x + dirTuple.x * skip,
            y: worldHit.point.y + dirTuple.y * skip,
            z: worldHit.point.z + dirTuple.z * skip,
          };
          const penEnemy = raycastEnemies(exitOrigin, dirTuple, 35);
          const penPvp = tacticalCallbacks?.raycastPvpTarget?.(exitOrigin, dirTuple, 35) ?? null;
          if (penPvp && (!penEnemy || penPvp.distance <= penEnemy.distance)) {
            if (!anyEnemyHit) {
              anyEnemyHit = true;
              this.shotsHitTotal++;
            }
            outcome.pvpHits.push({
              targetId: penPvp.targetId,
              distance: worldHit.distance + skip + penPvp.distance,
              isHeadshot: penPvp.isHeadshot,
              isMelee: false,
            });
            outcome.penetratedCover = true;
            vfx.spawnImpactBurst(penPvp.point, penPvp.normal, 'enemy', weaponStyle);
          } else if (penEnemy) {
            const rawDmg = computeDamageWithFalloff(
              def,
              worldHit.distance + skip + penEnemy.distance,
              penEnemy.isHeadshot,
              this.operator.headshotBonusMult,
            );
            const penDmg = Math.round(computePenetrationDamage(rawDmg, penPower) * quadMult);
            if (!anyEnemyHit) {
              anyEnemyHit = true;
              this.shotsHitTotal++;
            }
            outcome.hitEnemyId = penEnemy.enemyId;
            outcome.hitIsHeadshot = outcome.hitIsHeadshot || penEnemy.isHeadshot;
            outcome.damageDealt += penDmg;
            outcome.penetratedCover = true;
            vfx.spawnImpactBurst(penEnemy.point, penEnemy.normal, 'enemy', weaponStyle);
          }
        }
      } else {
        endPoint = this._rayOrigin.clone().addScaledVector(dirVec, 95);
        evalAmp({ x: endPoint.x, y: endPoint.y, z: endPoint.z });
      }
      if (p === 0) {
        outcome.lastShotEndPoint = { x: endPoint.x, y: endPoint.y, z: endPoint.z };
      }

      // Spawn class-distinct tracer & vapor/energy beam trails
      const maxPelletTracers = weaponStyle === 'shotgun' ? 6 : 3;
      if (p < maxPelletTracers) {
        const ocTint =
          ocState.element === 'incendiary'
            ? 0xf97316
            : ocState.element === 'cryo'
              ? 0x38bdf8
              : ocState.element === 'shock'
                ? 0xa855f7
                : null;
        const tracerColor =
          ocTint !== null
            ? ocTint
            : player.quadDamageTimer > 0
              ? 0xfb923c
              : weaponStyle === 'energy'
                ? 0x38bdf8
                : weaponStyle === 'shotgun'
                  ? 0xff8c2b
                  : weaponStyle === 'sniper'
                    ? 0xfff0b3
                    : weaponStyle === 'lmg'
                      ? 0xffa62b
                      : weaponStyle === 'suppressed'
                        ? 0x94a3b8
                        : def.visual.accentColor;

        const widthScale =
          weaponStyle === 'energy'
            ? 2.4
            : weaponStyle === 'sniper'
              ? 1.85
              : weaponStyle === 'lmg'
                ? 1.55
                : weaponStyle === 'shotgun'
                  ? 1.3
                  : weaponStyle === 'suppressed'
                    ? 0.55
                    : 1.0;

        const maxLife =
          weaponStyle === 'energy' || weaponStyle === 'sniper'
            ? 0.13
            : weaponStyle === 'suppressed'
              ? 0.05
              : 0.075;

        this.spawnTracer(
          tracerStart,
          endPoint,
          outcome.shotAmpedByAWall ? 0x38bdf8 : tracerColor,
          outcome.shotAmpedByAWall ? widthScale * 1.45 : widthScale,
          maxLife,
        );
        if (p === 0 && def.specialMechanic === 'beam') {
          vfx.spawnPlasmaBeamPulse(
            { x: tracerStart.x, y: tracerStart.y, z: tracerStart.z },
            { x: endPoint.x, y: endPoint.y, z: endPoint.z },
            0x22d3ee,
          );
        } else if (p === 0 && (weaponStyle === 'energy' || weaponStyle === 'sniper')) {
          vfx.spawnRailTrail(
            { x: tracerStart.x, y: tracerStart.y, z: tracerStart.z },
            { x: endPoint.x, y: endPoint.y, z: endPoint.z },
            weaponStyle === 'energy' ? 0x38bdf8 : 0xffe4b5,
            def.id === 'gauss_rail' ? 0.055 : weaponStyle === 'energy' ? 0.036 : 0.026,
          );
        }
      }
    }
  }

  private spawnTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex: number,
    widthScale = 1.0,
    maxLife = 0.075,
  ): void {
    const length = start.distanceTo(end);
    if (length < 0.2) return;
    const tracer = this.tracerPool.acquire();
    this._mid.addVectors(start, end).multiplyScalar(0.5);
    const dir = end.clone().sub(start).normalize();
    tracer.mesh.position.copy(this._mid);
    tracer.mesh.scale.set(widthScale, Math.min(length, 110), widthScale);
    tracer.mesh.quaternion.setFromUnitVectors(this._yAxis, dir);
    tracer.material.color.setHex(colorHex || 0xffd27a);
    tracer.material.opacity = 0.88;
    tracer.mesh.visible = true;
    tracer.life = 0;
    tracer.maxLife = maxLife;
  }

  private ejectBrassShell(camera: THREE.PerspectiveCamera, category: WeaponCategory): void {
    if (!this.builtModel) return;
    const shell = this.shellPool.acquire();
    const bulletKey = getBulletAssetKey(category);
    shell.mesh.geometry = this.realShellGeos[bulletKey] ?? this.defaultShellGeo;
    this.builtModel.ejectionAnchor.getWorldPosition(this._ejectWorld);
    shell.mesh.position.copy(this._ejectWorld);
    shell.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    shell.mesh.visible = true;
    shell.life = 0;

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    shell.vel
      .copy(right)
      .multiplyScalar(1.6 + Math.random() * 0.7)
      .addScaledVector(up, 1.3 + Math.random() * 0.5);
    shell.rotVel.set(10 + Math.random() * 12, 8 + Math.random() * 10, 6 + Math.random() * 12);
  }

  private updateTracersAndShells(dt: number): void {
    for (const t of this.tracerPool.items) {
      if (!t.active) continue;
      t.life += dt;
      if (t.life >= t.maxLife) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.material.opacity = (1 - t.life / t.maxLife) * 0.85;
      }
    }

    for (const s of this.shellPool.items) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= 0.85) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 16 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
      if (s.mesh.position.y < 0.04) {
        s.mesh.position.y = 0.04;
        s.vel.y *= -0.35;
        s.vel.x *= 0.65;
        s.vel.z *= 0.65;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.builtModel?.dispose();
    disposeObjectSafe(this.knifeGroup);
    this.tracerPool.items.forEach((t) => t.material.dispose());
    this.ownedGeos.forEach((g) => g.dispose());
  }
}
