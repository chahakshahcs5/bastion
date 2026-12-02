import type {
  CustomArenaBlueprint,
  CustomArenaItem,
  CustomArenaItemKind,
  FireMode,
  WeaponDefinition,
  WorldId,
} from '../types/game';

// =========================================================================
// 1. JETPACK THRUSTERS & WALL-RUNNING PURE LOGIC
// =========================================================================

export interface JetpackState {
  fuel: number; // 0..100
  active: boolean;
  rechargeDelaySec: number;
}

export function createInitialJetpackState(): JetpackState {
  return { fuel: 100, active: false, rechargeDelaySec: 0 };
}

export function stepJetpackState(
  state: JetpackState,
  opts: {
    dt: number;
    grounded: boolean;
    thrustRequested: boolean;
    airTimeSec: number;
  },
): { state: JetpackState; thrustAccelY: number } {
  const { dt, grounded, thrustRequested, airTimeSec } = opts;
  let { fuel, rechargeDelaySec } = state;
  let active = false;
  let thrustAccelY = 0;

  const canThrust = !grounded && thrustRequested && airTimeSec >= 0.18 && fuel > 2;
  if (canThrust) {
    active = true;
    const burnRate = 58; // ~1.7s sustained burst
    fuel = Math.max(0, fuel - burnRate * dt);
    rechargeDelaySec = 0.55;
    thrustAccelY = 30.5;
  } else {
    rechargeDelaySec = Math.max(0, rechargeDelaySec - dt);
    if (rechargeDelaySec <= 0) {
      const rate = grounded ? 48 : 16;
      fuel = Math.min(100, fuel + rate * dt);
    }
  }

  return {
    state: { fuel, active, rechargeDelaySec },
    thrustAccelY,
  };
}

export function computeWallRunCameraRoll(wallSide: -1 | 0 | 1): number {
  // Tilt away from the wall (-1 = wall on left -> tilt right +0.16 rad; +1 = wall on right -> tilt left -0.16 rad)
  if (wallSide === -1) return 0.16;
  if (wallSide === 1) return -0.16;
  return 0;
}

export function computeWallKickVelocity(
  wallNormalX: number,
  wallNormalZ: number,
  forwardX: number,
  forwardZ: number,
): { vx: number; vy: number; vz: number } {
  return {
    vx: wallNormalX * 7.4 + forwardX * 4.2,
    vy: 8.6,
    vz: wallNormalZ * 7.4 + forwardZ * 4.2,
  };
}

// =========================================================================
// 2. AKIMBO DUAL-WIELD & ALT-FIRE MODE PURE LOGIC
// =========================================================================

export function cycleWeaponFireMode(current: FireMode): FireMode {
  if (current === 'auto') return 'burst';
  if (current === 'burst') return 'semi';
  return 'auto';
}

export function getEffectiveAltFireKind(
  weapon: Pick<WeaponDefinition, 'altFireKind' | 'supportsAkimbo' | 'category' | 'specialMechanic'>,
): 'akimbo' | 'grenade_launcher' | 'fire_mode' | 'none' {
  if (weapon.specialMechanic) return 'none';
  if (weapon.altFireKind) return weapon.altFireKind;
  if (weapon.supportsAkimbo || weapon.category === 'pistol') return 'akimbo';
  if (weapon.category === 'assault') return 'grenade_launcher';
  if (weapon.category === 'smg' || weapon.category === 'lmg') return 'fire_mode';
  return 'none';
}

export function getAkimboModifiers(akimboActive: boolean): {
  rpmMult: number;
  spreadMult: number;
  magMult: number;
} {
  if (!akimboActive) {
    return { rpmMult: 1, spreadMult: 1, magMult: 1 };
  }
  return {
    rpmMult: 1.55,
    spreadMult: 1.45,
    magMult: 2.0,
  };
}

// =========================================================================
// 3. BALLISTIC RIOT SHIELD & AMPED ENERGY A-WALL PURE LOGIC
// =========================================================================

/**
 * Checks whether an incoming attack from `attackerPos` toward `playerPos`
 * hits the frontal cone of the player's Ballistic Riot Shield.
 */
export function isBlockedByRiotShield(opts: {
  shieldEquipped: boolean;
  isBracingAds: boolean;
  playerPos: { x: number; z: number };
  playerForward: { x: number; z: number };
  attackerPos: { x: number; z: number };
}): boolean {
  if (!opts.shieldEquipped) return false;
  const dx = opts.attackerPos.x - opts.playerPos.x;
  const dz = opts.attackerPos.z - opts.playerPos.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return false;
  const dot = (dx / len) * opts.playerForward.x + (dz / len) * opts.playerForward.z;
  // Hip hold covers ~110 deg frontal arc (dot > 0.55); ADS brace covers ~145 deg (dot > 0.28)
  const threshold = opts.isBracingAds ? 0.28 : 0.55;
  return dot >= threshold;
}

