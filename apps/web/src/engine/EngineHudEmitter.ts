import { getGauntletCardById, getOperatorAbility } from '../data/OperatorAbilities';
import { getPlayerModelById } from '../data/PlayerModels';
import type { DebugSnapshot, HudSnapshot, RadarBlip } from '../types/game';
import { getAmmoPackPrice } from '../utils/EconomySystem';
import { clamp } from '../utils/MathUtils';
import { ARMOR_PLATE_DURATION_SEC } from '../utils/TacticalSystemsLogic';
import { MAX_SURVIVAL_WAVES, type EngineContext } from './EngineContext';
import { computeOpticalScopeRange, projectWallhackMarkers } from './EngineTelemetryHelpers';

export function collectEngineRadarBlips(ctx: EngineContext): RadarBlip[] {
  const { state } = ctx;
  const uavActive = ctx.gadgets.uavTimer > 0;
  const hideEnemiesFog = state.activeMutators.includes('fog_of_war') && !uavActive;
  const blips: RadarBlip[] = [
    ...(hideEnemiesFog ? [] : ctx.enemies.getRadarBlips(ctx.player.position, uavActive)),
    ...ctx.pickups.getRadarBlips(),
    ...ctx.gadgets.getRadarBlips(),
    ...ctx.objectives.getRadarBlips(),
    ...ctx.interactive.getRadarBlips(),
    ...ctx.squadAllies.getRadarBlips(),
    ...ctx.scorestreaks.getRadarBlips(),
    ...ctx.nextWave.getRadarBlips(),
    ...ctx.tactical.getRadarBlips(),
    ...ctx.remotePlayers.getRadarBlips(ctx.player.position, uavActive),
  ];
  const bossBlip = ctx.boss.getRadarBlip();
  if (bossBlip && !hideEnemiesFog) blips.push(bossBlip);
  for (const b of ctx.getBuiltWorld().explosiveBarrels) {
    if (!b.exploded) {
      blips.push({ x: b.position.x, z: b.position.z, kind: 'barrel' });
    }
  }
  return blips;
}

