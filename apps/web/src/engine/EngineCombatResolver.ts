import { getGadgetById } from '../data/AttachmentsCatalog';
import { getBiomeBossDefinition } from '../data/OperatorAbilities';
import { computeMutatorMultiplier, hasPerk } from '../data/PerksAndMutators';
import { getPlayerModelById } from '../data/PlayerModels';
import { getThrowableById } from '../data/ThrowablesCatalog';
import { getWeaponById } from '../data/WeaponsCatalog';
import type { EnemyDamageResult } from '../enemy/EnemyManager';
import { getPrestigeMultiplier } from '../storage/LocalCareerDB';
import type { GadgetType, PickupType, Vec3Tuple } from '../types/game';
import { recordWeaponKill, saveProgression } from '../utils/EconomySystem';
import { calculateKillCredits, calculateKillScore, getGunGameWeaponId } from '../utils/GameRules';
import { addAbilityCharge } from '../utils/GameplayFeaturesLogic';
import { dist3D } from '../utils/MathUtils';
import type { ExplosiveBarrelEntity } from '../world/PropFactory';
import { GADGET_ORDER, type EngineContext } from './EngineContext';

export function handleBossDamageResult(
  ctx: EngineContext,
  killed: boolean,
  enteredPhase2: boolean,
  sourceName: string,
  shatteredPlateLabel?: string | null,
  awardKillerLocally = true,
  remoteKillerCallsign?: string,
): void {
  const { state } = ctx;
  const bossName = ctx.boss.getBossName();
  if (shatteredPlateLabel) {
    if (awardKillerLocally) {
      ctx.awardCredits(125);
    }
    ctx.showPickupNotice(
      `WEAKPOINT SHATTERED: ${shatteredPlateLabel.toUpperCase()} — BOSS STAGGERED!`,
    );
  }
  if (enteredPhase2) {
    ctx.showPickupNotice(`${bossName} PHASE 2: OVERDRIVE SHIELD & ROCKET BARRAGE!`);
  }
  if (killed) {
    state.bossesSlainRun++;
    if (awardKillerLocally) {
      state.kills++;
      state.score += 1000;
      ctx.awardCredits(600);
      ctx.weapon.triggerHitMarker('kill');
    }
    ctx.audio.playVictory();
    ctx.audio.playVoiceCallout('voTargetDestroyed', true);
    if (state.modeId === 'boss_raid' && ctx.tactical.getBossRaidPhase() === 3) {
      state.bossRaidCompleted = true;
    }
    state.hitstopTimer = 0.045;
    state.killFeedText = remoteKillerCallsign
      ? `${remoteKillerCallsign} destroyed ${bossName} · ${sourceName}`
      : `${bossName} DESTROYED · ${sourceName} +$600 CR`;
    state.killFeedTimer = 4.0;
    ctx.showPickupNotice(
      remoteKillerCallsign
        ? `${remoteKillerCallsign.toUpperCase()} DEFEATED ${bossName}!`
        : 'BOSS DEFEATED (+1000 PTS, +$600 CR)',
    );
    ctx.emitHud();
  }
}

function isPvpRoom(ctx: EngineContext): boolean {
  return ctx.state.activeMpRoom?.mode === 'pvp';
}

function isNonHostCoop(ctx: EngineContext): boolean {
  return (
    ctx.state.activeMpRoom?.mode === 'coop' &&
    ctx.state.activeMpRoom.hostId !== ctx.mpClient.playerId
  );
}

