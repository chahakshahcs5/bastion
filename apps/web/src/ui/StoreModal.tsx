import { useState } from 'react';
import { Bomb, Crosshair, Layers, Package, UserCheck, Wrench, X } from 'lucide-react';
import {
  OPTIC_ATTACHMENTS,
  applyAttachmentsToWeapon,
  getWeaponCustomization,
} from '../data/AttachmentsCatalog';
import { MAX_EQUIPPED_PERKS } from '../data/PerksAndMutators';
import { PLAYER_MODELS } from '../data/PlayerModels';
import { THROWABLES_CATALOG } from '../data/ThrowablesCatalog';
import { WEAPONS_CATALOG, getWeaponById } from '../data/WeaponsCatalog';
import type {
  GadgetType,
  PerkId,
  PlayerProgression,
  ThrowableType,
  WeaponCategory,
  WeaponCustomization,
} from '../types/game';
import { getAmmoPackPrice } from '../utils/EconomySystem';
import { StorePreviewCanvas } from './StorePreviewCanvas';
import { StoreGearTab } from './store/StoreGearTab';
import { StoreGunsmithTab, type AttachmentPreviewState } from './store/StoreGunsmithTab';
import { StoreLoadoutsTab } from './store/StoreLoadoutsTab';
import { StoreOperatorsTab, StoreThrowablesTab } from './store/StoreThrowablesAndOperatorsTabs';
import { StoreWeaponsTab } from './store/StoreWeaponsTab';

interface StoreModalProps {
  progression: PlayerProgression;
  inMatch: boolean;
  activeWeaponId: string;
  autoBuyAmmo: boolean;
  onBuyWeapon: (weaponId: string) => string;
  onEquipWeapon: (weaponId: string, slot: 0 | 1 | 2) => void;
  onBuyThrowable: (type: ThrowableType) => string;
  onBuyGadget: (type: GadgetType) => string;
  onBuyOrEquipAttachment: (
    weaponId: string,
    slot: keyof WeaponCustomization,
    itemId: string,
    price: number,
    masteryKillsRequired?: number,
  ) => string;
  onBuyOrEquipOperator: (operatorId: string) => string;
  onBuyUpgrade: (upgrade: 'extendedMags' | 'sleightOfHand') => string;
  onBuyConsumable: (kind: 'armorRefill' | 'medkitHeal' | 'ammoResupply') => string;
  onBuyActiveAmmo: () => string;
  onToggleAutoBuyAmmo: (enabled: boolean) => void;
  onSelectPreset: (index: number) => string;
  onRenamePreset: (index: number, name: string) => void;
  onTogglePerk: (perkId: PerkId) => string;
  onClose: () => void;
}

type StoreTab = 'weapons' | 'loadouts' | 'customize' | 'throwables' | 'operators' | 'gear';

