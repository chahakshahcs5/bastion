import type { AudioEngine } from '../audio/AudioEngine';
import { getPlayerModelById } from '../data/PlayerModels';
import type { PlayerAvatar } from '../player/PlayerAvatar';
import type { PlayerController } from '../player/PlayerController';
import {
  applyPrestige,
  claimDailyContract,
  sanitizeCareerBundle,
  type CareerBundle,
  type LocalCareerDB,
} from '../storage/LocalCareerDB';
import type {
  GadgetType,
  GameModeId,
  GameState,
  MutatorId,
  PerkId,
  PlayerProgression,
  ThrowableType,
  WeaponCustomization,
} from '../types/game';
import {
  UPGRADE_PRICES,
  buyGadget,
  buyOrEquipAttachment,
  buyOrEquipOperator,
  buyThrowable,
  buyUpgrade,
  buyWeapon,
  equipWeaponToSlot,
  getAmmoPackPrice,
  getAmmoPackRounds,
  renameLoadoutPreset,
  sanitizeProgression,
  saveProgression,
  selectLoadoutPreset,
  togglePerk,
} from '../utils/EconomySystem';
import type { WeaponSystem } from '../weapon/WeaponSystem';

export interface EngineStoreContext {
  getProgression: () => PlayerProgression;
  setProgression: (next: PlayerProgression) => void;
  getGameState: () => GameState;
  getModeId: () => GameModeId;
  getActiveMutators: () => MutatorId[];
  audio: AudioEngine;
  player: PlayerController;
  weapon: WeaponSystem;
  playerAvatar: PlayerAvatar;
  careerDb: LocalCareerDB;
  syncAvatarWeapon: () => void;
  syncWeaponUpgradesAndPerks: () => void;
  awardCredits: (amount: number) => void;
  showPickupNotice: (text: string) => void;
  onProgressionSync: (prog: PlayerProgression) => void;
  onCareerSync: (career: CareerBundle) => void;
  emitHud: () => void;
}

/**
 * Encapsulates Armory Store purchases, loadout presets, perk toggles,
 * weapon gunsmith attachments, quick-buy ammo, and career/cloud persistence.
 */
export class EngineStoreService {
  private readonly ctx: EngineStoreContext;

  constructor(ctx: EngineStoreContext) {
    this.ctx = ctx;
  }

