import * as THREE from 'three';
import { assetManager, disposeObjectSafe } from '../assetSystem/AssetManager';
import {
  ASSET_MANIFEST,
  getWeaponAssetKey,
  getWeaponModelRotY,
  isXAlignedWeaponAsset,
} from '../assetSystem/AssetManifest';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type {
  PlayerModelDefinition,
  WeaponCustomization,
  WeaponDefinition,
} from '../types/game';

export type WeaponVfxStyle =
  | 'energy'
  | 'shotgun'
  | 'sniper'
  | 'lmg'
  | 'suppressed'
  | 'standard';

export interface BuiltWeaponViewmodel {
  group: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  ejectionAnchor: THREE.Object3D;
  muzzleFlash: THREE.Group;
  muzzleLight: THREE.PointLight;
  dispose: () => void;
}

export interface BuiltWeaponPreview {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Classifies any weapon into a distinct visual & VFX style so energy rifles,
 * shotguns, snipers, LMGs, suppressed covert arms, and standard rifles each
 * look, flash, trace, and impact unmistakably differently.
 */
export function getWeaponVfxStyle(weapon: WeaponDefinition): WeaponVfxStyle {
  if (
    weapon.id === 'gauss_rail' ||
    weapon.id === 'plasma_carbine' ||
    weapon.id === 'helios_beam'
  ) {
    return 'energy';
  }
  if (weapon.suppressed) return 'suppressed';
  if (weapon.category === 'shotgun') return 'shotgun';
  if (weapon.category === 'sniper') return 'sniper';
  if (weapon.category === 'lmg') return 'lmg';
  return 'standard';
}

interface CoreWeaponAssembly {
  gunRoot: THREE.Group;
  muzzleZ: number;
  recW: number;
  recH: number;
  recLen: number;
  dispose: () => void;
}

/**
 * Shared 3D weapon builder combining real local GLB weapon & attachment models
 * with class-distinct signature hardware accents (glowing plasma/rail coils,
 * rotary 6-barrel cluster, shotgun side-saddle shells + pump shroud, sniper
 * bipod + heavy fluted barrel, LMG ammo feed belt + box drum, camo finish
 * tinting, laser sight module, angled foregrip, and dual quickdraw mags).
 * Used identically for both FPS viewmodels and the interactive Store 3D Preview.
 */
function buildCoreWeaponAssembly(
  weapon: WeaponDefinition,
  customization?: WeaponCustomization,
  laserBeamLength = 7.5,
): CoreWeaponAssembly {
  const gunRoot = new THREE.Group();
  const proceduralGun = new THREE.Group();
  gunRoot.add(proceduralGun);
  const ownedMaterials: THREE.Material[] = [];
  let disposed = false;

  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const style = getWeaponVfxStyle(weapon);
  const isEnergy = style === 'energy';
  const hasCustomCamo = Boolean(customization?.camo && customization.camo !== 'default');

  const chassisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: weapon.visual.chassisColor,
      roughness: hasCustomCamo ? 0.28 : 0.34,
      metalness: hasCustomCamo ? 0.72 : 0.76,
    }),
  );
  const barrelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: weapon.visual.barrelColor,
      roughness: 0.22,
      metalness: 0.9,
    }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: weapon.visual.accentColor,
      emissive: isEnergy ? weapon.visual.accentColor : 0x000000,
      emissiveIntensity: isEnergy ? 1.85 : 0.0,
      roughness: isEnergy ? 0.18 : 0.34,
      metalness: 0.42,
    }),
  );
  const darkPolymerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      roughness: 0.65,
      metalness: 0.28,
    }),
  );
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.32,
      metalness: 0.84,
    }),
  );
  const trimSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x737d8c,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );
  const opticGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: weapon.scopeType === 'thermal' ? 0x10b981 : isEnergy ? 0x38bdf8 : 0xef4444,
    }),
  );

  const recLen = weapon.visual.receiverLength;
  const barLen = weapon.visual.barrelLength;
  const isPistol = weapon.category === 'pistol';
  const isHeavy = weapon.category === 'lmg' || weapon.category === 'shotgun';

  const recW = isPistol ? 0.048 : isHeavy ? 0.088 : 0.07;
  const recH = isPistol ? 0.068 : isHeavy ? 0.115 : 0.095;
  const muzzleZ = -0.08 - recLen * 0.5 - barLen * 0.92;
  const barrelCenterZ = -0.08 - recLen * 0.5 - barLen * 0.45;

  // 1. Instant procedural silhouette fallback (hidden once GLB finishes decoding)
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(recW, recH, recLen), chassisMat);
  receiver.position.set(0, 0, -0.08);
  proceduralGun.add(receiver);

  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(recW * 0.54, 0.016, recLen * 0.88),
    trimSteelMat,
  );
  rail.position.set(0, recH * 0.5 + 0.008, -0.08);
  proceduralGun.add(rail);

  const barrelRadius = weapon.category === 'sniper' || isHeavy ? 0.017 : 0.013;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(barrelRadius, barrelRadius * 1.15, barLen, 10),
    barrelMat,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.016, barrelCenterZ);
  proceduralGun.add(barrel);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.125, 0.062), darkPolymerMat);
  grip.position.set(0, -0.082, 0.02);
  grip.rotation.x = 0.25;
  proceduralGun.add(grip);

  // =========================================================================
  // 2. SIGNATURE PER-CLASS & PER-WEAPON 3D HARDWARE ACCENTS (ALWAYS VISIBLE!)
  // =========================================================================
  const signatureGroup = new THREE.Group();
  gunRoot.add(signatureGroup);

  // Signature weapon accent stripe / telemetry indicator (sits flush on receiver flanks)
  const sideStripeL = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.011, recLen * 0.34),
    accentMat,
  );
  sideStripeL.position.set(-recW * 0.38, 0.016, -0.12);
  const sideStripeR = sideStripeL.clone();
  sideStripeR.position.x = recW * 0.38;
  signatureGroup.add(sideStripeL, sideStripeR);

  if (isEnergy) {
    // Electromagnetic / Plasma Weapons (MK-9 Gauss Railgun, VX-9 Pulse Carbine)
    const energyCoreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x22d3ee,
        emissiveIntensity: 2.6,
        roughness: 0.12,
        metalness: 0.35,
      }),
    );
    const coilLen = weapon.id === 'gauss_rail' ? 0.44 : 0.28;
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, coilLen), energyCoreMat);
    railL.position.set(-recW * 0.58, 0.026, -0.22 - coilLen * 0.35);
    const railR = railL.clone();
    railR.position.x = recW * 0.58;
    signatureGroup.add(railL, railR);

    // Floating plasma accelerator rings along the barrel
    const ringCount = weapon.id === 'gauss_rail' ? 4 : 2;
    for (let i = 0; i < ringCount; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 16), energyCoreMat);
      ring.position.set(0, 0.02, -0.24 - i * 0.085);
      signatureGroup.add(ring);
    }

    // Glowing plasma battery pack under receiver
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 10), energyCoreMat);
    cell.position.set(0, -0.085, -0.14);
    signatureGroup.add(cell);
  } else if (weapon.id === 'm134_vulcan') {
    // 6-barrel rotary chain gun cluster + heavy oversized drum
    const rotaryGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const subBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0085, 0.0085, 0.44, 6),
        trimSteelMat,
      );
      subBarrel.rotation.x = Math.PI / 2;
      subBarrel.position.set(Math.cos(a) * 0.026, 0.018 + Math.sin(a) * 0.026, -0.44);
      rotaryGroup.add(subBarrel);
    }
    for (const cz of [-0.34, -0.52, -0.62]) {
      const clampRing = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.018, 12), darkSteelMat);
      clampRing.rotation.x = Math.PI / 2;
      clampRing.position.set(0, 0.018, cz);
      rotaryGroup.add(clampRing);
    }
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 14), darkSteelMat);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, -0.105, -0.14);
    rotaryGroup.add(drum);
    signatureGroup.add(rotaryGroup);
  } else if (weapon.category === 'shotgun') {
    // Ribbed tactical pump shroud + 4 red 12-gauge side-saddle shells
    const shellRedMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.36, metalness: 0.25 }),
    );
    const brassMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 }),
    );
    for (let i = 0; i < 4; i++) {
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.042, 8), shellRedMat);
      shell.position.set(-recW * 0.56, 0.0, -0.04 - i * 0.024);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.012, 8), brassMat);
      cap.position.set(-recW * 0.56, -0.021, -0.04 - i * 0.024);
      signatureGroup.add(shell, cap);
    }
    if (weapon.id === 'aa12_cyclone') {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.07, 14), darkPolymerMat);
      drum.rotation.x = Math.PI / 2;
      drum.position.set(0, -0.095, -0.13);
      signatureGroup.add(drum);
    } else if (weapon.id === 'db_devastator') {
      // Twin side-by-side chrome cannon barrels
      for (const bx of [-0.018, 0.018]) {
        const twin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 10), trimSteelMat);
        twin.rotation.x = Math.PI / 2;
        twin.position.set(bx, 0.022, -0.34);
        signatureGroup.add(twin);
      }
    } else {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.046, 0.16), accentMat);
      pump.position.set(0, -0.032, -0.3);
      signatureGroup.add(pump);
    }
  } else if (weapon.category === 'sniper') {
    // Heavy extended sniper barrel + twin folded bipod legs + heavy muzzle brake
    const extBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.28, 10), barrelMat);
    extBarrel.rotation.x = Math.PI / 2;
    extBarrel.position.set(0, 0.02, muzzleZ + 0.08);
    signatureGroup.add(extBarrel);

    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.075), darkSteelMat);
    brake.position.set(0, 0.02, muzzleZ - 0.04);
    signatureGroup.add(brake);

    // Folded bipod legs under front handguard
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), darkSteelMat);
      leg.rotation.x = Math.PI / 2 - 0.14;
      leg.position.set(side * 0.036, -0.044, -0.34);
      signatureGroup.add(leg);
    }
  } else if (weapon.category === 'lmg') {
    // Heavy ammo box + golden brass feed belt + ventilated heat shield
    const boxMag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.115, 0.12), darkSteelMat);
    boxMag.position.set(0.01, -0.095, -0.14);
    const beltMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.26, metalness: 0.88 }),
    );
    const ammoBelt = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.065, 0.055), beltMat);
    ammoBelt.position.set(-0.048, -0.032, -0.14);
    ammoBelt.rotation.z = 0.25;
    const heatShield = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.048, 0.22), darkSteelMat);
    heatShield.position.set(0, 0.028, -0.34);
    signatureGroup.add(boxMag, ammoBelt, heatShield);
  } else if (weapon.id === 'ak74_raider') {
    // Signature warm wood tactical handguard furniture
    const woodMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x8b4c24, roughness: 0.62, metalness: 0.1 }),
    );
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.052, 0.18), woodMat);
    handguard.position.set(0, -0.002, -0.26);
    signatureGroup.add(handguard);
  } else if (weapon.id === 'p90_pdw') {
    // Signature top translucent amber PDW magazine
    const topMagMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd97706,
        transparent: true,
        opacity: 0.78,
        roughness: 0.22,
        metalness: 0.25,
      }),
    );
    const topMag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.026, 0.22), topMagMat);
    topMag.position.set(0, recH * 0.56 + 0.016, -0.13);
    signatureGroup.add(topMag);
  } else if (weapon.id === 'deagle_50' || weapon.id === 'revolver_357') {
    // Heavy brushed chrome hand-cannon barrel shroud
    const chromeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.16, metalness: 0.94 }),
    );
    const heavySlide = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.042, 0.18), chromeMat);
    heavySlide.position.set(0, 0.024, -0.11);
    signatureGroup.add(heavySlide);
  }

  // =========================================================================
  // 3. LIVE GUNSMITH ATTACHMENTS (Laser, Foregrip, Compensator, FastMag)
  // =========================================================================
  if (weapon.laserSight || customization?.rail === 'laser') {
    const laserBox = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.072), darkSteelMat);
    laserBox.position.set(recW * 0.58, 0.008, -0.08 - recLen * 0.35);
    const diode = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), opticGlowMat);
    diode.position.set(recW * 0.58, 0.008, -0.08 - recLen * 0.35 - 0.038);
    gunRoot.add(laserBox, diode);

    if (laserBeamLength > 0) {
      const beamMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff2b2b,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0024, 0.0024, laserBeamLength, 5),
        beamMat,
      );
      beam.rotation.x = Math.PI / 2;
      beam.position.set(
        recW * 0.58,
        0.008,
        -0.08 - recLen * 0.35 - 0.036 - laserBeamLength * 0.5,
      );
      gunRoot.add(beam);
    }
  }

  if (customization?.rail === 'foregrip' && !isPistol) {
    const fgMount = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.02, 0.056), darkSteelMat);
    fgMount.position.set(0, -0.034, -0.08 - recLen * 0.5 - barLen * 0.2);
    const fg = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.098, 0.042), darkPolymerMat);
    fg.position.set(0, -0.078, -0.08 - recLen * 0.5 - barLen * 0.22);
    fg.rotation.x = -0.26;
    gunRoot.add(fgMount, fg);
  }

  if (customization?.muzzle === 'compensator' && !weapon.suppressed) {
    const comp = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.034, 0.085), trimSteelMat);
    comp.position.set(0, 0.018, muzzleZ - 0.03);
    gunRoot.add(comp);
  }

  if (customization?.mag === 'fastmag' && !isPistol) {
    const twinMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.056), darkPolymerMat);
    twinMag.position.set(0.046, -0.105, -0.14);
    twinMag.rotation.x = -0.15;
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.026, 0.062), accentMat);
    tape.position.set(0.023, -0.095, -0.14);
    gunRoot.add(twinMag, tape);
  }

  // =========================================================================
  // 4. REAL 3D GLB WEAPON & ATTACHMENT MODELS (Kenney + Quaternius)
  // =========================================================================
  const wKey = getWeaponAssetKey(weapon);
  const wUrl = ASSET_MANIFEST.weapons[wKey];
  const targetLenZ = isPistol
    ? 0.28
    : weapon.category === 'sniper'
      ? 0.86
      : weapon.category === 'lmg'
        ? 0.78
        : weapon.category === 'shotgun'
          ? 0.72
          : weapon.category === 'smg'
            ? 0.48
            : 0.68;

  const isRichModel = isXAlignedWeaponAsset(wKey);
  const baseTintStrength = hasCustomCamo
    ? 0.68
    : isRichModel
      ? 0.22
      : 0.44;

  void assetManager
    .instantiateStatic(wUrl, {
      targetLengthZ: targetLenZ,
      groundBottom: false,
      rotY: getWeaponModelRotY(wKey, false),
      tintHex: weapon.visual.chassisColor,
      tintStrength: baseTintStrength,
      castShadow: false,
      receiveShadow: false,
    })
    .then((gunModel) => {
      if (disposed) {
        disposeObjectSafe(gunModel);
        return;
      }
      if (weapon.camoTextureKey) {
        const camoUrl = ASSET_MANIFEST.camos[weapon.camoTextureKey];
        const camoTex = assetManager.loadTexture(camoUrl, {
          isColor: true,
          repeatX: 2,
          repeatY: 2,
          maxAnisotropy: 4,
        });
        gunModel.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.material) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const updated = mats.map((mat) => {
            const clone = mat.clone() as THREE.MeshStandardMaterial;
            if ('map' in clone) {
              clone.map = camoTex;
              clone.roughness = weapon.camoTextureKey === 'damascus' ? 0.26 : 0.42;
              clone.metalness = weapon.camoTextureKey === 'damascus' ? 0.78 : 0.48;
              clone.needsUpdate = true;
            }
            ownedMaterials.push(clone);
            return clone;
          });
          m.material = Array.isArray(m.material) ? updated : updated[0];
        });
      }
      if (weapon.specialMechanic === 'shield') {
        gunModel.position.set(-0.18, -0.04, -0.22);
        gunModel.scale.setScalar(1.45);
      } else if (weapon.specialMechanic === 'katana') {
        gunModel.position.set(0.06, -0.05, -0.22);
        gunModel.rotation.set(0.18, -0.22, -0.35);
        gunModel.scale.setScalar(1.35);
      } else {
        gunModel.position.set(0, 0.008, isPistol ? -0.08 : -0.14);
      }
      gunRoot.add(gunModel);
      proceduralGun.visible = false;

      // Real Scope Attachment GLB
      const needsLargeScope =
        weapon.scopeType === 'sniper' ||
        weapon.scopeType === 'dmr' ||
        weapon.scopeType === 'thermal';
      const needsSmallScope =
        weapon.scopeType === 'acog' ||
        weapon.scopeType === 'hybrid' ||
        weapon.scopeType === 'reddot' ||
        weapon.scopeType === 'holo';
      if (needsLargeScope || needsSmallScope) {
        const scopeUrl = needsLargeScope
          ? ASSET_MANIFEST.attachments.scopeLarge
          : ASSET_MANIFEST.attachments.scopeSmall;
        void assetManager
          .instantiateStatic(scopeUrl, {
            targetLengthZ: needsLargeScope ? 0.23 : 0.115,
            groundBottom: false,
            rotY: Math.PI,
            tintHex: weapon.scopeType === 'thermal' ? 0x164e3f : 0x1e242d,
            tintStrength: weapon.scopeType === 'thermal' ? 0.62 : 0.48,
            castShadow: false,
            receiveShadow: false,
          })
          .then((scopeModel) => {
            if (disposed) {
              disposeObjectSafe(scopeModel);
              return;
            }
            scopeModel.position.set(0, recH * 0.56 + 0.032, -0.09);
            gunRoot.add(scopeModel);
          })
          .catch(() => {});
      }

      // Real Suppressor Attachment GLB
      if (weapon.suppressed && wKey !== 'smgSilenced' && wKey !== 'pistolSilenced') {
        void assetManager
          .instantiateStatic(ASSET_MANIFEST.attachments.silencer, {
            targetLengthZ: 0.19,
            groundBottom: false,
            rotY: Math.PI,
            tintHex: 0x1b2028,
            tintStrength: 0.55,
            castShadow: false,
            receiveShadow: false,
          })
          .then((silModel) => {
            if (disposed) {
              disposeObjectSafe(silModel);
              return;
            }
            silModel.position.set(0, 0.016, muzzleZ - 0.07);
            gunRoot.add(silModel);
          })
          .catch(() => {});
      }

      // Real Extended Magazine Attachment GLB
      if (customization?.mag === 'extended' && !isPistol) {
        void assetManager
          .instantiateStatic(ASSET_MANIFEST.attachments.clipLarge, {
            targetMaxDim: 0.16,
            groundBottom: false,
            rotY: Math.PI,
            tintHex: hasCustomCamo ? weapon.visual.accentColor : 0x1f252e,
            tintStrength: hasCustomCamo ? 0.55 : 0.5,
            castShadow: false,
            receiveShadow: false,
          })
          .then((clipModel) => {
            if (disposed) {
              disposeObjectSafe(clipModel);
              return;
            }
            clipModel.position.set(0, -0.098, -0.14);
            gunRoot.add(clipModel);
          })
          .catch(() => {});
      }
    })
    .catch(() => {
      // Keep procedural silhouette visible on decode failure
    });

  const dispose = () => {
    disposed = true;
    disposeObjectSafe(gunRoot);
    ownedMaterials.forEach((m) => m.dispose());
  };

  return { gunRoot, muzzleZ, recW, recH, recLen, dispose };
}

