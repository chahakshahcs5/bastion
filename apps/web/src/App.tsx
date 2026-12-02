import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import { useGamepadNavigation } from './input/useGamepadNavigation';
import {
  createDefaultProfile,
  createSeededLeaderboard,
  generateDailyContracts,
  generateWeeklyContracts,
  getIsoWeekKey,
  getTodayDateKey,
  type CareerBundle,
} from './storage/LocalCareerDB';
import {
  getActiveServerUser,
  isServerAuthenticated,
  postGlobalLeaderboardScore,
  pushCloudSave,
  type ServerAccountUser,
} from './storage/ServerSyncClient';
import type {
  CustomArenaBlueprint,
  DebugSnapshot,
  GadgetType,
  GameModeId,
  GameSettings,
  GameState,
  HudSnapshot,
  KeybindMap,
  MutatorId,
  PerkId,
  PlayerProgression,
  RunStats,
  ScorestreakId,
  ThrowableType,
  WeatherType,
  WeaponCustomization,
  WorldId,
} from './types/game';
import { INITIAL_DEBUG, INITIAL_HUD } from './data/InitialSnapshots';
import { createDefaultProgression, loadProgression } from './utils/EconomySystem';
import { loadBestScore, loadSettings, sanitizeSettings, saveSettings } from './utils/GameRules';
import { loadKeybinds } from './utils/KeybindStore';
import type { GauntletCardDef, GauntletCardId } from './data/OperatorAbilities';
import type { LiveRoomState } from './multiplayer/MultiplayerClient';
import { HudOverlay } from './ui/HudOverlay';
import { OfflineIndicator } from './ui/PWAInstallButton';
import { TitleScreen } from './ui/TitleScreen';
import { detectTouchCapableDevice, useMobileViewport, useWakeLock } from './utils/MobileViewport';
import { loadTouchLayout, saveTouchLayout, type TouchLayoutConfig } from './utils/TouchLayoutStore';
import type { RadarFootprint } from './world/WorldBuilder';