export interface AWallBarrierDef {
  centerX: number;
  centerY: number;
  centerZ: number;
  normalX: number;
  normalZ: number;
  halfWidth: number;
  height: number;
  hp: number;
  maxHp: number;
}

export const A_WALL_AMP_MULTIPLIER = 1.35;

/**
 * Evaluates whether a shot segment (from `origin` to `hitPos`) crosses through the
 * active Amped Energy A-Wall panel.
 * - Outgoing player shots (dot(dir, normal) > 0) get +35% Amped Damage.
 * - Incoming enemy shots (dot(dir, normal) < 0) are absorbed by the A-Wall!
 */
export function evaluateAWallSegment(
  wall: AWallBarrierDef | null,
  origin: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
): { crossed: boolean; outgoing: boolean; hitPoint?: { x: number; y: number; z: number } } {
  if (!wall || wall.hp <= 0) return { crossed: false, outgoing: false };
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const dz = end.z - origin.z;
  const denom = dx * wall.normalX + dz * wall.normalZ;
  if (Math.abs(denom) < 1e-4) return { crossed: false, outgoing: false };

  const num = (wall.centerX - origin.x) * wall.normalX + (wall.centerZ - origin.z) * wall.normalZ;
  const t = num / denom;
  if (t <= 0.01 || t >= 0.99) return { crossed: false, outgoing: false };

  const ix = origin.x + dx * t;
  const iy = origin.y + dy * t;
  const iz = origin.z + dz * t;

  if (iy < wall.centerY - 0.1 || iy > wall.centerY + wall.height + 0.15) {
    return { crossed: false, outgoing: false };
  }

  // Tangent perpendicular to normal on XZ plane
  const tangX = -wall.normalZ;
  const tangZ = wall.normalX;
  const lateral = (ix - wall.centerX) * tangX + (iz - wall.centerZ) * tangZ;
  if (Math.abs(lateral) > wall.halfWidth + 0.15) {
    return { crossed: false, outgoing: false };
  }

  return {
    crossed: true,
    outgoing: denom > 0,
    hitPoint: { x: ix, y: iy, z: iz },
  };
}

// =========================================================================
// 4. HOMING MISSILE LOCK-ON & PLASMA BEAM THERMAL HEAT PURE LOGIC
// =========================================================================

export interface MissileLockState {
  targetId: string | null;
  progress: number; // 0..1
  locked: boolean;
}

export function stepMissileLock(
  prev: MissileLockState,
  candidateTargetId: string | null,
  dt: number,
  lockTimeSec = 0.85,
): MissileLockState {
  if (!candidateTargetId) {
    const decayed = Math.max(0, prev.progress - dt * 1.8);
    return {
      targetId: decayed > 0 ? prev.targetId : null,
      progress: decayed,
      locked: false,
    };
  }
  if (candidateTargetId !== prev.targetId) {
    return {
      targetId: candidateTargetId,
      progress: Math.min(1, dt / lockTimeSec),
      locked: false,
    };
  }
  const progress = Math.min(1, prev.progress + dt / lockTimeSec);
  return {
    targetId: candidateTargetId,
    progress,
    locked: progress >= 1,
  };
}

export interface BeamHeatState {
  heat: number; // 0..100
  overheated: boolean;
}

export function stepBeamHeat(
  prev: BeamHeatState,
  firing: boolean,
  dt: number,
): BeamHeatState {
  let { heat, overheated } = prev;
  if (overheated) {
    heat = Math.max(0, heat - 42 * dt);
    if (heat <= 15) {
      overheated = false;
    }
    return { heat, overheated };
  }
  if (firing) {
    heat = Math.min(100, heat + 34 * dt);
    if (heat >= 100) {
      overheated = true;
    }
  } else {
    heat = Math.max(0, heat - 38 * dt);
  }
  return { heat, overheated };
}

// =========================================================================
// 5. DYNAMIC IN-MATCH BOUNTY CONTRACTS PURE LOGIC
// =========================================================================

export type BountyKind = 'hvt' | 'uplink' | 'cache';

export interface BountyContractSpec {
  id: string;
  kind: BountyKind;
  title: string;
  durationSec: number;
  rewardCredits: number;
  rewardPlates: number;
}

