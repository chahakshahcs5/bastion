import { Award, CheckCircle2, Circle, X } from 'lucide-react';
import type { BootCampState } from '../types/game';

interface BootCampOverlayProps {
  bootCamp: BootCampState;
  touchActive: boolean;
  onDismiss: () => void;
}

export function BootCampOverlay({ bootCamp, touchActive, onDismiss }: BootCampOverlayProps) {
  if (!bootCamp.active) return null;

  const steps: Array<{ key: keyof BootCampState['steps']; label: string; hint: string }> = [
    {
      key: 'moveSprint',
      label: 'Move & Sprint',
      hint: touchActive ? 'Stick full fwd' : 'WASD + Shift',
    },
    {
      key: 'aimAds',
      label: 'Aim Down Sights',
      hint: touchActive ? 'Tap ADS' : 'Hold RMB',
    },
    {
      key: 'switchWeapon',
      label: 'Switch Weapon',
      hint: touchActive ? 'Tap slot 1-3' : 'Press 1/2/3',
    },
    {
      key: 'throwGrenade',
      label: 'Throw Grenade',
      hint: touchActive ? 'Tap M67' : 'Press G',
    },
    {
      key: 'hitTarget',
      label: 'Hit Target',
      hint: touchActive ? 'Tap FIRE' : 'LMB target',
    },
  ];

  const completedCount = steps.filter((s) => bootCamp.steps[s.key]).length;
  const allDone = completedCount === steps.length;

  return (
    <div
      className="fixed right-2 sm:right-4 top-[48px] sm:top-[64px] z-[26] w-[238px] sm:w-[286px] bg-zinc-950/92 border border-amber-500/80 shadow-2xl pointer-events-auto"
      data-testid="boot-camp-overlay"
      data-ui-interactive="true"
    >
      <div className="flex items-center justify-between px-2.5 py-1 border-b border-zinc-800 bg-amber-950/40">
        <div className="flex items-center gap-1.5 min-w-0">
          <Award className="w-3 h-3 text-amber-400 shrink-0" />
          <span className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-amber-300 truncate">
            Boot Camp ({completedCount}/{steps.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          data-testid="boot-camp-dismiss-btn"
          title="Dismiss Boot Camp Guide"
          className="p-0.5 text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      <div className="p-1.5 sm:p-2 space-y-1">
        {steps.map((step) => {
          const done = bootCamp.steps[step.key];
          return (
            <div
              key={step.key}
              data-testid={`bootcamp-step-${step.key}`}
              className={`flex items-center justify-between gap-1.5 px-1.5 py-0.5 sm:py-1 border font-mono text-[9px] sm:text-[10px] ${
                done
                  ? 'bg-emerald-950/45 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-900/80 border-zinc-800 text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-1 min-w-0">
                {done ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                ) : (
                  <Circle className="w-3 h-3 text-zinc-500 shrink-0" />
                )}
                <span className={done ? 'line-through opacity-85 truncate' : 'font-bold truncate'}>
                  {step.label}
                </span>
              </div>
              <span className="text-[8px] sm:text-[9px] text-zinc-400 shrink-0">{step.hint}</span>
            </div>
          );
        })}

        {allDone ? (
          <div
            className="mt-1 px-2 py-1 bg-emerald-500 text-zinc-950 font-mono text-[10px] font-bold uppercase flex items-center justify-between"
            data-testid="bootcamp-complete-banner"
          >
            <span>Qualified! +$300 CR</span>
            <button
              type="button"
              onClick={onDismiss}
              className="px-1.5 py-0.5 bg-zinc-950 text-emerald-300 text-[9px] cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="pt-0.5 flex items-center justify-between font-mono text-[8px] sm:text-[9px] text-zinc-400">
            <span>Complete all 5 for +$300 CR</span>
            <button
              type="button"
              onClick={onDismiss}
              className="text-zinc-300 hover:text-amber-300 underline cursor-pointer"
            >
              Skip
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
