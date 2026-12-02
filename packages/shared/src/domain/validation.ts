import { z } from 'zod';
import { GAME_MODE_IDS, MAX_SAVE_PAYLOAD_BYTES, WORLD_IDS } from './constants.js';

export function sanitizeCallsign(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 3 || trimmed.length > 20) return null;
  if (!/^[A-Za-z0-9 _-]+$/.test(trimmed)) return null;
  return trimmed;
}

export const authCredentialsSchema = z.object({
  callsign: z
    .string({ error: 'Callsign must be 3-20 characters (letters, numbers, spaces, _ or -).' })
    .transform((val) => val.trim().replace(/\s+/g, ' '))
    .refine((val) => sanitizeCallsign(val) !== null, {
      message: 'Callsign must be 3-20 characters (letters, numbers, spaces, _ or -).',
    }),
  password: z
    .string({ error: 'Passcode must be 6-72 characters.' })
    .min(6, 'Passcode must be 6-72 characters.')
    .max(72, 'Passcode must be 6-72 characters.'),
});

export const loginCredentialsSchema = z.object({
  callsign: z
    .string({ error: 'Invalid callsign or passcode.' })
    .transform((val) => val.trim().replace(/\s+/g, ' '))
    .refine((val) => sanitizeCallsign(val) !== null, {
      message: 'Invalid callsign or passcode.',
    }),
  password: z
    .string({ error: 'Invalid callsign or passcode.' })
    .min(1, 'Invalid callsign or passcode.')
    .max(72, 'Invalid callsign or passcode.'),
});

function validateBoundedJsonObject(label: string) {
  return z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .superRefine((val, ctx) => {
      if (val === null || val === undefined) return;
      try {
        const serialized = JSON.stringify(val);
        if (serialized.length > MAX_SAVE_PAYLOAD_BYTES) {
          ctx.addIssue({
            code: 'custom',
            message: `${label} payload exceeds size limit.`,
          });
        }
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: `Unable to serialize ${label} data.`,
        });
      }
    });
}

export const syncSaveSchema = z.object({
  progression: validateBoundedJsonObject('Progression'),
  career: validateBoundedJsonObject('Career'),
});

export const submitLeaderboardSchema = z
  .object({
    prestigeLevel: z.coerce.number().int().min(0).max(50).default(0),
    score: z.coerce.number().int().min(0).max(2_000_000),
    kills: z.coerce.number().int().min(0).max(5_000),
    headshots: z.coerce.number().int().min(0).max(5_000),
    accuracyPercent: z.coerce.number().int().min(0).max(100),
    modeId: z.enum(GAME_MODE_IDS),
    worldId: z.enum(WORLD_IDS),
    outcome: z.enum(['victory', 'defeat']).catch('defeat'),
  })
  .refine((data) => data.headshots <= data.kills, {
    message: 'Headshots out of valid bounds.',
    path: ['headshots'],
  });