export function fireHeavyMountedShot(
  ctx: EngineContext,
  origin: Vec3Tuple,
  dir: Vec3Tuple,
  damage: number,
  explosiveCannon: boolean,
): void {
  ctx.state.lastCombatActivityTime = ctx.state.matchElapsed;
  if (explosiveCannon) {
    ctx.audio.playExplosion();
    ctx.player.addTrauma(0.32);
  } else {
    ctx.audio.playWeaponShot('lmg', false);
  }
  const worldHit = ctx.physics.castWorldRay(origin, dir, 95);
  const maxDist = worldHit ? worldHit.distance : 95;
  const bossHit = ctx.boss.raycastBoss(origin, dir, maxDist);
  const enemyHit = ctx.enemies.raycastEnemies(origin, dir, maxDist);
  const pvpHit =
    isPvpRoom(ctx) && !explosiveCannon
      ? ctx.remotePlayers.raycastPvpTarget(origin, dir, maxDist)
      : null;

  let hitPoint: Vec3Tuple = worldHit
    ? worldHit.point
    : { x: origin.x + dir.x * 75, y: origin.y + dir.y * 75, z: origin.z + dir.z * 75 };
  if (pvpHit) {
    hitPoint = pvpHit.point;
  } else if (bossHit && (!enemyHit || bossHit.distance <= enemyHit.distance)) {
    hitPoint = bossHit.point;
  } else if (enemyHit) {
    hitPoint = enemyHit.point;
  }

  ctx.vfx.spawnRailTrail(
    origin,
    hitPoint,
    explosiveCannon ? 0xf97316 : 0xfacc15,
    explosiveCannon ? 0.08 : 0.032,
  );

  if (explosiveCannon) {
    ctx.vfx.spawnExplosion(hitPoint, 6.5);
    applyRadialExplosion(ctx, hitPoint, 6.5, damage, 'Vehicle Cannon', 'turret');
    return;
  }

  if (pvpHit) {
    ctx.mpClient.sendPvpHit({
      targetId: pvpHit.targetId,
      weaponId: 'turret',
      weaponName: 'Heavy Minigun',
      distance: pvpHit.distance,
      pelletHits: 1,
      isHeadshot: pvpHit.isHeadshot,
    });
    ctx.weapon.triggerHitMarker(pvpHit.isHeadshot ? 'head' : 'body');
    ctx.audio.playHitMarker(pvpHit.isHeadshot);
    return;
  }

  if (isNonHostCoop(ctx)) {
    if (bossHit && (!enemyHit || bossHit.distance <= enemyHit.distance)) {
      ctx.mpClient.sendCoopEvent({
        kind: 'boss_hit',
        damage,
        plateId: bossHit.plateId ?? undefined,
        weaponId: 'turret',
        weaponName: 'Heavy Minigun',
      });
      ctx.weapon.triggerHitMarker('body');
      ctx.audio.playHitMarker(false);
    } else if (enemyHit) {
      ctx.mpClient.sendCoopEvent({
        kind: 'enemy_hit',
        enemyId: enemyHit.enemyId,
        damage,
        isHeadshot: false,
        weaponId: 'turret',
        weaponName: 'Heavy Minigun',
        impulseDir: dir,
      });
      ctx.weapon.triggerHitMarker('body');
      ctx.audio.playHitMarker(false);
    }
    return;
  }

  if (bossHit && (!enemyHit || bossHit.distance <= enemyHit.distance)) {
    const bRes = ctx.boss.damageBoss(damage, ctx.vfx, ctx.audio, bossHit.plateId);
    ctx.weapon.triggerHitMarker('body');
    handleBossDamageResult(
      ctx,
      bRes.killed,
      bRes.enteredPhase2,
      'Heavy Minigun',
      bRes.shatteredPlateLabel,
    );
  } else if (enemyHit) {
    const dmgRes = ctx.enemies.damageEnemy(enemyHit.enemyId, damage, ctx.player.position, dir, 7.0);
    if (dmgRes.killed) {
      handleEnemyKilled(ctx, dmgRes, false, 'Heavy Minigun', false);
    } else {
      ctx.weapon.triggerHitMarker('body');
      ctx.audio.playHitMarker(false);
    }
  }
}

export function damageExplosiveBarrel(ctx: EngineContext, barrelId: string, damage: number): void {
  const barrel = ctx.getBuiltWorld().explosiveBarrels.find((b) => b.id === barrelId);
  if (!barrel || barrel.exploded) return;
  if (isNonHostCoop(ctx)) {
    ctx.mpClient.sendCoopEvent({ kind: 'barrel_hit', barrelId, damage });
    return;
  }
  barrel.hp -= damage;
  if (barrel.hp <= 0) {
    detonateBarrel(ctx, barrel);
  }
}

