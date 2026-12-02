import RAPIER from '@dimforge/rapier3d-compat';
import type { BoxColliderDef, RampColliderDef, Vec3Tuple } from '../types/game';
import { clamp, rayIntersectsAABB } from '../utils/MathUtils';

export interface CharacterMoveResult {
  position: Vec3Tuple;
  grounded: boolean;
  hitCeiling: boolean;
}

export interface WorldRayHit {
  distance: number;
  point: Vec3Tuple;
  normal: Vec3Tuple;
  boxId?: string;
  tag?: BoxColliderDef['tag'];
  boxThickness?: number;
}

/**
 * Production Rapier3D physics wrapper with KinematicCharacterController
 * (stair auto-stepping, smooth wall sliding, slope climbing) and deterministic
 * analytical fallback if WASM fails in a constrained environment.
 */
export class PhysicsWorld {
  private world: RAPIER.World | null = null;
  private controller: RAPIER.KinematicCharacterController | null = null;
  private playerBody: RAPIER.RigidBody | null = null;
  private playerCollider: RAPIER.Collider | null = null;
  private currentHalfHeight = 0.52;
  private currentRadius = 0.38;

  private boxes: BoxColliderDef[] = [];
  private ramps: RampColliderDef[] = [];
  private staticBodies: RAPIER.RigidBody[] = [];
  private staticBodyById = new Map<string, RAPIER.RigidBody>();
  private boxByColliderHandle = new Map<number, BoxColliderDef>();
  public backend: 'RAPIER' | 'FALLBACK' = 'FALLBACK';

  public async init(): Promise<void> {
    try {
      await RAPIER.init();
      this.world = new RAPIER.World({ x: 0, y: -22.0, z: 0 });
      this.controller = this.world.createCharacterController(0.025);
      this.controller.setUp({ x: 0, y: 1, z: 0 });
      this.controller.enableAutostep(0.36, 0.3, true);
      this.controller.enableSnapToGround(0.18);
      this.controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
      this.controller.setMinSlopeSlideAngle((54 * Math.PI) / 180);
      this.controller.setSlideEnabled(true);
      this.backend = 'RAPIER';
    } catch {
      this.world = null;
      this.controller = null;
      this.backend = 'FALLBACK';
    }
  }

  public clearStaticWorld(): void {
    if (this.world) {
      for (const rb of this.staticBodies) {
        this.world.removeRigidBody(rb);
      }
    }
    this.staticBodies = [];
    this.staticBodyById.clear();
    this.boxByColliderHandle.clear();
    this.boxes = [];
    this.ramps = [];
  }

  public rebuildStaticWorld(boxes: BoxColliderDef[], ramps: RampColliderDef[]): void {
    this.clearStaticWorld();
    this.buildStaticWorld(boxes, ramps);
  }

  public addBoxCollider(box: BoxColliderDef, skipStep = false): void {
    // Avoid duplicates if a barrel/destructible respawns
    if (this.staticBodyById.has(box.id)) {
      this.removeBoxCollider(box.id, true);
    }
    this.boxes.push(box);
    if (!this.world) return;
    const rbDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      box.center.x,
      box.center.y,
      box.center.z,
    );
    const rb = this.world.createRigidBody(rbDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(
      box.halfExtents.x,
      box.halfExtents.y,
      box.halfExtents.z,
    );
    const col = this.world.createCollider(colDesc, rb);
    this.staticBodies.push(rb);
    this.staticBodyById.set(box.id, rb);
    this.boxByColliderHandle.set(col.handle, box);
    if (!skipStep) this.world.step();
  }

  public removeBoxCollider(id: string, skipStep = false): void {
    this.boxes = this.boxes.filter((b) => b.id !== id);
    const rb = this.staticBodyById.get(id);
    if (rb && this.world) {
      for (let i = 0; i < rb.numColliders(); i++) {
        const col = rb.collider(i);
        if (col) this.boxByColliderHandle.delete(col.handle);
      }
      this.world.removeRigidBody(rb);
      this.staticBodies = this.staticBodies.filter((b) => b !== rb);
      this.staticBodyById.delete(id);
      if (!skipStep) this.world.step();
    }
  }

