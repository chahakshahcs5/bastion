import type { ControllerPresetId, KeybindAction, KeybindMap } from '../types/game';

export const DEFAULT_KEYBINDS: KeybindMap = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  jump: 'Space',
  reload: 'KeyR',
  melee: 'KeyF',
  throwGrenade: 'KeyG',
  cycleThrowable: 'KeyT',
  leanLeft: 'KeyZ',
  leanRight: 'KeyX',
  zoomCycle: 'KeyQ',
  buyAmmo: 'KeyU',
  cameraToggle: 'Backslash',
  armory: 'KeyB',
  operatorAbility: 'KeyV',
};

export interface KeybindMeta {
  action: KeybindAction;
  label: string;
}

export const KEYBIND_LABELS: KeybindMeta[] = [
  { action: 'moveForward', label: 'Move Forward' },
  { action: 'moveBackward', label: 'Move Backward' },
  { action: 'moveLeft', label: 'Strafe Left' },
  { action: 'moveRight', label: 'Strafe Right' },
  { action: 'sprint', label: 'Sprint' },
  { action: 'crouch', label: 'Crouch / Slide' },
  { action: 'jump', label: 'Jump' },
  { action: 'reload', label: 'Reload' },
  { action: 'melee', label: 'Quick Melee' },
  { action: 'throwGrenade', label: 'Throw Tactical' },
  { action: 'cycleThrowable', label: 'Cycle Tactical' },
  { action: 'leanLeft', label: 'Peek / Lean Left' },
  { action: 'leanRight', label: 'Peek / Lean Right' },
  { action: 'zoomCycle', label: 'Cycle Scope Zoom' },
  { action: 'buyAmmo', label: 'Quick Buy Ammo' },
  { action: 'cameraToggle', label: 'Toggle FPS / TPS' },
  { action: 'armory', label: 'Open Armory' },
  { action: 'operatorAbility', label: 'Operator Ultimate' },
];

export interface ControllerPresetMeta {
  id: ControllerPresetId;
  name: string;
  summary: string;
}

export const CONTROLLER_PRESETS: ControllerPresetMeta[] = [
  {
    id: 'default',
    name: 'Default',
    summary: 'A Jump · B Crouch/Slide · X Reload · Y Switch · R3 Melee',
  },
  {
    id: 'tactical',
    name: 'Tactical',
    summary: 'R3 Crouch/Slide · B Melee · A Jump · X Reload · Y Switch',
  },
  {
    id: 'bumper_jumper',
    name: 'Bumper Jumper',
    summary: 'LB Jump · A Throw Grenade · B Crouch/Slide · X Reload',
  },
];

const KEYBINDS_STORAGE_KEY = 'bastion_keybinds_v1';

export function formatKeyCode(code: string): string {
  if (!code) return '---';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'Space':
      return 'SPACE';
    case 'ShiftLeft':
      return 'L-SHIFT';
    case 'ShiftRight':
      return 'R-SHIFT';
    case 'ControlLeft':
      return 'L-CTRL';
    case 'ControlRight':
      return 'R-CTRL';
    case 'AltLeft':
      return 'L-ALT';
    case 'Tab':
      return 'TAB';
    case 'Backslash':
      return '\\';
    case 'ArrowUp':
      return 'UP';
    case 'ArrowDown':
      return 'DOWN';
    case 'ArrowLeft':
      return 'LEFT';
    case 'ArrowRight':
      return 'RIGHT';
    default:
      return code.toUpperCase();
  }
}

export function sanitizeKeybinds(
  raw: Partial<Record<KeybindAction, unknown>> | null | undefined,
): KeybindMap {
  const result: KeybindMap = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return result;
  for (const key of Object.keys(DEFAULT_KEYBINDS) as KeybindAction[]) {
    const val = raw[key];
    if (
      typeof val === 'string' &&
      val.length >= 2 &&
      val.length <= 24 &&
      /^[A-Za-z0-9]+$/.test(val)
    ) {
      result[key] = val;
    }
  }
  return result;
}

export function loadKeybinds(): KeybindMap {
  try {
    const raw = localStorage.getItem(KEYBINDS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEYBINDS };
    return sanitizeKeybinds(JSON.parse(raw) as Partial<KeybindMap>);
  } catch {
    return { ...DEFAULT_KEYBINDS };
  }
}

export function saveKeybinds(map: KeybindMap): KeybindMap {
  const clean = sanitizeKeybinds(map);
  try {
    localStorage.setItem(KEYBINDS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota issues
  }
  return clean;
}

export function resetKeybinds(): KeybindMap {
  try {
    localStorage.removeItem(KEYBINDS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_KEYBINDS };
}
