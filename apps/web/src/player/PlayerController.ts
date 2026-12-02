import * as THREE from 'three';
import type { AudioEngine } from '../audio/AudioEngine';
import { PLAYER_MODELS } from '../data/PlayerModels';
import { hasPerk } from '../data/PerksAndMutators';
import type { InputSnapshot } from '../input/InputManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type {
  CameraMode,
  GameSettings,
  MutatorId,
  PerkId,
  PlayerModelDefinition,
  Vec3Tuple,
} from '../types/game';
import { applyArmorAndHealthDamage, computeSlideSpeed } from '../utils/GameRules';
import { clamp, damp } from '../utils/MathUtils';
import {
  computeWallKickVelocity,
  computeWallRunCameraRoll,
  createInitialJetpackState,
  stepJetpackState,
  type JetpackState,
} from '../utils/TacticalExpansionLogic';

const STAND_HEIGHT = 1.8;
const CROUCH_HEIGHT = 1.15;
const STAND_EYE_OFFSET = 1.62;
const CROUCH_EYE_OFFSET = 0.98;
const PLAYER_RADIUS = 0.38;

const WALK_SPEED = 6.2;
const SPRINT_SPEED = 9.4;
const CROUCH_SPEED = 3.6;
const GRAVITY = 27.5;
const JUMP_VELOCITY = 9.4;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.16;

export class PlayerController {
  public position: Vec3Tuple = { x: 0, y: 0, z: 34 };
  public velocity: Vec3Tuple = { x: 0, y: 0, z: 0 };
  public yaw = 0;
  public pitch = 0;

  public operator: PlayerModelDefinition = PLAYER_MODELS[0];
  public health = 100;
  public maxHealth = 100;
  public armor = 50;
  public maxArmor = 50;
  public overdriveTimer = 0;
  public quadDamageTimer = 0;

  public damageTakenTotal = 0;
  public grounded = true;
  public isCrouching = false;
  public isSprinting = false;
  public isSliding = false;
  public horizontalSpeed = 0;

  private slideTimer = 0;
  private slideCooldown = 0;
  private slideDirX = 0;
  private slideDirZ = -1;
  private slideDustAccum = 0;

  // Juice & tactile feedback state
  public damageFlash = 0;
  public damageDirectionAngle: number | null = null;
  private damageDirTimer = 0;
  private trauma = 0;
  private landingDip = 0;
  private bobPhase = 0;
  private bobOffsetY = 0;
  private bobOffsetX = 0;
  private currentEyeHeight = STAND_EYE_OFFSET;
  private currentBodyHeight = STAND_HEIGHT;
  private currentFovOffset = 0;
  private currentFov = 80;
  private smoothTpsDistance = 2.85;

  // Coyote & jump buffer
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private airTime = 0;
  private wasGrounded = true;
  private lastStepSin = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;

  // Weapon sway values exposed to WeaponSystem
  public swayX = 0;
  public swayY = 0;
  public leanAmount = 0; // -1 (left) .. +1 (right)
  private timeSinceDamage = 99;
  private activePerks: PerkId[] = [];
  private activeMutators: MutatorId[] = [];
  private levelGravityMult = 1.0;
  private hazardGravityMult = 1.0;
  private extraSpeedMult = 1.0;
  private extraAirJumpsMax = 0;
  private airJumpsRemaining = 0;
  private jetpackState: JetpackState = createInitialJetpackState();
  public isWallRunning = false;
  public wallRunSide: -1 | 0 | 1 = 0;
  private wallRunNormalX = 0;
  private wallRunNormalZ = 0;
  private wallRunCooldown = 0;
  private smoothWallRoll = 0;
  private jetpackActive = false;
  public isCloaked = false;
  public isDowned = false;
  public isPlating = false;
  public isVaulting = false;
  private vaultTimer = 0;
  private vaultDuration = 0.28;
  private vaultStart: Vec3Tuple = { x: 0, y: 0, z: 0 };
  private vaultEnd: Vec3Tuple = { x: 0, y: 0, z: 0 };

  public setModifiers(perks: PerkId[], mutators: MutatorId[]): void {
    this.activePerks = [...perks];
    this.activeMutators = [...mutators];
  }

