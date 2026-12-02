import * as THREE from 'three';
import { getMultiplayerSpawnPoint, PVP_TARGET_KILLS } from '@bastion/shared';
import { getBiomeBossDefinition } from '../data/OperatorAbilities';
import { computeMutatorMultiplier, hasPerk } from '../data/PerksAndMutators';
import { getPlayerModelById } from '../data/PlayerModels';
import { GUN_GAME_LADDER, WEAPONS_CATALOG } from '../data/WeaponsCatalog';
import { getLevelTier, getWorldById } from '../data/WorldsCatalog';
import { applyMatchToCareer, getPrestigeMultiplier } from '../storage/LocalCareerDB';
import type { CustomArenaBlueprint, RunStats, WeatherType, WorldId } from '../types/game';
import { recordLevelStars, saveProgression } from '../utils/EconomySystem';
import {
  advanceHighestUnlockedLevel,
  clampUnlockedLevel,
  computeAccuracyPercent,
  getGunGameWeaponId,
  isLevelUnlocked,
  saveBestScore,
} from '../utils/GameRules';
import {
  computeGauntletModifiers,
  computeGauntletWaveParams,
  createAbilityRuntime,
} from '../utils/GameplayFeaturesLogic';
import { evaluateLevelStars, evaluateMatchMedals } from '../utils/MatchAnalytics';
import { buildCustomArenaWorld, buildProceduralWorld } from '../world/WorldBuilder';
import { MAX_SURVIVAL_WAVES, type EngineContext } from './EngineContext';

export function applyWorldWeather(ctx: EngineContext): void {
  const { state } = ctx;
  const settings = ctx.getSettings();
  const worldDef = getWorldById(state.worldId);
  const effectiveWeather: WeatherType = state.activeMutators.includes('fog_of_war')
    ? 'toxic_fog'
    : settings.weather;
  const res = ctx.weather.setWeather(
    effectiveWeather,
    worldDef,
    ctx.renderEngine.scene,
    ctx.renderEngine.sunLight,
    worldDef.palette.hemiIntensity,
  );
  if (
    state.activeMutators.includes('fog_of_war') &&
    ctx.renderEngine.scene.fog instanceof THREE.FogExp2
  ) {
    ctx.renderEngine.scene.fog.density = Math.max(ctx.renderEngine.scene.fog.density, 0.042);
  }
  ctx.renderEngine.setHemiIntensity(res.hemiIntensity);
}

export function selectWorld(ctx: EngineContext, worldId: WorldId): void {
  const { state } = ctx;
  if (state.worldId === worldId) return;
  state.worldId = worldId;
  const def = getWorldById(worldId);

  const prevWorld = ctx.getBuiltWorld();
  ctx.renderEngine.scene.remove(prevWorld.group);
  prevWorld.dispose();

  ctx.renderEngine.applyWorldTheme(def);
  const builtWorld = buildProceduralWorld(def, ctx.renderEngine.materials);
  ctx.setBuiltWorld(builtWorld);
  ctx.renderEngine.scene.add(builtWorld.group);

  applyWorldWeather(ctx);
  ctx.physics.rebuildStaticWorld(builtWorld.boxes, builtWorld.ramps);
  ctx.destructibles.setWorldSpawns(builtWorld.destructibleSpawns, ctx.physics);
  ctx.pickups.rebuild(builtWorld.pickups);
  ctx.interactive.configureForWorld(worldId);
  ctx.boss.reset();
  ctx.gadgets.reset();

  const routeMap = new Map(builtWorld.patrolRoutes.map((r) => [r.id, r]));
  const tier = getLevelTier(state.levelNumber);
  const isRange = worldId === 'target_range';
  ctx.enemies.setRangeDummyMode(isRange);
  ctx.enemies.spawnSquad(
    builtWorld.enemySpawns,
    routeMap,
    isRange ? (['trooper', 'marksman', 'heavy'] as const) : tier.archetypePool,
    isRange ? 5 : tier.activeSquadSize,
    isRange ? 1.5 : tier.enemyHpMult,
    tier.enemyDamageMult,
    true,
  );

  ctx.callbacks.onRadarFootprintsSync(builtWorld.radarFootprints);
  ctx.emitMatchConfig();
}

