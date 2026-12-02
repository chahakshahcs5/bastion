import {
  getGadgetById,
  getWeaponCustomization,
  makeAttachmentKey,
} from '../data/AttachmentsCatalog';
import {
  createDefaultLoadoutPresets,
  MAX_EQUIPPED_PERKS,
  sanitizePerks,
} from '../data/PerksAndMutators';
import { getPlayerModelById } from '../data/PlayerModels';
import { getThrowableById } from '../data/ThrowablesCatalog';
import { getWeaponById } from '../data/WeaponsCatalog';
import type {
  GadgetType,
  LoadoutPreset,
  PerkId,
  PlayerProgression,
  ThrowableType,
  WeaponCategory,
  WeaponCustomization,
  WeaponDefinition,
} from '../types/game';

const PROGRESSION_STORAGE_KEY = 'bastion_progression_v2';

export const UPGRADE_PRICES = {
  armorRefill: 200,
  medkitHeal: 150,
  ammoResupply: 120,
  armorPlate: 120,
  selfReviveKit: 400,
  extendedMags: 1100,
  sleightOfHand: 1250,
} as const;

export const MAX_ARMOR_PLATES = 5;
export const MAX_SELF_REVIVE_KITS = 2;

export const AMMO_PACK_PRICES: Record<WeaponCategory, number> = {
  pistol: 45,
  smg: 55,
  assault: 75,
  shotgun: 80,
  lmg: 110,
  sniper: 115,
};

export function getAmmoPackPrice(category: WeaponCategory): number {
  return AMMO_PACK_PRICES[category] ?? 75;
}

export function getAmmoPackRounds(def: WeaponDefinition): number {
  return Math.max(def.magSize * 2, Math.round(def.maxReserve * 0.5));
}

export function createDefaultProgression(): PlayerProgression {
  const defaultLoadout: [string, string, string] = ['m41_carbine', 'p220_sidearm', 'mp9_viper'];
  return {
    credits: 1400, // Tactical stipend so players can try weapons, attachments, and gadgets early
    unlockedWeapons: ['m41_carbine', 'p220_sidearm', 'mp9_viper'],
    unlockedOperators: ['vanguard'],
    equippedOperatorId: 'vanguard',
    loadout: defaultLoadout,
    loadoutPresets: createDefaultLoadoutPresets(defaultLoadout),
    activePresetIndex: 0,
    equippedPerks: ['fast_regen', 'scavenger'],
    levelStars: {},
    bootCampCompleted: false,
    throwables: {
      frag: 2,
      flash: 1,
      smoke: 1,
      thermite: 1,
      cryo: 1,
      cluster: 0,
      emp: 1,
      sensor: 1,
    },
    activeThrowable: 'frag',
    gadgets: {
      turret: 1,
      uav: 1,
      claymore: 1,
      orbital: 0,
    },
    armorPlates: 2,
    selfReviveKits: 1,
    unlockedAttachments: [],
    weaponConfigs: {},
    weaponKills: {},
    upgrades: {
      extendedMags: false,
      sleightOfHand: false,
    },
    highestLevel: 1,
    bestScore: 0,
  };
}

