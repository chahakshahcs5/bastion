export const GAME_MODE_IDS = [
  'elimination',
  'survival',
  'time_attack',
  'gun_game',
  'domination',
  'defusal',
  'extraction',
  'gauntlet',
  'escort',
  'koth',
  'infected',
  'last_standing',
  'boss_raid',
] as const;

export const WORLD_IDS = [
  'bastion_courtyard',
  'obsidian_foundry',
  'frostbite_outpost',
  'neon_citadel',
  'target_range',
  'neon_dockyard',
  'verdant_ruins',
  'orbital_deck',
] as const;

export const MAX_PLAYERS_PER_ROOM = 8;
export const MAX_SAVE_PAYLOAD_BYTES = 180_000;
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
