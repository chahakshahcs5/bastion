import { getPlayerModelById } from '../data/PlayerModels';
import { WEAPONS_CATALOG, getWeaponById } from '../data/WeaponsCatalog';
import { getLevelTier } from '../data/WorldsCatalog';
import type { InputSnapshot } from '../input/InputManager';
import type { Vec3Tuple } from '../types/game';
import { saveProgression } from '../utils/EconomySystem';
import { evaluateMatchOutcome } from '../utils/GameRules';
import { drawGauntletCards } from '../utils/GameplayFeaturesLogic';
import { clamp } from '../utils/MathUtils';
import {
  FINAL_KILLCAM_TIMESCALE,
  OVERCLOCK_COSTS,
  createFinalKillcamState,
  upgradeWeaponOverclock,
} from '../utils/NextWaveLogic';
import { isBlockedByRiotShield } from '../utils/TacticalExpansionLogic';
import {
  LAST_STAND_BLEEDOUT_SEC,
  SELF_REVIVE_DURATION_SEC,
  applyArmorPlateRestore,
  applySelfReviveRecovery,
  findVaultTarget,
} from '../utils/TacticalSystemsLogic';
import { MYSTERY_BOX_COST } from '../world/ObjectiveManager';
import { MAX_SURVIVAL_WAVES, type EngineContext } from './EngineContext';
import { applyReticleAimAssistAndAutoFire } from './EngineTelemetryHelpers';

export interface PlayerAndInteractiveResult {
  droneActive: boolean;
  takedownTarget: { id: string; label: string } | null;
}

