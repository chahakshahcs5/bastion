import { useEffect } from 'react';
import { Sparkles, Zap } from 'lucide-react';
import type { GauntletCardDef, GauntletCardId } from '../data/OperatorAbilities';

interface GauntletCardModalProps {
  waveCleared: number;
  choices: GauntletCardDef[];
  ownedCards: Array<{ id: string; name: string; count: number; accentHex: string }>;
  onSelectCard: (cardId: GauntletCardId) => void;
}

export function GauntletCardModal({
  waveCleared,
  choices,
  ownedCards,
  onSelectCard,
}: GauntletCardModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Digit1' && choices[0]) {
        e.preventDefault();
        onSelectCard(choices[0].id);
      } else if (e.code === 'Digit2' && choices[1]) {
        e.preventDefault();
        onSelectCard(choices[1].id);
      } else if (e.code === 'Digit3' && choices[2]) {
        e.preventDefault();
        onSelectCard(choices[2].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [choices, onSelectCard]);

  if (choices.length === 0) return null;

  const totalOwned = ownedCards.reduce((sum, item) => sum + item.count, 0);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/85 p-4 select-none"
      data-testid="gauntlet-card-modal"
    >
      <div className="w-full max-w-4xl bg-zinc-950 border border-amber-500/70 p-5 sm:p-7 space-y-5 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3.5">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-amber-400">
              <Sparkles className="w-4 h-4" />
              Gauntlet Wave {waveCleared} Cleared
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-wide text-zinc-50 mt-0.5">
              Draft Tactical Upgrade Card
            </h2>
          </div>
          <div className="font-mono text-xs text-zinc-400">
            Owned Cards: <span className="text-amber-300 font-bold">{totalOwned}</span> · Press [1]
            [2] [3] or Click
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {choices.map((card, idx) => {
            const existing = ownedCards.find((entry) => entry.id === card.id);
            const stackCount = existing ? existing.count : 0;
            const tagBorder =
              card.tag === 'OFFENSE'
                ? 'border-amber-400/80 hover:border-amber-300'
                : card.tag === 'MOBILITY'
                  ? 'border-sky-500/75 hover:border-sky-300'
                  : card.tag === 'SURVIVAL'
                    ? 'border-emerald-500/75 hover:border-emerald-300'
                    : 'border-purple-500/75 hover:border-purple-300';
            const tagBadge =
              card.tag === 'OFFENSE'
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/60'
                : card.tag === 'MOBILITY'
                  ? 'bg-sky-500/20 text-sky-300 border-sky-400/60'
                  : card.tag === 'SURVIVAL'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60'
                    : 'bg-purple-500/20 text-purple-300 border-purple-400/60';

            return (
              <button
                key={`${card.id}_${idx}`}
                type="button"
                onClick={() => onSelectCard(card.id)}
                data-testid={`gauntlet-card-${card.id}`}
                className={`group flex flex-col justify-between text-left p-4 bg-zinc-900/95 hover:bg-zinc-800/95 border ${tagBorder} cursor-pointer transition-all`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 border font-mono text-[10px] font-bold uppercase tracking-wider ${tagBadge}`}
                    >
                      {card.tag}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-zinc-400 group-hover:text-amber-300">
                      [{idx + 1}]
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 shrink-0" style={{ color: card.accentHex }} />
                    <h3 className="font-display text-lg font-bold uppercase tracking-wide text-zinc-50">
                      {card.name}
                    </h3>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed">{card.description}</p>
                </div>

                <div className="mt-4 pt-2.5 border-t border-zinc-800 flex items-center justify-between font-mono text-[10px] uppercase">
                  <span className="text-zinc-400">
                    {stackCount > 0 ? `Stack ×${stackCount + 1}` : 'New Module'}
                  </span>
                  <span className="text-amber-400 font-bold group-hover:translate-x-0.5 transition-transform">
                    Equip & Deploy →
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
