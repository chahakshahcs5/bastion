/**
 * Standard W3C + DirectInput/HID Gamepad API wrapper for gameplay input, UI navigation,
 * live controller diagnostics, custom axis/button remapping, and dual-rumble haptics.
 *
 * Handles:
 *  - Xbox (360/One/Series), PlayStation (DualShock 4 / DualSense), Nintendo Switch Pro,
 *    8BitDo, Logitech, Redgear, Cosmic Byte, EvoFox, and generic USB/Bluetooth controllers
 *    across Standard W3C, DirectInput (RX=2, RY=5), Linux/Android HID (RX=3, RY=4),
 *    Swapped Generic USB (RX=3, RY=2), and Windows combined single-axis triggers.
 *  - Multi-gamepad / ghost HID device filtering (e.g. RGB keyboards, mouse hubs, or virtual
 *    drivers occupying pads[0] while the real controller sits at pads[1]..pads[3]).
 *  - Auto-switching to whichever connected controller receives button/stick input, plus
 *    optional manual device index override and 1-click custom button/axis binding in Settings.
 *  - Safe try/catch around navigator.getGamepads() to detect iframe Permissions-Policy
 *    SecurityError blocks without crashing requestAnimationFrame loops.
 *  - Non-standard POV Hat D-Pad (axes[9]) and dynamic resting -1.0 trigger axis detection.
 *
 * Default Gameplay Mapping:
 *  - Left Stick: Move / Strafe
 *  - Right Stick: Look / Aim Around
 *  - RT (R2): Fire / Shoot
 *  - LT (L2): Aim Down Sights (ADS)
 *  - A / Cross: Jump
 *  - B / Circle: Crouch / Slide
 *  - X / Square: Reload (hold to Defuse/Interact)
 *  - Y / Triangle: Cycle Weapon Slot
 *  - LB / L1: Throw Grenade
 *  - RB / R1: Melee Knife Strike
 *  - L3: Toggle / Hold Sprint
 *  - R3: Cycle Optic Zoom
 *  - D-Pad Up/Down/Left/Right: FPS/TPS Camera, Deploy Gadget, Cycle Throwable, Buy Ammo
 *  - Select / View: Armory Store · Start / Options: Pause
 */

import type { ControllerPresetId } from '../types/game';
import {
  type ControllerAxisLayoutId,
  type ControllerCustomMapping,
  type ControllerRemapAction,
  DEFAULT_CONTROLLER_MAPPING,
  evaluateBindingSource,
  loadControllerMapping,
  saveControllerMapping,
} from './ControllerMappingStore';

export interface GamepadGameplayState {
  connected: boolean;
  name: string;
  moveX: number;
  moveZ: number;
  lookDeltaX: number;
  lookDeltaY: number;
  fireHeld: boolean;
  fireJustPressed: boolean;
  adsHeld: boolean;
  sprintHeld: boolean;
  crouchHeld: boolean;
  crouchJustPressed: boolean;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  reloadJustPressed: boolean;
  defuseHeld: boolean;
  meleeJustPressed: boolean;
  throwJustPressed: boolean;
  cycleThrowableJustPressed: boolean;
  zoomCycleJustPressed: boolean;
  buyAmmoJustPressed: boolean;
  cycleWeaponDir: number;
  gadgetJustPressed: number; // 0 = none, 1..4 = gadget slot
  cameraToggleJustPressed: boolean;
  storeJustPressed: boolean;
  pauseJustPressed: boolean;
}

export interface GamepadDeviceSummary {
  index: number;
  id: string;
  mapping: string;
  buttonsCount: number;
  axesCount: number;
  isLikelyGhost: boolean;
  isSelected: boolean;
}

export interface GamepadScanResult {
  pads: Gamepad[];
  activePad: Gamepad | null;
  devices: GamepadDeviceSummary[];
  permissionBlocked: boolean;
  apiSupported: boolean;
}

export interface NormalizedGamepadInput {
  index: number;
  id: string;
  mapping: string;
  resolvedLayout: Exclude<ControllerAxisLayoutId, 'auto'>;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  leftTrigger: number; // 0..1
  rightTrigger: number; // 0..1
  buttons: boolean[]; // 0..17 normalized standard indices
  dpad: { up: boolean; down: boolean; left: boolean; right: boolean };
  pressedIndices: number[];
  rawAxes: number[];
}

const EMPTY_STATE: GamepadGameplayState = {
  connected: false,
  name: '',
  moveX: 0,
  moveZ: 0,
  lookDeltaX: 0,
  lookDeltaY: 0,
  fireHeld: false,
  fireJustPressed: false,
  adsHeld: false,
  sprintHeld: false,
  crouchHeld: false,
  crouchJustPressed: false,
  jumpHeld: false,
  jumpJustPressed: false,
  reloadJustPressed: false,
  defuseHeld: false,
  meleeJustPressed: false,
  throwJustPressed: false,
  cycleThrowableJustPressed: false,
  zoomCycleJustPressed: false,
  buyAmmoJustPressed: false,
  cycleWeaponDir: 0,
  gadgetJustPressed: 0,
  cameraToggleJustPressed: false,
  storeJustPressed: false,
  pauseJustPressed: false,
};

