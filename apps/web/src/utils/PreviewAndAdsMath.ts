import type { ScopeType, WeaponCategory } from '../types/game';

export interface AdsViewmodelPose {
  x: number;
  y: number;
  z: number;
  pitch: number;
  roll: number;
}

/**
 * Determines whether aiming down sights transitions into a full-screen optical
 * scope reticle (hiding the 3D weapon viewmodel at full ADS).
 * Hybrid optics use clean reflex/holo ADS at step 0 and full scope overlay at step > 0.
 */
export function isFullOpticalScope(scopeType: ScopeType, activeZoomIndex: number): boolean {
  return (
    scopeType === 'acog' ||
    scopeType === 'dmr' ||
    scopeType === 'sniper' ||
    scopeType === 'thermal' ||
    (scopeType === 'hybrid' && activeZoomIndex > 0)
  );
}

/**
 * Computes the target ADS viewmodel pose so that:
 * - Non-scope weapons (iron, reddot, holo, hybrid step 0) tuck smoothly into a
 *   clean low-profile tactical shouldered stance BELOW the optical center line,
 *   ensuring the weapon receiver and top optic GLB NEVER block the crosshair or target.
 * - Full-scope weapons center smoothly into the optical housing before fading to
 *   the full-screen ScopeOverlay at adsFactor > 0.72.
 */
export function computeAdsViewmodelPose(
  category: WeaponCategory,
  scopeType: ScopeType,
  activeZoomIndex: number,
): AdsViewmodelPose {
  const fullScope = isFullOpticalScope(scopeType, activeZoomIndex);
  if (fullScope) {
    return {
      x: 0.0,
      y: -0.155,
      z: -0.37,
      pitch: 0,
      roll: 0,
    };
  }

  if (category === 'pistol') {
    return {
      x: 0.055,
      y: -0.185,
      z: -0.44,
      pitch: -0.02,
      roll: -0.045,
    };
  }

  // Non-scope long guns: keep top of receiver + small reflex/holo GLB cleanly below center screen
  const hasTopOpticGlb =
    scopeType === 'reddot' || scopeType === 'holo' || scopeType === 'hybrid';
  return {
    x: 0.088,
    y: hasTopOpticGlb ? -0.242 : -0.215,
    z: category === 'lmg' || category === 'sniper' ? -0.52 : -0.49,
    pitch: -0.025,
    roll: -0.06,
  };
}

/**
 * Ensures every weapon—including iron-sight shotguns, pistols, and SMGs—delivers
 * a crisp, genuinely helpful ADS zoom magnification while leaving higher-power
 * sniper/DMR/ACOG zoom levels untouched.
 */
export function computeEffectiveAdsZoom(rawZoomMult: number): number {
  return Math.max(1.28, rawZoomMult);
}

/**
 * Adjusts Store 3D Showroom camera distance for narrow mobile portrait viewports
 * and user pinch/button zoom so long rifles, attachments, throwables, and full-body
 * operators never clip off the left/right edges on phones.
 */
export function computeStorePreviewCameraDistance(
  baseDist: number,
  mode: 'weapon' | 'attachment' | 'throwable' | 'operator',
  aspect: number,
  userZoomScale: number,
): number {
  const safeAspect = Math.max(0.75, aspect);
  const clampedZoom = Math.max(0.62, Math.min(1.65, userZoomScale));
  const isHorizontalSubject = mode === 'weapon' || mode === 'attachment';
  const refAspect = isHorizontalSubject ? 2.55 : 1.75;
  const maxPullback = isHorizontalSubject ? 1.72 : 1.32;
  const aspectMultiplier =
    safeAspect < refAspect
      ? Math.min(maxPullback, refAspect / safeAspect)
      : 1.0;
  return (baseDist * aspectMultiplier) / clampedZoom;
}