  public flushStaticChanges(): void {
    this.world?.step();
  }

  public buildStaticWorld(boxes: BoxColliderDef[], ramps: RampColliderDef[]): void {
    this.boxes = [...boxes];
    this.ramps = ramps;

    if (!this.world) return;

    for (const box of boxes) {
      const rbDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
        box.center.x,
        box.center.y,
        box.center.z,
      );
      const rb = this.world.createRigidBody(rbDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(
        box.halfExtents.x,
        box.halfExtents.y,
        box.halfExtents.z,
      );
      const col = this.world.createCollider(colDesc, rb);
      this.staticBodies.push(rb);
      this.staticBodyById.set(box.id, rb);
      this.boxByColliderHandle.set(col.handle, box);
    }

    // Build smooth sloped wedges for stairs using Rapier trimesh colliders
    for (const ramp of ramps) {
      const { minX, maxX, minZ, maxZ, yStart, yEnd, axis, direction } = ramp;
      const yA = direction === 1 ? yStart : yEnd;
      const yB = direction === 1 ? yEnd : yStart;

      let vertices: Float32Array;
      if (axis === 'z') {
        vertices = new Float32Array([
          minX,
          yStart - 0.25,
          minZ,
          maxX,
          yStart - 0.25,
          minZ,
          maxX,
          yStart - 0.25,
          maxZ,
          minX,
          yStart - 0.25,
          maxZ,
          minX,
          yA,
          minZ,
          maxX,
          yA,
          minZ,
          maxX,
          yB,
          maxZ,
          minX,
          yB,
          maxZ,
        ]);
      } else {
        vertices = new Float32Array([
          minX,
          yStart - 0.25,
          minZ,
          maxX,
          yStart - 0.25,
          minZ,
          maxX,
          yStart - 0.25,
          maxZ,
          minX,
          yStart - 0.25,
          maxZ,
          minX,
          yA,
          minZ,
          maxX,
          yB,
          minZ,
          maxX,
          yB,
          maxZ,
          minX,
          yA,
          maxZ,
        ]);
      }

      const indices = new Uint32Array([
        4, 7, 6, 4, 6, 5, 0, 1, 2, 0, 2, 3, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3,
        7, 4, 3, 4, 0,
      ]);

      const rb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const colDesc = RAPIER.ColliderDesc.trimesh(vertices, indices);
      this.world.createCollider(colDesc, rb);
      this.staticBodies.push(rb);
    }
    this.world.step();
  }