/**
 * Standalone 3D Weapon Showroom Preview model (no FPS forearms, centered for turntable orbit).
 */
export function buildWeaponPreviewModel(
  weapon: WeaponDefinition,
  customization?: WeaponCustomization,
): BuiltWeaponPreview {
  const core = buildCoreWeaponAssembly(weapon, customization, 0.55);
  const pivot = new THREE.Group();
  // Rotate so the side profile of the rifle faces the Store Showroom camera cleanly
  core.gunRoot.position.set(0, 0.02, weapon.category === 'pistol' ? 0.08 : 0.16);
  pivot.add(core.gunRoot);
  return {
    group: pivot,
    dispose: core.dispose,
  };
}

/**
 * Builds a first-person weapon viewmodel powered by real 3D GLB weapon & attachment
 * models, signature per-class visual hardware, animated armored operator forearms,
 * and class-distinct muzzle flash VFX (cyan plasma flare, wide fiery shotgun blast,
 * golden supersonic sniper diamond, rotary LMG flame, or covert suppressed gas puff).
 */
export function buildWeaponViewmodel(
  weapon: WeaponDefinition,
  operator: PlayerModelDefinition,
  _sharedMaterials: MaterialLibrary,
  customization?: WeaponCustomization,
  akimbo = false,
): BuiltWeaponViewmodel {
  const group = new THREE.Group();
  const ownedMaterials: THREE.Material[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const core = buildCoreWeaponAssembly(weapon, customization, 7.5);
  group.add(core.gunRoot);

  let akimboLeftCore: CoreWeaponAssembly | null = null;
  if (akimbo) {
    akimboLeftCore = buildCoreWeaponAssembly(weapon, customization, 5.5);
    akimboLeftCore.gunRoot.position.set(-0.44, 0, 0.02);
    akimboLeftCore.gunRoot.rotation.y = 0.04;
    group.add(akimboLeftCore.gunRoot);
  }

  const isPistol = weapon.category === 'pistol';
  const style = getWeaponVfxStyle(weapon);

  // Operator armored forearms & tactical gloves
  const sleeveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: operator.sleeveColor,
      roughness: 0.68,
      metalness: 0.22,
    }),
  );
  const gloveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: operator.gloveColor,
      roughness: 0.82,
      metalness: 0.1,
    }),
  );
  const cuffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: operator.cuffAccent,
      emissive: operator.cuffAccent,
      emissiveIntensity: 0.18,
      roughness: 0.36,
      metalness: 0.45,
    }),
  );

  const buildArmAssembly = (): THREE.Group => {
    const arm = new THREE.Group();
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.056, 0.085), gloveMat);
    const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.06, 0.042), gloveMat);
    wrist.position.set(0, 0, 0.052);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.066, 0.02), cuffMat);
    cuff.position.set(0, 0, 0.078);
    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.074, 0.36), sleeveMat);
    forearm.position.set(0, 0, 0.258);
    arm.add(glove, wrist, cuff, forearm);
    return arm;
  };

  const rightArm = buildArmAssembly();
  rightArm.position.set(0.012, -0.118, 0.045);
  rightArm.rotation.set(0.24, -0.18, 0.06);
  group.add(rightArm);

  const leftArm = buildArmAssembly();
  if (akimbo) {
    leftArm.position.set(-0.452, -0.118, 0.045);
    leftArm.rotation.set(0.24, 0.18, -0.06);
  } else if (isPistol) {
    leftArm.position.set(-0.024, -0.115, 0.036);
    leftArm.rotation.set(0.24, 0.44, -0.08);
  } else {
    const supportZ = -0.08 - core.recLen * 0.46 - 0.05;
    leftArm.position.set(-0.016, -0.088, supportZ);
    leftArm.rotation.set(0.2, 0.5, -0.1);
  }
  group.add(leftArm);

  // Anchors for tracers, muzzle flash, and brass shell ejection
  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.016, weapon.suppressed ? core.muzzleZ - 0.18 : core.muzzleZ - 0.04);
  group.add(muzzleAnchor);

  const ejectionAnchor = new THREE.Object3D();
  ejectionAnchor.position.set(core.recW * 0.65, 0.02, -0.06);
  group.add(ejectionAnchor);

  // =========================================================================
  // CLASS-DISTINCT MUZZLE FLASH VFX
  // =========================================================================
  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.copy(muzzleAnchor.position);

  const texPrimary = assetManager.loadTexture(
    style === 'energy'
      ? ASSET_MANIFEST.vfxTextures.flare01
      : style === 'shotgun'
        ? ASSET_MANIFEST.vfxTextures.fire01
        : style === 'lmg'
          ? ASSET_MANIFEST.vfxTextures.flame01
          : style === 'suppressed'
            ? ASSET_MANIFEST.vfxTextures.smoke01
            : ASSET_MANIFEST.vfxTextures.muzzle01,
    { isColor: true, clamp: true, maxAnisotropy: 1 },
  );
  const texSecondary = assetManager.loadTexture(
    style === 'energy'
      ? ASSET_MANIFEST.vfxTextures.spark05
      : style === 'shotgun' || style === 'lmg'
        ? ASSET_MANIFEST.vfxTextures.muzzle02
        : style === 'sniper'
          ? ASSET_MANIFEST.vfxTextures.flare01
          : ASSET_MANIFEST.vfxTextures.muzzle02,
    { isColor: true, clamp: true, maxAnisotropy: 1 },
  );

  const flashColorA =
    style === 'energy'
      ? 0x38bdf8
      : style === 'shotgun'
        ? 0xff6a1a
        : style === 'sniper'
          ? 0xfff3c4
          : style === 'lmg'
            ? 0xff9f2e
            : style === 'suppressed'
              ? 0x94a3b8
              : 0xffcb6b;

  const flashColorB =
    style === 'energy'
      ? 0xbae6fd
      : style === 'shotgun'
        ? 0xffb347
        : style === 'sniper'
          ? 0xfef08a
          : style === 'lmg'
            ? 0xffd166
            : style === 'suppressed'
              ? 0x64748b
              : 0xffe4a0;

  const flashMatA = trackMat(
    new THREE.MeshBasicMaterial({
      color: flashColorA,
      map: texPrimary,
      transparent: true,
      opacity: style === 'suppressed' ? 0.36 : 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const flashMatB = trackMat(
    new THREE.MeshBasicMaterial({
      color: flashColorB,
      map: texSecondary,
      transparent: true,
      opacity: style === 'suppressed' ? 0.32 : 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const flashScale =
    style === 'suppressed'
      ? 0.48
      : style === 'shotgun'
        ? 1.55
        : style === 'sniper'
          ? 1.48
          : style === 'energy'
            ? 1.35
            : style === 'lmg'
              ? 1.3
              : isPistol
                ? 0.78
                : 1.05;

  const finA = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24 * flashScale, 0.24 * flashScale),
    flashMatA,
  );
  const finB = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24 * flashScale, 0.24 * flashScale),
    flashMatB,
  );
  finB.rotation.z = Math.PI / 4;

  const sideLen = style === 'sniper' ? 0.38 * flashScale : 0.28 * flashScale;
  const flashSide = new THREE.Mesh(
    new THREE.PlaneGeometry(sideLen, 0.19 * flashScale),
    flashMatB,
  );
  flashSide.rotation.y = Math.PI / 2;
  flashSide.position.z = -sideLen * 0.28;
  muzzleFlash.add(finA, finB, flashSide);

  // Extra cross-plane flame fin for shotguns & energy weapons for volumetric impact
  if (style === 'shotgun' || style === 'energy') {
    const flashSideH = new THREE.Mesh(
      new THREE.PlaneGeometry(sideLen, 0.19 * flashScale),
      flashMatA,
    );
    flashSideH.rotation.x = Math.PI / 2;
    flashSideH.position.z = -sideLen * 0.25;
    muzzleFlash.add(flashSideH);
  }

  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  const muzzleLightColor =
    style === 'energy'
      ? 0x38bdf8
      : style === 'shotgun'
        ? 0xff7020
        : style === 'sniper'
          ? 0xfff0b3
          : style === 'suppressed'
            ? 0x94a3b8
            : 0xffb454;

  const muzzleLight = new THREE.PointLight(muzzleLightColor, 0, style === 'shotgun' ? 9 : 7, 2);
  muzzleLight.position.copy(muzzleAnchor.position);
  group.add(muzzleLight);

  const dispose = () => {
    core.dispose();
    akimboLeftCore?.dispose();
    disposeObjectSafe(group);
    ownedMaterials.forEach((m) => m.dispose());
  };

  return {
    group,
    muzzleAnchor,
    ejectionAnchor,
    muzzleFlash,
    muzzleLight,
    dispose,
  };
}

/**
 * Tactical Combat Knife viewmodel powered by `knife.glb` for [F] Melee Strike.
 */
export function buildCombatKnifeViewmodel(sharedMaterials: MaterialLibrary): THREE.Group {
  const knife = new THREE.Group();
  const fallback = new THREE.Group();
  knife.add(fallback);

  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(0.028, 0.036, 0.13),
    sharedMaterials.weaponPolymer,
  );
  handle.position.set(0, 0, 0.05);

  const guard = new THREE.Mesh(
    new THREE.BoxGeometry(0.052, 0.052, 0.014),
    sharedMaterials.steelDark,
  );
  guard.position.set(0, 0, -0.02);

  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.008, 0.034, 0.22),
    sharedMaterials.steelTrim,
  );
  blade.position.set(0, 0.004, -0.14);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.02, 0.065, 4),
    sharedMaterials.steelTrim,
  );
  tip.rotation.x = -Math.PI / 2;
  tip.position.set(0, 0.004, -0.28);

  fallback.add(handle, guard, blade, tip);

  void assetManager
    .instantiateStatic(ASSET_MANIFEST.weapons.knife, {
      targetLengthZ: 0.38,
      groundBottom: false,
      rotX: -Math.PI / 2,
      castShadow: false,
      receiveShadow: false,
    })
    .then((knifeModel) => {
      knifeModel.position.set(0, 0, -0.1);
      knife.add(knifeModel);
      fallback.visible = false;
    })
    .catch(() => {});

  knife.visible = false;
  return knife;
}