export function deployCustomArena(ctx: EngineContext, blueprint: CustomArenaBlueprint): void {
  const { state } = ctx;
  state.worldId = blueprint.biomeWorldId;
  const def = getWorldById(blueprint.biomeWorldId);

  const prevWorld = ctx.getBuiltWorld();
  ctx.renderEngine.scene.remove(prevWorld.group);
  prevWorld.dispose();

  ctx.renderEngine.applyWorldTheme(def);
  const builtWorld = buildCustomArenaWorld(blueprint, ctx.renderEngine.materials);
  ctx.setBuiltWorld(builtWorld);
  ctx.renderEngine.scene.add(builtWorld.group);

  applyWorldWeather(ctx);
  ctx.physics.rebuildStaticWorld(builtWorld.boxes, builtWorld.ramps);
  ctx.destructibles.setWorldSpawns(builtWorld.destructibleSpawns, ctx.physics);
  ctx.pickups.rebuild(builtWorld.pickups);
  ctx.interactive.configureForWorld(state.worldId);
  ctx.boss.reset();
  ctx.gadgets.reset();
  ctx.callbacks.onRadarFootprintsSync(builtWorld.radarFootprints);

  state.modeId = 'elimination';
  ctx.emitMatchConfig();
  ctx.startNewMatch(true);
  ctx.showPickupNotice(`CUSTOM ARENA DEPLOYED: ${blueprint.name.toUpperCase()}`);
}

export function selectLevel(ctx: EngineContext, levelNumber: number): void {
  const { state } = ctx;
  const candidate = Math.max(1, Math.min(10, Math.floor(levelNumber)));
  if (!isLevelUnlocked(candidate, ctx.getProgression().highestLevel)) {
    return;
  }
  state.levelNumber = candidate;
  const tier = getLevelTier(candidate);
  ctx.player.setLevelGravity(tier.gravityMult ?? 1.0);
  if (state.worldId !== tier.worldId) {
    selectWorld(ctx, tier.worldId);
  } else {
    const builtWorld = ctx.getBuiltWorld();
    const routeMap = new Map(builtWorld.patrolRoutes.map((r) => [r.id, r]));
    const isRange = state.worldId === 'target_range';
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      isRange ? (['trooper', 'marksman', 'heavy'] as const) : tier.archetypePool,
      isRange ? 5 : tier.activeSquadSize,
      isRange ? 1.5 : tier.enemyHpMult,
      tier.enemyDamageMult,
      true,
    );
  }
  ctx.setWeather(tier.weather);
  ctx.emitMatchConfig();
}

export function resetBarrels(ctx: EngineContext): void {
  for (const b of ctx.getBuiltWorld().explosiveBarrels) {
    b.exploded = false;
    b.hp = b.maxHp;
    b.respawnTimer = 0;
    b.meshGroup.visible = true;
  }
}

