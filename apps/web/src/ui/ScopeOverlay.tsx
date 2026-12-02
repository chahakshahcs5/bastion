import type { ScopeType } from '../types/game';
import { isFullOpticalScope } from '../utils/PreviewAndAdsMath';

interface ScopeOverlayProps {
  scopeType: ScopeType;
  adsFactor: number;
  zoomFovMult: number;
  zoomLevels: number[];
  activeZoomIndex: number;
  scopeRangeMeters: number | null;
  gamepadConnected?: boolean;
}

/**
 * Full-screen procedural SVG optical scope reticle rendered cleanly when
 * aiming down sights with ACOG, DMR, Sniper, Hybrid (magnified step), or Thermal FLIR optics.
 * Displays multi-stage variable zoom magnification pills and live laser rangefinder.
 */
export function ScopeOverlay({
  scopeType,
  adsFactor,
  zoomFovMult,
  zoomLevels,
  activeZoomIndex,
  scopeRangeMeters,
  gamepadConnected = false,
}: ScopeOverlayProps) {
  const isOptical = isFullOpticalScope(scopeType, activeZoomIndex);
  if (!isOptical || adsFactor <= 0.72) return null;

  const opacity = Math.min(1, (adsFactor - 0.72) / 0.22);
  const lensRadius =
    scopeType === 'sniper' ? 272 : scopeType === 'thermal' ? 282 : scopeType === 'dmr' ? 294 : 312;

  const isThermal = scopeType === 'thermal';
  const accentStroke = isThermal ? '#34d399' : '#f59e0b';
  const hasMultiZoom = zoomLevels.length > 1;

  return (
    <div
      className="fixed inset-0 pointer-events-none select-none z-20 flex items-center justify-center"
      style={{ opacity }}
      data-testid="scope-overlay"
    >
      {/* Thermal FLIR infrared tint layer (zero backdrop-filter) */}
      {isThermal && (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(circle at center, rgba(16,185,129,0.16) 15%, rgba(6,78,59,0.36) 55%, rgba(2,12,10,0.90) 80%), repeating-linear-gradient(0deg, rgba(52,211,153,0.07) 0px, rgba(52,211,153,0.07) 1px, transparent 1px, transparent 4px)',
          }}
        />
      )}

      <svg
        viewBox="0 0 1280 720"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full relative"
      >
        <defs>
          <mask id="scope-lens-mask">
            <rect width="1280" height="720" fill="white" />
            <circle cx="640" cy="360" r={lensRadius} fill="black" />
          </mask>
        </defs>

        {/* Outer matte scope housing */}
        <rect
          width="1280"
          height="720"
          fill="#06080b"
          fillOpacity={scopeType === 'acog' || scopeType === 'hybrid' ? 0.85 : 0.97}
          mask="url(#scope-lens-mask)"
        />

        {/* Scope ring rim */}
        <circle
          cx="640"
          cy="360"
          r={lensRadius}
          fill="none"
          stroke={isThermal ? '#0f2922' : '#181c22'}
          strokeWidth="10"
        />

        {/* Subtle inner optical ring */}
        <circle
          cx="640"
          cy="360"
          r={lensRadius - 6}
          fill="none"
          stroke={isThermal ? 'rgba(52,211,153,0.38)' : 'rgba(255,255,255,0.14)'}
          strokeWidth="1.5"
        />

        {scopeType === 'acog' && (
          <g stroke="#f59e0b" strokeWidth="2" fill="none">
            <path d="M 632 366 L 640 356 L 648 366" strokeWidth="2.4" />
            <line
              x1="640"
              y1="370"
              x2="640"
              y2="470"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.5"
            />
            <line
              x1="628"
              y1="392"
              x2="652"
              y2="392"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.5"
            />
            <line
              x1="631"
              y1="418"
              x2="649"
              y2="418"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.5"
            />
            <line
              x1="634"
              y1="444"
              x2="646"
              y2="444"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.5"
            />
            <line
              x1="420"
              y1="360"
              x2="600"
              y2="360"
              stroke="rgba(255,255,255,0.5)"
              strokeWidth="1.5"
            />
            <line
              x1="680"
              y1="360"
              x2="860"
              y2="360"
              stroke="rgba(255,255,255,0.5)"
              strokeWidth="1.5"
            />
          </g>
        )}

        {scopeType === 'hybrid' && (
          <g fill="none">
            {/* Hybrid Dual-Ring Holographic + Magnifier Reticle */}
            <circle cx="640" cy="360" r="34" stroke="#f59e0b" strokeWidth="2" opacity="0.85" />
            <line x1="640" y1="312" x2="640" y2="334" stroke="#f59e0b" strokeWidth="2" />
            <line x1="640" y1="386" x2="640" y2="408" stroke="#f59e0b" strokeWidth="2" />
            <line x1="592" y1="360" x2="614" y2="360" stroke="#f59e0b" strokeWidth="2" />
            <line x1="666" y1="360" x2="688" y2="360" stroke="#f59e0b" strokeWidth="2" />
            <line
              x1="400"
              y1="360"
              x2="575"
              y2="360"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1.5"
            />
            <line
              x1="705"
              y1="360"
              x2="880"
              y2="360"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1.5"
            />
            <circle cx="640" cy="360" r="3" fill="#ef4444" />
          </g>
        )}

        {scopeType === 'thermal' && (
          <g fill="none">
            {/* FLIR Thermal Target Acquisition Reticle */}
            <path d="M 555 280 L 555 262 L 573 262" stroke="#34d399" strokeWidth="2.2" />
            <path d="M 725 280 L 725 262 L 707 262" stroke="#34d399" strokeWidth="2.2" />
            <path d="M 555 440 L 555 458 L 573 458" stroke="#34d399" strokeWidth="2.2" />
            <path d="M 725 440 L 725 458 L 707 458" stroke="#34d399" strokeWidth="2.2" />
            <line
              x1="415"
              y1="360"
              x2="612"
              y2="360"
              stroke="rgba(52,211,153,0.75)"
              strokeWidth="1.6"
            />
            <line
              x1="668"
              y1="360"
              x2="865"
              y2="360"
              stroke="rgba(52,211,153,0.75)"
              strokeWidth="1.6"
            />
            <line
              x1="640"
              y1="150"
              x2="640"
              y2="332"
              stroke="rgba(52,211,153,0.75)"
              strokeWidth="1.6"
            />
            <line
              x1="640"
              y1="388"
              x2="640"
              y2="570"
              stroke="rgba(52,211,153,0.75)"
              strokeWidth="1.6"
            />
            <rect x="626" y="346" width="28" height="28" stroke="#f59e0b" strokeWidth="1.5" />
            <circle cx="640" cy="360" r="2.6" fill="#f59e0b" />
            <text
              x="408"
              y="148"
              fill="#34d399"
              fontSize="12"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              letterSpacing="2"
            >
              FLIR IR · WHITE-HOT
            </text>
          </g>
        )}

        {scopeType === 'dmr' && (
          <g>
            <line x1="345" y1="360" x2="622" y2="360" stroke="rgba(18,22,28,0.9)" strokeWidth="2" />
            <line x1="658" y1="360" x2="935" y2="360" stroke="rgba(18,22,28,0.9)" strokeWidth="2" />
            <line x1="640" y1="65" x2="640" y2="342" stroke="rgba(18,22,28,0.9)" strokeWidth="2" />
            <line x1="640" y1="378" x2="640" y2="655" stroke="rgba(18,22,28,0.9)" strokeWidth="2" />
            <circle
              cx="640"
              cy="360"
              r="18"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="1.5"
              opacity="0.85"
            />
            <circle cx="640" cy="360" r="2.8" fill="#38bdf8" />
            {[-90, -60, -30, 30, 60, 90].map((off) => (
              <line
                key={`dh-${off}`}
                x1={640 + off}
                y1="354"
                x2={640 + off}
                y2="366"
                stroke="rgba(18,22,28,0.85)"
                strokeWidth="1.5"
              />
            ))}
          </g>
        )}

        {scopeType === 'sniper' && (
          <g>
            <line x1="365" y1="360" x2="540" y2="360" stroke="#0c0f14" strokeWidth="4" />
            <line x1="740" y1="360" x2="915" y2="360" stroke="#0c0f14" strokeWidth="4" />
            <line x1="640" y1="85" x2="640" y2="260" stroke="#0c0f14" strokeWidth="4" />
            <line x1="640" y1="460" x2="640" y2="635" stroke="#0c0f14" strokeWidth="4" />
            <line
              x1="540"
              y1="360"
              x2="740"
              y2="360"
              stroke="rgba(15,18,24,0.88)"
              strokeWidth="1.4"
            />
            <line
              x1="640"
              y1="260"
              x2="640"
              y2="460"
              stroke="rgba(15,18,24,0.88)"
              strokeWidth="1.4"
            />
            {[-72, -48, -24, 24, 48, 72].map((off) => (
              <g key={`md-${off}`}>
                <circle cx={640 + off} cy="360" r="2.2" fill="#0f1218" />
                <circle cx={640} cy={360 + off} r="2.2" fill="#0f1218" />
              </g>
            ))}
            <circle cx="640" cy="360" r="3" fill="#ef4444" />
          </g>
        )}

        {/* Laser Rangefinder Readout (Bottom-Left of Lens) */}
        <text
          x="335"
          y="605"
          fill={accentStroke}
          fontSize="13"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
          letterSpacing="1.5"
        >
          RNG {scopeRangeMeters !== null ? `${scopeRangeMeters.toFixed(1)}M` : '---'}
        </text>

        {/* Active Magnification Readout (Bottom-Right of Lens) */}
        <text
          x="862"
          y="605"
          fill={accentStroke}
          fontSize="14"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="700"
          letterSpacing="1.8"
        >
          {zoomFovMult.toFixed(1)}X {scopeType.toUpperCase()}
        </text>
      </svg>

      {/* Multi-Stage Zoom Step Indicator + Cycle Prompt */}
      {hasMultiZoom && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 font-mono">
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-950/90 border border-zinc-700">
            {zoomLevels.map((z, idx) => (
              <span
                key={idx}
                className={`px-2 py-0.5 text-[11px] font-bold ${
                  idx === activeZoomIndex
                    ? isThermal
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400'
                }`}
              >
                {z.toFixed(1)}x
              </span>
            ))}
          </div>
          <span className="text-[10px] uppercase tracking-wider text-zinc-400">
            {gamepadConnected ? '[R3 / D-Pad Up] Cycle Zoom' : '[Scroll / Q] Cycle Zoom'}
          </span>
        </div>
      )}
    </div>
  );
}
