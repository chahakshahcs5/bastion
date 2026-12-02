import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AsyncConcurrencyQueue,
  shouldRefreshEnemyLos,
  shouldRenderMainScene,
} from './PerformanceUtils';

test('AsyncConcurrencyQueue caps concurrent executions and drains all queued tasks', async () => {
  const queue = new AsyncConcurrencyQueue(2, 0);
  let active = 0;
  let peakActive = 0;
  const completed: number[] = [];

  const tasks = Array.from({ length: 7 }, (_, i) =>
    queue.enqueue(async () => {
      active++;
      peakActive = Math.max(peakActive, active);
      await new Promise((r) => setTimeout(r, 8));
      completed.push(i);
      active--;
      return i * 10;
    }),
  );

  const results = await Promise.all(tasks);
  assert.equal(peakActive, 2, `Expected peak concurrency 2, got ${peakActive}`);
  assert.deepEqual(results, [0, 10, 20, 30, 40, 50, 60]);
  assert.equal(completed.length, 7);
  assert.equal(queue.getActiveCount(), 0);
  assert.equal(queue.getPendingCount(), 0);
});

test('shouldRenderMainScene skips hidden tabs and idle modal states unless invalidated', () => {
  assert.equal(shouldRenderMainScene('playing', false, false), true);
  assert.equal(shouldRenderMainScene('title', false, false), true);
  assert.equal(shouldRenderMainScene('playing', true, true), false);
  assert.equal(shouldRenderMainScene('title', true, true), false);

  assert.equal(shouldRenderMainScene('store', false, false), false);
  assert.equal(shouldRenderMainScene('paused', false, false), false);
  assert.equal(shouldRenderMainScene('career', false, false), false);
  assert.equal(shouldRenderMainScene('victory', false, false), false);
  assert.equal(shouldRenderMainScene('defeat', false, false), false);

  assert.equal(shouldRenderMainScene('store', false, true), true);
  assert.equal(shouldRenderMainScene('paused', false, true), true);
});

test('shouldRefreshEnemyLos refreshes immediately on first check and throttles subsequent checks', () => {
  assert.equal(shouldRefreshEnemyLos(0, 0.5, -1, 0.12), true);
  assert.equal(shouldRefreshEnemyLos(0, 0.55, 0.5, 0.12), false);
  assert.equal(shouldRefreshEnemyLos(0, 0.63, 0.5, 0.12), true);
  // Staggered higher index waits slightly longer than index 0
  assert.equal(shouldRefreshEnemyLos(3, 0.625, 0.5, 0.12), false);
  assert.equal(shouldRefreshEnemyLos(3, 0.64, 0.5, 0.12), true);
});
