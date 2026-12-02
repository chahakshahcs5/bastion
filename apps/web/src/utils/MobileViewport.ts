import { useCallback, useEffect, useState } from 'react';

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

interface OrientationLockable {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'any') => Promise<void>;
  unlock?: () => void;
}

interface FullscreenDoc extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenEl extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

/**
 * Detects whether the current device supports touch input or coarse pointer (Android/iOS phones & tablets).
 */
export function detectTouchCapableDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;
  return coarse || hasTouch;
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDoc;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/**
 * Requests browser fullscreen and attempts to lock screen orientation to landscape (supported on Android Chrome/Edge/Firefox).
 */
export async function requestGameFullscreenAndLandscape(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const rootEl = document.documentElement as FullscreenEl;
  let entered = isFullscreenActive();

  if (!entered) {
    try {
      if (typeof rootEl.requestFullscreen === 'function') {
        await rootEl.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        entered = true;
      } else if (typeof rootEl.webkitRequestFullscreen === 'function') {
        await rootEl.webkitRequestFullscreen();
        entered = true;
      }
    } catch {
      // Ignore fullscreen rejection if user gesture is missing or iframe blocks fullscreen
    }
  }

  try {
    const orient = screen.orientation as OrientationLockable | undefined;
    if (orient && typeof orient.lock === 'function') {
      await orient.lock('landscape');
    }
  } catch {
    // Some browsers/desktops disallow orientation lock — fail silently
  }

  return entered;
}

export async function exitGameFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDoc;
  try {
    const orient = screen.orientation as OrientationLockable | undefined;
    orient?.unlock?.();
  } catch {
    // Ignore
  }
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore
  }
}

export interface MobileViewportState {
  isTouchCapable: boolean;
  isFullscreen: boolean;
  isPortrait: boolean;
  isCompactHeight: boolean;
  viewportWidth: number;
  viewportHeight: number;
  toggleFullscreen: () => Promise<void>;
  enterFullscreenLandscape: () => Promise<boolean>;
}

/**
 * Tracks mobile touch capability, portrait/landscape orientation, compact landscape heights
 * (e.g. 844x390 Android phones), and exposes safe Fullscreen + Landscape Lock controls.
 */
export function useMobileViewport(): MobileViewportState {
  const [state, setState] = useState(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    return {
      isTouchCapable: detectTouchCapableDevice(),
      isFullscreen: isFullscreenActive(),
      isPortrait: h > w,
      isCompactHeight: h <= 540,
      viewportWidth: w,
      viewportHeight: h,
    };
  });

  useEffect(() => {
    const sync = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setState({
        isTouchCapable: detectTouchCapableDevice(),
        isFullscreen: isFullscreenActive(),
        isPortrait: h > w,
        isCompactHeight: h <= 540,
        viewportWidth: w,
        viewportHeight: h,
      });
    };

    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync as EventListener);
    screen.orientation?.addEventListener?.('change', sync);

    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync as EventListener);
      screen.orientation?.removeEventListener?.('change', sync);
    };
  }, []);

  const enterFullscreenLandscape = useCallback(async () => {
    const ok = await requestGameFullscreenAndLandscape();
    setState((prev) => ({ ...prev, isFullscreen: isFullscreenActive() }));
    return ok;
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (isFullscreenActive()) {
      await exitGameFullscreen();
    } else {
      await requestGameFullscreenAndLandscape();
    }
    setState((prev) => ({ ...prev, isFullscreen: isFullscreenActive() }));
  }, []);

  return {
    ...state,
    toggleFullscreen,
    enterFullscreenLandscape,
  };
}

/**
 * Keeps the Android/mobile screen awake during active matches via Screen Wake Lock API,
 * cleanly re-acquiring on tab visibility return and releasing when paused or unmounted.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined') return;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') return;

    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        // Ignore wake lock rejection on unsupported or battery-saver devices
      }
    };

    void acquire();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && (!sentinel || sentinel.released)) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [active]);
}
