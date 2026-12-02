import * as THREE from 'three';
import { assetManager } from '../assetSystem/AssetManager';
import { AudioEngine } from '../audio/AudioEngine';
import type { GauntletCardId } from '../data/OperatorAbilities';
import { hasPerk, sanitizeMutators } from '../data/PerksAndMutators';
import { getPlayerModelById } from '../data/PlayerModels';
import { getWeaponById } from '../data/WeaponsCatalog';
import { getWorldById } from '../data/WorldsCatalog';
import { BossManager } from '../enemy/BossManager';
import { EnemyManager } from '../enemy/EnemyManager';
import { InputManager } from '../input/InputManager';
import {
  MultiplayerClient,
  type CoopEventPayload,
  type CoopWorldSyncState,
  type LiveRoomState,
} from '../multiplayer/MultiplayerClient';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { PlayerAvatar } from '../player/PlayerAvatar';
import { PlayerController } from '../player/PlayerController';
import { RenderEngine } from '../rendering/RenderEngine';
import { LocalCareerDB, type CareerBundle } from '../storage/LocalCareerDB';
import type {
  CameraMode,
  CombatMusicIntensity,
  CustomArenaBlueprint,
  GadgetType,
  GameModeId,
  GameSettings,
  GameState,
  KeybindMap,
  MutatorId,
  PerkId,
  PlayerProgression,
  ScorestreakId,
  SquadOrder,
  ThrowableType,
  Vec3Tuple,
  WeatherType,
  WeaponCustomization,
  WorldId,
} from '../types/game';
import { loadProgression, saveProgression } from '../utils/EconomySystem';
import { createAbilityRuntime, stepAbilityRuntime } from '../utils/GameplayFeaturesLogic';
import { loadKeybinds, resetKeybinds, saveKeybinds } from '../utils/KeybindStore';
import { dist3D } from '../utils/MathUtils';
import { FINAL_KILLCAM_TIMESCALE, stepFinalKillcam } from '../utils/NextWaveLogic';
import { VfxManager } from '../vfx/VfxManager';
import { GadgetManager } from '../weapon/GadgetManager';
import { ThrowableManager } from '../weapon/ThrowableManager';
import { WeaponSystem } from '../weapon/WeaponSystem';
import { DestructibleManager } from '../world/DestructibleManager';
import { InteractiveArenaManager } from '../world/InteractiveArenaManager';
import { NextWaveArenaManager } from '../world/NextWaveArenaManager';
import { ObjectiveManager } from '../world/ObjectiveManager';
import { PickupManager } from '../world/PickupManager';
import { ScorestreakManager } from '../world/ScorestreakManager';
import { SquadAllyManager } from '../world/SquadAllyManager';
import { TacticalExpansionManager } from '../world/TacticalExpansionManager';
import { WeatherManager } from '../world/WeatherManager';
import { buildProceduralWorld, type BuiltWorldData } from '../world/WorldBuilder';
import { stepPlayerAndInteractive, stepWorldSystemsAndEnemies } from './EngineArenaSystemsStep';
import {
  applyPickup,
  applyRadialExplosion,
  damageExplosiveBarrel,
  fireHeavyMountedShot,
  handleBossDamageResult,
  handleEnemyKilled,
} from './EngineCombatResolver';
import {
  createInitialMatchState,
  type EngineCallbacks,
  type EngineContext,
  type EngineMatchState,
} from './EngineContext';
import { buildDebugSnapshot, buildHudSnapshot } from './EngineHudEmitter';
import {
  applyWorldWeather,
  deployCustomArena,
  finishMatch,
  selectLevel,
  selectWorld,
  spawnEnemiesForCurrentWave,
  startNewMatch,
} from './EngineMatchLifecycle';
import { EngineStoreService } from './EngineStoreService';
import {
  checkBootCampCompletion,
  completePlayerRevive,
  cycleSquadOrder,
  dismissBootCamp,
  selectGauntletCard,
  setSquadOrder,
  skipFinalKillcam,
  startBootCamp,
  toggleFpvDrone,
  triggerArmorPlate,
  triggerGrapple,
  triggerOperatorAbility,
  triggerScorestreakById,
  triggerTacticalPing,
} from './EngineTacticalActions';
import { RangeDpsTracker, collectEngineSoundCues } from './EngineTelemetryHelpers';
import { stepWeaponAndGearCombat } from './EngineWeaponCombatStep';
import { EngineWeaponStatsTracker } from './EngineWeaponStatsTracker';
import { RemotePlayerManager } from './RemotePlayerManager';

export type { EngineCallbacks } from './EngineContext';

export class GameEngine {
  private readonly renderEngine: RenderEngine;
  private readonly physics: PhysicsWorld;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly player: PlayerController;
  private readonly playerAvatar: PlayerAvatar;
  private readonly weapon: WeaponSystem;
  private readonly throwables: ThrowableManager;
  private readonly gadgets: GadgetManager;
  private readonly vfx: VfxManager;
  private readonly enemies: EnemyManager;
  private readonly boss: BossManager;
  private readonly pickups: PickupManager;
  private readonly destructibles: DestructibleManager;
  private readonly weather: WeatherManager;
  private readonly objectives: ObjectiveManager;
  private readonly interactive: InteractiveArenaManager;
  private readonly squadAllies: SquadAllyManager;
  private readonly scorestreaks: ScorestreakManager;
  private readonly nextWave: NextWaveArenaManager;
  private readonly tactical: TacticalExpansionManager;
  private readonly mpClient = new MultiplayerClient();
  private readonly remotePlayers = new RemotePlayerManager();
  private readonly weaponStats = new EngineWeaponStatsTracker();
  private readonly rangeDps = new RangeDpsTracker();
  private readonly storeService: EngineStoreService;
  private readonly careerDb: LocalCareerDB;
  private readonly callbacks: EngineCallbacks;

  private readonly state: EngineMatchState = createInitialMatchState();
  private readonly ctx: EngineContext;

  private builtWorld: BuiltWorldData;
  private settings: GameSettings;
  private progression: PlayerProgression;

  private mpUnsubscribe: (() => void) | null = null;
  private lastTimestamp = 0;
  private debugEmitAccum = 0;
  private sceneDirty = true;
  private idleTimerId = 0;
  private lastAvatarWeaponSig = '';

