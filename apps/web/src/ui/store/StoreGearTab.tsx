import { Shield } from 'lucide-react';
import { GADGETS_CATALOG } from '../../data/AttachmentsCatalog';
import { WEAPONS_CATALOG } from '../../data/WeaponsCatalog';
import type { GadgetType, PlayerProgression, WeaponDefinition } from '../../types/game';
import { UPGRADE_PRICES } from '../../utils/EconomySystem';

interface StoreGearTabProps {
  progression: PlayerProgression;
  activeWeaponDef: WeaponDefinition;
  activeAmmoPrice: number;
  autoBuyAmmo: boolean;
  onBuyGadget: (type: GadgetType) => string;
  onBuyUpgrade: (upgrade: 'extendedMags' | 'sleightOfHand') => string;
  onBuyConsumable: (kind: 'armorRefill' | 'medkitHeal' | 'ammoResupply') => string;
  onBuyActiveAmmo: () => string;
  onToggleAutoBuyAmmo: (enabled: boolean) => void;
  onFeedback: (msg: string) => void;
}

export function StoreGearTab({
  progression,
  activeWeaponDef,
  activeAmmoPrice,
  autoBuyAmmo,
  onBuyGadget,
  onBuyUpgrade,
  onBuyConsumable,
  onBuyActiveAmmo,
  onToggleAutoBuyAmmo,
  onFeedback,
}: StoreGearTabProps) {
  return (
    <div className="space-y-5">
      {/* Tactical Killstreak Gadgets [4][5][6][7] */}
      <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
        <div className="flex items-center justify-between">
          <div className="font-display font-bold text-zinc-100 text-lg">
            Tactical Support Gadgets (Also Earned on Killstreaks)
          </div>
          <span className="font-mono text-[11px] text-sky-400 uppercase">
            Hotkeys [4] [5] [6] [7]
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {GADGETS_CATALOG.map((g) => {
            const count = progression.gadgets[g.id] ?? 0;
            const full = count >= g.maxCarry;
            const canAfford = progression.credits >= g.price;
            return (
              <div
                key={g.id}
                className="p-3 bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-mono text-xs font-bold text-zinc-100">
                    [{g.hotkey}] {g.name}{' '}
                    <span className="text-sky-400">
                      ({count}/{g.maxCarry})
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{g.desc}</div>
                  <div className="font-mono text-[10px] text-amber-400/90 mt-1">
                    Free at {g.streakUnlock}-Killstreak
                  </div>
                </div>
                <button
                  type="button"
                  disabled={full || !canAfford}
                  onClick={() => onFeedback(onBuyGadget(g.id))}
                  className={`px-3 py-1.5 font-mono text-xs font-bold uppercase shrink-0 cursor-pointer ${
                    full
                      ? 'bg-zinc-800 text-emerald-400 cursor-not-allowed'
                      : canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                        : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  {full ? 'Full' : `$${g.price}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
        {/* Ammo Economy & Field Supplies */}
        <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display font-bold text-zinc-100 text-lg">
              <Shield className="w-5 h-5 text-sky-400" />
              Ammo Economy & Field Supplies
            </div>
            <span className="font-mono text-[10px] text-amber-400 uppercase">Quick Buy [U]</span>
          </div>

          <div className="p-3 bg-zinc-950 border border-amber-500/40 flex items-center justify-between gap-3">
            <div>
              <div className="font-mono text-xs font-bold text-zinc-100">
                Auto-Purchase Ammo When Empty
              </div>
              <div className="text-[11px] text-zinc-400">
                Opt-in: automatically buy a reserve pack when firing or reloading dry.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoBuyAmmo}
              data-testid="store-auto-buy-ammo-toggle"
              onClick={() => {
                onToggleAutoBuyAmmo(!autoBuyAmmo);
                onFeedback(
                  !autoBuyAmmo ? 'Auto-Purchase Ammo enabled' : 'Auto-Purchase Ammo disabled',
                );
              }}
              className={`px-3 py-1.5 font-mono text-xs font-bold uppercase shrink-0 cursor-pointer border ${
                autoBuyAmmo
                  ? 'bg-emerald-600 text-white border-emerald-400'
                  : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
              }`}
            >
              {autoBuyAmmo ? 'Enabled' : 'Off'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 p-3 bg-zinc-950 border border-zinc-800">
              <div>
                <div className="font-mono text-xs font-bold text-zinc-100">
                  Ammo Pack: {activeWeaponDef.name}
                </div>
                <div className="text-[11px] text-zinc-400">
                  Adds +2 magazines to your active weapon reserve (Hotkey [U]).
                </div>
              </div>
              <button
                type="button"
                disabled={progression.credits < activeAmmoPrice}
                data-testid="buy-active-ammo-btn"
                onClick={() => onFeedback(onBuyActiveAmmo())}
                className={`px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer ${
                  progression.credits >= activeAmmoPrice
                    ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                    : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                }`}
              >
                ${activeAmmoPrice}
              </button>
            </div>

            {(
              [
                {
                  kind: 'armorRefill',
                  label: 'Refill Ballistic Armor',
                  desc: 'Restores full ballistic vest armor immediately.',
                  price: UPGRADE_PRICES.armorRefill,
                },
                {
                  kind: 'medkitHeal',
                  label: 'Field Medkit (+50 HP)',
                  desc: 'Restores 50 health points immediately.',
                  price: UPGRADE_PRICES.medkitHeal,
                },
                {
                  kind: 'ammoResupply',
                  label: 'Full Ammo Resupply (All Slots)',
                  desc: 'Fills reserve ammunition for all 3 weapon slots.',
                  price: UPGRADE_PRICES.ammoResupply,
                },
              ] as const
            ).map((item) => (
              <div
                key={item.kind}
                className="flex items-center justify-between gap-3 p-3 bg-zinc-950 border border-zinc-800"
              >
                <div>
                  <div className="font-mono text-xs font-bold text-zinc-100">{item.label}</div>
                  <div className="text-[11px] text-zinc-400">{item.desc}</div>
                </div>
                <button
                  type="button"
                  disabled={progression.credits < item.price}
                  onClick={() => onFeedback(onBuyConsumable(item.kind))}
                  className={`px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer ${
                    progression.credits >= item.price
                      ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  ${item.price}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Permanent Armory Upgrades */}
        <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
          <div className="font-display font-bold text-zinc-100 text-lg">
            Permanent Armory Upgrades
          </div>
          <div className="space-y-2">
            {(
              [
                {
                  key: 'extendedMags',
                  label: 'Extended Magazines (+25%)',
                  desc: `Permanently increases magazine capacity across all ${WEAPONS_CATALOG.length} weapons.`,
                  price: UPGRADE_PRICES.extendedMags,
                },
                {
                  key: 'sleightOfHand',
                  label: 'Sleight of Hand (+22%)',
                  desc: 'Permanently accelerates reload speed across all weapons.',
                  price: UPGRADE_PRICES.sleightOfHand,
                },
              ] as const
            ).map((up) => {
              const owned = progression.upgrades[up.key];
              return (
                <div
                  key={up.key}
                  className="flex items-center justify-between gap-3 p-3 bg-zinc-950 border border-zinc-800"
                >
                  <div>
                    <div className="font-mono text-xs font-bold text-zinc-100">{up.label}</div>
                    <div className="text-[11px] text-zinc-400">{up.desc}</div>
                  </div>
                  <button
                    type="button"
                    disabled={owned || progression.credits < up.price}
                    onClick={() => onFeedback(onBuyUpgrade(up.key))}
                    className={`px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer ${
                      owned
                        ? 'bg-emerald-700 text-white cursor-not-allowed'
                        : progression.credits >= up.price
                          ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                          : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {owned ? 'Owned' : `$${up.price}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
