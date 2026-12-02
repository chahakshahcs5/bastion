import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrainDamage,
  createEnemyBrain,
  stepEnemyFSM,
  stunEnemyBrain,
} from './EnemyFSM';

test('patrolling enemy detects player with line of sight and enters ALERT then CHASE', () => {
  const brain = createEnemyBrain('e1', 'trooper', { x: 0, y: 0, z: 0 }, 0, [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 0, z: 0 },
  ]);

  assert.equal(brain.fsm, 'PATROL');

  // Initial glimpse builds stealth suspicion before transitioning to ALERT
  stepEnemyFSM(brain, {
    dt: 0.05,
    playerPos: { x: 0, y: 0, z: 15 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.ok(brain.suspicion > 0, 'Expected suspicion to increase when player enters front cone');

  for (let i = 0; i < 20 && brain.fsm === 'PATROL'; i++) {
    stepEnemyFSM(brain, {
      dt: 0.05,
      playerPos: { x: 0, y: 0, z: 15 },
      playerAlive: true,
      hasLineOfSight: true,
      canAcquireAttackToken: () => true,
      releaseAttackToken: () => {},
    });
  }
  assert.equal(brain.fsm, 'ALERT');

  stepEnemyFSM(brain, {
    dt: 0.35,
    playerPos: { x: 0, y: 0, z: 15 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.equal(brain.fsm, 'CHASE');
});

test('enemy executes WINDUP telegraph before firing in ATTACK and releases token', () => {
  const brain = createEnemyBrain('e2', 'marksman', { x: 0, y: 0, z: 0 }, 0, []);
  brain.fsm = 'CHASE';
  brain.attackCooldown = 0;
  brain.alertMemoryTimer = 5;

  let tokensInUse = 0;
  const acquire = () => {
    if (tokensInUse < 1) {
      tokensInUse++;
      return true;
    }
    return false;
  };
  const release = () => {
    tokensInUse = Math.max(0, tokensInUse - 1);
  };

  const windupOut = stepEnemyFSM(brain, {
    dt: 0.05,
    playerPos: { x: 0, y: 0, z: 22 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: acquire,
    releaseAttackToken: release,
  });
  assert.equal(brain.fsm, 'WINDUP');
  assert.equal(windupOut.enteredWindup, true);
  assert.equal(tokensInUse, 1);

  stepEnemyFSM(brain, {
    dt: 0.72,
    playerPos: { x: 0, y: 0, z: 22 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: acquire,
    releaseAttackToken: release,
  });
  assert.equal(brain.fsm, 'ATTACK');

  const shotOut = stepEnemyFSM(brain, {
    dt: 0.05,
    playerPos: { x: 0, y: 0, z: 22 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: acquire,
    releaseAttackToken: release,
  });
  assert.equal(shotOut.fireShot, true);

  stepEnemyFSM(brain, {
    dt: 0.25,
    playerPos: { x: 0, y: 0, z: 22 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: acquire,
    releaseAttackToken: release,
  });
  assert.equal(brain.fsm, 'STRAFE');
  assert.equal(tokensInUse, 0);
});

test('taking lethal damage transitions to DEAD, then RESPAWN, then signals readyToRespawn', () => {
  const brain = createEnemyBrain('e3', 'rusher', { x: 0, y: 0, z: 0 }, 0, []);
  let released = false;
  brain.hasAttackToken = true;

  const dmgRes = applyBrainDamage(brain, 120, { x: 5, y: 0, z: 5 }, () => {
    released = true;
  });
  assert.equal(dmgRes.killed, true);
  assert.equal(brain.fsm, 'DEAD');
  assert.equal(released, true);

  stepEnemyFSM(brain, {
    dt: 0.6,
    playerPos: { x: 10, y: 0, z: 10 },
    playerAlive: true,
    hasLineOfSight: false,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.equal(brain.fsm, 'RESPAWN');

  const respawnOut = stepEnemyFSM(brain, {
    dt: 5.5,
    playerPos: { x: 10, y: 0, z: 10 },
    playerAlive: true,
    hasLineOfSight: false,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.equal(respawnOut.readyToRespawn, true);
});

test('flashbang stuns heavy juggernaut, releases attack token, and recovers to CHASE', () => {
  const brain = createEnemyBrain('e4', 'heavy', { x: 0, y: 0, z: 0 }, 0, [], 1.2);
  assert.ok(brain.maxHp > 250);
  brain.fsm = 'WINDUP';
  brain.hasAttackToken = true;

  let released = false;
  const didStun = stunEnemyBrain(brain, 3.0, () => {
    released = true;
  });
  assert.equal(didStun, true);
  assert.equal(released, true);
  assert.equal(brain.fsm, 'STUNNED');

  // While stunned, does not move or fire
  const stunOut = stepEnemyFSM(brain, {
    dt: 1.0,
    playerPos: { x: 0, y: 0, z: 10 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.equal(stunOut.moveSpeed, 0);
  assert.equal(stunOut.fireShot, false);
  assert.equal(brain.fsm, 'STUNNED');

  // Recovers after remaining stun duration expires
  stepEnemyFSM(brain, {
    dt: 2.2,
    playerPos: { x: 0, y: 0, z: 10 },
    playerAlive: true,
    hasLineOfSight: true,
    canAcquireAttackToken: () => true,
    releaseAttackToken: () => {},
  });
  assert.equal(brain.fsm, 'CHASE');
});