export function loadProgression(): PlayerProgression {
  const def = createDefaultProgression();
  try {
    const raw = localStorage.getItem(PROGRESSION_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<PlayerProgression>;
    return sanitizeProgression(parsed);
  } catch {
    return def;
  }
}

export function sanitizeProgression(parsed: Partial<PlayerProgression>): PlayerProgression {
  const def = createDefaultProgression();
  const unlockedWeapons =
    Array.isArray(parsed.unlockedWeapons) && parsed.unlockedWeapons.length > 0
      ? Array.from(new Set([...def.unlockedWeapons, ...parsed.unlockedWeapons]))
      : def.unlockedWeapons;
  const loadout: [string, string, string] =
    Array.isArray(parsed.loadout) && parsed.loadout.length === 3
      ? [parsed.loadout[0], parsed.loadout[1], parsed.loadout[2]]
      : def.loadout;
  const defaultPresets = createDefaultLoadoutPresets(loadout);
  const loadoutPresets: LoadoutPreset[] =
    Array.isArray(parsed.loadoutPresets) && parsed.loadoutPresets.length === 4
      ? parsed.loadoutPresets.map((p, idx) => ({
          id: typeof p?.id === 'string' ? p.id : `preset_${idx}`,
          name:
            typeof p?.name === 'string' && p.name.trim().length > 0
              ? p.name.trim().slice(0, 22)
              : defaultPresets[idx].name,
          loadout:
            Array.isArray(p?.loadout) && p.loadout.length === 3
              ? [p.loadout[0], p.loadout[1], p.loadout[2]]
              : defaultPresets[idx].loadout,
          perks: sanitizePerks(p?.perks),
        }))
      : defaultPresets;
  const activePresetIndex =
    typeof parsed.activePresetIndex === 'number' &&
    parsed.activePresetIndex >= 0 &&
    parsed.activePresetIndex < 4
      ? Math.floor(parsed.activePresetIndex)
      : 0;
  const equippedPerks =
    Array.isArray(parsed.equippedPerks)
      ? sanitizePerks(parsed.equippedPerks)
      : loadoutPresets[activePresetIndex].perks;

  const levelStars: Record<number, number> = {};
  if (parsed.levelStars && typeof parsed.levelStars === 'object') {
    for (const [k, v] of Object.entries(parsed.levelStars)) {
      const lv = Math.floor(Number(k));
      const stars = Math.floor(Number(v));
      if (lv >= 1 && lv <= 10 && stars >= 1 && stars <= 3) {
        levelStars[lv] = stars;
      }
    }
  }

  return {
    credits:
      typeof parsed.credits === 'number' && Number.isFinite(parsed.credits)
        ? Math.max(0, Math.floor(parsed.credits))
        : def.credits,
    unlockedWeapons,
    unlockedOperators:
      Array.isArray(parsed.unlockedOperators) && parsed.unlockedOperators.length > 0
        ? Array.from(new Set(['vanguard', ...parsed.unlockedOperators]))
        : def.unlockedOperators,
    equippedOperatorId:
      typeof parsed.equippedOperatorId === 'string'
        ? parsed.equippedOperatorId
        : def.equippedOperatorId,
    loadout,
    loadoutPresets,
    activePresetIndex,
    equippedPerks,
    levelStars,
    bootCampCompleted: Boolean(parsed.bootCampCompleted),
    throwables: {
      frag:
        typeof parsed.throwables?.frag === 'number'
          ? parsed.throwables.frag
          : def.throwables.frag,
      flash:
        typeof parsed.throwables?.flash === 'number'
          ? parsed.throwables.flash
          : def.throwables.flash,
      smoke:
        typeof parsed.throwables?.smoke === 'number'
          ? parsed.throwables.smoke
          : def.throwables.smoke,
      thermite:
        typeof parsed.throwables?.thermite === 'number'
          ? parsed.throwables.thermite
          : def.throwables.thermite,
      cryo:
        typeof parsed.throwables?.cryo === 'number'
          ? parsed.throwables.cryo
          : def.throwables.cryo,
      cluster:
        typeof parsed.throwables?.cluster === 'number'
          ? parsed.throwables.cluster
          : def.throwables.cluster,
      emp:
        typeof parsed.throwables?.emp === 'number'
          ? parsed.throwables.emp
          : def.throwables.emp,
      sensor:
        typeof parsed.throwables?.sensor === 'number'
          ? parsed.throwables.sensor
          : def.throwables.sensor,
    },
    activeThrowable: parsed.activeThrowable ?? def.activeThrowable,
    gadgets: {
      turret:
        typeof parsed.gadgets?.turret === 'number'
          ? parsed.gadgets.turret
          : def.gadgets.turret,
      uav:
        typeof parsed.gadgets?.uav === 'number' ? parsed.gadgets.uav : def.gadgets.uav,
      claymore:
        typeof parsed.gadgets?.claymore === 'number'
          ? parsed.gadgets.claymore
          : def.gadgets.claymore,
      orbital:
        typeof parsed.gadgets?.orbital === 'number'
          ? parsed.gadgets.orbital
          : def.gadgets.orbital,
    },
    armorPlates:
      typeof parsed.armorPlates === 'number' && Number.isFinite(parsed.armorPlates)
        ? Math.max(0, Math.min(MAX_ARMOR_PLATES, Math.floor(parsed.armorPlates)))
        : def.armorPlates,
    selfReviveKits:
      typeof parsed.selfReviveKits === 'number' && Number.isFinite(parsed.selfReviveKits)
        ? Math.max(0, Math.min(MAX_SELF_REVIVE_KITS, Math.floor(parsed.selfReviveKits)))
        : def.selfReviveKits,
    unlockedAttachments: Array.isArray(parsed.unlockedAttachments)
      ? parsed.unlockedAttachments.filter((s): s is string => typeof s === 'string')
      : [],
    weaponConfigs:
      parsed.weaponConfigs && typeof parsed.weaponConfigs === 'object'
        ? (parsed.weaponConfigs as Record<string, WeaponCustomization>)
        : {},
    weaponKills:
      parsed.weaponKills && typeof parsed.weaponKills === 'object'
        ? (parsed.weaponKills as Record<string, number>)
        : {},
    upgrades: {
      extendedMags: Boolean(parsed.upgrades?.extendedMags),
      sleightOfHand: Boolean(parsed.upgrades?.sleightOfHand),
    },
    highestLevel:
      typeof parsed.highestLevel === 'number'
        ? Math.max(1, Math.min(10, Math.floor(parsed.highestLevel)))
        : 1,
    bestScore:
      typeof parsed.bestScore === 'number'
        ? Math.max(0, Math.floor(parsed.bestScore))
        : 0,
  };
}

export function saveProgression(prog: PlayerProgression): void {
  try {
    localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(prog));
  } catch {
    // Ignore storage errors in sandboxed iframes
  }
}