  public setLevelGravity(mult: number): void {
    this.levelGravityMult = clamp(mult, 0.35, 1.5);
  }

  public setHazardGravity(mult: number): void {
    this.hazardGravityMult = clamp(mult, 0.35, 1.5);
  }

  public setGauntletMobility(extraAirJumps: number, speedBonusMult: number): void {
    this.extraAirJumpsMax = Math.max(0, Math.min(2, Math.floor(extraAirJumps)));
    this.extraSpeedMult = clamp(speedBonusMult, 1.0, 1.8);
  }

  public applyLaunchVelocity(vel: Vec3Tuple): void {
    this.velocity.x = vel.x;
    this.velocity.y = vel.y;
    this.velocity.z = vel.z;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.airTime = 0;
    this.airJumpsRemaining = this.extraAirJumpsMax;
  }

  public boostMaxStats(extraHp: number, extraArmor: number): void {
    this.maxHealth += extraHp;
    this.maxArmor += extraArmor;
    this.health = Math.min(this.maxHealth, this.health + extraHp);
    this.armor = this.maxArmor;
  }

  public startVault(landingPos: Vec3Tuple): void {
    this.isVaulting = true;
    this.vaultTimer = 0;
    this.vaultStart = { ...this.position };
    this.vaultEnd = { ...landingPos };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.isSliding = false;
    this.grounded = false;
  }

  public setExternalPosition(pos: Vec3Tuple, physics: PhysicsWorld): void {
    this.position = { ...pos };
    this.velocity = { x: 0, y: 0, z: 0 };
    physics.setPlayerHeight(this.currentBodyHeight, this.position);
  }

  private readonly _cameraEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  public setOperator(op: PlayerModelDefinition, refillStats = false): void {
    this.operator = op;
    this.maxHealth = op.maxHealth;
    this.maxArmor = op.maxArmor;
    if (refillStats) {
      this.health = this.maxHealth;
      this.armor = this.maxArmor;
    } else {
      this.health = Math.min(this.health, this.maxHealth);
      this.armor = Math.min(this.armor, this.maxArmor);
    }
  }

  public reset(
    spawn: Vec3Tuple,
    spawnYaw: number,
    physics: PhysicsWorld,
    operator: PlayerModelDefinition,
  ): void {
    this.operator = operator;
    this.maxHealth = operator.maxHealth;
    this.maxArmor = operator.maxArmor;
    this.health = this.maxHealth;
    this.armor = this.maxArmor;
    this.overdriveTimer = 0;
    this.quadDamageTimer = 0;

    this.position = { ...spawn };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.yaw = spawnYaw;
    this.pitch = 0;
    this.damageTakenTotal = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.isCrouching = false;
    this.isSprinting = false;
    this.isSliding = false;
    this.slideTimer = 0;
    this.slideCooldown = 0;
    this.slideDustAccum = 0;
    this.horizontalSpeed = 0;
    this.damageFlash = 0;
    this.damageDirectionAngle = null;
    this.damageDirTimer = 0;
    this.trauma = 0;
    this.landingDip = 0;
    this.bobPhase = 0;
    this.bobOffsetX = 0;
    this.bobOffsetY = 0;
    this.currentEyeHeight = STAND_EYE_OFFSET;
    this.currentBodyHeight = STAND_HEIGHT;
    this.currentFovOffset = 0;
    this.smoothTpsDistance = 2.85;
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.airTime = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.leanAmount = 0;
    this.timeSinceDamage = 99;
    this.hazardGravityMult = 1.0;
    this.extraSpeedMult = 1.0;
    this.extraAirJumpsMax = 0;
    this.airJumpsRemaining = 0;
    this.isCloaked = false;
    this.isDowned = false;
    this.isPlating = false;
    this.isVaulting = false;
    this.vaultTimer = 0;

    physics.createPlayerCapsule(this.position, PLAYER_RADIUS, STAND_HEIGHT);
  }

  public addCameraRecoil(pitchKick: number, yawKick: number): void {
    this.recoilPitch = clamp(this.recoilPitch + pitchKick, 0, 0.24);
    this.recoilYaw = clamp(this.recoilYaw + yawKick, -0.14, 0.14);
  }

