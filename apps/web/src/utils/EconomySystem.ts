import {
  CAMO_OPTIONS,
  MAG_ATTACHMENTS,
  MUZZLE_ATTACHMENTS,
  OPTIC_ATTACHMENTS,
  RAIL_ATTACHMENTS,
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
  CamoId,
  GadgetType,
  LoadoutPreset,
  MagAttachmentId,
  MuzzleAttachmentId,
  OpticAttachmentId,
  PerkId,
  PlayerProgression,
  RailAttachmentId,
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

const VALID_OPTICS = new Set<string>(OPTIC_ATTACHMENTS.map((o) => o.id));
const VALID_MUZZLES = new Set<string>(MUZZLE_ATTACHMENTS.map((m) => m.id));
const VALID_MAGS = new Set<string>(MAG_ATTACHMENTS.map((m) => m.id));
const VALID_RAILS = new Set<string>(RAIL_ATTACHMENTS.map((r) => r.id));
const VALID_CAMOS = new Set<string>(CAMO_OPTIONS.map((c) => c.id));

const VALID_THROWABLES: readonly ThrowableType[] = [
  'frag',
  'flash',
  'smoke',
  'thermite',
  'cryo',
  'cluster',
  'emp',
  'sensor',
];

function sanitizeCount(val: unknown, fallback: number, min = 0, max = 99): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function sanitizeProgression(parsed: Partial<PlayerProgression>): PlayerProgression {
  const def = createDefaultProgression();
  const safeObj = isPlainRecord(parsed) ? (parsed as Partial<PlayerProgression>) : {};
  const unlockedWeapons =
    Array.isArray(safeObj.unlockedWeapons) && safeObj.unlockedWeapons.length > 0
      ? Array.from(
          new Set([
            ...def.unlockedWeapons,
            ...safeObj.unlockedWeapons.filter(
              (w): w is string => typeof w === 'string' && w.length > 0,
            ),
          ]),
        )
      : def.unlockedWeapons;
  const loadout: [string, string, string] =
    Array.isArray(safeObj.loadout) && safeObj.loadout.length === 3
      ? [
          typeof safeObj.loadout[0] === 'string' && safeObj.loadout[0]
            ? safeObj.loadout[0]
            : def.loadout[0],
          typeof safeObj.loadout[1] === 'string' && safeObj.loadout[1]
            ? safeObj.loadout[1]
            : def.loadout[1],
          typeof safeObj.loadout[2] === 'string' && safeObj.loadout[2]
            ? safeObj.loadout[2]
            : def.loadout[2],
        ]
      : def.loadout;
  const defaultPresets = createDefaultLoadoutPresets(loadout);
  const loadoutPresets: LoadoutPreset[] =
    Array.isArray(safeObj.loadoutPresets) && safeObj.loadoutPresets.length === 4
      ? safeObj.loadoutPresets.map((p, idx) => ({
          id: typeof p?.id === 'string' ? p.id : `preset_${idx}`,
          name:
            typeof p?.name === 'string' && p.name.trim().length > 0
              ? p.name.trim().slice(0, 22)
              : defaultPresets[idx].name,
          loadout:
            Array.isArray(p?.loadout) && p.loadout.length === 3
              ? [
                  typeof p.loadout[0] === 'string' && p.loadout[0]
                    ? p.loadout[0]
                    : defaultPresets[idx].loadout[0],
                  typeof p.loadout[1] === 'string' && p.loadout[1]
                    ? p.loadout[1]
                    : defaultPresets[idx].loadout[1],
                  typeof p.loadout[2] === 'string' && p.loadout[2]
                    ? p.loadout[2]
                    : defaultPresets[idx].loadout[2],
                ]
              : defaultPresets[idx].loadout,
          perks: sanitizePerks(p?.perks),
        }))
      : defaultPresets;
  const activePresetIndex =
    typeof safeObj.activePresetIndex === 'number' &&
    Number.isFinite(safeObj.activePresetIndex) &&
    safeObj.activePresetIndex >= 0 &&
    safeObj.activePresetIndex < 4
      ? Math.floor(safeObj.activePresetIndex)
      : 0;
  const equippedPerks = Array.isArray(safeObj.equippedPerks)
    ? sanitizePerks(safeObj.equippedPerks)
    : loadoutPresets[activePresetIndex].perks;

  const levelStars: Record<number, number> = {};
  if (isPlainRecord(safeObj.levelStars)) {
    for (const [k, v] of Object.entries(safeObj.levelStars)) {
      const lv = Math.floor(Number(k));
      const stars = Math.floor(Number(v));
      if (
        Number.isFinite(lv) &&
        Number.isFinite(stars) &&
        lv >= 1 &&
        lv <= 10 &&
        stars >= 1 &&
        stars <= 3
      ) {
        levelStars[lv] = stars;
      }
    }
  }

  const weaponConfigs: Record<string, WeaponCustomization> = {};
  if (isPlainRecord(safeObj.weaponConfigs)) {
    for (const [wId, rawCfg] of Object.entries(safeObj.weaponConfigs)) {
      if (!wId || !isPlainRecord(rawCfg)) continue;
      weaponConfigs[wId] = {
        optic: (typeof rawCfg.optic === 'string' && VALID_OPTICS.has(rawCfg.optic)
          ? rawCfg.optic
          : 'default') as OpticAttachmentId,
        muzzle: (typeof rawCfg.muzzle === 'string' && VALID_MUZZLES.has(rawCfg.muzzle)
          ? rawCfg.muzzle
          : 'default') as MuzzleAttachmentId,
        mag: (typeof rawCfg.mag === 'string' && VALID_MAGS.has(rawCfg.mag)
          ? rawCfg.mag
          : 'default') as MagAttachmentId,
        rail: (typeof rawCfg.rail === 'string' && VALID_RAILS.has(rawCfg.rail)
          ? rawCfg.rail
          : 'default') as RailAttachmentId,
        camo: (typeof rawCfg.camo === 'string' && VALID_CAMOS.has(rawCfg.camo)
          ? rawCfg.camo
          : 'default') as CamoId,
      };
    }
  }

  const weaponKills: Record<string, number> = {};
  if (isPlainRecord(safeObj.weaponKills)) {
    for (const [wId, rawKills] of Object.entries(safeObj.weaponKills)) {
      if (!wId || typeof rawKills !== 'number' || !Number.isFinite(rawKills) || rawKills < 0) {
        continue;
      }
      weaponKills[wId] = Math.floor(rawKills);
    }
  }

  const safeThrowables: Record<string, unknown> = isPlainRecord(safeObj.throwables)
    ? safeObj.throwables
    : {};
  const safeGadgets: Record<string, unknown> = isPlainRecord(safeObj.gadgets)
    ? safeObj.gadgets
    : {};

  return {
    credits:
      typeof safeObj.credits === 'number' && Number.isFinite(safeObj.credits)
        ? Math.max(0, Math.floor(safeObj.credits))
        : def.credits,
    unlockedWeapons,
    unlockedOperators:
      Array.isArray(safeObj.unlockedOperators) && safeObj.unlockedOperators.length > 0
        ? Array.from(
            new Set([
              'vanguard',
              ...safeObj.unlockedOperators.filter(
                (op): op is string => typeof op === 'string' && op.length > 0,
              ),
            ]),
          )
        : def.unlockedOperators,
    equippedOperatorId:
      typeof safeObj.equippedOperatorId === 'string' && safeObj.equippedOperatorId.length > 0
        ? safeObj.equippedOperatorId
        : def.equippedOperatorId,
    loadout,
    loadoutPresets,
    activePresetIndex,
    equippedPerks,
    levelStars,
    bootCampCompleted: Boolean(safeObj.bootCampCompleted),
    throwables: {
      frag: sanitizeCount(safeThrowables.frag, def.throwables.frag, 0, 20),
      flash: sanitizeCount(safeThrowables.flash, def.throwables.flash, 0, 20),
      smoke: sanitizeCount(safeThrowables.smoke, def.throwables.smoke, 0, 20),
      thermite: sanitizeCount(safeThrowables.thermite, def.throwables.thermite, 0, 20),
      cryo: sanitizeCount(safeThrowables.cryo, def.throwables.cryo, 0, 20),
      cluster: sanitizeCount(safeThrowables.cluster, def.throwables.cluster, 0, 20),
      emp: sanitizeCount(safeThrowables.emp, def.throwables.emp, 0, 20),
      sensor: sanitizeCount(safeThrowables.sensor, def.throwables.sensor, 0, 20),
    },
    activeThrowable: VALID_THROWABLES.includes(safeObj.activeThrowable as ThrowableType)
      ? (safeObj.activeThrowable as ThrowableType)
      : def.activeThrowable,
    gadgets: {
      turret: sanitizeCount(safeGadgets.turret, def.gadgets.turret, 0, 20),
      uav: sanitizeCount(safeGadgets.uav, def.gadgets.uav, 0, 20),
      claymore: sanitizeCount(safeGadgets.claymore, def.gadgets.claymore, 0, 20),
      orbital: sanitizeCount(safeGadgets.orbital, def.gadgets.orbital, 0, 20),
    },
    armorPlates: sanitizeCount(safeObj.armorPlates, def.armorPlates, 0, MAX_ARMOR_PLATES),
    selfReviveKits: sanitizeCount(
      safeObj.selfReviveKits,
      def.selfReviveKits,
      0,
      MAX_SELF_REVIVE_KITS,
    ),
    unlockedAttachments: Array.isArray(safeObj.unlockedAttachments)
      ? safeObj.unlockedAttachments.filter((s): s is string => typeof s === 'string')
      : [],
    weaponConfigs,
    weaponKills,
    upgrades: {
      extendedMags: Boolean(safeObj.upgrades?.extendedMags),
      sleightOfHand: Boolean(safeObj.upgrades?.sleightOfHand),
    },
    highestLevel: sanitizeCount(safeObj.highestLevel, 1, 1, 10),
    bestScore: sanitizeCount(safeObj.bestScore, 0, 0, 2_000_000_000),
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
    idx === prog.activePresetIndex
      ? { ...preset, loadout: [...loadout] as [string, string, string] }
      : preset,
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

  const alreadyOwned = itemId === 'default' || price <= 0 || prog.unlockedAttachments.includes(key);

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

export function recordWeaponKill(prog: PlayerProgression, weaponId: string): PlayerProgression {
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

export function buyArmorPlate(prog: PlayerProgression): {
  ok: boolean;
  next: PlayerProgression;
  message: string;
} {
  const cur = prog.armorPlates ?? 0;
  if (cur >= MAX_ARMOR_PLATES) {
    return {
      ok: false,
      next: prog,
      message: `Armor Plates full (${MAX_ARMOR_PLATES}/${MAX_ARMOR_PLATES})`,
    };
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

export function buySelfReviveKit(prog: PlayerProgression): {
  ok: boolean;
  next: PlayerProgression;
  message: string;
} {
  const cur = prog.selfReviveKits ?? 0;
  if (cur >= MAX_SELF_REVIVE_KITS) {
    return {
      ok: false,
      next: prog,
      message: `Self-Revive Kits full (${MAX_SELF_REVIVE_KITS}/${MAX_SELF_REVIVE_KITS})`,
    };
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