export function buildHudSnapshot(ctx: EngineContext): HudSnapshot {
  const { state } = ctx;
  const progression = ctx.getProgression();
  const settings = ctx.getSettings();
  const def = ctx.weapon.getActiveDefinition();
  const op = getPlayerModelById(progression.equippedOperatorId);
  const activeEnemiesCount = ctx.enemies.getActiveCount() + (ctx.boss.isActive() ? 1 : 0);
  const zoomLevels = ctx.weapon.getActiveZoomLevels();
  const abilityDef = getOperatorAbility(state.abilityRuntime.operatorId);
  const tacticalHud = ctx.tactical.getHudState(ctx.player.position);

  const wallhackMarkers = projectWallhackMarkers({
    uavActive: ctx.gadgets.uavTimer > 0,
    droneTags: ctx.nextWave.getDroneTaggedIds(),
    camera: ctx.renderEngine.camera,
    projVecScratch: ctx.scratchProjVec,
    playerPos: ctx.player.position,
    enemies: ctx.enemies,
    boss: ctx.boss,
  });

  const scopeRangeMeters = computeOpticalScopeRange({
    adsFactor: ctx.weapon.adsFactor,
    camera: ctx.renderEngine.camera,
    camDirScratch: ctx.scratchCamDir,
    physics: ctx.physics,
    enemies: ctx.enemies,
    boss: ctx.boss,
  });

  const mpRoom = state.activeMpRoom
    ? (() => {
        const self = state.activeMpRoom.players.find((p) => p.id === ctx.mpClient.playerId);
        return {
          connected: ctx.mpClient.isConnected(),
          roomCode: state.activeMpRoom.code,
          mode: state.activeMpRoom.mode,
          isHost: state.activeMpRoom.hostId === ctx.mpClient.playerId,
          playerCount: state.activeMpRoom.players.length,
          targetPvpKills: state.activeMpRoom.targetPvpKills ?? 10,
          pvpKills: self?.kills ?? 0,
          pvpDeaths: self?.deaths ?? 0,
          players: state.activeMpRoom.players.map((p) => ({
            id: p.id,
            callsign: p.callsign,
            hp: p.hp,
            maxHp: p.maxHp ?? 100,
            alive: p.alive,
            downed: Boolean(p.downed),
            kills: p.kills,
            deaths: p.deaths,
          })),
        };
      })()
    : undefined;

  return {
    health: Math.ceil(ctx.player.health),
    maxHealth: ctx.player.maxHealth,
    armor: Math.ceil(ctx.player.armor),
    maxArmor: ctx.player.maxArmor,
    damageFlash: ctx.player.damageFlash,
    damageDirectionAngle: ctx.player.damageDirectionAngle,
    playerYaw: ctx.player.yaw,
    playerPos: { ...ctx.player.position },
    radarBlips: collectEngineRadarBlips(ctx),
    uavActiveSec: Math.ceil(ctx.gadgets.uavTimer),
    wallhackMarkers,
    nightVisionEnabled: state.nightVisionEnabled,
    flashlightEnabled: ctx.weather.flashlightEnabled,
    weather: settings.weather,
    weaponId: def.id,
    weaponName: def.name,
    weaponCategory: def.category,
    activeSlot: ctx.weapon.activeSlot,
    loadoutNames: ctx.weapon.getLoadoutNames(),
    ammoInMag: ctx.weapon.ammoInMag,
    magSize: ctx.weapon.magSize,
    reserveAmmo: ctx.weapon.reserveAmmo,
    isReloading: ctx.weapon.isReloading,
    reloadProgress: ctx.weapon.getReloadProgress(),
    isAiming: ctx.weapon.isAiming,
    adsFactor: ctx.weapon.adsFactor,
    scopeType: def.scopeType,
    zoomFovMult: ctx.weapon.getCurrentZoomMult(),
    zoomLevels,
    activeZoomIndex: Math.min(ctx.weapon.zoomStepIndex, Math.max(0, zoomLevels.length - 1)),
    scopeRangeMeters,
    activeThrowable: progression.activeThrowable,
    throwableCounts: { ...progression.throwables },
    gadgetCounts: { ...progression.gadgets },
    modeId: state.modeId,
    worldId: state.worldId,
    levelNumber: state.levelNumber,
    kills: state.kills,
    targetKills: state.targetKills,
    wave: Math.min(state.wave, MAX_SURVIVAL_WAVES),
    maxWaves: MAX_SURVIVAL_WAVES,
    waveIntermissionSec: Math.ceil(state.waveIntermissionTimer),
    timeRemainingSec: Math.ceil(state.timeRemainingSec),
    gunGameStep: state.gunGameStep,
    gunGameTotal: state.gunGameTotal,
    activeEnemies: activeEnemiesCount,
    score: state.score,
    credits: progression.credits,
    streak: state.streak,
    overdriveSec: Math.ceil(ctx.player.overdriveTimer),
    quadDamageSec: Math.ceil(ctx.player.quadDamageTimer),
    ammoPackPrice: getAmmoPackPrice(def.category),
    autoBuyAmmo: settings.autoBuyAmmo,
    gamepadConnected: ctx.input.isGamepadConnected(),
    boss: ctx.boss.getHudState(),
    objective: ctx.objectives.getHudState(ctx.player.position),
    rangeTelemetry: ctx.rangeDps.getTelemetry(state.worldId),
    crosshairSpread: ctx.weapon.crosshairSpread,
    hitMarkerType: ctx.weapon.hitMarkerType,
    hitMarkerAlpha: ctx.weapon.hitMarkerAlpha,
    isSprinting: ctx.player.isSprinting,
    isCrouching: ctx.player.isCrouching,
    isSliding: ctx.player.isSliding,
    isInspecting: ctx.weapon.isInspecting,
    isPointerLocked: ctx.input.isPointerLocked(),
    pickupNotice: state.pickupNotice,
    killFeedText: state.killFeedText,
    operatorName: op.name,
    cameraMode: settings.cameraMode,
    leanAmount: ctx.player.leanAmount,
    soundCues: state.activeSoundCues,
    activeMutators: [...state.activeMutators],
    activePerks: [...progression.equippedPerks],
    autoFireLocked: state.autoFireLocked,
    bootCamp: {
      ...state.bootCamp,
      steps: { ...state.bootCamp.steps },
    },
    ability: {
      id: abilityDef.id,
      name: abilityDef.name,
      charge: Math.round(state.abilityRuntime.charge),
      ready: state.abilityRuntime.charge >= 100 && state.abilityRuntime.activeRemainingSec <= 0,
      activeRemainingSec: Math.ceil(state.abilityRuntime.activeRemainingSec),
      accentHex: abilityDef.accentHex,
    },
    vehicle: ctx.interactive.getVehicleHudState(),
    mountedTurret: ctx.interactive.getMountedTurretHudState(),
    hazard: ctx.interactive.getHazardHudState(),
    stealth: {
      maxSuspicion: ctx.enemies.getMaxSuspicion(),
      takedownTargetAvailable: state.rearTakedownReady,
      cloaked: ctx.player.isCloaked,
    },
    interactionPrompt: state.latestInteractionPrompt,
    gauntletCards: Array.from(new Set(state.gauntletOwnedCards)).map((cid) => {
      const card = getGauntletCardById(cid);
      return {
        id: card.id,
        name: card.name,
        count: state.gauntletOwnedCards.filter((x) => x === cid).length,
        accentHex: card.accentHex,
      };
    }),
    gauntletWave: state.wave,
    armorPlates: state.armorPlates,
    platingProgress:
      state.platingTimer > 0
        ? clamp(1 - state.platingTimer / ARMOR_PLATE_DURATION_SEC, 0, 1)
        : 0,
    selfReviveKits: state.selfReviveKits,
    isDowned: state.isDowned,
    reviveProgress: state.reviveProgress,
    bleedoutSec: Math.ceil(state.bleedoutSec),
    isVaulting: ctx.player.isVaulting,
    scorestreaks: ctx.scorestreaks.getHudState(),
    squadOrder: ctx.squadAllies.getOrder(),
    squadAllies: ctx.squadAllies.getHudStatus(),
    finalKillcam: state.finalKillcam.active ? { ...state.finalKillcam } : undefined,
    grapple: ctx.nextWave.getGrappleHud(),
    fpvDrone: ctx.nextWave.getDroneHud(),
    overclock: ctx.weapon.getActiveOverclockHud(),
    stormZone: state.latestStormHud,
    dayCycle: ctx.nextWave.getDayCycleHud(),
    activePings: ctx.nextWave.projectPingsToHud(ctx.renderEngine.camera, ctx.player.position),
    mpRoom,
    jetpack: ctx.player.getJetpackHud(),
    altFire: ctx.weapon.getAltFireHud(),
    aWall: tacticalHud.aWall,
    bounty: tacticalHud.bounty,
    bossRaid: tacticalHud.bossRaid,
    missileLock: ctx.weapon.getMissileLockHud(),
    beamHeat: ctx.weapon.getBeamHeatHud(),
    breachCharges: tacticalHud.breachCharges,
    riotShieldBlocking: ctx.weapon.isRiotShieldEquipped(),
  };
}

export function buildDebugSnapshot(ctx: EngineContext): DebugSnapshot {
  const { state } = ctx;
  const stats = ctx.renderEngine.getRenderStats();
  const stance = !ctx.player.grounded
    ? 'AIR'
    : ctx.player.isSliding
      ? 'SLIDE'
      : ctx.player.isCrouching
        ? 'CROUCH'
        : 'STAND';
  return {
    fps: state.smoothFps,
    frameTimeMs: Number(state.smoothFrameMs.toFixed(1)),
    drawCalls: stats.drawCalls,
    triangles: stats.triangles,
    posX: Number(ctx.player.position.x.toFixed(1)),
    posY: Number(ctx.player.position.y.toFixed(1)),
    posZ: Number(ctx.player.position.z.toFixed(1)),
    speed: Number(ctx.player.horizontalSpeed.toFixed(1)),
    grounded: ctx.player.grounded,
    stance,
    activeEnemies: ctx.enemies.getActiveCount() + (ctx.boss.isActive() ? 1 : 0),
    physicsBackend: ctx.physics.backend,
    isSoftwareGl: ctx.renderEngine.isSoftwareGl,
    worldId: state.worldId,
    modeId: state.modeId,
    levelNumber: state.levelNumber,
  };
}