export function buyWeapon(
  prog: PlayerProgression,
  weaponId: string,
): { ok: boolean; next: PlayerProgression; message: string } {
  const weapon = getWeaponById(weaponId);
  if (prog.unlockedWeapons.includes(weapon.id)) {
    return { ok: true, next: prog, message: `${weapon.name} already owned` };
  }
  if (prog.credits < weapon.price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  const next: PlayerProgression = {
    ...prog,
    credits: prog.credits - weapon.price,
    unlockedWeapons: [...prog.unlockedWeapons, weapon.id],
  };
  return { ok: true, next, message: `Purchased ${weapon.name}` };
}

export function equipWeaponToSlot(
  prog: PlayerProgression,
  weaponId: string,
  slotIndex: 0 | 1 | 2,
): { ok: boolean; next: PlayerProgression } {
  if (!prog.unlockedWeapons.includes(weaponId)) {
    return { ok: false, next: prog };
  }
  const loadout: [string, string, string] = [...prog.loadout] as [string, string, string];
  loadout[slotIndex] = weaponId;
  const presets = prog.loadoutPresets.map((preset, idx) =>
    idx === prog.activePresetIndex ? { ...preset, loadout: [...loadout] as [string, string, string] } : preset,
  );
  return { ok: true, next: { ...prog, loadout, loadoutPresets: presets } };
}

export function selectLoadoutPreset(
  prog: PlayerProgression,
  presetIndex: number,
): PlayerProgression {
  const idx = Math.max(0, Math.min(prog.loadoutPresets.length - 1, Math.floor(presetIndex)));
  const preset = prog.loadoutPresets[idx];
  if (!preset) return prog;
  // Ensure preset weapons are owned; fall back to defaults if not
  const resolvedLoadout: [string, string, string] = [
    prog.unlockedWeapons.includes(preset.loadout[0]) ? preset.loadout[0] : 'm41_carbine',
    prog.unlockedWeapons.includes(preset.loadout[1]) ? preset.loadout[1] : 'p220_sidearm',
    prog.unlockedWeapons.includes(preset.loadout[2]) ? preset.loadout[2] : 'mp9_viper',
  ];
  return {
    ...prog,
    activePresetIndex: idx,
    loadout: resolvedLoadout,
    equippedPerks: sanitizePerks(preset.perks),
  };
}

export function renameLoadoutPreset(
  prog: PlayerProgression,
  presetIndex: number,
  rawName: string,
): PlayerProgression {
  const clean = rawName.trim().slice(0, 22);
  if (!clean) return prog;
  const presets = prog.loadoutPresets.map((p, idx) =>
    idx === presetIndex ? { ...p, name: clean } : p,
  );
  return { ...prog, loadoutPresets: presets };
}

export function togglePerk(
  prog: PlayerProgression,
  perkId: PerkId,
): { ok: boolean; next: PlayerProgression; message: string } {
  const current = [...prog.equippedPerks];
  let nextPerks: PerkId[];
  let message: string;
  if (current.includes(perkId)) {
    nextPerks = current.filter((p) => p !== perkId);
    message = `Unequipped ${perkId.replace(/_/g, ' ')}`;
  } else if (current.length < MAX_EQUIPPED_PERKS) {
    nextPerks = [...current, perkId];
    message = `Equipped ${perkId.replace(/_/g, ' ')}`;
  } else {
    // Replace oldest slot seamlessly so player can swap without extra click
    nextPerks = [current[1], perkId];
    message = `Swapped perk to ${perkId.replace(/_/g, ' ')}`;
  }
  const presets = prog.loadoutPresets.map((preset, idx) =>
    idx === prog.activePresetIndex ? { ...preset, perks: nextPerks } : preset,
  );
  return {
    ok: true,
    next: { ...prog, equippedPerks: nextPerks, loadoutPresets: presets },
    message,
  };
}

export function recordLevelStars(
  prog: PlayerProgression,
  levelNumber: number,
  starsEarned: number,
): { next: PlayerProgression; bonusCredits: number; improved: boolean } {
  const lv = Math.max(1, Math.min(10, Math.floor(levelNumber)));
  const clampedStars = Math.max(0, Math.min(3, Math.floor(starsEarned)));
  const prevStars = prog.levelStars[lv] ?? 0;
  if (clampedStars <= prevStars) {
    return { next: prog, bonusCredits: 0, improved: false };
  }
  const gainedStars = clampedStars - prevStars;
  const bonusCredits = gainedStars * 100;
  return {
    next: {
      ...prog,
      credits: prog.credits + bonusCredits,
      levelStars: {
        ...prog.levelStars,
        [lv]: clampedStars,
      },
    },
    bonusCredits,
    improved: true,
  };
}

export function buyThrowable(
  prog: PlayerProgression,
  type: ThrowableType,
): { ok: boolean; next: PlayerProgression; message: string } {
  const def = getThrowableById(type);
  const current = prog.throwables[type] ?? 0;
  if (current >= def.maxCarry) {
    return { ok: false, next: prog, message: `${def.name} capacity full` };
  }
  if (prog.credits < def.price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  const next: PlayerProgression = {
    ...prog,
    credits: prog.credits - def.price,
    throwables: {
      ...prog.throwables,
      [type]: current + 1,
    },
    activeThrowable: type,
  };
  return { ok: true, next, message: `Bought +1 ${def.name}` };
}

export function buyGadget(
  prog: PlayerProgression,
  type: GadgetType,
): { ok: boolean; next: PlayerProgression; message: string } {
  const def = getGadgetById(type);
  const current = prog.gadgets[type] ?? 0;
  if (current >= def.maxCarry) {
    return { ok: false, next: prog, message: `${def.name} capacity full (${def.maxCarry})` };
  }
  if (prog.credits < def.price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  const next: PlayerProgression = {
    ...prog,
    credits: prog.credits - def.price,
    gadgets: {
      ...prog.gadgets,
      [type]: current + 1,
    },
  };
  return { ok: true, next, message: `Purchased +1 ${def.name}` };
}

export function buyOrEquipAttachment(
  prog: PlayerProgression,
  weaponId: string,
  slot: keyof WeaponCustomization,
  itemId: string,
  price: number,
  masteryKillsRequired = 0,
): { ok: boolean; next: PlayerProgression; message: string } {
  const currentCfg = getWeaponCustomization(prog.weaponConfigs, weaponId);
  const key = makeAttachmentKey(slot, itemId);
  const weaponKills = prog.weaponKills[weaponId] ?? 0;

  if (masteryKillsRequired > 0 && weaponKills < masteryKillsRequired) {
    return {
      ok: false,
      next: prog,
      message: `Requires ${masteryKillsRequired} kills with this weapon (${weaponKills}/${masteryKillsRequired})`,
    };
  }

  const alreadyOwned =
    itemId === 'default' ||
    price <= 0 ||
    prog.unlockedAttachments.includes(key);

  if (alreadyOwned) {
    const nextCfg: WeaponCustomization = {
      ...currentCfg,
      [slot]: itemId,
    };
    return {
      ok: true,
      next: {
        ...prog,
        weaponConfigs: {
          ...prog.weaponConfigs,
          [weaponId]: nextCfg,
        },
      },
      message: `Equipped ${slot.toUpperCase()}: ${itemId.replace(/_/g, ' ')}`,
    };
  }

  if (prog.credits < price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }

  const nextCfg: WeaponCustomization = {
    ...currentCfg,
    [slot]: itemId,
  };
  return {
    ok: true,
    next: {
      ...prog,
      credits: prog.credits - price,
      unlockedAttachments: [...prog.unlockedAttachments, key],
      weaponConfigs: {
        ...prog.weaponConfigs,
        [weaponId]: nextCfg,
      },
    },
    message: `Unlocked & Equipped ${itemId.replace(/_/g, ' ')}`,
  };
}

export function recordWeaponKill(
  prog: PlayerProgression,
  weaponId: string,
): PlayerProgression {
  return {
    ...prog,
    weaponKills: {
      ...prog.weaponKills,
      [weaponId]: (prog.weaponKills[weaponId] ?? 0) + 1,
    },
  };
}

export function buyOrEquipOperator(
  prog: PlayerProgression,
  operatorId: string,
): { ok: boolean; next: PlayerProgression; message: string } {
  const op = getPlayerModelById(operatorId);
  if (prog.unlockedOperators.includes(op.id)) {
    return {
      ok: true,
      next: { ...prog, equippedOperatorId: op.id },
      message: `Equipped ${op.name}`,
    };
  }
  if (prog.credits < op.price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  const next: PlayerProgression = {
    ...prog,
    credits: prog.credits - op.price,
    unlockedOperators: [...prog.unlockedOperators, op.id],
    equippedOperatorId: op.id,
  };
  return { ok: true, next, message: `Unlocked & Equipped ${op.name}` };
}

export function buyUpgrade(
  prog: PlayerProgression,
  upgrade: 'extendedMags' | 'sleightOfHand',
): { ok: boolean; next: PlayerProgression; message: string } {
  if (prog.upgrades[upgrade]) {
    return { ok: false, next: prog, message: 'Already unlocked' };
  }
  const price = UPGRADE_PRICES[upgrade];
  if (prog.credits < price) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  const next: PlayerProgression = {
    ...prog,
    credits: prog.credits - price,
    upgrades: {
      ...prog.upgrades,
      [upgrade]: true,
    },
  };
  return {
    ok: true,
    next,
    message:
      upgrade === 'extendedMags'
        ? 'Extended Mags (+25%) unlocked'
        : 'Sleight of Hand (+20%) unlocked',
  };
}

export function buyArmorPlate(
  prog: PlayerProgression,
): { ok: boolean; next: PlayerProgression; message: string } {
  const cur = prog.armorPlates ?? 0;
  if (cur >= MAX_ARMOR_PLATES) {
    return { ok: false, next: prog, message: `Armor Plates full (${MAX_ARMOR_PLATES}/${MAX_ARMOR_PLATES})` };
  }
  if (prog.credits < UPGRADE_PRICES.armorPlate) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  return {
    ok: true,
    next: {
      ...prog,
      credits: prog.credits - UPGRADE_PRICES.armorPlate,
      armorPlates: cur + 1,
    },
    message: `Bought +1 Ballistic Armor Plate (${cur + 1}/${MAX_ARMOR_PLATES})`,
  };
}

export function buySelfReviveKit(
  prog: PlayerProgression,
): { ok: boolean; next: PlayerProgression; message: string } {
  const cur = prog.selfReviveKits ?? 0;
  if (cur >= MAX_SELF_REVIVE_KITS) {
    return { ok: false, next: prog, message: `Self-Revive Kits full (${MAX_SELF_REVIVE_KITS}/${MAX_SELF_REVIVE_KITS})` };
  }
  if (prog.credits < UPGRADE_PRICES.selfReviveKit) {
    return { ok: false, next: prog, message: 'Insufficient credits' };
  }
  return {
    ok: true,
    next: {
      ...prog,
      credits: prog.credits - UPGRADE_PRICES.selfReviveKit,
      selfReviveKits: cur + 1,
    },
    message: `Bought +1 Self-Revive Kit (${cur + 1}/${MAX_SELF_REVIVE_KITS})`,
  };
}