export function stepPlayerAndInteractive(
  ctx: EngineContext,
  simDt: number,
  realDt: number,
  inputSnap: InputSnapshot,
): PlayerAndInteractiveResult {
  const { state } = ctx;
  const settings = ctx.getSettings();
  const builtWorld = ctx.getBuiltWorld();
  const prevDamageTaken = ctx.player.damageTakenTotal;
  const droneActive = ctx.nextWave.isDroneActive();
  const ridingInteractive =
    ctx.interactive.isDrivingVehicle ||
    ctx.interactive.isMountedOnTurret ||
    ctx.interactive.isZiplining ||
    droneActive;

  // Armor Plating channel progression [H]
  if (state.platingTimer > 0) {
    ctx.player.isPlating = true;
    if (state.isDowned || inputSnap.fireJustPressed) {
      state.platingTimer = 0;
      ctx.player.isPlating = false;
    } else {
      state.platingTimer -= simDt;
      if (state.platingTimer <= 0) {
        state.platingTimer = 0;
        ctx.player.isPlating = false;
        const res = applyArmorPlateRestore(
          ctx.player.armor,
          ctx.player.maxArmor,
          state.armorPlates,
        );
        ctx.player.armor = res.armor;
        state.armorPlates = res.armorPlates;
        ctx.audio.playPickup('armor');
        ctx.showPickupNotice(`ARMOR PLATE INSERTED (+${res.restored} ARMOR)`);
      }
    }
  } else {
    ctx.player.isPlating = false;
  }

  // Parkour Ledge Vaulting on [Space] near 0.55m-1.85m obstacles
  if (
    !ridingInteractive &&
    !state.isDowned &&
    !ctx.player.isVaulting &&
    !ctx.nextWave.isGrappling() &&
    inputSnap.jumpJustPressed
  ) {
    const fwdX = -Math.sin(ctx.player.yaw);
    const fwdZ = -Math.cos(ctx.player.yaw);
    const vault = findVaultTarget(ctx.player.position, fwdX, fwdZ, builtWorld.boxes);
    if (vault.canVault && vault.landingPos) {
      ctx.player.startVault(vault.landingPos);
      ctx.audio.playJump();
    }
  }

  // Active Grapple Hook pull physics
  if (ctx.nextWave.isGrappling()) {
    const pull = ctx.nextWave.stepActiveGrapple(ctx.player.position, simDt);
    if (pull) {
      ctx.player.setExternalPosition(pull.nextPos, ctx.physics);
      if (pull.finished) {
        ctx.player.applyLaunchVelocity({ x: 0, y: 3.4, z: 0 });
      }
    }
  }

  if (!ridingInteractive) {
    ctx.player.update(
      simDt,
      realDt,
      inputSnap,
      settings,
      ctx.physics,
      ctx.audio,
      ctx.renderEngine.camera,
      (fov) => ctx.renderEngine.setFov(fov),
      ctx.weapon.adsFactor,
      ctx.weapon.getCurrentZoomMult(),
      settings.cameraMode,
      (pos, sprinting) => {
        if (sprinting) ctx.vfx.spawnFootstepDust(pos);
      },
    );
  } else if (droneActive) {
    if (inputSnap.fireJustPressed) {
      ctx.nextWave.detonateDrone((pos, radius, damage) => {
        ctx.vfx.spawnExplosion(pos, radius);
        ctx.audio.playExplosion();
        ctx.player.addTrauma(0.5);
        ctx.applyRadialExplosion(pos, radius, damage, 'FPV Micro-Drone', 'fpv_drone');
        ctx.showPickupNotice('FPV DRONE DETONATED!');
      });
    }
  } else {
    const sensScale = settings.mouseSensitivity * 0.0022;
    ctx.player.yaw -= inputSnap.lookDeltaX * sensScale;
    ctx.player.pitch = clamp(
      ctx.player.pitch - inputSnap.lookDeltaY * sensScale * (settings.invertY ? -1 : 1),
      -Math.PI * 0.42,
      Math.PI * 0.42,
    );
    ctx.renderEngine.camera.rotation.order = 'YXZ';
    ctx.renderEngine.camera.rotation.set(ctx.player.pitch, ctx.player.yaw, 0);
    if (ctx.interactive.isMountedOnTurret || ctx.interactive.isZiplining) {
      const eye = ctx.player.getEyePosition();
      ctx.renderEngine.camera.position.set(eye.x, eye.y, eye.z);
    }
  }

  // Interactive Arena Mechanics
  const interEvents = ctx.interactive.update(
    simDt,
    realDt,
    inputSnap,
    ctx.player,
    ctx.renderEngine.camera,
    ctx.physics,
    ctx.audio,
    ctx.vfx,
  );
  if (interEvents.notice) {
    ctx.showPickupNotice(interEvents.notice);
  }
  if (interEvents.terminalHackedPos) {
    ctx.awardCredits(200);
    state.score += 250;
    ctx.gadgets.deployGadget(
      'turret',
      ctx.player,
      ctx.renderEngine.camera,
      ctx.physics,
      ctx.vfx,
      ctx.audio,
    );
  }
  if (interEvents.hazardEmpTriggered) {
    ctx.enemies.stunEnemiesInRadius({ x: 0, y: 0, z: 0 }, 55, 3.2);
  }
  if (interEvents.hazardDamagePlayer && interEvents.hazardDamagePlayer > 0) {
    ctx.player.takeDamage(interEvents.hazardDamagePlayer, { x: 0, y: 0, z: -4 }, ctx.audio);
  }
  if (interEvents.turretFiredOrigin && interEvents.turretFiredDir) {
    ctx.fireHeavyMountedShot(interEvents.turretFiredOrigin, interEvents.turretFiredDir, 38, false);
  }
  if (interEvents.vehicleCannonOrigin && interEvents.vehicleCannonDir) {
    ctx.fireHeavyMountedShot(
      interEvents.vehicleCannonOrigin,
      interEvents.vehicleCannonDir,
      165,
      true,
    );
  }

  if (ctx.player.damageTakenTotal > prevDamageTaken) {
    state.lastCombatActivityTime = state.matchElapsed;
    ctx.input.rumble(140, 0.35, 0.65);
  }

  if (state.bootCamp.active && !state.bootCamp.completed) {
    if (ctx.player.horizontalSpeed > 2.5) state.bootCamp.steps.moveSprint = true;
    if (inputSnap.aimHeld || ctx.weapon.adsFactor > 0.4) state.bootCamp.steps.aimAds = true;
    if (inputSnap.slotSwitchIndex !== null || inputSnap.wheelDelta !== 0) {
      state.bootCamp.steps.switchWeapon = true;
    }
    ctx.checkBootCampCompletion();
  }

  // Optional Soft Aim Assist & Auto-Fire
  state.autoFireLocked = false;
  if (simDt > 0 && !ridingInteractive && (settings.aimAssistEnabled || settings.autoFireEnabled)) {
    const locked = applyReticleAimAssistAndAutoFire({
      dt: simDt,
      settings,
      camera: ctx.renderEngine.camera,
      camDirScratch: ctx.scratchCamDir,
      player: ctx.player,
      enemies: ctx.enemies,
      boss: ctx.boss,
      physics: ctx.physics,
      weaponBusy: ctx.weapon.isReloading || ctx.weapon.isMeleeActive(),
      inputSnap,
    });
    if (locked) state.autoFireLocked = true;
  }

  // Sync TPS 3D Operator Avatar
  ctx.syncAvatarWeapon();
  ctx.playerAvatar.update(
    realDt,
    ctx.player.position,
    ctx.player.yaw,
    ctx.player.pitch,
    ctx.player.horizontalSpeed,
    ctx.player.grounded,
    ctx.player.isCrouching || ctx.player.isSliding,
    ctx.player.isSprinting,
    ctx.weapon.isReloading,
  );
  ctx.playerAvatar.setVisible(settings.cameraMode === 'tps' && !ctx.interactive.isDrivingVehicle);

  const takedownTarget = !ridingInteractive
    ? ctx.enemies.findRearTakedownTarget(ctx.player.position, ctx.player.isCloaked)
    : null;
  state.rearTakedownReady = Boolean(takedownTarget);

  return { droneActive, takedownTarget };
}

/**
 * Updates objectives, Next-Wave arena systems, scorestreaks, squad allies,
 * tactical expansion (A-Wall/C4/Bounties/Boss Raid/Missiles/Jump Pads),
 * enemy & boss AI, Last Stand, wave escalation, pickups, and match outcome.
 * Returns true if the tick terminated early (gauntlet draft / killcam / match end).
 */