export function spawnEnemiesForCurrentWave(ctx: EngineContext): void {
  const { state } = ctx;
  const mpRoom = state.activeMpRoom;
  if (mpRoom?.mode === 'pvp') {
    ctx.enemies.clearAllEnemies();
    return;
  }
  if (mpRoom?.mode === 'coop' && mpRoom.hostId !== ctx.mpClient.playerId) {
    ctx.enemies.clearAllEnemies();
    return;
  }

  const builtWorld = ctx.getBuiltWorld();
  const tier = getLevelTier(state.levelNumber);
  const routeMap = new Map(builtWorld.patrolRoutes.map((r) => [r.id, r]));

  if (state.worldId === 'target_range') {
    ctx.enemies.setRangeDummyMode(true);
    ctx.enemies.setInfectedHordeMode(false);
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      ['trooper', 'marksman', 'heavy'] as const,
      5,
      1.5,
      1.0,
      true,
    );
    return;
  }

  ctx.enemies.setRangeDummyMode(false);
  ctx.enemies.setInfectedHordeMode(state.modeId === 'infected');

  if (state.modeId === 'gauntlet') {
    const params = computeGauntletWaveParams(state.wave);
    const wavePool =
      state.wave <= 2
        ? (['trooper', 'rusher', 'marksman'] as const)
        : state.wave <= 4
          ? (['rusher', 'marksman', 'drone', 'heavy', 'cryo'] as const)
          : (['rusher', 'stalker', 'pyro', 'cryo', 'heavy', 'striker_drone', 'medic'] as const);
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      wavePool,
      params.squadSize,
      tier.enemyHpMult * params.hpMult,
      tier.enemyDamageMult * params.dmgMult,
      false,
    );
    if (params.spawnBoss) {
      const bossDef = getBiomeBossDefinition(state.worldId);
      ctx.boss.spawnBoss(
        { x: 0, y: 0, z: -20 },
        tier.enemyHpMult * (0.95 + state.wave * 0.12),
        ctx.audio,
        state.worldId,
      );
      ctx.showPickupNotice(`GAUNTLET WAVE ${state.wave}: ${bossDef.name} DEPLOYED!`);
    }
    return;
  }

  if (state.modeId === 'infected') {
    const hordeSize = Math.min(10, 5 + state.wave);
    const hpMult = tier.enemyHpMult * (0.85 + (state.wave - 1) * 0.16);
    const dmgMult = tier.enemyDamageMult * (1 + (state.wave - 1) * 0.1);
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      ['rusher', 'stalker', 'pyro'] as const,
      hordeSize,
      hpMult,
      dmgMult,
      false,
    );
    return;
  }

  if (state.modeId === 'survival') {
    const waveSquadSize = Math.min(8, 4 + state.wave);
    const hpMult = tier.enemyHpMult * (1 + (state.wave - 1) * 0.14);
    const dmgMult = tier.enemyDamageMult * (1 + (state.wave - 1) * 0.08);
    const wavePool =
      state.wave === 1
        ? (['trooper', 'rusher'] as const)
        : state.wave === 2
          ? (['trooper', 'rusher', 'marksman'] as const)
          : state.wave === 3
            ? (['trooper', 'rusher', 'marksman', 'drone'] as const)
            : state.wave === 4
              ? (['rusher', 'marksman', 'drone', 'heavy'] as const)
              : (['rusher', 'marksman', 'drone', 'heavy', 'medic'] as const);
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      wavePool,
      waveSquadSize,
      hpMult,
      dmgMult,
      false,
    );

    if (state.wave === MAX_SURVIVAL_WAVES && !state.bossSpawnedThisMatch) {
      state.bossSpawnedThisMatch = true;
      const bossDef = getBiomeBossDefinition(state.worldId);
      ctx.boss.spawnBoss({ x: 0, y: 0, z: -20 }, tier.enemyHpMult, ctx.audio, state.worldId);
      ctx.showPickupNotice(`WARNING: ${bossDef.name} DEPLOYED!`);
    }
  } else {
    const isPvpRoom = state.activeMpRoom?.mode === 'pvp';
    ctx.enemies.spawnSquad(
      builtWorld.enemySpawns,
      routeMap,
      tier.archetypePool,
      isPvpRoom ? 2 : tier.activeSquadSize,
      tier.enemyHpMult,
      tier.enemyDamageMult,
      true,
    );
  }
}

