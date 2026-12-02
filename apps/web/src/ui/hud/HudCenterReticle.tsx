import type { HudSnapshot } from '../../types/game';

interface HudCenterReticleProps {
  hud: HudSnapshot;
  isOpticalScopeActive: boolean;
  isReflexAdsActive: boolean;
  reflexAdsAlpha: number;
}

export function HudCenterReticle({
  hud,
  isOpticalScopeActive,
  isReflexAdsActive,
  reflexAdsAlpha,
}: HudCenterReticleProps) {
  const spread = hud.crosshairSpread;
  const hitColor =
    hud.hitMarkerType === 'kill' ? '#ef4444' : hud.hitMarkerType === 'head' ? '#f59e0b' : '#f8fafc';

  return (
    <>
      {/* Subtle peripheral focus vignette when zooming without a full scope */}
      {isReflexAdsActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            opacity: reflexAdsAlpha * 0.42,
            background:
              'radial-gradient(circle at center, rgba(0,0,0,0) 56%, rgba(4,7,12,0.72) 100%)',
          }}
        />
      )}

      {/* Dynamic Center Crosshair */}
      {!isOpticalScopeActive && (
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ opacity: Math.max(0.08, 1 - hud.adsFactor * 0.92) }}
        >
          <div
            className="w-1 h-1 rounded-full bg-amber-400"
            style={{ boxShadow: '0 0 2px rgba(0,0,0,0.9)' }}
          />
          <div
            className="absolute left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-zinc-100"
            style={{ bottom: `${spread}px`, boxShadow: '0 0 2px #000' }}
          />
          <div
            className="absolute left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-zinc-100"
            style={{ top: `${spread}px`, boxShadow: '0 0 2px #000' }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-0.5 w-2.5 bg-zinc-100"
            style={{ right: `${spread}px`, boxShadow: '0 0 2px #000' }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-0.5 w-2.5 bg-zinc-100"
            style={{ left: `${spread}px`, boxShadow: '0 0 2px #000' }}
          />
        </div>
      )}

      {/* Precision ADS Reticle for Iron / Red-Dot / Holo / Hybrid 1x */}
      {isReflexAdsActive && (
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ opacity: reflexAdsAlpha }}
          data-testid="ads-reflex-reticle"
        >
          <svg viewBox="0 0 96 96" className="w-20 h-20 sm:w-24 sm:h-24 overflow-visible">
            {(hud.scopeType === 'holo' || hud.scopeType === 'hybrid') && (
              <g fill="none">
                <circle
                  cx="48"
                  cy="48"
                  r="18"
                  stroke="#f59e0b"
                  strokeWidth="1.6"
                  strokeOpacity="0.88"
                />
                <line x1="48" y1="22" x2="48" y2="30" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="48" y1="66" x2="48" y2="74" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="22" y1="48" x2="30" y2="48" stroke="#f59e0b" strokeWidth="1.6" />
                <line x1="66" y1="48" x2="74" y2="48" stroke="#f59e0b" strokeWidth="1.6" />
                <circle cx="48" cy="48" r="2.2" fill="#ef4444" />
              </g>
            )}
            {hud.scopeType === 'reddot' && (
              <g fill="none">
                <path
                  d="M 33 39 L 33 33 L 39 33"
                  stroke="rgba(248,250,252,0.55)"
                  strokeWidth="1.3"
                />
                <path
                  d="M 63 39 L 63 33 L 57 33"
                  stroke="rgba(248,250,252,0.55)"
                  strokeWidth="1.3"
                />
                <path
                  d="M 33 57 L 33 63 L 39 63"
                  stroke="rgba(248,250,252,0.55)"
                  strokeWidth="1.3"
                />
                <path
                  d="M 63 57 L 63 63 L 57 63"
                  stroke="rgba(248,250,252,0.55)"
                  strokeWidth="1.3"
                />
                <circle cx="48" cy="48" r="3.4" fill="rgba(239,68,68,0.28)" />
                <circle cx="48" cy="48" r="2.1" fill="#ef4444" />
              </g>
            )}
            {hud.scopeType === 'iron' && (
              <g fill="none">
                <line x1="34" y1="48" x2="42" y2="48" stroke="#f8fafc" strokeWidth="1.8" />
                <line x1="54" y1="48" x2="62" y2="48" stroke="#f8fafc" strokeWidth="1.8" />
                <line x1="48" y1="54" x2="48" y2="63" stroke="#f8fafc" strokeWidth="1.8" />
                <circle cx="48" cy="48" r="1.9" fill="#f59e0b" />
              </g>
            )}
          </svg>
          <div className="absolute left-full top-1/2 translate-x-1 translate-y-2 px-1.5 py-0.5 bg-zinc-950/75 border border-zinc-700/70 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-300 whitespace-nowrap">
            {hud.zoomFovMult.toFixed(1)}x{' '}
            {hud.scopeType === 'iron' ? 'ADS' : hud.scopeType.toUpperCase()}
          </div>
        </div>
      )}

      {/* Hit Marker X */}
      {hud.hitMarkerAlpha > 0.02 && (
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7"
          style={{ opacity: hud.hitMarkerAlpha }}
        >
          <svg viewBox="0 0 28 28" className="w-full h-full">
            <line x1="5" y1="5" x2="11" y2="11" stroke={hitColor} strokeWidth="2.2" />
            <line x1="23" y1="5" x2="17" y2="11" stroke={hitColor} strokeWidth="2.2" />
            <line x1="5" y1="23" x2="11" y2="17" stroke={hitColor} strokeWidth="2.2" />
            <line x1="23" y1="23" x2="17" y2="17" stroke={hitColor} strokeWidth="2.2" />
          </svg>
        </div>
      )}

      {/* Hydra Homing Missile Lock-On Diamond Reticle */}
      {hud.missileLock?.active && (
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
          data-testid="hud-missile-lock"
        >
          <div
            className={`w-16 h-16 rotate-45 border-2 transition-colors ${
              hud.missileLock.locked
                ? 'border-red-500 bg-red-500/15'
                : hud.missileLock.progress > 0
                  ? 'border-amber-400 bg-amber-400/10'
                  : 'border-zinc-400/60'
            }`}
          />
          <div
            className={`mt-3 px-2 py-0.5 bg-zinc-950/90 border font-mono text-[10px] font-bold uppercase tracking-widest ${
              hud.missileLock.locked
                ? 'border-red-500 text-red-400'
                : hud.missileLock.progress > 0
                  ? 'border-amber-400 text-amber-300'
                  : 'border-zinc-700 text-zinc-400'
            }`}
          >
            {hud.missileLock.locked
              ? `LOCKED: ${hud.missileLock.targetLabel || 'TARGET'}`
              : hud.missileLock.progress > 0
                ? `LOCKING ${Math.round(hud.missileLock.progress * 100)}%`
                : 'AIM TO ACQUIRE LOCK'}
          </div>
        </div>
      )}

      {/* Helios Thermal Plasma Beam Heat Gauge */}
      {hud.beamHeat?.active && (
        <div
          className="absolute left-1/2 top-1/2 translate-y-11 -translate-x-1/2 flex flex-col items-center gap-0.5 pointer-events-none"
          data-testid="hud-beam-heat"
        >
          <div
            className={`font-mono text-[9px] font-bold uppercase tracking-widest ${
              hud.beamHeat.overheated ? 'text-red-400' : 'text-cyan-300'
            }`}
          >
            {hud.beamHeat.overheated
              ? 'THERMAL OVERHEAT — VENTING'
              : `PLASMA CORE ${hud.beamHeat.heatPct}%`}
          </div>
          <div className="w-28 h-1.5 bg-zinc-900 border border-zinc-700">
            <div
              className={hud.beamHeat.overheated ? 'h-full bg-red-500' : 'h-full bg-cyan-400'}
              style={{ width: `${Math.min(100, Math.max(0, hud.beamHeat.heatPct))}%` }}
            />
          </div>
        </div>
      )}

      {/* Reload or Armor Plating progress bar under crosshair */}
      {(hud.isReloading || (hud.platingProgress ?? 0) > 0) && (
        <div className="absolute left-1/2 top-1/2 translate-y-10 -translate-x-1/2 flex flex-col items-center gap-1">
          <div
            className={`font-mono text-[10px] uppercase tracking-widest ${
              (hud.platingProgress ?? 0) > 0 ? 'text-sky-300 font-bold' : 'text-amber-400'
            }`}
          >
            {(hud.platingProgress ?? 0) > 0 ? 'Inserting Armor Plate' : 'Reloading'}
          </div>
          <div className="w-24 h-1 bg-zinc-900 border border-zinc-700">
            <div
              className={`h-full ${(hud.platingProgress ?? 0) > 0 ? 'bg-sky-400' : 'bg-amber-400'}`}
              style={{
                width: `${Math.round(
                  ((hud.platingProgress ?? 0) > 0
                    ? (hud.platingProgress ?? 0)
                    : hud.reloadProgress) * 100,
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Tactical Peek / Auto-Fire Status Indicator */}
      {(Math.abs(hud.leanAmount) > 0.25 || hud.autoFireLocked) && !hud.isReloading && (
        <div className="absolute left-1/2 top-1/2 translate-y-8 -translate-x-1/2 flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-widest">
          {Math.abs(hud.leanAmount) > 0.25 && (
            <span
              className="px-1.5 py-0.5 bg-zinc-950/85 border border-amber-500/60 text-amber-300"
              data-testid="hud-lean-indicator"
            >
              {hud.leanAmount < 0 ? '↖ PEEK L' : 'PEEK R ↗'}
            </span>
          )}
          {hud.autoFireLocked && (
            <span
              className="px-1.5 py-0.5 bg-red-950/90 border border-red-400/75 text-red-300"
              data-testid="hud-autofire-indicator"
            >
              AUTO LOCK
            </span>
          )}
        </div>
      )}

      {/* Contextual Interaction / Rear Takedown Prompt */}
      {hud.interactionPrompt &&
        !(hud.objective.kind === 'defusal' && hud.objective.inDefuseZone) && (
          <div
            className={`absolute left-1/2 top-1/2 translate-y-16 -translate-x-1/2 px-3.5 py-1.5 border font-mono text-[11px] font-bold uppercase tracking-wider text-center whitespace-nowrap ${
              hud.stealth?.takedownTargetAvailable
                ? 'bg-emerald-950/92 border-emerald-400 text-emerald-200'
                : 'bg-zinc-950/92 border-amber-400/80 text-amber-200'
            }`}
            data-testid="hud-interaction-prompt"
          >
            {hud.interactionPrompt}
          </div>
        )}

      {/* Bomb Defusal Channel Prompt */}
      {hud.objective.kind === 'defusal' &&
        !hud.objective.bombDefused &&
        hud.objective.inDefuseZone && (
          <div
            className="absolute left-1/2 top-1/2 translate-y-16 -translate-x-1/2 w-56 px-3 py-2 bg-zinc-950/92 border border-sky-400/80 text-center"
            data-testid="defuse-prompt"
          >
            <div className="font-mono text-[11px] font-bold uppercase text-sky-300">
              {hud.objective.defuseProgress > 0 ? 'DEFUSING C4...' : 'HOLD [E] TO DEFUSE C4'}
            </div>
            <div className="w-full h-2 bg-zinc-900 border border-zinc-700 mt-1.5">
              <div
                className="h-full bg-sky-400"
                style={{ width: `${Math.round(hud.objective.defuseProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

      {/* Active Pilotable Vehicle Hull & Speed Bar / Mounted Minigun Heat Gauge */}
      {hud.vehicle?.active && (
        <div
          className="absolute bottom-24 left-1/2 -translate-x-1/2 w-72 px-3.5 py-2 bg-zinc-950/92 border border-sky-400/80 space-y-1"
          data-testid="hud-vehicle-bar"
        >
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase">
            <span className="text-sky-300">{hud.vehicle.name}</span>
            <span className="text-amber-300">{hud.vehicle.speedKmh} KM/H</span>
          </div>
          <div className="w-full h-2 bg-zinc-900 border border-zinc-700">
            <div
              className="h-full bg-sky-400"
              style={{
                width: `${Math.round((hud.vehicle.hullHp / Math.max(1, hud.vehicle.maxHullHp)) * 100)}%`,
              }}
            />
          </div>
          <div className="flex justify-between font-mono text-[9px] text-zinc-400 uppercase">
            <span>
              HULL {hud.vehicle.hullHp}/{hud.vehicle.maxHullHp}
            </span>
            <span>WASD DRIVE · LMB CANNON · [E] EXIT</span>
          </div>
        </div>
      )}

      {hud.mountedTurret?.active && (
        <div
          className="absolute bottom-24 left-1/2 -translate-x-1/2 w-64 px-3.5 py-2 bg-zinc-950/92 border border-amber-400/80 space-y-1"
          data-testid="hud-turret-bar"
        >
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase">
            <span className={hud.mountedTurret.overheated ? 'text-red-400' : 'text-amber-300'}>
              {hud.mountedTurret.overheated ? 'MINIGUN OVERHEATED' : 'HEAVY MINIGUN NEST'}
            </span>
            <span className="text-zinc-300">{Math.round(hud.mountedTurret.heat * 100)}%</span>
          </div>
          <div className="w-full h-2 bg-zinc-900 border border-zinc-700">
            <div
              className={hud.mountedTurret.overheated ? 'h-full bg-red-500' : 'h-full bg-amber-400'}
              style={{ width: `${Math.round(hud.mountedTurret.heat * 100)}%` }}
            />
          </div>
        </div>
      )}
    </>
  );
}