export function stepWorldSystemsAndEnemies(
  ctx: EngineContext,
  simDt: number,
  realDt: number,
  inputSnap: InputSnapshot,
  takedownTarget: { id: string; label: string } | null,
  droneActive: boolean,
): boolean {
  const { state } = ctx;
  const settings = ctx.getSettings();
  const activeWeaponDef = ctx.weapon.getActiveDefinition();

  const isMp = Boolean(state.activeMpRoom);
  const isPvp = state.activeMpRoom?.mode === 'pvp';
  const isCoop = state.activeMpRoom?.mode === 'coop';
  const isCoopHost = !isMp || (isCoop && state.activeMpRoom?.hostId === ctx.mpClient.playerId);

  // Objectives (Domination, Defusal, Extraction, Escort Payload, KOTH, Infected Horde)
  if (state.worldId !== 'target_range') {
    ctx.objectives.update(
      simDt,
      ctx.player.position,
      inputSnap.interactHeld,
      inputSnap.interactJustPressed,
      ctx.enemies.getAlivePositions(),
      ctx.getProgression().credits,
      ctx.audio,
      {
        onDomCaptured: (pointId) => {
          ctx.awardCredits(150);
          state.score += 200;
          ctx.showPickupNotice(`ZONE ${pointId} CAPTURED (+$150 CR)`);
        },
        onBombDefused: () => {
          if (ctx.objectives.bombTimerSec <= 20) {
            state.clutchDefuseRun = true;
          }
          ctx.awardCredits(500);
          state.score += 800;
          ctx.showPickupNotice('C4 EXPLOSIVE DEFUSED!');
        },
        onIntelCollected: (collected, total) => {
          ctx.awardCredits(150);
          state.score += 250;
          ctx.showPickupNotice(
            collected >= total
              ? 'ALL INTEL SECURED — PROCEED TO EXTRACTION FLARE ZONE!'
              : `INTEL SECURED (${collected}/${total}) · +$150 CR`,
          );
        },
        onExtractionComplete: () => {
          ctx.awardCredits(600);
          state.score += 1000;
          ctx.showPickupNotice('EXTRACTION COMPLETE!');
        },
        onEscortComplete: () => {
          ctx.awardCredits(600);
          state.score += 1000;
          ctx.showPickupNotice('PAYLOAD CONVOY DELIVERED!');
        },
        onKothRotated: (label) => {
          ctx.showPickupNotice(`HILL ROTATED — CAPTURE ${label}!`);
        },
        onBarricadeRepaired: () => {
          ctx.awardCredits(40);
          ctx.showPickupNotice('BARRICADE REPAIRED (+$40 CR)');
        },
        onMysteryBoxRoll: () => {
          const prog = ctx.getProgression();
          if (prog.credits < MYSTERY_BOX_COST) return;
          const next = { ...prog, credits: prog.credits - MYSTERY_BOX_COST };
          ctx.setProgression(next);
          saveProgression(next);
          ctx.callbacks.onProgressionSync({ ...next });
          const highTierPool = WEAPONS_CATALOG.filter(
            (w) => w.price >= 500 || w.category === 'lmg' || w.category === 'sniper',
          );
          const pick =
            highTierPool[Math.floor(Math.random() * highTierPool.length)] ?? WEAPONS_CATALOG[0];
          ctx.weapon.forceWeaponInSlot(ctx.weapon.activeSlot, pick.id);
          ctx.syncAvatarWeapon();
          ctx.audio.playStoreBuy();
          ctx.showPickupNotice(`MYSTERY BOX: EQUIPPED ${pick.name.toUpperCase()}!`);
        },
      },
    );
  }

  // Next-Wave Arena Systems: FPV Drone, Overclock Bench, Storm Zone, Floodlights & Day-Night Cycle
  const aliveEnemyTargets = ctx.enemies.getAliveTargets().map((t) => ({
    id: t.id,
    position: t.position,
    alive: true,
  }));
  const droneSens = settings.mouseSensitivity * 0.0022;
  const nwTick = ctx.nextWave.update(
    simDt,
    ctx.player.position,
    ctx.weather.flashlightEnabled,
    {
      forward: inputSnap.moveForward,
      right: inputSnap.moveRight,
      upDown: (inputSnap.jumpHeld ? 1 : 0) - (inputSnap.crouch ? 1 : 0),
      yawDelta: -inputSnap.lookDeltaX * droneSens,
      pitchDelta: -inputSnap.lookDeltaY * droneSens * (settings.invertY ? -1 : 1),
    },
    aliveEnemyTargets,
    inputSnap.interactJustPressed && !state.isDowned,
    (weaponId, tier) => {
      ctx.weapon.forceWeaponInSlot(ctx.weapon.activeSlot, weaponId);
      ctx.syncAvatarWeapon();
      state.armorPlates = Math.min(5, state.armorPlates + 1);
      ctx.awardCredits(120);
      ctx.audio.playStoreBuy();
      ctx.showPickupNotice(
        `${tier.toUpperCase()} CRATE: EQUIPPED ${getWeaponById(weaponId).name.toUpperCase()} + 1 ARMOR PLATE!`,
      );
    },
    (stormDmg) => {
      state.stormDmgAccum += stormDmg;
      if (state.stormDmgAccum >= 1) {
        const whole = Math.floor(state.stormDmgAccum);
        state.stormDmgAccum -= whole;
        ctx.player.takeDamage(whole, { x: 0, y: 0, z: 0 }, ctx.audio);
      }
    },
  );
  state.latestStormHud = nwTick.stormHud;
  if (ctx.nextWave.isDroneActive()) {
    ctx.nextWave.applyDroneCamera(ctx.renderEngine.camera);
  }

  if (settings.weather !== 'night' && settings.weather !== 'eclipse') {
    ctx.renderEngine.applyDayNightModulation(nwTick.darkness, nwTick.sunElevationRad);
  }

  // Weapon Overclock Bench [E]
  let benchPrompt: string | null = null;
  if (
    !state.isDowned &&
    !droneActive &&
    ctx.nextWave.isPlayerNearOverclockBench(ctx.player.position)
  ) {
    const curOc = ctx.weapon.getActiveOverclockState();
    if (curOc.tier < 2) {
      const nextTier = (curOc.tier + 1) as 1 | 2;
      const cost = OVERCLOCK_COSTS[nextTier];
      benchPrompt = `[E] OVERCLOCK ${activeWeaponDef.name.toUpperCase()} → MK.${nextTier === 1 ? 'II' : 'III'} ($${cost} CR)`;
      if (inputSnap.interactJustPressed) {
        const prog = ctx.getProgression();
        const res = upgradeWeaponOverclock(curOc, prog.credits, state.overclockCountRun);
        if (res.ok) {
          state.overclockCountRun++;
          const next = { ...prog, credits: prog.credits - res.cost };
          ctx.setProgression(next);
          saveProgression(next);
          ctx.callbacks.onProgressionSync({ ...next });
          ctx.weapon.setActiveWeaponOverclock(res.next);
          ctx.vfx.spawnEnergyRing(ctx.nextWave.benchPosition, 0xa855f7);
          ctx.audio.playStoreBuy();
          ctx.showPickupNotice(
            `OVERCLOCKED ${activeWeaponDef.name.toUpperCase()} TO MK.${res.next.tier === 2 ? 'III' : 'II'} (${res.next.element.toUpperCase()})!`,
          );
        } else if (res.error) {
          ctx.audio.playEmptyClick();
          ctx.showPickupNotice(res.error);
        }
      }
    } else {
      benchPrompt = `${activeWeaponDef.name.toUpperCase()} MAXED AT MK.III`;
    }
  }

  // Scorestreaks
  ctx.scorestreaks.update(
    simDt,
    ctx.player.position,
    () => {
      ctx.weapon.addReserveAmmoToAll(1.0);
      ctx.player.addArmor(50);
      state.armorPlates = Math.min(5, state.armorPlates + 2);
      state.selfReviveKits = Math.min(2, state.selfReviveKits + 1);
      ctx.awardCredits(350);
      ctx.audio.playStoreBuy();
      ctx.vfx.spawnEnergyRing(ctx.player.position, 0xf59e0b);
      ctx.showPickupNotice(
        'SUPPLY DROP COLLECTED: +FULL AMMO · +2 PLATES · +1 SELF-REVIVE · +$350 CR!',
      );
    },
    (pos, radius, damage) => {
      ctx.vfx.spawnExplosion(pos, radius);
      ctx.audio.playExplosion();
      ctx.player.addTrauma(0.42);
      ctx.applyRadialExplosion(pos, radius, damage, 'Carpet Airstrike', 'airstrike');
    },
  );

  // AI Friendly Squadmates (solo / offline modes only — disabled in MP PvP & Co-op)
  if (!isMp) {
    ctx.squadAllies.update(
      simDt,
      ctx.player.position,
      ctx.player.yaw,
      state.isDowned,
      aliveEnemyTargets,
      (enemyId, dmg, allyCallsign) => {
        const res = ctx.enemies.damageEnemy(enemyId, dmg, ctx.player.position);
        if (res.killed) {
          ctx.handleEnemyKilled(res, false, `${allyCallsign} Assist`, true);
        }
      },
      (deltaProg, allyCallsign) => {
        if (!state.isDowned) return;
        state.reviveProgress = clamp(state.reviveProgress + deltaProg, 0, 1);
        if (state.reviveProgress >= 1) {
          ctx.completePlayerRevive(`${allyCallsign} REVIVED YOU!`);
        }
      },
    );
  }

  // Tactical Expansion: A-Wall, Breach C4, Dynamic Bounties, 3-Phase Boss Raid, Homing Missiles & Jump Pads
  if (!state.isDowned && inputSnap.deployAWallJustPressed) {
    const awRes = ctx.tactical.deployAWall(ctx.player.position, ctx.player.yaw, ctx.audio);
    if (awRes.notice) ctx.showPickupNotice(awRes.notice);
  }
  const nearBreachDoor = ctx.tactical.findNearestBreachDoor(ctx.player.position, 4.6);
  const nearBountyPrompt = ctx.tactical.isNearInteractableBounty(ctx.player.position);

  if (
    !state.isDowned &&
    (inputSnap.breachC4JustPressed || (inputSnap.interactJustPressed && nearBreachDoor))
  ) {
    const c4Res = ctx.tactical.tryPlantBreachC4(ctx.player.position, ctx.audio);
    if (c4Res.notice) ctx.showPickupNotice(c4Res.notice);
  } else if (!state.isDowned && inputSnap.interactJustPressed && nearBountyPrompt) {
    const completed = ctx.tactical.tryInteractBounty(ctx.player.position);
    if (completed) {
      ctx.awardCredits(completed.rewardCredits);
      state.armorPlates = Math.min(5, state.armorPlates + completed.rewardPlates);
      state.score += 350;
      ctx.audio.playVoiceCallout('voObjectiveAchieved', true);
      ctx.vfx.spawnEnergyRing(ctx.player.position, 0x38bdf8);
      ctx.showPickupNotice(
        `BOUNTY COMPLETE: +$${completed.rewardCredits} CR · +${completed.rewardPlates} ARMOR PLATES!`,
      );
    }
  }

  ctx.tactical.update({
    dt: simDt,
    playerPos: ctx.player.position,
    physics: ctx.physics,
    audio: ctx.audio,
    getTargetPosById: (id) => {
      if (id === 'boss_titan' && ctx.boss.isActive()) {
        const bp = ctx.boss.getWorldPosition();
        return { x: bp.x, y: bp.y + 1.8, z: bp.z };
      }
      const gen = ctx.tactical.getLockableGeneratorTargets().find((g) => g.id === id);
      if (gen) return { x: gen.position.x, y: gen.position.y + 1.6, z: gen.position.z };
      const en = ctx.enemies.getAliveTargets().find((e) => e.id === id);
      return en ? { x: en.position.x, y: en.headY - 0.35, z: en.position.z } : null;
    },
    pickHvtEnemy: () => {
      const list = ctx.enemies.getAliveTargets();
      if (list.length === 0) return null;
      const pick = list[Math.floor(Math.random() * list.length)];
      return { id: pick.id, position: pick.position };
    },
    bossActivePos: ctx.boss.isActive() ? ctx.boss.getWorldPosition() : null,
    onBreachDetonated: (pos, isVaultDoor) => {
      ctx.vfx.spawnExplosion(pos, 7.8);
      ctx.vfx.spawnSurfaceDecal(pos, { x: 0, y: 1, z: 0 }, 'crack');
      ctx.player.addTrauma(0.55);
      ctx.applyRadialExplosion(pos, 7.5, 160, isVaultDoor ? 'Vault Breach C4' : 'Breach C4');
      ctx.showPickupNotice(
        isVaultDoor
          ? 'VAULT DOOR BREACHED — COLOSSUS RAID BOSS DEPLOYING!'
          : 'BLAST DOOR BREACHED — NEW FLANK ROUTE OPEN!',
      );
    },
    onVaultBreachedStartBoss: () => {
      if (!ctx.boss.isActive()) {
        const tier = getLevelTier(state.levelNumber);
        state.bossSpawnedThisMatch = true;
        ctx.boss.spawnBoss(
          { x: 0, y: 0, z: -22 },
          Math.max(1.4, tier.enemyHpMult * 1.45),
          ctx.audio,
          state.worldId,
        );
      }
    },
    onMissileDetonate: (pos, damage) => {
      ctx.vfx.spawnExplosion(pos, 7.4);
      ctx.vfx.spawnSurfaceDecal(pos, { x: 0, y: 1, z: 0 }, 'crack');
      ctx.audio.playExplosion();
      ctx.player.addTrauma(0.45);
      ctx.applyRadialExplosion(pos, 7.6, damage, 'Hydra Homing Missile');
      const genSplash = ctx.tactical.damageGeneratorsInRadius(pos, 7.6, damage, ctx.audio);
      for (const gp of genSplash.destroyedPositions) {
        ctx.vfx.spawnExplosion(gp, 6.0);
        ctx.awardCredits(200);
      }
      if (genSplash.phaseAdvancedTo2) {
        ctx.showPickupNotice('ALL SHIELD GENERATORS DESTROYED — BREACH VAULT DOOR [E] OR [.]!');
      }
    },
    onRaidShockwaveHitPlayer: (origin, damage) => {
      if (ctx.player.grounded && !state.isDowned) {
        ctx.player.takeDamage(damage, origin, ctx.audio);
        ctx.player.addTrauma(0.42);
        ctx.showPickupNotice('COLOSSUS SHOCKWAVE HIT — JUMP OR JETPACK OVER RING!');
      }
    },
    onJumpPadLaunch: () => {
      ctx.player.velocity.y = 16.5;
      ctx.player.grounded = false;
      ctx.audio.playJump();
      ctx.showPickupNotice('GRAV JUMP PAD LAUNCH!');
    },
    onNotice: (txt) => ctx.showPickupNotice(txt),
  });

  const breachPrompt = nearBreachDoor
    ? nearBreachDoor.armed
      ? `C4 DETONATING IN ${nearBreachDoor.fuseSec.toFixed(1)}s — STAND BACK!`
      : `[E] OR [.] PLANT BREACH C4 (${ctx.tactical.breachCharges} LEFT)`
    : null;

  let coopReviveTarget: { id: string; callsign: string; position: Vec3Tuple } | null = null;
  if (isCoop && !state.isDowned && ctx.player.health > 0 && !droneActive) {
    coopReviveTarget = ctx.remotePlayers.findNearestDownedAlly(ctx.player.position, 3.2);
    if (coopReviveTarget && inputSnap.interactJustPressed) {
      ctx.mpClient.sendCoopEvent({ kind: 'revive_player', targetId: coopReviveTarget.id });
      ctx.audio.playPickup('medkit');
      ctx.showPickupNotice(`REVIVING ${coopReviveTarget.callsign.toUpperCase()}!`);
    }
  }

  state.latestInteractionPrompt =
    isCoop && ctx.player.health <= 0 && !state.isDowned
      ? 'INCAPACITATED — REDEPLOYING ON WAVE CLEAR'
      : state.isDowned
        ? state.selfReviveKits > 0
          ? `[HOLD E] SELF-REVIVE KIT (${state.selfReviveKits} LEFT) · OR WAIT FOR SQUAD`
          : isCoop
            ? 'DOWNED — TEAMMATES CAN REVIVE YOU [E]!'
            : 'DOWNED — CALL SQUAD [K → REVIVE] TO RESCUE YOU!'
        : coopReviveTarget
          ? `[E] REVIVE ${coopReviveTarget.callsign.toUpperCase()}`
          : takedownTarget
            ? `[F] SILENT TAKEDOWN ${takedownTarget.label.toUpperCase()} (+$75 CR)`
            : (breachPrompt ??
              nearBountyPrompt ??
              nwTick.nearbyLootPrompt ??
              benchPrompt ??
              ctx.objectives.interactionPrompt ??
              ctx.interactive.interactionPrompt);

  // Enemies & Boss AI (with Dark Pocket Stealth, Riot Shield & A-Wall Blocking)
  const prevCloak = ctx.player.isCloaked;
  if (nwTick.dayCycleHud.inDarkPocket && ctx.player.isCrouching) {
    ctx.player.isCloaked = true;
  }
  if (!isPvp) {
    if (isCoop && !isCoopHost) {
      ctx.enemies.updateRemoteDisplay(realDt, ctx.renderEngine.camera.position);
      ctx.boss.updateRemoteDisplay(realDt);
    } else {
      const coopRemoteTargets = isCoop
        ? {
            targets: ctx.remotePlayers.getAliveCoopTargets().map((t) => ({
              id: t.id,
              position: t.position,
              downed: t.downed,
            })),
            onDamageRemotePlayer: (playerId: string, damage: number, attackerPos: Vec3Tuple) => {
              ctx.mpClient.sendCoopEvent({
                kind: 'player_damage',
                targetId: playerId,
                damage,
                attackerPos,
              });
            },
          }
        : undefined;
      ctx.enemies.update(
        simDt,
        realDt,
        ctx.player,
        ctx.renderEngine.camera,
        ctx.physics,
        ctx.audio,
        state.worldId !== 'target_range',
        (from, to) => ctx.throwables.isRayBlockedBySmoke(from, to),
        (dmg, attackerPos) => {
          if (
            ctx.interactive.absorbVehicleDamage(dmg) ||
            ctx.interactive.isProtectedByEnergyShield(ctx.player.position)
          ) {
            return true;
          }
          if (attackerPos) {
            const fwdX = -Math.sin(ctx.player.yaw);
            const fwdZ = -Math.cos(ctx.player.yaw);
            if (
              isBlockedByRiotShield({
                shieldEquipped: ctx.weapon.isRiotShieldEquipped(),
                isBracingAds: ctx.weapon.isRiotShieldBracing(),
                playerPos: { x: ctx.player.position.x, z: ctx.player.position.z },
                playerForward: { x: fwdX, z: fwdZ },
                attackerPos: { x: attackerPos.x, z: attackerPos.z },
              })
            ) {
              ctx.audio.playShieldBlock();
              ctx.player.addTrauma(0.08);
              return true;
            }
            if (
              ctx.tactical.tryBlockEnemyShotWithAWall(
                attackerPos,
                ctx.player.position,
                dmg,
                ctx.audio,
              )
            ) {
              return true;
            }
          }
          return false;
        },
        coopRemoteTargets,
      );

      ctx.boss.update(
        simDt,
        ctx.player,
        ctx.physics,
        ctx.vfx,
        ctx.audio,
        state.worldId !== 'target_range',
      );
    }
  }
  ctx.player.isCloaked = prevCloak;

  // Last Stand / Self-Revive (disabled in PvP — server owns HP & respawns)
  if (!isPvp && ctx.player.health <= 0 && !state.isDowned && state.worldId !== 'target_range') {
    const hasAliveAlly = isCoop
      ? ctx.remotePlayers.getAliveCoopTargets().some((t) => !t.downed)
      : ctx.squadAllies.getHudStatus().some((a) => a.alive);
    if (state.selfReviveKits > 0 || hasAliveAlly) {
      state.isDowned = true;
      ctx.player.isDowned = true;
      ctx.player.health = 1;
      state.bleedoutSec = LAST_STAND_BLEEDOUT_SEC;
      state.reviveProgress = 0;
      ctx.scorestreaks.onPlayerDownedOrResetStreak();
      if (!isMp) {
        ctx.squadAllies.setOrder('revive', ctx.player.position);
      }
      ctx.showPickupNotice(
        state.selfReviveKits > 0
          ? 'LAST STAND! HOLD [E] TO SELF-REVIVE OR WAIT FOR SQUAD'
          : isCoop
            ? 'LAST STAND! TEAMMATES CAN REVIVE YOU!'
            : 'LAST STAND! SQUADMATES RUSHING TO REVIVE YOU!',
      );
    }
  }

  if (state.isDowned) {
    state.bleedoutSec = Math.max(0, state.bleedoutSec - simDt);
    if (inputSnap.interactHeld && state.selfReviveKits > 0) {
      state.reviveProgress = clamp(state.reviveProgress + simDt / SELF_REVIVE_DURATION_SEC, 0, 1);
      if (state.reviveProgress >= 1) {
        const rec = applySelfReviveRecovery(
          ctx.player.maxHealth,
          ctx.player.maxArmor,
          state.selfReviveKits,
        );
        state.selfReviveKits = rec.selfReviveKits;
        ctx.completePlayerRevive(
          'SELF-REVIVE COMPLETE — BACK IN THE FIGHT!',
          rec.health,
          rec.armor,
        );
      }
    } else if (state.bleedoutSec <= 0) {
      state.isDowned = false;
      ctx.player.isDowned = false;
      ctx.player.health = 0;
    }
  }

  // Remote multiplayer players & state broadcast
  if (state.activeMpRoom) {
    ctx.remotePlayers.update(realDt, ctx.renderEngine.camera.position);
    ctx.mpClient.sendPlayerStateThrottled({
      position: ctx.player.position,
      yaw: ctx.player.yaw,
      pitch: ctx.player.pitch,
      weaponId: activeWeaponDef.id,
      operatorId: ctx.getProgression().equippedOperatorId,
      hp: state.isDowned ? 1 : Math.max(0, Math.ceil(ctx.player.health)),
      armor: Math.max(0, Math.ceil(ctx.player.armor)),
      crouching: ctx.player.isCrouching || ctx.player.isSliding,
      downed: state.isDowned,
    });
  }

  // Gauntlet Endless Wave Clear -> Open 3-Card Roguelike Draft
  if (state.modeId === 'gauntlet' && state.worldId !== 'target_range') {
    if (
      state.pendingGauntletChoices.length === 0 &&
      ctx.enemies.getActiveCount() === 0 &&
      !ctx.boss.isActive()
    ) {
      const waveBonus = 200 + state.wave * 100;
      ctx.awardCredits(waveBonus);
      state.score += 350 + state.wave * 100;
      ctx.audio.playWaveClear();
      state.pendingGauntletChoices = drawGauntletCards(3, state.gauntletOwnedCards);
      ctx.input.clearAll();
      ctx.input.exitPointerLock();
      ctx.callbacks.onGauntletChoicesSync?.(state.pendingGauntletChoices);
      ctx.showPickupNotice(`GAUNTLET WAVE ${state.wave} CLEARED — DRAFT AN UPGRADE CARD!`);
      ctx.emitHud();
      return true;
    }
  }

  // Infected Horde Endless Wave Escalation
  if (state.modeId === 'infected' && state.worldId !== 'target_range') {
    if (state.waveIntermissionTimer > 0) {
      state.waveIntermissionTimer -= simDt;
      if (state.waveIntermissionTimer <= 0) {
        state.wave++;
        ctx.spawnEnemiesForCurrentWave();
        ctx.showPickupNotice(`INFECTED WAVE ${state.wave} BREACHING!`);
      }
    } else if (ctx.enemies.getActiveCount() === 0) {
      state.waveIntermissionTimer = 5.0;
      const bonus = 220 + state.wave * 80;
      ctx.awardCredits(bonus);
      ctx.audio.playWaveClear();
      ctx.showPickupNotice(
        `HORDE WAVE ${state.wave} REPELLED (+$${bonus} CR) · REPAIR BARRICADES!`,
      );
    }
  }

  // Survival 5-Wave Escalation (host-only in Co-op MP; disabled in PvP)
  if (!isPvp && isCoopHost && state.modeId === 'survival' && state.worldId !== 'target_range') {
    if (state.waveIntermissionTimer > 0) {
      state.waveIntermissionTimer -= simDt;
      if (state.waveIntermissionTimer <= 0) {
        state.wave++;
        if (state.wave <= MAX_SURVIVAL_WAVES) {
          ctx.spawnEnemiesForCurrentWave();
          if (isCoop && (ctx.player.health <= 0 || state.isDowned)) {
            ctx.completePlayerRevive(
              'WAVE CLEARED — SQUAD REDEPLOYED!',
              Math.round(ctx.player.maxHealth * 0.6),
              Math.round(ctx.player.maxArmor * 0.5),
            );
          }
          if (state.wave < MAX_SURVIVAL_WAVES) {
            ctx.showPickupNotice(`WAVE ${state.wave} INBOUND`);
          }
        }
      }
    } else if (ctx.enemies.getActiveCount() === 0 && !ctx.boss.isActive()) {
      if (state.wave >= MAX_SURVIVAL_WAVES) {
        state.wave = MAX_SURVIVAL_WAVES + 1;
      } else {
        state.waveIntermissionTimer = 6.0;
        const waveBonus = 250 + state.wave * 100;
        ctx.awardCredits(waveBonus);
        ctx.audio.playWaveClear();
        ctx.showPickupNotice(`WAVE ${state.wave} CLEARED (+$${waveBonus}) · PRESS [B] FOR STORE`);
      }
    }
  }

  // Tactical Pickups
  const picked = ctx.pickups.update(
    simDt,
    state.elapsedTotal,
    ctx.player.position,
    (type) => ctx.applyPickup(type),
    ctx.audio,
    isCoop && !isCoopHost
      ? (pickupId) => {
          ctx.mpClient.sendCoopEvent({ kind: 'pickup_take', pickupId });
        }
      : undefined,
  );
  if (picked) {
    ctx.showPickupNotice(picked.notice);
    ctx.vfx.spawnEnergyRing(picked.position, picked.colorHex);
  }

  // Co-op Squad Sync & Host-authoritative Win/Loss
  if (isPvp) {
    // PvP outcome is authoritative on the WebSocket server (match_ended).
    return false;
  }

  if (isCoop) {
    if (!isCoopHost) {
      // Non-host waits for Host's coop_match_end broadcast.
      return false;
    }

    ctx.mpClient.sendCoopStateThrottled({
      wave: state.wave,
      waveIntermissionSec: Math.max(0, state.waveIntermissionTimer),
      enemies: ctx.enemies.getSyncSnapshot(),
      boss: ctx.boss.getSyncSnapshot(),
      unavailablePickupIds: ctx.pickups.getUnavailableIds(),
      brokenDestructibleIds: ctx.destructibles.getBrokenIds(),
      explodedBarrelIds: ctx
        .getBuiltWorld()
        .explosiveBarrels.filter((b) => b.exploded)
        .map((b) => b.id),
    });

    if (state.wave > MAX_SURVIVAL_WAVES) {
      ctx.mpClient.sendCoopMatchEnd('victory');
      ctx.finishMatch('victory');
      return true;
    }

    const anyHumanActive =
      state.isDowned || ctx.player.health > 0 || ctx.remotePlayers.getAliveCoopTargets().length > 0;
    if (!anyHumanActive) {
      ctx.mpClient.sendCoopMatchEnd('defeat');
      ctx.finishMatch('defeat');
      return true;
    }
    return false;
  }

  // Evaluate Victory / Defeat across all 13 modes (with Slow-Motion Final Killcam on Victory)
  const outcome = evaluateMatchOutcome(
    state.isDowned ? 1 : ctx.player.health,
    state.kills,
    state.targetKills,
    state.modeId,
    state.timeRemainingSec,
    state.wave,
    MAX_SURVIVAL_WAVES,
    {
      worldId: state.worldId,
      domPlayerScore: ctx.objectives.playerScore,
      domEnemyScore: ctx.objectives.enemyScore,
      bombDefused: ctx.objectives.bombDefused,
      bombTimerSec: ctx.objectives.bombTimerSec,
      escortProgress: ctx.objectives.escortProgress01,
      kothPlayerScore: ctx.objectives.kothPlayerScore,
      kothEnemyScore: ctx.objectives.kothEnemyScore,
      extractionCompleted: ctx.objectives.extractionCompleted,
      aliveEnemies: ctx.enemies.getActiveCount(),
      bossRaidCompleted: state.bossRaidCompleted,
    },
  );
  if (outcome === 'victory' && !state.finalKillcamCompleted && !state.finalKillcam.active) {
    const op = getPlayerModelById(ctx.getProgression().equippedOperatorId);
    state.finalKillcam = createFinalKillcamState(
      op.name,
      state.lastKillInfo.victimName,
      state.lastKillInfo.weaponName,
      state.lastKillInfo.isHeadshot,
    );
    state.activeTimeScale = FINAL_KILLCAM_TIMESCALE;
    ctx.emitHud();
    return true;
  }
  if (outcome !== 'ongoing') {
    ctx.finishMatch(outcome);
    return true;
  }

  return false;
}
