import { Zap } from 'lucide-react';
import { MAX_EQUIPPED_PERKS, PERKS_CATALOG } from '../../data/PerksAndMutators';
import { WEAPONS_CATALOG } from '../../data/WeaponsCatalog';
import type { PerkId, PlayerProgression } from '../../types/game';

interface StoreLoadoutsTabProps {
  progression: PlayerProgression;
  presetNameDraft: string;
  onChangePresetNameDraft: (name: string) => void;
  onSelectPreset: (index: number) => string;
  onRenamePreset: (index: number, name: string) => void;
  onTogglePerk: (perkId: PerkId) => string;
  onFeedback: (msg: string) => void;
}

export function StoreLoadoutsTab({
  progression,
  presetNameDraft,
  onChangePresetNameDraft,
  onSelectPreset,
  onRenamePreset,
  onTogglePerk,
  onFeedback,
}: StoreLoadoutsTabProps) {
  return (
    <div className="space-y-5" data-testid="loadouts-perks-panel">
      {/* 4 Named Custom Loadout Presets */}
      <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-display text-lg font-bold text-zinc-100 uppercase">
              Custom Loadout Presets (4 Slots)
            </div>
            <div className="font-mono text-[11px] text-zinc-400">
              Each preset saves its own 3-weapon loadout & 2 equipped perks. Weapon or perk changes
              auto-save to the active slot.
            </div>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <input
              type="text"
              maxLength={22}
              value={presetNameDraft}
              onChange={(e) => onChangePresetNameDraft(e.target.value)}
              data-testid="preset-rename-input"
              placeholder="Preset name..."
              className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-700 text-zinc-100 w-40 focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              data-testid="preset-rename-save-btn"
              onClick={() => {
                onRenamePreset(progression.activePresetIndex, presetNameDraft);
                onFeedback(`Renamed Preset #${progression.activePresetIndex + 1}`);
              }}
              className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-amber-300 font-bold uppercase cursor-pointer"
            >
              Rename
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {progression.loadoutPresets.map((preset, idx) => {
            const active = idx === progression.activePresetIndex;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`loadout-preset-${idx}`}
                onClick={() => {
                  const msg = onSelectPreset(idx);
                  onChangePresetNameDraft(preset.name);
                  onFeedback(msg);
                }}
                className={`p-3 text-left border transition-colors cursor-pointer space-y-2 ${
                  active
                    ? 'bg-amber-500/12 border-amber-500 ring-1 ring-amber-500/60'
                    : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-zinc-100 truncate">
                    {idx + 1}. {preset.name}
                  </span>
                  {active && (
                    <span className="px-1.5 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[9px] font-bold uppercase shrink-0">
                      Active
                    </span>
                  )}
                </div>
                <div className="space-y-0.5 font-mono text-[10px] text-zinc-400">
                  {preset.loadout.map((wId, sIdx) => {
                    const w = WEAPONS_CATALOG.find((item) => item.id === wId);
                    return (
                      <div key={sIdx} className="truncate">
                        [{sIdx + 1}] {w?.name ?? wId}
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-1 pt-1 border-t border-zinc-800/80">
                  {preset.perks.length > 0 ? (
                    preset.perks.map((pId) => {
                      const perk = PERKS_CATALOG.find((p) => p.id === pId);
                      return (
                        <span
                          key={pId}
                          className="px-1.5 py-0.5 bg-zinc-900 border border-amber-500/40 font-mono text-[9px] text-amber-300"
                        >
                          {perk?.name ?? pId}
                        </span>
                      );
                    })
                  ) : (
                    <span className="font-mono text-[9px] text-zinc-500">No perks equipped</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 6 Tactical Passive Perks (Equip up to 2) */}
      <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <div className="font-display text-lg font-bold text-zinc-100 uppercase">
              Tactical Perks ({progression.equippedPerks.length}/{MAX_EQUIPPED_PERKS} Active)
            </div>
          </div>
          <span className="font-mono text-[11px] text-zinc-400">
            Click any perk to equip or swap
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {PERKS_CATALOG.map((perk) => {
            const equipped = progression.equippedPerks.includes(perk.id);
            return (
              <button
                key={perk.id}
                type="button"
                data-testid={`perk-btn-${perk.id}`}
                onClick={() => onFeedback(onTogglePerk(perk.id))}
                className={`p-3.5 text-left border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  equipped
                    ? 'bg-emerald-950/35 border-emerald-400 ring-1 ring-emerald-400/50'
                    : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-zinc-100">
                      {perk.name}
                    </span>
                    <span
                      className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase ${
                        equipped ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {equipped ? 'Equipped' : 'Select'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-zinc-400 mt-1.5 leading-snug">
                    {perk.summary}
                  </p>
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400 pt-1 border-t border-zinc-800/80">
                  {perk.tag}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
