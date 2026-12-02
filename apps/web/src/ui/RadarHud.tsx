import { memo } from 'react';
import type { DayCycleHudState, RadarBlip, StormZoneHudState, Vec3Tuple } from '../types/game';
import type { RadarFootprint } from '../world/WorldBuilder';

interface RadarHudProps {
  playerYaw: number;
  playerPos: Vec3Tuple;
  radarBlips: RadarBlip[];
  radarFootprints: RadarFootprint[];
  uavActiveSec: number;
  objectiveBearingRad: number | null;
  stormZone?: StormZoneHudState;
  dayCycle?: DayCycleHudState;
  compact?: boolean;
}

const COMPASS_POINTS = [
  { deg: 0, label: 'N' },
  { deg: 45, label: 'NE' },
  { deg: 90, label: 'E' },
  { deg: 135, label: 'SE' },
  { deg: 180, label: 'S' },
  { deg: 225, label: 'SW' },
  { deg: 270, label: 'W' },
  { deg: 315, label: 'NW' },
] as const;

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function shortestAngleDiffDeg(target: number, current: number): number {
  let d = normalizeDeg(target - current);
  if (d > 180) d -= 360;
  return d;
}

export const RadarHud = memo(function RadarHud({
  playerYaw,
  playerPos,
  radarBlips,
  radarFootprints,
  uavActiveSec,
  objectiveBearingRad,
  stormZone,
  dayCycle,
  compact = false,
}: RadarHudProps) {
  // Heading in degrees: yaw=0 looks toward -Z (North = 0°), turning right (-yaw) increases bearing toward East (90°)
  const headingDeg = normalizeDeg((-playerYaw * 180) / Math.PI);
  const objDeg =
    objectiveBearingRad !== null ? normalizeDeg((-objectiveBearingRad * 180) / Math.PI) : null;
  const objDiff = objDeg !== null ? shortestAngleDiffDeg(objDeg, headingDeg) : null;

  // Radar SVG geometry (128x128 desktop, 84x84 compact mobile landscape)
  const size = compact ? 84 : 128;
  const half = size / 2;
  const scale = half / 32;
  // Rotate world around player so player's forward (-Z rotated by yaw) always points UP (-Y in SVG)
  const cos = Math.cos(playerYaw);
  const sin = Math.sin(playerYaw);

  const toRadar = (wx: number, wz: number): { rx: number; ry: number; clamped: boolean } => {
    const dx = wx - playerPos.x;
    const dz = wz - playerPos.z;
    // Camera forward vector is (-sin(yaw), -cos(yaw)); right vector is (cos(yaw), -sin(yaw))
    const localRight = dx * cos - dz * sin;
    const localFwd = -dx * sin - dz * cos;
    let rx = localRight * scale;
    let ry = -localFwd * scale;
    const dist = Math.hypot(rx, ry);
    const maxR = half - 6;
    let clamped = false;
    if (dist > maxR) {
      rx = (rx / dist) * maxR;
      ry = (ry / dist) * maxR;
      clamped = true;
    }
    return { rx: half + rx, ry: half + ry, clamped };
  };

  return (
    <>
      {/* Top-Center Tactical Heading Compass */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 bg-zinc-950/88 border border-zinc-700/80 px-2 overflow-hidden ${
          compact ? 'top-1.5 w-[136px] py-0.5' : 'top-3 w-[300px] py-1'
        }`}
        data-testid="hud-compass"
      >
        <div className={`relative font-mono text-[10px] ${compact ? 'h-4' : 'h-5'}`}>
          {COMPASS_POINTS.map((pt) => {
            const diff = shortestAngleDiffDeg(pt.deg, headingDeg);
            if (Math.abs(diff) > 78) return null;
            const leftPct = 50 + (diff / 78) * 48;
            const isCardinal = pt.deg % 90 === 0;
            return (
              <span
                key={pt.label}
                style={{ left: `${leftPct}%` }}
                className={`absolute top-0.5 -translate-x-1/2 ${
                  pt.label === 'N'
                    ? 'text-amber-400 font-bold'
                    : isCardinal
                      ? 'text-zinc-200 font-bold'
                      : 'text-zinc-500'
                }`}
              >
                {pt.label}
              </span>
            );
          })}

          {objDiff !== null && Math.abs(objDiff) <= 82 && (
            <div
              style={{ left: `${50 + (objDiff / 78) * 48}%` }}
              className="absolute bottom-0 -translate-x-1/2 w-2 h-2 rotate-45 bg-amber-400 border border-zinc-950"
            />
          )}

          {/* Center tick & numeric heading */}
          <div className="absolute left-1/2 -translate-x-1/2 bottom-0 w-px h-1.5 bg-amber-400" />
        </div>
        <div className="text-center font-mono text-[9px] text-amber-400 font-bold leading-none pt-0.5 border-t border-zinc-800/80">
          {String(Math.round(headingDeg) % 360).padStart(3, '0')}°
        </div>
      </div>

      {/* Top-Left Rotating Player-Centered Tactical Radar */}
      <div
        className={`absolute flex flex-col items-center gap-0.5 ${
          compact ? 'top-2 left-2' : 'top-4 left-4 gap-1'
        }`}
        data-testid="hud-radar"
      >
        <div
          className="relative rounded-full bg-zinc-950/90 border border-zinc-600/85 overflow-hidden shadow-lg"
          style={{ width: size, height: size }}
        >
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <defs>
              <clipPath id="radar-clip">
                <circle cx={half} cy={half} r={half - 2} />
              </clipPath>
            </defs>

            {/* Range Rings & Crosshair */}
            <circle
              cx={half}
              cy={half}
              r={half * 0.35}
              fill="none"
              stroke="#27272a"
              strokeWidth={1}
            />
            <circle
              cx={half}
              cy={half}
              r={half * 0.7}
              fill="none"
              stroke="#27272a"
              strokeWidth={1}
            />
            <line x1={half} y1={4} x2={half} y2={size - 4} stroke="#27272a" strokeWidth={1} />
            <line x1={4} y1={half} x2={size - 4} y2={half} stroke="#27272a" strokeWidth={1} />

            {/* Forward FOV cone */}
            <polygon
              points={`${half},${half} ${half - 26},10 ${half + 26},10`}
              fill={uavActiveSec > 0 ? 'rgba(56,189,248,0.14)' : 'rgba(245,158,11,0.09)'}
            />

            {/* Rotated World Architecture Cover Footprints & Storm Safe-Zone Ring */}
            <g
              clipPath="url(#radar-clip)"
              transform={`translate(${half}, ${half}) rotate(${(playerYaw * 180) / Math.PI}) translate(${-playerPos.x * scale}, ${-playerPos.z * scale})`}
            >
              {radarFootprints.map((fp, idx) => (
                <rect
                  key={idx}
                  x={(fp.x - fp.w * 0.5) * scale}
                  y={(fp.z - fp.d * 0.5) * scale}
                  width={Math.max(2, fp.w * scale)}
                  height={Math.max(2, fp.d * scale)}
                  fill="#3f3f46"
                  fillOpacity={0.75}
                />
              ))}
              {stormZone?.active && (
                <circle
                  cx={0}
                  cy={0}
                  r={Math.max(4, stormZone.radius * scale)}
                  fill="none"
                  stroke={stormZone.inStorm ? '#f43f5e' : '#c084fc'}
                  strokeWidth={2}
                  strokeDasharray="4 2"
                />
              )}
            </g>

            {/* Dynamic Tactical Blips */}
            {radarBlips.map((b, idx) => {
              const p = toRadar(b.x, b.z);
              if (b.kind === 'enemy') {
                return (
                  <circle
                    key={`e_${idx}`}
                    cx={p.rx}
                    cy={p.ry}
                    r={p.clamped ? 2.5 : 3.2}
                    fill="#ef4444"
                    stroke="#09090b"
                    strokeWidth={0.8}
                  />
                );
              }
              if (b.kind === 'boss') {
                return (
                  <polygon
                    key={`b_${idx}`}
                    points={`${p.rx},${p.ry - 5.5} ${p.rx + 5.5},${p.ry} ${p.rx},${p.ry + 5.5} ${p.rx - 5.5},${p.ry}`}
                    fill="#ff2626"
                    stroke="#fef08a"
                    strokeWidth={1}
                  />
                );
              }
              if (b.kind === 'objective') {
                const fill =
                  b.owner === 'player' ? '#22c55e' : b.owner === 'enemy' ? '#ef4444' : '#f59e0b';
                return (
                  <g key={`o_${idx}`}>
                    <rect
                      x={p.rx - 5.5}
                      y={p.ry - 5.5}
                      width={11}
                      height={11}
                      fill={fill}
                      stroke="#09090b"
                      strokeWidth={1}
                    />
                    <text
                      x={p.rx}
                      y={p.ry + 3}
                      textAnchor="middle"
                      fontSize="7"
                      fontWeight="bold"
                      fill="#09090b"
                    >
                      {b.label ?? 'O'}
                    </text>
                  </g>
                );
              }
              if (b.kind === 'turret') {
                return (
                  <polygon
                    key={`t_${idx}`}
                    points={`${p.rx},${p.ry - 4} ${p.rx + 3.8},${p.ry + 3.2} ${p.rx - 3.8},${p.ry + 3.2}`}
                    fill="#38bdf8"
                  />
                );
              }
              if (b.kind === 'claymore') {
                return (
                  <rect
                    key={`c_${idx}`}
                    x={p.rx - 2.5}
                    y={p.ry - 2.5}
                    width={5}
                    height={5}
                    fill="#84cc16"
                  />
                );
              }
              if (b.kind === 'ally' || b.kind === 'remote_player') {
                return (
                  <circle
                    key={`a_${idx}`}
                    cx={p.rx}
                    cy={p.ry}
                    r={3.2}
                    fill="#38bdf8"
                    stroke="#09090b"
                    strokeWidth={0.9}
                  />
                );
              }
              if (b.kind === 'supply_drop' || b.kind === 'loot_crate') {
                return (
                  <rect
                    key={`sd_${idx}`}
                    x={p.rx - 3.5}
                    y={p.ry - 3.5}
                    width={7}
                    height={7}
                    fill="#fbbf24"
                    stroke="#09090b"
                    strokeWidth={0.8}
                  />
                );
              }
              if (b.kind === 'overclock') {
                return (
                  <polygon
                    key={`oc_${idx}`}
                    points={`${p.rx},${p.ry - 4.2} ${p.rx + 4.2},${p.ry} ${p.rx},${p.ry + 4.2} ${p.rx - 4.2},${p.ry}`}
                    fill="#a855f7"
                    stroke="#09090b"
                    strokeWidth={0.8}
                  />
                );
              }
              if (b.kind === 'ping') {
                return (
                  <polygon
                    key={`pg_${idx}`}
                    points={`${p.rx},${p.ry - 4.5} ${p.rx + 4},${p.ry + 3.5} ${p.rx - 4},${p.ry + 3.5}`}
                    fill="#f43f5e"
                    stroke="#fef08a"
                    strokeWidth={0.8}
                  />
                );
              }
              if (b.kind === 'bounty') {
                return (
                  <polygon
                    key={`bn_${idx}`}
                    points={`${p.rx},${p.ry - 4.8} ${p.rx + 4.8},${p.ry} ${p.rx},${p.ry + 4.8} ${p.rx - 4.8},${p.ry}`}
                    fill="#facc15"
                    stroke="#09090b"
                    strokeWidth={0.9}
                  />
                );
              }
              if (b.kind === 'generator') {
                return (
                  <rect
                    key={`gn_${idx}`}
                    x={p.rx - 4}
                    y={p.ry - 4}
                    width={8}
                    height={8}
                    fill="#22d3ee"
                    stroke="#09090b"
                    strokeWidth={0.9}
                  />
                );
              }
              if (b.kind === 'breach_door') {
                return (
                  <rect
                    key={`bd_${idx}`}
                    x={p.rx - 4}
                    y={p.ry - 2.5}
                    width={8}
                    height={5}
                    fill="#fb923c"
                    stroke="#09090b"
                    strokeWidth={0.8}
                  />
                );
              }
              if (b.kind === 'a_wall') {
                return (
                  <rect
                    key={`aw_${idx}`}
                    x={p.rx - 4.5}
                    y={p.ry - 1.5}
                    width={9}
                    height={3}
                    fill="#38bdf8"
                  />
                );
              }
              if (b.kind === 'barrel') {
                return <circle key={`br_${idx}`} cx={p.rx} cy={p.ry} r={2} fill="#f97316" />;
              }
              return <circle key={`p_${idx}`} cx={p.rx} cy={p.ry} r={2} fill="#34d399" />;
            })}

            {/* Player Center Chevron */}
            <polygon
              points={`${half},${half - 5.5} ${half + 4},${half + 4} ${half},${half + 1.8} ${half - 4},${half + 4}`}
              fill="#f59e0b"
              stroke="#09090b"
              strokeWidth={0.8}
            />
          </svg>
        </div>

        <div className="font-mono text-[9px] uppercase tracking-wider px-2 py-0.5 bg-zinc-950/88 border border-zinc-700/80 text-zinc-300 text-center">
          {uavActiveSec > 0 ? (
            <span className="text-sky-400 font-bold">UAV SWEEP · {uavActiveSec}s</span>
          ) : dayCycle ? (
            <span data-testid="hud-day-cycle">
              <span className="text-amber-300 font-bold">{dayCycle.timeLabel}</span>{' '}
              <span className="text-zinc-400">{dayCycle.phaseLabel}</span>
              {!compact && (
                <span className="text-zinc-500">
                  {' '}
                  · {dayCycle.lightsIntact}/{dayCycle.lightsTotal}L
                </span>
              )}
            </span>
          ) : (
            <span>TACTICAL RADAR</span>
          )}
        </div>
      </div>
    </>
  );
});
