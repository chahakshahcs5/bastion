import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GamepadManager,
  applyRadial2DDeadzone,
  decodePovHat,
  isLikelyGhostHidDevice,
  normalizeGamepad,
  readTriggerAnalog,
  resetGamepadSelectionState,
  scanGamepads,
  setPreferredGamepadIndex,
} from './GamepadManager';

function makeMockGamepad(
  overrides: Partial<{
    id: string;
    index: number;
    connected: boolean;
    mapping: GamepadMappingType;
    axes: number[];
    buttonCount: number;
    pressed: Record<number, number | boolean>;
  }> = {},
): Gamepad {
  const count = overrides.buttonCount ?? 18;
  const buttons: GamepadButton[] = Array.from({ length: count }, (_, i) => {
    const val = overrides.pressed?.[i];
    if (typeof val === 'number') {
      return { pressed: val > 0.5, touched: val > 0, value: val };
    }
    return { pressed: Boolean(val), touched: Boolean(val), value: val ? 1 : 0 };
  });

  return {
    id: overrides.id ?? 'Xbox Wireless Controller',
    index: overrides.index ?? 0,
    connected: overrides.connected ?? true,
    timestamp: 1000,
    mapping: overrides.mapping ?? 'standard',
    axes: overrides.axes ?? [0, 0, 0, 0],
    buttons,
    hapticActuators: [],
  } as unknown as Gamepad;
}

function withMockNavigatorGamepads(getter: () => (Gamepad | null)[], fn: () => void): void {
  resetGamepadSelectionState();
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const fakeNav = { getGamepads: getter };
  Object.defineProperty(globalThis, 'navigator', {
    value: fakeNav,
    configurable: true,
    writable: true,
  });
  try {
    fn();
  } finally {
    resetGamepadSelectionState();
    if (origDesc) {
      Object.defineProperty(globalThis, 'navigator', origDesc);
    } else {
      // @ts-expect-error cleanup test shim
      delete globalThis.navigator;
    }
  }
}

test('applyRadial2DDeadzone filters diagonal drift inside circular deadzone and scales smoothly outside', () => {
  const inside = applyRadial2DDeadzone(0.1, 0.1, 0.15);
  assert.equal(inside.x, 0);
  assert.equal(inside.y, 0);

  const diag = applyRadial2DDeadzone(0.6, 0.6, 0.15, 1.0);
  assert.ok(diag.x > 0.5 && diag.y > 0.5);
  assert.ok(Math.abs(diag.x - diag.y) < 1e-6);

  const full = applyRadial2DDeadzone(1, 0, 0.15, 1.85);
  assert.ok(Math.abs(full.x - 1) < 1e-6);
  assert.equal(full.y, 0);
});

test('readTriggerAnalog supports standard buttons 6/7 and non-standard trigger axes 4/5', () => {
  const stdPad = makeMockGamepad({ pressed: { 6: 0.4, 7: 0.8 } });
  assert.ok(Math.abs(readTriggerAnalog(stdPad, 'left') - 0.4) < 1e-6);
  assert.ok(Math.abs(readTriggerAnalog(stdPad, 'right') - 0.8) < 1e-6);

  const nonStdPad = makeMockGamepad({
    mapping: '',
    axes: [0, 0, 0, 0, -1, 0.9],
  });
  assert.equal(readTriggerAnalog(nonStdPad, 'left'), 0);
  assert.ok(readTriggerAnalog(nonStdPad, 'right') > 0.9);
});

