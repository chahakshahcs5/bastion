import { getGadgetById } from '../data/AttachmentsCatalog';
import { getThrowableById, THROWABLE_ORDER } from '../data/ThrowablesCatalog';
import type { InputSnapshot } from '../input/InputManager';
import type { Vec3Tuple } from '../types/game';
import { getAmmoPackPrice, saveProgression } from '../utils/EconomySystem';
import { addAbilityCharge, computeStealthShotDamage } from '../utils/GameplayFeaturesLogic';
import { dist3D } from '../utils/MathUtils';
import { GADGET_ORDER, type EngineContext } from './EngineContext';

function applyThrowableSplashDamage(
  ctx: EngineContext,
  pos: Vec3Tuple,
  radius: number,
  damage: number,
  bossMult: number,
  weaponId: string,
  weaponName: string,
  empMode = false,
): void {
  const mpMode = ctx.state.activeMpRoom?.mode;
  const isPvp = mpMode === 'pvp';
  const isNonHostCoop =
    mpMode === 'coop' && ctx.state.activeMpRoom?.hostId !== ctx.mpClient.playerId;

  if (isPvp) {
    const rayStart: Vec3Tuple = { x: pos.x, y: pos.y + 0.35, z: pos.z };
    for (const hit of ctx.remotePlayers.findPlayersInRadius(pos, radius)) {
      const targetCenter: Vec3Tuple = {
        x: hit.position.x,
        y: hit.position.y + 1.0,
        z: hit.position.z,
      };
      if (!ctx.physics.hasLineOfSight(rayStart, targetCenter)) continue;
      ctx.mpClient.sendPvpHit({
        targetId: hit.targetId,
        weaponId,
        weaponName,
        distance: hit.distance,
        pelletHits: 1,
        isHeadshot: false,
      });
      ctx.weapon.triggerHitMarker('body');
      ctx.audio.playHitMarker(false);
    }
    return;
  }

  if (isNonHostCoop) {
    for (const n of ctx.enemies.findNearbyEnemies(null, pos, radius, 16)) {
      const d = dist3D(pos, n.position);
      const falloff = Math.max(0.25, 1 - d / Math.max(0.1, radius));
      ctx.mpClient.sendCoopEvent({
        kind: 'enemy_hit',
        enemyId: n.id,
        damage: Math.max(1, Math.round(damage * falloff)),
        isHeadshot: false,
        weaponId,
        weaponName,
      });
      ctx.weapon.triggerHitMarker('body');
    }
    if (ctx.boss.isActive() && bossMult > 0) {
      const dBoss = dist3D(pos, ctx.boss.getWorldPosition());
      if (dBoss <= radius + 1.8) {
        const falloff = Math.max(0.3, 1 - dBoss / Math.max(0.1, radius + 1.8));
        ctx.mpClient.sendCoopEvent({
          kind: 'boss_hit',
          damage: Math.max(1, Math.round(damage * bossMult * falloff)),
          weaponId,
          weaponName,
        });
      }
    }
    return;
  }

  const results = ctx.enemies.damageEnemiesInRadius(
    pos,
    radius,
    damage,
    ctx.player.position,
    empMode,
  );
  for (const r of results) {
    if (r.killed) ctx.handleEnemyKilled(r, false, weaponName, false);
  }
  if (bossMult > 0) {
    const bRes = ctx.boss.damageBossInRadius(pos, radius, damage * bossMult, ctx.vfx, ctx.audio);
    if (bRes.hit) ctx.handleBossDamageResult(bRes.killed, bRes.enteredPhase2, weaponName);
  }
}

