import * as THREE from 'three';
import {
  assetManager,
  disposeObjectSafe,
  poseArmsToHoldWeapon,
  type SkinnedModelInstance,
} from '../assetSystem/AssetManager';
import {
  ASSET_MANIFEST,
  getOperatorCharacterAssetKey,
  getWeaponAssetKey,
  getWeaponModelRotY,
  isXAlignedWeaponAsset,
} from '../assetSystem/AssetManifest';
import type { MaterialLibrary } from '../rendering/ProceduralMaterials';
import type { PlayerModelDefinition, Vec3Tuple, WeaponDefinition } from '../types/game';
import { clamp, damp } from '../utils/MathUtils';

/**
 * Third-Person (TPS) Operator Character Rig powered by real rigged & animated GLB
 * character models (`soldier.glb` / `xbot.glb`) and real 3D weapon GLBs, with an
 * instant procedural silhouette fallback while local models finish decoding.
 */
export class PlayerAvatar {
  public readonly root = new THREE.Group();

  private readonly bodyGroup = new THREE.Group();
  private readonly proceduralBody = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly weaponRigPivot = new THREE.Group();
  private readonly proceduralArmsGroup = new THREE.Group();
  private readonly weaponHolder = new THREE.Group();
  private readonly muzzleAnchor = new THREE.Object3D();
  private readonly rightGripAnchor = new THREE.Object3D();
  private readonly leftGripAnchor = new THREE.Object3D();
  private readonly rightElbowHint = new THREE.Object3D();
  private readonly leftElbowHint = new THREE.Object3D();
  private readonly _rHandW = new THREE.Vector3();
  private readonly _lHandW = new THREE.Vector3();
  private readonly _rElbowW = new THREE.Vector3();
  private readonly _lElbowW = new THREE.Vector3();

  private skinnedModel: SkinnedModelInstance | null = null;
  private operatorGen = 0;
  private weaponGen = 0;
  private disposed = false;

  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly weaponMaterials: THREE.Material[] = [];
  private readonly sharedMaterials: MaterialLibrary;

  private stridePhase = 0;
  private reloadAnimTime = 0;
  private smoothCrouch = 0;
  private smoothLean = 0;
  private smoothAir = 0;
  private recoilKick = 0;
  private smoothPitch = 0;
  private currentOperatorId = '';
  private currentWeaponId = '';
  private currentWeaponIsPistol = false;

  constructor(scene: THREE.Scene, sharedMaterials: MaterialLibrary, operator: PlayerModelDefinition, weapon: WeaponDefinition) {
    this.sharedMaterials = sharedMaterials;
    this.root.name = 'PlayerAvatarTPS';
    this.root.visible = false;
    scene.add(this.root);

    // Grounded contact shadow disc
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.54, 16),
      sharedMaterials.contactShadow,
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    this.root.add(shadow);

    this.root.add(this.bodyGroup);

    this.leftLegPivot.position.set(-0.15, 0.86, 0);
    this.rightLegPivot.position.set(0.15, 0.86, 0);
    this.torsoGroup.position.set(0, 0.88, 0);
    this.headGroup.position.set(0, 0.62, 0);
    this.weaponRigPivot.position.set(0.16, 1.32, -0.22);

    this.rightElbowHint.position.set(0.36, 1.12, -0.02);
    this.leftElbowHint.position.set(-0.34, 1.12, -0.08);
    this.rightGripAnchor.position.set(0, -0.05, -0.08);
    this.leftGripAnchor.position.set(-0.02, -0.03, -0.34);

    this.proceduralBody.add(this.leftLegPivot, this.rightLegPivot, this.torsoGroup);
    this.torsoGroup.add(this.headGroup);
    this.bodyGroup.add(
      this.proceduralBody,
      this.weaponRigPivot,
      this.rightElbowHint,
      this.leftElbowHint,
    );
    this.weaponRigPivot.add(this.proceduralArmsGroup, this.weaponHolder);
    this.weaponHolder.add(this.muzzleAnchor, this.rightGripAnchor, this.leftGripAnchor);

    this.setOperator(operator);
    this.setWeapon(weapon);
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public triggerRecoil(amount: number): void {
    this.recoilKick = clamp(this.recoilKick + amount, 0, 0.25);
  }