export function detonateBarrel(ctx: EngineContext, barrel: ExplosiveBarrelEntity): void {
  if (barrel.exploded) return;
  barrel.exploded = true;
  barrel.respawnTimer = 26;
  barrel.meshGroup.visible = false;
  ctx.physics.removeBoxCollider(`barrel_${barrel.id}`);
  ctx.audio.playExplosion();
  ctx.vfx.spawnExplosion(barrel.position, 8.0);
  ctx.player.addTrauma(0.6);
  applyRadialExplosion(ctx, barrel.position, 8.2, 165, 'Fuel Barrel', 'barrel');
}

export function applyRadialExplosion(
  ctx: EngineContext,
  center: Vec3Tuple,
  radius: number,
  maxDamage: number,
  sourceName: string,
  weaponIdForPvp?: string,
): void {
  if (isPvpRoom(ctx) && weaponIdForPvp) {
    const rayStart: Vec3Tuple = { x: center.x, y: center.y + 0.35, z: center.z };
    const pvpHits = ctx.remotePlayers.findPlayersInRadius(center, radius);
    for (const hit of pvpHits) {
      const targetCenter: Vec3Tuple = {
        x: hit.position.x,
        y: hit.position.y + 1.0,
        z: hit.position.z,
      };
      if (!ctx.physics.hasLineOfSight(rayStart, targetCenter)) continue;
      ctx.mpClient.sendPvpHit({
        targetId: hit.targetId,
        weaponId: weaponIdForPvp,
        weaponName: sourceName,
        distance: hit.distance,
        pelletHits: 1,
        isHeadshot: false,
      });
      ctx.weapon.triggerHitMarker('body');
      ctx.audio.playHitMarker(false);
    }
  }

  if (isNonHostCoop(ctx)) {
    for (const b of ctx.getBuiltWorld().explosiveBarrels) {
      if (!b.exploded && dist3D(center, b.position) <= radius * 0.85) {
        ctx.mpClient.sendCoopEvent({ kind: 'barrel_hit', barrelId: b.id, damage: 999 });
      }
    }
    const nearby = ctx.enemies.findNearbyEnemies(null, center, radius, 16);
    for (const n of nearby) {
      const d = dist3D(center, n.position);
      const falloff = Math.max(0.25, 1 - d / Math.max(0.1, radius));
      ctx.mpClient.sendCoopEvent({
        kind: 'enemy_hit',
        enemyId: n.id,
        damage: Math.max(1, Math.round(maxDamage * falloff)),
        isHeadshot: false,
        weaponId: weaponIdForPvp ?? 'frag',
        weaponName: sourceName,
      });
      ctx.weapon.triggerHitMarker('body');
    }
    if (ctx.boss.isActive()) {
      const dBoss = dist3D(center, ctx.boss.getWorldPosition());
      if (dBoss <= radius + 1.8) {
        const falloff = Math.max(0.3, 1 - dBoss / Math.max(0.1, radius + 1.8));
        ctx.mpClient.sendCoopEvent({
          kind: 'boss_hit',
          damage: Math.max(1, Math.round(maxDamage * 1.25 * falloff)),
          weaponId: weaponIdForPvp ?? 'frag',
          weaponName: sourceName,
        });
        ctx.weapon.triggerHitMarker('body');
      }
    }
    const destructibleIds = ctx.destructibles.findIdsInRadius(center, radius);
    for (const destructibleId of destructibleIds) {
      ctx.mpClient.sendCoopEvent({
        kind: 'destructible_hit',
        destructibleId,
        damage: maxDamage,
      });
    }
    return;
  }

  for (const b of ctx.getBuiltWorld().explosiveBarrels) {
    if (!b.exploded && dist3D(center, b.position) <= radius * 0.85) {
      detonateBarrel(ctx, b);
    }
  }
  const results = ctx.enemies.damageEnemiesInRadius(center, radius, maxDamage, ctx.player.position);
  for (const r of results) {
    if (r.killed) {
      handleEnemyKilled(ctx, r, false, sourceName, false);
    } else {
      ctx.weapon.triggerHitMarker('body');
    }
  }
  const bRes = ctx.boss.damageBossInRadius(center, radius, maxDamage * 1.25, ctx.vfx, ctx.audio);
  if (bRes.hit) handleBossDamageResult(ctx, bRes.killed, bRes.enteredPhase2, sourceName);
  const broken = ctx.destructibles.damageInRadius(
    center,
    radius,
    maxDamage,
    ctx.physics,
    ctx.audio,
  );
  if (broken > 0) ctx.state.destructiblesBrokenRun += broken;
  const genRes = ctx.tactical.damageGeneratorsInRadius(center, radius, maxDamage, ctx.audio);
  for (const gp of genRes.destroyedPositions) {
    ctx.vfx.spawnExplosion(gp, 5.5);
    ctx.awardCredits(200);
  }
  if (genRes.phaseAdvancedTo2) {
    ctx.showPickupNotice('ALL SHIELD GENERATORS DESTROYED — BREACH VAULT DOOR [E] OR [.]!');
  }
}