interface PadBaseline {
  id: string;
  axes: number[];
  /** Axes whose resting value was near -1 (typical analog triggers on DirectInput/Linux HID). */
  triggerAxes: Set<number>;
}

// Shared module-level selection, calibration, capture, & custom mapping state.
let preferredPadIndex: number | null = null;
let lastActivePadIndex: number | null = null;
let gamepadCaptureActive = false;
let activeMapping: ControllerCustomMapping = loadControllerMapping();
const padBaselines = new Map<number, PadBaseline>();

export function setPreferredGamepadIndex(index: number | null): void {
  preferredPadIndex = index;
  if (index !== null) {
    lastActivePadIndex = index;
  }
}

export function getPreferredGamepadIndex(): number | null {
  return preferredPadIndex;
}

export function setGamepadCaptureActive(active: boolean): void {
  gamepadCaptureActive = active;
}

export function isGamepadCaptureActive(): boolean {
  return gamepadCaptureActive;
}

export function getActiveControllerMapping(): ControllerCustomMapping {
  return activeMapping;
}

export function setActiveControllerMapping(
  next: ControllerCustomMapping,
  persist = true,
): ControllerCustomMapping {
  activeMapping = persist ? saveControllerMapping(next) : next;
  return activeMapping;
}

export function recalibrateGamepadBaselines(): void {
  padBaselines.clear();
}

export function resetGamepadSelectionState(): void {
  preferredPadIndex = null;
  lastActivePadIndex = null;
  gamepadCaptureActive = false;
  activeMapping = { ...DEFAULT_CONTROLLER_MAPPING, actions: {} };
  padBaselines.clear();
}

const GHOST_HID_NAME_RE =
  /\b(keyboard|mouse|touchpad|trackpad|headset|microphone|audio|rgb|aura|mystic\s*light|led\s*controller|space\s*mouse|stream\s*deck)\b/i;

/**
 * Detects non-controller HID devices (RGB keyboards, mouse hubs, audio dongles, etc.)
 * that Chrome occasionally exposes in navigator.getGamepads() at index 0.
 */
export function isLikelyGhostHidDevice(
  pad: Pick<Gamepad, 'id' | 'buttons' | 'axes' | 'mapping'>,
): boolean {
  if (pad.mapping === 'standard') return false;
  const btnCount = pad.buttons?.length ?? 0;
  const axCount = pad.axes?.length ?? 0;
  if (btnCount < 4 && axCount < 2) return true;
  if (GHOST_HID_NAME_RE.test(pad.id ?? '') && btnCount < 10) return true;
  return false;
}

function isRawSonyNonStandard(pad: Pick<Gamepad, 'id' | 'mapping'>): boolean {
  if (pad.mapping === 'standard') return false;
  const id = (pad.id ?? '').toLowerCase();
  if (id.includes('xbox') || id.includes('045e') || id.includes('xinput')) return false;
  return (
    id.includes('054c') ||
    id.includes('dualshock') ||
    id.includes('dualsense') ||
    id.includes('sony interactive') ||
    id === 'wireless controller' ||
    id.startsWith('wireless controller (')
  );
}

/**
 * Decodes a DirectInput/HID 8-way POV Hat axis (typically axes[9] on non-standard pads).
 */
export function decodePovHat(rawValue: number): {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
} {
  if (
    !Number.isFinite(rawValue) ||
    rawValue > 1.15 ||
    rawValue < -1.15 ||
    Math.abs(rawValue) < 0.04
  ) {
    return { up: false, down: false, left: false, right: false };
  }
  const near = (target: number) => Math.abs(rawValue - target) <= 0.13;
  const up = near(-1.0) || near(-0.7143) || near(1.0);
  const right = near(-0.7143) || near(-0.4286) || near(-0.1429);
  const down = near(-0.1429) || near(0.1429) || near(0.4286);
  const left = near(0.4286) || near(0.7143) || near(1.0);
  return { up, down, left, right };
}

function getOrCreateBaseline(pad: Pick<Gamepad, 'index' | 'id' | 'axes' | 'mapping'>): PadBaseline {
  const existing = padBaselines.get(pad.index);
  if (existing && existing.id === pad.id && existing.axes.length === pad.axes.length) {
    // Dynamic learning: in Chrome, some trigger axes report 0.0 until touched once, then rest at -1.0.
    if (pad.mapping !== 'standard') {
      for (let i = 2; i < pad.axes.length; i++) {
        if (i === 9) continue;
        const raw = pad.axes[i];
        if (Number.isFinite(raw) && raw <= -0.96 && Math.abs(existing.axes[i]) < 0.05) {
          // Only mark as resting trigger if another stick axis isn't simultaneously pegged
          if (
            i === 2 &&
            pad.axes.length >= 6 &&
            Number.isFinite(pad.axes[5]) &&
            pad.axes[5] <= -0.9
          ) {
            existing.triggerAxes.add(2);
            existing.triggerAxes.add(5);
            existing.axes[2] = -1;
            existing.axes[5] = -1;
          } else if (
            i === 3 &&
            pad.axes.length >= 6 &&
            Number.isFinite(pad.axes[4]) &&
            pad.axes[4] <= -0.9
          ) {
            existing.triggerAxes.add(3);
            existing.triggerAxes.add(4);
            existing.axes[3] = -1;
            existing.axes[4] = -1;
          }
        }
      }
    }
    return existing;
  }

  const axesCopy: number[] = [];
  const triggerAxes = new Set<number>();
  for (let i = 0; i < pad.axes.length; i++) {
    const raw = Number.isFinite(pad.axes[i]) ? pad.axes[i] : 0;
    axesCopy.push(raw);
    if (pad.mapping !== 'standard' && i >= 2 && i !== 9 && raw <= -0.82) {
      triggerAxes.add(i);
    }
  }
  const baseline: PadBaseline = { id: pad.id, axes: axesCopy, triggerAxes };
  padBaselines.set(pad.index, baseline);
  return baseline;
}

