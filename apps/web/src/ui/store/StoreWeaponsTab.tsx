import { WEAPONS_CATALOG } from '../../data/WeaponsCatalog';
import type { PlayerProgression, WeaponCategory, WeaponDefinition } from '../../types/game';

const WEAPON_CATEGORIES: { id: WeaponCategory | 'all'; label: string }[] = [
  { id: 'all', label: `All (${WEAPONS_CATALOG.length})` },
  { id: 'assault', label: 'Assault' },
  { id: 'smg', label: 'SMG' },
  { id: 'shotgun', label: 'Shotgun' },
  { id: 'sniper', label: 'Sniper / DMR' },
  { id: 'lmg', label: 'LMG' },
  { id: 'pistol', label: 'Pistol' },
];

interface StoreWeaponsTabProps {
  progression: PlayerProgression;
  catFilter: WeaponCategory | 'all';
  previewWeaponDef: WeaponDefinition;
  onSelectCategory: (cat: WeaponCategory | 'all') => void;
  onSelectPreviewWeapon: (weaponId: string) => void;
  onBuyWeapon: (weaponId: string) => string;
  onEquipWeapon: (weaponId: string, slot: 0 | 1 | 2) => void;
  onFeedback: (msg: string) => void;
}

export function StoreWeaponsTab({
  progression,
  catFilter,
  previewWeaponDef,
  onSelectCategory,
  onSelectPreviewWeapon,
  onBuyWeapon,
  onEquipWeapon,
  onFeedback,
}: StoreWeaponsTabProps) {
  const filteredWeapons =
    catFilter === 'all'
      ? WEAPONS_CATALOG
      : WEAPONS_CATALOG.filter((w) => w.category === catFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {WEAPON_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelectCategory(c.id)}
            className={`px-3 py-1 text-xs font-mono uppercase tracking-wider border cursor-pointer ${
              catFilter === c.id
                ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-zinc-500'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredWeapons.map((w) => {
          const owned = progression.unlockedWeapons.includes(w.id);
          const isPreviewed = previewWeaponDef.id === w.id;
          const equippedSlots = progression.loadout
            .map((id, i) => (id === w.id ? i + 1 : null))
            .filter(Boolean);
          const dmgPct = Math.min(100, Math.round((w.damage * w.pellets) / 1.55));
          const rofPct = Math.min(100, Math.round(w.rpm / 11));

          return (
            <div
              key={w.id}
              onClick={() => onSelectPreviewWeapon(w.id)}
              className={`p-3.5 border flex flex-col justify-between gap-2.5 cursor-pointer transition-colors ${
                isPreviewed
                  ? 'bg-zinc-900 border-sky-400 ring-1 ring-sky-400/50'
                  : equippedSlots.length > 0
                    ? 'bg-zinc-900 border-amber-500/70'
                    : 'bg-zinc-900/70 border-zinc-800 hover:border-zinc-600'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-zinc-100 text-base leading-tight">
                      {w.name}
                    </div>
                    <div className="font-mono text-[11px] uppercase text-zinc-400 mt-0.5">
                      {w.category} · {w.fireMode} · {w.scopeType} (
                      {w.zoomLevels && w.zoomLevels.length > 1
                        ? w.zoomLevels.map((z) => `${z}x`).join('/')
                        : `${w.zoomFovMult.toFixed(1)}x`}
                      )
                    </div>
                  </div>
                  {owned ? (
                    <span className="font-mono text-[11px] text-emerald-400 uppercase font-semibold">
                      {equippedSlots.length > 0 ? `Slot ${equippedSlots.join(',')}` : 'Owned'}
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-amber-400 font-bold">
                      ${w.price}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-400 mt-1.5 leading-snug">{w.description}</p>

                <div className="mt-2.5 space-y-1 font-mono text-[10px] text-zinc-400">
                  <div className="flex items-center gap-2">
                    <span className="w-10">DMG</span>
                    <div className="flex-1 h-1.5 bg-zinc-800">
                      <div className="h-full bg-amber-500" style={{ width: `${dmgPct}%` }} />
                    </div>
                    <span className="w-10 text-right text-zinc-300">
                      {w.pellets > 1 ? `${w.damage}x${w.pellets}` : w.damage}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-10">RPM</span>
                    <div className="flex-1 h-1.5 bg-zinc-800">
                      <div className="h-full bg-sky-400" style={{ width: `${rofPct}%` }} />
                    </div>
                    <span className="w-10 text-right text-zinc-300">{w.rpm}</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-500 pt-0.5">
                    <span>MAG {w.magSize}</span>
                    <span>RLD {w.reloadTime.toFixed(1)}s</span>
                    <span>HS {w.headshotMult.toFixed(1)}x</span>
                  </div>
                </div>
              </div>

              {owned ? (
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {([0, 1, 2] as const).map((slotIdx) => {
                    const isInSlot = progression.loadout[slotIdx] === w.id;
                    return (
                      <button
                        key={slotIdx}
                        type="button"
                        onClick={() => {
                          onEquipWeapon(w.id, slotIdx);
                          onFeedback(`Equipped ${w.name} to Slot ${slotIdx + 1}`);
                        }}
                        className={`py-1.5 font-mono text-[11px] uppercase cursor-pointer border ${
                          isInSlot
                            ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                            : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
                        }`}
                      >
                        Slot {slotIdx + 1}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={progression.credits < w.price}
                  onClick={() => onFeedback(onBuyWeapon(w.id))}
                  className={`w-full py-1.5 font-mono text-xs uppercase font-bold cursor-pointer ${
                    progression.credits >= w.price
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  Buy · ${w.price}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