export function grantKillstreakGadget(ctx: EngineContext, streak: number): void {
  let reward: GadgetType | null = null;
  if (streak === 2) reward = 'claymore';
  else if (streak === 3) reward = 'uav';
  else if (streak === 4) reward = 'turret';
  else if (streak === 6) reward = 'orbital';
  if (!reward) return;

  const prog = ctx.getProgression();
  const def = getGadgetById(reward);
  const cur = prog.gadgets[reward] ?? 0;
  if (cur >= def.maxCarry) return;

  const next = {
    ...prog,
    gadgets: { ...prog.gadgets, [reward]: cur + 1 },
  };
  ctx.setProgression(next);
  saveProgression(next);
  ctx.callbacks.onProgressionSync({ ...next });
  ctx.showPickupNotice(
    `KILLSTREAK (${streak}): +1 ${def.name.toUpperCase()} READY [${def.hotkey}]`,
  );
}

export function handleEnemyKilled(
  ctx: EngineContext,
  res: EnemyDamageResult,
  isHeadshot: boolean,
  weaponName: string,
  fromGadget = false,
  weaponIdForMastery?: string,
): void {
  const { state } = ctx;
  state.kills++;
  state.streak++;
  state.maxStreakRun = Math.max(state.maxStreakRun, state.streak);
  if (isHeadshot) state.headshots++;
  state.lastCombatActivityTime = state.matchElapsed;

  // Multi-kill & Longshot tracking for Post-Match Medals
  const nowSec = state.matchElapsed;
  state.recentKillTimes = state.recentKillTimes.filter((t) => nowSec - t <= 5.0);
  state.recentKillTimes.push(nowSec);
  if (state.recentKillTimes.length === 2 && nowSec - state.recentKillTimes[0] <= 4.0) {
    state.doubleKillsRun++;
    ctx.audio.playVoiceCallout('voMultiKill');
  } else if (state.recentKillTimes.length >= 3) {
    state.tripleKillsRun++;
    state.recentKillTimes = [];
    ctx.audio.playVoiceCallout('voMultiKill', true);
  }

  const hvtBounty = ctx.tactical.onEnemyKilled(res.enemyId);
  if (hvtBounty) {
    ctx.awardCredits(hvtBounty.rewardCredits);
    state.armorPlates = Math.min(5, state.armorPlates + hvtBounty.rewardPlates);
    state.score += 400;
    ctx.audio.playVoiceCallout('voObjectiveAchieved', true);
    ctx.showPickupNotice(
      `HVT BOUNTY ELIMINATED: +$${hvtBounty.rewardCredits} CR · +${hvtBounty.rewardPlates} PLATES!`,
    );
  }
  if (dist3D(ctx.player.position, res.position) >= 35) {
    state.longshotsRun++;
  }

  let prog = ctx.getProgression();
  if (hasPerk(prog.equippedPerks, 'scavenger')) {
    const activeDef = ctx.weapon.getActiveDefinition();
    const bonusRounds = Math.max(4, Math.round(activeDef.magSize * 0.25));
    ctx.weapon.refillActiveWeaponReserve(bonusRounds, false, ctx.audio);
  }

  if (weaponIdForMastery) {
    prog = recordWeaponKill(prog, weaponIdForMastery);
    ctx.setProgression(prog);
  }

  state.abilityRuntime = addAbilityCharge(
    state.abilityRuntime,
    18,
    state.gauntletMods.abilityChargeMult,
  );
  if (state.gauntletMods.vampireHpOnKill > 0) {
    ctx.player.heal(state.gauntletMods.vampireHpOnKill);
    ctx.player.addArmor(state.gauntletMods.vampireArmorOnKill);
  }
  if (state.gauntletMods.autoRefillMagOnKill) {
    ctx.weapon.refillActiveMagInstant();
  }

  const op = getPlayerModelById(prog.equippedOperatorId);
  const perkCreditMult = hasPerk(prog.equippedPerks, 'bounty_hunter') ? 1.25 : 1.0;
  const mutatorMult = computeMutatorMultiplier(state.activeMutators);
  const prestigeMult = getPrestigeMultiplier(ctx.careerDb.getSnapshot().profile.prestigeLevel ?? 0);

  const earnedScore = calculateKillScore(isHeadshot, state.streak, res.scoreValue);
  const earnedCredits = Math.round(
    calculateKillCredits(
      res.bountyCredits,
      isHeadshot,
      state.streak,
      op.creditMult * perkCreditMult * state.gauntletMods.creditBonusMult,
    ) *
      mutatorMult *
      prestigeMult,
  );
  state.score += earnedScore;
  ctx.awardCredits(earnedCredits);

  state.lastKillInfo = {
    victimName: res.label,
    weaponName,
    isHeadshot,
  };

  if (!fromGadget) {
    grantKillstreakGadget(ctx, state.streak);
    const ssRes = ctx.scorestreaks.onPlayerKill();
    if (ssRes.newlyUnlocked === 'emp') {
      ctx.showPickupNotice('3-KILL STREAK UNLOCKED: [8] EMP PULSE READY!');
    } else if (ssRes.newlyUnlocked === 'supply_drop') {
      ctx.showPickupNotice('5-KILL STREAK UNLOCKED: [9] PARACHUTE SUPPLY DROP READY!');
    } else if (ssRes.newlyUnlocked === 'airstrike') {
      ctx.showPickupNotice('7-KILL STREAK UNLOCKED: [0] PRECISION CARPET AIRSTRIKE READY!');
    }
  }

  // Level 5 & Level 10 Elimination mid-match Biome Boss deployment
  if (
    state.modeId === 'elimination' &&
    (state.levelNumber === 5 || state.levelNumber === 10) &&
    !state.bossSpawnedThisMatch &&
    state.worldId !== 'target_range' &&
    state.kills >= Math.floor(state.targetKills * 0.5)
  ) {
    state.bossSpawnedThisMatch = true;
    const bossDef = getBiomeBossDefinition(state.worldId);
    ctx.boss.spawnBoss(
      { x: 0, y: 0, z: -20 },
      state.levelNumber === 10 ? 1.8 : 1.2,
      ctx.audio,
      state.worldId,
    );
    ctx.showPickupNotice(`ALERT: ${bossDef.name} ENTERED SECTOR!`);
  }

  if (state.modeId === 'time_attack') {
    state.timeRemainingSec = Math.min(120, state.timeRemainingSec + 4);
  }

  if (state.modeId === 'gun_game') {
    const nextStep = getGunGameWeaponId(state.kills);
    if (nextStep.step > state.gunGameStep) {
      state.gunGameStep = nextStep.step;
      ctx.weapon.forceWeaponInSlot(0, nextStep.weaponId);
      ctx.syncAvatarWeapon();
      ctx.audio.playWaveClear();
      ctx.showPickupNotice(`PROMOTED: ${getWeaponById(nextStep.weaponId).name.toUpperCase()}`);
    }
  }

  ctx.weapon.triggerHitMarker('kill');
  ctx.audio.playKillConfirm();
  ctx.input.rumble(110, 0.35, 0.55);
  ctx.vfx.spawnEnergyRing(res.position, isHeadshot ? 0xf59e0b : 0xef4444);
  state.hitstopTimer = 0.032;

  state.killFeedText = `${res.label} eliminated · ${weaponName}${isHeadshot ? ' [HS]' : ''} +$${earnedCredits}`;
  state.killFeedTimer = 2.8;
  ctx.emitHud();
}

