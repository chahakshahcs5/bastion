import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  A_WALL_AMP_MULTIPLIER,
  advanceBossRaidGeneratorDestroyed,
  advanceBossRaidVaultBreached,
  computeWallKickVelocity,
  computeWallRunCameraRoll,
  createBountyContractSpec,
  createInitialBossRaidState,
  createInitialJetpackState,
  createPresetArenaBlueprint,
  cycleWeaponFireMode,
  evaluateAWallSegment,
  getAkimboModifiers,
  getBossRaidHudCopy,
  gridCellToWorldXZ,
  isBlockedByRiotShield,
  sanitizeArenaBlueprint,
  stepBeamHeat,
  stepJetpackState,
  stepMissileLock,
} from './TacticalExpansionLogic';

describe('Tactical Expansion Pure Logic', () => {
  it('jetpack burns fuel in mid-air and recharges faster on ground', () => {
    let jp = createInitialJetpackState();
    const res1 = stepJetpackState(jp, {
      dt: 0.5,
      grounded: false,
      thrustRequested: true,
      airTimeSec: 0.3,
    });
    assert.equal(res1.state.active, true);
    assert.ok(res1.thrustAccelY > 25);
    assert.ok(res1.state.fuel < 100);

    // Recharge after delay on ground
    jp = { ...res1.state, rechargeDelaySec: 0 };
    const res2 = stepJetpackState(jp, {
      dt: 0.5,
      grounded: true,
      thrustRequested: false,
      airTimeSec: 0,
    });
    assert.equal(res2.state.active, false);
    assert.ok(res2.state.fuel > jp.fuel);
  });

  it('wall-run camera roll & wall-kick velocity push away from wall', () => {
    assert.ok(computeWallRunCameraRoll(-1) > 0);
    assert.ok(computeWallRunCameraRoll(1) < 0);
    assert.equal(computeWallRunCameraRoll(0), 0);

    const kick = computeWallKickVelocity(1, 0, 0, -1);
    assert.ok(kick.vx > 6);
    assert.ok(kick.vy > 7);
    assert.ok(kick.vz < -3);
  });

  it('cycles weapon fire modes and returns Akimbo RPM/spread/mag multipliers', () => {
    assert.equal(cycleWeaponFireMode('auto'), 'burst');
    assert.equal(cycleWeaponFireMode('burst'), 'semi');
    assert.equal(cycleWeaponFireMode('semi'), 'auto');

    const akimbo = getAkimboModifiers(true);
    assert.ok(akimbo.rpmMult > 1.4);
    assert.equal(akimbo.magMult, 2.0);
  });

  it('Riot Shield blocks frontal attacks and widens cone while bracing ADS', () => {
    const blockedFront = isBlockedByRiotShield({
      shieldEquipped: true,
      isBracingAds: false,
      playerPos: { x: 0, z: 0 },
      playerForward: { x: 0, z: -1 },
      attackerPos: { x: 0, z: -10 },
    });
    assert.equal(blockedFront, true);

    const flankHit = isBlockedByRiotShield({
      shieldEquipped: true,
      isBracingAds: false,
      playerPos: { x: 0, z: 0 },
      playerForward: { x: 0, z: -1 },
      attackerPos: { x: 10, z: 0 },
    });
    assert.equal(flankHit, false);

    const behindHit = isBlockedByRiotShield({
      shieldEquipped: true,
      isBracingAds: true,
      playerPos: { x: 0, z: 0 },
      playerForward: { x: 0, z: -1 },
      attackerPos: { x: 0, z: 10 },
    });
    assert.equal(behindHit, false);
  });

  it('Amped A-Wall amps outgoing player shots (+35%) and blocks incoming enemy shots', () => {
    const wall = {
      centerX: 0,
      centerY: 0,
      centerZ: -5,
      normalX: 0,
      normalZ: -1,
      halfWidth: 2,
      height: 2.5,
      hp: 400,
      maxHp: 400,
    };
    const playerShot = evaluateAWallSegment(wall, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 1.4, z: -12 });
    assert.equal(playerShot.crossed, true);
    assert.equal(playerShot.outgoing, true);
    assert.equal(A_WALL_AMP_MULTIPLIER, 1.35);

    const enemyShot = evaluateAWallSegment(wall, { x: 0, y: 1.4, z: -12 }, { x: 0, y: 1.4, z: 0 });
    assert.equal(enemyShot.crossed, true);
    assert.equal(enemyShot.outgoing, false);
  });

  it('Homing Missile locks onto sustained target and Plasma Beam overheats then vents', () => {
    let lock = { targetId: null as string | null, progress: 0, locked: false };
    lock = stepMissileLock(lock, 'enemy_1', 0.5, 0.8);
    assert.equal(lock.locked, false);
    lock = stepMissileLock(lock, 'enemy_1', 0.5, 0.8);
    assert.equal(lock.locked, true);

    let heat = { heat: 0, overheated: false };
    heat = stepBeamHeat(heat, true, 3.2);
    assert.equal(heat.overheated, true);
    heat = stepBeamHeat(heat, true, 2.5);
    assert.equal(heat.overheated, false);
  });

  it('Boss Raid progresses cleanly through Phase 1 -> Phase 2 -> Phase 3', () => {
    let raid = createInitialBossRaidState(3);
    assert.equal(raid.phase, 1);
    raid = advanceBossRaidGeneratorDestroyed(raid);
    raid = advanceBossRaidGeneratorDestroyed(raid);
    assert.equal(raid.phase, 1);
    raid = advanceBossRaidGeneratorDestroyed(raid);
    assert.equal(raid.phase, 2);
    assert.match(getBossRaidHudCopy(raid).phaseTitle, /PHASE 2/);

    raid = advanceBossRaidVaultBreached(raid);
    assert.equal(raid.phase, 3);
    assert.equal(raid.vaultBreached, true);
    assert.match(getBossRaidHudCopy(raid).phaseTitle, /PHASE 3/);
  });

  it('Dynamic bounty specs cycle through hvt, uplink, and cache', () => {
    assert.equal(createBountyContractSpec(0).kind, 'hvt');
    assert.equal(createBountyContractSpec(1).kind, 'uplink');
    assert.equal(createBountyContractSpec(2).kind, 'cache');
  });

  it('Arena Forge presets and blueprint sanitization preserve valid cells & drop invalid entries', () => {
    const preset = createPresetArenaBlueprint('killhouse');
    assert.ok(preset.items.length >= 10);
    const pos = gridCellToWorldXZ(0, 0);
    assert.ok(pos.x < 0 && pos.z < 0);

    const sanitized = sanitizeArenaBlueprint({
      name: '  My Custom Map  ',
      biomeWorldId: 'neon_citadel',
      gridSize: 16,
      items: [
        { id: 'ok', kind: 'breach_door', gx: 5, gz: 5 },
        { id: 'bad_kind', kind: 'invalid_thing', gx: 2, gz: 2 },
        { id: 'bad_oob', kind: 'wall', gx: 99, gz: -1 },
      ],
    });
    assert.ok(sanitized);
    assert.equal(sanitized.name, 'My Custom Map');
    assert.equal(sanitized.items.length, 1);
    assert.equal(sanitized.items[0].kind, 'breach_door');
  });
});
