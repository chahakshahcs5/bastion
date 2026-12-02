import type { DebugSnapshot } from '../types/game';

interface DebugOverlayProps {
  debug: DebugSnapshot;
}

export function DebugOverlay({ debug }: DebugOverlayProps) {
  return (
    <div
      className="fixed top-20 left-4 z-30 pointer-events-none select-none bg-zinc-950/92 border border-zinc-700/80 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-200 space-y-0.5"
      data-testid="debug-overlay"
    >
      <div className="flex items-center justify-between gap-4 text-amber-400 font-bold">
        <span>{debug.fps} FPS</span>
        <span>{debug.frameTimeMs} ms</span>
      </div>
      <div>
        DRAW {debug.drawCalls} · TRIS {debug.triangles.toLocaleString()}
      </div>
      <div>
        POS ({debug.posX}, {debug.posY}, {debug.posZ}) · {debug.speed} m/s
      </div>
      <div>
        STANCE {debug.stance} · HOSTILES {debug.activeEnemies}
      </div>
      <div className="text-zinc-400">
        {debug.worldId} · {debug.modeId} · LV {debug.levelNumber}
      </div>
      <div className="text-zinc-500">
        {debug.physicsBackend} · {debug.isSoftwareGl ? 'SW-GL' : 'HW-GPU'}
      </div>
    </div>
  );
}
