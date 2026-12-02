import {
  Activity,
  AlertTriangle,
  Eye,
  Flashlight,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  ShoppingBag,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HudSnapshot } from '../../types/game';

interface HudTopBannersProps {
  hud: HudSnapshot;
  muted: boolean;
  showDebugFps: boolean;
  touchActive: boolean;
  compactHud: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onToggleCameraMode: () => void;
  onToggleNightVision: () => void;
  onToggleFlashlight: () => void;
  onOpenStore: () => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
  onPause: () => void;
}

export function HudTopBanners({
  hud,
  muted,
  showDebugFps,
  touchActive,
  compactHud,
  isFullscreen,
  onToggleFullscreen,
  onToggleCameraMode,
  onToggleNightVision,
  onToggleFlashlight,
  onOpenStore,
  onToggleMute,
  onToggleDebug,
  onPause,
}: HudTopBannersProps) {
  return (
    <>
      {/* Top-Center (Below Compass): Raid Banner + Hazard Banner + Boss Bar + Transient Notices */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 ${
          compactHud ? 'top-[42px]' : 'top-[56px]'
        }`}
      >
        {hud.bossRaid?.active && (
          <div
            className="px-3.5 py-1.5 bg-zinc-950/94 border border-rose-500/80 font-mono text-center shadow-lg"
            data-testid="hud-boss-raid-banner"
          >
            <div className="text-[10px] font-bold uppercase tracking-widest text-rose-400">
              {hud.bossRaid.phaseTitle}
            </div>
            <div className="text-[11px] text-zinc-200">{hud.bossRaid.objectiveText}</div>
          </div>
        )}

        {hud.hazard && hud.hazard.phase !== 'idle' && (
          <div
            className="flex items-center gap-2 px-3.5 py-1 bg-zinc-950/94 border font-mono text-[11px] font-bold uppercase tracking-wider shadow-lg"
            style={{ borderColor: hud.hazard.accentHex, color: hud.hazard.accentHex }}
            data-testid="hud-hazard-banner"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{hud.hazard.bannerText}</span>
            <span className="text-zinc-200">({hud.hazard.remainingSec}s)</span>
          </div>
        )}

        {hud.boss.active && (
          <div
            className="w-[275px] sm:w-[360px] px-3 py-1.5 sm:py-2 bg-zinc-950/94 border border-red-500/85 shadow-lg space-y-1.5"
            data-testid="boss-health-bar"
          >
            <div className="flex items-center justify-between font-mono text-[10px] sm:text-[11px] uppercase">
              <span className="text-red-400 font-bold truncate">
                {hud.boss.name} · P{hud.boss.phase}
              </span>
              <span className="text-zinc-200 font-bold shrink-0">
                {hud.boss.hp} / {hud.boss.maxHp}
              </span>
            </div>
            <div className="w-full h-2 sm:h-2.5 bg-zinc-900 border border-zinc-800 overflow-hidden">
              <div
                className={hud.boss.phase === 2 ? 'h-full bg-red-500' : 'h-full bg-amber-500'}
                style={{
                  width: `${Math.max(0, Math.min(100, (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100))}%`,
                }}
              />
            </div>
            {hud.boss.armorPlates && hud.boss.armorPlates.length > 0 && (
              <div className="grid grid-cols-3 gap-1 pt-0.5" data-testid="boss-armor-plates">
                {hud.boss.armorPlates.map((pl) => (
                  <div
                    key={pl.id}
                    className={`px-1.5 py-0.5 border font-mono text-[8px] uppercase text-center truncate ${
                      pl.destroyed
                        ? 'bg-zinc-900/70 border-zinc-800 text-zinc-600 line-through'
                        : 'bg-amber-950/80 border-amber-500/70 text-amber-300 font-bold'
                    }`}
                  >
                    {pl.label.split(' ')[0]}{' '}
                    {pl.destroyed
                      ? 'BROKEN'
                      : `${Math.round((pl.hp / Math.max(1, pl.maxHp)) * 100)}%`}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {hud.pickupNotice && (
          <div className="px-3 py-1 bg-zinc-950/92 border border-amber-500/70 font-mono text-[11px] sm:text-xs font-bold uppercase tracking-wider text-amber-300">
            {hud.pickupNotice}
          </div>
        )}
        {hud.killFeedText && (
          <div className="px-3 py-1 bg-zinc-950/88 border border-zinc-700 font-mono text-[10px] sm:text-[11px] text-zinc-200">
            {hud.killFeedText}
          </div>
        )}
        {!hud.isPointerLocked && !hud.gamepadConnected && !touchActive && (
          <div className="px-3 py-1 bg-zinc-950/85 border border-zinc-700 font-mono text-[11px] text-zinc-300">
            Click viewport to lock mouse aim
          </div>
        )}
        {hud.ammoInMag === 0 && hud.reserveAmmo === 0 && !hud.autoBuyAmmo && !touchActive && (
          <div
            className="px-3 py-1 bg-amber-950/92 border border-amber-500/80 font-mono text-[11px] font-bold text-amber-300 uppercase"
            data-testid="buy-ammo-prompt"
          >
            {hud.gamepadConnected
              ? `Empty · Press [D-Pad Down] to Buy Ammo ($${hud.ammoPackPrice} CR)`
              : `Empty · Press [U] to Buy Ammo ($${hud.ammoPackPrice} CR)`}
          </div>
        )}
      </div>

      {/* Top-Right: Tactical Utility Buttons */}
      <div
        className={`absolute z-20 flex items-center gap-1 sm:gap-1.5 pointer-events-auto ${
          compactHud ? 'top-2 right-2' : 'top-4 right-4'
        }`}
        data-ui-interactive="true"
      >
        <button
          type="button"
          onClick={onToggleNightVision}
          title="Night-Vision Goggles (N)"
          data-testid="hud-nvg-btn"
          className={`flex items-center gap-1 p-1.5 sm:px-2 sm:py-1.5 border font-mono text-[11px] sm:text-xs uppercase cursor-pointer ${
            hud.nightVisionEnabled
              ? 'bg-emerald-500 text-zinc-950 border-emerald-300 font-bold'
              : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
          }`}
        >
          <Moon className="w-3.5 h-3.5" />
          <span className={compactHud ? 'hidden lg:inline' : ''}>NVG [N]</span>
        </button>
        <button
          type="button"
          onClick={onToggleFlashlight}
          title="Tactical Flashlight (L)"
          data-testid="hud-light-btn"
          className={`p-1.5 sm:p-2 border cursor-pointer ${
            hud.flashlightEnabled
              ? 'bg-amber-500 text-zinc-950 border-amber-400'
              : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
          }`}
        >
          <Flashlight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleCameraMode}
          title="Toggle First / Third Person (\)"
          data-testid="hud-tps-toggle"
          className="flex items-center gap-1 px-1.5 sm:px-2 py-1.5 bg-zinc-950/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 font-mono text-[11px] sm:text-xs uppercase cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-amber-400" />
          <span>{hud.cameraMode.toUpperCase()}</span>
        </button>
        <button
          type="button"
          onClick={onOpenStore}
          title="Open Tactical Armory Store (B)"
          data-testid="hud-store-btn"
          className="flex items-center gap-1 p-1.5 sm:px-2 sm:py-1.5 bg-zinc-950/90 hover:bg-zinc-800 border border-amber-500/60 text-amber-400 font-mono text-[11px] sm:text-xs uppercase cursor-pointer"
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span className={compactHud ? 'hidden lg:inline' : ''}>Store</span>
        </button>
        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen Landscape'}
          data-testid="hud-fullscreen-btn"
          className={`p-1.5 sm:p-2 border cursor-pointer ${
            isFullscreen
              ? 'bg-amber-500 text-zinc-950 border-amber-400'
              : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
          }`}
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          title="Mute / Unmute (M)"
          className="p-1.5 sm:p-2 bg-zinc-950/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
        >
          {muted ? (
            <VolumeX className="w-3.5 h-3.5 text-red-400" />
          ) : (
            <Volume2 className="w-3.5 h-3.5" />
          )}
        </button>
        {!compactHud && (
          <button
            type="button"
            onClick={onToggleDebug}
            title="Toggle Performance Overlay (F3)"
            className={`p-2 border cursor-pointer ${
              showDebugFps
                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                : 'bg-zinc-950/90 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
            }`}
          >
            <Activity className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onPause}
          title="Pause Match (P)"
          data-testid="hud-pause-btn"
          className="p-1.5 sm:p-2 bg-zinc-950/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active Dynamic In-Match Bounty Contract Card */}
      {hud.bounty?.active && !compactHud && (
        <div
          className="absolute top-16 right-4 w-60 px-3 py-2 bg-zinc-950/92 border border-amber-400/75 font-mono space-y-1"
          data-testid="hud-bounty-card"
        >
          <div className="flex items-center justify-between text-[9px] uppercase tracking-widest">
            <span className="text-amber-400 font-bold">BOUNTY CONTRACT</span>
            <span className="text-zinc-200 font-bold">{hud.bounty.remainingSec}s</span>
          </div>
          <div className="text-[11px] font-bold text-zinc-100 leading-snug">{hud.bounty.title}</div>
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>{hud.bounty.distanceMeters}m AWAY</span>
            <span className="text-emerald-400 font-bold">+${hud.bounty.rewardCredits} CR</span>
          </div>
        </div>
      )}
    </>
  );
}
