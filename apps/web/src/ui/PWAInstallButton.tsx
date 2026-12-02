import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../pwa/useOnlineStatus';
import { usePWAInstall } from '../pwa/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export function PWAInstallButton({ compact = false, className = '' }: PWAInstallButtonProps) {
  const { canInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void install();
          } else if (isIOS) {
            setShowIosGuide(true);
          }
        }}
        data-testid="pwa-install-btn"
        className={`flex items-center justify-center gap-1.5 border border-emerald-500/60 bg-zinc-950/92 hover:bg-emerald-500 hover:text-zinc-950 text-emerald-300 font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
          compact ? 'px-2.5 py-1' : 'px-3 py-2'
        } ${className}`}
      >
        {isIOS ? (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Download className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{compact ? 'Install App' : 'Install BASTION App'}</span>
      </button>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 pointer-events-auto"
          data-testid="ios-install-guide"
        >
          <div className="w-full max-w-sm bg-zinc-950 border border-zinc-700 p-5 space-y-4 font-mono text-xs text-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <span className="font-display text-lg font-bold uppercase text-amber-400">
                Install on Home Screen
              </span>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close install guide"
                className="p-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-zinc-300 leading-relaxed">
              Play BASTION offline in fullscreen landscape mode:
            </p>
            <ol className="space-y-2 text-zinc-200 list-decimal list-inside">
              <li>
                Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-sky-400" /> Share button in
                your browser toolbar.
              </li>
              <li>
                Select <span className="text-amber-400 font-bold">Add to Home Screen</span>.
              </li>
              <li>
                Launch <span className="text-amber-400 font-bold">BASTION</span> from your home
                screen.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold uppercase cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed top-2 left-1/2 -translate-x-1/2 z-[65] flex items-center gap-1.5 px-3 py-1 bg-zinc-950/95 border border-amber-500/70 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300 pointer-events-none"
      data-testid="offline-indicator"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      <span>Offline Mode · Local Save Active</span>
    </div>
  );
}
