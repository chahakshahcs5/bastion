import {
  getGauntletCardById,
  getOperatorAbility,
  type GauntletCardId,
} from '../data/OperatorAbilities';
import { getPlayerModelById } from '../data/PlayerModels';
import type { ScorestreakId, SquadOrder, Vec3Tuple } from '../types/game';
import { saveProgression } from '../utils/EconomySystem';
import { computeGauntletModifiers, tryActivateAbility } from '../utils/GameplayFeaturesLogic';
import { dist3D } from '../utils/MathUtils';
import { classifyPingTarget } from '../utils/NextWaveLogic';
import { ARMOR_PLATE_DURATION_SEC, canStartArmorPlating } from '../utils/TacticalSystemsLogic';
import type { EngineContext } from './EngineContext';

export function startBootCamp(ctx: EngineContext, requestLock = true): void {
  ctx.selectWorld('target_range');
  ctx.selectMode('elimination');
  const prog = ctx.getProgression();
  ctx.state.bootCamp = {
    active: true,
    completed: false,
    steps: {
      moveSprint: false,
      aimAds: false,
      switchWeapon: false,
      throwGrenade: false,
      hitTarget: false,
    },
    rewardClaimed: prog.bootCampCompleted,
  };
  if ((prog.throwables[prog.activeThrowable] ?? 0) < 1) {
    const next = {
      ...prog,
      throwables: {
        ...prog.throwables,
        [prog.activeThrowable]: 2,
      },
    };
    ctx.setProgression(next);
    saveProgression(next);
    ctx.callbacks.onProgressionSync({ ...next });
  }
  ctx.startNewMatch(requestLock, true);
}

export function dismissBootCamp(ctx: EngineContext): void {
  ctx.state.bootCamp = { ...ctx.state.bootCamp, active: false };
  ctx.emitHud();
}

export function checkBootCampCompletion(ctx: EngineContext): void {
  const { bootCamp } = ctx.state;
  if (!bootCamp.active || bootCamp.completed) return;
  const s = bootCamp.steps;
  if (s.moveSprint && s.aimAds && s.switchWeapon && s.throwGrenade && s.hitTarget) {
    bootCamp.completed = true;
    const prog = ctx.getProgression();
    if (!prog.bootCampCompleted) {
      ctx.setProgression({ ...prog, bootCampCompleted: true });
      ctx.awardCredits(300);
      bootCamp.rewardClaimed = true;
      ctx.audio.playVictory();
      ctx.showPickupNotice('BOOT CAMP COMPLETE! +$300 CR BONUS AWARDED');
    } else {
      ctx.audio.playWaveClear();
      ctx.showPickupNotice('BOOT CAMP DRILLS COMPLETE!');
    }
    ctx.emitHud();
  }
}

