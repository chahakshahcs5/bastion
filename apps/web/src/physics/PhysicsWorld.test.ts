import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsWorld } from './PhysicsWorld';
import { getWeaponById } from '../data/WeaponsCatalog';
import { getWeaponVfxStyle } from '../weapon/WeaponMeshFactory';
import type { BoxColliderDef } from '../types/game';

function createTestArena(): PhysicsWorld {
  const pw = new PhysicsWorld();
  const boxes: BoxColliderDef[] = [
    {
      id: 'ground',
      center: { x: 0, y: -0.5, z: 0 },
      halfExtents: { x: 40, y: 0.5, z: 40 },
      tag: 'ground',
    },
    {
      id: 'prop_crate_1',
      center: { x: 0, y: 0.75, z: -4 },
      halfExtents: { x: 1.0, y: 0.75, z: 1.0 },
      tag: 'cover',
    },
    {
      id: 'barrel_b1',
      center: { x: 3, y: 0.58, z: -4 },
      halfExtents: { x: 0.42, y: 0.58, z: 0.42 },
      tag: 'cover',
    },
  ];
  pw.buildStaticWorld(boxes, []);
  return pw;
}

test('solid box collision blocks player from walking through cover or props', () => {
  const pw = createTestArena();
  // Start just south of prop_crate_1 (z in [-5, -3]), push straight north (-Z)
  const res = pw.movePlayer({ x: 0, y: 0, z: -2.4 }, { x: 0, y: -0.05, z: -2.0 }, true);
  // Player radius (~0.38) + box maxZ (-3.0) => player must stay >= -2.65
  assert.ok(
    res.position.z >= -2.72,
    `Expected player z >= -2.72 outside solid crate, got ${res.position.z}`,
  );
  assert.equal(res.grounded, true);
});

test('upward jump movement is never snapped back to the floor', () => {
  const pw = createTestArena();
  const jumpRes = pw.movePlayer({ x: 0, y: 0, z: 2 }, { x: 0, y: 0.28, z: 0 }, true);
  assert.ok(jumpRes.position.y > 0.2, `Expected upward y > 0.2, got ${jumpRes.position.y}`);
  assert.equal(jumpRes.grounded, false);

  const midAirRes = pw.movePlayer(jumpRes.position, { x: 0, y: 0.22, z: -0.1 }, false);
  assert.ok(
    midAirRes.position.y > jumpRes.position.y + 0.15,
    `Expected continued climb, got ${midAirRes.position.y}`,
  );
  assert.equal(midAirRes.grounded, false);
});

test('bullet raycast hits solid prop boxes and respects collider removal/respawn', () => {
  const pw = createTestArena();
  const hitBarrel = pw.castWorldRay({ x: 3, y: 0.6, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.ok(hitBarrel !== null, 'Expected bullet ray to hit barrel collider');
  assert.ok(
    Math.abs(hitBarrel.distance - 3.58) < 0.08,
    `Expected hit distance ~3.58m, got ${hitBarrel.distance}`,
  );

  // Detonate barrel -> remove its collider -> ray passes cleanly through
  pw.removeBoxCollider('barrel_b1');
  const afterDetonate = pw.castWorldRay({ x: 3, y: 0.6, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.equal(afterDetonate, null, 'Expected no hit after barrel collider removal');

  // Respawn barrel -> solid bullet collision restored
  pw.addBoxCollider({
    id: 'barrel_b1',
    center: { x: 3, y: 0.58, z: -4 },
    halfExtents: { x: 0.42, y: 0.58, z: 0.42 },
    tag: 'cover',
  });
  const afterRespawn = pw.castWorldRay({ x: 3, y: 0.6, z: 0 }, { x: 0, y: 0, z: -1 }, 30);
  assert.ok(afterRespawn !== null, 'Expected bullet ray to hit respawned barrel');
});

test('weapon VFX styles classify distinct classes accurately', () => {
  assert.equal(getWeaponVfxStyle(getWeaponById('gauss_rail')), 'energy');
  assert.equal(getWeaponVfxStyle(getWeaponById('plasma_carbine')), 'energy');
  assert.equal(getWeaponVfxStyle(getWeaponById('val_stealth')), 'suppressed');
  assert.equal(getWeaponVfxStyle(getWeaponById('m870_breacher')), 'shotgun');
  assert.equal(getWeaponVfxStyle(getWeaponById('awm_titan')), 'sniper');
  assert.equal(getWeaponVfxStyle(getWeaponById('m249_saw')), 'lmg');
  assert.equal(getWeaponVfxStyle(getWeaponById('m41_carbine')), 'standard');
});

test('real Rapier3D jump rises to full apex and lands cleanly back on ground without floating', async () => {
  const pw = new PhysicsWorld();
  await pw.init();
  assert.equal(pw.backend, 'RAPIER', 'Expected real Rapier3D WASM backend');

  pw.buildStaticWorld(
    [
      {
        id: 'ground',
        center: { x: 0, y: -0.5, z: 0 },
        halfExtents: { x: 40, y: 0.5, z: 40 },
        tag: 'ground',
      },
      {
        id: 'platform',
        center: { x: 0, y: 1.5, z: -8 },
        halfExtents: { x: 2.0, y: 1.5, z: 2.0 },
        tag: 'building',
      },
    ],
    [],
  );
  pw.createPlayerCapsule({ x: 0, y: 0, z: 2 }, 0.38, 1.8);

  // Execute 2 consecutive full jumps and verify BOTH peak > 1.3m and land cleanly at y === 0
  let pos = { x: 0, y: 0, z: 2 };
  for (let jumpNum = 0; jumpNum < 2; jumpNum++) {
    let vy = 8.6;
    let grounded = false;
    let peakY = 0;
    let landedFrame = -1;

    for (let f = 0; f < 90; f++) {
      const dt = 1 / 60;
      const wasGrounded = grounded;
      if (!grounded) {
        vy = Math.max(-32, vy - 23.5 * dt);
      } else {
        vy = -3.4;
      }
      const res = pw.movePlayer(pos, { x: 0, y: vy * dt, z: 0 }, wasGrounded && vy <= 0);
      pos = res.position;
      grounded = res.grounded;
      peakY = Math.max(peakY, pos.y);
      if (f > 10 && grounded && landedFrame === -1) {
        landedFrame = f;
        break;
      }
    }

    assert.ok(peakY > 1.35 && peakY < 1.8, `Jump ${jumpNum + 1} peakY out of range: ${peakY}`);
    assert.ok(
      landedFrame > 20 && landedFrame < 65,
      `Jump ${jumpNum + 1} failed to land cleanly: frame=${landedFrame}, y=${pos.y}`,
    );
    assert.ok(pos.y < 0.03, `Jump ${jumpNum + 1} hovered above ground after landing: y=${pos.y}`);
    assert.equal(grounded, true, `Jump ${jumpNum + 1} must finish grounded`);
  }

  // Step off elevated 3.0m rooftop platform -> must fall all the way down to ground y ≈ 0 (no flying)
  pos = { x: 0, y: 3.0, z: -5.2 };
  pw.teleportPlayer(pos);
  let vy = -3.4;
  let grounded = false;
  for (let f = 0; f < 90; f++) {
    const dt = 1 / 60;
    if (!grounded) vy = Math.max(-32, vy - 23.5 * dt);
    const res = pw.movePlayer(pos, { x: 0, y: vy * dt, z: 0 }, false);
    pos = res.position;
    grounded = res.grounded;
    if (grounded) break;
  }
  assert.ok(pos.y < 0.03, `Expected player to fall from 3m ledge to ground, got y=${pos.y}`);
  assert.equal(grounded, true);
});
