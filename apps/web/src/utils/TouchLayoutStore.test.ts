import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUCH_CONTROL_META,
  applyTouchLayoutPreset,
  clampTouchPlacement,
  createDefaultTouchLayout,
  sanitizeTouchLayout,
  snapPercent,
} from './TouchLayoutStore';

test('touch layout presets contain all 12 controls within safe viewport bounds', () => {
  for (const presetId of ['two_thumb', 'four_finger_claw', 'left_handed'] as const) {
    const layout = applyTouchLayoutPreset(presetId);
    for (const meta of TOUCH_CONTROL_META) {
      const item = layout[meta.id];
      assert.ok(item, `Missing control ${meta.id} in preset ${presetId}`);
      assert.ok(item.x >= 4 && item.x <= 96, `${meta.id}.x out of bounds: ${item.x}`);
      assert.ok(item.y >= 10 && item.y <= 94, `${meta.id}.y out of bounds: ${item.y}`);
      assert.ok(item.scale >= 0.65 && item.scale <= 1.6);
      assert.ok(item.opacity >= 0.25 && item.opacity <= 1.0);
    }
  }
});

test('left-handed preset mirrors joystick and primary fire relative to 2-thumb default', () => {
  const def = applyTouchLayoutPreset('two_thumb');
  const left = applyTouchLayoutPreset('left_handed');
  assert.ok(def.joystick.x < 30 && left.joystick.x > 70);
  assert.ok(def.fireRight.x > 70 && left.fireRight.x < 30);
});

test('sanitizeTouchLayout and clampTouchPlacement enforce bounds and non-hideable controls', () => {
  const def = createDefaultTouchLayout();
  const clamped = clampTouchPlacement(
    { x: -40, y: 150, scale: 5, opacity: 0.01, hidden: true },
    def.joystick,
    false,
  );
  assert.equal(clamped.x, 4);
  assert.equal(clamped.y, 94);
  assert.equal(clamped.scale, 1.6);
  assert.equal(clamped.opacity, 0.25);
  assert.equal(clamped.hidden, false);

  const sanitized = sanitizeTouchLayout({
    fireLeft: { x: 20, y: 40, scale: 1.2, opacity: 0.8, hidden: true },
    fireRight: { x: 999, y: -50, scale: 0.1, opacity: 9 },
  });
  assert.equal(sanitized.fireLeft.hidden, true);
  assert.equal(sanitized.fireRight.x, 96);
  assert.equal(sanitized.fireRight.y, 10);
  assert.equal(sanitized.fireRight.scale, 0.65);
  assert.equal(sanitized.fireRight.opacity, 1.0);
});

test('snapPercent rounds smoothly to alignment grid increments', () => {
  assert.equal(snapPercent(13.3, 2), 14);
  assert.equal(snapPercent(12.6, 2), 12);
  assert.equal(snapPercent(47.2, 5), 45);
});