export function createBountyContractSpec(index: number): BountyContractSpec {
  const cycle = index % 3;
  if (cycle === 0) {
    return {
      id: `bounty_hvt_${index}`,
      kind: 'hvt',
      title: 'ELIMINATE MARKED HVT OFFICER',
      durationSec: 48,
      rewardCredits: 400,
      rewardPlates: 2,
    };
  }
  if (cycle === 1) {
    return {
      id: `bounty_uplink_${index}`,
      kind: 'uplink',
      title: 'SECURE RECON UPLINK TERMINAL [E]',
      durationSec: 45,
      rewardCredits: 350,
      rewardPlates: 2,
    };
  }
  return {
    id: `bounty_cache_${index}`,
    kind: 'cache',
    title: 'INTERCEPT ARMORED SUPPLY CACHE [E]',
    durationSec: 42,
    rewardCredits: 320,
    rewardPlates: 3,
  };
}

// =========================================================================
// 6. 3-PHASE COLOSSUS BOSS RAID PROGRESSION PURE LOGIC
// =========================================================================

export interface BossRaidState {
  phase: 1 | 2 | 3;
  generatorsDestroyed: number;
  generatorsTotal: number;
  vaultBreached: boolean;
  bossDefeated: boolean;
}

export function createInitialBossRaidState(generatorsTotal = 3): BossRaidState {
  return {
    phase: 1,
    generatorsDestroyed: 0,
    generatorsTotal,
    vaultBreached: false,
    bossDefeated: false,
  };
}

export function advanceBossRaidGeneratorDestroyed(state: BossRaidState): BossRaidState {
  if (state.phase !== 1) return state;
  const nextDestroyed = Math.min(state.generatorsTotal, state.generatorsDestroyed + 1);
  const nextPhase: 1 | 2 | 3 = nextDestroyed >= state.generatorsTotal ? 2 : 1;
  return {
    ...state,
    generatorsDestroyed: nextDestroyed,
    phase: nextPhase,
  };
}

export function advanceBossRaidVaultBreached(state: BossRaidState): BossRaidState {
  if (state.phase !== 2) return state;
  return {
    ...state,
    vaultBreached: true,
    phase: 3,
  };
}

export function getBossRaidHudCopy(state: BossRaidState): {
  phaseTitle: string;
  objectiveText: string;
} {
  if (state.phase === 1) {
    return {
      phaseTitle: 'PHASE 1 // SHIELD GENERATORS',
      objectiveText: `Destroy Shield Generators (${state.generatorsDestroyed}/${state.generatorsTotal})`,
    };
  }
  if (state.phase === 2) {
    return {
      phaseTitle: 'PHASE 2 // VAULT BREACH',
      objectiveText: 'Plant C4 Breach Charge [E] or [.] on the Vault Blast Door',
    };
  }
  return {
    phaseTitle: 'PHASE 3 // COLOSSUS SHOWDOWN',
    objectiveText: 'Eliminate the Colossus Raid Boss & evade sweeps',
  };
}

// =========================================================================
// 7. CUSTOM ARENA FORGE BLUEPRINT SERIALIZATION & PRESETS
// =========================================================================

export const ARENA_FORGE_STORAGE_KEY = 'bastion_custom_arena_blueprints_v1';
export const ARENA_FORGE_GRID_SIZE = 16;
export const ARENA_FORGE_CELL_METERS = 3.2;

export function gridCellToWorldXZ(
  gx: number,
  gz: number,
  gridSize = ARENA_FORGE_GRID_SIZE,
  cellMeters = ARENA_FORGE_CELL_METERS,
): { x: number; z: number } {
  const half = (gridSize - 1) * 0.5;
  return {
    x: Number(((gx - half) * cellMeters).toFixed(2)),
    z: Number(((gz - half) * cellMeters).toFixed(2)),
  };
}