test('scanGamepads skips ghost HID devices at slot 0, auto-switches on live input, and respects explicit override', () => {
  const ghostKeyboard = makeMockGamepad({
    id: 'Corsair RGB Gaming Keyboard (HID)',
    index: 0,
    mapping: '',
    buttonCount: 2,
    axes: [0],
  });
  const xboxPad = makeMockGamepad({
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
    index: 1,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
  });
  let secondPad = makeMockGamepad({
    id: 'DualSense Wireless Controller (STANDARD GAMEPAD)',
    index: 2,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
  });

  assert.equal(isLikelyGhostHidDevice(ghostKeyboard), true);
  assert.equal(isLikelyGhostHidDevice(xboxPad), false);

  withMockNavigatorGamepads(
    () => [ghostKeyboard, xboxPad, secondPad],
    () => {
      // Initially skips ghostKeyboard at slot 0 and picks Xbox pad at slot 1
      const s1 = scanGamepads();
      assert.equal(s1.permissionBlocked, false);
      assert.equal(s1.activePad?.index, 1);
      assert.equal(s1.devices.length, 3);
      assert.equal(s1.devices[0].isLikelyGhost, true);

      // Pressing A on controller #2 auto-switches active pad to index 2
      secondPad = makeMockGamepad({
        id: 'DualSense Wireless Controller (STANDARD GAMEPAD)',
        index: 2,
        mapping: 'standard',
        pressed: { 0: true },
      });
      const s2 = scanGamepads();
      assert.equal(s2.activePad?.index, 2);

      // Explicit manual override in Settings pins selection to index 1
      setPreferredGamepadIndex(1);
      const s3 = scanGamepads();
      assert.equal(s3.activePad?.index, 1);
    },
  );
});

test('scanGamepads catches Permissions-Policy SecurityError gracefully without throwing', () => {
  withMockNavigatorGamepads(
    () => {
      const err = new Error('Access to the feature "gamepad" is disallowed by permissions policy.');
      err.name = 'SecurityError';
      throw err;
    },
    () => {
      const scan = scanGamepads();
      assert.equal(scan.permissionBlocked, true);
      assert.equal(scan.activePad, null);
      assert.equal(scan.apiSupported, true);

      const gm = new GamepadManager();
      assert.equal(gm.isConnected(), false);
      const state = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(state.connected, false);
    },
  );
});

test('decodePovHat and non-standard DualShock/DirectInput normalization avoid resting trigger spin', () => {
  assert.deepEqual(decodePovHat(3.285714), { up: false, down: false, left: false, right: false });
  assert.deepEqual(decodePovHat(-1.0), { up: true, down: false, left: false, right: false });
  assert.deepEqual(decodePovHat(-0.4286), { up: false, down: false, left: false, right: true });
  assert.deepEqual(decodePovHat(0.1429), { up: false, down: true, left: false, right: false });
  assert.deepEqual(decodePovHat(0.7143), { up: false, down: false, left: true, right: false });

  // Raw non-standard DualShock 4 HID: axes[3]/axes[4] rest at -1.0 (L2/R2), axes[2]/axes[5] are Right Stick,
  // axes[9] is POV hat, raw button[1] is Cross (A)
  let rawPs4 = makeMockGamepad({
    id: 'Wireless Controller (STANDARD? No, Vendor: 054c Product: 09cc)',
    index: 0,
    mapping: '',
    buttonCount: 14,
    axes: [0, 0, 0, -1, -1, 0, 0, 0, 0, 3.2857],
  });

  withMockNavigatorGamepads(
    () => [rawPs4],
    () => {
      const gm = new GamepadManager();
      // At rest: resting -1.0 triggers on axes[3]/axes[4] must NOT spin camera or trigger fire/ADS!
      const idle = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(idle.connected, true);
      assert.equal(idle.lookDeltaX, 0);
      assert.equal(idle.lookDeltaY, 0);
      assert.equal(idle.adsHeld, false);
      assert.equal(idle.fireHeld, false);

      // Pull R2 trigger (axes[4] -> +0.8), move right stick down (axes[5] -> +0.7), press Cross (raw btn 1), and POV Up (axes[9] -> -1)
      rawPs4 = makeMockGamepad({
        id: 'Wireless Controller (STANDARD? No, Vendor: 054c Product: 09cc)',
        index: 0,
        mapping: '',
        buttonCount: 14,
        axes: [0, 0, 0.6, -1, 0.8, 0.7, 0, 0, 0, -1.0],
        pressed: { 1: true },
      });
      const norm = normalizeGamepad(rawPs4);
      assert.equal(norm.buttons[0], true); // Cross -> Standard A (0)
      assert.equal(norm.dpad.up, true); // POV hat -> D-Pad Up
      assert.ok(norm.rightTrigger > 0.85);
      assert.equal(norm.leftTrigger, 0);

      const active = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(active.jumpJustPressed, true);
      assert.equal(active.fireHeld, true);
      assert.equal(active.cameraToggleJustPressed, true); // D-Pad Up
      assert.ok(active.lookDeltaX > 0);
      assert.ok(active.lookDeltaY > 0);
    },
  );
});