  public buyWeapon(weaponId: string): string {
    const res = buyWeapon(this.ctx.getProgression(), weaponId);
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
    }
    return res.message;
  }

  public equipWeapon(weaponId: string, slotIndex: 0 | 1 | 2): void {
    const res = equipWeaponToSlot(this.ctx.getProgression(), weaponId, slotIndex);
    if (!res.ok) return;
    this.ctx.setProgression(res.next);
    saveProgression(res.next);
    if (this.ctx.getModeId() !== 'gun_game') {
      this.ctx.weapon.syncLoadout(res.next.loadout, true);
      this.ctx.syncAvatarWeapon();
    }
    this.ctx.audio.playWeaponSwitch();
    this.ctx.onProgressionSync({ ...res.next });
    this.ctx.emitHud();
  }

  public buyThrowable(type: ThrowableType): string {
    const res = buyThrowable(this.ctx.getProgression(), type);
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
      this.ctx.emitHud();
    }
    return res.message;
  }

  public buyGadget(type: GadgetType): string {
    const res = buyGadget(this.ctx.getProgression(), type);
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
      this.ctx.emitHud();
    }
    return res.message;
  }

  public buyOrEquipAttachment(
    weaponId: string,
    slot: keyof WeaponCustomization,
    itemId: string,
    price: number,
    masteryKillsRequired = 0,
  ): string {
    const res = buyOrEquipAttachment(
      this.ctx.getProgression(),
      weaponId,
      slot,
      itemId,
      price,
      masteryKillsRequired,
    );
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      this.ctx.weapon.setWeaponConfigs(res.next.weaponConfigs);
      this.ctx.syncAvatarWeapon();
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
      this.ctx.emitHud();
    }
    return res.message;
  }

  public buyOrEquipOperator(operatorId: string): string {
    const res = buyOrEquipOperator(this.ctx.getProgression(), operatorId);
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      const op = getPlayerModelById(res.next.equippedOperatorId);
      this.ctx.player.setOperator(op, this.ctx.getGameState() !== 'playing');
      this.ctx.weapon.setOperator(op);
      this.ctx.playerAvatar.setOperator(op);
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
      this.ctx.emitHud();
    }
    return res.message;
  }

  public selectPreset(presetIndex: number): string {
    const next = selectLoadoutPreset(this.ctx.getProgression(), presetIndex);
    this.ctx.setProgression(next);
    saveProgression(next);
    if (this.ctx.getModeId() !== 'gun_game') {
      this.ctx.weapon.syncLoadout(next.loadout, true);
      this.ctx.syncAvatarWeapon();
    }
    this.ctx.player.setModifiers(next.equippedPerks, this.ctx.getActiveMutators());
    this.ctx.syncWeaponUpgradesAndPerks();
    this.ctx.audio.playWeaponSwitch();
    this.ctx.onProgressionSync({ ...next });
    this.ctx.emitHud();
    return `Active Loadout: ${next.loadoutPresets[next.activePresetIndex]?.name ?? 'Custom'}`;
  }

  public renamePreset(presetIndex: number, name: string): void {
    const next = renameLoadoutPreset(this.ctx.getProgression(), presetIndex, name);
    this.ctx.setProgression(next);
    saveProgression(next);
    this.ctx.onProgressionSync({ ...next });
  }

  public togglePerk(perkId: PerkId): string {
    const res = togglePerk(this.ctx.getProgression(), perkId);
    this.ctx.setProgression(res.next);
    saveProgression(res.next);
    this.ctx.player.setModifiers(res.next.equippedPerks, this.ctx.getActiveMutators());
    this.ctx.syncWeaponUpgradesAndPerks();
    this.ctx.audio.playWeaponSwitch();
    this.ctx.onProgressionSync({ ...res.next });
    this.ctx.emitHud();
    return res.message;
  }

  public async enterPrestige(): Promise<{ ok: boolean; message: string }> {
    const res = applyPrestige(this.ctx.careerDb.getSnapshot());
    if (!res.ok) {
      return { ok: false, message: 'Reach Rank 9 (12,500 XP) to enter Prestige.' };
    }
    const saved = await this.ctx.careerDb.persist(res.next);
    this.ctx.awardCredits(res.bonusCredits);
    this.ctx.audio.playVictory();
    this.ctx.onCareerSync(saved);
    return {
      ok: true,
      message: `Prestige ${res.prestigeLevel} activated! +$${res.bonusCredits} CR & permanent +${res.prestigeLevel * 15}% rewards.`,
    };
  }

  public async importCloudSave(
    cloudProg: PlayerProgression | null,
    cloudCareer: CareerBundle | null,
  ): Promise<void> {
    if (cloudProg) {
      const next = sanitizeProgression(cloudProg);
      this.ctx.setProgression(next);
      saveProgression(next);
      this.ctx.player.setModifiers(next.equippedPerks, this.ctx.getActiveMutators());
      this.ctx.syncWeaponUpgradesAndPerks();
      this.ctx.weapon.setWeaponConfigs(next.weaponConfigs);
      this.ctx.weapon.syncLoadout(next.loadout, false);
      this.ctx.onProgressionSync({ ...next });
    }
    if (cloudCareer) {
      const sanitizedCareer = sanitizeCareerBundle(
        cloudCareer,
        this.ctx.careerDb.getSnapshot().storageEngine,
      );
      const saved = await this.ctx.careerDb.persist(sanitizedCareer);
      this.ctx.onCareerSync(saved);
    }
  }

  public buyUpgrade(upgrade: 'extendedMags' | 'sleightOfHand'): string {
    const res = buyUpgrade(this.ctx.getProgression(), upgrade);
    if (res.ok) {
      this.ctx.setProgression(res.next);
      saveProgression(res.next);
      this.ctx.syncWeaponUpgradesAndPerks();
      this.ctx.audio.playStoreBuy();
      this.ctx.onProgressionSync({ ...res.next });
      this.ctx.emitHud();
    }
    return res.message;
  }

  public buyConsumable(kind: 'armorRefill' | 'medkitHeal' | 'ammoResupply'): string {
    const prog = this.ctx.getProgression();
    const price = UPGRADE_PRICES[kind];
    if (prog.credits < price) return 'Insufficient credits';

    if (kind === 'armorRefill') {
      if (!this.ctx.player.addArmor(this.ctx.player.maxArmor)) return 'Armor already full';
    } else if (kind === 'medkitHeal') {
      if (!this.ctx.player.heal(50)) return 'Health already full';
    } else {
      if (!this.ctx.weapon.addReserveAmmoToAll(1.0)) return 'Ammo reserves already full';
    }

    const next = { ...prog, credits: prog.credits - price };
    this.ctx.setProgression(next);
    saveProgression(next);
    this.ctx.audio.playStoreBuy();
    this.ctx.onProgressionSync({ ...next });
    this.ctx.emitHud();
    return kind === 'armorRefill'
      ? 'Ballistic Armor refilled'
      : kind === 'medkitHeal'
        ? '+50 Health restored'
        : 'All weapon ammo refilled';
  }

  public buyActiveWeaponAmmo(isAuto = false): { ok: boolean; message: string } {
    const prog = this.ctx.getProgression();
    const def = this.ctx.weapon.getActiveDefinition();
    const price = getAmmoPackPrice(def.category);
    const rounds = getAmmoPackRounds(def);
    if (prog.credits < price) {
      if (!isAuto) {
        this.ctx.audio.playEmptyClick();
        this.ctx.showPickupNotice(`NEED $${price} CR FOR ${def.name.toUpperCase()} AMMO`);
      }
      return { ok: false, message: `Need $${price} CR for ${def.name} ammo` };
    }
    const added = this.ctx.weapon.refillActiveWeaponReserve(rounds, true, this.ctx.audio);
    if (added <= 0) {
      return { ok: false, message: `${def.name} ammo reserve already full` };
    }
    const next = { ...prog, credits: prog.credits - price };
    this.ctx.setProgression(next);
    saveProgression(next);
    this.ctx.audio.playStoreBuy();
    this.ctx.onProgressionSync({ ...next });
    const notice = isAuto
      ? `AUTO-RESUPPLY: +${added} RDS (-$${price} CR)`
      : `AMMO PURCHASED: +${added} RDS (-$${price} CR)`;
    this.ctx.showPickupNotice(notice);
    this.ctx.emitHud();
    return { ok: true, message: notice };
  }

  public async updateCallsign(callsign: string): Promise<void> {
    const saved = await this.ctx.careerDb.setCallsign(callsign);
    this.ctx.onCareerSync(saved);
  }

  public async claimContract(contractId: string): Promise<string> {
    const snap = this.ctx.careerDb.getSnapshot();
    const res = claimDailyContract(snap, contractId);
    if (!res.ok) return 'Contract not ready to claim';
    const saved = await this.ctx.careerDb.persist(res.next);
    this.ctx.awardCredits(res.credits);
    this.ctx.audio.playWaveClear();
    this.ctx.onCareerSync(saved);
    return `Claimed +$${res.credits} CR & +${res.xp} XP`;
  }

  public exportCareerJson(): string {
    return this.ctx.careerDb.exportJson();
  }

  public async importCareerJson(rawJson: string): Promise<string> {
    const res = await this.ctx.careerDb.importJson(rawJson);
    this.ctx.onCareerSync(res.bundle);
    if (res.ok) this.ctx.audio.playStoreBuy();
    return res.message;
  }
}
