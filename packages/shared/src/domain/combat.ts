export type WeaponCategory =
  | 'assault'
  | 'smg'
  | 'shotgun'
  | 'sniper'
  | 'lmg'
  | 'pistol';

export type FireMode = 'auto' | 'semi' | 'burst';

export type ScopeType =
  | 'iron'
  | 'reddot'
  | 'holo'
  | 'acog'
  | 'dmr'
  | 'sniper'
  | 'hybrid'
  | 'thermal';

export type ThrowableType =
  | 'frag'
  | 'flash'
  | 'smoke'
  | 'thermite'
  | 'cryo'
  | 'cluster'
  | 'emp'
  | 'sensor';

export type GadgetType = 'turret' | 'uav' | 'claymore' | 'orbital';

export type OpticAttachmentId =
  | 'default'
  | 'iron'
  | 'holo'
  | 'acog'
  | 'hybrid3x'
  | 'sniper6x'
  | 'variable8x'
  | 'thermal4x';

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
  | 'PATROL'
  | 'ALERT'
  | 'CHASE'
  | 'WINDUP'
  | 'ATTACK'
  | 'STRAFE'
  | 'STUNNED'
  | 'DEAD'
  | 'RESPAWN';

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