test('GamepadManager propagates jumpHeld, responsive look speed, hair-trigger fire/ADS, L3 toggle sprint, and silent menu latch', () => {
  let activePad: Gamepad | null = makeMockGamepad({
    axes: [0, -0.9, 0.7, 0],
    pressed: { 0: true, 6: 0.2, 7: 0.25, 10: true },
  });

  withMockNavigatorGamepads(
    () => [activePad],
    () => {
      const gm = new GamepadManager();
      assert.equal(gm.isConnected(), true);

      // First poll: jump pressed & held, ADS & fire active at 0.2/0.25, L3 toggled sprint on
      const s1 = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(s1.jumpJustPressed, true);
      assert.equal(s1.jumpHeld, true);
      assert.equal(s1.adsHeld, true);
      assert.equal(s1.fireHeld, true);
      assert.equal(s1.fireJustPressed, true);
      assert.ok(s1.moveZ > 0.8);
      // Responsive look speed: full hipfire ~170 deg/sec; 0.7 stick while ADS still produces crisp turn delta
      assert.ok(s1.lookDeltaX > 4.0);
      // Sprint canceled because ADS is held
      assert.equal(s1.sprintHeld, false);

      // Release ADS and L3 while still pushing forward — click L3 once then release to verify toggle sprint
      activePad = makeMockGamepad({ axes: [0, -0.95, 0, 0], pressed: { 0: true, 10: false } });
      gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      activePad = makeMockGamepad({ axes: [0, -0.95, 0, 0], pressed: { 10: true } });
      const sSprintClick = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(sSprintClick.sprintHeld, true);
      activePad = makeMockGamepad({ axes: [0, -0.95, 0, 0], pressed: { 10: false } });
      const sSprintStillOn = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(sSprintStillOn.sprintHeld, true);

      // Silent sync while A is held in menu should suppress frame-1 phantom jump until released
      activePad = makeMockGamepad({ pressed: { 0: true } });
      gm.syncButtonsSilent();
      const sAfterMenu = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(sAfterMenu.jumpHeld, false);
      assert.equal(sAfterMenu.jumpJustPressed, false);

      // Releasing then pressing A again works normally
      activePad = makeMockGamepad({ pressed: { 0: false } });
      gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      activePad = makeMockGamepad({ pressed: { 0: true } });
      const sJumpAgain = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(sJumpAgain.jumpJustPressed, true);
      assert.equal(sJumpAgain.jumpHeld, true);
    },
  );
});

test('auto-detects Xbox/Linux/Android HID (RX=3, RY=4, LT=2, RT=5) and Windows 5-axis combined negative RT', () => {
  // Xbox/Linux HID: axes[2]=LT (-1 rest), axes[3]=RX, axes[4]=RY, axes[5]=RT (-1 rest)
  let hidPad = makeMockGamepad({
    id: 'Generic X-Box pad (Vendor: 045e Product: 02ea)',
    index: 0,
    mapping: '',
    axes: [0, 0, -1, 0, 0, -1],
  });

  withMockNavigatorGamepads(
    () => [hidPad],
    () => {
      const gm = new GamepadManager();
      const idle = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(idle.lookDeltaX, 0);
      assert.equal(idle.lookDeltaY, 0);
      assert.equal(idle.fireHeld, false);
      assert.equal(idle.adsHeld, false);

      // Move Right Stick right/up (axes[3]=0.8, axes[4]=-0.6) and squeeze RT (axes[5]=0.9)
      hidPad = makeMockGamepad({
        id: 'Generic X-Box pad (Vendor: 045e Product: 02ea)',
        index: 0,
        mapping: '',
        axes: [0, 0, -1, 0.8, -0.6, 0.9],
      });
      const active = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(active.fireHeld, true);
      assert.equal(active.adsHeld, false);
      assert.ok(active.lookDeltaX > 0);
      assert.ok(active.lookDeltaY < 0);
    },
  );

  // Windows 5-axis DirectInput combined trigger: axes[4] rests at 0, LT -> +1, RT -> -1
  let combinedPad = makeMockGamepad({
    id: 'Twin USB DirectInput Gamepad',
    index: 0,
    mapping: '',
    axes: [0, 0, 0, 0, 0],
  });

  withMockNavigatorGamepads(
    () => [combinedPad],
    () => {
      const gm = new GamepadManager();
      const idle = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(idle.fireHeld, false);
      assert.equal(idle.adsHeld, false);

      combinedPad = makeMockGamepad({
        id: 'Twin USB DirectInput Gamepad',
        index: 0,
        mapping: '',
        axes: [0, 0, 0.5, 0, -0.85],
      });
      const firing = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(firing.fireHeld, true);
      assert.equal(firing.adsHeld, false);
      assert.ok(firing.lookDeltaX > 0);
    },
  );
});

