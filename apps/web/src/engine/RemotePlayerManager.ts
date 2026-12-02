import * as THREE from 'three';
import { disposeObjectSafe } from '../assetSystem/AssetManager';
import { getPlayerModelById } from '../data/PlayerModels';
import { getWeaponById } from '../data/WeaponsCatalog';
import type {
  LiveRoomState,
  RemoteRoomPlayer,
} from '../multiplayer/MultiplayerClient';
import type { RadarBlip, Vec3Tuple } from '../types/game';
import { angleDiff, clamp, dist3D, rayIntersectsAABB } from '../utils/MathUtils';

interface RemotePlayerEntry {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  gunPivot: THREE.Group;
  torsoMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshBasicMaterial;
  beaconMat: THREE.MeshBasicMaterial;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  hpBarMat: THREE.MeshBasicMaterial;
  state: RemoteRoomPlayer;
  targetPos: THREE.Vector3;
  currentYaw: number;
  lastFiredMs: number;
  operatorId: string;
  weaponId: string;
}

export interface RemotePvpRayHit {
  targetId: string;
  distance: number;
  isHeadshot: boolean;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

/**
 * Manages 3D avatars, smooth network interpolation, operator/weapon appearance,
 * crouch-aware PvP hitbox raycasting, Co-op target lists, and radar blips
 * for remote Co-op / PvP players in a live multiplayer room.
 */
export class RemotePlayerManager {
  public readonly group = new THREE.Group();
  private readonly players = new Map<string, RemotePlayerEntry>();
  private isPvpRoom = false;

  constructor() {
    this.group.name = 'RemotePlayers';
  }

  public syncFromRoom(room: LiveRoomState, localPlayerId: string | null): void {
    const keepIds = new Set<string>();
    this.isPvpRoom = room.mode === 'pvp';
    for (const p of room.players) {
      if (p.id === localPlayerId) continue;
      keepIds.add(p.id);
      this.upsert(p, localPlayerId, this.isPvpRoom);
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
    this.isPvpRoom = isPvp;
    let entry = this.players.get(st.id);
    const op = getPlayerModelById(st.operatorId);
    const weap = getWeaponById(st.weaponId);

    if (!entry) {
      const g = new THREE.Group();
      const bodyGroup = new THREE.Group();
      const torsoMat = new THREE.MeshStandardMaterial({
        color: op.sleeveColor,
        roughness: 0.45,
        metalness: 0.38,
      });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.88, 6, 12), torsoMat);
      torso.position.y = 0.92;
      torso.castShadow = true;

      const accentMat = new THREE.MeshStandardMaterial({
        color: isPvp ? 0xef4444 : op.cuffAccent,
        roughness: 0.35,
        metalness: 0.45,
      });
      const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.36), accentMat);
      chestPlate.position.set(0, 1.08, 0);

