import { useEffect } from 'react';
import {
  Award,
  Compass,
  Gamepad2,
  GraduationCap,
  Hammer,
  Maximize2,
  Minimize2,
  Music,
  Play,
  Settings,
  ShoppingBag,
  Smartphone,
  Users,
  VolumeX,
} from 'lucide-react';
import { GAME_MODES } from '../data/GameModes';
import { computeMutatorMultiplier } from '../data/PerksAndMutators';
import { MAX_PLAYERS_PER_ROOM } from '@bastion/shared';
import { LEVEL_TIERS, WEATHER_CATALOG, WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { LiveRoomState } from '../multiplayer/MultiplayerClient';
import { getRankInfo } from '../storage/LocalCareerDB';
import type { GameModeId, MutatorId, WeatherType, WorldId } from '../types/game';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  bestScore: number;
  credits: number;
  careerXp: number;
  prestigeLevel: number;
  callsign: string;
  serverCallsign: string | null;
  mpLobbyRoom?: LiveRoomState | null;
  worldId: WorldId;
  modeId: GameModeId;
  levelNumber: number;
  mutators: MutatorId[];
  bootCampCompleted: boolean;
  weather: WeatherType;
  gamepadConnected: boolean;
  gamepadName?: string;
  gamepadPermissionBlocked?: boolean;
  touchActive: boolean;
  isFullscreen: boolean;
  isCompactHeight: boolean;
  menuMusicEnabled: boolean;
  muted: boolean;
  onToggleMenuMusic: () => void;
  onToggleFullscreen: () => void;
  onStart: () => void;
  onStartBootCamp: () => void;
  onOpenMissionSetup: () => void;
  onOpenArenaForge: () => void;
  onOpenMultiplayer: () => void;
  onLeaveMultiplayer?: () => void;
  onOpenStore: () => void;
  onOpenCareer: () => void;
  onOpenSettings: () => void;
}

