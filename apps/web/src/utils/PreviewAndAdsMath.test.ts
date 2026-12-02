import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAdsViewmodelPose,
  computeEffectiveAdsZoom,
  computeStorePreviewCameraDistance,
  isFullOpticalScope,
} from './PreviewAndAdsMath';

test('isFullOpticalScope matches hybrid step 0 to reflex ADS and step > 0 to full optical scope', () => {
  assert.equal(isFullOpticalScope('iron', 0), false);
  assert.equal(isFullOpticalScope('reddot', 0), false);
  assert.equal(isFullOpticalScope('holo', 0), false);
  assert.equal(isFullOpticalScope('hybrid', 0), false);
  assert.equal(isFullOpticalScope('hybrid', 1), true);
  assert.equal(isFullOpticalScope('acog', 0), true);
  assert.equal(isFullOpticalScope('dmr', 0), true);
  assert.equal(isFullOpticalScope('sniper', 0), true);
  assert.equal(isFullOpticalScope('thermal', 0), true);
});

test('non-scope ADS viewmodel top remains safely below camera optical center line', () => {
  // Rifle with holo/reddot optic GLB (~+0.125 top offset) must stay well below y = 0
  const rifleHolo = computeAdsViewmodelPose('assault', 'holo', 0);
  assert.ok(
    rifleHolo.y + 0.125 < -0.09,
    `Expected holo rifle top below -0.09, got ${rifleHolo.y + 0.125}`,
  );
  assert.ok(rifleHolo.z <= -0.45, 'Rifle should sit forward enough to avoid FOV blowup');

  // Iron-sight shotgun (~+0.10 top offset) must stay cleanly below y = 0
  const shotgunIron = computeAdsViewmodelPose('shotgun', 'iron', 0);
  assert.ok(
    shotgunIron.y + 0.1 < -0.09,
    `Expected iron shotgun top below -0.09, got ${shotgunIron.y + 0.1}`,
  );

  // Pistol (~+0.08 top offset) must stay cleanly below y = 0
  const pistolIron = computeAdsViewmodelPose('pistol', 'iron', 0);
  assert.ok(
    pistolIron.y + 0.08 < -0.09,
    `Expected pistol top below -0.09, got ${pistolIron.y + 0.08}`,
  );
});

test('computeEffectiveAdsZoom guarantees noticeable zoom even without scope while preserving sniper zoom', () => {
  assert.equal(computeEffectiveAdsZoom(1.15), 1.28);
  assert.equal(computeEffectiveAdsZoom(1.22), 1.28);
  assert.equal(computeEffectiveAdsZoom(1.35), 1.35);
  assert.equal(computeEffectiveAdsZoom(6.0), 6.0);
});

test('computeStorePreviewCameraDistance pulls back on narrow mobile viewports and responds to pinch zoom', () => {
  const desktopWeaponDist = computeStorePreviewCameraDistance(1.02, 'weapon', 4.5, 1.0);
  const mobileWeaponDist = computeStorePreviewCameraDistance(1.02, 'weapon', 1.6, 1.0);
  assert.equal(desktopWeaponDist, 1.02);
  assert.ok(
    mobileWeaponDist > desktopWeaponDist * 1.4,
    `Expected mobile portrait pullback (>1.4x desktop), got ${mobileWeaponDist} vs ${desktopWeaponDist}`,
  );

  // Zooming in (userZoomScale = 1.4) brings camera closer
  const zoomedIn = computeStorePreviewCameraDistance(1.02, 'weapon', 1.6, 1.4);
  assert.ok(zoomedIn < mobileWeaponDist);
});