export function createPresetArenaBlueprint(
  preset: 'killhouse' | 'courtyard' | 'bunker',
): CustomArenaBlueprint {
  const items: CustomArenaItem[] = [];
  let seq = 1;
  const add = (kind: CustomArenaItemKind, gx: number, gz: number, rotY = 0) => {
    items.push({ id: `item_${seq++}`, kind, gx, gz, rotY });
  };

  if (preset === 'killhouse') {
    add('player_spawn', 8, 13);
    add('enemy_spawn', 3, 2);
    add('enemy_spawn', 8, 2);
    add('enemy_spawn', 13, 2);
    add('enemy_spawn', 3, 7);
    add('enemy_spawn', 13, 7);
    // Central killhouse rooms with breach door & glass
    for (let x = 5; x <= 10; x++) {
      if (x === 7 || x === 8) continue;
      add('wall', x, 6);
      add('wall', x, 10);
    }
    add('breach_door', 7, 10);
    add('glass', 8, 6);
    add('crate', 4, 8);
    add('crate', 11, 8);
    add('concrete_cover', 6, 12);
    add('concrete_cover', 10, 12);
    add('barrel', 7, 8);
    add('barrel', 11, 5);
    add('jump_pad', 2, 11);
    add('jump_pad', 13, 11);
    return {
      id: 'preset_killhouse',
      name: 'CQB Breach Killhouse',
      biomeWorldId: 'neon_citadel',
      gridSize: ARENA_FORGE_GRID_SIZE,
      items,
      updatedAt: Date.now(),
    };
  }

  if (preset === 'bunker') {
    add('player_spawn', 8, 14);
    add('enemy_spawn', 4, 3);
    add('enemy_spawn', 8, 2);
    add('enemy_spawn', 12, 3);
    add('enemy_spawn', 8, 6);
    for (let x = 3; x <= 12; x++) {
      if (x === 7 || x === 8) continue;
      add('wall', x, 8);
    }
    add('breach_door', 7, 8);
    add('breach_door', 8, 8);
    add('shield_generator', 4, 5);
    add('shield_generator', 11, 5);
    add('concrete_cover', 5, 11);
    add('concrete_cover', 10, 11);
    add('barrel', 6, 6);
    add('barrel', 9, 6);
    add('jump_pad', 2, 9);
    add('jump_pad', 13, 9);
    return {
      id: 'preset_bunker',
      name: 'Breach Bunker Assault',
      biomeWorldId: 'obsidian_foundry',
      gridSize: ARENA_FORGE_GRID_SIZE,
      items,
      updatedAt: Date.now(),
    };
  }

  // Sniper Courtyard
  add('player_spawn', 8, 13);
  add('enemy_spawn', 2, 2);
  add('enemy_spawn', 8, 2);
  add('enemy_spawn', 13, 2);
  add('enemy_spawn', 2, 8);
  add('enemy_spawn', 13, 8);
  add('wall', 4, 5);
  add('wall', 11, 5);
  add('wall', 4, 10);
  add('wall', 11, 10);
  add('concrete_cover', 7, 7);
  add('concrete_cover', 8, 7);
  add('crate', 6, 11);
  add('crate', 9, 11);
  add('glass', 7, 4);
  add('barrel', 8, 9);
  add('jump_pad', 3, 12);
  add('jump_pad', 12, 12);
  return {
    id: 'preset_courtyard',
    name: 'Tactical Courtyard',
    biomeWorldId: 'bastion_courtyard',
    gridSize: ARENA_FORGE_GRID_SIZE,
    items,
    updatedAt: Date.now(),
  };
}

const VALID_KINDS = new Set<CustomArenaItemKind>([
  'wall',
  'crate',
  'glass',
  'concrete_cover',
  'barrel',
  'breach_door',
  'shield_generator',
  'jump_pad',
  'enemy_spawn',
  'player_spawn',
]);

const VALID_WORLDS = new Set<WorldId>([
  'bastion_courtyard',
  'obsidian_foundry',
  'frostbite_outpost',
  'neon_citadel',
  'target_range',
  'neon_dockyard',
  'verdant_ruins',
  'orbital_deck',
]);

export function sanitizeArenaBlueprint(raw: unknown): CustomArenaBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const gridSize =
    typeof obj.gridSize === 'number' && obj.gridSize >= 8 && obj.gridSize <= 24
      ? Math.round(obj.gridSize)
      : ARENA_FORGE_GRID_SIZE;
  const biomeWorldId: WorldId =
    typeof obj.biomeWorldId === 'string' && VALID_WORLDS.has(obj.biomeWorldId as WorldId)
      ? (obj.biomeWorldId as WorldId)
      : 'bastion_courtyard';
  const name =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim().slice(0, 40)
      : 'Custom Arena';
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: CustomArenaItem[] = [];
  for (let i = 0; i < rawItems.length && items.length < 180; i++) {
    const it = rawItems[i] as Record<string, unknown>;
    if (!it || typeof it !== 'object') continue;
    if (typeof it.kind !== 'string' || !VALID_KINDS.has(it.kind as CustomArenaItemKind)) continue;
    const gx = Math.floor(Number(it.gx));
    const gz = Math.floor(Number(it.gz));
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
    if (gx < 0 || gx >= gridSize || gz < 0 || gz >= gridSize) continue;
    items.push({
      id: typeof it.id === 'string' ? it.id : `item_${i + 1}`,
      kind: it.kind as CustomArenaItemKind,
      gx,
      gz,
      rotY: typeof it.rotY === 'number' && Number.isFinite(it.rotY) ? it.rotY : 0,
    });
  }
  return {
    id: typeof obj.id === 'string' && obj.id.length > 0 ? obj.id : `arena_${Date.now()}`,
    name,
    biomeWorldId,
    gridSize,
    items,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}
