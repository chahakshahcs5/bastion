import { Eye } from 'lucide-react';
import {
  CAMO_OPTIONS,
  MAG_ATTACHMENTS,
  MUZZLE_ATTACHMENTS,
  OPTIC_ATTACHMENTS,
  RAIL_ATTACHMENTS,
  makeAttachmentKey,
} from '../../data/AttachmentsCatalog';
import type {
  PlayerProgression,
  WeaponCustomization,
  WeaponDefinition,
} from '../../types/game';

export interface AttachmentPreviewState {
  slot: keyof WeaponCustomization;
  id: string;
  label: string;
}

interface StoreGunsmithTabProps {
  progression: PlayerProgression;
  ownedWeaponsList: WeaponDefinition[];
  gunBase: WeaponDefinition;
  gunCustom: WeaponCustomization;
  gunEffective: WeaponDefinition;
  gunKills: number;
  attachmentPreview: AttachmentPreviewState | null;
  onSelectGunId: (id: string) => void;
  onSetAttachmentPreview: (preview: AttachmentPreviewState | null) => void;
  onBuyOrEquipAttachment: (
    weaponId: string,
    slot: keyof WeaponCustomization,
    itemId: string,
    price: number,
    masteryKillsRequired?: number,
  ) => string;
  onFeedback: (msg: string) => void;
}