export const leaderboardQuerySchema = z.object({
  mode: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const finiteVec3Schema = z.object({
  x: z.number().finite().min(-120).max(120),
  y: z.number().finite().min(-10).max(60),
  z: z.number().finite().min(-120).max(120),
});

const finiteDirSchema = z.object({
  x: z.number().finite().min(-2).max(2),
  y: z.number().finite().min(-2).max(2),
  z: z.number().finite().min(-2).max(2),
});

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('list_rooms') }),
  z.object({
    type: z.literal('resume_session'),
    reconnectToken: z.string().min(8).max(128),
  }),
  z.object({
    type: z.literal('create_room'),
    callsign: z.string().max(40).optional(),
    mode: z.enum(['coop', 'pvp']).optional(),
    worldId: z.string().max(40).optional(),
    operatorId: z.string().max(40).optional(),
    weaponId: z.string().max(40).optional(),
  }),
  z.object({
    type: z.literal('join_room'),
    code: z.string().min(1).max(16),
    callsign: z.string().max(40).optional(),
    operatorId: z.string().max(40).optional(),
    weaponId: z.string().max(40).optional(),
  }),
  z.object({ type: z.literal('leave_room') }),
  z.object({
    type: z.literal('toggle_ready'),
    ready: z.boolean().optional(),
  }),
  z.object({ type: z.literal('start_match') }),
  z.object({ type: z.literal('restart_match') }),
  z.object({
    type: z.literal('player_state'),
    position: finiteVec3Schema.optional(),
    yaw: z.number().finite().min(-1000).max(1000).optional(),
    pitch: z.number().finite().min(-2).max(2).optional(),
    weaponId: z.string().min(1).max(40).optional(),
    operatorId: z.string().min(1).max(40).optional(),
    hp: z.number().finite().min(0).max(300).optional(),
    armor: z.number().finite().min(0).max(300).optional(),
    crouching: z.boolean().optional(),
    downed: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('player_fired'),
    origin: finiteVec3Schema.optional(),
    dir: finiteDirSchema.optional(),
    endPoint: finiteVec3Schema.optional(),
    weaponId: z.string().max(40).optional(),
  }),
  z.object({
    type: z.literal('player_ping'),
    position: finiteVec3Schema,
    kind: z.enum(['hostile', 'loot', 'move']).optional(),
    label: z.string().max(40).optional(),
    sender: z.string().max(24).optional(),
  }),
  z.object({
    type: z.literal('pvp_hit'),
    targetId: z.string().min(1).max(48),
    weaponId: z.string().min(1).max(40).optional(),
    weaponName: z.string().max(40).optional(),
    distance: z.number().finite().min(0).max(250).optional(),
    pelletHits: z.number().int().min(1).max(12).optional(),
    isHeadshot: z.boolean().optional(),
    damage: z.number().finite().min(1).max(400).optional(),
  }),
  z.object({
    type: z.literal('coop_state'),
    state: z.object({
      wave: z.number().int().min(1).max(99),
      waveIntermissionSec: z.number().finite().min(0).max(60),
      boss: z
        .object({
          active: z.boolean(),
          worldId: z.enum(WORLD_IDS),
          position: finiteVec3Schema,
          yaw: z.number().finite().min(-1000).max(1000),
          hp: z.number().finite().min(0).max(20_000),
          maxHp: z.number().finite().min(1).max(20_000),
          phase: z.union([z.literal(1), z.literal(2)]),
          plates: z
            .array(
              z.object({
                id: z.string().max(32),
                hp: z.number().finite().min(0).max(10_000),
                maxHp: z.number().finite().min(1).max(10_000),
                destroyed: z.boolean(),
              }),
            )
            .max(6),
        })
        .nullable(),
      enemies: z
        .array(
          z.object({
            id: z.string().max(32),
            archetype: z.enum([
              'trooper',
              'rusher',
              'marksman',
              'heavy',
              'drone',
              'medic',
              'cryo',
              'pyro',
              'stalker',
              'striker_drone',
            ]),
            position: finiteVec3Schema,
            yaw: z.number().finite().min(-1000).max(1000),
            hp: z.number().finite().min(0).max(10_000),
            maxHp: z.number().finite().min(1).max(10_000),
            fsm: z.enum([
              'PATROL',
              'ALERT',
              'CHASE',
              'WINDUP',
              'ATTACK',
              'STRAFE',
              'STUNNED',
              'DEAD',
              'RESPAWN',
            ]),
            stunned: z.boolean(),
          }),
        )
        .max(24),
      unavailablePickupIds: z.array(z.string().max(40)).max(32),
      explodedBarrelIds: z.array(z.string().max(40)).max(32),
      brokenDestructibleIds: z.array(z.string().max(40)).max(48),
    }),
  }),
  z.object({
    type: z.literal('coop_event'),
    event: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('enemy_hit'),
        enemyId: z.string().min(1).max(32),
        damage: z.number().finite().min(1).max(2000),
        isHeadshot: z.boolean(),
        weaponId: z.string().max(40),
        weaponName: z.string().max(40),
        impulseDir: finiteDirSchema.optional(),
      }),
      z.object({
        kind: z.literal('boss_hit'),
        damage: z.number().finite().min(1).max(2000),
        plateId: z.string().max(32).optional(),
        weaponId: z.string().max(40),
        weaponName: z.string().max(40),
      }),
      z.object({
        kind: z.literal('barrel_hit'),
        barrelId: z.string().min(1).max(40),
        damage: z.number().finite().min(1).max(1000),
      }),
      z.object({
        kind: z.literal('destructible_hit'),
        destructibleId: z.string().min(1).max(40),
        damage: z.number().finite().min(1).max(1000),
      }),
      z.object({
        kind: z.literal('pickup_take'),
        pickupId: z.string().min(1).max(40),
      }),
      z.object({
        kind: z.literal('revive_player'),
        targetId: z.string().min(1).max(48),
      }),
      z.object({
        kind: z.literal('player_damage'),
        targetId: z.string().min(1).max(48),
        damage: z.number().finite().min(1).max(500),
        attackerPos: finiteVec3Schema,
      }),
      z.object({
        kind: z.literal('kill_credit'),
        killerId: z.string().min(1).max(48),
        victimLabel: z.string().max(48),
        weaponName: z.string().max(40),
        isHeadshot: z.boolean(),
        bountyCredits: z.number().finite().min(0).max(5000),
        scoreValue: z.number().finite().min(0).max(5000),
        position: finiteVec3Schema,
      }),
      z.object({
        kind: z.literal('player_revived'),
        targetId: z.string().min(1).max(48),
        reviverCallsign: z.string().max(40),
      }),
    ]),
  }),
  z.object({
    type: z.literal('coop_match_end'),
    outcome: z.enum(['victory', 'defeat']),
  }),
]);

export type WsClientMessage = z.infer<typeof wsClientMessageSchema>;
