import type { HudSnapshot, ScorestreakId } from '../types/game';
import { isFullOpticalScope } from '../utils/PreviewAndAdsMath';
import type { TouchLayoutConfig } from '../utils/TouchLayoutStore';
import type { RadarFootprint } from '../world/WorldBuilder';
import { HudBottomControls } from './hud/HudBottomControls';
import { HudCenterReticle } from './hud/HudCenterReticle';
import { HudScreenOverlays } from './hud/HudScreenOverlays';
import { HudTopBanners } from './hud/HudTopBanners';
import { HudTopLeftStatus } from './hud/HudTopLeftStatus';
import { RadarHud } from './RadarHud';
import { ScopeOverlay } from './ScopeOverlay';

interface HudOverlayProps {
  hud: HudSnapshot;
  radarFootprints: RadarFootprint[];
  muted: boolean;
  showDebugFps: boolean;
  touchActive: boolean;
  touchLayout: TouchLayoutConfig;
  isCompactHeight: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onSelectWeaponSlot: (slotIndex: number) => void;
  onUseGadget: (gadgetIndex: number) => void;
  onTriggerAbility: () => void;
  onTriggerArmorPlate: () => void;
  onTriggerGrapple: () => void;
  onToggleFpvDrone: () => void;
  onTriggerPing: () => void;
  onCycleSquadOrder: () => void;
  onTriggerScorestreak: (id: ScorestreakId) => void;
  onSkipKillcam: () => void;
  onToggleCameraMode: () => void;
  onToggleNightVision: () => void;
  onToggleFlashlight: () => void;
  onToggleAltFire?: () => void;
  onDeployAWall?: () => void;
  onPlantBreach?: () => void;
  onOpenStore: () => void;
  onToggleMute: () => void;
  onToggleDebug: () => void;
  onPause: () => void;
}

export function HudOverlay(props: HudOverlayProps) {
  const { hud, radarFootprints, touchActive, isCompactHeight } = props;
  const compactHud = touchActive || isCompactHeight;

  const isOpticalScopeActive =
    isFullOpticalScope(hud.scopeType, hud.activeZoomIndex) && hud.adsFactor > 0.72;
  const isReflexAdsActive = !isOpticalScopeActive && hud.adsFactor > 0.25;
  const reflexAdsAlpha = isReflexAdsActive
    ? Math.min(1, (hud.adsFactor - 0.25) / 0.55)
    : 0;

  const stanceLabel = hud.isDowned
    ? 'DOWNED'
    : hud.jetpack?.wallRunning
      ? 'WALL-RUN'
      : hud.jetpack?.active
        ? 'JETPACK'
        : hud.grapple?.active
          ? 'GRAPPLE'
          : hud.isVaulting
            ? 'VAULT'
            : hud.isZiplining
              ? 'ZIPLINE'
              : hud.isSliding
                ? 'SLIDE'
                : hud.isInspecting
                  ? 'INSPECT'
                  : hud.isCrouching
                    ? 'CROUCH'
                    : hud.isSprinting
                      ? 'SPRINT'
                      : 'READY';

  return (
    <>
      <ScopeOverlay
        scopeType={hud.scopeType}
        adsFactor={hud.adsFactor}
        zoomFovMult={hud.zoomFovMult}
        zoomLevels={hud.zoomLevels}
        activeZoomIndex={hud.activeZoomIndex}
        scopeRangeMeters={hud.scopeRangeMeters}
        gamepadConnected={hud.gamepadConnected}
      />

      <div
        className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
        data-testid="hud-overlay"
      >
        <HudScreenOverlays
          hud={hud}
          onToggleFpvDrone={props.onToggleFpvDrone}
          onSkipKillcam={props.onSkipKillcam}
        />

        <RadarHud
          playerYaw={hud.playerYaw}
          playerPos={hud.playerPos}
          radarBlips={hud.radarBlips}
          radarFootprints={radarFootprints}
          uavActiveSec={hud.uavActiveSec}
          objectiveBearingRad={hud.objective.objectiveBearingRad}
          stormZone={hud.stormZone}
          dayCycle={hud.dayCycle}
          compact={compactHud}
        />

        <HudCenterReticle
          hud={hud}
          isOpticalScopeActive={isOpticalScopeActive}
          isReflexAdsActive={isReflexAdsActive}
          reflexAdsAlpha={reflexAdsAlpha}
        />

        <HudTopLeftStatus
          hud={hud}
          compactHud={compactHud}
          onCycleSquadOrder={props.onCycleSquadOrder}
        />

        <HudTopBanners
          hud={hud}
          muted={props.muted}
          showDebugFps={props.showDebugFps}
          touchActive={touchActive}
          compactHud={compactHud}
          isFullscreen={props.isFullscreen}
          onToggleFullscreen={props.onToggleFullscreen}
          onToggleCameraMode={props.onToggleCameraMode}
          onToggleNightVision={props.onToggleNightVision}
          onToggleFlashlight={props.onToggleFlashlight}
          onOpenStore={props.onOpenStore}
          onToggleMute={props.onToggleMute}
          onToggleDebug={props.onToggleDebug}
          onPause={props.onPause}
        />

        <HudBottomControls
          hud={hud}
          touchActive={touchActive}
          touchLayout={props.touchLayout}
          stanceLabel={stanceLabel}
          onSelectWeaponSlot={props.onSelectWeaponSlot}
          onUseGadget={props.onUseGadget}
          onTriggerAbility={props.onTriggerAbility}
          onTriggerArmorPlate={props.onTriggerArmorPlate}
          onTriggerGrapple={props.onTriggerGrapple}
          onToggleFpvDrone={props.onToggleFpvDrone}
          onTriggerPing={props.onTriggerPing}
          onTriggerScorestreak={props.onTriggerScorestreak}
          onToggleAltFire={props.onToggleAltFire}
          onDeployAWall={props.onDeployAWall}
          onPlantBreach={props.onPlantBreach}
        />
      </div>
    </>
  );
}