export function startNewMatch(
  ctx: EngineContext,
  requestLock = true,
  preserveBootCamp = false,
): void {
  const { state } = ctx;
  const progression = ctx.getProgression();
  const builtWorld = ctx.getBuiltWorld();
  ctx.audio.unlock();
  if (!preserveBootCamp) {
    state.bootCamp = { ...state.bootCamp, active: false };
  }
  state.levelNumber = clampUnlockedLevel(state.levelNumber, progression.highestLevel);
  ctx.emitMatchConfig();
  const tier = getLevelTier(state.levelNumber);
  const op = getPlayerModelById(progression.equippedOperatorId);
  const isRange = state.worldId === 'target_range';

  state.kills = 0;
  state.headshots = 0;
  state.meleeKillsRun = 0;
  state.gadgetKillsRun = 0;
  state.bossesSlainRun = 0;
  state.bossRaidCompleted = false;
  state.destructiblesBrokenRun = 0;
  state.bossSpawnedThisMatch = false;
  state.score = 0;
  state.creditsEarnedRun = 0;
  state.streak = 0;
  state.maxStreakRun = 0;
  state.wave = 1;
  state.waveIntermissionTimer = 0;
  state.timeRemainingSec = 90;
  state.gunGameStep = 1;
  state.gunGameTotal = GUN_GAME_LADDER.length;
  state.matchElapsed = 0;
  state.hitstopTimer = 0;
  state.pickupNotice = null;
  state.pickupNoticeTimer = 0;
  state.killFeedText = null;
  state.killFeedTimer = 0;
  ctx.weaponStats.reset();
  state.recentKillTimes = [];
  state.doubleKillsRun = 0;
  state.tripleKillsRun = 0;
  state.longshotsRun = 0;
  state.clutchDefuseRun = false;
  state.lastCombatActivityTime = -99;
  state.autoFireLocked = false;
  state.activeSoundCues = [];
  ctx.rangeDps.reset();

  if (state.activeMpRoom?.mode === 'pvp') {
    state.targetKills = state.activeMpRoom.targetPvpKills ?? PVP_TARGET_KILLS;
  } else if (state.modeId === 'gun_game') {
    state.targetKills = GUN_GAME_LADDER.length * 2;
  } else if (state.modeId === 'last_standing') {
    state.targetKills = 10;
  } else if (state.modeId === 'time_attack') {
    state.targetKills = tier.targetKills + 4;
  } else {
    state.targetKills = tier.targetKills;
  }
  state.mpEndStandings = undefined;

  let initialSpawnPos = builtWorld.playerSpawn.position;
  let initialSpawnYaw = builtWorld.playerSpawn.yaw;
  if (state.activeMpRoom) {
    const mpMe = state.activeMpRoom.players.find((p) => p.id === ctx.mpClient.playerId);
    const mpIdx = Math.max(
      0,
      state.activeMpRoom.players.findIndex((p) => p.id === ctx.mpClient.playerId),
    );
    const fallback = getMultiplayerSpawnPoint(state.activeMpRoom.mode, mpIdx);
    const candidatePos = mpMe?.position ? { ...mpMe.position } : fallback.position;
    initialSpawnPos = {
      x: candidatePos.x,
      y: ctx.physics.sampleGroundHeight(candidatePos.x, candidatePos.z, candidatePos.y),
      z: candidatePos.z,
    };
    initialSpawnYaw = mpMe?.yaw ?? fallback.yaw;
  }

  ctx.player.setModifiers(progression.equippedPerks, state.activeMutators);
  ctx.player.setLevelGravity(isRange ? 1.0 : (tier.gravityMult ?? 1.0));
  ctx.player.reset(initialSpawnPos, initialSpawnYaw, ctx.physics, op);

  ctx.weapon.setOperator(op);
  ctx.weapon.setWeaponConfigs(progression.weaponConfigs);
  ctx.syncWeaponUpgradesAndPerks();
  if (state.modeId === 'gun_game' && !isRange) {
    const startGun = getGunGameWeaponId(0).weaponId;
    ctx.weapon.resetForMatch([startGun, startGun, startGun]);
  } else if (state.modeId === 'last_standing' && !isRange) {
    const sidearmId =
      WEAPONS_CATALOG.find((w) => w.category === 'pistol')?.id ?? progression.loadout[2];
    ctx.weapon.resetForMatch([sidearmId, sidearmId, sidearmId]);
  } else {
    ctx.weapon.resetForMatch(progression.loadout);
  }

  ctx.playerAvatar.setOperator(op);
  ctx.syncAvatarWeapon();

  state.abilityRuntime = createAbilityRuntime(op.id, 65);
  state.activeTimeScale = 1.0;
  ctx.player.isCloaked = false;
  state.gauntletOwnedCards = [];
  state.pendingGauntletChoices = [];
  state.gauntletMods = computeGauntletModifiers([]);
  ctx.player.setGauntletMobility(0, 1.0);
  ctx.weapon.setGauntletMultipliers(1.0, 1.0);
  ctx.callbacks.onGauntletChoicesSync?.([]);
  state.latestInteractionPrompt = null;
  state.rearTakedownReady = false;
  ctx.interactive.resetForMatch();

  state.armorPlates = 3;
  state.platingTimer = 0;
  state.selfReviveKits = 1;
  state.isDowned = false;
  state.bleedoutSec = 0;
  state.reviveProgress = 0;
  state.stormDmgAccum = 0;
  state.latestStormHud = undefined;
  state.overclockCountRun = 0;
  state.finalKillcam = {
    active: false,
    attackerName: '',
    victimName: '',
    weaponName: '',
    isHeadshot: false,
    remainingSec: 0,
  };
  state.finalKillcamCompleted = false;
  state.lastKillInfo = { victimName: 'Hostile', weaponName: 'Rifle', isHeadshot: false };

  ctx.squadAllies.reset(
    initialSpawnPos,
    !isRange && !state.activeMpRoom && state.modeId !== 'last_standing',
  );
  ctx.scorestreaks.reset();
  ctx.nextWave.reset(!isRange && state.modeId === 'last_standing');

  ctx.throwables.reset();
  ctx.gadgets.reset();
  ctx.boss.reset();
  ctx.vfx.reset();
  ctx.pickups.reset();
  ctx.destructibles.setWorldSpawns(builtWorld.destructibleSpawns, ctx.physics);
  ctx.objectives.configure(isRange ? 'elimination' : state.modeId);
  ctx.tactical.reset({
    physics: ctx.physics,
    isBossRaid: !isRange && state.modeId === 'boss_raid',
    isRange,
    customBreachDoors: builtWorld.customBreachDoors,
    customGenerators: builtWorld.customGenerators,
    customJumpPads: builtWorld.customJumpPads,
  });
  resetBarrels(ctx);
  applyWorldWeather(ctx);

  spawnEnemiesForCurrentWave(ctx);

  if (state.activeMutators.includes('boss_rush') && !isRange && !state.bossSpawnedThisMatch) {
    state.bossSpawnedThisMatch = true;
    const bossDef = getBiomeBossDefinition(state.worldId);
    ctx.boss.spawnBoss({ x: 0, y: 0, z: -20 }, tier.enemyHpMult * 1.15, ctx.audio, state.worldId);
    ctx.showPickupNotice(`MUTATOR: BOSS RUSH — ${bossDef.name} DEPLOYED!`);
  }

  ctx.input.clearAll();
  ctx.setState('playing');
  ctx.syncCameraPerspectiveVisibility();
  if (!isRange) {
    ctx.audio.playVoiceCallout('voGoGoGo', true);
  }

  if (state.bootCamp.active) {
    ctx.showPickupNotice('BOOT CAMP LIVE — COMPLETE ALL 5 DRILLS FOR +$300 CR');
  } else if (isRange) {
    ctx.showPickupNotice('BALLISTIC RANGE LIVE — TEST ATTACHMENTS, DPS & GADGETS');
  } else if (state.activeMpRoom) {
    const count = state.activeMpRoom.players.length;
    ctx.showPickupNotice(
      `LIVE ${state.activeMpRoom.mode.toUpperCase()} ROOM ${state.activeMpRoom.code} · ${count} ${count === 1 ? 'OPERATIVE' : 'OPERATIVES'}`,
    );
  } else if (state.modeId === 'boss_raid') {
    ctx.showPickupNotice('COLOSSUS RAID PHASE 1 — DESTROY ALL 3 SHIELD GENERATORS!');
  } else if (state.modeId === 'gauntlet') {
    ctx.showPickupNotice('GAUNTLET ENDLESS — CLEAR WAVES TO DRAFT ROGUELIKE POWER CARDS');
  } else if (state.modeId === 'escort') {
    ctx.showPickupNotice('ESCORT PAYLOAD — STAY NEAR CONVOY APC TO REACH 100%');
  } else if (state.modeId === 'koth') {
    ctx.showPickupNotice('KING OF THE HILL — HOLD ROTATING BEACON TO 100 PTS');
  } else if (state.modeId === 'infected') {
    ctx.showPickupNotice('INFECTED HORDE — REPAIR BARRICADES [E] & ROLL MYSTERY BOX ($250)');
  } else if (state.modeId === 'extraction') {
    ctx.showPickupNotice('EXTRACTION RAID — COLLECT 3 INTEL CRATES & HOLD FLARE ZONE');
  } else if (state.modeId === 'domination') {
    ctx.showPickupNotice('DOMINATION: CAPTURE ZONES A / B / C TO REACH 100 PTS');
  } else if (state.modeId === 'last_standing') {
    ctx.showPickupNotice('LAST OPERATIVE STANDING — SCAVENGE CRATES & OUTLIVE THE STORM!');
  } else if (state.modeId === 'defusal') {
    ctx.showPickupNotice('BOMB ARMED — LOCATE C4 TERMINAL & HOLD [E] TO DEFUSE');
  } else {
    const gravTag = tier.gravityMult && tier.gravityMult < 1 ? ' · LOW-G' : '';
    ctx.showPickupNotice(
      `LV ${tier.level}: ${tier.label.replace(/^Level \d+\s*·\s*/, '').toUpperCase()} — ${tier.arenaAccentLabel.toUpperCase()}${gravTag}`,
    );
  }

  if (requestLock) {
    ctx.input.requestPointerLock();
  }
  ctx.emitHud();
}