  public createPlayerCapsule(spawnFeet: Vec3Tuple, radius: number, standHeight: number): void {
    this.currentRadius = radius;
    this.currentHalfHeight = Math.max(0.12, (standHeight - 2 * radius) * 0.5);

    if (!this.world) return;
    if (this.playerBody) {
      this.world.removeRigidBody(this.playerBody);
    }

    const centerY = spawnFeet.y + this.currentHalfHeight + radius;
    const rbDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawnFeet.x,
      centerY,
      spawnFeet.z,
    );
    this.playerBody = this.world.createRigidBody(rbDesc);
    const colDesc = RAPIER.ColliderDesc.capsule(this.currentHalfHeight, radius);
    this.playerCollider = this.world.createCollider(colDesc, this.playerBody);
    this.world.step();
  }

  public teleportPlayer(feetPos: Vec3Tuple): void {
    if (!this.playerBody) return;
    const centerY = feetPos.y + this.currentHalfHeight + this.currentRadius;
    this.playerBody.setNextKinematicTranslation({
      x: feetPos.x,
      y: centerY,
      z: feetPos.z,
    });
    this.playerBody.setTranslation({ x: feetPos.x, y: centerY, z: feetPos.z }, true);
    this.world?.step();
  }

  public setPlayerHeight(totalHeight: number, feetPos: Vec3Tuple): void {
    const targetHalf = Math.max(0.1, (totalHeight - 2 * this.currentRadius) * 0.5);
    if (Math.abs(targetHalf - this.currentHalfHeight) < 0.015) return;
    this.currentHalfHeight = targetHalf;
    if (!this.world || !this.playerBody) return;
    if (this.playerCollider) {
      this.world.removeCollider(this.playerCollider, false);
    }
    const centerY = feetPos.y + this.currentHalfHeight + this.currentRadius;
    this.playerBody.setTranslation({ x: feetPos.x, y: centerY, z: feetPos.z }, true);
    const colDesc = RAPIER.ColliderDesc.capsule(this.currentHalfHeight, this.currentRadius);
    this.playerCollider = this.world.createCollider(colDesc, this.playerBody);
    this.world.step();
  }

  public canStandAt(feetPos: Vec3Tuple, standHeight: number): boolean {
    const checkMinY = feetPos.y + 0.9;
    const checkMaxY = feetPos.y + standHeight;
    const r = this.currentRadius * 0.88;
    for (const box of this.boxes) {
      if (box.tag === 'ground') continue;
      const bMinX = box.center.x - box.halfExtents.x;
      const bMaxX = box.center.x + box.halfExtents.x;
      const bMinY = box.center.y - box.halfExtents.y;
      const bMaxY = box.center.y + box.halfExtents.y;
      const bMinZ = box.center.z - box.halfExtents.z;
      const bMaxZ = box.center.z + box.halfExtents.z;
      if (
        feetPos.x + r > bMinX &&
        feetPos.x - r < bMaxX &&
        feetPos.z + r > bMinZ &&
        feetPos.z - r < bMaxZ &&
        checkMaxY > bMinY &&
        checkMinY < bMaxY
      ) {
        return false;
      }
    }
    return true;
  }

  public movePlayer(
    feetPos: Vec3Tuple,
    desiredDelta: Vec3Tuple,
    wasGrounded = true,
  ): CharacterMoveResult {
    const ascending = desiredDelta.y > 0.002;

    if (this.world && this.controller && this.playerBody && this.playerCollider) {
      const centerOffset = this.currentHalfHeight + this.currentRadius;
      const startCenter = { x: feetPos.x, y: feetPos.y + centerOffset, z: feetPos.z };
      this.playerBody.setTranslation(startCenter, true);
      this.playerBody.setNextKinematicTranslation(startCenter);
      // Sync Rapier's collider transform to the updated kinematic body before sweeping!
      // Without this, playerCollider stays frozen at spawn ground height and blocks downward fall.
      this.world.propagateModifiedBodyPositionsToColliders();

      // Never snap to ground or auto-step while jumping/ascending or airborne
      if (ascending || !wasGrounded) {
        this.controller.disableSnapToGround();
        this.controller.disableAutostep();
      } else {
        this.controller.enableSnapToGround(0.18);
        this.controller.enableAutostep(0.36, 0.3, true);
      }

      this.controller.computeColliderMovement(this.playerCollider, desiredDelta);
      const corrected = this.controller.computedMovement();
      const rapierGrounded = this.controller.computedGrounded();

      const candidate: Vec3Tuple = {
        x: clamp(feetPos.x + corrected.x, -44, 44),
        y: Math.max(0, feetPos.y + corrected.y),
        z: clamp(feetPos.z + corrected.z, -44, 44),
      };

      // Deterministic solid-box enforcement pass so player NEVER clips through props/walls/tanks/crates
      const resolved = this.enforceSolidBoxConstraints(feetPos, candidate, ascending);

      const finalCenter = {
        x: resolved.position.x,
        y: resolved.position.y + centerOffset,
        z: resolved.position.z,
      };
      this.playerBody.setTranslation(finalCenter, true);
      this.playerBody.setNextKinematicTranslation(finalCenter);
      this.world.propagateModifiedBodyPositionsToColliders();

      const hitCeiling = resolved.hitCeiling || (ascending && corrected.y < desiredDelta.y * 0.35);
      const grounded =
        !ascending && (rapierGrounded || resolved.grounded || resolved.position.y <= 0.004);
      return { position: resolved.position, grounded, hitCeiling };
    }

    return this.movePlayerFallback(feetPos, desiredDelta, ascending);
  }

  /**
   * Deterministic post-pass against all solid world boxes & ramps.
   * Guarantees zero wall/prop penetration even across rapid movement, crouching, or dynamic props.
   */
  private enforceSolidBoxConstraints(
    prevFeet: Vec3Tuple,
    nextFeet: Vec3Tuple,
    ascending: boolean,
  ): CharacterMoveResult {
    const r = this.currentRadius;
    const h = this.currentHalfHeight * 2 + r * 2;
    const totalDx = clamp(nextFeet.x, -44, 44) - prevFeet.x;
    const totalDy = nextFeet.y - prevFeet.y;
    const totalDz = clamp(nextFeet.z, -44, 44) - prevFeet.z;
    const horizDist = Math.hypot(totalDx, totalDz);
    const subSteps = Math.max(1, Math.min(16, Math.ceil(horizDist / 0.24)));

    let curX = prevFeet.x;
    let curY = prevFeet.y;
    let curZ = prevFeet.z;
    let hitCeiling = false;
    let grounded = false;

    for (let s = 0; s < subSteps; s++) {
      const stepPrevY = curY;
      let x = clamp(curX + totalDx / subSteps, -44, 44);
      let y = curY + totalDy / subSteps;
      let z = clamp(curZ + totalDz / subSteps, -44, 44);
      let floorY = 0;

      for (const ramp of this.ramps) {
        if (
          x >= ramp.minX - r * 0.4 &&
          x <= ramp.maxX + r * 0.4 &&
          z >= ramp.minZ - r * 0.4 &&
          z <= ramp.maxZ + r * 0.4
        ) {
          const t =
            ramp.axis === 'z'
              ? (z - ramp.minZ) / Math.max(0.01, ramp.maxZ - ramp.minZ)
              : (x - ramp.minX) / Math.max(0.01, ramp.maxX - ramp.minX);
          const progress = ramp.direction === 1 ? t : 1 - t;
          const ry = ramp.yStart + (ramp.yEnd - ramp.yStart) * clamp(progress, 0, 1);
          if (!ascending && y <= ry + 0.35 && stepPrevY >= ry - 0.55) {
            floorY = Math.max(floorY, ry);
          }
        }
      }

      // Two solver iterations per substep handle corners cleanly without jitter
      for (let iter = 0; iter < 2; iter++) {
        for (const box of this.boxes) {
          if (box.tag === 'ground') continue;
          const minX = box.center.x - box.halfExtents.x - r;
          const maxX = box.center.x + box.halfExtents.x + r;
          const minY = box.center.y - box.halfExtents.y;
          const maxY = box.center.y + box.halfExtents.y;
          const minZ = box.center.z - box.halfExtents.z - r;
          const maxZ = box.center.z + box.halfExtents.z + r;

          if (x > minX && x < maxX && z > minZ && z < maxZ) {
            // Standing or landing on top of box/rooftop/cover
            if (!ascending && stepPrevY >= maxY - 0.32 && y <= maxY + 0.04) {
              floorY = Math.max(floorY, maxY);
              continue;
            }
            // Ceiling collision while jumping
            if (stepPrevY + h <= minY + 0.25 && y + h > minY) {
              y = Math.min(y, minY - h);
              hitCeiling = true;
              continue;
            }
            // Solid horizontal push-out
            if (y < maxY - 0.06 && y + h > minY + 0.06) {
              const dxMin = Math.abs(x - minX);
              const dxMax = Math.abs(maxX - x);
              const dzMin = Math.abs(z - minZ);
              const dzMax = Math.abs(maxZ - z);
              const minPen = Math.min(dxMin, dxMax, dzMin, dzMax);
              if (minPen === dxMin) x = minX;
              else if (minPen === dxMax) x = maxX;
              else if (minPen === dzMin) z = minZ;
              else z = maxZ;
            }
          }
        }
      }

      grounded = false;
      if (!ascending && y <= floorY + 0.002) {
        y = floorY;
        grounded = true;
      }

      curX = x;
      curY = Math.max(0, y);
      curZ = z;
    }

    return { position: { x: curX, y: curY, z: curZ }, grounded, hitCeiling };
  }

  private movePlayerFallback(
    feetPos: Vec3Tuple,
    delta: Vec3Tuple,
    ascending: boolean,
  ): CharacterMoveResult {
    const next: Vec3Tuple = {
      x: clamp(feetPos.x + delta.x, -44, 44),
      y: feetPos.y + delta.y,
      z: clamp(feetPos.z + delta.z, -44, 44),
    };
    return this.enforceSolidBoxConstraints(feetPos, next, ascending);
  }

  /**
   * Raycast against static world geometry (buildings, walls, cover, ground, props, barrels).
   * Combines Rapier trimesh/cuboid hits with analytical AABB checks so bullets never pass through any solid object.
   */
  public castWorldRay(origin: Vec3Tuple, dir: Vec3Tuple, maxDist: number): WorldRayHit | null {
    let bestHit: WorldRayHit | null = null;
    let bestDist = maxDist + 1;

    if (this.world) {
      const ray = new RAPIER.Ray(origin, dir);
      const hit = this.world.castRayAndGetNormal(
        ray,
        maxDist,
        true,
        undefined,
        undefined,
        this.playerCollider ?? undefined,
      );
      if (hit && hit.timeOfImpact < bestDist) {
        const dist = hit.timeOfImpact;
        const box = this.boxByColliderHandle.get(hit.collider.handle);
        const thickness = box ? Math.min(box.halfExtents.x, box.halfExtents.z) * 2 : undefined;
        bestDist = dist;
        bestHit = {
          distance: dist,
          point: {
            x: origin.x + dir.x * dist,
            y: origin.y + dir.y * dist,
            z: origin.z + dir.z * dist,
          },
          normal: {
            x: hit.normal.x,
            y: hit.normal.y,
            z: hit.normal.z,
          },
          boxId: box?.id,
          tag: box?.tag,
          boxThickness: thickness,
        };
      }
    }

    // Analytical AABB check guarantees bullets always collide with all registered boxes & dynamic props
    for (const box of this.boxes) {
      const minX = box.center.x - box.halfExtents.x;
      const maxX = box.center.x + box.halfExtents.x;
      const minY = box.center.y - box.halfExtents.y;
      const maxY = box.center.y + box.halfExtents.y;
      const minZ = box.center.z - box.halfExtents.z;
      const maxZ = box.center.z + box.halfExtents.z;

      const d = rayIntersectsAABB(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        minX,
        minY,
        minZ,
        maxX,
        maxY,
        maxZ,
        bestDist,
      );
      if (d >= 0 && d < bestDist - 0.002) {
        bestDist = d;
        const px = origin.x + dir.x * d;
        const py = origin.y + dir.y * d;
        const pz = origin.z + dir.z * d;
        const eps = 0.025;
        let hitNormal: Vec3Tuple;
        if (Math.abs(py - maxY) < eps) hitNormal = { x: 0, y: 1, z: 0 };
        else if (Math.abs(py - minY) < eps) hitNormal = { x: 0, y: -1, z: 0 };
        else if (Math.abs(px - maxX) < eps) hitNormal = { x: 1, y: 0, z: 0 };
        else if (Math.abs(px - minX) < eps) hitNormal = { x: -1, y: 0, z: 0 };
        else if (Math.abs(pz - maxZ) < eps) hitNormal = { x: 0, y: 0, z: 1 };
        else hitNormal = { x: 0, y: 0, z: -1 };

        bestHit = {
          distance: d,
          point: { x: px, y: py, z: pz },
          normal: hitNormal,
          boxId: box.id,
          tag: box.tag,
          boxThickness: Math.min(box.halfExtents.x, box.halfExtents.z) * 2,
        };
      }
    }

    return bestHit;
  }

  public hasLineOfSight(from: Vec3Tuple, to: Vec3Tuple): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 0.1) return true;
    const inv = 1 / dist;
    const dirX = dx * inv;
    const dirY = dy * inv;
    const dirZ = dz * inv;
    const limit = dist - 0.15;

    // Fast zero-allocation analytical AABB scan over all solid world boxes
    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i];
      const d = rayIntersectsAABB(
        from.x,
        from.y,
        from.z,
        dirX,
        dirY,
        dirZ,
        box.center.x - box.halfExtents.x,
        box.center.y - box.halfExtents.y,
        box.center.z - box.halfExtents.z,
        box.center.x + box.halfExtents.x,
        box.center.y + box.halfExtents.y,
        box.center.z + box.halfExtents.z,
        limit,
      );
      if (d >= 0 && d < limit) return false;
    }
    return true;
  }

  /**
   * Resolves horizontal circle push-out for patrolling/chasing humanoid enemies against solid world boxes.
   */
  public resolveEnemyHorizontal(pos: Vec3Tuple, radius: number): Vec3Tuple {
    let x = clamp(pos.x, -42, 42);
    let z = clamp(pos.z, -42, 42);
    const y = pos.y;

    for (const box of this.boxes) {
      if (box.tag === 'ground' || box.tag === 'rooftop') continue;
      const minY = box.center.y - box.halfExtents.y;
      const maxY = box.center.y + box.halfExtents.y;
      if (y >= maxY - 0.15 || y + 1.8 <= minY + 0.1) continue;

      const minX = box.center.x - box.halfExtents.x - radius;
      const maxX = box.center.x + box.halfExtents.x + radius;
      const minZ = box.center.z - box.halfExtents.z - radius;
      const maxZ = box.center.z + box.halfExtents.z + radius;

      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dxMin = Math.abs(x - minX);
        const dxMax = Math.abs(maxX - x);
        const dzMin = Math.abs(z - minZ);
        const dzMax = Math.abs(maxZ - z);
        const m = Math.min(dxMin, dxMax, dzMin, dzMax);
        if (m === dxMin) x = minX;
        else if (m === dxMax) x = maxX;
        else if (m === dzMin) z = minZ;
        else z = maxZ;
      }
    }

    return { x, y, z };
  }

  public sampleGroundHeight(x: number, z: number, currentY: number): number {
    let bestY = 0;
    for (const ramp of this.ramps) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
        const t =
          ramp.axis === 'z'
            ? (z - ramp.minZ) / Math.max(0.01, ramp.maxZ - ramp.minZ)
            : (x - ramp.minX) / Math.max(0.01, ramp.maxX - ramp.minX);
        const progress = ramp.direction === 1 ? t : 1 - t;
        const ry = ramp.yStart + (ramp.yEnd - ramp.yStart) * clamp(progress, 0, 1);
        if (currentY >= ry - 0.8) bestY = Math.max(bestY, ry);
      }
    }
    for (const box of this.boxes) {
      if (box.tag !== 'rooftop' && box.tag !== 'building') continue;
      const minX = box.center.x - box.halfExtents.x;
      const maxX = box.center.x + box.halfExtents.x;
      const minZ = box.center.z - box.halfExtents.z;
      const maxZ = box.center.z + box.halfExtents.z;
      const topY = box.center.y + box.halfExtents.y;
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ && currentY >= topY - 0.65) {
        bestY = Math.max(bestY, topY);
      }
    }
    return bestY;
  }

  public dispose(): void {
    this.world?.free();
    this.world = null;
    this.controller = null;
    this.playerBody = null;
    this.playerCollider = null;
  }
}