export function triggerOperatorAbility(ctx: EngineContext): boolean {
  const { state } = ctx;
  if (state.gameState !== 'playing' || state.pendingGauntletChoices.length > 0) return false;
  const res = tryActivateAbility(state.abilityRuntime);
  if (!res.activated) {
    const ab = getOperatorAbility(state.abilityRuntime.operatorId);
    ctx.audio.playEmptyClick();
    ctx.showPickupNotice(
      `${ab.name.toUpperCase()} CHARGING (${Math.floor(state.abilityRuntime.charge)}%)`,
    );
    return false;
  }
  state.abilityRuntime = res.next;
  const ab = getOperatorAbility(state.abilityRuntime.operatorId);
  ctx.audio.playWaveClear();
  ctx.vfx.spawnEnergyRing(ctx.player.position, 0xf59e0b);
  ctx.showPickupNotice(`ULTIMATE ACTIVE: ${ab.name.toUpperCase()}!`);

  switch (state.abilityRuntime.operatorId) {
    case 'vanguard':
      ctx.player.activateOverdrive(ab.durationSec);
      ctx.weapon.refillActiveMagInstant();
      break;
    case 'specter':
      ctx.gadgets.uavTimer = Math.max(ctx.gadgets.uavTimer, ab.durationSec);
      ctx.player.activateOverdrive(5);
      break;
    case 'aegis':
      ctx.interactive.deployEnergyShield(ctx.player.position, ctx.player.yaw, ab.durationSec);
      ctx.player.addArmor(50);
      break;
    case 'striker': {
      const mpMode = state.activeMpRoom?.mode;
      const isNonHostCoop =
        mpMode === 'coop' && state.activeMpRoom?.hostId !== ctx.mpClient.playerId;
      if (mpMode === 'pvp') {
        const pvpTargets = ctx.remotePlayers
          .findPlayersInRadius(ctx.player.position, 28)
          .slice(0, 3);
        for (const t of pvpTargets) {
          ctx.vfx.spawnExplosion(t.position, 4.0);
          ctx.mpClient.sendPvpHit({
            targetId: t.targetId,
            weaponId: 'frag',
            weaponName: ab.name,
            distance: t.distance,
            pelletHits: 1,
            isHeadshot: false,
          });
        }
      } else {
        const targets = ctx.enemies.findNearbyEnemies(null, ctx.player.position, 34, 4);
        for (const t of targets) {
          ctx.vfx.spawnExplosion(t.position, 4.0);
          if (isNonHostCoop) {
            ctx.mpClient.sendCoopEvent({
              kind: 'enemy_hit',
              enemyId: t.id,
              damage: 135,
              isHeadshot: false,
              weaponId: 'frag',
              weaponName: ab.name,
            });
          } else {
            const dmgRes = ctx.enemies.damageEnemy(t.id, 135, ctx.player.position, undefined, 9.0);
            if (dmgRes.killed) {
              ctx.handleEnemyKilled(dmgRes, false, ab.name, false);
            }
          }
        }
        if (ctx.boss.isActive()) {
          if (isNonHostCoop) {
            ctx.mpClient.sendCoopEvent({
              kind: 'boss_hit',
              damage: 180,
              weaponId: 'frag',
              weaponName: ab.name,
            });
          } else {
            const bRes = ctx.boss.damageBoss(180, ctx.vfx, ctx.audio);
            ctx.handleBossDamageResult(
              bRes.killed,
              bRes.enteredPhase2,
              ab.name,
              bRes.shatteredPlateLabel,
            );
          }
        }
      }
      ctx.audio.playExplosion();
      break;
    }
    case 'wraith':
      state.activeTimeScale = 0.45;
      ctx.player.activateQuadDamage(ab.durationSec);
      break;
    case 'ghost':
      ctx.player.isCloaked = true;
      break;
    case 'pyro': {
      const fwdX = -Math.sin(ctx.player.yaw);
      const fwdZ = -Math.cos(ctx.player.yaw);
      ctx.player.applyLaunchVelocity({ x: fwdX * 14, y: 5.5, z: fwdZ * 14 });
      ctx.vfx.spawnExplosion(ctx.player.position, 7.5);
      ctx.audio.playExplosion();
      ctx.applyRadialExplosion(ctx.player.position, 7.5, 150, ab.name, 'frag');
      break;
    }
    case 'medic':
      ctx.player.heal(65);
      ctx.player.addArmor(40);
      ctx.player.activateOverdrive(5);
      break;
    case 'ronin': {
      const mpMode = state.activeMpRoom?.mode;
      const isNonHostCoop =
        mpMode === 'coop' && state.activeMpRoom?.hostId !== ctx.mpClient.playerId;
      state.activeTimeScale = 0.5;
      const fwdX = -Math.sin(ctx.player.yaw);
      const fwdZ = -Math.cos(ctx.player.yaw);
      ctx.player.applyLaunchVelocity({ x: fwdX * 13, y: 2.5, z: fwdZ * 13 });
      if (mpMode === 'pvp') {
        const pvpTargets = ctx.remotePlayers.findPlayersInRadius(ctx.player.position, 5.5);
        for (const t of pvpTargets) {
          ctx.mpClient.sendPvpHit({
            targetId: t.targetId,
            weaponId: 'ronin_katana',
            weaponName: ab.name,
            distance: t.distance,
            pelletHits: 1,
            isHeadshot: false,
          });
        }
      } else {
        const targets = ctx.enemies.findNearbyEnemies(null, ctx.player.position, 8.0, 6);
        for (const t of targets) {
          if (isNonHostCoop) {
            ctx.mpClient.sendCoopEvent({
              kind: 'enemy_hit',
              enemyId: t.id,
              damage: 195,
              isHeadshot: true,
              weaponId: 'ronin_katana',
              weaponName: ab.name,
            });
          } else {
            const dmgRes = ctx.enemies.damageEnemy(t.id, 195, ctx.player.position, undefined, 11.0);
            if (dmgRes.killed) {
              state.meleeKillsRun++;
              ctx.handleEnemyKilled(dmgRes, true, ab.name, false);
            }
          }
        }
        if (
          ctx.boss.isActive() &&
          dist3D(ctx.player.position, ctx.boss.getWorldPosition()) <= 9.0
        ) {
          if (isNonHostCoop) {
            ctx.mpClient.sendCoopEvent({
              kind: 'boss_hit',
              damage: 220,
              weaponId: 'ronin_katana',
              weaponName: ab.name,
            });
          } else {
            const bRes = ctx.boss.damageBoss(220, ctx.vfx, ctx.audio);
            ctx.handleBossDamageResult(
              bRes.killed,
              bRes.enteredPhase2,
              ab.name,
              bRes.shatteredPlateLabel,
            );
          }
        }
      }
      ctx.audio.playMeleeSlash();
      break;
    }
    default:
      ctx.player.activateOverdrive(6);
      break;
  }

  ctx.emitHud();
  return true;
}

