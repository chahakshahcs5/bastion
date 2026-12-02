import type { CameraMode } from '../types/game';
import type { HudSnapshot } from '../types/hud';

interface PauseModalProps {
  cameraMode: CameraMode;
  isFullscreen: boolean;
  mpRoom?: HudSnapshot['mpRoom'];
  onToggleFullscreen: () => void;
  onOpenLayoutEditor: () => void;
  onResume: () => void;
  onOpenStore: () => void;
  onToggleCameraMode: () => void;
  onOpenSettings: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
}

export function PauseModal({
  cameraMode,
  isFullscreen,
  mpRoom,
  onToggleFullscreen,
  onOpenLayoutEditor,
  onResume,
  onOpenStore,
  onToggleCameraMode,
  onOpenSettings,
  onRestart,
  onMainMenu,
}: PauseModalProps) {
  const inMp = Boolean(mpRoom?.roomCode);
  const canRestart = !inMp || Boolean(mpRoom?.isHost);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4 bg-black/72 modal-backdrop"
      data-testid="pause-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-sm max-h-[92dvh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl modal-panel">
        <div className="px-5 py-4 border-b border-zinc-800 bg-zinc-900 shrink-0 modal-compact-header">
          <h2 className="font-display text-xl lg:text-2xl font-bold uppercase tracking-wider text-zinc-100 leading-none">
            Paused
          </h2>
          {inMp && mpRoom ? (
            <p className="font-mono text-[10px] text-sky-300 mt-1 uppercase">
              Live {mpRoom.mode.toUpperCase()} Room {mpRoom.roomCode} · {mpRoom.playerCount}P (match continues live)
            </p>
          ) : (
            <p className="font-mono text-[11px] text-zinc-400 mt-1 modal-hide-short">
              Press P, Esc, Start, or tap Resume to continue
            </p>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 modal-scroll-area modal-compact-body">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 font-mono text-xs uppercase tracking-wider max-w-2xl mx-auto">
            <button
              type="button"
              onClick={onResume}
              className="w-full py-2.5 sm:col-span-2 lg:col-span-1 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold cursor-pointer"
            >
              Resume Match
            </button>
            <button
              type="button"
              onClick={onOpenStore}
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-amber-400 border border-amber-500/50 cursor-pointer"
            >
              Tactical Armory [B]
            </button>
            <button
              type="button"
              onClick={onToggleCameraMode}
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 cursor-pointer"
            >
              Camera: {cameraMode === 'fps' ? 'First-Person (FPS)' : 'Third-Person (TPS)'} [V]
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              data-testid="pause-fullscreen-btn"
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border border-zinc-700 cursor-pointer"
            >
              {isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen Landscape'}
            </button>
            <button
              type="button"
              onClick={onOpenLayoutEditor}
              data-testid="pause-layout-editor-btn"
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-sky-300 border border-sky-500/50 cursor-pointer"
            >
              Customize Controls Layout
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 cursor-pointer"
            >
              Settings
            </button>
            <button
              type="button"
              disabled={!canRestart}
              onClick={onRestart}
              className={`w-full py-2.5 border font-bold ${
                canRestart
                  ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700 cursor-pointer'
                  : 'bg-zinc-950 text-zinc-600 border-zinc-800 cursor-not-allowed'
              }`}
            >
              {inMp ? (canRestart ? 'Restart Room Match' : 'Host Only: Restart') : 'Restart Match'}
            </button>
            <button
              type="button"
              onClick={onMainMenu}
              className="w-full py-2.5 sm:col-span-2 lg:col-span-1 bg-zinc-950 hover:bg-zinc-900 text-zinc-400 border border-zinc-800 cursor-pointer"
            >
              {inMp ? 'Leave Room & Menu' : 'Main Menu'}
            </button>
          </div>
          <div className="mt-4 pt-3 border-t border-zinc-800/80 font-mono text-[10px] text-zinc-400 leading-relaxed text-center normal-case">
            Controller: <span className="text-zinc-200">L-Stick</span> Move ·{' '}
            <span className="text-zinc-200">R-Stick</span> Look ·{' '}
            <span className="text-zinc-200">RT</span> Fire ·{' '}
            <span className="text-zinc-200">LT</span> Aim ·{' '}
            <span className="text-zinc-200">A</span> Jump ·{' '}
            <span className="text-zinc-200">X</span> Reload (Remap in Settings)
          </div>
        </div>
      </div>
    </div>
  );
}