function resolveAxisLayout(
  pad: Pick<Gamepad, 'index' | 'id' | 'axes' | 'mapping'>,
  mappingCfg: ControllerCustomMapping,
): Exclude<ControllerAxisLayoutId, 'auto'> {
  if (mappingCfg.layout !== 'auto') {
    return mappingCfg.layout;
  }
  if (pad.mapping === 'standard') {
    return 'standard';
  }
  const baseline = getOrCreateBaseline(pad);

  // Raw Sony DualShock 4 / DualSense HID: RX=2, RY=5, LT=3, RT=4
  if (isRawSonyNonStandard(pad) && pad.axes.length >= 6) {
    return 'directinput_25';
  }
  // Xbox / 8BitDo / Android / Linux xpad/hidraw: LT=2, RX=3, RY=4, RT=5
  if (
    pad.axes.length >= 6 &&
    (baseline.triggerAxes.has(2) || (baseline.triggerAxes.has(5) && !baseline.triggerAxes.has(4)))
  ) {
    return 'hid_34';
  }
  // Generic DirectInput with triggers on axes 3 & 4 resting at -1: RX=2, RY=5
  if (pad.axes.length >= 6 && baseline.triggerAxes.has(3) && baseline.triggerAxes.has(4)) {
    return 'directinput_25';
  }
  // Common 6-axis non-standard Xbox/Android controller on Chrome even before triggers are touched
  const idLower = (pad.id ?? '').toLowerCase();
  if (
    pad.axes.length >= 6 &&
    (idLower.includes('x-box') ||
      idLower.includes('xbox') ||
      idLower.includes('045e') ||
      idLower.includes('xinput'))
  ) {
    return 'hid_34';
  }
  return 'standard';
}

function hasLiveUserInput(pad: Gamepad): boolean {
  for (let i = 0; i < pad.buttons.length; i++) {
    const b = pad.buttons[i];
    if (b && (b.pressed || b.value > 0.35)) return true;
  }
  const baseline = getOrCreateBaseline(pad);
  const stickCheckCount = Math.min(pad.axes.length, 6);
  for (let i = 0; i < stickCheckCount; i++) {
    const raw = pad.axes[i];
    if (!Number.isFinite(raw)) continue;
    const rest = pad.mapping === 'standard' ? 0 : (baseline.axes[i] ?? 0);
    if (Math.abs(raw - rest) > 0.32) return true;
  }
  if (pad.mapping !== 'standard' && pad.axes.length >= 10) {
    const pov = decodePovHat(pad.axes[9]);
    if (pov.up || pov.down || pov.left || pov.right) return true;
  }
  return false;
}

function scorePad(pad: Gamepad): number {
  let score = 0;
  if (!isLikelyGhostHidDevice(pad)) score += 1000;
  if (pad.mapping === 'standard') score += 500;
  const btns = pad.buttons?.length ?? 0;
  const axes = pad.axes?.length ?? 0;
  if (btns >= 12 && axes >= 4) score += 200;
  score += Math.min(30, btns) * 4 + Math.min(12, axes) * 3;
  return score;
}

/**
 * Safely scans navigator.getGamepads() with Permissions-Policy SecurityError protection,
 * ghost HID filtering, active-input auto-switching, and resting axis baseline capture.
 */