  public getWorldMuzzlePosition(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.muzzleAnchor.getWorldPosition(out);
  }

  private clearGroup(g: THREE.Group, preserveChildren: THREE.Object3D[] = []): void {
    for (let i = g.children.length - 1; i >= 0; i--) {
      const child = g.children[i];
      if (preserveChildren.includes(child)) continue;
      disposeObjectSafe(child);
      g.remove(child);
    }
  }

  public setOperator(op: PlayerModelDefinition): void {
    if (this.currentOperatorId === op.id) return;
    this.currentOperatorId = op.id;
    const gen = ++this.operatorGen;

    // Remove previous skinned GLB if present
    if (this.skinnedModel) {
      this.skinnedModel.mixer.stopAllAction();
      disposeObjectSafe(this.skinnedModel.group);
      this.bodyGroup.remove(this.skinnedModel.group);
      this.skinnedModel = null;
    }
    this.proceduralBody.visible = true;
    this.proceduralArmsGroup.visible = true;

    // Dispose previous operator-owned materials
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;

    this.clearGroup(this.leftLegPivot);
    this.clearGroup(this.rightLegPivot);
    this.clearGroup(this.headGroup);
    this.clearGroup(this.torsoGroup, [this.headGroup]);
    this.clearGroup(this.proceduralArmsGroup);

    const armorMat = new THREE.MeshStandardMaterial({
      color: op.sleeveColor,
      roughness: op.id === 'aegis' ? 0.36 : 0.48,
      metalness: op.id === 'aegis' ? 0.58 : 0.36,
    });
    const undersuitMat = new THREE.MeshStandardMaterial({
      color: op.gloveColor,
      roughness: 0.84,
      metalness: 0.1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: op.cuffAccent,
      roughness: 0.38,
      metalness: 0.35,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: op.cuffAccent,
      emissive: op.cuffAccent,
      emissiveIntensity: 2.1,
      roughness: 0.14,
      metalness: 0.4,
    });
    this.ownedMaterials.push(armorMat, undersuitMat, accentMat, visorMat);

    const isRecon = op.id === 'specter' || op.id === 'ghost' || op.id === 'ronin';
    const isArctic = op.id === 'wraith';
    const bulk = op.id === 'aegis' ? 1.15 : op.id === 'pyro' ? 1.09 : isRecon ? 0.92 : 1.0;

    // Mount real rigged animated GLB operator (Soldier / Xbot)
    const charKey = getOperatorCharacterAssetKey(op.id);
    const charUrl = ASSET_MANIFEST.characters[charKey];
    void assetManager
      .instantiateSkinned(charUrl, {
        targetHeight: op.id === 'aegis' || op.id === 'pyro' ? 1.94 : 1.82,
        groundBottom: true,
        rotY: charKey === 'soldier' ? 0 : Math.PI,
        tintHex: op.sleeveColor,
        tintStrength: charKey === 'soldier' || charKey === 'xbot' ? 0.36 : 0.16,
      })
      .then((skinned) => {
        if (this.disposed || this.operatorGen !== gen) {
          skinned.mixer.stopAllAction();
          disposeObjectSafe(skinned.group);
          return;
        }
        this.skinnedModel = skinned;
        this.bodyGroup.add(skinned.group);
        this.proceduralBody.visible = false;
        this.proceduralArmsGroup.visible = false;
      })
      .catch(() => {
        // Procedural operator rig remains active as seamless fallback
      });

    // --- Articulated Legs (Thigh + Armored Knee + Shin/Boot) ---
    const buildLeg = (pivot: THREE.Group) => {
      const thigh = new THREE.Mesh(
        new THREE.BoxGeometry(0.17 * bulk, 0.44, 0.19 * bulk),
        undersuitMat,
      );
      thigh.position.y = -0.22;
      thigh.castShadow = true;

      const kneePad = new THREE.Mesh(
        new THREE.BoxGeometry(0.18 * bulk, 0.13, 0.22 * bulk),
        armorMat,
      );
      kneePad.position.set(0, -0.44, -0.02);

      const shin = new THREE.Mesh(
        new THREE.BoxGeometry(0.155 * bulk, 0.38, 0.18 * bulk),
        armorMat,
      );
      shin.position.y = -0.64;
      shin.castShadow = true;

      const boot = new THREE.Mesh(
        new THREE.BoxGeometry(0.165 * bulk, 0.12, 0.28),
        undersuitMat,
      );
      boot.position.set(0, -0.8, -0.04);

      pivot.add(thigh, kneePad, shin, boot);
    };
    buildLeg(this.leftLegPivot);
    buildLeg(this.rightLegPivot);

    // --- Pelvis / Tactical Belt ---
    const pelvis = new THREE.Mesh(
      new THREE.BoxGeometry(0.42 * bulk, 0.16, 0.26 * bulk),
      undersuitMat,
    );
    pelvis.position.y = 0.04;
    this.torsoGroup.add(pelvis);

    const beltBuckle = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.08, 0.28 * bulk),
      accentMat,
    );
    beltBuckle.position.y = 0.06;
    this.torsoGroup.add(beltBuckle);

    // --- Chest Rig / Ballistic Plate Carrier ---
    const chest = new THREE.Mesh(
      new THREE.BoxGeometry(0.48 * bulk, 0.5, 0.3 * bulk),
      armorMat,
    );
    chest.position.y = 0.34;
    chest.castShadow = true;
    this.torsoGroup.add(chest);

    const plateAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.32 * bulk, 0.1, 0.32 * bulk),
      accentMat,
    );
    plateAccent.position.y = 0.42;
    this.torsoGroup.add(plateAccent);

    // --- Tactical Backpack / Thruster Unit (visible clearly from behind in TPS!) ---
    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.34 * bulk, 0.4, 0.18),
      undersuitMat,
    );
    pack.position.set(0, 0.36, 0.21 * bulk);
    pack.castShadow = true;
    this.torsoGroup.add(pack);

    const packCore = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.06, 0.05),
      visorMat,
    );
    packCore.position.set(0, 0.46, 0.3 * bulk);
    this.torsoGroup.add(packCore);

    // Role-specific back/shoulder details for all 9 operators
    if (op.id === 'aegis') {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.34), armorMat);
      collar.position.set(0, 0.62, 0.03);
      this.torsoGroup.add(collar);
    } else if (op.id === 'pyro') {
      // Twin pressurized thermal fuel canisters on back
      for (const sx of [-0.11, 0.11]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.46, 10), accentMat);
        tank.position.set(sx, 0.38, 0.26 * bulk);
        this.torsoGroup.add(tank);
      }
    } else if (op.id === 'medic') {
      // Glowing emerald med-cross emblem on pack
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.06), visorMat);
      hBar.position.set(0, 0.36, 0.31);
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.06), visorMat);
      vBar.position.set(0, 0.36, 0.31);
      this.torsoGroup.add(hBar, vBar);
    } else if (op.id === 'ronin') {
      // Twin crossed cyber katana scabbards on back
      for (const side of [-1, 1]) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.78, 0.05), this.sharedMaterials.steelTrim);
        blade.position.set(side * 0.06, 0.48, 0.3);
        blade.rotation.z = side * 0.42;
        const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), visorMat);
        hilt.position.set(side * 0.24, 0.84, 0.3);
        hilt.rotation.z = side * 0.42;
        this.torsoGroup.add(blade, hilt);
      }
    } else if (op.id === 'ghost') {
      // Stealth sensor cloak shroud & twin covert antennas
      for (const sx of [-0.14, 0.14]) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.42, 6), visorMat);
        ant.position.set(sx, 0.7, 0.22);
        this.torsoGroup.add(ant);
      }
    } else if (op.id === 'specter') {
      const antenna = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.014, 0.45, 6),
        this.sharedMaterials.steelTrim,
      );
      antenna.position.set(-0.14, 0.72, 0.22);
      this.torsoGroup.add(antenna);
    } else if (isArctic) {
      for (const sx of [-0.2, 0.2]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.12), accentMat);
        fin.position.set(sx, 0.58, 0.22);
        fin.rotation.z = sx > 0 ? -0.22 : 0.22;
        this.torsoGroup.add(fin);
      }
    }

    // --- Shoulder Pauldrons ---
    for (const sx of [-0.31 * bulk, 0.31 * bulk]) {
      const pauldron = new THREE.Mesh(
        new THREE.BoxGeometry(0.17 * bulk, 0.18 * bulk, 0.24 * bulk),
        armorMat,
      );
      pauldron.position.set(sx, 0.51, 0);
      pauldron.castShadow = true;
      this.torsoGroup.add(pauldron);

      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.18 * bulk, 0.04, 0.25 * bulk),
        accentMat,
      );
      stripe.position.set(sx, 0.54, 0);
      this.torsoGroup.add(stripe);
    }

    // --- Helmet & Visor ---
    const helmet = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.27, 0.3),
      armorMat,
    );
    helmet.position.y = 0.14;
    helmet.castShadow = true;
    this.headGroup.add(helmet);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.085, 0.06),
      visorMat,
    );
    visor.position.set(0, 0.14, -0.145);
    this.headGroup.add(visor);

    const helmetRidge = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.05, 0.32),
      accentMat,
    );
    helmetRidge.position.set(0, 0.285, 0);
    this.headGroup.add(helmetRidge);

    // --- Articulated Arms holding weapon ---
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.42), armorMat);
    rightArm.position.set(0.05, -0.05, -0.14);
    const rightGlove = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.13), undersuitMat);
    rightGlove.position.set(0.02, -0.05, -0.35);

    const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.48), armorMat);
    leftArm.position.set(-0.34, -0.06, -0.22);
    leftArm.rotation.y = -0.58;
    const leftGlove = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.13), undersuitMat);
    leftGlove.position.set(-0.1, -0.06, -0.44);

    this.proceduralArmsGroup.add(rightArm, rightGlove, leftArm, leftGlove);
  }

  public setWeapon(def: WeaponDefinition, configSignature = ''): void {
    const key = `${def.id}:${configSignature}`;
    if (this.currentWeaponId === key) return;
    this.currentWeaponId = key;
    const gen = ++this.weaponGen;

    for (const m of this.weaponMaterials) m.dispose();
    this.weaponMaterials.length = 0;
    this.clearGroup(this.weaponHolder, [
      this.muzzleAnchor,
      this.rightGripAnchor,
      this.leftGripAnchor,
    ]);

    const proceduralWeapon = new THREE.Group();
    this.weaponHolder.add(proceduralWeapon);

    const chassisMat = new THREE.MeshStandardMaterial({
      color: def.visual.chassisColor,
      roughness: 0.36,
      metalness: 0.72,
    });
    const barrelMat = new THREE.MeshStandardMaterial({
      color: def.visual.barrelColor,
      roughness: 0.25,
      metalness: 0.88,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: def.visual.accentColor,
      roughness: 0.38,
      metalness: 0.3,
    });
    this.weaponMaterials.push(chassisMat, barrelMat, accentMat);

    const scale = 1.55;
    const recLen = def.visual.receiverLength * scale;
    const barLen = def.visual.barrelLength * scale;

    const receiver = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.11, recLen),
      chassisMat,
    );
    receiver.position.set(0, 0, -0.28);
    receiver.castShadow = true;

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.022, barLen, 8),
      barrelMat,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.28 - recLen * 0.5 - barLen * 0.45);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.025, recLen * 0.55),
      accentMat,
    );
    stripe.position.set(0, 0.02, -0.28);

    const mag = new THREE.Mesh(
      def.visual.magStyle === 'drum'
        ? new THREE.CylinderGeometry(0.075, 0.075, 0.09, 10)
        : new THREE.BoxGeometry(0.055, 0.18, 0.08),
      this.sharedMaterials.weaponPolymer,
    );
    mag.position.set(0, -0.11, -0.34);

    proceduralWeapon.add(receiver, barrel, stripe, mag);

    if (def.suppressed) {
      const sup = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8),
        this.sharedMaterials.steelDark,
      );
      sup.rotation.x = Math.PI / 2;
      sup.position.set(0, 0.02, -0.28 - recLen * 0.5 - barLen * 0.95 - 0.1);
      proceduralWeapon.add(sup);
    }

    if (def.laserSight) {
      const laserMat = new THREE.MeshBasicMaterial({
        color: 0xff2b2b,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.weaponMaterials.push(laserMat);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 6.0, 5), laserMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(0.05, 0.015, -0.28 - recLen * 0.4 - 3.0);
      this.weaponHolder.add(beam);
    }

    this.muzzleAnchor.position.set(0, 0.02, -0.28 - recLen * 0.5 - barLen * 0.95);

    this.currentWeaponIsPistol = def.category === 'pistol';
    this.rightGripAnchor.position.set(0, -0.05, this.currentWeaponIsPistol ? -0.14 : -0.08);
    this.leftGripAnchor.position.set(
      this.currentWeaponIsPistol ? -0.02 : -0.03,
      this.currentWeaponIsPistol ? -0.06 : -0.02,
      this.currentWeaponIsPistol ? -0.16 : -0.38,
    );

    // Mount real 3D weapon GLB + attachments in operator's hands
    const wKey = getWeaponAssetKey(def);
    const wUrl = ASSET_MANIFEST.weapons[wKey];
    const targetLen =
      def.category === 'pistol'
        ? 0.34
        : def.category === 'sniper'
          ? 1.12
          : def.category === 'lmg'
            ? 0.98
            : def.category === 'smg'
              ? 0.62
              : 0.88;
    void assetManager
      .instantiateStatic(wUrl, {
        targetLengthZ: targetLen,
        groundBottom: false,
        rotY: getWeaponModelRotY(wKey, false),
        tintHex: def.visual.chassisColor,
        tintStrength: isXAlignedWeaponAsset(wKey) ? 0.22 : 0.42,
      })
      .then((gunGroup) => {
        if (this.disposed || this.weaponGen !== gen) {
          disposeObjectSafe(gunGroup);
          return;
        }
        gunGroup.position.set(0, 0.01, this.currentWeaponIsPistol ? -0.22 : -0.28);
        this.weaponHolder.add(gunGroup);
        proceduralWeapon.visible = false;

        // Visible scope / suppressor in TPS too
        if (def.scopeType !== 'iron') {
          const isBig = def.scopeType === 'sniper' || def.scopeType === 'dmr' || def.scopeType === 'thermal';
          void assetManager
            .instantiateStatic(
              isBig ? ASSET_MANIFEST.attachments.scopeLarge : ASSET_MANIFEST.attachments.scopeSmall,
              { targetLengthZ: isBig ? 0.24 : 0.12, groundBottom: false, rotY: Math.PI, tintHex: 0x1e242d, tintStrength: 0.45 },
            )
            .then((sc) => {
              if (this.disposed || this.weaponGen !== gen) {
                disposeObjectSafe(sc);
                return;
              }
              sc.position.set(0, 0.085, -0.22);
              this.weaponHolder.add(sc);
            })
            .catch(() => {});
        }
        if (def.suppressed && wKey !== 'smgSilenced' && wKey !== 'pistolSilenced') {
          void assetManager
            .instantiateStatic(ASSET_MANIFEST.attachments.silencer, {
              targetLengthZ: 0.2,
              groundBottom: false,
              rotY: Math.PI,
              tintHex: 0x1b2028,
              tintStrength: 0.55,
            })
            .then((sil) => {
              if (this.disposed || this.weaponGen !== gen) {
                disposeObjectSafe(sil);
                return;
              }
              sil.position.set(0, 0.02, -0.28 - targetLen * 0.52);
              this.weaponHolder.add(sil);
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        // Procedural weapon remains visible as fallback
      });
  }

  public update(
    dt: number,
    position: Vec3Tuple,
    yaw: number,
    pitch: number,
    horizontalSpeed: number,
    grounded: boolean,
    isCrouching: boolean,
    isSprinting: boolean,
    isReloading: boolean,
  ): void {
    if (!this.root.visible) return;
    this.root.position.set(position.x, position.y, position.z);
    this.root.rotation.y = yaw;

    this.recoilKick = damp(this.recoilKick, 0, 14, dt);
    this.smoothCrouch = damp(this.smoothCrouch, isCrouching ? 1 : 0, 12, dt);
    this.smoothLean = damp(this.smoothLean, isSprinting ? 1 : 0, 10, dt);
    this.smoothAir = damp(this.smoothAir, grounded ? 0 : 1, 12, dt);
    this.smoothPitch = damp(this.smoothPitch, clamp(pitch, -0.65, 0.65), 16, dt);
    if (isReloading) {
      this.reloadAnimTime += dt;
    } else {
      this.reloadAnimTime = 0;
    }

    // Crouch compression & jump posture
    const bobY =
      !this.skinnedModel && grounded && horizontalSpeed > 0.4
        ? Math.abs(Math.sin(this.stridePhase)) * 0.045
        : 0;
    this.bodyGroup.position.y = -this.smoothCrouch * 0.28 + this.smoothAir * 0.06 + bobY;
    this.bodyGroup.scale.y = 1 - this.smoothCrouch * 0.18 - this.smoothAir * 0.05;
    this.torsoGroup.rotation.x = -this.smoothLean * 0.16;
    this.headGroup.rotation.x = this.smoothPitch * 0.65;

    // Position weapon firmly in operator's combat ready stance (with sprint low-ready & reload cant)
    const reloadWave = isReloading ? Math.sin(this.reloadAnimTime * 6.5) : 0;
    const reloadTiltX = isReloading ? -0.32 + reloadWave * 0.14 : 0;
    const reloadRollZ = isReloading ? 0.48 : 0;
    const sprintCantY = this.smoothLean * 0.46;
    const sprintDipX = -this.smoothLean * 0.22;

    this.weaponRigPivot.position.set(
      0.15 - this.smoothLean * 0.08,
      1.32 - this.smoothCrouch * 0.04,
      -0.22 + this.recoilKick * 0.32,
    );
    this.weaponRigPivot.rotation.set(
      this.smoothPitch * 0.85 + reloadTiltX + sprintDipX + this.recoilKick * 0.72,
      sprintCantY,
      reloadRollZ - this.smoothLean * 0.18,
    );

    // Drive real skeletal locomotion + two-bone arm weapon holding
    if (this.skinnedModel) {
      this.skinnedModel.mixer.update(dt);
      if (!grounded) {
        this.skinnedModel.playIntent('run', 0.12, 0.35);
      } else if (horizontalSpeed > 0.35) {
        if (isSprinting && horizontalSpeed > 4.2) {
          this.skinnedModel.playIntent('run', 0.16, clamp(horizontalSpeed / 6.5, 0.85, 1.45));
        } else {
          this.skinnedModel.playIntent('walk', 0.18, clamp(horizontalSpeed / 4.2, 0.75, 1.35));
        }
      } else {
        this.skinnedModel.playIntent('idle', 0.22, 1.0);
      }

      // Solve both arms cleanly onto the weapon grip & handguard in world space
      this.root.updateMatrixWorld(true);
      this.rightGripAnchor.getWorldPosition(this._rHandW);
      this.leftGripAnchor.getWorldPosition(this._lHandW);
      if (isReloading) {
        // Left hand reaches down to mag pouch and slams back into receiver
        const magDip = Math.max(0, Math.sin(this.reloadAnimTime * 5.2));
        this._lHandW.y -= magDip * 0.32;
        this._lHandW.z += magDip * 0.12;
      }
      this.rightElbowHint.getWorldPosition(this._rElbowW);
      this.leftElbowHint.getWorldPosition(this._lElbowW);
      poseArmsToHoldWeapon(
        this.skinnedModel,
        this._rHandW,
        this._lHandW,
        this._rElbowW,
        this._lElbowW,
      );
    }

    // Distance-synced leg stride (fallback rig)
    if (grounded && horizontalSpeed > 0.35) {
      this.stridePhase += horizontalSpeed * dt * (isSprinting ? 2.1 : 1.85);
      const swingAmp = clamp(horizontalSpeed / 7.5, 0.15, 0.85);
      this.leftLegPivot.rotation.x = Math.sin(this.stridePhase) * swingAmp;
      this.rightLegPivot.rotation.x = -Math.sin(this.stridePhase) * swingAmp;
    } else {
      const airPose = grounded ? 0 : 0.35;
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, airPose, 10, dt);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, -airPose * 0.5, 10, dt);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.skinnedModel?.mixer.stopAllAction();
    for (const m of this.ownedMaterials) m.dispose();
    for (const m of this.weaponMaterials) m.dispose();
    disposeObjectSafe(this.root);
  }
}
