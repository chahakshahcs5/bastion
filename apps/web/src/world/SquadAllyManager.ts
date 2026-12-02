import * as THREE from 'three';
import {
  assetManager,
  disposeObjectSafe,
  type SkinnedModelInstance,
} from '../assetSystem/AssetManager';
import { ASSET_MANIFEST } from '../assetSystem/AssetManifest';
import type {
  RadarBlip,
  SquadAllyHudStatus,
  SquadOrder,
  Vec3Tuple,
} from '../types/game';
import { clamp } from '../utils/MathUtils';
import { computeSquadAllyTarget } from '../utils/TacticalSystemsLogic';

export interface SquadEnemyTarget {
  id: string;
  position: Vec3Tuple;
  alive: boolean;
}

interface AllyTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
}

interface SquadAllyEntity {
  id: string;
  callsign: string;
  assetKey: 'tacticalGunner' | 'cyberRunner';
  group: THREE.Group;
  visualRoot: THREE.Group;
  skinned?: SkinnedModelInstance;
  position: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  fireCooldown: number;
  bobPhase: number;
  stateLabel: string;
  muzzleOffsetY: number;
}

const _tmpStart = new THREE.Vector3();
const _tmpEnd = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

const ORDER_SEQUENCE: readonly SquadOrder[] = ['follow', 'hold', 'flank', 'revive'];

/**
 * Friendly AI Squadmates (ECHO-1 & NOVA-2) with tactical command wheel
 * (FOLLOW, HOLD, FLANK, REVIVE), autonomous target engagement, priority
 * targeting of player 3D pings, and downed-player rescue/revival.
 */