export function stepWeaponAndGearCombat(
  ctx: EngineContext,
  simDt: number,
  realDt: number,
  inputSnap: InputSnapshot,
  takedownTarget: { id: string; label: string } | null,
): void {
  const { state } = ctx;
  const settings = ctx.getSettings();
  const builtWorld = ctx.getBuiltWorld();
  const activeWeaponDef = ctx.weapon.getActiveDefinition();
  const isPvp = state.activeMpRoom?.mode === 'pvp';
  const isNonHostCoop =
    state.activeMpRoom?.mode === 'coop' && state.activeMpRoom.hostId !== ctx.mpClient.playerId;

  const tpsMuzzleWorld =
    settings.cameraMode === 'tps'
      ? ctx.playerAvatar.getWorldMuzzlePosition(ctx.scratchTpsMuzzle)
      : null;

  const suppressFireForInteractive =
    ctx.interactive.isDrivingVehicle ||
    ctx.interactive.isMountedOnTurret ||
    ctx.nextWave.isDroneActive() ||
    state.platingTimer > 0 ||
    (state.activeMpRoom?.mode === 'coop' && ctx.player.health <= 0);
  const weaponInput = suppressFireForInteractive
    ? { ...inputSnap, fireHeld: false, fireJustPressed: false, meleeJustPressed: false }
    : inputSnap;

  // Build lockable target list for Hydra Homing Missile Launcher
  const lockTargets: Array<{ id: string; pos: Vec3Tuple; label: string }> = [];
  if (activeWeaponDef.specialMechanic === 'homing') {
    for (const e of ctx.enemies.getAliveTargets()) {
      lockTargets.push({
        id: e.id,
        pos: { x: e.position.x, y: e.headY - 0.35, z: e.position.z },
        label: 'HOSTILE',
      });
    }
    if (ctx.boss.isActive()) {
      const bp = ctx.boss.getWorldPosition();
      lockTargets.push({
        id: 'boss_titan',
        pos: { x: bp.x, y: bp.y + 1.8, z: bp.z },
        label: ctx.boss.getBossName(),
      });
    }
    for (const g of ctx.tactical.getLockableGeneratorTargets()) {
      lockTargets.push({
        id: g.id,
        pos: { x: g.position.x, y: g.position.y + 1.6, z: g.position.z },
        label: g.label,
      });
    }
  }

  const shotOutcome = ctx.weapon.update(
    simDt,
    realDt,
    weaponInput,
    ctx.player,
    ctx.renderEngine.camera,
    ctx.physics,
    ctx.audio,
    ctx.vfx,
    settings.cameraMode,
    tpsMuzzleWorld,
    (origin, dir, maxDist) => ctx.enemies.raycastEnemies(origin, dir, maxDist),
    builtWorld.explosiveBarrels,
    state.modeId !== 'gun_game' || state.worldId === 'target_range',
    (origin, dir, maxDist) => ctx.destructibles.raycastDestructibles(origin, dir, maxDist),
    (origin, dir, maxDist) => ctx.boss.raycastBoss(origin, dir, maxDist),
    suppressFireForInteractive,
    (origin, dir, maxDist) => ctx.nextWave.raycastFloodlights(origin, dir, maxDist),
    {
      raycastGenerators: (origin, dir, maxDist) =>
        ctx.tactical.raycastGenerators(origin, dir, maxDist),
      raycastPvpTarget: isPvp
        ? (origin, dir, maxDist) => ctx.remotePlayers.raycastPvpTarget(origin, dir, maxDist)
        : undefined,
      evaluateAWallAmp: (origin, end) => ctx.tactical.evaluatePlayerShotAmp(origin, end),
      lockTargets,
    },
  );

  if (shotOutcome.reloadJustStarted) {
    ctx.audio.playVoiceCallout('voReloading');
  }
  if (shotOutcome.altFireNotice) {
    ctx.showPickupNotice(shotOutcome.altFireNotice);
  }
  if (shotOutcome.underbarrelGrenadeFired) {
    ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
    const eye = ctx.player.getEyePosition();
    ctx.throwables.throwItem(
      'frag',
      eye,
      {
        x: ctx.scratchCamDir.x * 1.25,
        y: ctx.scratchCamDir.y * 1.25 + 0.08,
        z: ctx.scratchCamDir.z * 1.25,
      },
      ctx.audio,
      ctx.physics,
    );
    ctx.audio.playVoiceCallout('voFireInTheHole');
  }
  if (shotOutcome.homingMissileFired) {
    ctx.tactical.launchHomingMissile(
      shotOutcome.homingMissileFired.origin,
      shotOutcome.homingMissileFired.dir,
      shotOutcome.homingMissileFired.targetId,
      shotOutcome.homingMissileFired.damage,
    );
  }
  if (shotOutcome.hitGeneratorId && shotOutcome.hitGeneratorDamage > 0) {
    const gRes = ctx.tactical.damageGenerator(
      shotOutcome.hitGeneratorId,
      shotOutcome.hitGeneratorDamage,
      ctx.audio,
    );
    ctx.weapon.triggerHitMarker(gRes?.destroyed ? 'kill' : 'body');
    ctx.audio.playHitMarker(Boolean(gRes?.destroyed));
    if (gRes?.destroyed) {
      ctx.vfx.spawnExplosion(gRes.position, 6.2);
      ctx.vfx.spawnSurfaceDecal(gRes.position, { x: 0, y: 1, z: 0 }, 'crack');
      ctx.awardCredits(200);
      state.score += 300;
      ctx.showPickupNotice(
        gRes.phaseAdvancedTo2
          ? 'ALL SHIELD GENERATORS DESTROYED — BREACH VAULT DOOR [E] OR [.]!'
          : 'SHIELD GENERATOR CORE DESTROYED (+$200 CR)!',
      );
    }
  }

  if (shotOutcome.hitFloodlightId) {
    const brokenPos = ctx.nextWave.shatterFloodlight(shotOutcome.hitFloodlightId);
    if (brokenPos) {
      ctx.vfx.spawnEnergyRing(brokenPos, 0xfde68a);
      ctx.audio.playHitMarker(true);
      ctx.showPickupNotice('ARENA FLOODLIGHT SHATTERED · STEALTH DARK POCKET CREATED!');
    }
  }

  if (shotOutcome.reloadJustCompleted && state.gauntletMods.explosiveReloadDamage > 0) {
    ctx.vfx.spawnExplosion(ctx.player.position, 6.5);
    ctx.audio.playExplosion();
    ctx.applyRadialExplosion(
      ctx.player.position,
      6.5,
      state.gauntletMods.explosiveReloadDamage,
      'Explosive Reload',
    );
    ctx.showPickupNotice('EXPLOSIVE RELOAD SHOCKWAVE!');
  }

  if (shotOutcome.fired) {
    state.lastCombatActivityTime = state.matchElapsed;
    ctx.weaponStats.recordShot(activeWeaponDef.id, activeWeaponDef.name);
    const rumblePower =
      activeWeaponDef.category === 'shotgun' || activeWeaponDef.category === 'sniper'
        ? 0.55
        : activeWeaponDef.category === 'lmg'
          ? 0.36
          : 0.22;
    ctx.input.rumble(65, rumblePower * 0.7, rumblePower);
    if (settings.cameraMode === 'tps') {
      ctx.playerAvatar.triggerRecoil(0.12);
    }

    if (state.activeMpRoom) {
      const camPos = ctx.renderEngine.camera.position;
      ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
      const orig: Vec3Tuple = { x: camPos.x, y: camPos.y, z: camPos.z };
      const dir: Vec3Tuple = {
        x: ctx.scratchCamDir.x,
        y: ctx.scratchCamDir.y,
        z: ctx.scratchCamDir.z,
      };
      ctx.mpClient.sendPlayerFired(
        orig,
        dir,
        shotOutcome.lastShotEndPoint ?? undefined,
        activeWeaponDef.id,
      );
    }
  }

  if (isPvp && shotOutcome.pvpHits.length > 0) {
    const grouped = new Map<
      string,
      {
        targetId: string;
        isMelee: boolean;
        pelletHits: number;
        isHeadshot: boolean;
        minDist: number;
      }
    >();
    for (const h of shotOutcome.pvpHits) {
      const key = `${h.targetId}:${h.isMelee ? 'm' : 'g'}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.pelletHits += 1;
        existing.isHeadshot = existing.isHeadshot || h.isHeadshot;
        existing.minDist = Math.min(existing.minDist, h.distance);
      } else {
        grouped.set(key, {
          targetId: h.targetId,
          isMelee: h.isMelee,
          pelletHits: 1,
          isHeadshot: h.isHeadshot,
          minDist: h.distance,
        });
      }
    }
    for (const hit of grouped.values()) {
      if (!hit.isMelee) {
        ctx.mpClient.syncWeaponImmediate(activeWeaponDef.id);
      }
      ctx.mpClient.sendPvpHit({
        targetId: hit.targetId,
        weaponId: hit.isMelee ? 'combat_knife' : activeWeaponDef.id,
        weaponName: hit.isMelee ? 'Combat Knife' : activeWeaponDef.name,
        distance: hit.minDist,
        pelletHits: hit.pelletHits,
        isHeadshot: hit.isHeadshot,
      });
      ctx.weapon.triggerHitMarker(hit.isHeadshot ? 'head' : 'body');
      ctx.audio.playHitMarker(hit.isHeadshot);
    }
  }

  if (shotOutcome.outOfAmmoAttempted) {
    if (settings.autoBuyAmmo) {
      ctx.buyActiveWeaponAmmo(true);
    } else {
      const price = getAmmoPackPrice(activeWeaponDef.category);
      ctx.showPickupNotice(`OUT OF AMMO · PRESS [U] TO BUY ($${price} CR)`);
    }
  }

  const oneHitMult = state.activeMutators.includes('one_hit_tactical') ? 3.0 : 1.0;

  // Melee Knife & Instant Stealth Rear Takedowns
  if (shotOutcome.meleeTriggered) {
    state.lastCombatActivityTime = state.matchElapsed;
    if (takedownTarget) {
      if (isNonHostCoop) {
        ctx.mpClient.sendCoopEvent({
          kind: 'enemy_hit',
          enemyId: takedownTarget.id,
          damage: 999,
          isHeadshot: true,
          weaponId: 'combat_knife',
          weaponName: 'Stealth Takedown',
          impulseDir: shotOutcome.shotDir ?? undefined,
        });
        ctx.weapon.triggerHitMarker('kill');
        ctx.audio.playHitMarker(true);
        ctx.player.addTrauma(0.28);
      } else {
        const dmgRes = ctx.enemies.damageEnemy(
          takedownTarget.id,
          999,
          ctx.player.position,
          shotOutcome.shotDir ?? undefined,
          12.0,
        );
        ctx.weaponStats.recordHit('combat_knife', 'STEALTH TAKEDOWN', 999, true, dmgRes.killed);
        ctx.player.addTrauma(0.28);
        if (dmgRes.killed) {
          state.meleeKillsRun++;
          ctx.awardCredits(75);
          ctx.showPickupNotice('SILENT REAR TAKEDOWN! (+$75 CR)');
          ctx.handleEnemyKilled(dmgRes, true, 'Stealth Takedown', false);
        }
      }
    } else if (shotOutcome.meleeHitBoss) {
      const dmg = Math.round(120 * oneHitMult);
      if (isNonHostCoop) {
        ctx.mpClient.sendCoopEvent({
          kind: 'boss_hit',
          damage: dmg,
          weaponId: 'combat_knife',
          weaponName: 'Combat Knife',
        });
        ctx.weapon.triggerHitMarker('head');
        ctx.audio.playHitMarker(true);
      } else {
        const bRes = ctx.boss.damageBoss(dmg, ctx.vfx, ctx.audio);
        ctx.weapon.triggerHitMarker('head');
        ctx.audio.playHitMarker(true);
        ctx.weaponStats.recordHit('combat_knife', 'COMBAT KNIFE', dmg, false, bRes.killed);
        ctx.handleBossDamageResult(
          bRes.killed,
          bRes.enteredPhase2,
          'Combat Knife',
          bRes.shatteredPlateLabel,
        );
      }
    } else if (shotOutcome.meleeHitEnemyId) {
      const dmg = Math.round(95 * oneHitMult);
      if (isNonHostCoop) {
        ctx.mpClient.sendCoopEvent({
          kind: 'enemy_hit',
          enemyId: shotOutcome.meleeHitEnemyId,
          damage: dmg,
          isHeadshot: false,
          weaponId: 'combat_knife',
          weaponName: 'Combat Knife',
          impulseDir: shotOutcome.shotDir ?? undefined,
        });
        ctx.weapon.triggerHitMarker('body');
        ctx.audio.playHitMarker(false);
      } else {
        const dmgRes = ctx.enemies.damageEnemy(
          shotOutcome.meleeHitEnemyId,
          dmg,
          ctx.player.position,
          shotOutcome.shotDir ?? undefined,
          9.5,
        );
        ctx.weaponStats.recordHit('combat_knife', 'COMBAT KNIFE', dmg, false, dmgRes.killed);
        if (state.bootCamp.active) {
          state.bootCamp.steps.hitTarget = true;
          ctx.checkBootCampCompletion();
        }
        if (state.worldId === 'target_range') {
          ctx.rangeDps.recordHit(dmg, false);
          ctx.weapon.triggerHitMarker('head');
          ctx.audio.playHitMarker(true);
        } else if (dmgRes.killed) {
          state.meleeKillsRun++;
          ctx.handleEnemyKilled(dmgRes, false, 'Combat Knife', false);
        } else {
          ctx.weapon.triggerHitMarker('body');
          ctx.audio.playHitMarker(false);
        }
      }
    } else if (shotOutcome.meleeHitDestructibleId) {
      if (isNonHostCoop) {
        ctx.mpClient.sendCoopEvent({
          kind: 'destructible_hit',
          destructibleId: shotOutcome.meleeHitDestructibleId,
          damage: 80,
        });
      } else {
        const dRes = ctx.destructibles.damageDestructible(
          shotOutcome.meleeHitDestructibleId,
          80,
          ctx.physics,
          ctx.audio,
        );
        if (dRes?.broken) {
          state.destructiblesBrokenRun++;
          ctx.showPickupNotice(
            dRes.kind === 'glass' ? 'GLASS PANEL SHATTERED' : 'COVER CRATE BREACHED',
          );
        }
      }
    }
  }

  // Gun Hit on Boss
  if (shotOutcome.hitBossDamage > 0) {
    const scaledBossDmg = Math.round(shotOutcome.hitBossDamage * oneHitMult);
    state.abilityRuntime = addAbilityCharge(
      state.abilityRuntime,
      7,
      state.gauntletMods.abilityChargeMult,
    );
    if (isNonHostCoop) {
      ctx.mpClient.sendCoopEvent({
        kind: 'boss_hit',
        damage: scaledBossDmg,
        plateId: shotOutcome.hitBossPlateId ?? undefined,
        weaponId: activeWeaponDef.id,
        weaponName: activeWeaponDef.name,
      });
      ctx.weaponStats.recordHit(
        activeWeaponDef.id,
        activeWeaponDef.name,
        scaledBossDmg,
        shotOutcome.hitBossHeadshot,
        false,
      );
      ctx.weapon.triggerHitMarker(shotOutcome.hitBossHeadshot ? 'head' : 'body');
      ctx.audio.playHitMarker(shotOutcome.hitBossHeadshot);
    } else {
      const bRes = ctx.boss.damageBoss(
        scaledBossDmg,
        ctx.vfx,
        ctx.audio,
        shotOutcome.hitBossPlateId ?? undefined,
      );
      ctx.weaponStats.recordHit(
        activeWeaponDef.id,
        activeWeaponDef.name,
        scaledBossDmg,
        shotOutcome.hitBossHeadshot,
        bRes.killed,
      );
      ctx.weapon.triggerHitMarker(shotOutcome.hitBossHeadshot ? 'head' : 'body');
      ctx.audio.playHitMarker(shotOutcome.hitBossHeadshot);
      ctx.handleBossDamageResult(
        bRes.killed,
        bRes.enteredPhase2,
        activeWeaponDef.name,
        bRes.shatteredPlateLabel,
      );
    }
  }

  // Gun Hit on Regular Enemy
  if (shotOutcome.hitEnemyId && shotOutcome.damageDealt > 0) {
    const blockedByHeadshotsOnly =
      state.activeMutators.includes('headshots_only') &&
      !shotOutcome.hitIsHeadshot &&
      state.worldId !== 'target_range';

    if (blockedByHeadshotsOnly) {
      ctx.showPickupNotice('HEADSHOTS ONLY MUTATOR — AIM FOR HEAD!');
    } else {
      const unalerted = ctx.enemies.isEnemyUnalerted(shotOutcome.hitEnemyId);
      const stealthCalc = computeStealthShotDamage(
        shotOutcome.damageDealt,
        shotOutcome.isSuppressedShot,
        unalerted,
        ctx.player.isCloaked,
      );
      const finalDmg = Math.round(stealthCalc.damage * oneHitMult);
      const knockback =
        activeWeaponDef.category === 'shotgun' || activeWeaponDef.category === 'sniper' ? 9.0 : 5.4;
      if (isNonHostCoop) {
        ctx.mpClient.sendCoopEvent({
          kind: 'enemy_hit',
          enemyId: shotOutcome.hitEnemyId,
          damage: finalDmg,
          isHeadshot: shotOutcome.hitIsHeadshot,
          weaponId: activeWeaponDef.id,
          weaponName: activeWeaponDef.name,
          impulseDir: shotOutcome.shotDir ?? undefined,
        });
        state.abilityRuntime = addAbilityCharge(
          state.abilityRuntime,
          5,
          state.gauntletMods.abilityChargeMult,
        );
        ctx.weaponStats.recordHit(
          activeWeaponDef.id,
          activeWeaponDef.name,
          finalDmg,
          shotOutcome.hitIsHeadshot,
          false,
        );
        ctx.weapon.triggerHitMarker(shotOutcome.hitIsHeadshot ? 'head' : 'body');
        ctx.audio.playHitMarker(shotOutcome.hitIsHeadshot);
      } else {
        const dmgRes = ctx.enemies.damageEnemy(
          shotOutcome.hitEnemyId,
          finalDmg,
          ctx.player.position,
          shotOutcome.shotDir ?? undefined,
          knockback,
        );
        state.abilityRuntime = addAbilityCharge(
          state.abilityRuntime,
          5,
          state.gauntletMods.abilityChargeMult,
        );

        if (
          (state.gauntletMods.cryoSlowSec > 0 || shotOutcome.overclockElement === 'cryo') &&
          !dmgRes.killed
        ) {
          ctx.enemies.slowEnemyById(
            shotOutcome.hitEnemyId,
            Math.max(
              state.gauntletMods.cryoSlowSec,
              shotOutcome.overclockElement === 'cryo' ? 3.2 : 0,
            ),
          );
        }
        if (shotOutcome.overclockElement === 'incendiary' && !dmgRes.killed) {
          const burnDmg = Math.max(10, Math.round(finalDmg * 0.25));
          const burnRes = ctx.enemies.damageEnemy(
            shotOutcome.hitEnemyId,
            burnDmg,
            ctx.player.position,
          );
          if (burnRes.killed) {
            ctx.handleEnemyKilled(
              burnRes,
              false,
              `${activeWeaponDef.name} (Incendiary)`,
              false,
              activeWeaponDef.id,
            );
          }
        }
        if (shotOutcome.overclockElement === 'shock' && state.worldId !== 'target_range') {
          const shockTargets = ctx.enemies.findNearbyEnemies(
            shotOutcome.hitEnemyId,
            dmgRes.position,
            9.5,
            1,
          );
          for (const st of shockTargets) {
            ctx.vfx.spawnRailTrail(dmgRes.position, st.position, 0xa855f7, 0.04);
            const sRes = ctx.enemies.damageEnemy(st.id, 28, ctx.player.position);
            if (sRes.killed) {
              ctx.handleEnemyKilled(
                sRes,
                false,
                `${activeWeaponDef.name} (Shock Arc)`,
                false,
                activeWeaponDef.id,
              );
            }
          }
        }

        if (state.gauntletMods.ricochetDamagePct > 0 && state.worldId !== 'target_range') {
          const bounceTargets = ctx.enemies.findNearbyEnemies(
            shotOutcome.hitEnemyId,
            dmgRes.position,
            11.0,
            1,
          );
          for (const bt of bounceTargets) {
            ctx.vfx.spawnRailTrail(dmgRes.position, bt.position, 0xfacc15, 0.025);
            const bounceRes = ctx.enemies.damageEnemy(
              bt.id,
              Math.round(finalDmg * state.gauntletMods.ricochetDamagePct),
              ctx.player.position,
            );
            if (bounceRes.killed) {
              ctx.handleEnemyKilled(bounceRes, false, 'Ricochet Round', false);
            }
          }
        }

        if (
          state.gauntletMods.chainLightningDamage > 0 &&
          shotOutcome.hitIsHeadshot &&
          state.worldId !== 'target_range'
        ) {
          const arcTargets = ctx.enemies.findNearbyEnemies(
            shotOutcome.hitEnemyId,
            dmgRes.position,
            10.5,
            2,
          );
          for (const at of arcTargets) {
            ctx.vfx.spawnRailTrail(dmgRes.position, at.position, 0x38bdf8, 0.045);
            const arcRes = ctx.enemies.damageEnemy(
              at.id,
              state.gauntletMods.chainLightningDamage,
              ctx.player.position,
            );
            if (arcRes.killed) {
              ctx.handleEnemyKilled(arcRes, false, 'Chain Lightning', false);
            }
          }
        }

        ctx.weaponStats.recordHit(
          activeWeaponDef.id,
          activeWeaponDef.name,
          finalDmg,
          shotOutcome.hitIsHeadshot,
          dmgRes.killed,
        );
        if (state.bootCamp.active) {
          state.bootCamp.steps.hitTarget = true;
          ctx.checkBootCampCompletion();
        }

        if (state.worldId === 'target_range') {
          ctx.rangeDps.recordHit(finalDmg, shotOutcome.hitIsHeadshot);
          ctx.weapon.triggerHitMarker(shotOutcome.hitIsHeadshot ? 'head' : 'body');
          ctx.audio.playHitMarker(shotOutcome.hitIsHeadshot);
        } else if (dmgRes.killed) {
          if (stealthCalc.isStealthBonus) {
            ctx.showPickupNotice('STEALTH CRIT ELIMINATION!');
          } else if (shotOutcome.penetratedCover) {
            ctx.showPickupNotice('WALLBANG PENETRATION KILL!');
          }
          ctx.handleEnemyKilled(
            dmgRes,
            shotOutcome.hitIsHeadshot,
            activeWeaponDef.name,
            false,
            activeWeaponDef.id,
          );
        } else {
          ctx.weapon.triggerHitMarker(shotOutcome.hitIsHeadshot ? 'head' : 'body');
          ctx.audio.playHitMarker(shotOutcome.hitIsHeadshot);
        }
      }
    }
  }

  if (shotOutcome.hitDestructibleId && shotOutcome.hitDestructibleDamage > 0) {
    if (isNonHostCoop) {
      ctx.mpClient.sendCoopEvent({
        kind: 'destructible_hit',
        destructibleId: shotOutcome.hitDestructibleId,
        damage: shotOutcome.hitDestructibleDamage,
      });
    } else {
      const dRes = ctx.destructibles.damageDestructible(
        shotOutcome.hitDestructibleId,
        shotOutcome.hitDestructibleDamage,
        ctx.physics,
        ctx.audio,
      );
      if (dRes?.broken) {
        state.destructiblesBrokenRun++;
        ctx.showPickupNotice(
          dRes.kind === 'glass' ? 'TEMPERED GLASS SHATTERED' : 'WOODEN CRATE DESTROYED',
        );
      }
    }
  }

  if (shotOutcome.hitBarrelId) {
    ctx.damageExplosiveBarrel(shotOutcome.hitBarrelId, activeWeaponDef.damage);
  }

  // Tactical Gadgets ([4] Turret, [5] UAV, [6] Claymore, [7] Orbital)
  if (inputSnap.gadgetUseIndex !== null && simDt > 0) {
    const gType = GADGET_ORDER[inputSnap.gadgetUseIndex];
    if (gType) {
      const prog = ctx.getProgression();
      const count = prog.gadgets[gType] ?? 0;
      if (count > 0) {
        const next = {
          ...prog,
          gadgets: { ...prog.gadgets, [gType]: count - 1 },
        };
        ctx.setProgression(next);
        saveProgression(next);
        ctx.callbacks.onProgressionSync({ ...next });
        const notice = ctx.gadgets.deployGadget(
          gType,
          ctx.player,
          ctx.renderEngine.camera,
          ctx.physics,
          ctx.vfx,
          ctx.audio,
        );
        ctx.showPickupNotice(notice);
      } else {
        const def = getGadgetById(gType);
        ctx.audio.playEmptyClick();
        ctx.showPickupNotice(
          `NO ${def.name.toUpperCase()} — ${def.streakUnlock} KILLSTREAK OR ARMORY [B]`,
        );
      }
    }
  }

  ctx.gadgets.update(
    simDt,
    ctx.player,
    ctx.enemies,
    ctx.boss,
    ctx.destructibles,
    ctx.physics,
    ctx.vfx,
    ctx.audio,
    (label, bountyCredits, scoreValue, pos) => {
      if (isNonHostCoop) return;
      state.gadgetKillsRun++;
      ctx.handleEnemyKilled(
        {
          enemyId: '',
          killed: true,
          label,
          archetype: 'trooper',
          bountyCredits,
          scoreValue,
          position: pos,
        },
        false,
        'Tactical Gadget',
        true,
      );
    },
    (killed, enteredPhase2) => {
      if (isNonHostCoop) return;
      ctx.handleBossDamageResult(killed, enteredPhase2, 'Tactical Support');
    },
    (brokenCount) => {
      if (isNonHostCoop) return;
      state.destructiblesBrokenRun += brokenCount;
    },
  );

  // Throwables cycling (T) & throwing (G)
  if (inputSnap.cycleThrowableJustPressed) {
    const prog = ctx.getProgression();
    const idx = THROWABLE_ORDER.indexOf(prog.activeThrowable);
    const nextType = THROWABLE_ORDER[(idx + 1) % THROWABLE_ORDER.length];
    ctx.setProgression({ ...prog, activeThrowable: nextType });
    ctx.showPickupNotice(`EQUIPPED ${getThrowableById(nextType).name.toUpperCase()}`);
  }

  if (inputSnap.throwJustPressed && simDt > 0) {
    const prog = ctx.getProgression();
    const activeType = prog.activeThrowable;
    const count = prog.throwables[activeType] ?? 0;
    if (count > 0) {
      const next = {
        ...prog,
        throwables: { ...prog.throwables, [activeType]: count - 1 },
      };
      ctx.setProgression(next);
      saveProgression(next);
      ctx.callbacks.onProgressionSync({ ...next });

      ctx.renderEngine.camera.getWorldDirection(ctx.scratchCamDir);
      const eye = ctx.player.getEyePosition();
      ctx.throwables.throwItem(
        activeType,
        eye,
        { x: ctx.scratchCamDir.x, y: ctx.scratchCamDir.y, z: ctx.scratchCamDir.z },
        ctx.audio,
        ctx.physics,
      );
      ctx.audio.playVoiceCallout('voFireInTheHole');
      if (state.bootCamp.active) {
        state.bootCamp.steps.throwGrenade = true;
        ctx.checkBootCampCompletion();
      }
    } else {
      ctx.audio.playEmptyClick();
      ctx.showPickupNotice(
        `NO ${getThrowableById(activeType).name.toUpperCase()} LEFT (STORE [B])`,
      );
    }
  }

  ctx.throwables.update(simDt, ctx.physics, ctx.audio, ctx.vfx, {
    onFragExplode: (pos, radius, damage) => {
      ctx.player.addTrauma(0.55);
      ctx.input.rumble(180, 0.5, 0.8);
      ctx.applyRadialExplosion(pos, radius, damage, 'Frag Explosive', 'frag');
    },
    onFlashDetonate: (pos, radius, damage) => {
      ctx.player.addTrauma(0.28);
      if (!isPvp && !isNonHostCoop) {
        const stunned = ctx.enemies.stunEnemiesInRadius(pos, radius, 3.6);
        if (stunned > 0) {
          ctx.showPickupNotice(`FLASHBANG STUNNED ${stunned} HOSTILE${stunned > 1 ? 'S' : ''}`);
        }
      }
      applyThrowableSplashDamage(ctx, pos, radius, damage, 0, 'flash', 'M84 Flashbang');
    },
    onThermiteTick: (pos, radius, damage) => {
      applyThrowableSplashDamage(ctx, pos, radius, damage, 1.0, 'thermite', 'TH3 Thermite');
    },
    onCryoFreeze: (pos, radius, damage) => {
      if (!isPvp && !isNonHostCoop) {
        const slowed = ctx.enemies.slowEnemiesInRadius(pos, radius, 5.5);
        if (slowed > 0) {
          ctx.showPickupNotice(`CRYO CELL FROZE ${slowed} HOSTILE${slowed > 1 ? 'S' : ''}`);
        }
      }
      applyThrowableSplashDamage(ctx, pos, radius, damage, 1.0, 'cryo', 'Cryo Cell');
    },
    onEmpDetonate: (pos, radius, damage) => {
      ctx.player.addTrauma(0.32);
      ctx.input.rumble(150, 0.65, 0.5);
      if (!isPvp && !isNonHostCoop) {
        const stunned = ctx.enemies.stunEnemiesInRadius(pos, radius, 4.5);
        if (stunned > 0) {
          ctx.showPickupNotice(`EMP DISRUPTED ${stunned} HOSTILE${stunned > 1 ? 'S' : ''}`);
        }
      }
      applyThrowableSplashDamage(ctx, pos, radius, damage, 2.0, 'emp', 'EMP Disruptor', true);
    },
    onSensorPulse: () => {
      ctx.gadgets.uavTimer = Math.max(ctx.gadgets.uavTimer, 4.5);
    },
  });

  // Explosive Barrel Respawns & Destructible Debris + VFX Update
  for (const b of builtWorld.explosiveBarrels) {
    if (!b.exploded) continue;
    b.respawnTimer -= simDt;
    if (b.respawnTimer <= 0) {
      b.exploded = false;
      b.hp = b.maxHp;
      b.meshGroup.visible = true;
      ctx.physics.addBoxCollider({
        id: `barrel_${b.id}`,
        center: { x: b.position.x, y: b.position.y + 0.56, z: b.position.z },
        halfExtents: { x: 0.42, y: 0.56, z: 0.42 },
        tag: 'cover',
      });
    }
  }
  ctx.destructibles.update(realDt);
  ctx.vfx.update(realDt);
}
