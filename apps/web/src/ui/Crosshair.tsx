interface CrosshairProps {
  spreadPx: number;
  hitMarkerType: 'none' | 'body' | 'head' | 'kill';
  hitMarkerAlpha: number;
  isReloading: boolean;
  reloadProgress: number;
}

export function Crosshair({
  spreadPx,
  hitMarkerType,
  hitMarkerAlpha,
  isReloading,
  reloadProgress,
}: CrosshairProps) {
  const gap = Math.max(4, Math.min(34, spreadPx));
  const hitColor =
    hitMarkerType === 'kill' ? '#ef4444' : hitMarkerType === 'head' ? '#f59e0b' : '#f4f1ea';

  return (
    <div
      className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20"
      aria-hidden="true"
    >
      {/* Dynamic 4-prong tactical reticle */}
      <div className="relative w-0 h-0">
        {/* Center dot */}
        <span
          className="absolute -left-[1.5px] -top-[1.5px] w-[3px] h-[3px] rounded-full bg-amber-400"
          style={{ boxShadow: '0 0 2px rgba(0,0,0,0.95)' }}
        />

        {/* Top prong */}
        <span
          className="absolute -left-[1px] w-[2px] h-[9px] bg-stone-100/95"
          style={{
            transform: `translateY(${-(gap + 9)}px)`,
            boxShadow: '0 0 2px rgba(0,0,0,0.95)',
          }}
        />
        {/* Bottom prong */}
        <span
          className="absolute -left-[1px] w-[2px] h-[9px] bg-stone-100/95"
          style={{
            transform: `translateY(${gap}px)`,
            boxShadow: '0 0 2px rgba(0,0,0,0.95)',
          }}
        />
        {/* Left prong */}
        <span
          className="absolute -top-[1px] h-[2px] w-[9px] bg-stone-100/95"
          style={{
            transform: `translateX(${-(gap + 9)}px)`,
            boxShadow: '0 0 2px rgba(0,0,0,0.95)',
          }}
        />
        {/* Right prong */}
        <span
          className="absolute -top-[1px] h-[2px] w-[9px] bg-stone-100/95"
          style={{
            transform: `translateX(${gap}px)`,
            boxShadow: '0 0 2px rgba(0,0,0,0.95)',
          }}
        />

        {/* Hit Marker X */}
        {hitMarkerAlpha > 0.02 && hitMarkerType !== 'none' && (
          <svg
            width="36"
            height="36"
            viewBox="0 0 36 36"
            className="absolute -left-[18px] -top-[18px]"
            style={{ opacity: hitMarkerAlpha }}
          >
            <g
              stroke={hitColor}
              strokeWidth={hitMarkerType === 'kill' ? 2.6 : 2}
              strokeLinecap="square"
            >
              <line x1="7" y1="7" x2="13" y2="13" />
              <line x1="29" y1="7" x2="23" y2="13" />
              <line x1="7" y1="29" x2="13" y2="23" />
              <line x1="29" y1="29" x2="23" y2="23" />
            </g>
          </svg>
        )}

        {/* Gaze-routed compact reload progress bar beneath reticle */}
        {isReloading && (
          <div className="absolute left-1/2 top-8 -translate-x-1/2 flex flex-col items-center gap-1">
            <div className="w-16 h-1 bg-zinc-950/80 border border-stone-200/20 overflow-hidden">
              <div
                className="h-full bg-amber-400 origin-left"
                style={{ transform: `scaleX(${Math.max(0.02, reloadProgress)})` }}
              />
            </div>
            <span className="font-display text-[10px] tracking-[0.18em] text-amber-300 hud-text-shadow">
              RELOADING
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
