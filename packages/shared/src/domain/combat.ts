export type WeaponCategory = 'assault' | 'smg' | 'shotgun' | 'sniper' | 'lmg' | 'pistol';

export type FireMode = 'auto' | 'semi' | 'burst';

export type ScopeType =
  'iron' | 'reddot' | 'holo' | 'acog' | 'dmr' | 'sniper' | 'hybrid' | 'thermal';

export type ThrowableType =
  'frag' | 'flash' | 'smoke' | 'thermite' | 'cryo' | 'cluster' | 'emp' | 'sensor';

export type GadgetType = 'turret' | 'uav' | 'claymore' | 'orbital';

export type OpticAttachmentId =
  'default' | 'iron' | 'holo' | 'acog' | 'hybrid3x' | 'sniper6x' | 'variable8x' | 'thermal4x';

export type MuzzleAttachmentId = 'default' | 'suppressor' | 'compensator';
export type MagAttachmentId = 'default' | 'extended' | 'fastmag';
export type RailAttachmentId = 'default' | 'laser' | 'foregrip';

export type CamoId =
  | 'default'
  | 'desert_tan'
  | 'arctic_digital'
  | 'crimson_carbon'
  | 'emerald_viper'
  | 'cobalt_chrome'
  | 'obsidian_gold'
  | 'gold_24k'
  | 'obsidian_pulse'
  | 'carbon_weave'
  | 'damascus_steel'
  | 'tactical_camo'
  | 'desert_storm';

export interface WeaponCustomization {
  optic: OpticAttachmentId;
  muzzle: MuzzleAttachmentId;
  mag: MagAttachmentId;
  rail: RailAttachmentId;
  camo: CamoId;
}

export type EnemyArchetype =
  | 'trooper'
  | 'rusher'
  | 'marksman'
  | 'heavy'
  | 'drone'
  | 'medic'
  | 'cryo'
  | 'pyro'
  | 'stalker'
  | 'striker_drone';

export type EnemyFSMState =
  'PATROL' | 'ALERT' | 'CHASE' | 'WINDUP' | 'ATTACK' | 'STRAFE' | 'STUNNED' | 'DEAD' | 'RESPAWN';

export type ElementalModId = 'none' | 'incendiary' | 'cryo' | 'shock';
export type OverclockElement = 'none' | 'incendiary' | 'cryo' | 'shock';

export interface WeaponDefinition {
  id: string;
  name: string;
  category: WeaponCategory;
  fireMode: FireMode;
  damage: number;
  headshotMult: number;
  pellets: number;
  rpm: number;
  magSize: number;
  startReserve: number;
  maxReserve: number;
  reloadTime: number;
  spreadHip: number;
  spreadAds: number;
  recoilPitch: number;
  recoilYaw: number;
  falloffStart: number;
  falloffEnd: number;
  scopeType: ScopeType;
  zoomFovMult: number;
  zoomLevels?: number[];
  suppressed?: boolean;
  laserSight?: boolean;
  penetrationPower?: number;
  specialMechanic?: 'homing' | 'beam' | 'shield' | 'katana';
  supportsAkimbo?: boolean;
  altFireKind?: 'fire_mode' | 'grenade_launcher' | 'akimbo';
  camoTextureKey?: 'carbon' | 'damascus' | 'tactical' | 'desert';
  price: number;
  slot: 0 | 1;
  description: string;
  visual: {
    chassisColor: number;
    barrelColor: number;
    accentColor: number;
    barrelLength: number;
    receiverLength: number;
    magStyle: 'curved' | 'box' | 'drum' | 'top' | 'tube' | 'pistol';
  };
}

export interface ThrowableDefinition {
  id: ThrowableType;
  name: string;
  price: number;
  maxCarry: number;
  fuseTime: number;
  radius: number;
  damage: number;
  colorHex: number;
  accentHex: number;
  description: string;
}