const ArenaForgeModal = lazy(() =>
  import('./ui/ArenaForgeModal').then((m) => ({ default: m.ArenaForgeModal })),
);
const BootCampOverlay = lazy(() =>
  import('./ui/BootCampOverlay').then((m) => ({ default: m.BootCampOverlay })),
);
const CareerModal = lazy(() =>
  import('./ui/CareerModal').then((m) => ({ default: m.CareerModal })),
);
const DebugOverlay = lazy(() =>
  import('./ui/DebugOverlay').then((m) => ({ default: m.DebugOverlay })),
);
const EndScreenModal = lazy(() =>
  import('./ui/EndScreenModal').then((m) => ({ default: m.EndScreenModal })),
);
const GauntletCardModal = lazy(() =>
  import('./ui/GauntletCardModal').then((m) => ({ default: m.GauntletCardModal })),
);
const MissionSetupModal = lazy(() =>
  import('./ui/MissionSetupModal').then((m) => ({ default: m.MissionSetupModal })),
);
const MultiplayerLobbyModal = lazy(() =>
  import('./ui/MultiplayerLobbyModal').then((m) => ({ default: m.MultiplayerLobbyModal })),
);
const PauseModal = lazy(() => import('./ui/PauseModal').then((m) => ({ default: m.PauseModal })));
const RotateDeviceOverlay = lazy(() =>
  import('./ui/RotateDeviceOverlay').then((m) => ({ default: m.RotateDeviceOverlay })),
);
const SettingsModal = lazy(() =>
  import('./ui/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const StoreModal = lazy(() => import('./ui/StoreModal').then((m) => ({ default: m.StoreModal })));
const TouchControlsOverlay = lazy(() =>
  import('./ui/TouchControlsOverlay').then((m) => ({ default: m.TouchControlsOverlay })),
);
const TouchLayoutEditorModal = lazy(() =>
  import('./ui/TouchLayoutEditorModal').then((m) => ({ default: m.TouchLayoutEditorModal })),
);

const INITIAL_CAREER: CareerBundle = {
  profile: createDefaultProfile(),
  contracts: generateDailyContracts(getTodayDateKey()),
  weeklyContracts: generateWeeklyContracts(getIsoWeekKey()),
  leaderboard: createSeededLeaderboard(),
  storageEngine: 'LocalStorage',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [gameState, setGameState] = useState<GameState>('title');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [keybinds, setKeybinds] = useState<KeybindMap>(() => loadKeybinds());
  const [serverUser, setServerUser] = useState<ServerAccountUser | null>(() =>
    getActiveServerUser(),
  );
  const [progression, setProgression] = useState<PlayerProgression>(() =>
    typeof window !== 'undefined' ? loadProgression() : createDefaultProgression(),
  );
  const [matchConfig, setMatchConfig] = useState<{
    worldId: WorldId;
    modeId: GameModeId;
    levelNumber: number;
    mutators: MutatorId[];
  }>({
    worldId: 'bastion_courtyard',
    modeId: 'elimination',
    levelNumber: 1,
    mutators: [],
  });

  const [showSettings, setShowSettings] = useState(false);
  const [showMissionSetup, setShowMissionSetup] = useState(false);
  const [showArenaForge, setShowArenaForge] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [mpLobbyRoom, setMpLobbyRoom] = useState<LiveRoomState | null>(null);
  const [showLayoutEditor, setShowLayoutEditor] = useState(false);
  const [gauntletChoices, setGauntletChoices] = useState<GauntletCardDef[]>([]);
  const [touchLayout, setTouchLayout] = useState<TouchLayoutConfig>(() => loadTouchLayout());
  const [portraitDismissed, setPortraitDismissed] = useState(false);
  const [storeOpenedFromMatch, setStoreOpenedFromMatch] = useState(false);
  const prevStateRef = useRef<GameState>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [debug, setDebug] = useState<DebugSnapshot>(INITIAL_DEBUG);
  const [runStats, setRunStats] = useState<RunStats | null>(null);
  const [bestScore, setBestScore] = useState<number>(() => loadBestScore());
  const [career, setCareer] = useState<CareerBundle>(INITIAL_CAREER);
  const [radarFootprints, setRadarFootprints] = useState<RadarFootprint[]>([]);

  const mobile = useMobileViewport();
  const touchControlsActive =
    settings.touchControlsMode === 'on' ||
    (settings.touchControlsMode === 'auto' && mobile.isTouchCapable);

  // Keep Android/mobile screen awake while actively in combat
  useWakeLock(gameState === 'playing');

  // Keep engine InputManager synchronized with active touch control mode
  useEffect(() => {
    engineRef.current?.setTouchModeActive(touchControlsActive);
  }, [touchControlsActive]);

  // Reset portrait dismiss if user rotates back to landscape
  useEffect(() => {
    if (!mobile.isPortrait && portraitDismissed) {
      setPortraitDismissed(false);
    }
  }, [mobile.isPortrait, portraitDismissed]);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    const initialSettings = loadSettings();

    const engine = new GameEngine(
      container,
      initialSettings,
      {
        onStateChange: (next) => {
          const prev = prevStateRef.current;
          prevStateRef.current = next;
          if (next === 'store') {
            setStoreOpenedFromMatch(prev === 'playing' || prev === 'paused');
          }
          setGameState(next);
          if (next === 'playing') {
            setShowSettings(false);
            setShowMissionSetup(false);
            setShowArenaForge(false);
            setShowMultiplayer(false);
          }
          if (next === 'title') {
            setBestScore(loadBestScore());
            setGauntletChoices([]);
          }
        },
        onHudUpdate: (nextHud) => setHud(nextHud),
        onDebugUpdate: (nextDebug) => setDebug(nextDebug),
        onRunEnd: (stats) => {
          setRunStats(stats);
          setBestScore(stats.bestScore);
          if (isServerAuthenticated() && engineRef.current) {
            const eng = engineRef.current;
            const latestCareer = eng.getCareerSnapshot();
            const latestProg = eng.getProgressionSnapshot();
            if (
              stats.worldId !== 'target_range' &&
              (stats.outcome === 'victory' || stats.score > 0)
            ) {
              void postGlobalLeaderboardScore({
                prestigeLevel: latestCareer.profile.prestigeLevel ?? 0,
                score: stats.score,
                kills: stats.kills,
                headshots: stats.headshots,
                accuracyPercent: stats.accuracyPercent,
                modeId: stats.modeId,
                worldId: stats.worldId,
                outcome: stats.outcome,
              });
            }
            void pushCloudSave(latestProg, latestCareer);
          }
        },
        onSettingsSync: (nextSettings) => {
          setSettings(nextSettings);
          saveSettings(nextSettings);
        },
        onProgressionSync: (nextProg) => {
          setProgression(nextProg);
        },
        onMatchConfigSync: (nextCfg) => {
          setMatchConfig(nextCfg);
        },
        onCareerSync: (nextCareer) => {
          setCareer(nextCareer);
        },
        onRadarFootprintsSync: (fps) => {
          setRadarFootprints(fps);
        },
        onGauntletChoicesSync: (choices) => {
          setGauntletChoices(choices);
        },
      },
      autostart,
    );

    engineRef.current = engine;
    const unsubMpRoom = engine.getMultiplayerClient().subscribe({
      onRoomState: (room) => setMpLobbyRoom(room),
      onSessionExpired: () => setMpLobbyRoom(null),
    });
    const initTouch =
      initialSettings.touchControlsMode === 'on' ||
      (initialSettings.touchControlsMode === 'auto' && detectTouchCapableDevice());
    engine.setTouchModeActive(initTouch);
    return () => {
      unsubMpRoom();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Allow pressing B or Escape to close the Store, Career, Settings, Mission Setup, or Layout Editor modals cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showLayoutEditor && e.code === 'Escape') {
        e.preventDefault();
        setShowLayoutEditor(false);
        return;
      }
      if (showSettings && e.code === 'Escape') {
        e.preventDefault();
        setShowSettings(false);
        return;
      }
      if (showArenaForge && e.code === 'Escape') {
        e.preventDefault();
        setShowArenaForge(false);
        return;
      }
      if (showMissionSetup && e.code === 'Escape') {
        e.preventDefault();
        setShowMissionSetup(false);
        return;
      }
      if (showMultiplayer && e.code === 'Escape') {
        e.preventDefault();
        setShowMultiplayer(false);
        return;
      }
      if (gameState === 'store' && (e.code === 'KeyB' || e.code === 'Escape')) {
        e.preventDefault();
        engineRef.current?.closeStore(true);
      } else if (gameState === 'career' && e.code === 'Escape') {
        e.preventDefault();
        engineRef.current?.closeCareer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    gameState,
    showSettings,
    showMissionSetup,
    showArenaForge,
    showMultiplayer,
    showLayoutEditor,
  ]);

  const handleSaveTouchLayout = useCallback((nextLayout: TouchLayoutConfig) => {
    const clean = saveTouchLayout(nextLayout);
    setTouchLayout(clean);
    setShowLayoutEditor(false);
  }, []);

  const handleSettingsChange = useCallback((nextRaw: GameSettings) => {
    const clean = sanitizeSettings(nextRaw);
    setSettings(clean);
    saveSettings(clean);
    engineRef.current?.applySettings(clean);
  }, []);

  const handleSelectWorld = useCallback((id: WorldId) => {
    engineRef.current?.selectWorld(id);
  }, []);

  const handleSelectMode = useCallback((id: GameModeId) => {
    engineRef.current?.selectMode(id);
  }, []);

  const handleSelectLevel = useCallback((level: number) => {
    engineRef.current?.selectLevel(level);
  }, []);

  const handleSelectWeather = useCallback((weather: WeatherType) => {
    engineRef.current?.setWeather(weather);
  }, []);

  const handleToggleMutator = useCallback((mutatorId: MutatorId) => {
    engineRef.current?.toggleMutator(mutatorId);
  }, []);

  const handleClearMutators = useCallback(() => {
    engineRef.current?.setMutators([]);
  }, []);

  const handleStart = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.unlockAudio();
    if (touchControlsActive) {
      void mobile.enterFullscreenLandscape();
    }
    engineRef.current?.startNewMatch(!touchControlsActive);
  }, [touchControlsActive, mobile]);

  const handleStartBootCamp = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.unlockAudio();
    if (touchControlsActive) {
      void mobile.enterFullscreenLandscape();
    }
    engineRef.current?.startBootCamp(!touchControlsActive);
  }, [touchControlsActive, mobile]);

  const handleDismissBootCamp = useCallback(() => {
    engineRef.current?.dismissBootCamp();
  }, []);

  const handleNextLevel = useCallback(() => {
    const nextLv = Math.min(10, matchConfig.levelNumber + 1);
    engineRef.current?.selectLevel(nextLv);
    engineRef.current?.unlockAudio();
    if (touchControlsActive) {
      void mobile.enterFullscreenLandscape();
    }
    engineRef.current?.startNewMatch(!touchControlsActive);
  }, [matchConfig.levelNumber, touchControlsActive, mobile]);

  const handleResume = useCallback(() => {
    setShowSettings(false);
    engineRef.current?.unlockAudio();
    engineRef.current?.resume(!touchControlsActive);
  }, [touchControlsActive]);

  const handlePause = useCallback(() => {
    engineRef.current?.pause();
  }, []);

  const handleSelectWeaponSlot = useCallback((slotIndex: number) => {
    engineRef.current?.selectWeaponSlot(slotIndex);
  }, []);

  const handleUseGadget = useCallback((gadgetIndex: number) => {
    engineRef.current?.getInputManager().triggerTouchGadget(gadgetIndex);
  }, []);

  const handleTriggerAbility = useCallback(() => {
    engineRef.current?.triggerOperatorAbility();
  }, []);

  const handleTriggerArmorPlate = useCallback(() => {
    engineRef.current?.triggerArmorPlate();
  }, []);

  const handleTriggerGrapple = useCallback(() => {
    engineRef.current?.triggerGrapple();
  }, []);

  const handleToggleFpvDrone = useCallback(() => {
    engineRef.current?.toggleFpvDrone();
  }, []);

  const handleTriggerPing = useCallback(() => {
    engineRef.current?.triggerTacticalPing();
  }, []);

  const handleCycleSquadOrder = useCallback(() => {
    engineRef.current?.cycleSquadOrder();
  }, []);

  const handleTriggerScorestreak = useCallback((id: ScorestreakId) => {
    engineRef.current?.triggerScorestreakById(id);
  }, []);

  const handleSkipKillcam = useCallback(() => {
    engineRef.current?.skipFinalKillcam();
  }, []);

  const handleToggleAltFire = useCallback(() => {
    engineRef.current?.triggerAltFireToggle();
  }, []);

  const handleDeployAWall = useCallback(() => {
    engineRef.current?.triggerDeployAWall();
  }, []);

  const handlePlantBreach = useCallback(() => {
    engineRef.current?.triggerBreachC4();
  }, []);

  const handleDeployCustomArena = useCallback(
    (blueprint: CustomArenaBlueprint) => {
      setShowArenaForge(false);
      engineRef.current?.unlockAudio();
      if (touchControlsActive) {
        void mobile.enterFullscreenLandscape();
      }
      engineRef.current?.deployCustomArena(blueprint);
    },
    [touchControlsActive, mobile],
  );

  const handleSelectGauntletCard = useCallback((cardId: GauntletCardId) => {
    engineRef.current?.selectGauntletCard(cardId);
  }, []);

  const handleLaunchMultiplayerMatch = useCallback(
    (room: LiveRoomState) => {
      setShowMultiplayer(false);
      engineRef.current?.unlockAudio();
      if (touchControlsActive) {
        void mobile.enterFullscreenLandscape();
      }
      engineRef.current?.launchMultiplayerMatch(room, !touchControlsActive);
    },
    [touchControlsActive, mobile],
  );

  const handleRestartMatch = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.unlockAudio();
    if (touchControlsActive) {
      void mobile.enterFullscreenLandscape();
    }
    engineRef.current?.restartMultiplayerOrSoloMatch(!touchControlsActive);
  }, [touchControlsActive, mobile]);

  const handleLeaveMultiplayer = useCallback(() => {
    engineRef.current?.leaveMultiplayerRoom();
  }, []);

  const handleUnlockAudio = useCallback(() => {
    engineRef.current?.unlockAudio();
  }, []);

  const handleOpenStore = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.openStore();
  }, []);

  const handleCloseStore = useCallback(() => {
    engineRef.current?.closeStore(!touchControlsActive);
  }, [touchControlsActive]);

  const handleOpenCareer = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.openCareer();
  }, []);

  const handleCloseCareer = useCallback(() => {
    engineRef.current?.closeCareer();
  }, []);

  const handleMainMenu = useCallback(() => {
    setShowSettings(false);
    setShowMissionSetup(false);
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleToggleNightVision = useCallback(() => {
    engineRef.current?.toggleNightVision();
  }, []);

  const handleToggleFlashlight = useCallback(() => {
    engineRef.current?.toggleFlashlight();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleMenuMusic = useCallback(() => {
    engineRef.current?.toggleMenuMusic();
  }, []);

  const handleToggleDebug = useCallback(() => {
    engineRef.current?.toggleDebugFps();
  }, []);

  const handleBuyWeapon = useCallback((weaponId: string) => {
    return engineRef.current?.handleStoreBuyWeapon(weaponId) ?? '';
  }, []);

  const handleEquipWeapon = useCallback((weaponId: string, slot: 0 | 1 | 2) => {
    engineRef.current?.handleStoreEquipWeapon(weaponId, slot);
  }, []);

  const handleBuyThrowable = useCallback((type: ThrowableType) => {
    return engineRef.current?.handleStoreBuyThrowable(type) ?? '';
  }, []);

  const handleBuyGadget = useCallback((type: GadgetType) => {
    return engineRef.current?.handleStoreBuyGadget(type) ?? '';
  }, []);

  const handleBuyOrEquipAttachment = useCallback(
    (
      weaponId: string,
      slot: keyof WeaponCustomization,
      itemId: string,
      price: number,
      masteryKillsRequired = 0,
    ) => {
      return (
        engineRef.current?.handleStoreBuyOrEquipAttachment(
          weaponId,
          slot,
          itemId,
          price,
          masteryKillsRequired,
        ) ?? ''
      );
    },
    [],
  );

  const handleBuyOrEquipOperator = useCallback((operatorId: string) => {
    return engineRef.current?.handleStoreBuyOrEquipOperator(operatorId) ?? '';
  }, []);

  const handleBuyUpgrade = useCallback((upgrade: 'extendedMags' | 'sleightOfHand') => {
    return engineRef.current?.handleStoreBuyUpgrade(upgrade) ?? '';
  }, []);

  const handleBuyConsumable = useCallback((kind: 'armorRefill' | 'medkitHeal' | 'ammoResupply') => {
    return engineRef.current?.handleStoreBuyConsumable(kind) ?? '';
  }, []);

  const handleBuyActiveAmmo = useCallback(() => {
    return engineRef.current?.handleStoreBuyActiveAmmo() ?? '';
  }, []);

  const handleToggleAutoBuyAmmo = useCallback(
    (enabled: boolean) => {
      handleSettingsChange({ ...settings, autoBuyAmmo: enabled });
    },
    [settings, handleSettingsChange],
  );

  const handleUpdateCallsign = useCallback((callsign: string) => {
    void engineRef.current?.handleUpdateCallsign(callsign);
  }, []);

  const handleClaimContract = useCallback(async (contractId: string) => {
    return (await engineRef.current?.handleClaimContract(contractId)) ?? '';
  }, []);

  const handleExportCareerJson = useCallback(() => {
    return engineRef.current?.handleExportCareerJson() ?? '{}';
  }, []);

  const handleImportCareerJson = useCallback(async (raw: string) => {
    return (await engineRef.current?.handleImportCareerJson(raw)) ?? '';
  }, []);

  const handleSelectPreset = useCallback((index: number) => {
    return engineRef.current?.handleSelectPreset(index) ?? '';
  }, []);

  const handleRenamePreset = useCallback((index: number, name: string) => {
    engineRef.current?.handleRenamePreset(index, name);
  }, []);

  const handleTogglePerk = useCallback((perkId: PerkId) => {
    return engineRef.current?.handleTogglePerk(perkId) ?? '';
  }, []);

  const handleEnterPrestige = useCallback(async () => {
    const res = await engineRef.current?.handleEnterPrestige();
    return res?.message ?? '';
  }, []);

  const handleImportCloudSave = useCallback(
    async (payload: { progression?: PlayerProgression | null; career?: CareerBundle | null }) => {
      if (!engineRef.current) return 'Engine not ready.';
      await engineRef.current.importCloudSave(payload.progression ?? null, payload.career ?? null);
      return 'Loaded cloud save from Server DB!';
    },
    [],
  );

  const handleChangeKeybinds = useCallback((next: KeybindMap) => {
    const clean = engineRef.current?.handleSetKeybinds(next) ?? next;
    setKeybinds(clean);
  }, []);

  const handleResetKeybinds = useCallback(() => {
    const clean = engineRef.current?.handleResetKeybinds();
    if (clean) setKeybinds(clean);
  }, []);

  useEffect(() => {
    document.body.dataset.state = gameState;
  }, [gameState]);

  // Full-game controller UI navigation across Title, Mission Setup, Multiplayer, Store, Career, Settings, Pause & End Screens
  const gamepadInfo = useGamepadNavigation({
    enabled: gameState !== 'playing' || showSettings || showMissionSetup || showMultiplayer,
    onBack: () => {
      if (showSettings) {
        setShowSettings(false);
      } else if (showMultiplayer) {
        setShowMultiplayer(false);
      } else if (showMissionSetup) {
        setShowMissionSetup(false);
      } else if (gameState === 'store') {
        handleCloseStore();
      } else if (gameState === 'career') {
        handleCloseCareer();
      } else if (gameState === 'paused') {
        handleResume();
      } else if (gameState === 'victory' || gameState === 'defeat') {
        handleMainMenu();
      }
    },
    onStart: () => {
      if (showSettings) {
        setShowSettings(false);
      } else if (showMissionSetup) {
        handleStart();
      } else if (gameState === 'title' && !showMultiplayer) {
        handleStart();
      } else if (gameState === 'paused') {
        handleResume();
      }
    },
    onQuickArmory:
      gameState === 'title' && !showSettings && !showMissionSetup && !showMultiplayer
        ? handleOpenStore
        : undefined,
    onQuickCareer:
      gameState === 'title' && !showSettings && !showMissionSetup && !showMultiplayer
        ? handleOpenCareer
        : undefined,
  });

  return (
    <div className="relative w-full h-full overflow-hidden bg-zinc-950">
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full touch-none"
        aria-label="3D First and Third Person Shooter Viewport"
      />

      {/* Non-intrusive Offline Mode Indicator */}
      <OfflineIndicator />

      {/* Title Screen */}
      {gameState === 'title' &&
        !showSettings &&
        !showMissionSetup &&
        !showArenaForge &&
        !showMultiplayer && (
          <TitleScreen
            bestScore={bestScore}
            credits={progression.credits}
            careerXp={career.profile.xp}
            prestigeLevel={career.profile.prestigeLevel ?? 0}
            callsign={career.profile.callsign}
            serverCallsign={serverUser?.callsign ?? null}
            mpLobbyRoom={mpLobbyRoom}
            worldId={matchConfig.worldId}
            modeId={matchConfig.modeId}
            levelNumber={matchConfig.levelNumber}
            mutators={matchConfig.mutators}
            bootCampCompleted={Boolean(progression.bootCampCompleted)}
            weather={settings.weather}
            gamepadConnected={gamepadInfo.connected}
            gamepadName={gamepadInfo.name}
            gamepadPermissionBlocked={gamepadInfo.permissionBlocked}
            touchActive={touchControlsActive}
            isFullscreen={mobile.isFullscreen}
            isCompactHeight={mobile.isCompactHeight}
            menuMusicEnabled={settings.menuMusicEnabled}
            muted={settings.muted}
            onToggleMenuMusic={handleToggleMenuMusic}
            onToggleFullscreen={() => void mobile.toggleFullscreen()}
            onStart={handleStart}
            onStartBootCamp={handleStartBootCamp}
            onOpenMissionSetup={() => setShowMissionSetup(true)}
            onOpenArenaForge={() => setShowArenaForge(true)}
            onOpenMultiplayer={() => setShowMultiplayer(true)}
            onLeaveMultiplayer={handleLeaveMultiplayer}
            onOpenStore={handleOpenStore}
            onOpenCareer={handleOpenCareer}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}

      {/* Lazy-loaded Modals & Overlays */}
      <Suspense fallback={null}>
        {/* Custom Arena Forge Sandbox Map Editor */}
        {gameState === 'title' && showArenaForge && !showSettings && (
          <ArenaForgeModal
            onDeployArena={handleDeployCustomArena}
            onClose={() => setShowArenaForge(false)}
          />
        )}

        {/* Live WebSocket Co-op & PvP Multiplayer Lobby */}
        {gameState === 'title' && showMultiplayer && !showSettings && engineRef.current && (
          <MultiplayerLobbyModal
            client={engineRef.current.getMultiplayerClient()}
            callsign={serverUser?.callsign ?? career.profile.callsign}
            operatorId={progression.equippedOperatorId}
            weaponId={progression.loadout[0]}
            defaultWorldId={matchConfig.worldId}
            onLaunchMatch={handleLaunchMultiplayerMatch}
            onClose={() => setShowMultiplayer(false)}
          />
        )}

        {/* Dedicated Mission Configuration Modal (8 Arenas, 13 Modes, 8 Weathers, 10 Levels, 5 Mutators) */}
        {gameState === 'title' && showMissionSetup && !showSettings && (
          <MissionSetupModal
            worldId={matchConfig.worldId}
            modeId={matchConfig.modeId}
            levelNumber={matchConfig.levelNumber}
            weather={settings.weather}
            highestLevel={progression.highestLevel}
            levelStars={progression.levelStars ?? {}}
            mutators={matchConfig.mutators}
            gamepadConnected={gamepadInfo.connected}
            onSelectWorld={handleSelectWorld}
            onSelectMode={handleSelectMode}
            onSelectLevel={handleSelectLevel}
            onSelectWeather={handleSelectWeather}
            onToggleMutator={handleToggleMutator}
            onClearMutators={handleClearMutators}
            onDeploy={handleStart}
            onClose={() => setShowMissionSetup(false)}
          />
        )}

        {/* Active Gameplay HUD */}
        {gameState === 'playing' && (
          <HudOverlay
            hud={hud}
            radarFootprints={radarFootprints}
            muted={settings.muted}
            showDebugFps={settings.showDebugFps}
            touchActive={touchControlsActive}
            touchLayout={touchLayout}
            isCompactHeight={mobile.isCompactHeight}
            isFullscreen={mobile.isFullscreen}
            onToggleFullscreen={() => void mobile.toggleFullscreen()}
            onSelectWeaponSlot={handleSelectWeaponSlot}
            onUseGadget={handleUseGadget}
            onTriggerAbility={handleTriggerAbility}
            onTriggerArmorPlate={handleTriggerArmorPlate}
            onTriggerGrapple={handleTriggerGrapple}
            onToggleFpvDrone={handleToggleFpvDrone}
            onTriggerPing={handleTriggerPing}
            onCycleSquadOrder={handleCycleSquadOrder}
            onTriggerScorestreak={handleTriggerScorestreak}
            onSkipKillcam={handleSkipKillcam}
            onToggleCameraMode={handleToggleCameraMode}
            onToggleNightVision={handleToggleNightVision}
            onToggleFlashlight={handleToggleFlashlight}
            onToggleAltFire={handleToggleAltFire}
            onDeployAWall={handleDeployAWall}
            onPlantBreach={handlePlantBreach}
            onOpenStore={handleOpenStore}
            onToggleMute={handleToggleMute}
            onToggleDebug={handleToggleDebug}
            onPause={handlePause}
          />
        )}

        {/* Roguelike Gauntlet 3-Card Upgrade Picker */}
        {gameState === 'playing' && gauntletChoices.length > 0 && (
          <GauntletCardModal
            waveCleared={hud.gauntletWave ?? hud.wave}
            choices={gauntletChoices}
            ownedCards={hud.gauntletCards ?? []}
            onSelectCard={handleSelectGauntletCard}
          />
        )}

        {/* Interactive Guided 5-Step Boot Camp Overlay */}
        {gameState === 'playing' && hud.bootCamp.active && (
          <BootCampOverlay
            bootCamp={hud.bootCamp}
            touchActive={touchControlsActive}
            onDismiss={handleDismissBootCamp}
          />
        )}

        {/* Ergonomic Multi-Touch FPS/TPS Controls for Android / Mobile Browsers */}
        {gameState === 'playing' && touchControlsActive && (
          <TouchControlsOverlay
            input={engineRef.current?.getInputManager() ?? null}
            hud={hud}
            layout={touchLayout}
            onUnlockAudio={handleUnlockAudio}
          />
        )}

        {/* Debug Performance Overlay */}
        {settings.showDebugFps && gameState !== 'title' && <DebugOverlay debug={debug} />}

        {/* Tactical Armory Store Modal */}
        {gameState === 'store' && (
          <StoreModal
            progression={progression}
            inMatch={storeOpenedFromMatch}
            activeWeaponId={hud.weaponId}
            autoBuyAmmo={settings.autoBuyAmmo}
            onBuyWeapon={handleBuyWeapon}
            onEquipWeapon={handleEquipWeapon}
            onBuyThrowable={handleBuyThrowable}
            onBuyGadget={handleBuyGadget}
            onBuyOrEquipAttachment={handleBuyOrEquipAttachment}
            onBuyOrEquipOperator={handleBuyOrEquipOperator}
            onBuyUpgrade={handleBuyUpgrade}
            onBuyConsumable={handleBuyConsumable}
            onBuyActiveAmmo={handleBuyActiveAmmo}
            onToggleAutoBuyAmmo={handleToggleAutoBuyAmmo}
            onSelectPreset={handleSelectPreset}
            onRenamePreset={handleRenamePreset}
            onTogglePerk={handleTogglePerk}
            onClose={handleCloseStore}
          />
        )}

        {/* Local IndexedDB + Server SQLite Career & Leaderboard Modal */}
        {gameState === 'career' && (
          <CareerModal
            career={career}
            progression={progression}
            credits={progression.credits}
            serverUser={serverUser}
            onServerUserChange={setServerUser}
            onImportCloudSave={handleImportCloudSave}
            onEnterPrestige={handleEnterPrestige}
            onUpdateCallsign={handleUpdateCallsign}
            onClaimContract={handleClaimContract}
            onExportJson={handleExportCareerJson}
            onImportJson={handleImportCareerJson}
            onClose={handleCloseCareer}
          />
        )}

        {/* Pause Modal */}
        {gameState === 'paused' && !showSettings && !showLayoutEditor && (
          <PauseModal
            cameraMode={settings.cameraMode}
            isFullscreen={mobile.isFullscreen}
            mpRoom={hud.mpRoom}
            onToggleFullscreen={() => void mobile.toggleFullscreen()}
            onOpenLayoutEditor={() => setShowLayoutEditor(true)}
            onResume={handleResume}
            onOpenStore={handleOpenStore}
            onToggleCameraMode={handleToggleCameraMode}
            onOpenSettings={() => setShowSettings(true)}
            onRestart={handleRestartMatch}
            onMainMenu={handleMainMenu}
          />
        )}

        {/* Settings Modal */}
        {showSettings && !showLayoutEditor && (
          <SettingsModal
            settings={settings}
            keybinds={keybinds}
            isFullscreen={mobile.isFullscreen}
            onToggleFullscreen={() => void mobile.toggleFullscreen()}
            onOpenLayoutEditor={() => setShowLayoutEditor(true)}
            onChange={handleSettingsChange}
            onChangeKeybinds={handleChangeKeybinds}
            onResetKeybinds={handleResetKeybinds}
            onClose={() => setShowSettings(false)}
          />
        )}

        {/* Interactive Drag-and-Drop Touch & HUD Layout Customizer */}
        {showLayoutEditor && (
          <TouchLayoutEditorModal
            initialLayout={touchLayout}
            onSave={handleSaveTouchLayout}
            onCancel={() => setShowLayoutEditor(false)}
          />
        )}

        {/* Victory / Defeat End Screen */}
        {(gameState === 'victory' || gameState === 'defeat') && runStats && (
          <EndScreenModal
            stats={runStats}
            mpIsHost={
              !runStats.mpMode ||
              (mpLobbyRoom
                ? mpLobbyRoom.hostId === engineRef.current?.getMultiplayerClient().playerId
                : (hud.mpRoom?.isHost ?? false))
            }
            onPlayAgain={handleRestartMatch}
            onNextLevel={handleNextLevel}
            onOpenStore={handleOpenStore}
            onMainMenu={handleMainMenu}
          />
        )}

        {/* Portrait Rotate-to-Landscape Prompt during active gameplay on Mobile Phones */}
        {mobile.isPortrait &&
          mobile.viewportWidth < 920 &&
          !portraitDismissed &&
          gameState === 'playing' && (
            <RotateDeviceOverlay
              onEnterFullscreenLandscape={() => void mobile.enterFullscreenLandscape()}
              onDismiss={() => setPortraitDismissed(true)}
            />
          )}
      </Suspense>
    </div>
  );
}