  public addTrauma(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  public takeDamage(
    amount: number,
    attackerPos: Vec3Tuple,
    audio: AudioEngine,
    isExplosive = false,
  ): boolean {
    if (this.health <= 0 || amount <= 0) return false;
    let scaledAmount = amount;
    if (isExplosive && hasPerk(this.activePerks, 'flak_jacket')) {
      scaledAmount = Math.max(1, Math.round(scaledAmount * 0.6));
    }
    if (this.activeMutators.includes('one_hit_tactical')) {
      scaledAmount = Math.round(scaledAmount * 2.8);
    }
    this.timeSinceDamage = 0;
    const result = applyArmorAndHealthDamage(this.health, this.armor, scaledAmount);
    this.health = result.health;
    this.armor = result.armor;
    this.damageTakenTotal += scaledAmount;
    this.damageFlash = clamp(this.damageFlash + 0.65, 0, 1);
    this.addTrauma(0.45);
    audio.playPlayerHurt();

    const dx = attackerPos.x - this.position.x;
    const dz = attackerPos.z - this.position.z;
    const worldAngleToAttacker = Math.atan2(dx, -dz);
    this.damageDirectionAngle = worldAngleToAttacker + this.yaw;
    this.damageDirTimer = 1.1;

    return this.health <= 0;
  }

  public syncAuthoritativeHit(
    nextHp: number,
    nextArmor: number,
    damageApplied: number,
    attackerPos: Vec3Tuple,
    audio: AudioEngine,
  ): void {
    this.timeSinceDamage = 0;
    this.health = Math.max(0, Math.min(this.maxHealth, nextHp));
    this.armor = Math.max(0, Math.min(this.maxArmor, nextArmor));
    this.damageTakenTotal += Math.max(0, damageApplied);
    this.damageFlash = clamp(this.damageFlash + 0.65, 0, 1);
    this.addTrauma(0.45);
    audio.playPlayerHurt();

    const dx = attackerPos.x - this.position.x;
    const dz = attackerPos.z - this.position.z;
    const worldAngleToAttacker = Math.atan2(dx, -dz);
    this.damageDirectionAngle = worldAngleToAttacker + this.yaw;
    this.damageDirTimer = 1.1;
  }

  public heal(amount: number): boolean {
    if (this.health >= this.maxHealth || this.health <= 0) return false;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return true;
  }

  public addArmor(amount: number): boolean {
    if (this.armor >= this.maxArmor || this.health <= 0) return false;
    this.armor = Math.min(this.maxArmor, this.armor + amount);
    return true;
  }

  public activateOverdrive(seconds: number): void {
    this.overdriveTimer = Math.max(this.overdriveTimer, seconds);
  }

  public activateQuadDamage(seconds: number): void {
    this.quadDamageTimer = Math.max(this.quadDamageTimer, seconds);
  }

  public getEyePosition(): Vec3Tuple {
    return {
      x: this.position.x,
      y: this.position.y + this.currentEyeHeight,
      z: this.position.z,
    };
  }

  public getJetpackHud(): {
    fuelPct: number;
    active: boolean;
    wallRunning: boolean;
    wallSide: -1 | 0 | 1;
  } {
    return {
      fuelPct: Math.round(this.jetpackState.fuel),
      active: this.jetpackActive,
      wallRunning: this.isWallRunning,
      wallSide: this.wallRunSide,
    };
  }

  public applyForwardLunge(speed: number): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.velocity.x += -sinY * speed;
    this.velocity.z += -cosY * speed;
  }