export function scanGamepads(): GamepadScanResult {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return {
      pads: [],
      activePad: null,
      devices: [],
      permissionBlocked: false,
      apiSupported: false,
    };
  }

  let rawList: (Gamepad | null)[] | null;
  try {
    rawList = navigator.getGamepads();
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : String(err);
    const blocked =
      name === 'SecurityError' || /permissions\s*policy|gamepad|disallowed/i.test(msg);
    return {
      pads: [],
      activePad: null,
      devices: [],
      permissionBlocked: blocked,
      apiSupported: true,
    };
  }

  if (!rawList) {
    return {
      pads: [],
      activePad: null,
      devices: [],
      permissionBlocked: false,
      apiSupported: true,
    };
  }

  const connectedPads: Gamepad[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const p = rawList[i];
    if (p && p.connected) {
      connectedPads.push(p);
      getOrCreateBaseline(p);
    }
  }

  // Prune baselines for disconnected slots
  for (const idx of Array.from(padBaselines.keys())) {
    if (!connectedPads.some((p) => p.index === idx)) {
      padBaselines.delete(idx);
    }
  }

  if (connectedPads.length === 0) {
    return {
      pads: [],
      activePad: null,
      devices: [],
      permissionBlocked: false,
      apiSupported: true,
    };
  }

  let activePad: Gamepad | null = null;

  // 1. Respect explicit user override from Settings if still connected
  if (preferredPadIndex !== null) {
    activePad = connectedPads.find((p) => p.index === preferredPadIndex) ?? null;
  }

  // 2. Auto-switch immediately to whichever non-ghost connected controller has live user input
  if (!activePad) {
    const nonGhostPads = connectedPads.filter((p) => !isLikelyGhostHidDevice(p));
    const candidates = nonGhostPads.length > 0 ? nonGhostPads : connectedPads;

    for (const p of candidates) {
      if (hasLiveUserInput(p)) {
        activePad = p;
        lastActivePadIndex = p.index;
        break;
      }
    }

    // 3. Keep previously active non-ghost controller if still connected
    if (!activePad && lastActivePadIndex !== null) {
      activePad = candidates.find((p) => p.index === lastActivePadIndex) ?? null;
    }

    // 4. Score remaining connected pads (standard + real button/axis counts win over ghost HIDs)
    if (!activePad) {
      let best = candidates[0];
      let bestScore = scorePad(best);
      for (let i = 1; i < candidates.length; i++) {
        const s = scorePad(candidates[i]);
        if (s > bestScore) {
          bestScore = s;
          best = candidates[i];
        }
      }
      activePad = best;
      lastActivePadIndex = best.index;
    }
  }

  const devices: GamepadDeviceSummary[] = connectedPads.map((p) => ({
    index: p.index,
    id: p.id || `Controller #${p.index + 1}`,
    mapping: p.mapping || 'non-standard',
    buttonsCount: p.buttons?.length ?? 0,
    axesCount: p.axes?.length ?? 0,
    isLikelyGhost: isLikelyGhostHidDevice(p),
    isSelected: activePad?.index === p.index,
  }));

  return {
    pads: connectedPads,
    activePad,
    devices,
    permissionBlocked: false,
    apiSupported: true,
  };
}

/**
 * True 2D radial deadzone for analog thumbsticks.
 * Eliminates square-axis cardinal snapping and rescales magnitude smoothly from 0..1.
 */
export function applyRadial2DDeadzone(
  rawX: number,
  rawY: number,
  deadzone: number,
  responseExponent = 1.0,
): { x: number; y: number; magnitude: number } {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const dz = Math.max(0.04, Math.min(0.45, deadzone));
  const mag = Math.hypot(x, y);
  if (mag <= dz) {
    return { x: 0, y: 0, magnitude: 0 };
  }
  const clampedMag = Math.min(1, mag);
  const normMag = (clampedMag - dz) / (1 - dz);
  const curvedMag =
    responseExponent === 1.0
      ? normMag
      : 0.32 * normMag + 0.68 * Math.pow(normMag, responseExponent);
  const scale = curvedMag / mag;
  return {
    x: Math.max(-1, Math.min(1, x * scale)),
    y: Math.max(-1, Math.min(1, y * scale)),
    magnitude: curvedMag,
  };
}

function readAxisTriggerValue(
  pad: Pick<Gamepad, 'axes' | 'index'>,
  axIdx: number,
  baseline: PadBaseline | undefined,
): number {
  if (axIdx < 0 || axIdx >= pad.axes.length) return 0;
  const raw = pad.axes[axIdx];
  if (!Number.isFinite(raw)) return 0;
  const rest = baseline?.axes[axIdx];
  if (rest !== undefined && rest <= -0.82) {
    const normalized = Math.max(0, Math.min(1, (raw + 1) * 0.5));
    return normalized > 0.12 ? normalized : 0;
  }
  if (raw > -0.85) {
    const normalized = (raw + 1) * 0.5;
    if (normalized > 0.58) return normalized;
  }
  return 0;
}

/**
 * Reads an analog trigger robustly across:
 *  - Custom user binding (Settings -> Remap Controller)
 *  - Standard W3C pads (buttons 6/7)
 *  - DirectInput / Raw Sony HID (axes 3/4)
 *  - Xbox / Linux / Android HID (axes 2/5)
 *  - Generic USB pads (axes 4/5)
 *  - Windows DirectInput combined single-axis triggers (axes[2] +1=LT, -1=RT on 5-axis pads)
 */
