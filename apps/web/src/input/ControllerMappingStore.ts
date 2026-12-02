/**
 * Persistent controller hardware layout profile & custom button/axis remapping store.
 * Allows any standard or non-standard USB/Bluetooth gamepad (Xbox, DualSense/DualShock,
 * Switch Pro, Logitech, Redgear, Cosmic Byte, EvoFox, 8BitDo, Android/Linux hidraw)
 * to rebind Right Stick look axes, analog triggers, or any gameplay action with 1 click.
 */

export type ControllerAxisLayoutId =
  'auto' | 'standard' | 'directinput_25' | 'hid_34' | 'generic_32';

export type ControllerBindingSource =
  | { kind: 'button'; index: number }
  | { kind: 'axis'; index: number; direction: 1 | -1; restValue: number };

export type ControllerRemapAction =
  | 'fire'
  | 'ads'
  | 'jump'
  | 'crouch'
  | 'reload'
  | 'swapWeapon'
  | 'melee'
  | 'throwGrenade'
  | 'sprint'
  | 'pause';

export interface ControllerCustomMapping {
  layout: ControllerAxisLayoutId;
  rightStickXAxis: number | null;
  rightStickYAxis: number | null;
  invertRightX: boolean;
  invertRightY: boolean;
  actions: Partial<Record<ControllerRemapAction, ControllerBindingSource>>;
}

export const CONTROLLER_MAPPING_STORAGE_KEY = 'bastion_controller_mapping_v1';

export const DEFAULT_CONTROLLER_MAPPING: ControllerCustomMapping = {
  layout: 'auto',
  rightStickXAxis: null,
  rightStickYAxis: null,
  invertRightX: false,
  invertRightY: false,
  actions: {},
};

export const CONTROLLER_LAYOUT_OPTIONS: readonly {
  id: ControllerAxisLayoutId;
  label: string;
  shortDesc: string;
}[] = [
  { id: 'auto', label: 'Auto', shortDesc: 'Auto-detect Xbox, PS, DirectInput & HID' },
  { id: 'standard', label: 'Standard', shortDesc: 'R-Stick A2/A3 · LT B6 · RT B7' },
  { id: 'directinput_25', label: 'PS / DI 2-5', shortDesc: 'R-Stick A2/A5 · LT A3 · RT A4' },
  { id: 'hid_34', label: 'HID 3-4', shortDesc: 'R-Stick A3/A4 · LT A2 · RT A5' },
  { id: 'generic_32', label: 'USB 3-2', shortDesc: 'Swapped R-Stick A3/A2 · LT/RT B6/B7' },
];

export const CONTROLLER_REMAP_ACTIONS: readonly {
  action: ControllerRemapAction;
  label: string;
  defaultLabel: string;
}[] = [
  { action: 'fire', label: 'Fire / Shoot', defaultLabel: 'RT (Btn 7)' },
  { action: 'ads', label: 'Aim / ADS', defaultLabel: 'LT (Btn 6)' },
  { action: 'jump', label: 'Jump', defaultLabel: 'A / Cross' },
  { action: 'crouch', label: 'Crouch / Slide', defaultLabel: 'B / Circle' },
  { action: 'reload', label: 'Reload / Defuse', defaultLabel: 'X / Square' },
  { action: 'swapWeapon', label: 'Cycle Weapon', defaultLabel: 'Y / Triangle' },
  { action: 'melee', label: 'Melee Knife', defaultLabel: 'RB / R1' },
  { action: 'throwGrenade', label: 'Throw Grenade', defaultLabel: 'LB / L1' },
  { action: 'sprint', label: 'Sprint Toggle', defaultLabel: 'L3 Click' },
  { action: 'pause', label: 'Pause Menu', defaultLabel: 'Start / Opt' },
];

const VALID_LAYOUTS = new Set<ControllerAxisLayoutId>([
  'auto',
  'standard',
  'directinput_25',
  'hid_34',
  'generic_32',
]);

const VALID_ACTIONS = new Set<ControllerRemapAction>([
  'fire',
  'ads',
  'jump',
  'crouch',
  'reload',
  'swapWeapon',
  'melee',
  'throwGrenade',
  'sprint',
  'pause',
]);