  public update(
    dt: number,
    realDt: number,
    input: InputSnapshot,
    settings: GameSettings,
    physics: PhysicsWorld,
    audio: AudioEngine,
    camera: THREE.PerspectiveCamera,
    setFov: (fov: number) => void,
    adsFactor: number,
    adsZoomMult: number,
    cameraMode: CameraMode,
    onFootstep?: (pos: Vec3Tuple, sprinting: boolean) => void,
  ): void {
    // Scale mouse look sensitivity smoothly when zoomed in through a scope,
    // while keeping controller look independent of mouseSensitivity.
    const effectiveZoom = 1 + (adsZoomMult - 1) * adsFactor;
    const zoomDiv = Math.max(1, Math.sqrt(effectiveZoom));
    const mouseSens = (0.0022 * settings.mouseSensitivity) / zoomDiv;
    const gamepadSens = 0.0022 / zoomDiv;
    const ySign = settings.invertY ? 1 : -1;
    const totalYawDelta =
      input.lookDeltaX * mouseSens + input.gamepadLookDeltaX * gamepadSens;
    const totalPitchDelta =
      (input.lookDeltaY * mouseSens + input.gamepadLookDeltaY * gamepadSens) * ySign;
    this.yaw -= totalYawDelta;
    this.pitch = clamp(
      this.pitch + totalPitchDelta,
      -Math.PI * 0.46,
      Math.PI * 0.46,
    );

    // Smoothly track mouse/controller sway for weapon viewmodel
    const swayScale = 1 - adsFactor * 0.72;
    const swayInputX = input.lookDeltaX + input.gamepadLookDeltaX * 0.45;
    const swayInputY = input.lookDeltaY + input.gamepadLookDeltaY * 0.45;
    this.swayX = damp(
      this.swayX,
      clamp(-swayInputX * 0.0012 * swayScale, -0.055, 0.055),
      14,
      realDt,
    );
    this.swayY = damp(
      this.swayY,
      clamp(swayInputY * 0.0012 * swayScale, -0.045, 0.045),
      14,
      realDt,
    );

    this.recoilPitch = damp(this.recoilPitch, 0, 12, realDt);
    this.recoilYaw = damp(this.recoilYaw, 0, 12, realDt);

    this.damageFlash = Math.max(0, this.damageFlash - realDt * 2.2);
    this.trauma = Math.max(0, this.trauma - realDt * 2.4);
    if (this.damageDirTimer > 0) {
      this.damageDirTimer -= realDt;
      if (this.damageDirTimer <= 0) this.damageDirectionAngle = null;
    }

    if (dt > 0) {
      this.timeSinceDamage += dt;
      if (this.overdriveTimer > 0) {
        this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      }
      if (this.quadDamageTimer > 0) {
        this.quadDamageTimer = Math.max(0, this.quadDamageTimer - dt);
      }
      const fastRegenBonus =
        hasPerk(this.activePerks, 'fast_regen') && this.timeSinceDamage >= 3.5 ? 6 : 0;
      const totalRegen = (this.operator.regenPerSec ?? 0) + fastRegenBonus;
      if (totalRegen > 0 && this.health > 0 && this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, this.health + totalRegen * dt);
      }

      if (this.slideCooldown > 0) {
        this.slideCooldown = Math.max(0, this.slideCooldown - dt);
      }

      // Horizontal movement wish vector
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      let wishX = -sinY * input.moveForward + cosY * input.moveRight;
      let wishZ = -cosY * input.moveForward - sinY * input.moveRight;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 0.001) {
        wishX /= wishLen;
        wishZ /= wishLen;
      }

