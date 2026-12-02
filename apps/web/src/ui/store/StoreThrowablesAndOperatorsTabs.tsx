import { PLAYER_MODELS } from '../../data/PlayerModels';
import { THROWABLES_CATALOG } from '../../data/ThrowablesCatalog';
import type { PlayerProgression, ThrowableType } from '../../types/game';

interface StoreThrowablesTabProps {
  progression: PlayerProgression;
  previewThrowableId: ThrowableType;
  onSelectPreviewThrowable: (id: ThrowableType) => void;
  onBuyThrowable: (type: ThrowableType) => string;
  onFeedback: (msg: string) => void;
}

export function StoreThrowablesTab({
  progression,
  previewThrowableId,
  onSelectPreviewThrowable,
  onBuyThrowable,
  onFeedback,
}: StoreThrowablesTabProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
      {THROWABLES_CATALOG.map((th) => {
        const count = progression.throwables[th.id] ?? 0;
        const full = count >= th.maxCarry;
        const canAfford = progression.credits >= th.price;
        const isPreviewed = previewThrowableId === th.id;
        return (
          <div
            key={th.id}
            onClick={() => onSelectPreviewThrowable(th.id)}
            className={`p-4 border flex flex-col justify-between gap-3 cursor-pointer transition-colors ${
              isPreviewed
                ? 'bg-zinc-900 border-sky-400 ring-1 ring-sky-400/50'
                : 'bg-zinc-900 border-zinc-800 hover:border-zinc-600'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-zinc-100">{th.name}</h3>
                <span className="font-mono text-xs text-amber-400 font-bold">${th.price} each</span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">{th.description}</p>
              <div className="mt-3 flex items-center gap-4 font-mono text-xs text-zinc-300">
                <span>
                  CARRY: {count} / {th.maxCarry}
                </span>
                <span>RADIUS: {th.radius}m</span>
                <span>FUSE: {th.fuseTime}s</span>
              </div>
            </div>
            <button
              type="button"
              disabled={full || !canAfford}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPreviewThrowable(th.id);
                onFeedback(onBuyThrowable(th.id));
              }}
              className={`py-2 font-mono text-xs uppercase font-bold cursor-pointer ${
                full
                  ? 'bg-zinc-800 text-emerald-400 cursor-not-allowed'
                  : canAfford
                    ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                    : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
              }`}
            >
              {full ? 'Capacity Full' : `Buy +1 (${th.name}) · $${th.price}`}
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface StoreOperatorsTabProps {
  progression: PlayerProgression;
  previewOperatorId: string;
  onSelectPreviewOperator: (id: string) => void;
  onBuyOrEquipOperator: (operatorId: string) => string;
  onFeedback: (msg: string) => void;
}

export function StoreOperatorsTab({
  progression,
  previewOperatorId,
  onSelectPreviewOperator,
  onBuyOrEquipOperator,
  onFeedback,
}: StoreOperatorsTabProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
      {PLAYER_MODELS.map((op) => {
        const owned = progression.unlockedOperators.includes(op.id);
        const equipped = progression.equippedOperatorId === op.id;
        const isPreviewed = previewOperatorId === op.id;
        const canAfford = progression.credits >= op.price;
        return (
          <div
            key={op.id}
            onClick={() => onSelectPreviewOperator(op.id)}
            className={`p-4 border flex flex-col justify-between gap-3 cursor-pointer transition-colors ${
              isPreviewed
                ? 'bg-zinc-900 border-sky-400 ring-1 ring-sky-400/50'
                : equipped
                  ? 'bg-zinc-900 border-amber-500'
                  : 'bg-zinc-900/70 border-zinc-800 hover:border-zinc-600'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 inline-block border border-white/30"
                    style={{ backgroundColor: op.badgeColor }}
                  />
                  <h3 className="font-display text-lg font-bold text-zinc-100">{op.name}</h3>
                </div>
                <span className="font-mono text-xs text-zinc-400">{op.role}</span>
              </div>
              <p className="text-xs text-zinc-400 mt-1.5">{op.description}</p>
              <div className="mt-3 grid grid-cols-2 gap-1.5 font-mono text-[11px] text-zinc-300">
                <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                  HP: {op.maxHealth}
                </div>
                <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                  ARMOR: {op.maxArmor}
                </div>
                <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                  SPEED: {Math.round(op.speedMult * 100)}%
                </div>
                <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                  {(() => {
                    const delta = Math.round((op.reloadMult - 1) * 100);
                    return `RELOAD: ${delta > 0 ? `+${delta}` : delta}%`;
                  })()}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={!owned && !canAfford}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPreviewOperator(op.id);
                onFeedback(onBuyOrEquipOperator(op.id));
              }}
              className={`py-2 font-mono text-xs uppercase font-bold cursor-pointer ${
                equipped
                  ? 'bg-emerald-600 text-white'
                  : owned
                    ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                    : canAfford
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
              }`}
            >
              {equipped ? 'Equipped' : owned ? 'Equip Operator' : `Unlock · $${op.price}`}
            </button>
          </div>
        );
      })}
    </div>
  );
}