export function selectGauntletCard(ctx: EngineContext, cardId: GauntletCardId): void {
  const { state } = ctx;
  if (state.pendingGauntletChoices.length === 0) return;
  const def = getGauntletCardById(cardId);
  state.gauntletOwnedCards.push(cardId);
  state.pendingGauntletChoices = [];
  state.gauntletMods = computeGauntletModifiers(state.gauntletOwnedCards);
  ctx.player.setGauntletMobility(
    state.gauntletMods.extraAirJumps,
    state.gauntletMods.speedBonusMult,
  );
  ctx.weapon.setGauntletMultipliers(
    state.gauntletMods.weaponDamageMult,
    state.gauntletMods.headshotBonusMult,
  );

  if (cardId === 'titan_plating') {
    ctx.player.boostMaxStats(30, 25);
  } else if (cardId === 'overclocked_mag') {
    ctx.weapon.addReserveAmmoToAll(0.75);
    ctx.weapon.refillActiveMagInstant();
  } else if (cardId === 'scavenger_surge') {
    const prog = ctx.getProgression();
    const cur = prog.throwables.frag ?? 0;
    const next = {
      ...prog,
      throwables: { ...prog.throwables, frag: Math.min(6, cur + 1) },
    };
    ctx.setProgression(next);
    saveProgression(next);
    ctx.callbacks.onProgressionSync({ ...next });
  }

  ctx.callbacks.onGauntletChoicesSync?.([]);
  ctx.audio.playStoreBuy();
  state.wave++;
  ctx.spawnEnemiesForCurrentWave();
  ctx.showPickupNotice(`CARD EQUIPPED: ${def.name.toUpperCase()} · WAVE ${state.wave} INBOUND!`);
  ctx.input.clearAll();
  ctx.emitHud();
}

export function completePlayerRevive(
  ctx: EngineContext,
  notice: string,
  hp = 65,
  armor = 25,
): void {
  const { state } = ctx;
  state.isDowned = false;
  ctx.player.isDowned = false;
  state.bleedoutSec = 0;
  state.reviveProgress = 0;
  ctx.player.health = Math.min(ctx.player.maxHealth, hp);
  ctx.player.armor = Math.min(ctx.player.maxArmor, Math.max(ctx.player.armor, armor));
  ctx.audio.playPickup('medkit');
  ctx.vfx.spawnEnergyRing(ctx.player.position, 0x10b981);
  ctx.showPickupNotice(notice);
  ctx.emitHud();
}

export function triggerArmorPlate(ctx: EngineContext): void {
  const { state } = ctx;
  if (state.gameState !== 'playing') return;
  if (
    canStartArmorPlating(
      ctx.player.armor,
      ctx.player.maxArmor,
      state.armorPlates,
      state.isDowned,
      state.platingTimer > 0,
    )
  ) {
    state.platingTimer = ARMOR_PLATE_DURATION_SEC;
    ctx.audio.playWeaponSwitch();
    ctx.showPickupNotice('INSERTING BALLISTIC ARMOR PLATE...');
    ctx.emitHud();
  } else if (state.armorPlates <= 0) {
    ctx.audio.playEmptyClick();
    ctx.showPickupNotice('NO ARMOR PLATES LEFT — CALL SUPPLY DROP [9] OR LOOT CRATES');
  } else if (ctx.player.armor >= ctx.player.maxArmor) {
    ctx.showPickupNotice('ARMOR ALREADY FULL');
  }
}

export function triggerGrapple(ctx: EngineContext): void {
  const { state } = ctx;
  if (state.gameState !== 'playing' || state.isDowned || ctx.nextWave.isDroneActive()) return;
  const eye = ctx.player.getEyePosition();
  ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
  const res = ctx.nextWave.tryFireGrapple(
    eye,
    { x: ctx.scratchCamDir.x, y: ctx.scratchCamDir.y, z: ctx.scratchCamDir.z },
    ctx.getBuiltWorld().boxes,
  );
  if (res.attached) {
    ctx.audio.playJump();
    ctx.showPickupNotice('GRAPPLE HOOK ENGAGED!');
  } else if (res.reason) {
    ctx.showPickupNotice(res.reason);
  }
  ctx.emitHud();
}

