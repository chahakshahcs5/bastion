import type { WeaponMatchStat } from '../types/game';
import { finalizeWeaponMatchStats } from '../utils/MatchAnalytics';

interface WeaponStatMutable {
  weaponId: string;
  weaponName: string;
  shotsFired: number;
  shotsHit: number;
  kills: number;
  headshots: number;
  damageDealt: number;
}

/**
 * Tracks per-weapon shot, hit, headshot, damage, and kill telemetry across a match.
 */
export class EngineWeaponStatsTracker {
  private readonly stats = new Map<string, WeaponStatMutable>();

  public reset(): void {
    this.stats.clear();
  }

  public recordShot(weaponId: string, weaponName: string): void {
    const entry = this.getOrCreate(weaponId, weaponName);
    entry.shotsFired++;
  }

  public recordHit(
    weaponId: string,
    weaponName: string,
    damage: number,
    isHeadshot: boolean,
    killed: boolean,
  ): void {
    const entry = this.getOrCreate(weaponId, weaponName);
    entry.shotsHit++;
    entry.damageDealt += damage;
    if (isHeadshot) entry.headshots++;
    if (killed) entry.kills++;
  }

  public finalize(): WeaponMatchStat[] {
    return finalizeWeaponMatchStats(Array.from(this.stats.values()));
  }

  private getOrCreate(weaponId: string, weaponName: string): WeaponStatMutable {
    let entry = this.stats.get(weaponId);
    if (!entry) {
      entry = {
        weaponId,
        weaponName,
        shotsFired: 0,
        shotsHit: 0,
        kills: 0,
        headshots: 0,
        damageDealt: 0,
      };
      this.stats.set(weaponId, entry);
    }
    return entry;
  }
}