  private readonly _tpsMuzzle = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();
  private readonly _projVec = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    callbacks: EngineCallbacks,
    autostart = false,
  ) {
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;
    this.progression = loadProgression();

    this.renderEngine = new RenderEngine(container, this.settings.fov, this.settings.bloomEnabled);
    if (!this.renderEngine.isSoftwareGl) {
      assetManager.preloadAll(4);
    }
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.physics = new PhysicsWorld();
    this.audio = new AudioEngine();
    this.audio.applySettings(this.settings);
    this.vfx = new VfxManager(this.renderEngine.scene);
    this.careerDb = new LocalCareerDB();

    const initialWorld = getWorldById(this.state.worldId);
    this.renderEngine.applyWorldTheme(initialWorld);
    this.builtWorld = buildProceduralWorld(initialWorld, this.renderEngine.materials);
    this.renderEngine.scene.add(this.builtWorld.group);

    this.weather = new WeatherManager(this.renderEngine.scene, this.renderEngine.camera);
    this.destructibles = new DestructibleManager(
      this.renderEngine.scene,
      this.renderEngine.materials,
    );
    this.objectives = new ObjectiveManager(this.renderEngine.scene);
    this.interactive = new InteractiveArenaManager(this.renderEngine.scene);
    this.interactive.configureForWorld(this.state.worldId);
    this.squadAllies = new SquadAllyManager(
      this.renderEngine.scene,
      this.renderEngine.isSoftwareGl,
    );
    this.scorestreaks = new ScorestreakManager(this.renderEngine.scene);
    this.nextWave = new NextWaveArenaManager(this.renderEngine.scene);
    this.renderEngine.scene.add(this.remotePlayers.group);
    this.boss = new BossManager(this.renderEngine.scene);
    this.gadgets = new GadgetManager(this.renderEngine.scene);

    this.player = new PlayerController();
    const initialOp = getPlayerModelById(this.progression.equippedOperatorId);
    this.player.setOperator(initialOp, true);
    this.player.setModifiers(this.progression.equippedPerks, this.state.activeMutators);
    this.state.abilityRuntime = createAbilityRuntime(initialOp.id, 65);

    this.weapon = new WeaponSystem(
      this.renderEngine.camera,
      this.renderEngine.scene,
      this.renderEngine.materials,
      this.progression.loadout,
      initialOp,
    );
    this.weapon.setWeaponConfigs(this.progression.weaponConfigs);
    this.syncWeaponUpgradesAndPerks();

    this.playerAvatar = new PlayerAvatar(
      this.renderEngine.scene,
      this.renderEngine.materials,
      initialOp,
      this.weapon.getActiveDefinition(),
    );
    this.syncAvatarWeapon();

    this.storeService = new EngineStoreService({
      getProgression: () => this.progression,
      setProgression: (next) => {
        this.progression = next;
      },
      getGameState: () => this.state.gameState,
      getModeId: () => this.state.modeId,
      getActiveMutators: () => this.state.activeMutators,
      audio: this.audio,
      player: this.player,
      weapon: this.weapon,
      playerAvatar: this.playerAvatar,
      careerDb: this.careerDb,
      syncAvatarWeapon: () => this.syncAvatarWeapon(),
      syncWeaponUpgradesAndPerks: () => this.syncWeaponUpgradesAndPerks(),
      awardCredits: (amount) => this.awardCredits(amount),
      showPickupNotice: (text) => this.showPickupNotice(text),
      onProgressionSync: (prog) => this.callbacks.onProgressionSync(prog),
      onCareerSync: (career) => this.callbacks.onCareerSync(career),
      emitHud: () => this.emitHud(),
    });

    this.throwables = new ThrowableManager(this.renderEngine.scene);
    this.tactical = new TacticalExpansionManager(this.renderEngine.scene);

    const routeMap = new Map(this.builtWorld.patrolRoutes.map((r) => [r.id, r]));
    this.enemies = new EnemyManager(
      this.renderEngine.scene,
      this.renderEngine.materials,
      this.builtWorld.enemySpawns,
      routeMap,
    );
    this.pickups = new PickupManager(
      this.renderEngine.scene,
      this.renderEngine.materials,
      this.builtWorld.pickups,
    );

    this.input = new InputManager(
      this.renderEngine.renderer.domElement,
      () => this.state.gameState === 'playing',
    );
    this.input.setKeybinds(loadKeybinds());
    this.input.setGyroConfig(this.settings.gyroMode, this.settings.gyroSensitivity);
    this.input.setOnPointerLockChange((locked) => {
      if (!locked && this.state.gameState === 'playing') {
        this.emitHud();
      }
    });

    this.ctx = this.createEngineContext();
    applyWorldWeather(this.ctx);
    this.setupMultiplayerBindings();

    this.callbacks.onProgressionSync({ ...this.progression });
    this.emitMatchConfig();
    this.callbacks.onRadarFootprintsSync(this.builtWorld.radarFootprints);
    this.callbacks.onCareerSync(this.careerDb.getSnapshot());

    if (!autostart) {
      this.updateTitleCamera();
      this.renderEngine.render();
    }

    this.bootstrap(autostart);
  }

  private createEngineContext(): EngineContext {
    return {
      renderEngine: this.renderEngine,
      physics: this.physics,
      input: this.input,
      audio: this.audio,
      player: this.player,
      playerAvatar: this.playerAvatar,
      weapon: this.weapon,
      throwables: this.throwables,
      gadgets: this.gadgets,
      vfx: this.vfx,
      enemies: this.enemies,
      boss: this.boss,
      pickups: this.pickups,
      destructibles: this.destructibles,
      weather: this.weather,
      objectives: this.objectives,
      interactive: this.interactive,
      squadAllies: this.squadAllies,
      scorestreaks: this.scorestreaks,
      nextWave: this.nextWave,
      tactical: this.tactical,
      mpClient: this.mpClient,
      remotePlayers: this.remotePlayers,
      weaponStats: this.weaponStats,
      rangeDps: this.rangeDps,
      careerDb: this.careerDb,
      callbacks: this.callbacks,
      state: this.state,
      scratchTpsMuzzle: this._tpsMuzzle,
      scratchCamDir: this._camDir,
      scratchProjVec: this._projVec,
      getBuiltWorld: () => this.builtWorld,
      setBuiltWorld: (w) => {
        this.builtWorld = w;
      },
      getSettings: () => this.settings,
      setSettings: (s) => {
        this.settings = s;
      },
      getProgression: () => this.progression,
      setProgression: (p) => {
        this.progression = p;
      },
      setState: (next) => this.setState(next),
      syncWeaponUpgradesAndPerks: () => this.syncWeaponUpgradesAndPerks(),
      emitMatchConfig: () => this.emitMatchConfig(),
      syncAvatarWeapon: () => this.syncAvatarWeapon(),
      syncCameraPerspectiveVisibility: () => this.syncCameraPerspectiveVisibility(),
      applyWorldWeather: () => applyWorldWeather(this.ctx),
      showPickupNotice: (text) => this.showPickupNotice(text),
      awardCredits: (amount) => this.awardCredits(amount),
      emitHud: () => this.emitHud(),
      computeCombatMusicIntensity: () => this.computeCombatMusicIntensity(),
      buyActiveWeaponAmmo: (isAuto = false) => this.buyActiveWeaponAmmo(isAuto),
      selectWorld: (worldId) => this.selectWorld(worldId),
      selectMode: (modeId) => this.selectMode(modeId),
      setWeather: (weather) => this.setWeather(weather),
      startNewMatch: (requestLock = true, preserveBootCamp = false) =>
        this.startNewMatch(requestLock, preserveBootCamp),
      spawnEnemiesForCurrentWave: () => spawnEnemiesForCurrentWave(this.ctx),
      finishMatch: (outcome) => finishMatch(this.ctx, outcome),
      checkBootCampCompletion: () => checkBootCampCompletion(this.ctx),
      handleEnemyKilled: (res, isHeadshot, weaponName, fromGadget = false, weaponIdForMastery) =>
        handleEnemyKilled(this.ctx, res, isHeadshot, weaponName, fromGadget, weaponIdForMastery),
      handleBossDamageResult: (killed, enteredPhase2, sourceName, shatteredPlateLabel = null) =>
        handleBossDamageResult(this.ctx, killed, enteredPhase2, sourceName, shatteredPlateLabel),
      applyRadialExplosion: (center, radius, maxDamage, sourceName, weaponIdForPvp) =>
        applyRadialExplosion(this.ctx, center, radius, maxDamage, sourceName, weaponIdForPvp),
      damageExplosiveBarrel: (barrelId, damage) =>
        damageExplosiveBarrel(this.ctx, barrelId, damage),
      fireHeavyMountedShot: (origin, dir, damage, explosiveCannon) =>
        fireHeavyMountedShot(this.ctx, origin, dir, damage, explosiveCannon),
      applyPickup: (type) => applyPickup(this.ctx, type),
      completePlayerRevive: (notice, hp = 65, armor = 25) =>
        completePlayerRevive(this.ctx, notice, hp, armor),
    };
  }

  private async bootstrap(autostart: boolean): Promise<void> {
    const [, careerSnap] = await Promise.all([this.physics.init(), this.careerDb.init()]);
    if (this.state.disposed) return;

    this.callbacks.onCareerSync(careerSnap);
    this.physics.rebuildStaticWorld(this.builtWorld.boxes, this.builtWorld.ramps);
    this.destructibles.setWorldSpawns(this.builtWorld.destructibleSpawns, this.physics);
    this.player.reset(
      this.builtWorld.playerSpawn.position,
      this.builtWorld.playerSpawn.yaw,
      this.physics,
      getPlayerModelById(this.progression.equippedOperatorId),
    );
    this.renderEngine.prewarmShaders();

    if (autostart) {
      this.startNewMatch(false);
    } else {
      this.weapon.viewmodelRoot.visible = false;
      this.playerAvatar.setVisible(false);
      this.audio.setMenuMusicActive(true);
    }

    this.lastTimestamp = performance.now();
    this.renderEngine.scheduleNextFrame(this.loop, this.state.gameState !== 'playing');
  }

  private syncWeaponUpgradesAndPerks(): void {
    const fastReload =
      this.progression.upgrades.sleightOfHand ||
      hasPerk(this.progression.equippedPerks, 'sleight_reload');
    this.weapon.setUpgrades(this.progression.upgrades.extendedMags, fastReload);
  }

  private emitMatchConfig(): void {
    this.callbacks.onMatchConfigSync({
      worldId: this.state.worldId,
      modeId: this.state.modeId,
      levelNumber: this.state.levelNumber,
      mutators: [...this.state.activeMutators],
    });
  }

  private syncAvatarWeapon(): void {
    const def = this.weapon.getActiveDefinition();
    const c = this.weapon.getActiveCustomization();
    const sig = `${def.id}|${c.optic}|${c.muzzle}|${c.mag}|${c.rail}|${c.camo}`;
    if (sig === this.lastAvatarWeaponSig) return;
    this.lastAvatarWeaponSig = sig;
    this.playerAvatar.setWeapon(def, sig);
  }

  private syncCameraPerspectiveVisibility(): void {
    const isPlaying = this.state.gameState === 'playing';
    this.playerAvatar.setVisible(isPlaying && this.settings.cameraMode === 'tps');
    if (!isPlaying) {
      this.weapon.viewmodelRoot.visible = false;
    }
  }

  private handleVisibilityChange = (): void => {
    if (this.state.disposed) return;
    if (!document.hidden) {
      this.lastTimestamp = performance.now();
      this.sceneDirty = true;
      this.wakeLoop();
    }
  };

  private wakeLoop(): void {
    if (this.state.disposed) return;
    if (this.idleTimerId) {
      window.clearTimeout(this.idleTimerId);
      this.idleTimerId = 0;
      this.lastTimestamp = performance.now();
      this.renderEngine.scheduleNextFrame(this.loop, this.state.gameState !== 'playing');
    }
  }

  private setState(next: GameState): void {
    this.state.gameState = next;
    this.sceneDirty = true;
    const isMenuMusicContext =
      next === 'title' ||
      ((next === 'store' || next === 'career') && this.state.previousStateBeforeModal === 'title');
    this.audio.setMenuMusicActive(isMenuMusicContext);
    if (next === 'playing') {
      this.audio.setCombatMusicState(true, this.computeCombatMusicIntensity());
    } else {
      this.audio.setCombatMusicState(false);
    }
    this.callbacks.onStateChange(next);
    this.wakeLoop();
  }

  private computeCombatMusicIntensity(): CombatMusicIntensity {
    if (this.boss.isActive()) return 'boss';
    const hpRatio = this.player.health / Math.max(1, this.player.maxHealth);
    const bombUrgent =
      this.state.modeId === 'defusal' &&
      !this.objectives.bombDefused &&
      this.objectives.bombTimerSec <= 25;
    if (hpRatio <= 0.35 || bombUrgent) return 'tension';
    if (this.state.matchElapsed - this.state.lastCombatActivityTime <= 6.5) return 'combat';
    return 'calm';
  }

  private showPickupNotice(text: string): void {
    this.state.pickupNotice = text;
    this.state.pickupNoticeTimer = 2.6;
  }

  private awardCredits(amount: number): void {
    if (amount <= 0) return;
    this.state.creditsEarnedRun += amount;
    this.progression = {
      ...this.progression,
      credits: this.progression.credits + amount,
    };
    saveProgression(this.progression);
    this.callbacks.onProgressionSync({ ...this.progression });
  }

  private setupMultiplayerBindings(): void {
    this.mpUnsubscribe = this.mpClient.subscribe({
      onRoomState: (room) => {
        if (!this.state.activeMpRoom) return;
        this.state.activeMpRoom = room;
        if (room) {
          this.remotePlayers.syncFromRoom(room, this.mpClient.playerId);
          if (this.state.gameState === 'playing') {
            this.emitHud();
          }
        } else {
          this.remotePlayers.clear();
          if (this.state.gameState === 'playing' || this.state.gameState === 'paused') {
            this.returnToTitle();
            this.showPickupNotice('MULTIPLAYER ROOM CLOSED');
          }
        }
      },
      onMatchStarted: (room) => {
        if (
          this.state.activeMpRoom?.code === room.code ||
          room.players.some((p) => p.id === this.mpClient.playerId)
        ) {
          this.launchMultiplayerMatch(room, false);
        }
      },
      onSessionExpired: () => {
        const wasInMatch =
          Boolean(this.state.activeMpRoom) &&
          (this.state.gameState === 'playing' || this.state.gameState === 'paused');
        this.state.activeMpRoom = null;
        this.remotePlayers.clear();
        if (wasInMatch) {
          this.returnToTitle();
        }
        this.showPickupNotice('MULTIPLAYER SESSION EXPIRED');
      },
      onRemotePlayerState: (st) => {
        this.remotePlayers.upsert(
          st,
          this.mpClient.playerId,
          this.state.activeMpRoom?.mode === 'pvp',
        );
      },
      onRemotePlayerFired: (payload) => {
        this.remotePlayers.markPlayerFired(payload.playerId);
        if (payload.origin && payload.dir) {
          const end: Vec3Tuple = payload.endPoint
            ? payload.endPoint
            : {
                x: payload.origin.x + payload.dir.x * 42,
                y: payload.origin.y + payload.dir.y * 42,
                z: payload.origin.z + payload.dir.z * 42,
              };
          const tracerColor = payload.weaponId
            ? getWeaponById(payload.weaponId).visual.accentColor
            : 0x38bdf8;
          this.vfx.spawnRailTrail(payload.origin, end, tracerColor, 0.025);
          const shotDist = dist3D(this.player.position, payload.origin);
          if (shotDist <= 70) {
            this.audio.playEnemyShot(shotDist);
          }
        }
      },
      onRemotePlayerPing: (payload) => {
        this.nextWave.addPing(payload.position, payload.kind, payload.label, payload.sender);
        if (payload.kind === 'hostile' && !this.state.activeMpRoom) {
          this.squadAllies.setPriorityTarget(payload.position);
        }
        this.showPickupNotice(`${payload.sender} PINGED: ${payload.label}`);
      },
      onPvpHit: (payload) => {
        this.handlePvpHitMessage(payload);
      },
      onMatchEnded: (payload) => {
        if (!this.state.activeMpRoom || this.state.activeMpRoom.code !== payload.room.code) return;
        this.state.activeMpRoom = payload.room;
        this.state.mpEndStandings = payload.standings;
        if (this.state.gameState === 'playing' || this.state.gameState === 'paused') {
          const won = payload.winnerId === this.mpClient.playerId ? 'victory' : 'defeat';
          finishMatch(this.ctx, won);
        }
      },
      onCoopState: (sync) => {
        this.handleCoopStateSync(sync);
      },
      onCoopEvent: (payload) => {
        this.handleCoopEventMessage(payload);
      },
      onCoopMatchEnded: (payload) => {
        if (!this.state.activeMpRoom || this.state.activeMpRoom.code !== payload.room.code) return;
        this.state.activeMpRoom = payload.room;
        if (this.state.gameState === 'playing' || this.state.gameState === 'paused') {
          finishMatch(this.ctx, payload.outcome);
        }
      },
    });
  }

  private handlePvpHitMessage(payload: {
    attackerId: string;
    attackerCallsign: string;
    attackerPosition?: Vec3Tuple;
    targetId: string;
    targetCallsign: string;
    damage: number;
    remainingHp: number;
    remainingArmor: number;
    killed: boolean;
    respawnPosition?: Vec3Tuple | null;
    respawnYaw?: number | null;
    isHeadshot: boolean;
    weaponName: string;
  }): void {
    const localId = this.mpClient.playerId;
    if (payload.targetId === localId && this.state.gameState === 'playing') {
      const attackerPos =
        payload.attackerPosition ??
        this.remotePlayers.getPlayerPosition(payload.attackerId) ??
        this.player.position;
      this.player.syncAuthoritativeHit(
        payload.remainingHp,
        payload.remainingArmor,
        payload.damage,
        attackerPos,
        this.audio,
      );
      if (payload.killed) {
        this.state.streak = 0;
        this.state.isDowned = false;
        this.player.isDowned = false;
        this.scorestreaks.onPlayerDownedOrResetStreak();
        if (payload.respawnPosition) {
          const op = getPlayerModelById(this.progression.equippedOperatorId);
          const respawnPos: Vec3Tuple = {
            x: payload.respawnPosition.x,
            y: this.physics.sampleGroundHeight(
              payload.respawnPosition.x,
              payload.respawnPosition.z,
              payload.respawnPosition.y,
            ),
            z: payload.respawnPosition.z,
          };
          this.player.setOperator(op, true);
          this.player.setExternalPosition(respawnPos, this.physics);
          if (typeof payload.respawnYaw === 'number') this.player.yaw = payload.respawnYaw;
          this.player.pitch = 0;
          this.weapon.refillActiveMagInstant();
        }
        this.showPickupNotice(
          `ELIMINATED BY ${payload.attackerCallsign.toUpperCase()} (${payload.weaponName})`,
        );
      } else {
        this.showPickupNotice(
          `HIT BY ${payload.attackerCallsign.toUpperCase()} (-${payload.damage} DMG)`,
        );
      }
    } else if (
      payload.attackerId === localId &&
      payload.killed &&
      this.state.gameState === 'playing'
    ) {
      this.state.kills++;
      this.state.streak++;
      this.state.maxStreakRun = Math.max(this.state.maxStreakRun, this.state.streak);
      if (payload.isHeadshot) this.state.headshots++;
      this.state.score += payload.isHeadshot ? 150 : 100;
      this.awardCredits(payload.isHeadshot ? 120 : 85);
      this.weapon.triggerHitMarker('kill');
      this.audio.playKillConfirm();
      this.emitHud();
    }

    if (payload.killed) {
      this.state.killFeedText = `${payload.attackerCallsign} eliminated ${payload.targetCallsign} · ${payload.weaponName}${payload.isHeadshot ? ' [HS]' : ''}`;
      this.state.killFeedTimer = 3.2;
    }
  }

  private handleCoopStateSync(sync: CoopWorldSyncState): void {
    const room = this.state.activeMpRoom;
    if (!room || room.mode !== 'coop' || room.hostId === this.mpClient.playerId) return;
    if (this.state.gameState !== 'playing') return;

    if (sync.wave > this.state.wave) {
      this.audio.playWaveClear();
      this.showPickupNotice(`WAVE ${sync.wave} INBOUND`);
      if (this.player.health <= 0 || this.state.isDowned) {
        completePlayerRevive(
          this.ctx,
          'WAVE CLEARED — SQUAD REDEPLOYED!',
          Math.round(this.player.maxHealth * 0.6),
          Math.round(this.player.maxArmor * 0.5),
        );
      }
    }
    this.state.wave = sync.wave;
    this.state.waveIntermissionTimer = sync.waveIntermissionSec;
    this.enemies.applySyncSnapshot(sync.enemies);
    this.boss.applySyncSnapshot(sync.boss, this.audio, this.vfx);
    this.pickups.applyUnavailableIds(sync.unavailablePickupIds);
    this.destructibles.applyBrokenIds(sync.brokenDestructibleIds, this.physics);

    const explodedSet = new Set(sync.explodedBarrelIds);
    for (const b of this.builtWorld.explosiveBarrels) {
      const shouldBeExploded = explodedSet.has(b.id);
      if (shouldBeExploded && !b.exploded) {
        b.exploded = true;
        b.respawnTimer = 26;
        b.meshGroup.visible = false;
        this.physics.removeBoxCollider(`barrel_${b.id}`);
        this.audio.playExplosion();
        this.vfx.spawnExplosion(b.position, 7.5);
      } else if (!shouldBeExploded && b.exploded) {
        b.exploded = false;
        b.hp = b.maxHp;
        b.meshGroup.visible = true;
        this.physics.addBoxCollider({
          id: `barrel_${b.id}`,
          center: { x: b.position.x, y: b.position.y + 0.56, z: b.position.z },
          halfExtents: { x: 0.42, y: 0.56, z: 0.42 },
          tag: 'cover',
        });
      }
    }
  }

  private handleCoopEventMessage(payload: {
    senderId: string;
    senderCallsign: string;
    event: CoopEventPayload;
  }): void {
    const room = this.state.activeMpRoom;
    if (!room || room.mode !== 'coop' || this.state.gameState !== 'playing') return;

    const ev = payload.event;
    const localId = this.mpClient.playerId;

    if (ev.kind === 'player_damage' && ev.targetId === localId) {
      if (!this.state.isDowned && this.player.health > 0) {
        this.player.takeDamage(ev.damage, ev.attackerPos, this.audio);
      }
      return;
    }

    if (ev.kind === 'revive_player' && ev.targetId === localId) {
      if (this.state.isDowned || this.player.health <= 0) {
        completePlayerRevive(
          this.ctx,
          `${payload.senderCallsign.toUpperCase()} REVIVED YOU!`,
          Math.round(this.player.maxHealth * 0.7),
          Math.round(this.player.maxArmor * 0.4),
        );
      }
      return;
    }

    if (ev.kind === 'kill_credit' && ev.killerId === localId) {
      handleEnemyKilled(
        this.ctx,
        {
          enemyId: '',
          killed: true,
          label: ev.victimLabel,
          archetype: 'trooper',
          bountyCredits: ev.bountyCredits,
          scoreValue: ev.scoreValue,
          position: ev.position,
        },
        ev.isHeadshot,
        ev.weaponName,
        false,
      );
      return;
    }

    if (room.hostId !== localId) return;

    switch (ev.kind) {
      case 'enemy_hit': {
        const attackerPos =
          this.remotePlayers.getPlayerPosition(payload.senderId) ?? this.player.position;
        const dmgRes = this.enemies.damageEnemy(
          ev.enemyId,
          ev.damage,
          attackerPos,
          ev.impulseDir,
          5.4,
        );
        if (dmgRes.killed) {
          this.mpClient.sendCoopEvent({
            kind: 'kill_credit',
            killerId: payload.senderId,
            victimLabel: dmgRes.label,
            weaponName: ev.weaponName,
            isHeadshot: ev.isHeadshot,
            bountyCredits: dmgRes.bountyCredits,
            scoreValue: dmgRes.scoreValue,
            position: dmgRes.position,
          });
          this.state.killFeedText = `${payload.senderCallsign} eliminated ${dmgRes.label} · ${ev.weaponName}`;
          this.state.killFeedTimer = 2.8;
        }
        break;
      }
      case 'boss_hit': {
        const bRes = this.boss.damageBoss(ev.damage, this.vfx, this.audio, ev.plateId);
        const byRemote = payload.senderId !== localId;
        if (bRes.killed && byRemote) {
          this.mpClient.sendCoopEvent({
            kind: 'kill_credit',
            killerId: payload.senderId,
            victimLabel: this.boss.getBossName(),
            weaponName: ev.weaponName,
            isHeadshot: false,
            bountyCredits: 600,
            scoreValue: 1000,
            position: this.boss.getWorldPosition(),
          });
        }
        handleBossDamageResult(
          this.ctx,
          bRes.killed,
          bRes.enteredPhase2,
          ev.weaponName,
          bRes.shatteredPlateLabel,
          !byRemote,
          byRemote ? payload.senderCallsign : undefined,
        );
        break;
      }
      case 'destructible_hit':
        this.destructibles.damageDestructible(
          ev.destructibleId,
          ev.damage,
          this.physics,
          this.audio,
        );
        break;
      case 'barrel_hit':
        damageExplosiveBarrel(this.ctx, ev.barrelId, ev.damage);
        break;
      case 'pickup_take':
        this.pickups.tryCollectById(ev.pickupId);
        break;
    }
  }

  // =========================================================================
  // PUBLIC WORLD, MODE, MATCH, SETTINGS & TACTICAL FACADE
  // =========================================================================

  public selectWorld(worldId: WorldId): void {
    selectWorld(this.ctx, worldId);
    this.sceneDirty = true;
    this.wakeLoop();
  }

  public deployCustomArena(blueprint: CustomArenaBlueprint): void {
    deployCustomArena(this.ctx, blueprint);
    this.sceneDirty = true;
    this.wakeLoop();
  }

  public selectMode(modeId: GameModeId): void {
    this.state.modeId = modeId;
    this.emitMatchConfig();
  }

  public selectLevel(levelNumber: number): void {
    selectLevel(this.ctx, levelNumber);
  }

  public toggleMutator(mutatorId: MutatorId): void {
    if (this.state.activeMutators.includes(mutatorId)) {
      this.state.activeMutators = this.state.activeMutators.filter((m) => m !== mutatorId);
    } else {
      this.state.activeMutators = sanitizeMutators([...this.state.activeMutators, mutatorId]);
    }
    this.player.setModifiers(this.progression.equippedPerks, this.state.activeMutators);
    applyWorldWeather(this.ctx);
    this.emitMatchConfig();
  }

  public setMutators(mutators: MutatorId[]): void {
    this.state.activeMutators = sanitizeMutators(mutators);
    this.player.setModifiers(this.progression.equippedPerks, this.state.activeMutators);
    applyWorldWeather(this.ctx);
    this.emitMatchConfig();
  }

  public selectWeaponSlot(slotIndex: number): boolean {
    if (this.state.gameState !== 'playing') return false;
    const allowSlotSwitch =
      this.state.modeId !== 'gun_game' || this.state.worldId === 'target_range';
    if (!allowSlotSwitch || this.weapon.isMeleeActive()) return false;
    this.input.setTouchAim(false);
    const switched = this.weapon.switchSlot(slotIndex, this.audio);
    if (switched) {
      if (this.state.bootCamp.active) {
        this.state.bootCamp.steps.switchWeapon = true;
        checkBootCampCompletion(this.ctx);
      }
      this.syncAvatarWeapon();
      this.emitHud();
    }
    return switched;
  }

  public setWeather(weather: WeatherType): void {
    this.settings = { ...this.settings, weather };
    applyWorldWeather(this.ctx);
    this.callbacks.onSettingsSync({ ...this.settings });
    this.emitHud();
  }

  public toggleNightVision(): void {
    this.state.nightVisionEnabled = !this.state.nightVisionEnabled;
    this.audio.playNvgToggle(this.state.nightVisionEnabled);
    this.showPickupNotice(
      this.state.nightVisionEnabled ? 'NIGHT-VISION GOGGLES ON [N]' : 'NIGHT-VISION OFF',
    );
    this.emitHud();
  }

  public toggleFlashlight(): void {
    const next = !this.weather.flashlightEnabled;
    this.weather.setFlashlight(next);
    this.audio.playWeaponSwitch();
    this.showPickupNotice(next ? 'TACTICAL FLASHLIGHT ON [L]' : 'FLASHLIGHT OFF');
    this.emitHud();
  }

  public toggleCameraMode(): void {
    const nextMode: CameraMode = this.settings.cameraMode === 'fps' ? 'tps' : 'fps';
    this.settings = { ...this.settings, cameraMode: nextMode };
    this.callbacks.onSettingsSync({ ...this.settings });
    this.syncCameraPerspectiveVisibility();
    this.showPickupNotice(
      nextMode === 'tps' ? 'THIRD-PERSON CAMERA (TPS)' : 'FIRST-PERSON CAMERA (FPS)',
    );
    this.emitHud();
  }

  public triggerAltFireToggle(): void {
    if (this.state.gameState !== 'playing') return;
    this.input.triggerAltFireToggle();
  }

  public triggerDeployAWall(): void {
    if (this.state.gameState !== 'playing') return;
    this.input.triggerDeployAWall();
  }

  public triggerBreachC4(): void {
    if (this.state.gameState !== 'playing') return;
    this.input.triggerBreachC4();
  }

  public startBootCamp(requestLock = true): void {
    startBootCamp(this.ctx, requestLock);
  }

  public dismissBootCamp(): void {
    dismissBootCamp(this.ctx);
  }

  public startNewMatch(requestLock = true, preserveBootCamp = false): void {
    startNewMatch(this.ctx, requestLock, preserveBootCamp);
  }

  public pause(): void {
    if (this.state.gameState !== 'playing') return;
    this.input.clearAll();
    this.input.exitPointerLock();
    this.setState('paused');
  }

  public resume(requestLock = true): void {
    if (
      this.state.gameState !== 'paused' &&
      this.state.gameState !== 'store' &&
      this.state.gameState !== 'career'
    ) {
      return;
    }
    this.input.clearAll();
    this.setState('playing');
    this.syncCameraPerspectiveVisibility();
    if (requestLock) this.input.requestPointerLock();
    this.emitHud();
  }

  public openStore(): void {
    if (this.state.gameState === 'store') return;
    this.state.previousStateBeforeModal = this.state.gameState;
    this.input.clearAll();
    this.input.exitPointerLock();
    this.setState('store');
    this.callbacks.onProgressionSync({ ...this.progression });
  }

  public closeStore(requestLock = true): void {
    if (this.state.gameState !== 'store') return;
    const target = this.state.previousStateBeforeModal;
    if (target === 'playing') {
      this.resume(requestLock);
    } else {
      this.setState(target);
    }
  }

  public openCareer(): void {
    if (this.state.gameState === 'career') return;
    this.state.previousStateBeforeModal = this.state.gameState;
    this.input.clearAll();
    this.input.exitPointerLock();
    this.setState('career');
    this.callbacks.onCareerSync(this.careerDb.getSnapshot());
  }

  public closeCareer(): void {
    if (this.state.gameState !== 'career') return;
    const target = this.state.previousStateBeforeModal;
    if (target === 'playing') {
      this.resume(false);
    } else {
      this.setState(target);
    }
  }

  public returnToTitle(): void {
    this.input.clearAll();
    this.input.exitPointerLock();
    this.weapon.viewmodelRoot.visible = false;
    this.playerAvatar.setVisible(false);
    this.state.pendingGauntletChoices = [];
    this.callbacks.onGauntletChoicesSync?.([]);
    if (this.state.activeMpRoom) {
      this.mpClient.leaveRoom();
      this.state.activeMpRoom = null;
      this.remotePlayers.clear();
    }
    this.setState('title');
  }

  public getMultiplayerClient(): MultiplayerClient {
    return this.mpClient;
  }

  public launchMultiplayerMatch(room: LiveRoomState, requestLock = true): void {
    if (
      this.state.activeMpRoom?.code === room.code &&
      this.state.mpMatchVersion === room.matchVersion &&
      this.state.gameState === 'playing'
    ) {
      return;
    }
    this.state.activeMpRoom = room;
    this.state.mpMatchVersion = room.matchVersion;
    this.state.activeMutators = [];
    this.state.levelNumber = 1;
    if (this.state.worldId !== room.worldId) {
      this.selectWorld(room.worldId);
    }
    this.state.modeId = room.mode === 'coop' ? 'survival' : 'elimination';
    this.emitMatchConfig();
    this.remotePlayers.syncFromRoom(room, this.mpClient.playerId);
    this.startNewMatch(requestLock);
  }

  public restartMultiplayerOrSoloMatch(requestLock = true): void {
    const room = this.state.activeMpRoom;
    if (!room) {
      this.startNewMatch(requestLock);
      return;
    }
    if (room.hostId === this.mpClient.playerId) {
      this.mpClient.restartMatch();
    } else {
      this.showPickupNotice('ONLY THE ROOM HOST CAN TRIGGER A REMATCH');
    }
  }

  public leaveMultiplayerRoom(): void {
    this.mpClient.leaveRoom();
    this.state.activeMpRoom = null;
    this.remotePlayers.clear();
  }

  public triggerOperatorAbility(): boolean {
    return triggerOperatorAbility(this.ctx);
  }

  public selectGauntletCard(cardId: GauntletCardId): void {
    selectGauntletCard(this.ctx, cardId);
  }

  public triggerArmorPlate(): void {
    triggerArmorPlate(this.ctx);
  }

  public triggerGrapple(): void {
    triggerGrapple(this.ctx);
  }

  public toggleFpvDrone(): void {
    toggleFpvDrone(this.ctx);
  }

  public triggerTacticalPing(): void {
    triggerTacticalPing(this.ctx);
  }

  public cycleSquadOrder(): void {
    cycleSquadOrder(this.ctx);
  }

  public setSquadOrder(order: SquadOrder): void {
    setSquadOrder(this.ctx, order);
  }

  public triggerScorestreakById(id: ScorestreakId): void {
    triggerScorestreakById(this.ctx, id);
  }

  public skipFinalKillcam(): void {
    skipFinalKillcam(this.ctx);
  }

  public applySettings(next: GameSettings): void {
    const weatherChanged = this.settings.weather !== next.weather;
    this.settings = { ...next };
    this.audio.applySettings(this.settings);
    this.input.setGyroConfig(this.settings.gyroMode, this.settings.gyroSensitivity);
    this.renderEngine.setBloomEnabled(this.settings.bloomEnabled);
    if (weatherChanged) applyWorldWeather(this.ctx);
    this.syncCameraPerspectiveVisibility();
    this.emitHud();
  }

  public getKeybinds(): KeybindMap {
    return this.input.getKeybinds();
  }

  public handleSetKeybinds(next: KeybindMap): KeybindMap {
    const saved = saveKeybinds(next);
    this.input.setKeybinds(saved);
    return saved;
  }

  public handleResetKeybinds(): KeybindMap {
    const def = resetKeybinds();
    this.input.setKeybinds(def);
    return def;
  }

  public toggleMute(): void {
    this.settings = { ...this.settings, muted: !this.settings.muted };
    this.audio.applySettings(this.settings);
    this.callbacks.onSettingsSync({ ...this.settings });
  }

  public getInputManager(): InputManager {
    return this.input;
  }

  public setTouchModeActive(active: boolean): void {
    this.input.setTouchModeActive(active);
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public toggleMenuMusic(): void {
    const nextEnabled = !this.settings.menuMusicEnabled;
    this.settings = {
      ...this.settings,
      menuMusicEnabled: nextEnabled,
      muted: nextEnabled ? false : this.settings.muted,
    };
    this.audio.unlock();
    this.audio.applySettings(this.settings);
    this.callbacks.onSettingsSync({ ...this.settings });
  }

  public toggleDebugFps(): void {
    this.settings = { ...this.settings, showDebugFps: !this.settings.showDebugFps };
    this.callbacks.onSettingsSync({ ...this.settings });
  }

  // =========================================================================
  // STORE, GUNSMITH & CAREER FACADE
  // =========================================================================

  public handleStoreBuyWeapon(weaponId: string): string {
    return this.storeService.buyWeapon(weaponId);
  }
  public handleStoreEquipWeapon(weaponId: string, slotIndex: 0 | 1 | 2): void {
    this.storeService.equipWeapon(weaponId, slotIndex);
  }
  public handleStoreBuyThrowable(type: ThrowableType): string {
    return this.storeService.buyThrowable(type);
  }
  public handleStoreBuyGadget(type: GadgetType): string {
    return this.storeService.buyGadget(type);
  }
  public handleStoreBuyOrEquipAttachment(
    weaponId: string,
    slot: keyof WeaponCustomization,
    itemId: string,
    price: number,
    masteryKillsRequired = 0,
  ): string {
    return this.storeService.buyOrEquipAttachment(
      weaponId,
      slot,
      itemId,
      price,
      masteryKillsRequired,
    );
  }
  public handleStoreBuyOrEquipOperator(operatorId: string): string {
    return this.storeService.buyOrEquipOperator(operatorId);
  }
  public handleSelectPreset(presetIndex: number): string {
    return this.storeService.selectPreset(presetIndex);
  }
  public handleRenamePreset(presetIndex: number, name: string): void {
    this.storeService.renamePreset(presetIndex, name);
  }
  public handleTogglePerk(perkId: PerkId): string {
    return this.storeService.togglePerk(perkId);
  }
  public async handleEnterPrestige(): Promise<{ ok: boolean; message: string }> {
    return this.storeService.enterPrestige();
  }
  public getProgressionSnapshot(): PlayerProgression {
    return { ...this.progression };
  }
  public getCareerSnapshot(): CareerBundle {
    return this.careerDb.getSnapshot();
  }
  public async importCloudSave(
    cloudProg: PlayerProgression | null,
    cloudCareer: CareerBundle | null,
  ): Promise<void> {
    return this.storeService.importCloudSave(cloudProg, cloudCareer);
  }
  public handleStoreBuyUpgrade(upgrade: 'extendedMags' | 'sleightOfHand'): string {
    return this.storeService.buyUpgrade(upgrade);
  }
  public handleStoreBuyConsumable(kind: 'armorRefill' | 'medkitHeal' | 'ammoResupply'): string {
    return this.storeService.buyConsumable(kind);
  }
  public buyActiveWeaponAmmo(isAuto = false): { ok: boolean; message: string } {
    return this.storeService.buyActiveWeaponAmmo(isAuto);
  }
  public handleStoreBuyActiveAmmo(): string {
    return this.buyActiveWeaponAmmo(false).message;
  }
  public isGamepadConnected(): boolean {
    return this.input.isGamepadConnected();
  }
  public async handleUpdateCallsign(callsign: string): Promise<void> {
    return this.storeService.updateCallsign(callsign);
  }
  public async handleClaimContract(contractId: string): Promise<string> {
    return this.storeService.claimContract(contractId);
  }
  public handleExportCareerJson(): string {
    return this.storeService.exportCareerJson();
  }
  public async handleImportCareerJson(rawJson: string): Promise<string> {
    return this.storeService.importCareerJson(rawJson);
  }

  // =========================================================================
  // MAIN SIMULATION LOOP
  // =========================================================================

  private loop = (): void => {
    if (this.state.disposed) return;

    const isHidden = typeof document !== 'undefined' && document.hidden;
    const isModalPaused = this.state.gameState !== 'playing' && this.state.gameState !== 'title';

    if (isHidden) {
      this.idleTimerId = window.setTimeout(() => {
        this.idleTimerId = 0;
        this.loop();
      }, 250);
      return;
    }

    if (isModalPaused) {
      if (this.sceneDirty) {
        this.sceneDirty = false;
        this.renderEngine.render();
      }
      // Pause background 3D loop while Store / Career / Pause / End overlays are open
      // so two WebGL contexts never thrash the GPU simultaneously.
      this.idleTimerId = window.setTimeout(() => {
        this.idleTimerId = 0;
        this.loop();
      }, 150);
      return;
    }

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const realDt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.state.elapsedTotal += realDt;

    this.state.smoothFrameMs = this.state.smoothFrameMs * 0.9 + rawDt * 1000 * 0.1;
    this.state.smoothFps = Math.round(1000 / Math.max(1, this.state.smoothFrameMs));

    this.builtWorld.beaconMesh.rotation.y = this.state.elapsedTotal * 1.4;
    this.builtWorld.beaconMesh.rotation.x = Math.sin(this.state.elapsedTotal * 1.1) * 0.35;
    this.weather.update(realDt, this.renderEngine.camera.position, this.renderEngine.sunLight);

    if (this.state.gameState === 'title') {
      this.updateTitleCamera();
    } else if (this.state.gameState === 'playing') {
      this.updatePlaying(realDt);
    }

    this.sceneDirty = false;
    this.renderEngine.render();

    if (this.settings.showDebugFps) {
      this.debugEmitAccum += realDt;
      if (this.debugEmitAccum >= 0.2) {
        this.debugEmitAccum = 0;
        this.emitDebug();
      }
    }

    this.renderEngine.scheduleNextFrame(this.loop, this.state.gameState !== 'playing');
  };

  private updateTitleCamera(): void {
    const t = this.state.elapsedTotal * 0.14;
    const radius = 25;
    const cx = Math.sin(t) * radius;
    const cz = Math.cos(t) * radius;
    const cy = 9.5 + Math.sin(t * 1.7) * 1.6;
    this.renderEngine.camera.position.set(cx, cy, cz);
    this.renderEngine.camera.lookAt(0, 3.2, -3);
  }

  private updatePlaying(realDt: number): void {
    const inputSnap = this.input.consumeSnapshot(
      realDt,
      this.settings.gamepadSensitivity,
      this.settings.gamepadDeadzone,
      this.settings.touchSensitivity,
      this.settings.controllerPreset,
    );

    if (inputSnap.pauseJustPressed) {
      this.pause();
      return;
    }
    if (inputSnap.storeToggleJustPressed) {
      this.openStore();
      return;
    }
    if (inputSnap.cameraToggleJustPressed) this.toggleCameraMode();
    if (inputSnap.nightVisionJustPressed) this.toggleNightVision();
    if (inputSnap.flashlightJustPressed) this.toggleFlashlight();
    if (inputSnap.debugToggleJustPressed) this.toggleDebugFps();
    if (inputSnap.muteJustPressed) this.toggleMute();
    if (inputSnap.buyAmmoJustPressed) this.buyActiveWeaponAmmo(false);
    if (inputSnap.abilityJustPressed) this.triggerOperatorAbility();
    if (inputSnap.armorPlateJustPressed) this.triggerArmorPlate();
    if (inputSnap.grappleJustPressed) this.triggerGrapple();
    if (inputSnap.droneToggleJustPressed) this.toggleFpvDrone();
    if (inputSnap.pingJustPressed) this.triggerTacticalPing();
    if (inputSnap.squadOrderJustPressed) this.cycleSquadOrder();
    if (inputSnap.scorestreakIndex !== null) {
      const streakIds: readonly ScorestreakId[] = ['emp', 'supply_drop', 'airstrike'];
      const chosen = streakIds[inputSnap.scorestreakIndex];
      if (chosen) this.triggerScorestreakById(chosen);
    }

    // Slow-Motion Final Killcam playback before Victory screen
    if (this.state.finalKillcam.active) {
      const kcStep = stepFinalKillcam(this.state.finalKillcam, realDt);
      this.state.finalKillcam = kcStep.next;
      this.vfx.update(realDt * FINAL_KILLCAM_TIMESCALE);
      if (kcStep.finished) {
        this.state.activeTimeScale = 1.0;
        this.state.finalKillcamCompleted = true;
        finishMatch(this.ctx, 'victory');
        return;
      }
      this.state.hudEmitAccum += realDt;
      if (this.state.hudEmitAccum >= 0.05) {
        this.state.hudEmitAccum = 0;
        this.emitHud();
      }
      return;
    }

    // Pause simulation cleanly while drafting a Gauntlet upgrade card
    if (this.state.pendingGauntletChoices.length > 0) {
      this.emitHud();
      return;
    }

    const prevAbilityActive = this.state.abilityRuntime.activeRemainingSec > 0;
    this.state.abilityRuntime = stepAbilityRuntime(
      this.state.abilityRuntime,
      realDt,
      2.6 * this.state.gauntletMods.abilityChargeMult,
    );
    if (prevAbilityActive && this.state.abilityRuntime.activeRemainingSec <= 0) {
      this.state.activeTimeScale = 1.0;
      this.player.isCloaked = false;
    }

    let simDt = realDt * this.state.activeTimeScale;
    if (this.state.hitstopTimer > 0) {
      this.state.hitstopTimer -= realDt;
      simDt = 0;
    }

    this.state.matchElapsed += simDt;
    if (this.state.modeId === 'time_attack' && this.state.worldId !== 'target_range') {
      this.state.timeRemainingSec = Math.max(0, this.state.timeRemainingSec - simDt);
    }
    if (this.state.pickupNoticeTimer > 0) {
      this.state.pickupNoticeTimer -= realDt;
      if (this.state.pickupNoticeTimer <= 0) this.state.pickupNotice = null;
    }
    if (this.state.killFeedTimer > 0) {
      this.state.killFeedTimer -= realDt;
      if (this.state.killFeedTimer <= 0) this.state.killFeedText = null;
    }

    // 1. Player locomotion, interactive arena props, aim-assist & TPS avatar
    const { takedownTarget, droneActive } = stepPlayerAndInteractive(
      this.ctx,
      simDt,
      realDt,
      inputSnap,
    );

    // 2. Weapons, ballistics, melee/stealth takedowns, gadgets & throwables
    stepWeaponAndGearCombat(this.ctx, simDt, realDt, inputSnap, takedownTarget);

    // 3. Objectives, Next-Wave systems, scorestreaks, squad, tactical raid, enemies & win/loss
    const matchEnded = stepWorldSystemsAndEnemies(
      this.ctx,
      simDt,
      realDt,
      inputSnap,
      takedownTarget,
      droneActive,
    );
    if (matchEnded) return;

    // 4. Throttled HUD (10Hz), sound cues & adaptive combat music
    this.state.hudEmitAccum += realDt;
    if (this.state.hudEmitAccum >= 0.1) {
      this.state.hudEmitAccum = 0;
      this.state.activeSoundCues = collectEngineSoundCues(
        this.player.position,
        this.player.yaw,
        this.enemies,
        this.boss,
      );
      this.audio.setCombatMusicState(true, this.computeCombatMusicIntensity());
      this.emitHud();
    }
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(buildHudSnapshot(this.ctx));
  }

  private emitDebug(): void {
    this.callbacks.onDebugUpdate(buildDebugSnapshot(this.ctx));
  }

  public dispose(): void {
    this.state.disposed = true;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.idleTimerId) {
      window.clearTimeout(this.idleTimerId);
      this.idleTimerId = 0;
    }
    this.mpUnsubscribe?.();
    this.mpClient.disconnect();
    this.remotePlayers.clear();
    this.input.dispose();
    this.weapon.dispose();
    this.playerAvatar.dispose();
    this.throwables.dispose();
    this.gadgets.dispose();
    this.vfx.dispose();
    this.enemies.dispose();
    this.boss.dispose();
    this.pickups.dispose();
    this.destructibles.dispose();
    this.objectives.dispose();
    this.interactive.dispose();
    this.squadAllies.dispose();
    this.scorestreaks.dispose();
    this.nextWave.dispose();
    this.tactical.dispose();
    this.weather.dispose();
    this.builtWorld.dispose();
    this.physics.dispose();
    this.audio.dispose();
    this.renderEngine.dispose();
  }
}