      // Active parkour ledge vault interpolation
      if (this.isVaulting) {
        this.vaultTimer += dt;
        const p = clamp(this.vaultTimer / this.vaultDuration, 0, 1);
        const smooth = p * p * (3 - 2 * p);
        const arcY = Math.sin(p * Math.PI) * 0.32;
        this.position = {
          x: this.vaultStart.x + (this.vaultEnd.x - this.vaultStart.x) * smooth,
          y: this.vaultStart.y + (this.vaultEnd.y - this.vaultStart.y) * smooth + arcY,
          z: this.vaultStart.z + (this.vaultEnd.z - this.vaultStart.z) * smooth,
        };
        this.velocity = { x: 0, y: 0, z: 0 };
        physics.setPlayerHeight(STAND_HEIGHT, this.position);
        if (p >= 1) {
          this.isVaulting = false;
          this.position = { ...this.vaultEnd };
          this.grounded = true;
          this.landingDip = -0.06;
        }
      } else {
        // Tactical Slide initiation: Crouch while sprinting on ground
        if (
          !this.isDowned &&
          !this.isPlating &&
          !this.isSliding &&
          this.grounded &&
          this.isSprinting &&
          input.crouchJustPressed &&
          this.slideCooldown <= 0
        ) {
          this.isSliding = true;
          this.isCrouching = true;
          this.slideTimer = 0.62;
          this.slideCooldown = 0.9;
          this.slideDirX = wishLen > 0.1 ? wishX : -sinY;
          this.slideDirZ = wishLen > 0.1 ? wishZ : -cosY;
          this.slideDustAccum = 0;
          audio.playSlideWhoosh();
          onFootstep?.(this.position, true);
        }

        if (this.isSliding) {
          this.slideTimer -= dt;
          this.slideDustAccum += dt;
          if (this.slideDustAccum >= 0.11) {
            this.slideDustAccum = 0;
            onFootstep?.(this.position, true);
          }
          if (this.slideTimer <= 0 || !this.grounded || input.jumpJustPressed || this.isDowned) {
            this.isSliding = false;
          }
        }

        // Crouch & ceiling clearance check
        if (this.isDowned || input.crouch || this.isSliding) {
          this.isCrouching = true;
        } else if (this.isCrouching && physics.canStandAt(this.position, STAND_HEIGHT)) {
          this.isCrouching = false;
        }

        const targetBodyH = this.isCrouching ? CROUCH_HEIGHT : STAND_HEIGHT;
        this.currentBodyHeight = damp(this.currentBodyHeight, targetBodyH, 16, dt);
        physics.setPlayerHeight(this.currentBodyHeight, this.position);

        const targetEyeH = this.isDowned
          ? 0.64
          : this.isSliding
            ? CROUCH_EYE_OFFSET - 0.12
            : this.isCrouching
              ? CROUCH_EYE_OFFSET
              : STAND_EYE_OFFSET;
        this.currentEyeHeight = damp(this.currentEyeHeight, targetEyeH, 16, dt);

        const isAiming = adsFactor > 0.35;
        this.isSprinting =
          !this.isDowned &&
          !this.isPlating &&
          !this.isSliding &&
          input.sprint &&
          !this.isCrouching &&
          !isAiming &&
          input.moveForward > 0.1 &&
          wishLen > 0.1;

        const overdriveMult = this.overdriveTimer > 0 ? 1.28 : 1.0;
        const perkSpeedMult = hasPerk(this.activePerks, 'dead_silence') ? 1.12 : 1.0;
        const adsSpeedMult = 1 - adsFactor * 0.34;
        const plateSpeedMult = this.isPlating ? 0.68 : 1.0;
        if (this.isSliding) {
          const progress = clamp(1 - this.slideTimer / 0.62, 0, 1);
          const slideSpeed = computeSlideSpeed(
            SPRINT_SPEED * this.operator.speedMult * perkSpeedMult * overdriveMult * this.extraSpeedMult,
            progress,
          );
          this.velocity.x = this.slideDirX * slideSpeed;
          this.velocity.z = this.slideDirZ * slideSpeed;
        } else {
          const baseSpeed = this.isDowned
            ? 2.25
            : this.isCrouching
              ? CROUCH_SPEED
              : this.isSprinting
                ? SPRINT_SPEED
                : WALK_SPEED;
          const maxSpeed =
            baseSpeed *
            this.operator.speedMult *
            perkSpeedMult *
            overdriveMult *
            this.extraSpeedMult *
            adsSpeedMult *
            plateSpeedMult;

          const accel = this.grounded ? 15.0 : 4.2;
          this.velocity.x = damp(this.velocity.x, wishX * maxSpeed, accel, dt);
          this.velocity.z = damp(this.velocity.z, wishZ * maxSpeed, accel, dt);
        }

      // Jump with coyote time, input buffer, and Thruster Double Jump
        if (this.grounded) {
          this.coyoteTimer = COYOTE_TIME;
          this.airTime = 0;
          this.airJumpsRemaining = this.extraAirJumpsMax;
        } else {
          this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
          this.airTime += dt;
        }

        if (input.jumpJustPressed && !this.isDowned) {
          this.jumpBufferTimer = JUMP_BUFFER_TIME;
        } else {
          this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
        }

        const lowGrav = this.activeMutators.includes('low_gravity');
        const combinedGravMult =
          (lowGrav ? 0.48 : 1.0) * this.levelGravityMult * this.hazardGravityMult;
        const effGravity = GRAVITY * combinedGravMult;
        const effJumpVel =
          combinedGravMult < 0.85 ? JUMP_VELOCITY * (1 + (1 - combinedGravMult) * 0.22) : JUMP_VELOCITY;

        // Wall-Run detection (airborne + moving forward beside a vertical wall)
        this.wallRunCooldown = Math.max(0, this.wallRunCooldown - dt);
        this.isWallRunning = false;
        this.wallRunSide = 0;
        if (
          !this.grounded &&
          !this.isDowned &&
          this.airTime > 0.1 &&
          this.wallRunCooldown <= 0 &&
          input.moveForward > 0.25 &&
          Math.hypot(this.velocity.x, this.velocity.z) > 3.2
        ) {
          const rX = Math.cos(this.yaw);
          const rZ = -Math.sin(this.yaw);
          const chest = { x: this.position.x, y: this.position.y + 1.15, z: this.position.z };
          const hitL = physics.castWorldRay(chest, { x: -rX, y: 0, z: -rZ }, 0.92);
          const hitR = physics.castWorldRay(chest, { x: rX, y: 0, z: rZ }, 0.92);
          if (hitL && (!hitR || hitL.distance <= hitR.distance)) {
            this.isWallRunning = true;
            this.wallRunSide = -1;
            this.wallRunNormalX = hitL.normal.x;
            this.wallRunNormalZ = hitL.normal.z;
          } else if (hitR) {
            this.isWallRunning = true;
            this.wallRunSide = 1;
            this.wallRunNormalX = hitR.normal.x;
            this.wallRunNormalZ = hitR.normal.z;
          }
        }

        const wasGroundedBeforeMove = this.grounded;
        if (this.isWallRunning && input.jumpJustPressed) {
          const kick = computeWallKickVelocity(
            this.wallRunNormalX,
            this.wallRunNormalZ,
            -sinY,
            -cosY,
          );
          this.velocity.x = kick.vx;
          this.velocity.y = kick.vy;
          this.velocity.z = kick.vz;
          this.isWallRunning = false;
          this.wallRunSide = 0;
          this.wallRunCooldown = 0.34;
          this.jumpBufferTimer = 0;
          audio.playJump();
        } else if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
          this.velocity.y = effJumpVel;
          this.grounded = false;
          this.coyoteTimer = 0;
          this.jumpBufferTimer = 0;
          this.airTime = 0;
          this.landingDip = 0.04;
          audio.playJump();
        } else if (
          input.jumpJustPressed &&
          !this.isDowned &&
          !this.grounded &&
          this.coyoteTimer <= 0 &&
          this.airJumpsRemaining > 0
        ) {
          this.airJumpsRemaining--;
          this.velocity.y = effJumpVel * 0.94;
          this.airTime = 0;
          this.jumpBufferTimer = 0;
          this.landingDip = 0.05;
          audio.playJump();
        }

