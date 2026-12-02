import { clamp } from './MathUtils';

export type TouchControlId =
  | 'joystick'
  | 'fireRight'
  | 'fireLeft'
  | 'ads'
  | 'jump'
  | 'crouch'
  | 'reload'
  | 'melee'
  | 'throwBtn'
  | 'cycleThrow'
  | 'zoom'
  | 'leanLeft'
  | 'leanRight'
  | 'hudDock';

export type TouchLayoutPresetId = 'two_thumb' | 'four_finger_claw' | 'left_handed';

export interface TouchControlPlacement {
  x: number; // 4..96 viewport %
  y: number; // 8..94 viewport %
  scale: number; // 0.65..1.6
  opacity: number; // 0.25..1.0
  hidden?: boolean;
}

export type TouchLayoutConfig = Record<TouchControlId, TouchControlPlacement>;

export interface TouchControlMeta {
  id: TouchControlId;
  label: string;
  shortLabel: string;
  canHide?: boolean;
}

export const TOUCH_CONTROL_META: TouchControlMeta[] = [
  { id: 'joystick', label: 'Movement Joystick', shortLabel: 'MOVE' },
  { id: 'fireRight', label: 'Primary Fire (Aim+Shoot)', shortLabel: 'FIRE' },
  { id: 'fireLeft', label: 'Secondary Fire', shortLabel: 'FIRE 2', canHide: true },
  { id: 'ads', label: 'Aim / Scope (ADS)', shortLabel: 'ADS' },
  { id: 'jump', label: 'Jump', shortLabel: 'JUMP' },
  { id: 'crouch', label: 'Crouch / Slide', shortLabel: 'CRCH' },
  { id: 'reload', label: 'Reload', shortLabel: 'RLD' },
  { id: 'melee', label: 'Melee Knife', shortLabel: 'KNIFE', canHide: true },
  { id: 'throwBtn', label: 'Throw Grenade', shortLabel: 'THROW', canHide: true },
  { id: 'cycleThrow', label: 'Cycle Throwable', shortLabel: 'CYC', canHide: true },
  { id: 'zoom', label: 'Scope Zoom Step', shortLabel: 'ZOOM', canHide: true },
  { id: 'leanLeft', label: 'Tactical Peek Left', shortLabel: 'PEEK L', canHide: true },
  { id: 'leanRight', label: 'Tactical Peek Right', shortLabel: 'PEEK R', canHide: true },
  { id: 'hudDock', label: 'Weapons, Gadgets & HP Bar', shortLabel: 'HUD DOCK' },
];

export const TOUCH_LAYOUT_PRESETS: Record<
  TouchLayoutPresetId,
  { name: string; description: string; layout: TouchLayoutConfig }
> = {
  two_thumb: {
    name: '2-Thumb Tactical',
    description: 'Balanced default layout for two-thumb Android landscape play.',
    layout: {
      joystick: { x: 11, y: 76, scale: 1.0, opacity: 0.92 },
      fireLeft: { x: 6, y: 49, scale: 1.0, opacity: 0.9, hidden: false },
      fireRight: { x: 92, y: 81, scale: 1.0, opacity: 0.96 },
      ads: { x: 87, y: 61, scale: 1.0, opacity: 0.92 },
      jump: { x: 95, y: 61, scale: 1.0, opacity: 0.92 },
      reload: { x: 83, y: 86, scale: 1.0, opacity: 0.92 },
      crouch: { x: 76, y: 87, scale: 1.0, opacity: 0.92 },
      melee: { x: 69, y: 87, scale: 1.0, opacity: 0.9, hidden: false },
      throwBtn: { x: 76, y: 73, scale: 1.0, opacity: 0.9, hidden: false },
      cycleThrow: { x: 69, y: 73, scale: 1.0, opacity: 0.88, hidden: false },
      zoom: { x: 78, y: 58, scale: 1.0, opacity: 0.92, hidden: false },
      leanLeft: { x: 15, y: 49, scale: 0.92, opacity: 0.86, hidden: false },
      leanRight: { x: 22, y: 49, scale: 0.92, opacity: 0.86, hidden: false },
      hudDock: { x: 47, y: 86, scale: 1.0, opacity: 0.95 },
    },
  },
  four_finger_claw: {
    name: '4-Finger Claw',
    description:
      'Top-corner fire & ADS triggers for index fingers; right thumb focuses on aim & movement.',
    layout: {
      joystick: { x: 12, y: 76, scale: 1.0, opacity: 0.9 },
      fireLeft: { x: 11, y: 41, scale: 1.2, opacity: 0.95, hidden: false },
      fireRight: { x: 92, y: 82, scale: 0.85, opacity: 0.82 },
      ads: { x: 90, y: 33, scale: 1.2, opacity: 0.95 },
      jump: { x: 93, y: 56, scale: 1.05, opacity: 0.92 },
      crouch: { x: 85, y: 66, scale: 1.05, opacity: 0.92 },
      reload: { x: 82, y: 85, scale: 1.0, opacity: 0.92 },
      melee: { x: 74, y: 85, scale: 0.95, opacity: 0.88, hidden: false },
      throwBtn: { x: 76, y: 66, scale: 0.95, opacity: 0.9, hidden: false },
      cycleThrow: { x: 69, y: 66, scale: 0.9, opacity: 0.85, hidden: false },
      zoom: { x: 80, y: 33, scale: 1.0, opacity: 0.92, hidden: false },
      leanLeft: { x: 22, y: 39, scale: 0.95, opacity: 0.88, hidden: false },
      leanRight: { x: 29, y: 39, scale: 0.95, opacity: 0.88, hidden: false },
      hudDock: { x: 47, y: 86, scale: 0.95, opacity: 0.94 },
    },
  },
  left_handed: {
    name: 'Left-Handed Mirror',
    description:
      'Mirrors joystick to bottom-right and primary fire & action cluster to bottom-left.',
    layout: {
      joystick: { x: 89, y: 76, scale: 1.0, opacity: 0.92 },
      fireLeft: { x: 94, y: 49, scale: 1.0, opacity: 0.9, hidden: false },
      fireRight: { x: 8, y: 81, scale: 1.0, opacity: 0.96 },
      ads: { x: 13, y: 61, scale: 1.0, opacity: 0.92 },
      jump: { x: 5, y: 61, scale: 1.0, opacity: 0.92 },
      reload: { x: 17, y: 86, scale: 1.0, opacity: 0.92 },
      crouch: { x: 24, y: 87, scale: 1.0, opacity: 0.92 },
      melee: { x: 31, y: 87, scale: 1.0, opacity: 0.9, hidden: false },
      throwBtn: { x: 24, y: 73, scale: 1.0, opacity: 0.9, hidden: false },
      cycleThrow: { x: 31, y: 73, scale: 1.0, opacity: 0.88, hidden: false },
      zoom: { x: 22, y: 58, scale: 1.0, opacity: 0.92, hidden: false },
      leanLeft: { x: 78, y: 49, scale: 0.92, opacity: 0.86, hidden: false },
      leanRight: { x: 85, y: 49, scale: 0.92, opacity: 0.86, hidden: false },
      hudDock: { x: 53, y: 86, scale: 1.0, opacity: 0.95 },
    },
  },
};