export interface PlayerModelDefinition {
  id: string;
  name: string;
  role: string;
  price: number;
  maxHealth: number;
  maxArmor: number;
  speedMult: number;
  reloadMult: number;
  creditMult: number;
  headshotBonusMult: number;
  regenPerSec?: number;
  sleeveColor: number;
  gloveColor: number;
  cuffAccent: number;
  badgeColor: string;
  description: string;
}

export interface WeaponCombatSpec {
  id: string;
  name: string;
  damage: number;
  headshotMult: number;
  pellets: number;
  rpm: number;
  falloffStart: number;
  falloffEnd: number;
  isExplosive?: boolean;
  isMelee?: boolean;
}

export interface OperatorCombatSpec {
  id: string;
  maxHealth: number;
  maxArmor: number;
  headshotBonusMult: number;
}

export const OPERATOR_COMBAT_SPECS: Readonly<Record<string, OperatorCombatSpec>> = {
  vanguard: { id: 'vanguard', maxHealth: 100, maxArmor: 50, headshotBonusMult: 1.0 },
  specter: { id: 'specter', maxHealth: 95, maxArmor: 45, headshotBonusMult: 1.05 },
  aegis: { id: 'aegis', maxHealth: 125, maxArmor: 100, headshotBonusMult: 1.0 },
  striker: { id: 'striker', maxHealth: 100, maxArmor: 60, headshotBonusMult: 1.0 },
  wraith: { id: 'wraith', maxHealth: 100, maxArmor: 65, headshotBonusMult: 1.2 },
  ghost: { id: 'ghost', maxHealth: 95, maxArmor: 55, headshotBonusMult: 1.15 },
  pyro: { id: 'pyro', maxHealth: 115, maxArmor: 85, headshotBonusMult: 1.0 },
  medic: { id: 'medic', maxHealth: 110, maxArmor: 65, headshotBonusMult: 1.0 },
  ronin: { id: 'ronin', maxHealth: 105, maxArmor: 75, headshotBonusMult: 1.18 },
};