export function toggleFpvDrone(ctx: EngineContext): void {
  const { state } = ctx;
  if (state.gameState !== 'playing' || state.isDowned) return;
  const res = ctx.nextWave.toggleDrone(ctx.player.position, ctx.player.yaw);
  ctx.audio.playWeaponSwitch();
  ctx.showPickupNotice(res.notice);
  ctx.emitHud();
}

export function triggerTacticalPing(ctx: EngineContext): void {
  const { state } = ctx;
  if (state.gameState !== 'playing') return;
  const camPos = ctx.renderEngine.camera.position;
  ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
  const orig: Vec3Tuple = { x: camPos.x, y: camPos.y, z: camPos.z };
  const dir: Vec3Tuple = { x: ctx.scratchCamDir.x, y: ctx.scratchCamDir.y, z: ctx.scratchCamDir.z };

  const enemyHit = ctx.enemies.raycastEnemies(orig, dir, 90);
  const worldHit = ctx.physics.castWorldRay(orig, dir, 90);
  let targetPos: Vec3Tuple;
  let enemyLabel: string | null = null;
  if (enemyHit && (!worldHit || enemyHit.distance <= worldHit.distance)) {
    targetPos = enemyHit.point;
    enemyLabel = 'TARGET';
  } else if (worldHit) {
    targetPos = worldHit.point;
  } else {
    targetPos = { x: orig.x + dir.x * 28, y: 0, z: orig.z + dir.z * 28 };
  }
  const poiLabel = enemyLabel ? null : ctx.nextWave.getNearestPoiLabelAt(targetPos);
  const classified = classifyPingTarget(enemyLabel, poiLabel);
  const op = getPlayerModelById(ctx.getProgression().equippedOperatorId);
  ctx.nextWave.addPing(targetPos, classified.kind, classified.label, op.name);
  if (classified.kind === 'hostile') {
    ctx.squadAllies.setPriorityTarget(targetPos);
  }
  if (state.activeMpRoom) {
    ctx.mpClient.sendPlayerPing(targetPos, classified.kind, classified.label, op.name);
  }
  ctx.audio.playHitMarker(false);
  ctx.showPickupNotice(`PING: ${classified.label}`);
  ctx.emitHud();
}

export function cycleSquadOrder(ctx: EngineContext): void {
  if (ctx.state.gameState !== 'playing') return;
  const next = ctx.squadAllies.cycleOrder(ctx.player.position);
  ctx.audio.playWeaponSwitch();
  ctx.showPickupNotice(`SQUAD ORDER: ${next.toUpperCase()}`);
  ctx.emitHud();
}

export function setSquadOrder(ctx: EngineContext, order: SquadOrder): void {
  if (ctx.state.gameState !== 'playing') return;
  ctx.squadAllies.setOrder(order, ctx.player.position);
  ctx.audio.playWeaponSwitch();
  ctx.showPickupNotice(`SQUAD ORDER: ${order.toUpperCase()}`);
  ctx.emitHud();
}

export function triggerScorestreakById(ctx: EngineContext, id: ScorestreakId): void {
  const { state } = ctx;
  if (state.gameState !== 'playing' || state.isDowned) return;
  const camPos = ctx.renderEngine.camera.position;
  ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
  const orig: Vec3Tuple = { x: camPos.x, y: camPos.y, z: camPos.z };
  const dir: Vec3Tuple = { x: ctx.scratchCamDir.x, y: ctx.scratchCamDir.y, z: ctx.scratchCamDir.z };
  const worldHit = ctx.physics.castWorldRay(orig, dir, 48);
  const aimPoint: Vec3Tuple = worldHit
    ? worldHit.point
    : { x: ctx.player.position.x + dir.x * 16, y: 0, z: ctx.player.position.z + dir.z * 16 };

  const res = ctx.scorestreaks.triggerStreak(id, ctx.player.position, aimPoint, (dur) => {
    ctx.enemies.stunEnemiesInRadius(ctx.player.position, 65, dur);
    ctx.vfx.spawnEnergyRing(ctx.player.position, 0x22d3ee);
  });
  if (res.triggered) {
    ctx.audio.playWaveClear();
  } else {
    ctx.audio.playEmptyClick();
  }
  ctx.showPickupNotice(res.notice);
  ctx.emitHud();
}

export function skipFinalKillcam(ctx: EngineContext): void {
  const { state } = ctx;
  if (!state.finalKillcam.active) return;
  state.finalKillcam = { ...state.finalKillcam, active: false, remainingSec: 0 };
  state.activeTimeScale = 1.0;
  state.finalKillcamCompleted = true;
  ctx.finishMatch('victory');
}
