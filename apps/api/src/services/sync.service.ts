import {
  MAX_SAVE_PAYLOAD_BYTES,
  type CareerBundle,
  type CloudSavePayload,
  type PlayerProgression,
} from '@bastion/shared';
import type { SaveRepository } from '../repositories/save.repository.js';

export type SaveUpsertResult =
  | { ok: true; updatedAt: number }
  | { ok: false; error: string };

export class SyncService {
  constructor(private readonly saves: SaveRepository) {}

  public async getPlayerSave(userId: string): Promise<CloudSavePayload | null> {
    const save = await this.saves.findByUserId(userId);
    if (!save) return null;
    return {
      progression: save.progression ?? null,
      career: save.career ?? null,
      updatedAt: save.updatedAt.getTime(),
    };
  }

  public async upsertPlayerSave(
    userId: string,
    progression: unknown,
    career: unknown,
  ): Promise<SaveUpsertResult> {
    let validProgression: PlayerProgression | null = null;
    let validCareer: CareerBundle | null = null;

    try {
      if (progression !== undefined && progression !== null) {
        if (typeof progression !== 'object' || Array.isArray(progression)) {
          return { ok: false, error: 'Invalid progression payload.' };
        }
        const serialized = JSON.stringify(progression);
        if (serialized.length > MAX_SAVE_PAYLOAD_BYTES) {
          return { ok: false, error: 'Progression payload exceeds size limit.' };
        }
        validProgression = progression as PlayerProgression;
      }

      if (career !== undefined && career !== null) {
        if (typeof career !== 'object' || Array.isArray(career)) {
          return { ok: false, error: 'Invalid career payload.' };
        }
        const serialized = JSON.stringify(career);
        if (serialized.length > MAX_SAVE_PAYLOAD_BYTES) {
          return { ok: false, error: 'Career payload exceeds size limit.' };
        }
        validCareer = career as CareerBundle;
      }
    } catch {
      return { ok: false, error: 'Unable to serialize save data.' };
    }

    const saved = await this.saves.upsert(userId, validProgression, validCareer, new Date());
    return { ok: true, updatedAt: saved.updatedAt.getTime() };
  }
}