export function StoreGunsmithTab({
  progression,
  ownedWeaponsList,
  gunBase,
  gunCustom,
  gunEffective,
  gunKills,
  attachmentPreview,
  onSelectGunId,
  onSetAttachmentPreview,
  onBuyOrEquipAttachment,
  onFeedback,
}: StoreGunsmithTabProps) {
  return (
    <div className="space-y-5" data-testid="gunsmith-panel">
      {/* Owned Weapon Selector + Live Effective Stats */}
      <div className="p-4 bg-zinc-900 border border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
            Select Weapon · Click Any Attachment or Camo Below to Try On Live in 3D
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ownedWeaponsList.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  onSelectGunId(w.id);
                  onSetAttachmentPreview(null);
                }}
                className={`px-2.5 py-1 font-mono text-xs border cursor-pointer ${
                  w.id === gunBase.id
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                    : 'bg-zinc-950 text-zinc-300 border-zinc-700 hover:border-zinc-500'
                }`}
              >
                {w.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 font-mono text-[11px] shrink-0">
          <div className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500 uppercase">ZOOM</div>
            <div className="text-amber-400 font-bold">{gunEffective.zoomFovMult.toFixed(1)}x</div>
          </div>
          <div className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500 uppercase">MAG</div>
            <div className="text-zinc-100 font-bold">{gunEffective.magSize}</div>
          </div>
          <div className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500 uppercase">RELOAD</div>
            <div className="text-zinc-100 font-bold">{gunEffective.reloadTime.toFixed(2)}s</div>
          </div>
          <div className="px-2.5 py-1.5 bg-zinc-950 border border-zinc-800">
            <div className="text-[9px] text-zinc-500 uppercase">MASTERY</div>
            <div className="text-sky-400 font-bold">{gunKills} Kills</div>
          </div>
        </div>
      </div>

      {/* Modular Attachment Slots (Optic, Muzzle, Magazine, Rail) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
        {(
          [
            { slot: 'optic', title: 'Optic / Scope', options: OPTIC_ATTACHMENTS },
            { slot: 'muzzle', title: 'Muzzle Device', options: MUZZLE_ATTACHMENTS },
            { slot: 'mag', title: 'Magazine System', options: MAG_ATTACHMENTS },
            { slot: 'rail', title: 'Underbarrel & Laser Rail', options: RAIL_ATTACHMENTS },
          ] as const
        ).map((group) => (
          <div key={group.slot} className="p-4 bg-zinc-900 border border-zinc-800 space-y-2.5">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-amber-400">
              {group.title}
            </div>
            <div className="space-y-1.5">
              {group.options.map((opt) => {
                const equipped = gunCustom[group.slot] === opt.id;
                const isPreviewed =
                  attachmentPreview?.slot === group.slot && attachmentPreview?.id === opt.id;
                const owned =
                  opt.id === 'default' ||
                  opt.price === 0 ||
                  progression.unlockedAttachments.includes(makeAttachmentKey(group.slot, opt.id));
                const canAfford = progression.credits >= opt.price;
                return (
                  <div
                    key={opt.id}
                    onClick={() =>
                      onSetAttachmentPreview({
                        slot: group.slot,
                        id: opt.id,
                        label: opt.name,
                      })
                    }
                    className={`p-2.5 border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isPreviewed
                        ? 'bg-sky-500/12 border-sky-400 ring-1 ring-sky-400/50'
                        : equipped
                          ? 'bg-amber-500/12 border-amber-500/70'
                          : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                        <span className="truncate">{opt.name}</span>
                        {isPreviewed && (
                          <span className="px-1 py-0.2 bg-sky-500/20 text-sky-300 text-[9px] uppercase shrink-0">
                            3D
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-zinc-400">{opt.desc}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Preview ${opt.name} in 3D`}
                        data-testid={`preview-attach-${group.slot}-${opt.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetAttachmentPreview({
                            slot: group.slot,
                            id: opt.id,
                            label: opt.name,
                          });
                        }}
                        className={`p-1.5 border cursor-pointer ${
                          isPreviewed
                            ? 'bg-sky-500 text-zinc-950 border-sky-400'
                            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-700'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!owned && !canAfford}
                        data-testid={`attach-${group.slot}-${opt.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetAttachmentPreview({
                            slot: group.slot,
                            id: opt.id,
                            label: opt.name,
                          });
                          onFeedback(
                            onBuyOrEquipAttachment(gunBase.id, group.slot, opt.id, opt.price, 0),
                          );
                        }}
                        className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase shrink-0 cursor-pointer ${
                          equipped
                            ? 'bg-emerald-600 text-white'
                            : owned
                              ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                              : canAfford
                                ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                                : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                        }`}
                      >
                        {equipped ? 'Equipped' : owned ? 'Equip' : `$${opt.price}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* PBR Weapon Camos & Kill-Mastery Finishes */}
      <div className="p-4 bg-zinc-900 border border-zinc-800 space-y-3">
        <div className="flex items-center justify-between font-mono">
          <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
            PBR Weapon Finishes & Mastery Camos (Live on FPS + TPS)
          </span>
          <span className="text-[11px] text-zinc-400">
            {gunBase.name}: {gunKills} Career Kills
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {CAMO_OPTIONS.map((camo) => {
            const equipped = gunCustom.camo === camo.id;
            const isPreviewed =
              attachmentPreview?.slot === 'camo' && attachmentPreview?.id === camo.id;
            const key = makeAttachmentKey('camo', camo.id);
            const masteryMet = camo.masteryKills > 0 && gunKills >= camo.masteryKills;
            const owned =
              camo.id === 'default' ||
              masteryMet ||
              progression.unlockedAttachments.includes(key);
            const effectivePrice = masteryMet ? 0 : camo.price;
            const canAfford = progression.credits >= effectivePrice;

            return (
              <div
                key={camo.id}
                onClick={() =>
                  onSetAttachmentPreview({
                    slot: 'camo',
                    id: camo.id,
                    label: camo.name,
                  })
                }
                className={`p-3 border flex flex-col justify-between gap-2 cursor-pointer transition-colors ${
                  isPreviewed
                    ? 'bg-sky-500/12 border-sky-400 ring-1 ring-sky-400/50'
                    : equipped
                      ? 'bg-amber-500/12 border-amber-500'
                      : 'bg-zinc-950 border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-4 h-4 border border-white/30 inline-block shrink-0"
                        style={{ backgroundColor: camo.swatchHex }}
                      />
                      <span className="font-mono text-xs font-bold text-zinc-100 truncate">
                        {camo.name}
                      </span>
                    </div>
                    <Eye
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isPreviewed ? 'text-sky-400' : 'text-zinc-500'
                      }`}
                    />
                  </div>
                  <div className="font-mono text-[10px] text-zinc-400 mt-1">{camo.desc}</div>
                  {camo.masteryKills > 0 && (
                    <div className="font-mono text-[10px] text-sky-400 mt-1">
                      Mastery: {Math.min(gunKills, camo.masteryKills)}/{camo.masteryKills} Kills
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!owned && !canAfford}
                  data-testid={`attach-camo-${camo.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetAttachmentPreview({
                      slot: 'camo',
                      id: camo.id,
                      label: camo.name,
                    });
                    onFeedback(
                      onBuyOrEquipAttachment(gunBase.id, 'camo', camo.id, effectivePrice, 0),
                    );
                  }}
                  className={`w-full py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer ${
                    equipped
                      ? 'bg-emerald-600 text-white'
                      : owned
                        ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                        : canAfford
                          ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                          : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  {equipped ? 'Equipped' : owned ? 'Equip' : `$${effectivePrice}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
