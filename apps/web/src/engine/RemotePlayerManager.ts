import * as THREE from 'three';
import { disposeObjectSafe } from '../assetSystem/AssetManager';
import type {
  LiveRoomState,
  RemoteRoomPlayer,
} from '../multiplayer/MultiplayerClient';
import type { RadarBlip, Vec3Tuple } from '../types/game';
import { rayIntersectsAABB } from '../utils/MathUtils';

interface RemotePlayerEntry {
  group: THREE.Group;
  state: RemoteRoomPlayer;
  targetPos: THREE.Vector3;
}

export interface RemotePvpHitResult {
  targetId: string;
  damage: number;
  isHeadshot: boolean;
}

/**
 * Manages 3D avatars, smooth network interpolation, PvP hitbox raycasting,
 * and radar blips for remote Co-op / PvP players in a live multiplayer room.
 */
export class RemotePlayerManager {
  public readonly group = new THREE.Group();
  private readonly players = new Map<string, RemotePlayerEntry>();

  constructor() {
    this.group.name = 'RemotePlayers';
  }

  public syncFromRoom(room: LiveRoomState, localPlayerId: string | null): void {
    const keepIds = new Set<string>();
    const isPvp = room.mode === 'pvp';
    for (const p of room.players) {
      if (p.id === localPlayerId) continue;
      keepIds.add(p.id);
      this.upsert(p, localPlayerId, isPvp);
    }
    for (const [id, entry] of this.players.entries()) {
      if (!keepIds.has(id)) {
        disposeObjectSafe(entry.group);
        this.group.remove(entry.group);
        this.players.delete(id);
      }
    }
  }

  public upsert(st: RemoteRoomPlayer, localPlayerId: string | null, isPvp: boolean): void {
    if (st.id === localPlayerId) return;
    let entry = this.players.get(st.id);
    if (!entry) {
      const g = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({
        color: isPvp ? 0xef4444 : 0x38bdf8,
        roughness: 0.45,
        metalness: 0.35,
      });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 6, 12), bodyMat);
      torso.position.y = 0.92;
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.14, 0.22),
        new THREE.MeshBasicMaterial({ color: isPvp ? 0xfca5a5 : 0x7dd3fc }),
      );
      visor.position.set(0, 1.56, -0.22);
      const gun = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.14, 0.72),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 }),
      );
      gun.position.set(0.28, 1.15, -0.35);
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshBasicMaterial({ color: isPvp ? 0xef4444 : 0x34d399 }),
      );
      beacon.position.y = 2.18;
      g.add(torso, visor, gun, beacon);
      g.position.set(st.position.x, st.position.y, st.position.z);
      this.group.add(g);
      entry = {
        group: g,
        state: { ...st },
        targetPos: new THREE.Vector3(st.position.x, st.position.y, st.position.z),
      };
      this.players.set(st.id, entry);
    } else {
      entry.state = { ...st };
      entry.targetPos.set(st.position.x, st.position.y, st.position.z);
    }
    entry.group.visible = st.alive;
  }

  public update(realDt: number): void {
    const lerpAlpha = Math.min(1, realDt * 14);
    for (const entry of this.players.values()) {
      entry.group.position.lerp(entry.targetPos, lerpAlpha);
      entry.group.rotation.y = entry.state.yaw;
      entry.group.visible = entry.state.alive;
    }
  }

  public checkPvpHit(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    baseDamage: number,
  ): RemotePvpHitResult | null {
    let bestId: string | null = null;
    let bestDist = 90;
    let isHeadshot = false;
    for (const [id, entry] of this.players.entries()) {
      if (!entry.state.alive) continue;
      const p = entry.group.position;
      const headDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.3,
        p.y + 1.4,
        p.z - 0.3,
        p.x + 0.3,
        p.y + 1.9,
        p.z + 0.3,
        bestDist,
      );
      if (headDist >= 0 && headDist < bestDist) {
        bestDist = headDist;
        bestId = id;
        isHeadshot = true;
        continue;
      }
      const bodyDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.45,
        p.y,
        p.z - 0.45,
        p.x + 0.45,
        p.y + 1.4,
        p.z + 0.45,
        bestDist,
      );
      if (bodyDist >= 0 && bodyDist < bestDist) {
        bestDist = bodyDist;
        bestId = id;
        isHeadshot = false;
      }
    }
    if (!bestId) return null;
    return {
      targetId: bestId,
      damage: Math.round(baseDamage * (isHeadshot ? 1.65 : 1.0)),
      isHeadshot,
    };
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    for (const entry of this.players.values()) {
      if (entry.state.alive) {
        blips.push({
          x: entry.group.position.x,
          z: entry.group.position.z,
          kind: 'remote_player',
          label: entry.state.callsign.slice(0, 3).toUpperCase(),
        });
      }
    }
    return blips;
  }

  public clear(): void {
    for (const entry of this.players.values()) {
      disposeObjectSafe(entry.group);
      this.group.remove(entry.group);
    }
    this.players.clear();
  }
}