export const WEAPON_COMBAT_SPECS: Readonly<Record<string, WeaponCombatSpec>> = {
  // Assault Rifles
  m41_carbine: {
    id: 'm41_carbine',
    name: 'M41 Carbine',
    damage: 26,
    headshotMult: 2.0,
    pellets: 1,
    rpm: 640,
    falloffStart: 32,
    falloffEnd: 75,
  },
  ak74_raider: {
    id: 'ak74_raider',
    name: 'AK-74 Raider',
    damage: 33,
    headshotMult: 2.1,
    pellets: 1,
    rpm: 560,
    falloffStart: 35,
    falloffEnd: 80,
  },
  scar_heavy: {
    id: 'scar_heavy',
    name: 'MK17 Heavy',
    damage: 38,
    headshotMult: 2.2,
    pellets: 1,
    rpm: 480,
    falloffStart: 42,
    falloffEnd: 95,
  },
  famas_burst: {
    id: 'famas_burst',
    name: 'F22 Pulse',
    damage: 25,
    headshotMult: 2.0,
    pellets: 1,
    rpm: 850,
    falloffStart: 36,
    falloffEnd: 82,
  },
  val_stealth: {
    id: 'val_stealth',
    name: 'AS-9 Whisper',
    damage: 28,
    headshotMult: 2.1,
    pellets: 1,
    rpm: 780,
    falloffStart: 28,
    falloffEnd: 65,
  },
  xm8_hybrid: {
    id: 'xm8_hybrid',
    name: 'XM-8 Hybrid',
    damage: 30,
    headshotMult: 2.1,
    pellets: 1,
    rpm: 680,
    falloffStart: 38,
    falloffEnd: 88,
  },
  plasma_carbine: {
    id: 'plasma_carbine',
    name: 'VX-9 Pulse Carbine',
    damage: 34,
    headshotMult: 2.25,
    pellets: 1,
    rpm: 610,
    falloffStart: 45,
    falloffEnd: 105,
  },
  // SMGs
  mp9_viper: {
    id: 'mp9_viper',
    name: 'MP-9 Viper',
    damage: 19,
    headshotMult: 1.8,
    pellets: 1,
    rpm: 920,
    falloffStart: 18,
    falloffEnd: 46,
  },
  vector_45: {
    id: 'vector_45',
    name: 'KR-45 Vector',
    damage: 21,
    headshotMult: 1.85,
    pellets: 1,
    rpm: 1020,
    falloffStart: 20,
    falloffEnd: 50,
  },
  p90_pdw: {
    id: 'p90_pdw',
    name: 'P-90 Bastion',
    damage: 20,
    headshotMult: 1.9,
    pellets: 1,
    rpm: 860,
    falloffStart: 24,
    falloffEnd: 58,
  },
  ump_tactical: {
    id: 'ump_tactical',
    name: 'UMP-45 Enforcer',
    damage: 27,
    headshotMult: 1.9,
    pellets: 1,
    rpm: 600,
    falloffStart: 25,
    falloffEnd: 58,
  },
  mp7_specops: {
    id: 'mp7_specops',
    name: 'MP-7 Spec-Ops',
    damage: 22,
    headshotMult: 2.0,
    pellets: 1,
    rpm: 950,
    falloffStart: 26,
    falloffEnd: 62,
  },
  // Shotguns
  m870_breacher: {
    id: 'm870_breacher',
    name: 'M870 Breacher',
    damage: 16,
    headshotMult: 1.5,
    pellets: 8,
    rpm: 82,
    falloffStart: 12,
    falloffEnd: 28,
  },
  spas12_tactical: {
    id: 'spas12_tactical',
    name: 'S-12 Combat',
    damage: 14,
    headshotMult: 1.5,
    pellets: 7,
    rpm: 195,
    falloffStart: 11,
    falloffEnd: 26,
  },
  db_devastator: {
    id: 'db_devastator',
    name: 'DB-2 Havoc',
    damage: 20,
    headshotMult: 1.55,
    pellets: 9,
    rpm: 240,
    falloffStart: 10,
    falloffEnd: 24,
  },
  aa12_cyclone: {
    id: 'aa12_cyclone',
    name: 'AA-12 Cyclone',
    damage: 13,
    headshotMult: 1.5,
    pellets: 7,
    rpm: 300,
    falloffStart: 12,
    falloffEnd: 28,
  },
  // Marksman & Snipers
  dmr_vanguard: {
    id: 'dmr_vanguard',
    name: 'MK14 Marksman',
    damage: 54,
    headshotMult: 2.2,
    pellets: 1,
    rpm: 240,
    falloffStart: 55,
    falloffEnd: 120,
  },
  m24_recon: {
    id: 'm24_recon',
    name: 'M24 Recon',
    damage: 92,
    headshotMult: 2.4,
    pellets: 1,
    rpm: 58,
    falloffStart: 75,
    falloffEnd: 150,
  },
  vss_shadow: {
    id: 'vss_shadow',
    name: 'VSS-10 Phantom',
    damage: 44,
    headshotMult: 2.2,
    pellets: 1,
    rpm: 380,
    falloffStart: 48,
    falloffEnd: 105,
  },
  awm_titan: {
    id: 'awm_titan',
    name: 'AWM Titan .338',
    damage: 135,
    headshotMult: 2.5,
    pellets: 1,
    rpm: 46,
    falloffStart: 95,
    falloffEnd: 180,
  },
  gauss_rail: {
    id: 'gauss_rail',
    name: 'MK-9 Gauss Railgun',
    damage: 165,
    headshotMult: 2.5,
    pellets: 1,
    rpm: 52,
    falloffStart: 120,
    falloffEnd: 220,
  },
  m107_barrett: {
    id: 'm107_barrett',
    name: 'M107 .50 AMR',
    damage: 155,
    headshotMult: 2.6,
    pellets: 1,
    rpm: 75,
    falloffStart: 110,
    falloffEnd: 200,
  },
  // LMGs & Heavy Specials
  m249_saw: {
    id: 'm249_saw',
    name: 'M249 Sawback',
    damage: 27,
    headshotMult: 1.9,
    pellets: 1,
    rpm: 740,
    falloffStart: 36,
    falloffEnd: 82,
  },
  rpk_anvil: {
    id: 'rpk_anvil',
    name: 'RPK-16 Anvil',
    damage: 34,
    headshotMult: 2.0,
    pellets: 1,
    rpm: 610,
    falloffStart: 42,
    falloffEnd: 90,
  },
  m134_vulcan: {
    id: 'm134_vulcan',
    name: 'M134 Vulcan Rotary',
    damage: 23,
    headshotMult: 1.8,
    pellets: 1,
    rpm: 1180,
    falloffStart: 32,
    falloffEnd: 78,
  },
  hydra_homing: {
    id: 'hydra_homing',
    name: 'Hydra Lock-On Launcher',
    damage: 185,
    headshotMult: 1.25,
    pellets: 1,
    rpm: 48,
    falloffStart: 85,
    falloffEnd: 160,
    isExplosive: true,
  },
  helios_beam: {
    id: 'helios_beam',
    name: 'Helios Plasma Cutter',
    damage: 18,
    headshotMult: 1.75,
    pellets: 1,
    rpm: 900,
    falloffStart: 50,
    falloffEnd: 95,
  },
  // Sidearms, Shield & Melee
  p220_sidearm: {
    id: 'p220_sidearm',
    name: 'P220 Tactical',
    damage: 24,
    headshotMult: 2.1,
    pellets: 1,
    rpm: 380,
    falloffStart: 20,
    falloffEnd: 52,
  },
  g18_auto: {
    id: 'g18_auto',
    name: 'G18 Tempest',
    damage: 17,
    headshotMult: 1.8,
    pellets: 1,
    rpm: 980,
    falloffStart: 14,
    falloffEnd: 38,
  },
  deagle_50: {
    id: 'deagle_50',
    name: 'Hawk .50',
    damage: 62,
    headshotMult: 2.3,
    pellets: 1,
    rpm: 190,
    falloffStart: 32,
    falloffEnd: 78,
  },
  revolver_357: {
    id: 'revolver_357',
    name: 'Python .357',
    damage: 58,
    headshotMult: 2.4,
    pellets: 1,
    rpm: 165,
    falloffStart: 38,
    falloffEnd: 88,
  },
  mk23_socom: {
    id: 'mk23_socom',
    name: 'MK23 SOCOM',
    damage: 38,
    headshotMult: 2.35,
    pellets: 1,
    rpm: 310,
    falloffStart: 28,
    falloffEnd: 68,
  },
  aegis_shield: {
    id: 'aegis_shield',
    name: 'Aegis Riot Shield',
    damage: 95,
    headshotMult: 1.25,
    pellets: 1,
    rpm: 95,
    falloffStart: 4.5,
    falloffEnd: 5.5,
    isMelee: true,
  },
  ronin_katana: {
    id: 'ronin_katana',
    name: 'Ronin Cyber Katana',
    damage: 145,
    headshotMult: 1.6,
    pellets: 1,
    rpm: 135,
    falloffStart: 5.2,
    falloffEnd: 6.5,
    isMelee: true,
  },
  // Non-gun PvP Combat Sources
  combat_knife: {
    id: 'combat_knife',
    name: 'Combat Knife',
    damage: 95,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 180,
    falloffStart: 3.5,
    falloffEnd: 4.5,
    isMelee: true,
  },
  frag: {
    id: 'frag',
    name: 'M67 Frag',
    damage: 135,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 90,
    falloffStart: 6.5,
    falloffEnd: 120,
    isExplosive: true,
  },
  cluster: {
    id: 'cluster',
    name: 'M85 Cluster Frag',
    damage: 110,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 180,
    falloffStart: 6.0,
    falloffEnd: 120,
    isExplosive: true,
  },
  thermite: {
    id: 'thermite',
    name: 'TH3 Thermite',
    damage: 32,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 240,
    falloffStart: 5.0,
    falloffEnd: 120,
    isExplosive: true,
  },
  cryo: {
    id: 'cryo',
    name: 'LN2 Cryo Cell',
    damage: 30,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 120,
    falloffStart: 5.5,
    falloffEnd: 120,
    isExplosive: true,
  },
  emp: {
    id: 'emp',
    name: 'E-9 EMP Disruptor',
    damage: 40,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 120,
    falloffStart: 6.5,
    falloffEnd: 120,
    isExplosive: true,
  },
  flash: {
    id: 'flash',
    name: 'M84 Flashbang',
    damage: 12,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 120,
    falloffStart: 6.5,
    falloffEnd: 120,
    isExplosive: true,
  },
  underbarrel_he: {
    id: 'underbarrel_he',
    name: '40mm HE Launcher',
    damage: 135,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 90,
    falloffStart: 6.5,
    falloffEnd: 120,
    isExplosive: true,
  },
  barrel: {
    id: 'barrel',
    name: 'Fuel Barrel',
    damage: 165,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 180,
    falloffStart: 8.2,
    falloffEnd: 120,
    isExplosive: true,
  },
  fpv_drone: {
    id: 'fpv_drone',
    name: 'FPV Micro-Drone',
    damage: 160,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 90,
    falloffStart: 7.5,
    falloffEnd: 160,
    isExplosive: true,
  },
  airstrike: {
    id: 'airstrike',
    name: 'Carpet Airstrike',
    damage: 165,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 240,
    falloffStart: 8.5,
    falloffEnd: 160,
    isExplosive: true,
  },
  orbital: {
    id: 'orbital',
    name: 'Orbital Strike',
    damage: 165,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 90,
    falloffStart: 9.0,
    falloffEnd: 160,
    isExplosive: true,
  },
  claymore: {
    id: 'claymore',
    name: 'Claymore Mine',
    damage: 135,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 90,
    falloffStart: 6.0,
    falloffEnd: 120,
    isExplosive: true,
  },
  turret: {
    id: 'turret',
    name: 'Auto-Turret',
    damage: 20,
    headshotMult: 1.0,
    pellets: 1,
    rpm: 480,
    falloffStart: 25,
    falloffEnd: 55,
  },
};

