import type { HudSnapshot } from '../../types/game';

interface HudScreenOverlaysProps {
  hud: HudSnapshot;
  onToggleFpvDrone: () => void;
  onSkipKillcam: () => void;
}

export function HudScreenOverlays({
  hud,
  onToggleFpvDrone,
  onSkipKillcam,
}: HudScreenOverlaysProps) {
  return (
    <>
      {/* Green Phosphor Night-Vision Goggles Overlay (Zero backdrop-filter) */}
      {hud.nightVisionEnabled && (
        <div
          className="absolute inset-0"
          data-testid="nvg-overlay"
          style={{
            backgroundImage:
              'radial-gradient(circle at center, rgba(16,185,129,0.16) 20%, rgba(6,78,59,0.44) 72%, rgba(2,18,12,0.88) 100%), repeating-linear-gradient(0deg, rgba(16,185,129,0.08) 0px, rgba(16,185,129,0.08) 1px, transparent 1px, transparent 3px)',
          }}
        />
      )}

      {/* UAV Projected Wallhack Diamonds */}
      {hud.wallhackMarkers.map((m) => (
        <div
          key={m.id}
          style={{ left: `${m.screenX}%`, top: `${m.screenY}%` }}
          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
          data-testid="uav-wallhack-marker"
        >
          <div
            className={`w-3.5 h-3.5 rotate-45 border-2 ${
              m.isBoss ? 'border-amber-300 bg-red-600/60' : 'border-red-400 bg-red-500/25'
            }`}
          />
          <span className="mt-1 px-1 bg-zinc-950/85 font-mono text-[9px] text-red-300 leading-tight">
            {m.isBoss ? `BOSS ${m.distance}m` : `${m.distance}m`}
          </span>
        </div>
      ))}

      {/* 3D Tactical Ping Markers */}
      {(hud.activePings ?? [])
        .filter((p) => p.visible)
        .map((ping) => {
          const pingStyle =
            ping.kind === 'hostile'
              ? 'border-red-400 bg-red-950/90 text-red-200'
              : ping.kind === 'loot'
                ? 'border-amber-400 bg-amber-950/90 text-amber-200'
                : 'border-sky-400 bg-sky-950/90 text-sky-200';
          const dotStyle =
            ping.kind === 'hostile'
              ? 'border-red-400 bg-red-500/40'
              : ping.kind === 'loot'
                ? 'border-amber-400 bg-amber-400/40'
                : 'border-sky-400 bg-sky-400/40';
          return (
            <div
              key={ping.id}
              style={{ left: `${ping.screenX}%`, top: `${ping.screenY}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
              data-testid="hud-ping-marker"
            >
              <div className={`w-4 h-4 rotate-45 border-2 ${dotStyle}`} />
              <span
                className={`mt-1 px-1.5 py-0.5 border font-mono text-[9px] font-bold uppercase whitespace-nowrap ${pingStyle}`}
              >
                {ping.label} · {ping.distance}m
              </span>
            </div>
          );
        })}

      {/* FPV Recon Drone Live Optical Feed Overlay */}
      {hud.fpvDrone?.active && (
        <div
          className="absolute inset-0 pointer-events-none border-4 border-sky-400/25"
          data-testid="hud-fpv-drone-overlay"
        >
          <div className="absolute top-14 left-10 w-8 h-8 border-t-2 border-l-2 border-sky-400/85" />
          <div className="absolute top-14 right-10 w-8 h-8 border-t-2 border-r-2 border-sky-400/85" />
          <div className="absolute bottom-20 left-10 w-8 h-8 border-b-2 border-l-2 border-sky-400/85" />
          <div className="absolute bottom-20 right-10 w-8 h-8 border-b-2 border-r-2 border-sky-400/85" />

          <div className="absolute bottom-14 left-1/2 -translate-x-1/2 px-4 py-2 bg-zinc-950/92 border border-sky-400/80 flex items-center gap-4 font-mono text-[11px] pointer-events-auto">
            <div className="text-sky-300 font-bold uppercase">
              FPV RECON DRONE · ALT {hud.fpvDrone.altitude}m
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400">BAT</span>
              <div className="w-20 h-2 bg-zinc-800 border border-zinc-700">
                <div
                  className={`h-full ${hud.fpvDrone.batteryPct <= 25 ? 'bg-red-500' : 'bg-sky-400'}`}
                  style={{ width: `${hud.fpvDrone.batteryPct}%` }}
                />
              </div>
              <span className="text-sky-200 font-bold">{hud.fpvDrone.batteryPct}%</span>
            </div>
            <div className="text-amber-300 font-bold uppercase">
              TAGGED {hud.fpvDrone.taggedCount}
            </div>
            <button
              type="button"
              onClick={onToggleFpvDrone}
              data-testid="hud-exit-drone-btn"
              className="px-2 py-0.5 bg-sky-500 text-zinc-950 font-bold uppercase cursor-pointer"
            >
              [Y] EXIT CAM
            </button>
          </div>
        </div>
      )}

      {/* Final Killcam Slow-Mo Broadcast Overlay */}
      {hud.finalKillcam?.active && (
        <div className="absolute inset-0 z-30 pointer-events-none" data-testid="hud-final-killcam">
          <div className="absolute top-0 inset-x-0 h-12 bg-zinc-950/95 border-b border-amber-500/60 flex items-center justify-between px-6 font-mono">
            <div className="flex items-center gap-3">
              <span className="px-2 py-0.5 bg-red-600 text-zinc-50 text-[10px] font-bold uppercase tracking-widest">
                FINAL KILLCAM · 0.28x
              </span>
              <span className="text-xs font-bold text-amber-300 uppercase">
                {hud.finalKillcam.attackerName} → {hud.finalKillcam.victimName} (
                {hud.finalKillcam.weaponName}
                {hud.finalKillcam.isHeadshot ? ' · HEADSHOT' : ''})
              </span>
            </div>
            <button
              type="button"
              onClick={onSkipKillcam}
              data-testid="hud-skip-killcam-btn"
              className="pointer-events-auto px-3 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-600 text-zinc-200 text-[11px] uppercase cursor-pointer"
            >
              Skip ({hud.finalKillcam.remainingSec}s)
            </button>
          </div>
          <div className="absolute bottom-0 inset-x-0 h-10 bg-zinc-950/95 border-t border-amber-500/40" />
        </div>
      )}

      {/* Last Stand Downed / Bleedout Overlay */}
      {hud.isDowned && (
        <div
          className="absolute inset-0 pointer-events-none"
          data-testid="hud-downed-overlay"
          style={{
            background: 'radial-gradient(circle, rgba(220,38,38,0) 40%, rgba(185,28,28,0.68) 100%)',
          }}
        >
          <div className="absolute bottom-28 left-1/2 -translate-x-1/2 w-80 px-4 py-3 bg-zinc-950/95 border-2 border-red-500 text-center space-y-1.5">
            <div className="font-display text-lg font-bold uppercase tracking-wider text-red-400">
              LAST STAND · BLEEDOUT {hud.bleedoutSec ?? 0}s
            </div>
            <div className="font-mono text-[10px] uppercase text-zinc-300">
              {(hud.reviveProgress ?? 0) > 0
                ? 'REVIVING OPERATIVE...'
                : (hud.selfReviveKits ?? 0) > 0
                  ? 'HOLD [E] SELF-REVIVE OR WAIT FOR SQUAD'
                  : 'SIDEARM ACTIVE — SQUAD ALLY EN ROUTE TO REVIVE'}
            </div>
            <div className="w-full h-2 bg-zinc-900 border border-zinc-700">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${Math.round((hud.reviveProgress ?? 0) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Red radial hit vignette */}
      {hud.damageFlash > 0.01 && (
        <div
          className="absolute inset-0"
          style={{
            opacity: hud.damageFlash * 0.75,
            background: 'radial-gradient(circle, rgba(220,38,38,0) 48%, rgba(220,38,38,0.58) 100%)',
          }}
        />
      )}

      {/* Directional incoming damage arc around crosshair */}
      {hud.damageDirectionAngle !== null && (
        <div
          className="absolute left-1/2 top-1/2 w-28 h-28 -ml-14 -mt-14"
          style={{ transform: `rotate(${hud.damageDirectionAngle}rad)` }}
        >
          <div className="mx-auto w-8 h-1.5 bg-red-500 shadow-[0_0_10px_#ef4444]" />
        </div>
      )}

      {/* 3D Visual Sound Compass */}
      {hud.soundCues.length > 0 && (
        <div
          className="absolute left-1/2 top-1/2 w-44 h-44 -ml-[88px] -mt-[88px] pointer-events-none"
          data-testid="sound-compass"
        >
          {hud.soundCues.map((cue) => {
            const colorClass =
              cue.kind === 'gunfire'
                ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]'
                : cue.kind === 'grenade'
                  ? 'bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.9)]'
                  : 'bg-amber-300/90 shadow-[0_0_6px_rgba(252,211,77,0.7)]';
            const widthClass =
              cue.kind === 'grenade'
                ? 'w-11 h-1.5'
                : cue.kind === 'gunfire'
                  ? 'w-9 h-1'
                  : 'w-6 h-1';
            return (
              <div
                key={cue.id}
                className="absolute inset-0"
                style={{
                  transform: `rotate(${cue.angleRad}rad)`,
                  opacity: Math.max(0.2, Math.min(1, cue.intensity)),
                }}
              >
                <div className={`mx-auto rounded-full ${widthClass} ${colorClass}`} />
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