export function readTriggerAnalog(
  pad: Pick<Gamepad, 'buttons' | 'axes' | 'mapping' | 'id' | 'index'>,
  side: 'left' | 'right',
  mappingCfg: ControllerCustomMapping = activeMapping,
): number {
  const customAction: ControllerRemapAction = side === 'left' ? 'ads' : 'fire';
  const customSrc = mappingCfg.actions[customAction];
  if (customSrc) {
    return evaluateBindingSource(pad, customSrc);
  }

  const btnIdx = side === 'left' ? 6 : 7;
  const b = pad.buttons[btnIdx];
  const btnVal = b ? (b.value > 0 ? b.value : b.pressed ? 1 : 0) : 0;
  if (btnVal > 0.05) return btnVal;

  const layout = resolveAxisLayout(pad, mappingCfg);
  const baseline = padBaselines.get(pad.index);

  if (layout === 'hid_34' && pad.axes.length >= 6) {
    // Xbox / Linux / Android HID: LT = axes[2], RT = axes[5]
    const axIdx = side === 'left' ? 2 : 5;
    return readAxisTriggerValue(pad, axIdx, baseline);
  }

  if (layout === 'directinput_25' && pad.axes.length >= 5) {
    // DirectInput / Raw Sony HID: L2 = axes[3], R2 = axes[4]
    const axIdx = side === 'left' ? 3 : 4;
    return readAxisTriggerValue(pad, axIdx, baseline);
  }

  if (pad.mapping !== 'standard') {
    // Windows DirectInput 5-axis combined trigger layout: axes[4] or axes[2] rests at 0,
    // LT pulls positive (+1), RT pulls negative (-1).
    if (pad.axes.length === 5 && Number.isFinite(pad.axes[4])) {
      const rest4 = baseline?.axes[4] ?? 0;
      if (Math.abs(rest4) < 0.2) {
        const raw = pad.axes[4];
        if (side === 'left' && raw > 0.2) return Math.min(1, raw);
        if (side === 'right' && raw < -0.2) return Math.min(1, -raw);
      }
    }

    // Generic USB fallback on axes[4]/axes[5]
    if (pad.axes.length >= 6) {
      const axIdx = side === 'left' ? 4 : 5;
      const val = readAxisTriggerValue(pad, axIdx, baseline);
      if (val > 0) return val;
    }
  }

  return 0;
}

/**
 * Resolves right-stick X/Y axes safely across custom overrides and all 5 hardware layouts:
 *  - standard: axes[2], axes[3]
 *  - directinput_25 (DualShock/DualSense/DI): axes[2], axes[5]
 *  - hid_34 (Xbox/Linux/Android hidraw): axes[3], axes[4]
 *  - generic_32 (Swapped USB pads like Redgear/Zebronics/Twin USB): axes[3], axes[2]
 */
export function readRightStickAxes(
  pad: Pick<Gamepad, 'axes' | 'mapping' | 'id' | 'index'>,
  mappingCfg: ControllerCustomMapping = activeMapping,
): { x: number; y: number } {
  const layout = resolveAxisLayout(pad, mappingCfg);
  const baseline = padBaselines.get(pad.index);

  let xIdx = 2;
  let yIdx = 3;

  if (layout === 'directinput_25' && pad.axes.length >= 6) {
    xIdx = 2;
    yIdx = 5;
  } else if (layout === 'hid_34' && pad.axes.length >= 5) {
    xIdx = 3;
    yIdx = 4;
  } else if (layout === 'generic_32' && pad.axes.length >= 4) {
    xIdx = 3;
    yIdx = 2;
  }

  // Apply explicit custom right-stick axis overrides from Settings if set
  if (mappingCfg.rightStickXAxis !== null && mappingCfg.rightStickXAxis < pad.axes.length) {
    xIdx = mappingCfg.rightStickXAxis;
  }
  if (mappingCfg.rightStickYAxis !== null && mappingCfg.rightStickYAxis < pad.axes.length) {
    yIdx = mappingCfg.rightStickYAxis;
  }

  // Guard against feeding a resting -1.0 trigger axis into camera look when using auto/default
  const xBlockedByTrigger =
    mappingCfg.rightStickXAxis === null &&
    pad.mapping !== 'standard' &&
    Boolean(baseline?.triggerAxes.has(xIdx));
  const yBlockedByTrigger =
    mappingCfg.rightStickYAxis === null &&
    pad.mapping !== 'standard' &&
    Boolean(baseline?.triggerAxes.has(yIdx));

  const rawX = xBlockedByTrigger ? 0 : (pad.axes[xIdx] ?? 0);
  const rawY = yBlockedByTrigger ? 0 : (pad.axes[yIdx] ?? 0);

  const finalX = (Number.isFinite(rawX) ? rawX : 0) * (mappingCfg.invertRightX ? -1 : 1);
  const finalY = (Number.isFinite(rawY) ? rawY : 0) * (mappingCfg.invertRightY ? -1 : 1);

  return { x: finalX, y: finalY };
}

/**
 * Normalizes any connected standard or non-standard Gamepad into unified standard controls.
 */
