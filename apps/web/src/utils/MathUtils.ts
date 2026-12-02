import type { Vec3Tuple } from '../types/game';

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Frame-rate independent exponential damping.
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(from: number, to: number): number {
  return normalizeAngle(to - from);
}

/**
 * Deterministic Mulberry32 PRNG for reproducible procedural textures and level detail.
 */
export function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function distSqXZ(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function dist3D(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Fast slab-method ray vs AABB intersection test.
 * Returns parametric distance t >= 0 along ray direction (unit length) if hit within maxDist, else -1.
 */
export function rayIntersectsAABB(
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): number {
  let tMin = 0;
  let tMax = maxDist;

  // X slab
  if (Math.abs(dirX) < 1e-8) {
    if (originX < minX || originX > maxX) return -1;
  } else {
    const invD = 1 / dirX;
    let t1 = (minX - originX) * invD;
    let t2 = (maxX - originX) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  // Y slab
  if (Math.abs(dirY) < 1e-8) {
    if (originY < minY || originY > maxY) return -1;
  } else {
    const invD = 1 / dirY;
    let t1 = (minY - originY) * invD;
    let t2 = (maxY - originY) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  // Z slab
  if (Math.abs(dirZ) < 1e-8) {
    if (originZ < minZ || originZ > maxZ) return -1;
  } else {
    const invD = 1 / dirZ;
    let t1 = (minZ - originZ) * invD;
    let t2 = (maxZ - originZ) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : -1;
}