test('custom controller layout profiles and 1-click button/axis remapping work end-to-end', async () => {
  const { DEFAULT_CONTROLLER_MAPPING, detectBindingInput } =
    await import('./ControllerMappingStore');
  const { setActiveControllerMapping } = await import('./GamepadManager');

  // Swapped generic USB pad where Right Stick X is Axis 3, Right Stick Y is Axis 2,
  // and Fire is on an unusual button (Btn 11) or negative axis
  let oddPad = makeMockGamepad({
    id: 'Redgear Pro USB Gamepad',
    index: 0,
    mapping: '',
    axes: [0, 0, 0, 0, -1, -1],
  });

  withMockNavigatorGamepads(
    () => [oddPad],
    () => {
      const gm = new GamepadManager();

      // Detect moving Right Stick X (axis 3) and pulling an unusual Fire button (btn 5)
      const restAxes = [0, 0, 0, 0, -1, -1];
      const restBtns = new Array(18).fill(false);

      oddPad = makeMockGamepad({
        id: 'Redgear Pro USB Gamepad',
        index: 0,
        mapping: '',
        axes: [0, 0, 0, 0.85, -1, -1],
      });
      const stickXBind = detectBindingInput(oddPad, restAxes, restBtns, 'axis');
      assert.deepEqual(stickXBind, { kind: 'axis', index: 3, direction: 1, restValue: 0 });

      oddPad = makeMockGamepad({
        id: 'Redgear Pro USB Gamepad',
        index: 0,
        mapping: '',
        axes: [0, 0, 0, 0, -1, 0.8],
      });
      const fireAxisBind = detectBindingInput(oddPad, restAxes, restBtns, 'button_or_axis');
      assert.deepEqual(fireAxisBind, { kind: 'axis', index: 5, direction: 1, restValue: -1 });

      // Apply custom mapping with swapped USB 3-2 layout + custom fire axis binding
      setActiveControllerMapping(
        {
          ...DEFAULT_CONTROLLER_MAPPING,
          layout: 'generic_32',
          rightStickXAxis: 3,
          rightStickYAxis: 2,
          invertRightX: true,
          actions: {
            fire: fireAxisBind!,
          },
        },
        false,
      );

      oddPad = makeMockGamepad({
        id: 'Redgear Pro USB Gamepad',
        index: 0,
        mapping: '',
        axes: [0, 0, -0.7, 0.8, -1, 0.9],
      });
      const res = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(res.fireHeld, true);
      // Axis 3 is +0.8 with invertRightX=true -> lookDeltaX < 0
      assert.ok(res.lookDeltaX < 0);
      // Axis 2 is -0.7 -> lookDeltaY < 0
      assert.ok(res.lookDeltaY < 0);

      // Capturing a stick axis must ignore resting -1.0 analog trigger axes (axes[4], axes[5])
      const triggerBumpPad = makeMockGamepad({
        id: 'Redgear Pro USB Gamepad',
        index: 0,
        mapping: '',
        axes: [0, 0, 0, 0, 0.9, -1],
      });
      assert.equal(detectBindingInput(triggerBumpPad, restAxes, restBtns, 'axis'), null);

      // Remapping Fire to RB (Btn 5) must fire cleanly WITHOUT triggering default Melee (Btn 5)
      setActiveControllerMapping(
        {
          ...DEFAULT_CONTROLLER_MAPPING,
          actions: {
            fire: { kind: 'button', index: 5 },
          },
        },
        false,
      );
      oddPad = makeMockGamepad({
        id: 'Redgear Pro USB Gamepad',
        index: 0,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        pressed: { 5: true },
      });
      const rbFire = gm.pollGameplay(0.016, 1.0, 0.15, 'default');
      assert.equal(rbFire.fireHeld, true);
      assert.equal(rbFire.meleeJustPressed, false);
    },
  );
});
