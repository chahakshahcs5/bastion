import { useEffect, useRef, useState } from 'react';
import {
  type GamepadDeviceSummary,
  isGamepadCaptureActive,
  normalizeGamepad,
  scanGamepads,
} from './GamepadManager';

export interface GamepadNavOptions {
  /** True when any menu, title screen, modal, or settings screen is open (i.e. NOT active FPS gameplay). */
  enabled: boolean;
  /** Invoked when pressing B (Cancel/Back) on controller. */
  onBack?: () => void;
  /** Invoked when pressing Start on Title or Pause screen. */
  onStart?: () => void;
  /** Optional quick shortcut on Title screen (Y button). */
  onQuickArmory?: () => void;
  /** Optional quick shortcut on Title screen (X button). */
  onQuickCareer?: () => void;
}

export interface GamepadConnectionInfo {
  connected: boolean;
  name: string;
  mapping: string;
  permissionBlocked: boolean;
  deviceCount: number;
  devices: GamepadDeviceSummary[];
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex="0"]';

/**
 * Scope containers (such as TitleScreen's overlay wrapper) intentionally use pointer-events: none
 * so clicks pass through to the 3D canvas while interactive children set pointer-events: auto.
 * Therefore scope visibility MUST NOT reject pointer-events: none.
 */
function isScopeVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2;
}

function isFocusableVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2;
}

function getActiveScope(): HTMLElement {
  const scopes = Array.from(
    document.querySelectorAll<HTMLElement>('[data-gamepad-scope="true"]'),
  ).filter(isScopeVisible);
  if (scopes.length === 0) return document.body;

  // Prefer the scope with the highest computed z-index (topmost modal), breaking ties by DOM order (later wins).
  let best = scopes[scopes.length - 1];
  let bestZ = -Infinity;
  for (const s of scopes) {
    const zRaw = Number.parseInt(window.getComputedStyle(s).zIndex || '0', 10);
    const z = Number.isNaN(zRaw) ? 0 : zRaw;
    if (z >= bestZ) {
      bestZ = z;
      best = s;
    }
  }
  return best;
}

function getFocusableElements(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusableVisible,
  );
}

function pickInitialFocusTarget(scope: HTMLElement, focusables: HTMLElement[]): HTMLElement | null {
  if (focusables.length === 0) return null;
  const preferred = scope.querySelector<HTMLElement>(
    '[data-gamepad-default="true"], [data-start="true"]',
  );
  if (preferred && focusables.includes(preferred)) {
    return preferred;
  }
  return focusables[0];
}

