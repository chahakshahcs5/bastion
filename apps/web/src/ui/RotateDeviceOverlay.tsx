import { Maximize2, RotateCw } from 'lucide-react';

interface RotateDeviceOverlayProps {
  onEnterFullscreenLandscape: () => void;
  onDismiss: () => void;
}

export function RotateDeviceOverlay({
  onEnterFullscreenLandscape,
  onDismiss,
}: RotateDeviceOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-6 bg-zinc-950/96 text-zinc-100 select-none"
      data-testid="rotate-device-overlay"
    >
      <div className="w-full max-w-sm border border-zinc-700 bg-zinc-900/95 p-6 text-center space-y-5">
        <div className="mx-auto w-16 h-16 border-2 border-amber-500/80 bg-zinc-950 flex items-center justify-center">
          <RotateCw className="w-8 h-8 text-amber-400" />
        </div>

        <div className="space-y-1.5">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wider text-zinc-50">
            Rotate to Landscape
          </h2>
          <p className="font-mono text-xs text-zinc-400 leading-relaxed">
            BASTION plays best in fullscreen horizontal landscape mode for dual-thumb aiming,
            tactical radar, and full HUD visibility.
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={onEnterFullscreenLandscape}
            data-testid="rotate-fullscreen-btn"
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display text-sm font-bold uppercase tracking-wider cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            Enter Fullscreen Landscape
          </button>

          <button
            type="button"
            onClick={onDismiss}
            data-testid="rotate-dismiss-btn"
            className="w-full py-2.5 px-4 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono text-xs uppercase tracking-wider cursor-pointer"
          >
            Continue in Portrait
          </button>
        </div>
      </div>
    </div>
  );
}