export function normalizeGamepad(
  pad: Gamepad,
  mappingCfg: ControllerCustomMapping = activeMapping,
): NormalizedGamepadInput {
  getOrCreateBaseline(pad);
  const resolvedLayout = resolveAxisLayout(pad, mappingCfg);

  const rawBtn = (idx: number): boolean => {
    const b = pad.buttons[idx];
    return Boolean(b && (b.pressed || b.value > 0.35));
  };

  const buttons = new Array<boolean>(18).fill(false);
  const rawSony = isRawSonyNonStandard(pad);

  if (rawSony) {
    // Raw Sony HID (non-standard): 0=Square(X), 1=Cross(A), 2=Circle(B), 3=Triangle(Y)
    buttons[0] = rawBtn(1);
    buttons[1] = rawBtn(2);
    buttons[2] = rawBtn(0);
    buttons[3] = rawBtn(3);
    buttons[4] = rawBtn(4);
    buttons[5] = rawBtn(5);
    buttons[6] = rawBtn(6);
    buttons[7] = rawBtn(7);
    buttons[8] = rawBtn(8);
    buttons[9] = rawBtn(9);
    buttons[10] = rawBtn(10);
    buttons[11] = rawBtn(11);
    for (let i = 12; i < 18; i++) buttons[i] = rawBtn(i);
  } else {
    for (let i = 0; i < 18; i++) {
      buttons[i] = rawBtn(i);
    }
  }

  // Merge DirectInput/HID POV Hat Switch (axes[9]) into D-Pad buttons 12..15
  let povUp = false;
  let povDown = false;
  let povLeft = false;
  let povRight = false;
  if (pad.mapping !== 'standard' && pad.axes.length >= 10) {
    const pov = decodePovHat(pad.axes[9]);
    povUp = pov.up;
    povDown = pov.down;
    povLeft = pov.left;
    povRight = pov.right;
  }

  buttons[12] = buttons[12] || povUp;
  buttons[13] = buttons[13] || povDown;
  buttons[14] = buttons[14] || povLeft;
  buttons[15] = buttons[15] || povRight;

  const leftTrigger = readTriggerAnalog(pad, 'left', mappingCfg);
  const rightTrigger = readTriggerAnalog(pad, 'right', mappingCfg);
  const rightRaw = readRightStickAxes(pad, mappingCfg);

  const pressedIndices: number[] = [];
  for (let i = 0; i < pad.buttons.length; i++) {
    if (rawBtn(i)) pressedIndices.push(i);
  }

  const leftX = Number.isFinite(pad.axes[0]) ? pad.axes[0] : 0;
  const leftY = Number.isFinite(pad.axes[1]) ? pad.axes[1] : 0;
  const rawAxes = Array.from(pad.axes, (a) => (Number.isFinite(a) ? a : 0));

  return {
    index: pad.index,
    id: pad.id || `Controller #${pad.index + 1}`,
    mapping: pad.mapping || 'non-standard',
    resolvedLayout,
    leftX,
    leftY,
    rightX: rightRaw.x,
    rightY: rightRaw.y,
    leftTrigger,
    rightTrigger,
    buttons,
    dpad: {
      up: buttons[12],
      down: buttons[13],
      left: buttons[14],
      right: buttons[15],
    },
    pressedIndices,
    rawAxes,
  };
}

export class GamepadManager {
  private prevButtons: boolean[] = new Array(20).fill(false);
  private prevActionState: Record<ControllerRemapAction, boolean> = {
    fire: false,
    ads: false,
    jump: false,
    crouch: false,
    reload: false,
    swapWeapon: false,
    melee: false,
    throwGrenade: false,
    sprint: false,
    pause: false,
  };
  private sprintToggled = false;
  private crouchToggled = false;
  private gadgetCycleCursor = 0;
  private suppressHeldUntilRelease: boolean[] = new Array(20).fill(false);

  public getActiveGamepad(): Gamepad | null {
    return scanGamepads().activePad;
  }

  public isConnected(): boolean {
    return this.getActiveGamepad() !== null;
  }

  public getConnectedName(): string {
    const pad = this.getActiveGamepad();
    return pad ? pad.id : '';
  }

