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
    .string()
    .transform((val) => val.trim().replace(/\s+/g, ' '))
    .refine((val) => sanitizeCallsign(val) !== null, {
      message: 'Callsign must be 3-20 characters (letters, numbers, spaces, _ or -).',
    }),
  password: z
    .string()
    .min(6, 'Passcode must be 6-72 characters.')
    .max(72, 'Passcode must be 6-72 characters.'),
});

export const loginCredentialsSchema = z.object({
  callsign: z
    .string()
    .transform((val) => val.trim().replace(/\s+/g, ' '))
    .refine((val) => sanitizeCallsign(val) !== null, {
      message: 'Invalid callsign or passcode.',
    }),
  password: z
    .string()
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