export function finishMatch(ctx: EngineContext, outcome: 'victory' | 'defeat'): void {
  const { state } = ctx;
  ctx.input.clearAll();
  ctx.input.exitPointerLock();

  const tier = getLevelTier(state.levelNumber);
  const mutatorMultiplier = computeMutatorMultiplier(state.activeMutators);
  const progInit = ctx.getProgression();
  const perkXpMult = hasPerk(progInit.equippedPerks, 'bounty_hunter') ? 1.25 : 1.0;
  const careerSnap = ctx.careerDb.getSnapshot();
  const prestigeLevel = careerSnap.profile.prestigeLevel ?? 0;
  const prestigeMult = getPrestigeMultiplier(prestigeLevel);

  const accuracyPercent = computeAccuracyPercent(
    ctx.weapon.shotsFiredTotal,
    ctx.weapon.shotsHitTotal,
  );

  const starEval = evaluateLevelStars({
    outcome,
    accuracyPercent,
    damageTaken: Math.round(ctx.player.damageTakenTotal),
    elapsedSeconds: Math.round(state.matchElapsed),
    headshots: state.headshots,
    kills: state.kills,
  });

  const medals = evaluateMatchMedals({
    outcome,
    kills: state.kills,
    headshots: state.headshots,
    accuracyPercent,
    damageTaken: Math.round(ctx.player.damageTakenTotal),
    highestStreak: state.maxStreakRun,
    doubleKills: state.doubleKillsRun,
    tripleKills: state.tripleKillsRun,
    longshots: state.longshotsRun,
    bossesSlain: state.bossesSlainRun,
    firstBlood: state.kills >= 1,
    clutchDefuse: state.clutchDefuseRun,
  });

  const medalCredits = medals.reduce((sum, m) => sum + m.bonusCredits, 0);
  if (medalCredits > 0) {
    ctx.awardCredits(medalCredits);
  }

  let newStarBonusCredits = 0;
  if (outcome === 'victory') {
    ctx.audio.playVoiceCallout('voMissionCompleted', true);
    state.score += 500 + Math.round(ctx.player.health * 5);
    ctx.awardCredits(Math.round(tier.creditBonus * mutatorMultiplier * prestigeMult * perkXpMult));

    if (!state.activeMpRoom || state.activeMpRoom.mode !== 'pvp') {
      let prog = ctx.getProgression();
      const starRec = recordLevelStars(prog, state.levelNumber, starEval.stars);
      if (starRec.improved) {
        prog = starRec.next;
        newStarBonusCredits = starRec.bonusCredits;
        state.creditsEarnedRun += newStarBonusCredits;
      }

      const nextHighest = advanceHighestUnlockedLevel(state.levelNumber, prog.highestLevel);
      if (nextHighest !== prog.highestLevel || starRec.improved) {
        prog = { ...prog, highestLevel: nextHighest };
        ctx.setProgression(prog);
        saveProgression(prog);
        ctx.callbacks.onProgressionSync({ ...prog });
      }
    }
    ctx.audio.playVictory();
  } else {
    ctx.audio.playDefeat();
  }

  const careerRes = applyMatchToCareer(careerSnap, {
    kills: state.kills,
    headshots: state.headshots,
    meleeKills: state.meleeKillsRun,
    gadgetKills: state.gadgetKillsRun,
    bossesSlain: state.bossesSlainRun,
    destructiblesBroken: state.destructiblesBrokenRun,
    streak: state.maxStreakRun,
    won: outcome === 'victory',
    score: state.score,
    accuracyPercent,
    modeId: state.modeId,
    worldId: state.worldId,
    xpMultiplier: mutatorMultiplier * perkXpMult,
  });
  if (careerRes.achievementCredits > 0) {
    ctx.awardCredits(careerRes.achievementCredits);
  }
  void ctx.careerDb.persist(careerRes.next).then((saved) => {
    if (!state.disposed) ctx.callbacks.onCareerSync(saved);
  });

  const bestScore = saveBestScore(state.score);
  const finalProg = {
    ...ctx.getProgression(),
    bestScore: Math.max(ctx.getProgression().bestScore, bestScore),
  };
  ctx.setProgression(finalProg);
  saveProgression(finalProg);
  ctx.callbacks.onProgressionSync({ ...finalProg });

  const mpStandings =
    state.mpEndStandings ??
    (state.activeMpRoom
      ? [...state.activeMpRoom.players]
          .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
          .map((p) => ({
            playerId: p.id,
            callsign: p.callsign,
            kills: p.kills,
            deaths: p.deaths,
          }))
      : undefined);

  const stats: RunStats = {
    outcome,
    modeId: state.modeId,
    worldId: state.worldId,
    levelNumber: state.levelNumber,
    kills: state.kills,
    targetKills: state.targetKills,
    headshots: state.headshots,
    shotsFired: ctx.weapon.shotsFiredTotal,
    shotsHit: ctx.weapon.shotsHitTotal,
    accuracyPercent,
    damageTaken: Math.round(ctx.player.damageTakenTotal),
    elapsedSeconds: Math.round(state.matchElapsed),
    score: state.score,
    bestScore,
    creditsEarned: state.creditsEarnedRun,
    totalCredits: finalProg.credits,
    xpEarned: careerRes.xpEarned,
    bossesSlain: state.bossesSlainRun,
    starsEarned: starEval.stars,
    newStarBonusCredits,
    medals,
    weaponStats: ctx.weaponStats.finalize(),
    mutatorMultiplier,
    prestigeBonusPct: prestigeLevel * 15,
    mpMode: state.activeMpRoom?.mode,
    mpStandings,
  };

  ctx.setState(outcome);
  ctx.syncCameraPerspectiveVisibility();
  ctx.callbacks.onRunEnd(stats);
}