function markGamepadFocus(el: HTMLElement | null): void {
  const prev = document.querySelectorAll<HTMLElement>('[data-gamepad-focused="true"]');
  prev.forEach((n) => {
    if (n !== el) n.removeAttribute('data-gamepad-focused');
  });
  if (el) {
    el.setAttribute('data-gamepad-focused', 'true');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

function findSpatialNext(
  current: HTMLElement,
  candidates: HTMLElement[],
  dirX: number,
  dirY: number,
): HTMLElement | null {
  if (candidates.length === 0) return null;
  const cRect = current.getBoundingClientRect();
  const cx = cRect.left + cRect.width * 0.5;
  const cy = cRect.top + cRect.height * 0.5;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width * 0.5;
    const ey = r.top + r.height * 0.5;
    const dx = ex - cx;
    const dy = ey - cy;

    // Must lie along the requested cardinal direction
    const primary = dx * dirX + dy * dirY;
    if (primary <= 4) continue;

    const perp = Math.abs(dx * dirY - dy * dirX);
    // Weight perpendicular drift so rows/columns feel crisp and predictable
    const score = primary + perp * 2.35;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (best) return best;

  // Fallback: linear step in DOM order if nothing strictly ahead in that direction
  const idx = candidates.indexOf(current);
  if (idx === -1) return candidates[0];
  const step = dirX > 0 || dirY > 0 ? 1 : -1;
  return candidates[(idx + step + candidates.length) % candidates.length];
}

function stepRangeInput(input: HTMLInputElement, deltaSign: number): void {
  const min = Number.parseFloat(input.min || '0');
  const max = Number.parseFloat(input.max || '100');
  const rawStep = Number.parseFloat(input.step || '0');
  const step = rawStep > 0 ? rawStep : (max - min) / 20;
  const current = Number.parseFloat(input.value || String(min));
  const next = Math.max(min, Math.min(max, Number((current + step * deltaSign).toFixed(4))));

  // Trigger React's synthetic onChange via native prototype value setter
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  if (nativeSetter) {
    nativeSetter.call(input, String(next));
  } else {
    input.value = String(next);
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findScrollableContainer(scope: HTMLElement): HTMLElement | null {
  if (scope.scrollHeight > scope.clientHeight + 20) return scope;
  const candidates = scope.querySelectorAll<HTMLElement>('*');
  let best: HTMLElement | null = null;
  let bestOverflow = 20;
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    const overflow = el.scrollHeight - el.clientHeight;
    if (overflow > bestOverflow) {
      const style = window.getComputedStyle(el);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        bestOverflow = overflow;
        best = el;
      }
    }
  }
  return best;
}

/**
 * Full-game controller UI navigation hook.
 * Allows navigating EVERY menu, modal, store, mission configurator, career screen,
 * and settings slider exclusively with standard or non-standard gamepads.
 */
export function useGamepadNavigation(options: GamepadNavOptions): GamepadConnectionInfo {
  const [info, setInfo] = useState<GamepadConnectionInfo>({
    connected: false,
    name: '',
    mapping: '',
    permissionBlocked: false,
    deviceCount: 0,
    devices: [],
  });

  const infoSigRef = useRef('');
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const focusedRef = useRef<HTMLElement | null>(null);
  const prevScopeRef = useRef<HTMLElement | null>(null);
  const prevEnabledRef = useRef<boolean>(options.enabled);
  const enableGraceUntilRef = useRef<number>(0);
  const prevButtonsRef = useRef<boolean[]>(new Array(18).fill(false));
  const repeatTimerRef = useRef<{ dirKey: string; nextAt: number }>({ dirKey: '', nextAt: 0 });
  const lastFrameTimeRef = useRef<number>(0);

  useEffect(() => {
    const syncFromScan = () => {
      const scan = scanGamepads();
      const active = scan.activePad;
      const sig = `${Boolean(active)}|${active?.index ?? -1}|${active?.id ?? ''}|${active?.mapping ?? ''}|${scan.permissionBlocked}|${scan.devices.map((d) => `${d.index}:${d.isSelected}`).join(',')}`;
      if (sig !== infoSigRef.current) {
        infoSigRef.current = sig;
        setInfo({
          connected: Boolean(active),
          name: active?.id ?? '',
          mapping: active ? active.mapping || 'non-standard' : '',
          permissionBlocked: scan.permissionBlocked,
          deviceCount: scan.devices.length,
          devices: scan.devices,
        });
      }
      return scan;
    };

    let rafId = 0;
    let idleTimer = 0;
    let running = true;

    const scheduleNext = (hasPad: boolean, menuEnabled: boolean) => {
      if (!running) return;
      if (hasPad && menuEnabled) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        // When no controller is connected (or during active gameplay), poll gently instead of burning 60Hz RAF
        idleTimer = window.setTimeout(
          () => {
            idleTimer = 0;
            tick(performance.now());
          },
          hasPad ? 220 : 850,
        );
      }
    };

    const wakeLoop = () => {
      if (!running) return;
      const scan = syncFromScan();
      if (scan.activePad && idleTimer) {
        window.clearTimeout(idleTimer);
        idleTimer = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onWake = () => {
      wakeLoop();
    };
    window.addEventListener('gamepadconnected', onWake);
    window.addEventListener('gamepaddisconnected', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pointerdown', onWake, { passive: true });
    window.addEventListener('keydown', onWake, { passive: true });
    syncFromScan();

    // Clear controller focus ring if mouse clicks
    const onMouseDown = () => {
      document
        .querySelectorAll<HTMLElement>('[data-gamepad-focused="true"]')
        .forEach((el) => el.removeAttribute('data-gamepad-focused'));
    };
    window.addEventListener('mousedown', onMouseDown);

    const tick = (now: number) => {
      if (!running) return;
      const dtSec =
        lastFrameTimeRef.current > 0
          ? Math.min(0.05, (now - lastFrameTimeRef.current) / 1000)
          : 0.016;
      lastFrameTimeRef.current = now;

      const scan = syncFromScan();
      const pad = scan.activePad;
      const opts = optionsRef.current;

      if (!pad) {
        prevButtonsRef.current.fill(false);
        scheduleNext(false, opts.enabled);
        return;
      }

      scheduleNext(true, opts.enabled);

      const norm = normalizeGamepad(pad);
      const btn = (i: number): boolean => Boolean(norm.buttons[i]);
      const just = (i: number): boolean => btn(i) && !prevButtonsRef.current[i];

      // Detect transition from gameplay -> menu and apply 180ms grace guard
      // so pressing Pause/Armory in gameplay never immediately triggers Start/B in the menu.
      if (opts.enabled && !prevEnabledRef.current) {
        enableGraceUntilRef.current = now + 180;
        for (let i = 0; i < prevButtonsRef.current.length; i++) {
          prevButtonsRef.current[i] = btn(i);
        }
      }
      prevEnabledRef.current = opts.enabled;

      if (!opts.enabled) {
        for (let i = 0; i < prevButtonsRef.current.length; i++) {
          prevButtonsRef.current[i] = btn(i);
        }
        return;
      }

      if (now < enableGraceUntilRef.current || isGamepadCaptureActive()) {
        for (let i = 0; i < prevButtonsRef.current.length; i++) {
          prevButtonsRef.current[i] = btn(i);
        }
        return;
      }

      const scope = getActiveScope();
      const focusables = getFocusableElements(scope);

      // Auto-focus primary control cleanly whenever modal/scope switches while gamepad is active
      if (scope !== prevScopeRef.current) {
        prevScopeRef.current = scope;
        const initial = pickInitialFocusTarget(scope, focusables);
        if (initial) {
          focusedRef.current = initial;
          markGamepadFocus(initial);
        }
      }

      // Keep focused element inside current active scope
      if (
        !focusedRef.current ||
        !scope.contains(focusedRef.current) ||
        !isFocusableVisible(focusedRef.current)
      ) {
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl && scope.contains(activeEl) && focusables.includes(activeEl)) {
          focusedRef.current = activeEl;
        } else {
          focusedRef.current = pickInitialFocusTarget(scope, focusables);
        }
      }

      // Right Stick vertical scrolling for Store / Mission Setup / Settings lists (baseline-safe)
      if (Math.abs(norm.rightY) > 0.25) {
        const scroller = findScrollableContainer(scope);
        if (scroller) {
          scroller.scrollTop += norm.rightY * 540 * dtSec;
        }
      }

      // Directional input (D-Pad, POV Hat, OR Left Stick)
      let dirX = 0;
      let dirY = 0;
      if (norm.dpad.left || norm.leftX < -0.5) dirX = -1;
      else if (norm.dpad.right || norm.leftX > 0.5) dirX = 1;
      if (norm.dpad.up || norm.leftY < -0.5) dirY = -1;
      else if (norm.dpad.down || norm.leftY > 0.5) dirY = 1;

      const dirKey = `${dirX},${dirY}`;
      if (dirX !== 0 || dirY !== 0) {
        const shouldFire =
          repeatTimerRef.current.dirKey !== dirKey || now >= repeatTimerRef.current.nextAt;
        if (shouldFire) {
          const isInitial = repeatTimerRef.current.dirKey !== dirKey;
          repeatTimerRef.current = {
            dirKey,
            nextAt: now + (isInitial ? 260 : 115),
          };

          const cur = focusedRef.current;
          // If focused on a range slider, Left/Right adjusts its value instead of moving focus
          if (
            cur &&
            cur.tagName === 'INPUT' &&
            (cur as HTMLInputElement).type === 'range' &&
            dirX !== 0 &&
            dirY === 0
          ) {
            stepRangeInput(cur as HTMLInputElement, dirX);
            markGamepadFocus(cur);
          } else if (cur) {
            const next = findSpatialNext(cur, focusables, dirX, dirY);
            if (next) {
              focusedRef.current = next;
              markGamepadFocus(next);
            }
          } else {
            const initial = pickInitialFocusTarget(scope, focusables);
            if (initial) {
              focusedRef.current = initial;
              markGamepadFocus(initial);
            }
          }
        }
      } else {
        repeatTimerRef.current.dirKey = '';
      }

      // A button (0): Activate / click focused element
      if (just(0)) {
        const target = focusedRef.current ?? pickInitialFocusTarget(scope, focusables);
        if (target) {
          focusedRef.current = target;
          markGamepadFocus(target);
          target.click();
        }
      }

      // B button (1): Back / Close modal
      if (just(1)) {
        opts.onBack?.();
      }

      // LB (4) / RB (5): Switch modal tabs ([data-gamepad-tab="true"])
      if (just(4) || just(5)) {
        const tabs = Array.from(
          scope.querySelectorAll<HTMLElement>('[data-gamepad-tab="true"]'),
        ).filter(isFocusableVisible);
        if (tabs.length > 1) {
          const activeIdx = tabs.findIndex(
            (t) =>
              t.getAttribute('aria-selected') === 'true' ||
              t.getAttribute('data-active') === 'true',
          );
          const delta = just(5) ? 1 : -1;
          const nextIdx = activeIdx === -1 ? 0 : (activeIdx + delta + tabs.length) % tabs.length;
          tabs[nextIdx].click();
          focusedRef.current = tabs[nextIdx];
          markGamepadFocus(tabs[nextIdx]);
        }
      }

      // Start (9): Primary start / resume
      if (just(9)) {
        opts.onStart?.();
      }

      // Y (3) & X (2): Quick actions when provided (e.g. Title Screen)
      if (just(3) && opts.onQuickArmory) {
        opts.onQuickArmory();
      }
      if (just(2) && opts.onQuickCareer) {
        opts.onQuickCareer();
      }

      for (let i = 0; i < prevButtonsRef.current.length; i++) {
        prevButtonsRef.current[i] = btn(i);
      }
    };

    tick(performance.now());

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (idleTimer) window.clearTimeout(idleTimer);
      window.removeEventListener('gamepadconnected', onWake);
      window.removeEventListener('gamepaddisconnected', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pointerdown', onWake);
      window.removeEventListener('keydown', onWake);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  return info;
}