export function createDefaultTouchLayout(): TouchLayoutConfig {
  return cloneTouchLayout(TOUCH_LAYOUT_PRESETS.two_thumb.layout);
}

export function cloneTouchLayout(layout: TouchLayoutConfig): TouchLayoutConfig {
  const out = {} as TouchLayoutConfig;
  for (const meta of TOUCH_CONTROL_META) {
    out[meta.id] = { ...layout[meta.id] };
  }
  return out;
}

export function applyTouchLayoutPreset(presetId: TouchLayoutPresetId): TouchLayoutConfig {
  const preset = TOUCH_LAYOUT_PRESETS[presetId] ?? TOUCH_LAYOUT_PRESETS.two_thumb;
  return cloneTouchLayout(preset.layout);
}

export function clampTouchPlacement(
  raw: Partial<TouchControlPlacement> | undefined,
  fallback: TouchControlPlacement,
  canHide = false,
): TouchControlPlacement {
  const x = typeof raw?.x === 'number' && Number.isFinite(raw.x) ? raw.x : fallback.x;
  const y = typeof raw?.y === 'number' && Number.isFinite(raw.y) ? raw.y : fallback.y;
  const scale =
    typeof raw?.scale === 'number' && Number.isFinite(raw.scale) ? raw.scale : fallback.scale;
  const opacity =
    typeof raw?.opacity === 'number' && Number.isFinite(raw.opacity)
      ? raw.opacity
      : fallback.opacity;
  const hidden =
    canHide && typeof raw?.hidden === 'boolean' ? raw.hidden : Boolean(fallback.hidden);

  return {
    x: Math.round(clamp(x, 4, 96) * 10) / 10,
    y: Math.round(clamp(y, 10, 94) * 10) / 10,
    scale: Math.round(clamp(scale, 0.65, 1.6) * 100) / 100,
    opacity: Math.round(clamp(opacity, 0.25, 1.0) * 100) / 100,
    hidden,
  };
}

export function sanitizeTouchLayout(
  raw: Partial<Record<TouchControlId, Partial<TouchControlPlacement>>> | null | undefined,
): TouchLayoutConfig {
  const defaults = createDefaultTouchLayout();
  const clean = {} as TouchLayoutConfig;
  for (const meta of TOUCH_CONTROL_META) {
    clean[meta.id] = clampTouchPlacement(raw?.[meta.id], defaults[meta.id], Boolean(meta.canHide));
  }
  return clean;
}

export function snapPercent(value: number, gridStep = 2): number {
  if (gridStep <= 0) return value;
  return Math.round(value / gridStep) * gridStep;
}

const TOUCH_LAYOUT_STORAGE_KEY = 'bastion_touch_layout_v1';

export function loadTouchLayout(): TouchLayoutConfig {
  try {
    const raw = localStorage.getItem(TOUCH_LAYOUT_STORAGE_KEY);
    if (!raw) return createDefaultTouchLayout();
    const parsed = JSON.parse(raw) as Partial<
      Record<TouchControlId, Partial<TouchControlPlacement>>
    >;
    return sanitizeTouchLayout(parsed);
  } catch {
    return createDefaultTouchLayout();
  }
}

export function saveTouchLayout(layout: TouchLayoutConfig): TouchLayoutConfig {
  const clean = sanitizeTouchLayout(layout);
  try {
    localStorage.setItem(TOUCH_LAYOUT_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}