export function StoreModal({
  progression,
  inMatch,
  activeWeaponId,
  autoBuyAmmo,
  onBuyWeapon,
  onEquipWeapon,
  onBuyThrowable,
  onBuyGadget,
  onBuyOrEquipAttachment,
  onBuyOrEquipOperator,
  onBuyUpgrade,
  onBuyConsumable,
  onBuyActiveAmmo,
  onToggleAutoBuyAmmo,
  onSelectPreset,
  onRenamePreset,
  onTogglePerk,
  onClose,
}: StoreModalProps) {
  const [tab, setTab] = useState<StoreTab>('weapons');
  const [catFilter, setCatFilter] = useState<WeaponCategory | 'all'>('all');
  const [previewWeaponId, setPreviewWeaponId] = useState<string>(
    activeWeaponId || progression.loadout[0] || 'm41_carbine',
  );
  const [selectedGunId, setSelectedGunId] = useState<string>(
    progression.loadout[0] ?? 'm41_carbine',
  );
  const [attachmentPreview, setAttachmentPreview] = useState<AttachmentPreviewState | null>(null);
  const [attachmentViewMode, setAttachmentViewMode] = useState<'mounted' | 'solo'>('mounted');
  const [previewThrowable, setPreviewThrowable] = useState<ThrowableType>(
    progression.activeThrowable ?? 'frag',
  );
  const [previewOperatorId, setPreviewOperatorId] = useState<string>(
    progression.equippedOperatorId ?? 'vanguard',
  );
  const [presetNameDraft, setPresetNameDraft] = useState<string>(
    progression.loadoutPresets[progression.activePresetIndex]?.name ?? 'Assault Rush',
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeWeaponDef = getWeaponById(activeWeaponId || progression.loadout[0] || 'm41_carbine');
  const previewWeaponDef = getWeaponById(previewWeaponId);
  const previewWeaponCustom = getWeaponCustomization(
    progression.weaponConfigs,
    previewWeaponDef.id,
  );
  const previewThrowableDef =
    THROWABLES_CATALOG.find((t) => t.id === previewThrowable) ?? THROWABLES_CATALOG[0];
  const previewOperatorDef =
    PLAYER_MODELS.find((o) => o.id === previewOperatorId) ?? PLAYER_MODELS[0];
  const activeAmmoPrice = getAmmoPackPrice(activeWeaponDef.category);

  const flashMsg = (msg: string) => setFeedback(msg);

  const ownedWeaponsList = WEAPONS_CATALOG.filter((w) =>
    progression.unlockedWeapons.includes(w.id),
  );
  const gunBase = getWeaponById(
    progression.unlockedWeapons.includes(selectedGunId)
      ? selectedGunId
      : (progression.loadout[0] ?? 'm41_carbine'),
  );
  const gunCustom = getWeaponCustomization(progression.weaponConfigs, gunBase.id);
  const previewedGunCustom: WeaponCustomization = attachmentPreview
    ? { ...gunCustom, [attachmentPreview.slot]: attachmentPreview.id }
    : gunCustom;
  const gunEffective = applyAttachmentsToWeapon(gunBase, previewedGunCustom);
  const gunKills = progression.weaponKills[gunBase.id] ?? 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-1.5 sm:p-4 bg-black/78 modal-backdrop"
      data-testid="store-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-5xl max-h-[96dvh] sm:max-h-[88vh] flex flex-col bg-zinc-950 border border-zinc-700/80 shadow-2xl modal-panel">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-4 border-b border-zinc-800 bg-zinc-900 shrink-0 modal-compact-header">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <h2 className="font-display text-base sm:text-lg lg:text-2xl font-bold tracking-wider uppercase text-zinc-100 truncate">
              Tactical Armory
            </h2>
            <div className="px-2 py-0.5 lg:px-3 lg:py-1 bg-zinc-950 border border-amber-500/40 font-mono text-[11px] sm:text-xs lg:text-sm font-bold text-amber-400 shrink-0">
              ${progression.credits.toLocaleString()} CR
            </div>
            {feedback && (
              <span className="font-mono text-[11px] lg:text-xs text-emerald-400 tracking-wide truncate hidden sm:inline">
                {feedback}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 sm:px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-mono text-[11px] sm:text-xs uppercase tracking-wider cursor-pointer shrink-0"
            data-testid="close-store-btn"
          >
            <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            {inMatch ? 'Resume' : 'Close'}
          </button>
        </div>

        {/* Top Category Tabs */}
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1 px-2 sm:px-6 pt-1.5 sm:pt-3 border-b border-zinc-800 bg-zinc-950 shrink-0 overflow-x-auto modal-tabs-bar">
          {(
            [
              { id: 'weapons', label: `Weapons (${WEAPONS_CATALOG.length})`, icon: Crosshair },
              {
                id: 'loadouts',
                label: `Loadouts (${progression.equippedPerks.length}/${MAX_EQUIPPED_PERKS})`,
                icon: Layers,
              },
              { id: 'customize', label: 'Gunsmith & Camos', icon: Wrench },
              { id: 'throwables', label: `Throwables (${THROWABLES_CATALOG.length})`, icon: Bomb },
              { id: 'operators', label: `Operators (${PLAYER_MODELS.length})`, icon: UserCheck },
              { id: 'gear', label: 'Ammo & Gear', icon: Package },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-gamepad-tab="true"
              data-active={tab === id ? 'true' : 'false'}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 lg:gap-2 px-2.5 py-2 sm:px-3 lg:px-4 lg:py-2.5 text-[10px] sm:text-[11px] lg:text-xs font-mono uppercase tracking-wider border-b-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                tab === id
                  ? 'border-amber-500 text-amber-400 bg-zinc-900/70 font-bold'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
              data-testid={`store-tab-${id}`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>

        {/* Active Loadout Strip */}
        <div className="hidden sm:flex px-6 py-2.5 bg-zinc-900/50 border-b border-zinc-800 items-center justify-between gap-3 text-[11px] lg:text-xs font-mono shrink-0 overflow-x-auto modal-tabs-bar modal-compact-subheader">
          <div className="flex items-center gap-2 lg:gap-3 text-zinc-300 whitespace-nowrap">
            <span className="text-zinc-500 uppercase">Loadout:</span>
            {progression.loadout.map((wId, idx) => {
              const w = WEAPONS_CATALOG.find((item) => item.id === wId);
              return (
                <span
                  key={idx}
                  className="px-2 py-0.5 bg-zinc-900 border border-zinc-700 text-zinc-100"
                >
                  [{idx + 1}] {w?.name ?? wId}
                </span>
              );
            })}
          </div>
          <div className="text-zinc-400 whitespace-nowrap shrink-0">
            Operator:{' '}
            <span className="text-amber-400 font-semibold">
              {PLAYER_MODELS.find((o) => o.id === progression.equippedOperatorId)?.name ??
                'Vanguard'}
            </span>
          </div>
        </div>

        {/* Pinned 3D Showroom Stage */}
        {(tab === 'weapons' ||
          tab === 'customize' ||
          tab === 'throwables' ||
          tab === 'operators') && (
          <div className="px-2 py-2 sm:px-6 sm:pt-3 sm:pb-2 bg-zinc-950 border-b border-zinc-800 shrink-0">
            {tab === 'weapons' && (
              <StorePreviewCanvas
                mode="weapon"
                weaponId={previewWeaponDef.id}
                weaponCustomization={previewWeaponCustom}
                title={previewWeaponDef.name}
                subtitle={`${previewWeaponDef.category} · ${previewWeaponDef.fireMode} · ${previewWeaponDef.damage}${previewWeaponDef.pellets > 1 ? `x${previewWeaponDef.pellets}` : ''} DMG · ${previewWeaponDef.rpm} RPM`}
                badge={
                  progression.unlockedWeapons.includes(previewWeaponDef.id)
                    ? 'Owned'
                    : `$${previewWeaponDef.price} CR`
                }
                heightClass="h-36 sm:h-52"
              />
            )}

            {tab === 'customize' && (
              <StorePreviewCanvas
                mode={attachmentViewMode === 'solo' && attachmentPreview ? 'attachment' : 'weapon'}
                weaponId={gunBase.id}
                weaponCustomization={previewedGunCustom}
                attachmentSlot={attachmentPreview?.slot ?? 'optic'}
                attachmentId={attachmentPreview?.id ?? gunCustom.optic}
                title={attachmentPreview ? attachmentPreview.label : `${gunBase.name} · Gunsmith`}
                subtitle={`${gunBase.name} · ${previewedGunCustom.optic} · ${previewedGunCustom.muzzle} · ${previewedGunCustom.rail}`}
                badge={attachmentPreview ? 'Try-On Preview' : 'Equipped Build'}
                heightClass="h-36 sm:h-52"
                actionControls={
                  <>
                    <button
                      type="button"
                      data-testid="toggle-attachment-view-mode"
                      onClick={() => {
                        if (!attachmentPreview) {
                          setAttachmentPreview({
                            slot: 'optic',
                            id: gunCustom.optic,
                            label:
                              OPTIC_ATTACHMENTS.find((o) => o.id === gunCustom.optic)?.name ??
                              'Factory Optic',
                          });
                        }
                        setAttachmentViewMode((m) => (m === 'mounted' ? 'solo' : 'mounted'));
                      }}
                      className="px-2 py-1 sm:px-2.5 sm:py-1.5 bg-zinc-950/90 hover:bg-zinc-900 border border-sky-500/60 font-mono text-[9px] sm:text-[10px] text-sky-300 uppercase cursor-pointer"
                    >
                      {attachmentViewMode === 'solo' ? 'Mounted' : 'Solo 3D'}
                    </button>
                    {attachmentPreview && (
                      <button
                        type="button"
                        data-testid="reset-attachment-preview"
                        onClick={() => {
                          setAttachmentPreview(null);
                          setAttachmentViewMode('mounted');
                        }}
                        className="px-2 py-1 sm:px-2.5 sm:py-1.5 bg-zinc-950/90 hover:bg-zinc-900 border border-zinc-700 font-mono text-[9px] sm:text-[10px] text-zinc-300 uppercase cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </>
                }
              />
            )}

            {tab === 'throwables' && (
              <StorePreviewCanvas
                mode="throwable"
                throwableType={previewThrowableDef.id}
                title={previewThrowableDef.name}
                subtitle={`Radius: ${previewThrowableDef.radius}m · Fuse: ${previewThrowableDef.fuseTime}s · Carry: ${progression.throwables[previewThrowableDef.id] ?? 0}/${previewThrowableDef.maxCarry}`}
                badge={`$${previewThrowableDef.price} CR`}
                heightClass="h-36 sm:h-52"
              />
            )}

            {tab === 'operators' && (
              <StorePreviewCanvas
                mode="operator"
                operatorId={previewOperatorDef.id}
                title={previewOperatorDef.name}
                subtitle={`${previewOperatorDef.role} · ${previewOperatorDef.maxHealth} HP · ${previewOperatorDef.maxArmor} Armor`}
                badge={
                  progression.equippedOperatorId === previewOperatorDef.id
                    ? 'Equipped'
                    : progression.unlockedOperators.includes(previewOperatorDef.id)
                      ? 'Owned'
                      : `$${previewOperatorDef.price} CR`
                }
                heightClass="h-40 sm:h-56"
              />
            )}
          </div>
        )}

        {/* Scrollable Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 modal-scroll-area modal-compact-body">
          {tab === 'weapons' && (
            <StoreWeaponsTab
              progression={progression}
              catFilter={catFilter}
              previewWeaponDef={previewWeaponDef}
              onSelectCategory={setCatFilter}
              onSelectPreviewWeapon={setPreviewWeaponId}
              onBuyWeapon={onBuyWeapon}
              onEquipWeapon={onEquipWeapon}
              onFeedback={flashMsg}
            />
          )}

          {tab === 'loadouts' && (
            <StoreLoadoutsTab
              progression={progression}
              presetNameDraft={presetNameDraft}
              onChangePresetNameDraft={setPresetNameDraft}
              onSelectPreset={onSelectPreset}
              onRenamePreset={onRenamePreset}
              onTogglePerk={onTogglePerk}
              onFeedback={flashMsg}
            />
          )}

          {tab === 'customize' && (
            <StoreGunsmithTab
              progression={progression}
              ownedWeaponsList={ownedWeaponsList}
              gunBase={gunBase}
              gunCustom={gunCustom}
              gunEffective={gunEffective}
              gunKills={gunKills}
              attachmentPreview={attachmentPreview}
              onSelectGunId={setSelectedGunId}
              onSetAttachmentPreview={setAttachmentPreview}
              onBuyOrEquipAttachment={onBuyOrEquipAttachment}
              onFeedback={flashMsg}
            />
          )}

          {tab === 'throwables' && (
            <StoreThrowablesTab
              progression={progression}
              previewThrowableId={previewThrowableDef.id}
              onSelectPreviewThrowable={setPreviewThrowable}
              onBuyThrowable={onBuyThrowable}
              onFeedback={flashMsg}
            />
          )}

          {tab === 'operators' && (
            <StoreOperatorsTab
              progression={progression}
              previewOperatorId={previewOperatorDef.id}
              onSelectPreviewOperator={setPreviewOperatorId}
              onBuyOrEquipOperator={onBuyOrEquipOperator}
              onFeedback={flashMsg}
            />
          )}

          {tab === 'gear' && (
            <StoreGearTab
              progression={progression}
              activeWeaponDef={activeWeaponDef}
              activeAmmoPrice={activeAmmoPrice}
              autoBuyAmmo={autoBuyAmmo}
              onBuyGadget={onBuyGadget}
              onBuyUpgrade={onBuyUpgrade}
              onBuyConsumable={onBuyConsumable}
              onBuyActiveAmmo={onBuyActiveAmmo}
              onToggleAutoBuyAmmo={onToggleAutoBuyAmmo}
              onFeedback={flashMsg}
            />
          )}
        </div>
      </div>
    </div>
  );
}