  public rumble(durationMs: number, weakMagnitude: number, strongMagnitude: number): void {
    const pad = this.getActiveGamepad() as
      | (Gamepad & {
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: {
                startDelay: number;
                duration: number;
                weakMagnitude: number;
                strongMagnitude: number;
              },
            ) => Promise<void>;
          };
        })
      | null;
    if (!pad?.vibrationActuator?.playEffect) return;
    try {
      void pad.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(15, Math.min(400, Math.round(durationMs))),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
      });
    } catch {
      // Ignore unsupported haptic actuator errors
    }
  }

  public pollGameplay(
    dt: number,
    sensitivity: number,
    deadzone: number,
    preset: ControllerPresetId = 'default',
  ): GamepadGameplayState {
    const pad = this.getActiveGamepad();
    if (!pad) {
      this.prevButtons.fill(false);
      this.suppressHeldUntilRelease.fill(false);
      for (const k of Object.keys(this.prevActionState) as ControllerRemapAction[]) {
        this.prevActionState[k] = false;
      }
      this.sprintToggled = false;
      this.crouchToggled = false;
      return EMPTY_STATE;
    }

    const mappingCfg = activeMapping;
    const norm = normalizeGamepad(pad, mappingCfg);

    const rawBtn = (idx: number): boolean => {
      if (idx === 6) return norm.leftTrigger > 0.15 || Boolean(norm.buttons[6]);
      if (idx === 7) return norm.rightTrigger > 0.15 || Boolean(norm.buttons[7]);
      return Boolean(norm.buttons[idx]);
    };

    // Release suppression latches once button is physically released
    for (let i = 0; i < this.suppressHeldUntilRelease.length; i++) {
      if (this.suppressHeldUntilRelease[i] && !rawBtn(i)) {
        this.suppressHeldUntilRelease[i] = false;
      }
    }

    const btn = (idx: number): boolean => {
      if (idx < this.suppressHeldUntilRelease.length && this.suppressHeldUntilRelease[idx]) {
        return false;
      }
      return rawBtn(idx);
    };
    const just = (idx: number): boolean => btn(idx) && !this.prevButtons[idx];

    // Collect buttons explicitly claimed by custom bindings so reassigning a button
    // (e.g. binding Fire to RB / Btn 5) never also triggers its old default action (Melee).
    const claimedButtons = new Set<number>();
    for (const src of Object.values(mappingCfg.actions)) {
      if (src && src.kind === 'button') {
        claimedButtons.add(src.index);
      }
    }

    // Helper that respects custom user bindings first, falling back to preset button index
    const evalAction = (action: ControllerRemapAction, fallbackIdx: number): boolean => {
      const custom = mappingCfg.actions[action];
      if (custom) {
        return evaluateBindingSource(pad, custom) > 0.25;
      }
      if (claimedButtons.has(fallbackIdx)) return false;
      return btn(fallbackIdx);
    };

    const unclaimedJust = (idx: number): boolean => !claimedButtons.has(idx) && just(idx);

    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const dz = Math.max(0.05, Math.min(0.4, deadzone));

    // True 2D radial deadzones on both thumbsticks
    const leftStick = applyRadial2DDeadzone(norm.leftX, norm.leftY, dz, 1.0);
    const rightStick = applyRadial2DDeadzone(norm.rightX, norm.rightY, dz, 1.85);

    const isTactical = preset === 'tactical';
    const isBumperJumper = preset === 'bumper_jumper';

    const moveX = leftStick.x;
    const moveZ = -leftStick.y;
    const aimX = rightStick.x;
    const aimY = rightStick.y;

    // Button indices per controller preset
    const jumpIdx = isBumperJumper ? 4 : 0; // LB or A
    const crouchIdx = isTactical ? 11 : 1; // R3 or B
    const meleeIdx = isTactical ? 1 : 5; // B or RB
    const throwIdx = isBumperJumper ? 0 : 4; // A or LB
    const zoomIdx = isTactical ? 5 : 11; // RB or R3

    // Analog triggers (custom binding OR hair-trigger 0.15 threshold across all layouts)
    const adsHeld = mappingCfg.actions.ads
      ? evaluateBindingSource(pad, mappingCfg.actions.ads) > 0.15
      : !claimedButtons.has(6) &&
        !this.suppressHeldUntilRelease[6] &&
        (norm.leftTrigger > 0.15 || norm.buttons[6]);
    const fireHeld = mappingCfg.actions.fire
      ? evaluateBindingSource(pad, mappingCfg.actions.fire) > 0.15
      : !claimedButtons.has(7) &&
        !this.suppressHeldUntilRelease[7] &&
        (norm.rightTrigger > 0.15 || norm.buttons[7]);
    const fireJustPressed = fireHeld && !this.prevActionState.fire;

    const jumpHeld = evalAction('jump', jumpIdx);
    const jumpJustPressed = jumpHeld && !this.prevActionState.jump;
    const crouchDown = evalAction('crouch', crouchIdx);
    const crouchJustPressed = crouchDown && !this.prevActionState.crouch;
    const reloadDown = evalAction('reload', 2);
    const reloadJustPressed = reloadDown && !this.prevActionState.reload;
    const swapDown = evalAction('swapWeapon', 3);
    const swapJustPressed = swapDown && !this.prevActionState.swapWeapon;
    const meleeDown = evalAction('melee', meleeIdx);
    const meleeJustPressed = meleeDown && !this.prevActionState.melee;
    const throwDown = evalAction('throwGrenade', throwIdx);
    const throwJustPressed = throwDown && !this.prevActionState.throwGrenade;
    const sprintDown = evalAction('sprint', 10);
    const sprintJustPressed = sprintDown && !this.prevActionState.sprint;
    const pauseDown = evalAction('pause', 9);
    const pauseJustPressed = pauseDown && !this.prevActionState.pause;

    // Smooth precision look scaling (~170 deg/sec hipfire, ~88 deg/sec ADS at sensitivity 1.0)
    const adsLookMult = adsHeld ? 0.52 : 1.0;
    const lookScale = 1350 * Math.max(0.25, sensitivity) * adsLookMult * safeDt;
    const lookDeltaX = aimX * lookScale;
    const lookDeltaY = aimY * lookScale * 0.72;

    // Modern FPS Sprint Toggle on L3 (press once to sprint while moving forward, or hold)
    if (sprintJustPressed) {
      this.sprintToggled = !this.sprintToggled;
    }
    if (moveZ < 0.25 || adsHeld || crouchDown) {
      this.sprintToggled = false;
    }
    const sprintHeld = (sprintDown || this.sprintToggled) && moveZ > 0.25 && !adsHeld;

    // Crouch: hold OR tap-toggle cleanly (standing up on jump or sprint)
    if (crouchJustPressed) {
      this.crouchToggled = !this.crouchToggled;
    }
    if (jumpJustPressed || sprintHeld) {
      this.crouchToggled = false;
    }
    const crouchHeld = crouchDown || this.crouchToggled;

    // D-Pad Down cycles & deploys tactical gadgets (slots 1..4)
    let gadgetJustPressed = 0;
    if (unclaimedJust(13)) {
      this.gadgetCycleCursor = (this.gadgetCycleCursor % 4) + 1;
      gadgetJustPressed = this.gadgetCycleCursor;
    }

    const state: GamepadGameplayState = {
      connected: true,
      name: norm.id,
      moveX,
      moveZ,
      lookDeltaX,
      lookDeltaY,
      fireHeld,
      fireJustPressed,
      adsHeld,
      sprintHeld,
      crouchHeld,
      crouchJustPressed,
      jumpHeld,
      jumpJustPressed,
      reloadJustPressed,
      defuseHeld: reloadDown,
      meleeJustPressed,
      throwJustPressed,
      cycleThrowableJustPressed: unclaimedJust(14), // D-Pad Left
      zoomCycleJustPressed: unclaimedJust(zoomIdx),
      buyAmmoJustPressed: unclaimedJust(15), // D-Pad Right
      cycleWeaponDir: swapJustPressed ? 1 : 0,
      gadgetJustPressed,
      cameraToggleJustPressed: unclaimedJust(12), // D-Pad Up toggles FPS/TPS
      storeJustPressed: unclaimedJust(8), // Select / View opens Armory Store
      pauseJustPressed,
    };

    for (let i = 0; i < this.prevButtons.length; i++) {
      if (i === 6) this.prevButtons[i] = adsHeld;
      else if (i === 7) this.prevButtons[i] = fireHeld;
      else this.prevButtons[i] = btn(i);
    }

    this.prevActionState.fire = fireHeld;
    this.prevActionState.ads = adsHeld;
    this.prevActionState.jump = jumpHeld;
    this.prevActionState.crouch = crouchDown;
    this.prevActionState.reload = reloadDown;
    this.prevActionState.swapWeapon = swapDown;
    this.prevActionState.melee = meleeDown;
    this.prevActionState.throwGrenade = throwDown;
    this.prevActionState.sprint = sprintDown;
    this.prevActionState.pause = pauseDown;

    return state;
  }

  /**
   * Synchronizes button history while in menus so exiting a menu never fires
   * phantom single-frame actions or triggers on frame 1 of resumed gameplay.
   */
  public syncButtonsSilent(): void {
    const pad = this.getActiveGamepad();
    this.sprintToggled = false;
    this.crouchToggled = false;
    if (!pad) {
      this.prevButtons.fill(false);
      this.suppressHeldUntilRelease.fill(false);
      for (const k of Object.keys(this.prevActionState) as ControllerRemapAction[]) {
        this.prevActionState[k] = false;
      }
      return;
    }
    const mappingCfg = activeMapping;
    const norm = normalizeGamepad(pad, mappingCfg);
    for (let i = 0; i < this.prevButtons.length; i++) {
      const down =
        i === 6
          ? norm.leftTrigger > 0.25 || Boolean(norm.buttons[6])
          : i === 7
            ? norm.rightTrigger > 0.25 || Boolean(norm.buttons[7])
            : Boolean(norm.buttons[i]);
      this.prevButtons[i] = down;
      if (down) {
        this.suppressHeldUntilRelease[i] = true;
      }
    }
    const checkSilent = (action: ControllerRemapAction, fallback: boolean): boolean => {
      const custom = mappingCfg.actions[action];
      if (custom) return evaluateBindingSource(pad, custom) > 0.25;
      return fallback;
    };
    this.prevActionState.fire = checkSilent(
      'fire',
      norm.rightTrigger > 0.25 || Boolean(norm.buttons[7]),
    );
    this.prevActionState.ads = checkSilent(
      'ads',
      norm.leftTrigger > 0.25 || Boolean(norm.buttons[6]),
    );
    this.prevActionState.jump = checkSilent('jump', Boolean(norm.buttons[0]));
    this.prevActionState.crouch = checkSilent('crouch', Boolean(norm.buttons[1]));
    this.prevActionState.reload = checkSilent('reload', Boolean(norm.buttons[2]));
    this.prevActionState.swapWeapon = checkSilent('swapWeapon', Boolean(norm.buttons[3]));
    this.prevActionState.melee = checkSilent('melee', Boolean(norm.buttons[5]));
    this.prevActionState.throwGrenade = checkSilent('throwGrenade', Boolean(norm.buttons[4]));
    this.prevActionState.sprint = checkSilent('sprint', Boolean(norm.buttons[10]));
    this.prevActionState.pause = checkSilent('pause', Boolean(norm.buttons[9]));
  }
}