export function applyPickup(
  ctx: EngineContext,
  type: PickupType,
): { collected: boolean; notice: string; colorHex: number } {
  if (type === 'medkit') {
    const ok = ctx.player.heal(40);
    return { collected: ok, notice: '+40 HP MEDKIT', colorHex: 0xef4444 };
  }
  if (type === 'armor') {
    const ok = ctx.player.addArmor(35);
    return { collected: ok, notice: '+35 BALLISTIC ARMOR', colorHex: 0x38bdf8 };
  }
  if (type === 'ammo') {
    const ok = ctx.weapon.addReserveAmmoToAll(0.5);
    return { collected: ok, notice: 'AMMO CRATE RESUPPLY', colorHex: 0xf59e0b };
  }
  if (type === 'grenade') {
    const prog = ctx.getProgression();
    const active = prog.activeThrowable;
    const def = getThrowableById(active);
    const cur = prog.throwables[active] ?? 0;
    if (cur >= def.maxCarry) return { collected: false, notice: '', colorHex: 0xf97316 };
    const next = {
      ...prog,
      throwables: { ...prog.throwables, [active]: cur + 1 },
    };
    ctx.setProgression(next);
    saveProgression(next);
    ctx.callbacks.onProgressionSync({ ...next });
    return { collected: true, notice: `+1 ${def.name.toUpperCase()}`, colorHex: 0xf97316 };
  }
  if (type === 'credits') {
    ctx.awardCredits(250);
    return { collected: true, notice: '+$250 BOUNTY CACHE', colorHex: 0xfacc15 };
  }
  if (type === 'quad_damage') {
    ctx.player.activateQuadDamage(12);
    return { collected: true, notice: 'QUAD DAMAGE (2x DMG · 12s)', colorHex: 0xfb923c };
  }
  if (type === 'gadget_pack') {
    const prog = ctx.getProgression();
    let chosen: GadgetType | null = null;
    let lowest = Infinity;
    for (const g of GADGET_ORDER) {
      const def = getGadgetById(g);
      const cur = prog.gadgets[g] ?? 0;
      if (cur < def.maxCarry && cur < lowest) {
        lowest = cur;
        chosen = g;
      }
    }
    if (!chosen) return { collected: false, notice: '', colorHex: 0x22d3ee };
    const chosenDef = getGadgetById(chosen);
    const next = {
      ...prog,
      gadgets: { ...prog.gadgets, [chosen]: (prog.gadgets[chosen] ?? 0) + 1 },
    };
    ctx.setProgression(next);
    saveProgression(next);
    ctx.callbacks.onProgressionSync({ ...next });
    return {
      collected: true,
      notice: `+1 ${chosenDef.name.toUpperCase()} PACK`,
      colorHex: 0x22d3ee,
    };
  }
  if (type === 'adrenaline') {
    ctx.player.activateOverdrive(10);
    ctx.player.heal(25);
    return { collected: true, notice: 'ADRENALINE SURGE (+SPEED / +25 HP)', colorHex: 0x34d399 };
  }
  if (type === 'intel_cache') {
    ctx.awardCredits(500);
    ctx.state.score += 300;
    return { collected: true, notice: 'INTEL CACHE (+$500 CR · +300 PTS)', colorHex: 0xfacc15 };
  }
  ctx.player.activateOverdrive(10);
  return { collected: true, notice: 'OVERDRIVE STIM (10s SPEED + ROF)', colorHex: 0xc084fc };
}