        // Rechargeable Short-Burst Jetpack Thruster (hold Space in mid-air)
        const jpStep = stepJetpackState(this.jetpackState, {
          dt,
          grounded: this.grounded,
          thrustRequested: input.jumpHeld && !this.isDowned && !this.isWallRunning,
          airTimeSec: this.airTime,
        });
        this.jetpackState = jpStep.state;
        this.jetpackActive = jpStep.state.active;

        const releaseGravityMult =
          !input.jumpHeld && this.airTime > 0.12 && this.velocity.y > 1.8 ? 1.38 : 1.0;

        if (!this.grounded) {
          if (this.isWallRunning) {
            // Smooth reduced-gravity wall glide + forward speed boost
            this.velocity.y = Math.max(-1.6, this.velocity.y - effGravity * 0.22 * dt);
            this.velocity.x = damp(this.velocity.x, -sinY * SPRINT_SPEED * 1.16, 8, dt);
            this.velocity.z = damp(this.velocity.z, -cosY * SPRINT_SPEED * 1.16, 8, dt);
          } else if (jpStep.thrustAccelY > 0) {
            this.velocity.y = clamp(
              this.velocity.y + (jpStep.thrustAccelY - effGravity * 0.68) * dt,
              -8,
              7.8,
            );
          } else {
            this.velocity.y = Math.max(-32, this.velocity.y - effGravity * releaseGravityMult * dt);
          }
        } else if (this.velocity.y <= 0) {
          this.velocity.y = -3.4;
        }