export function getOperatorCombatSpec(operatorId: string): OperatorCombatSpec {
  return OPERATOR_COMBAT_SPECS[operatorId] ?? OPERATOR_COMBAT_SPECS.vanguard;
}

export function getWeaponCombatSpec(weaponId: string): WeaponCombatSpec {
  return WEAPON_COMBAT_SPECS[weaponId] ?? WEAPON_COMBAT_SPECS.m41_carbine;
}

export function calculateDamage(
  baseDamage: number,
  isHeadshot: boolean,
  distance: number,
  headshotMult = 2.0,
  falloffStart = 32,
  falloffEnd = 75,
): number {
  let falloff = 1.0;
  if (distance > falloffStart) {
    const rawT = (distance - falloffStart) / Math.max(1, falloffEnd - falloffStart);
    const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
    falloff = 1.0 - t * 0.35;
  }
  const mult = isHeadshot ? headshotMult : 1.0;
  return Math.max(1, Math.round(baseDamage * mult * falloff));
}

/**
 * Splits incoming damage across Ballistic Armor (absorbs 65% of damage) and Health.
 */
export function applyArmorAndHealthDamage(
  health: number,
  armor: number,
  incomingDamage: number,
): { health: number; armor: number; defeated: boolean } {
  if (incomingDamage <= 0 || health <= 0) {
    return { health, armor, defeated: health <= 0 };
  }
  let remaining = incomingDamage;
  let nextArmor = armor;
  if (nextArmor > 0) {
    const absorbed = Math.min(nextArmor, Math.ceil(incomingDamage * 0.65));
    nextArmor = Math.max(0, nextArmor - absorbed);
    remaining = Math.max(1, incomingDamage - absorbed);
  }
  const nextHealth = Math.max(0, health - remaining);
  return {
    health: nextHealth,
    armor: nextArmor,
    defeated: nextHealth <= 0,
  };
}