      const visorMat = new THREE.MeshBasicMaterial({
        color: isPvp ? 0xf87171 : 0x7dd3fc,
      });
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), visorMat);
      visor.position.set(0, 1.56, -0.22);

      const gunPivot = new THREE.Group();
      gunPivot.position.set(0.28, 1.18, -0.18);
      const gunLen = clamp((weap.visual?.barrelLength ?? 0.26) + 0.42, 0.35, 1.05);
      const gun = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.14, gunLen),
        new THREE.MeshStandardMaterial({
          color: weap.visual?.chassisColor ?? 0x1e293b,
          metalness: 0.78,
          roughness: 0.3,
        }),
      );
      gun.position.set(0, 0, -gunLen * 0.42);
      gunPivot.add(gun);

      const beaconMat = new THREE.MeshBasicMaterial({
        color: isPvp ? 0xef4444 : st.downed ? 0xf59e0b : 0x34d399,
      });
      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), beaconMat);
      beacon.position.y = 2.24;

      const hpBarBg = new THREE.Mesh(
        new THREE.PlaneGeometry(0.84, 0.1),
        new THREE.MeshBasicMaterial({ color: 0x09090b, side: THREE.DoubleSide }),
      );
      hpBarBg.position.set(0, 2.02, 0);
      const hpBarMat = new THREE.MeshBasicMaterial({
        color: isPvp ? 0xef4444 : 0x38bdf8,
        side: THREE.DoubleSide,
      });
      const hpBarFill = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.065), hpBarMat);
      hpBarFill.position.set(0, 2.02, 0.005);

      bodyGroup.add(torso, chestPlate, visor, gunPivot);
      g.add(bodyGroup, beacon, hpBarBg, hpBarFill);
      g.position.set(st.position.x, st.position.y, st.position.z);
      g.rotation.y = st.yaw;
      this.group.add(g);

      entry = {
        group: g,
        bodyGroup,
        gunPivot,
        torsoMat,
        visorMat,
        beaconMat,
        hpBarBg,
        hpBarFill,
        hpBarMat,
        state: { ...st, position: { ...st.position } },
        targetPos: new THREE.Vector3(st.position.x, st.position.y, st.position.z),
        currentYaw: st.yaw,
        lastFiredMs: -99_000,
        operatorId: st.operatorId,
        weaponId: st.weaponId,
      };
      this.players.set(st.id, entry);
    } else {
      if (entry.operatorId !== st.operatorId) {
        entry.operatorId = st.operatorId;
        entry.torsoMat.color.setHex(op.sleeveColor);
      }
      entry.weaponId = st.weaponId;
      entry.state = { ...st, position: { ...st.position } };
      entry.targetPos.set(st.position.x, st.position.y, st.position.z);
    }

    const hpRatio = clamp(st.hp / Math.max(1, st.maxHp || 100), 0, 1);
    entry.hpBarFill.scale.x = Math.max(0.001, hpRatio);
    entry.hpBarFill.position.x = -(1 - hpRatio) * 0.4;
    entry.beaconMat.color.setHex(
      st.downed ? 0xf59e0b : isPvp ? 0xef4444 : 0x34d399,
    );
    entry.hpBarMat.color.setHex(
      st.downed ? 0xf59e0b : isPvp ? 0xef4444 : 0x38bdf8,
    );
    entry.group.visible = st.alive;
  }

  public markPlayerFired(playerId: string): void {
    const entry = this.players.get(playerId);
    if (entry) {
      entry.lastFiredMs = performance.now();
    }
  }

  public update(realDt: number, cameraPos?: Vec3Tuple): void {
    const posAlpha = Math.min(1, realDt * 14);
    const yawAlpha = Math.min(1, realDt * 16);
    for (const entry of this.players.values()) {
      entry.group.position.lerp(entry.targetPos, posAlpha);
      entry.currentYaw += angleDiff(entry.currentYaw, entry.state.yaw) * yawAlpha;
      entry.group.rotation.y = entry.currentYaw;
      entry.gunPivot.rotation.x = clamp(entry.state.pitch, -1.2, 1.2);

      const targetScaleY = entry.state.downed ? 0.52 : entry.state.crouching ? 0.68 : 1.0;
      entry.bodyGroup.scale.y += (targetScaleY - entry.bodyGroup.scale.y) * Math.min(1, realDt * 12);

      if (cameraPos) {
        const dx = cameraPos.x - entry.group.position.x;
        const dz = cameraPos.z - entry.group.position.z;
        const barYaw = Math.atan2(dx, dz) - entry.currentYaw;
        entry.hpBarBg.rotation.y = barYaw;
        entry.hpBarFill.rotation.y = barYaw;
      }

      entry.group.visible = entry.state.alive;
    }
  }

  public raycastPvpTarget(
    origin: Vec3Tuple,
    dir: Vec3Tuple,
    maxDist: number,
  ): RemotePvpRayHit | null {
    let best: RemotePvpRayHit | null = null;
    let bestDist = maxDist;

    for (const [id, entry] of this.players.entries()) {
      if (!entry.state.alive) continue;
      const p = entry.group.position;
      const crouch = entry.state.crouching || entry.state.downed;
      const headMinY = crouch ? p.y + 0.84 : p.y + 1.4;
      const headMaxY = crouch ? p.y + 1.32 : p.y + 1.9;
      const bodyMaxY = headMinY;

      const headDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.28,
        headMinY,
        p.z - 0.28,
        p.x + 0.28,
        headMaxY,
        p.z + 0.28,
        bestDist,
      );
      if (headDist >= 0 && headDist < bestDist) {
        bestDist = headDist;
        best = {
          targetId: id,
          distance: headDist,
          isHeadshot: true,
          point: {
            x: origin.x + dir.x * headDist,
            y: origin.y + dir.y * headDist,
            z: origin.z + dir.z * headDist,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
        continue;
      }

      const bodyDist = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        p.x - 0.44,
        p.y,
        p.z - 0.44,
        p.x + 0.44,
        bodyMaxY,
        p.z + 0.44,
        bestDist,
      );
      if (bodyDist >= 0 && bodyDist < bestDist) {
        bestDist = bodyDist;
        best = {
          targetId: id,
          distance: bodyDist,
          isHeadshot: false,
          point: {
            x: origin.x + dir.x * bodyDist,
            y: origin.y + dir.y * bodyDist,
            z: origin.z + dir.z * bodyDist,
          },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
      }
    }
    return best;
  }

  public findPlayersInRadius(
    center: Vec3Tuple,
    radius: number,
  ): Array<{ targetId: string; distance: number; position: Vec3Tuple }> {
    const out: Array<{ targetId: string; distance: number; position: Vec3Tuple }> = [];
    for (const [id, entry] of this.players.entries()) {
      if (!entry.state.alive) continue;
      const pos: Vec3Tuple = {
        x: entry.group.position.x,
        y: entry.group.position.y,
        z: entry.group.position.z,
      };
      const d = dist3D(center, pos);
      if (d <= radius) {
        out.push({ targetId: id, distance: d, position: pos });
      }
    }
    return out;
  }

  public getAliveCoopTargets(): Array<{
    id: string;
    callsign: string;
    position: Vec3Tuple;
    downed: boolean;
  }> {
    const out: Array<{
      id: string;
      callsign: string;
      position: Vec3Tuple;
      downed: boolean;
    }> = [];
    for (const [id, entry] of this.players.entries()) {
      if (!entry.state.alive) continue;
      out.push({
        id,
        callsign: entry.state.callsign,
        position: {
          x: entry.group.position.x,
          y: entry.group.position.y,
          z: entry.group.position.z,
        },
        downed: entry.state.downed,
      });
    }
    return out;
  }

  public findNearestDownedAlly(
    playerPos: Vec3Tuple,
    maxDist = 3.2,
  ): { id: string; callsign: string; position: Vec3Tuple } | null {
    let best: { id: string; callsign: string; position: Vec3Tuple } | null = null;
    let bestDist = maxDist;
    for (const [id, entry] of this.players.entries()) {
      if (!entry.state.alive || !entry.state.downed) continue;
      const pos = {
        x: entry.group.position.x,
        y: entry.group.position.y,
        z: entry.group.position.z,
      };
      const d = dist3D(playerPos, pos);
      if (d <= bestDist) {
        bestDist = d;
        best = { id, callsign: entry.state.callsign, position: pos };
      }
    }
    return best;
  }

  public getPlayerPosition(playerId: string): Vec3Tuple | null {
    const entry = this.players.get(playerId);
    if (!entry) return null;
    return {
      x: entry.group.position.x,
      y: entry.group.position.y,
      z: entry.group.position.z,
    };
  }

  public getRadarBlips(playerPos?: Vec3Tuple, uavActive = false): RadarBlip[] {
    const now = performance.now();
    const blips: RadarBlip[] = [];
    for (const entry of this.players.values()) {
      if (!entry.state.alive) continue;
      if (this.isPvpRoom) {
        const recentlyFired = now - entry.lastFiredMs < 2600;
        const close =
          playerPos !== undefined && dist3D(playerPos, entry.group.position) <= 14.0;
        if (!uavActive && !recentlyFired && !close) {
          continue;
        }
        blips.push({
          x: entry.group.position.x,
          z: entry.group.position.z,
          kind: 'enemy',
          label: entry.state.callsign.slice(0, 3).toUpperCase(),
        });
      } else {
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