        const prevVy = this.velocity.y;
        const moveRes = physics.movePlayer(
          this.position,
          {
            x: this.velocity.x * dt,
            y: this.velocity.y * dt,
            z: this.velocity.z * dt,
          },
          wasGroundedBeforeMove && this.velocity.y <= 0,
        );
        this.position = moveRes.position;
        this.wasGrounded = wasGroundedBeforeMove;
        this.grounded = moveRes.grounded;

        if (moveRes.hitCeiling && this.velocity.y > 0) {
          this.velocity.y = 0;
        }

        if (this.grounded && !this.wasGrounded && prevVy < -3.0) {
          const impact = clamp((-prevVy - 3.0) / 14.0, 0.2, 1.0);
          this.landingDip = -0.14 * impact;
          this.addTrauma(0.16 * impact);
          audio.playLand(impact);
        }
      }

      // Distance-synced camera bob & footsteps
      this.horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.grounded && this.horizontalSpeed > 0.65) {
        const strideFreq = this.isSprinting ? 1.85 : this.isCrouching ? 2.2 : 1.75;
        this.bobPhase += this.horizontalSpeed * dt * strideFreq;
        const bobScale = (1 - adsFactor * 0.78) * (cameraMode === 'tps' ? 0.35 : 1);
        const bobAmp = (this.isSprinting ? 0.068 : this.isCrouching ? 0.025 : 0.042) * bobScale;
        this.bobOffsetY = damp(this.bobOffsetY, Math.sin(this.bobPhase * 2) * bobAmp, 16, dt);
        this.bobOffsetX = damp(this.bobOffsetX, Math.cos(this.bobPhase) * bobAmp * 0.7, 16, dt);

        const currentSin = Math.sin(this.bobPhase * 2);
        if (this.lastStepSin >= -0.75 && currentSin < -0.75) {
          audio.playFootstep(this.isSprinting);
          onFootstep?.(this.position, this.isSprinting);
        }
        this.lastStepSin = currentSin;
      } else {
        this.bobOffsetY = damp(this.bobOffsetY, 0, 12, dt);
        this.bobOffsetX = damp(this.bobOffsetX, 0, 12, dt);
      }

      this.landingDip = damp(this.landingDip, 0, 12, dt);

      // Dynamic FOV combining Base FOV, ADS Zoom, and Sprint/Overdrive offset
      const sprintBoost = this.isSprinting ? 6.0 : this.overdriveTimer > 0 ? 4.5 : this.isCrouching ? -3.0 : 0;
      this.currentFovOffset = damp(this.currentFovOffset, sprintBoost * (1 - adsFactor), 10, dt);
      const targetFov = clamp((settings.fov + this.currentFovOffset) / effectiveZoom, 14, 110);
      this.currentFov = damp(this.currentFov, targetFov, 16, dt);
      setFov(this.currentFov);
    }

    // Smooth tactical lean/peek (-1 left .. +1 right) disabled while sprinting/sliding
    const desiredLean = !this.isSprinting && !this.isSliding ? input.leanDir : 0;
    this.leanAmount = damp(this.leanAmount, desiredLean, 12, realDt);
    if (Math.abs(this.leanAmount) < 0.005) this.leanAmount = 0;

    // Apply final camera transform (FPS eye vs TPS over-the-right-shoulder with wall pull-in)
    const shakeMag = this.trauma * this.trauma;
    const shakePitch = Math.sin(performance.now() * 0.047) * 0.028 * shakeMag;
    const shakeYaw = Math.cos(performance.now() * 0.053) * 0.024 * shakeMag;
    const shakeRoll = Math.sin(performance.now() * 0.061) * 0.032 * shakeMag;
    const strafeRoll = -input.moveRight * 0.015 * (1 - adsFactor * 0.75);
    const slideRoll = this.isSliding ? 0.11 : 0;
    const leanRoll = -this.leanAmount * 0.13; // ~7.5 deg tactical peek tilt
    this.smoothWallRoll = damp(
      this.smoothWallRoll,
      computeWallRunCameraRoll(this.wallRunSide),
      10,
      realDt,
    );

    const finalPitch = clamp(
      this.pitch + this.recoilPitch + shakePitch,
      -Math.PI * 0.46,
      Math.PI * 0.46,
    );
    const finalYaw = this.yaw + this.recoilYaw + shakeYaw;

    this._cameraEuler.set(
      finalPitch,
      finalYaw,
      strafeRoll + shakeRoll + slideRoll + leanRoll + this.smoothWallRoll,
      'YXZ',
    );
    camera.quaternion.setFromEuler(this._cameraEuler);

    // Wall-clip-safe lateral peek offset (+0.42m right / -0.42m left)
    let safeLeanDist = 0;
    const rightVecX = Math.cos(this.yaw);
    const rightVecZ = -Math.sin(this.yaw);
    const baseEyeY = this.position.y + this.currentEyeHeight + this.bobOffsetY + this.landingDip;
    if (Math.abs(this.leanAmount) > 0.01) {
      const leanSign = Math.sign(this.leanAmount);
      const desiredDist = Math.abs(this.leanAmount) * 0.42;
      const leanHit = physics.castWorldRay(
        { x: this.position.x, y: baseEyeY, z: this.position.z },
        { x: rightVecX * leanSign, y: 0, z: rightVecZ * leanSign },
        desiredDist + 0.24,
      );
      const clampedDist = leanHit ? Math.max(0, leanHit.distance - 0.24) : desiredDist;
      safeLeanDist = leanSign * clampedDist;
    }

    const eyeX = this.position.x + rightVecX * (this.bobOffsetX + safeLeanDist);
    const eyeY = baseEyeY - Math.abs(this.leanAmount) * 0.06;
    const eyeZ = this.position.z + rightVecZ * (this.bobOffsetX + safeLeanDist);

    if (cameraMode === 'fps') {
      camera.position.set(eyeX, eyeY, eyeZ);
    } else {
      // TPS Over-the-right-shoulder camera with smooth ADS zoom-in & wall collision pull-in
      const desiredBack = 2.95 - adsFactor * 1.45;
      const shoulderRight = 0.64 - adsFactor * 0.12;
      const shoulderUp = 0.24 - (this.isCrouching ? 0.14 : 0);

      // Anchor slightly above right shoulder
      const rightX = Math.cos(finalYaw);
      const rightZ = -Math.sin(finalYaw);
      const anchorX = this.position.x + rightX * shoulderRight;
      const anchorY = eyeY + shoulderUp;
      const anchorZ = this.position.z + rightZ * shoulderRight;

      // Backward vector opposite to camera look direction
      const cosP = Math.cos(finalPitch);
      const backDirX = Math.sin(finalYaw) * cosP;
      const backDirY = -Math.sin(finalPitch);
      const backDirZ = Math.cos(finalYaw) * cosP;

      // First ensure shoulder anchor itself isn't inside a wall
      const shoulderHit = physics.castWorldRay(
        { x: this.position.x, y: eyeY, z: this.position.z },
        { x: rightX, y: 0, z: rightZ },
        shoulderRight + 0.22,
      );
      const safeRight = shoulderHit ? Math.max(0.08, shoulderHit.distance - 0.22) : shoulderRight;
      const safeAnchor: Vec3Tuple = {
        x: this.position.x + rightX * safeRight,
        y: anchorY,
        z: this.position.z + rightZ * safeRight,
      };

      // Raycast backward from safe anchor to prevent TPS camera clipping into walls/ceilings
      const camHit = physics.castWorldRay(
        safeAnchor,
        { x: backDirX, y: backDirY, z: backDirZ },
        desiredBack + 0.35,
      );
      const clampedBack = camHit ? clamp(camHit.distance - 0.3, 0.55, desiredBack) : desiredBack;
      this.smoothTpsDistance = damp(
        this.smoothTpsDistance,
        clampedBack,
        clampedBack < this.smoothTpsDistance ? 26 : 10,
        realDt,
      );

      camera.position.set(
        safeAnchor.x + backDirX * this.smoothTpsDistance,
        Math.max(this.position.y + 0.45, safeAnchor.y + backDirY * this.smoothTpsDistance),
        safeAnchor.z + backDirZ * this.smoothTpsDistance,
      );
    }
  }
}