export function TitleScreen({
  bestScore,
  credits,
  careerXp,
  prestigeLevel,
  callsign,
  serverCallsign,
  mpLobbyRoom,
  worldId,
  modeId,
  levelNumber,
  mutators,
  bootCampCompleted,
  weather,
  gamepadConnected,
  gamepadName,
  gamepadPermissionBlocked,
  touchActive,
  isFullscreen,
  isCompactHeight,
  menuMusicEnabled,
  muted,
  onToggleMenuMusic,
  onToggleFullscreen,
  onStart,
  onStartBootCamp,
  onOpenMissionSetup,
  onOpenArenaForge,
  onOpenMultiplayer,
  onLeaveMultiplayer,
  onOpenStore,
  onOpenCareer,
  onOpenSettings,
}: TitleScreenProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStart]);

  const activeWorld = WORLDS_CATALOG.find((w) => w.id === worldId) ?? WORLDS_CATALOG[0];
  const activeMode = GAME_MODES.find((m) => m.id === modeId) ?? GAME_MODES[0];
  const activeWeather = WEATHER_CATALOG.find((w) => w.id === weather) ?? WEATHER_CATALOG[0];
  const activeTier = LEVEL_TIERS.find((t) => t.level === levelNumber) ?? LEVEL_TIERS[0];
  const rankInfo = getRankInfo(careerXp);

  return (
    <div
      className={`fixed inset-0 z-20 flex flex-col justify-between safe-inset-padding pointer-events-none select-none overflow-y-auto ${
        isCompactHeight ? 'p-3 gap-2' : 'p-5 sm:p-6 md:p-10'
      }`}
      style={{
        background:
          'linear-gradient(96deg, rgba(9,11,15,0.88) 0%, rgba(9,11,15,0.48) 44%, rgba(9,11,15,0.06) 100%)',
      }}
      data-testid="title-screen"
      data-gamepad-scope="true"
    >
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] sm:text-xs font-mono tracking-widest uppercase text-zinc-300">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-zinc-950/90 border border-zinc-700/80 text-amber-400 font-semibold">
            {activeWorld.environmentTag}
          </span>
          {gamepadConnected && (
            <span
              className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 bg-zinc-950/90 border border-emerald-500/50 text-emerald-300 font-semibold"
              data-testid="gamepad-badge"
              title={gamepadName || 'Controller Connected'}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              Controller
            </span>
          )}
          {!gamepadConnected && gamepadPermissionBlocked && (
            <span
              className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 bg-amber-950/90 border border-amber-500/60 text-amber-300 font-semibold"
              data-testid="gamepad-blocked-badge"
              title="Gamepad API is blocked by this preview frame. Open the app in a standalone browser tab to use your controller."
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              Open in New Tab for Controller
            </span>
          )}
          {touchActive && (
            <span
              className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 bg-zinc-950/90 border border-sky-500/50 text-sky-300 font-semibold"
              data-testid="touch-ready-badge"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Touch Ready
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-auto">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleMenuMusic}
            data-testid="title-music-btn"
            title={menuMusicEnabled && !muted ? 'Mute Menu Music' : 'Play Menu Music'}
            className={`flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 border font-semibold cursor-pointer transition-colors ${
              menuMusicEnabled && !muted
                ? 'bg-zinc-950/90 hover:bg-zinc-800 border-amber-500/60 text-amber-300'
                : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700/80 text-zinc-400'
            }`}
          >
            {menuMusicEnabled && !muted ? (
              <Music className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
            )}
            <span className="hidden sm:inline">
              {menuMusicEnabled && !muted ? 'Music On' : 'Music Off'}
            </span>
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            data-testid="title-fullscreen-btn"
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen Landscape'}
            className={`flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 border font-semibold cursor-pointer transition-colors ${
              isFullscreen
                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700/80 text-zinc-200'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
          </button>
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-zinc-950/90 border border-zinc-700/80 text-zinc-200">
            {prestigeLevel > 0 ? `P${prestigeLevel} · ` : ''}
            {serverCallsign ?? callsign} · RK {rankInfo.rank}
          </span>
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-zinc-950/90 border border-amber-500/45 text-amber-400 font-bold">
            ${credits.toLocaleString()} CR
          </span>
          {bestScore > 0 && !isCompactHeight && (
            <span className="px-2.5 py-1 bg-zinc-950/90 border border-zinc-700/80 text-zinc-200">
              Best {bestScore.toLocaleString()}
            </span>
          )}
        </div>
      </div>

      {/* Clean Left-Anchored Hero Block (Adapts cleanly to Android landscape 844x390 & desktop 1280x720) */}
      <div
        className={`pointer-events-auto ${
          isCompactHeight ? 'max-w-md space-y-2.5' : 'max-w-lg space-y-5 sm:space-y-6'
        }`}
      >
        <div>
          <h1
            className={`font-display font-bold tracking-tight text-zinc-50 leading-none ${
              isCompactHeight ? 'text-4xl' : 'text-5xl sm:text-6xl md:text-8xl'
            }`}
          >
            BASTION
          </h1>
          {!isCompactHeight && (
            <p className="mt-2.5 text-sm text-zinc-300 max-w-md leading-relaxed">
              {activeWorld.description}
            </p>
          )}
        </div>

        {/* Compact Active Mission Briefing Card */}
        <div
          className={`bg-zinc-950/90 border border-zinc-700/80 ${
            isCompactHeight ? 'p-2.5 space-y-2' : 'p-4 space-y-3'
          }`}
        >
          <div
            className={`flex items-center justify-between border-b border-zinc-800 ${
              isCompactHeight ? 'pb-1.5' : 'pb-2.5'
            }`}
          >
            <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
              Active Deployment
            </span>
            <button
              type="button"
              onClick={onOpenMissionSetup}
              data-testid="open-mission-setup-btn"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-amber-500/60 text-amber-400 font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors"
            >
              <Compass className="w-3.5 h-3.5" />
              Configure Mission
            </button>
          </div>

          <div
            className={`grid grid-cols-2 font-mono ${
              isCompactHeight ? 'gap-x-3 gap-y-1 text-[11px]' : 'gap-x-4 gap-y-2.5 text-xs'
            }`}
          >
            <div>
              <div className="text-[9px] uppercase tracking-widest text-zinc-500">
                Arena ({WORLDS_CATALOG.length})
              </div>
              <div className="text-zinc-100 font-bold truncate">{activeWorld.name}</div>
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-widest text-zinc-500">
                Game Mode ({GAME_MODES.length})
              </div>
              <div className="text-zinc-100 font-bold truncate">{activeMode.name}</div>
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-widest text-zinc-500">
                Weather ({WEATHER_CATALOG.length})
              </div>
              <div className="text-zinc-100 font-bold truncate">{activeWeather.name}</div>
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-widest text-zinc-500">Threat Tier</div>
              <div className="text-amber-400 font-bold truncate">
                Lv {activeTier.level} · {activeTier.label.replace(/^Level \d+\s*·\s*/, '')}
              </div>
            </div>
          </div>

          {!isCompactHeight && (
            <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-300">
              <span className="truncate">{activeTier.briefing}</span>
              <span className="font-mono text-[10px] text-amber-300/90 shrink-0 uppercase">
                {activeTier.arenaAccentLabel}
              </span>
            </div>
          )}

          {mutators.length > 0 && (
            <div className="pt-1.5 border-t border-zinc-800 flex items-center justify-between font-mono text-[10px]">
              <span className="text-amber-300 font-bold uppercase">
                {mutators.length} Mutator{mutators.length > 1 ? 's' : ''} Active
              </span>
              <span className="px-1.5 py-0.5 bg-amber-500 text-zinc-950 font-bold">
                {computeMutatorMultiplier(mutators).toFixed(2)}x CR & XP
              </span>
            </div>
          )}
        </div>

        {/* Clean Action Stack */}
        <div className={isCompactHeight ? 'space-y-1.5' : 'space-y-2.5'}>
          {mpLobbyRoom && (
            <div className="px-3 py-2 bg-sky-950/90 border border-sky-400/70 flex items-center justify-between gap-2 font-mono text-[11px]">
              <div className="truncate text-sky-200">
                LOBBY <span className="text-amber-300 font-bold">{mpLobbyRoom.code}</span> ·{' '}
                {mpLobbyRoom.mode.toUpperCase()} · {mpLobbyRoom.players.length}/
                {MAX_PLAYERS_PER_ROOM}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenMultiplayer}
                  className="px-2 py-1 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold uppercase text-[10px] cursor-pointer"
                >
                  Open Lobby
                </button>
                {onLeaveMultiplayer && (
                  <button
                    type="button"
                    onClick={onLeaveMultiplayer}
                    className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 uppercase text-[10px] cursor-pointer"
                  >
                    Leave
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onStart}
              data-start="true"
              data-testid="play-match-btn"
              className={`flex-1 flex items-center justify-center gap-2.5 px-6 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-2 text-base' : 'py-3.5 text-lg'
              }`}
            >
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              Play Match
            </button>
            <button
              type="button"
              onClick={onStartBootCamp}
              data-testid="boot-camp-btn"
              title="Guided 5-Step Boot Camp Tutorial (+300 CR)"
              className={`flex items-center justify-center gap-1.5 px-3 sm:px-4 bg-zinc-950/92 hover:bg-zinc-800 text-sky-300 border border-sky-500/60 font-mono text-[10px] sm:text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors shrink-0 ${
                isCompactHeight ? 'py-2' : 'py-3.5'
              }`}
            >
              <GraduationCap className="w-4 h-4 shrink-0" />
              <span>Boot Camp{!bootCampCompleted ? ' +$300' : ''}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenStore}
              data-testid="open-store-btn"
              className={`flex items-center justify-center gap-1.5 px-2 bg-zinc-950/92 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 font-mono text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-1.5' : 'py-2.5'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Armory</span>
            </button>
            <button
              type="button"
              onClick={onOpenArenaForge}
              data-testid="open-forge-btn"
              className={`flex items-center justify-center gap-1.5 px-2 bg-zinc-950/92 hover:bg-zinc-800 text-zinc-100 border border-orange-500/60 font-mono text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-1.5' : 'py-2.5'
              }`}
            >
              <Hammer className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span>Forge</span>
            </button>
            <button
              type="button"
              onClick={onOpenMultiplayer}
              data-testid="open-multiplayer-btn"
              className={`flex items-center justify-center gap-1.5 px-2 bg-zinc-950/92 hover:bg-zinc-800 text-zinc-100 border border-sky-500/55 font-mono text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-1.5' : 'py-2.5'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Multi</span>
            </button>
            <button
              type="button"
              onClick={onOpenCareer}
              data-testid="open-career-btn"
              className={`flex items-center justify-center gap-1.5 px-2 bg-zinc-950/92 hover:bg-zinc-800 text-zinc-100 border border-emerald-500/50 font-mono text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-1.5' : 'py-2.5'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">Career</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="open-settings-btn"
              className={`flex items-center justify-center gap-1.5 px-2 bg-zinc-950/92 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 font-mono text-[10px] sm:text-xs uppercase tracking-wider cursor-pointer transition-colors ${
                isCompactHeight ? 'py-1.5' : 'py-2.5'
              }`}
            >
              <Settings className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Control-Hint Line */}
      {!isCompactHeight && (
        <div className="font-mono text-[11px] tracking-wide text-zinc-200 hud-text-shadow">
          {gamepadConnected
            ? '[D-Pad/Stick] Navigate · [A] Select · [Start] Play · [LB+RB] Ultimate · [LT/RT] Aim/Fire · [R3] Zoom'
            : touchActive
              ? 'Left Thumbstick Move/Sprint · Right Drag Aim · Hold+Drag Fire · Tap Ultimate / ADS / Weapon Slots'
              : 'WASD Move · Hold Space Jetpack · [;] Alt-Fire/Akimbo · [,] A-Wall · [.] C4 Breach · [E] Interact · [V] Ult · [B] Armory'}
        </div>
      )}
    </div>
  );
}