export function sanitizeControllerMapping(raw: unknown): ControllerCustomMapping {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONTROLLER_MAPPING, actions: {} };
  }
  const obj = raw as Record<string, unknown>;
  const layout = VALID_LAYOUTS.has(obj.layout as ControllerAxisLayoutId)
    ? (obj.layout as ControllerAxisLayoutId)
    : 'auto';

  const sanitizeAxisIdx = (v: unknown): number | null => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 15) return null;
    return v;
  };

  const actions: Partial<Record<ControllerRemapAction, ControllerBindingSource>> = {};
  if (obj.actions && typeof obj.actions === 'object') {
    for (const [k, v] of Object.entries(obj.actions as Record<string, unknown>)) {
      if (!VALID_ACTIONS.has(k as ControllerRemapAction) || !v || typeof v !== 'object') continue;
      const src = v as Record<string, unknown>;
      if (
        src.kind === 'button' &&
        typeof src.index === 'number' &&
        src.index >= 0 &&
        src.index <= 31
      ) {
        actions[k as ControllerRemapAction] = {
          kind: 'button',
          index: Math.floor(src.index),
        };
      } else if (
        src.kind === 'axis' &&
        typeof src.index === 'number' &&
        src.index >= 0 &&
        src.index <= 15 &&
        (src.direction === 1 || src.direction === -1)
      ) {
        actions[k as ControllerRemapAction] = {
          kind: 'axis',
          index: Math.floor(src.index),
          direction: src.direction,
          restValue:
            typeof src.restValue === 'number' && Number.isFinite(src.restValue) ? src.restValue : 0,
        };
      }
    }
  }

  return {
    layout,
    rightStickXAxis: sanitizeAxisIdx(obj.rightStickXAxis),
    rightStickYAxis: sanitizeAxisIdx(obj.rightStickYAxis),
    invertRightX: Boolean(obj.invertRightX),
    invertRightY: Boolean(obj.invertRightY),
    actions,
  };
}

export function loadControllerMapping(): ControllerCustomMapping {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CONTROLLER_MAPPING, actions: {} };
  }
  try {
    const raw = window.localStorage.getItem(CONTROLLER_MAPPING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTROLLER_MAPPING, actions: {} };
    return sanitizeControllerMapping(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CONTROLLER_MAPPING, actions: {} };
  }
}

export function saveControllerMapping(mapping: ControllerCustomMapping): ControllerCustomMapping {
  const clean = sanitizeControllerMapping(mapping);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CONTROLLER_MAPPING_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota/sandbox errors
    }
  }
  return clean;
}

export function formatBindingSource(
  source: ControllerBindingSource | undefined,
  fallback: string,
): string {
  if (!source) return fallback;
  if (source.kind === 'button') {
    return `Btn ${source.index}`;
  }
  const sign = source.direction > 0 ? '+' : '-';
  return `Axis ${source.index} (${sign})`;
}

/**
 * Evaluates a custom button or axis binding against the live raw Gamepad state.
 * Handles both resting-0 centered axes (e.g. combined DirectInput triggers) and
 * resting--1 analog trigger axes cleanly.
 */
export function evaluateBindingSource(
  pad: Pick<Gamepad, 'buttons' | 'axes'>,
  source: ControllerBindingSource,
): number {
  if (source.kind === 'button') {
    const b = pad.buttons[source.index];
    if (!b) return 0;
    if (b.value > 0) return b.value;
    return b.pressed ? 1 : 0;
  }

  const raw = pad.axes[source.index];
  if (!Number.isFinite(raw)) return 0;

  // Trigger resting near -1 moving toward +1
  if (source.restValue <= -0.75 && source.direction === 1) {
    return Math.max(0, Math.min(1, (raw + 1) * 0.5));
  }
  // Trigger resting near +1 moving toward -1
  if (source.restValue >= 0.75 && source.direction === -1) {
    return Math.max(0, Math.min(1, (1 - raw) * 0.5));
  }
  // Centered axis resting near 0 moving in +1 or -1 direction (e.g. combined Windows LT/RT)
  const delta = (raw - source.restValue) * source.direction;
  return Math.max(0, Math.min(1, delta));
}

/**
 * Captures the first button press or significant axis movement relative to a snapshot of resting axes.
 * Used by the Settings interactive "Press Button / Move Stick to Bind" mapper.
 */
export function detectBindingInput(
  pad: Pick<Gamepad, 'buttons' | 'axes'>,
  restAxes: number[],
  restButtons: boolean[],
  mode: 'axis' | 'button_or_axis',
): ControllerBindingSource | null {
  if (mode === 'button_or_axis') {
    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i];
      const down = Boolean(b && (b.pressed || b.value > 0.45));
      if (down && !restButtons[i]) {
        return { kind: 'button', index: i };
      }
    }
  }

  let bestAxis = -1;
  let bestDelta = 0.42;
  let bestDir: 1 | -1 = 1;
  let bestRest = 0;

  for (let i = 0; i < pad.axes.length; i++) {
    // Skip DirectInput POV hat axis (axes[9] jumps to 3.2857)
    if (i === 9) continue;
    const raw = pad.axes[i];
    if (!Number.isFinite(raw)) continue;
    const rest = Number.isFinite(restAxes[i]) ? restAxes[i] : 0;
    // When capturing a centered thumbstick axis (Right Stick X/Y), ignore analog trigger
    // axes resting near -1 or +1 so brushing LT/RT never binds a trigger to camera rotation.
    if (mode === 'axis' && Math.abs(rest) > 0.6) continue;
    const diff = raw - rest;
    const absDiff = Math.abs(diff);
    if (absDiff > bestDelta) {
      bestDelta = absDiff;
      bestAxis = i;
      bestDir = diff >= 0 ? 1 : -1;
      bestRest = rest;
    }
  }

  if (bestAxis !== -1) {
    return {
      kind: 'axis',
      index: bestAxis,
      direction: bestDir,
      restValue: bestRest,
    };
  }

  return null;
}