export class SquadAllyManager {
  public readonly root = new THREE.Group();
  private readonly allies: SquadAllyEntity[] = [];
  private readonly tracers: AllyTracer[] = [];
  private readonly tracerGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 5);
  private order: SquadOrder = 'follow';
  private holdAnchor: Vec3Tuple | null = null;
  private priorityTargetPos: Vec3Tuple | null = null;
  private priorityTargetTimer = 0;
  private disposed = false;
  private readonly isSoftwareGl: boolean;

  constructor(scene: THREE.Scene, isSoftwareGl = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.root.name = 'SquadAllyRoot';
    scene.add(this.root);

    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.tracers.push({ mesh, mat, life: 0 });
    }
  }

  public getOrder(): SquadOrder {
    return this.order;
  }

  public setOrder(order: SquadOrder, playerPos: Vec3Tuple): void {
    this.order = order;
    if (order === 'hold') {
      this.holdAnchor = { x: playerPos.x, y: playerPos.y, z: playerPos.z };
    }
  }

  public cycleOrder(playerPos: Vec3Tuple): SquadOrder {
    const idx = ORDER_SEQUENCE.indexOf(this.order);
    const next = ORDER_SEQUENCE[(idx + 1) % ORDER_SEQUENCE.length];
    this.setOrder(next, playerPos);
    return next;
  }

  public setPriorityTarget(pos: Vec3Tuple): void {
    this.priorityTargetPos = { ...pos };
    this.priorityTargetTimer = 14.0;
  }

  public reset(playerSpawn: Vec3Tuple, enabled: boolean): void {
    this.clearAllies();
    this.order = 'follow';
    this.holdAnchor = null;
    this.priorityTargetPos = null;
    this.priorityTargetTimer = 0;
    for (const t of this.tracers) {
      t.life = 0;
      t.mesh.visible = false;
    }

    if (!enabled) return;

    const specs: Array<{
      id: string;
      callsign: string;
      assetKey: 'tacticalGunner' | 'cyberRunner';
      offsetX: number;
      offsetZ: number;
      accentHex: number;
    }> = [
      {
        id: 'ally_echo',
        callsign: 'ECHO-1',
        assetKey: 'tacticalGunner',
        offsetX: -2.8,
        offsetZ: 2.2,
        accentHex: 0x38bdf8,
      },
      {
        id: 'ally_nova',
        callsign: 'NOVA-2',
        assetKey: 'cyberRunner',
        offsetX: 2.8,
        offsetZ: 2.2,
        accentHex: 0x34d399,
      },
    ];

    for (const spec of specs) {
      const group = new THREE.Group();
      const visualRoot = this.buildProceduralOperative(spec.accentHex);
      group.add(visualRoot);

      // Overhead friendly chevron beacon (clearly distinguishes squadmates from hostiles)
      const haloMat = new THREE.MeshBasicMaterial({
        color: spec.accentHex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const halo = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), haloMat);
      halo.position.set(0, 2.25, 0);
      halo.name = 'AllyChevron';
      group.add(halo);

      const spawnX = clamp(playerSpawn.x + spec.offsetX, -38, 38);
      const spawnZ = clamp(playerSpawn.z + spec.offsetZ, -38, 38);
      group.position.set(spawnX, playerSpawn.y, spawnZ);
      this.root.add(group);

      const entity: SquadAllyEntity = {
        id: spec.id,
        callsign: spec.callsign,
        assetKey: spec.assetKey,
        group,
        visualRoot,
        position: group.position,
        yaw: 0,
        hp: 150,
        maxHp: 150,
        alive: true,
        respawnTimer: 0,
        fireCooldown: 0.4 + Math.random() * 0.4,
        bobPhase: Math.random() * Math.PI * 2,
        stateLabel: 'FOLLOW',
        muzzleOffsetY: 1.38,
      };
      this.allies.push(entity);

      // Upgrade procedural operative asynchronously with animated skinned GLB model on hardware GPU
      if (!this.isSoftwareGl) {
        void assetManager
          .instantiateSkinned(ASSET_MANIFEST.characters[spec.assetKey], {
            targetHeight: 1.82,
            groundBottom: true,
            tintHex: spec.accentHex,
            tintStrength: 0.28,
          })
          .then((inst) => {
            if (this.disposed || !this.allies.includes(entity)) {
              disposeObjectSafe(inst.group);
              return;
            }
            group.remove(entity.visualRoot);
            disposeObjectSafe(entity.visualRoot);
            entity.visualRoot = inst.group;
            entity.skinned = inst;
            group.add(inst.group);
          })
          .catch(() => {});
      }
    }
  }

  private buildProceduralOperative(accentHex: number): THREE.Group {
    const g = new THREE.Group();
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.55,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.82,
      metalness: 0.1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.4,
    });

    // Legs (bottom-center grounded at y = 0)
    const legGeo = new THREE.BoxGeometry(0.18, 0.78, 0.2);
    const leftLeg = new THREE.Mesh(legGeo, clothMat);
    leftLeg.position.set(-0.14, 0.39, 0);
    const rightLeg = new THREE.Mesh(legGeo, clothMat);
    rightLeg.position.set(0.14, 0.39, 0);
    g.add(leftLeg, rightLeg);

    // Armored torso + plate carrier
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.28), armorMat);
    torso.position.set(0, 1.09, 0);
    g.add(torso);

    // Shoulder pads
    const padGeo = new THREE.BoxGeometry(0.16, 0.18, 0.26);
    const lPad = new THREE.Mesh(padGeo, accentMat);
    lPad.position.set(-0.34, 1.32, 0);
    const rPad = new THREE.Mesh(padGeo, accentMat);
    rPad.position.set(0.34, 1.32, 0);
    g.add(lPad, rPad);

    // Helmet + glowing friendly visor
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), armorMat);
    head.position.set(0, 1.56, 0);
    g.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.05), accentMat);
    visor.position.set(0, 1.57, 0.14);
    g.add(visor);

    // Carbine rifle silhouette
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.68), armorMat);
    rifle.position.set(0.26, 1.15, 0.26);
    g.add(rifle);

    return g;
  }

  public damageNearestAlly(origin: Vec3Tuple, amount: number): void {
    let closest: SquadAllyEntity | null = null;
    let bestDist = 14;
    for (const a of this.allies) {
      if (!a.alive) continue;
      const d = Math.hypot(a.position.x - origin.x, a.position.z - origin.z);
      if (d < bestDist) {
        bestDist = d;
        closest = a;
      }
    }
    if (!closest) return;
    closest.hp = Math.max(0, closest.hp - amount);
    if (closest.hp <= 0) {
      closest.alive = false;
      closest.respawnTimer = 14.0;
      closest.group.visible = false;
      closest.stateLabel = 'REGROUPING';
    }
  }

  public update(
    dt: number,
    playerPos: Vec3Tuple,
    playerYaw: number,
    playerDowned: boolean,
    enemies: readonly SquadEnemyTarget[],
    onDealDamageToEnemy: (enemyId: string, damage: number, allyCallsign: string) => void,
    onAllyReviveProgress: (deltaProgress: number, allyCallsign: string) => void,
  ): void {
    // Update cyan tracer bolts
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) {
          t.mesh.visible = false;
        } else {
          t.mat.opacity = Math.min(1, t.life / 0.09);
        }
      }
    }

    if (this.priorityTargetTimer > 0) {
      this.priorityTargetTimer = Math.max(0, this.priorityTargetTimer - dt);
      if (this.priorityTargetTimer <= 0) this.priorityTargetPos = null;
    }

    const activeOrder: SquadOrder = playerDowned ? 'revive' : this.order;

    for (let i = 0; i < this.allies.length; i++) {
      const ally = this.allies[i];

      if (!ally.alive) {
        ally.respawnTimer -= dt;
        if (ally.respawnTimer <= 0) {
          ally.alive = true;
          ally.hp = ally.maxHp;
          ally.position.set(
            clamp(playerPos.x + (i === 0 ? -3.2 : 3.2), -38, 38),
            0,
            clamp(playerPos.z + 2.5, -38, 38),
          );
          ally.group.visible = true;
          ally.stateLabel = 'READY';
        }
        continue;
      }

      // Passive out-of-combat regen for squadmates
      if (ally.hp < ally.maxHp) {
        ally.hp = Math.min(ally.maxHp, ally.hp + 5.5 * dt);
      }

      // Pick best target enemy (strongly prioritizing player-pinged enemy!)
      let bestEnemy: SquadEnemyTarget | null = null;
      let bestScore = Infinity;
      for (const e of enemies) {
        if (!e.alive) continue;
        const dAlly = Math.hypot(e.position.x - ally.position.x, e.position.z - ally.position.z);
        if (dAlly > 38) continue;
        let score = dAlly;
        if (this.priorityTargetPos) {
          const dPing = Math.hypot(
            e.position.x - this.priorityTargetPos.x,
            e.position.z - this.priorityTargetPos.z,
          );
          if (dPing < 6.0) score -= 24;
        }
        if (score < bestScore) {
          bestScore = score;
          bestEnemy = e;
        }
      }

      const targetPos = computeSquadAllyTarget(
        activeOrder,
        playerPos,
        playerYaw,
        i,
        this.holdAnchor,
        bestEnemy ? bestEnemy.position : null,
      );

      // Move toward tactical destination
      const dx = targetPos.x - ally.position.x;
      const dz = targetPos.z - ally.position.z;
      const dist = Math.hypot(dx, dz);
      const moveSpeed = activeOrder === 'revive' ? 7.6 : activeOrder === 'flank' ? 6.6 : 6.1;

      const isMoving = dist > 0.65;
      if (isMoving) {
        const step = Math.min(dist, moveSpeed * dt);
        ally.position.x = clamp(ally.position.x + (dx / dist) * step, -40, 40);
        ally.position.z = clamp(ally.position.z + (dz / dist) * step, -40, 40);
        ally.position.y = 0;
        ally.bobPhase += dt * 9.5;
        ally.visualRoot.position.y = ally.skinned ? 0 : Math.abs(Math.sin(ally.bobPhase)) * 0.06;
        if (!bestEnemy) {
          ally.yaw = Math.atan2(dx, dz);
        }
      } else {
        ally.visualRoot.position.y *= 0.85;
      }

      if (ally.skinned) {
        ally.skinned.playIntent(isMoving ? 'run' : 'idle', 0.18, isMoving ? 1.15 : 1.0);
        ally.skinned.mixer.update(dt);
      }

      // Spin chevron gently
      const chevron = ally.group.getObjectByName('AllyChevron');
      if (chevron) {
        chevron.rotation.y += dt * 2.2;
      }

      // Auto-revive player when downed & close
      const distToPlayer = Math.hypot(playerPos.x - ally.position.x, playerPos.z - ally.position.z);
      if (playerDowned && distToPlayer <= 3.3) {
        ally.stateLabel = 'REVIVING';
        const rate = this.order === 'revive' ? 0.52 : 0.38;
        onAllyReviveProgress(rate * dt, ally.callsign);
      } else if (bestEnemy) {
        ally.stateLabel =
          activeOrder === 'flank'
            ? 'FLANKING'
            : activeOrder === 'hold'
              ? 'HOLDING'
              : 'ENGAGING';
      } else {
        ally.stateLabel = activeOrder.toUpperCase();
      }

      // Face enemy & fire covering burst
      ally.fireCooldown = Math.max(0, ally.fireCooldown - dt);
      if (bestEnemy) {
        const ex = bestEnemy.position.x - ally.position.x;
        const ez = bestEnemy.position.z - ally.position.z;
        ally.yaw = Math.atan2(ex, ez);
        if (ally.fireCooldown <= 0 && !playerDowned) {
          ally.fireCooldown = 0.62 + Math.random() * 0.35;
          const dmg = 16 + Math.floor(Math.random() * 7);
          this.spawnTracer(
            ally.position.x,
            ally.position.y + ally.muzzleOffsetY,
            ally.position.z,
            bestEnemy.position.x,
            bestEnemy.position.y + 1.15,
            bestEnemy.position.z,
          );
          onDealDamageToEnemy(bestEnemy.id, dmg, ally.callsign);
        }
      }

      ally.group.rotation.y = ally.yaw;
    }
  }

  private spawnTracer(
    sx: number,
    sy: number,
    sz: number,
    ex: number,
    ey: number,
    ez: number,
  ): void {
    const slot = this.tracers.find((t) => t.life <= 0) ?? this.tracers[0];
    _tmpStart.set(sx, sy, sz);
    _tmpEnd.set(ex, ey, ez);
    _tmpDir.subVectors(_tmpEnd, _tmpStart);
    const len = _tmpDir.length();
    if (len < 0.1) return;
    _tmpMid.addVectors(_tmpStart, _tmpEnd).multiplyScalar(0.5);
    slot.mesh.position.copy(_tmpMid);
    slot.mesh.scale.set(1, len, 1);
    slot.mesh.quaternion.setFromUnitVectors(_upAxis, _tmpDir.normalize());
    slot.mat.opacity = 0.92;
    slot.mesh.visible = true;
    slot.life = 0.095;
  }

  public getHudStatus(): SquadAllyHudStatus[] {
    return this.allies.map((a) => ({
      id: a.id,
      callsign: a.callsign,
      hp: Math.round(a.hp),
      maxHp: a.maxHp,
      alive: a.alive,
      stateLabel: a.stateLabel,
    }));
  }

  public getRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    for (const a of this.allies) {
      if (!a.alive) continue;
      blips.push({
        x: a.position.x,
        z: a.position.z,
        kind: 'ally',
        label: a.callsign,
      });
    }
    return blips;
  }

  private clearAllies(): void {
    for (const a of this.allies) {
      this.root.remove(a.group);
      disposeObjectSafe(a.group);
    }
    this.allies.length = 0;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAllies();
    for (const t of this.tracers) {
      this.root.remove(t.mesh);
      t.mat.dispose();
    }
    this.tracers.length = 0;
    this.tracerGeo.dispose();
  }
}
