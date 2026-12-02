import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Flame,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShoppingCart,
  Swords,
  ZoomIn,
} from 'lucide-react';
import { getThrowableById } from '../data/ThrowablesCatalog';
import type { InputManager } from '../input/InputManager';
import type { HudSnapshot } from '../types/game';
import type { TouchLayoutConfig } from '../utils/TouchLayoutStore';

interface TouchControlsOverlayProps {
  input: InputManager | null;
  hud: HudSnapshot;
  layout: TouchLayoutConfig;
  onUnlockAudio?: () => void;
}

const STICK_RADIUS = 52;
const DEADZONE = 0.14;
const SPRINT_THRESHOLD = 0.82;

export function TouchControlsOverlay({
  input,
  hud,
  layout,
  onUnlockAudio,
}: TouchControlsOverlayProps) {
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [stickActive, setStickActive] = useState(false);
  const [autoSprinting, setAutoSprinting] = useState(false);
  const [fireActive, setFireActive] = useState(false);
  const [adsActive, setAdsActive] = useState(false);
  const [crouchActive, setCrouchActive] = useState(false);
  const [defuseActive, setDefuseActive] = useState(false);

  const stickPointerId = useRef<number | null>(null);
  const stickCenterRef = useRef<{ x: number; y: number; scale: number }>({
    x: 0,
    y: 0,
    scale: 1,
  });

  const lookPointerId = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const firePointerId = useRef<number | null>(null);
  const fireLastRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const leftFirePointerId = useRef<number | null>(null);

  // Sync ADS indicator cleanly when reloading clears ADS
  useEffect(() => {
    if (hud.isReloading && adsActive) {
      setAdsActive(false);
    }
  }, [hud.isReloading, adsActive]);

  useEffect(() => {
    return () => {
      input?.setTouchMove(0, 0, false);
      input?.setTouchFire(false);
      input?.setTouchAim(false);
      input?.setTouchCrouch(false);
      input?.setTouchInteract(false);
      input?.setTouchLean(0);
    };
  }, [input]);

  const updateStickFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const scale = Math.max(0.5, stickCenterRef.current.scale);
      const dx = (clientX - stickCenterRef.current.x) / scale;
      const dy = (clientY - stickCenterRef.current.y) / scale;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(STICK_RADIUS, dist);
      const angle = Math.atan2(dy, dx);
      const ox = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
      const oy = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

      setStickOffset({ x: ox, y: oy });

      const nx = ox / STICK_RADIUS;
      const ny = -oy / STICK_RADIUS; // screen up = forward (+1)
      const mag = Math.hypot(nx, ny);
      if (mag < DEADZONE) {
        setAutoSprinting(false);
        input?.setTouchMove(0, 0, false);
      } else {
        const rescaled = (mag - DEADZONE) / (1 - DEADZONE);
        const right = (nx / mag) * Math.min(1, rescaled);
        const forward = (ny / mag) * Math.min(1, rescaled);
        const sprint = forward > SPRINT_THRESHOLD && Math.abs(right) < 0.6;
        setAutoSprinting(sprint);
        input?.setTouchMove(right, forward, sprint);
      }
    },
    [input],
  );

  // Virtual Thumbstick handlers
  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onUnlockAudio?.();
    if (stickPointerId.current !== null) return;
    stickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    stickCenterRef.current = {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
      scale: layout.joystick.scale,
    };
    setStickActive(true);
    updateStickFromPoint(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    e.stopPropagation();
    updateStickFromPoint(e.clientX, e.clientY);
  };

  const handleStickEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickPointerId.current) return;
    e.stopPropagation();
    stickPointerId.current = null;
    setStickActive(false);
    setAutoSprinting(false);
    setStickOffset({ x: 0, y: 0 });
    input?.setTouchMove(0, 0, false);
  };

  // Full-Viewport Open-Space Touch-Look Surface (works identically for 2-Thumb, 4-Finger Claw, & Left-Handed!)
  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    onUnlockAudio?.();
    if (lookPointerId.current !== null) return;
    lookPointerId.current = e.pointerId;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    const dx = e.clientX - lookLastRef.current.x;
    const dy = e.clientY - lookLastRef.current.y;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    input?.addTouchLook(dx, dy);
  };

  const handleLookEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    lookPointerId.current = null;
  };

  // Primary Fire Button (supports drag-aim while holding fire!)
  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onUnlockAudio?.();
    firePointerId.current = e.pointerId;
    fireLastRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFireActive(true);
    input?.setTouchFire(true);
  };

  const handleFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== firePointerId.current) return;
    e.stopPropagation();
    const dx = e.clientX - fireLastRef.current.x;
    const dy = e.clientY - fireLastRef.current.y;
    fireLastRef.current = { x: e.clientX, y: e.clientY };
    if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
      input?.addTouchLook(dx * 0.9, dy * 0.9);
    }
  };

  const handleFireEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== firePointerId.current) return;
    e.stopPropagation();
    firePointerId.current = null;
    if (leftFirePointerId.current === null) {
      setFireActive(false);
      input?.setTouchFire(false);
    }
  };

  // Secondary Fire Button (convenience for claw / two-thumb aim+shoot)
  const handleLeftFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onUnlockAudio?.();
    leftFirePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setFireActive(true);
    input?.setTouchFire(true);
  };

  const handleLeftFireEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== leftFirePointerId.current) return;
    e.stopPropagation();
    leftFirePointerId.current = null;
    if (firePointerId.current === null) {
      setFireActive(false);
      input?.setTouchFire(false);
    }
  };

  const throwableDef = getThrowableById(hud.activeThrowable);
  const throwableCount = hud.throwableCounts[hud.activeThrowable] ?? 0;
  const outOfAmmo = hud.ammoInMag === 0 && hud.reserveAmmo === 0;
  const canCycleZoom = hud.zoomLevels.length > 1;
  const showDefuse =
    hud.objective.kind === 'defusal' && !hud.objective.bombDefused && hud.objective.inDefuseZone;

  const posStyle = (id: keyof TouchLayoutConfig) => {
    const item = layout[id];
    return {
      left: `${item.x}%`,
      top: `${item.y}%`,
      transform: `translate(-50%, -50%) scale(${item.scale})`,
      opacity: item.opacity,
    };
  };

  return (
    <>
      {/* Open-Space Camera Touch-Look Surface (z-[12]: sits BELOW HudOverlay z-20 & Touch Buttons z-[22] so it NEVER blocks weapon/gadget/HUD taps!) */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookEnd}
        onPointerCancel={handleLookEnd}
        data-testid="touch-look-pad"
        data-ui-interactive="true"
        className="fixed inset-0 z-[12] pointer-events-auto touch-none select-none"
      />

      <div
        className="fixed inset-0 z-[22] pointer-events-none select-none overflow-hidden"
        data-testid="touch-controls-overlay"
        data-ui-interactive="true"
      >
        {/* Movement Analog Thumbstick */}
        <div
          onPointerDown={handleStickDown}
          onPointerMove={handleStickMove}
          onPointerUp={handleStickEnd}
          onPointerCancel={handleStickEnd}
          data-testid="touch-joystick"
          style={posStyle('joystick')}
          className={`fixed z-10 w-[124px] h-[124px] sm:w-[136px] sm:h-[136px] rounded-full border-2 flex items-center justify-center pointer-events-auto touch-none ${
            autoSprinting
              ? 'bg-amber-500/15 border-amber-400/85'
              : stickActive
                ? 'bg-zinc-950/65 border-zinc-400/80'
                : 'bg-zinc-950/50 border-zinc-600/70'
          }`}
        >
          <span className="absolute top-1.5 font-mono text-[8px] uppercase text-zinc-400">
            {autoSprinting ? 'SPRINT' : 'W'}
          </span>
          <span className="absolute bottom-1.5 font-mono text-[8px] text-zinc-500">S</span>
          <span className="absolute left-2 font-mono text-[8px] text-zinc-500">A</span>
          <span className="absolute right-2 font-mono text-[8px] text-zinc-500">D</span>

          <div
            className={`w-12 h-12 rounded-full border-2 shadow-lg transition-transform duration-75 ${
              autoSprinting
                ? 'bg-amber-400/90 border-amber-200'
                : stickActive
                  ? 'bg-zinc-200/90 border-amber-400'
                  : 'bg-zinc-800/85 border-zinc-400/80'
            }`}
            style={{
              transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
            }}
          />
        </div>

        {/* Secondary Fire Button */}
        {!layout.fireLeft.hidden && (
          <button
            type="button"
            onPointerDown={handleLeftFireDown}
            onPointerUp={handleLeftFireEnd}
            onPointerCancel={handleLeftFireEnd}
            aria-label="Secondary Fire"
            data-testid="touch-fire-left"
            style={posStyle('fireLeft')}
            className={`fixed z-10 w-12 h-12 rounded-full border-2 flex items-center justify-center pointer-events-auto touch-none font-mono text-[9px] font-bold uppercase ${
              fireActive
                ? 'bg-amber-500/90 border-amber-300 text-zinc-950'
                : 'bg-zinc-950/65 border-amber-500/60 text-amber-400'
            }`}
          >
            <Flame className="w-5 h-5" />
          </button>
        )}

        {/* Primary Large FIRE Button (Hold + Drag to Track Targets) */}
        <button
          type="button"
          onPointerDown={handleFireDown}
          onPointerMove={handleFireMove}
          onPointerUp={handleFireEnd}
          onPointerCancel={handleFireEnd}
          aria-label="Fire Weapon"
          data-testid="touch-fire-btn"
          style={posStyle('fireRight')}
          className={`fixed z-10 w-[74px] h-[74px] sm:w-[82px] sm:h-[82px] rounded-full border-2 flex flex-col items-center justify-center font-display text-xs font-bold uppercase tracking-wider pointer-events-auto touch-none shadow-xl ${
            fireActive
              ? 'bg-amber-500 border-amber-200 text-zinc-950'
              : 'bg-red-600/82 border-amber-400/90 text-zinc-50'
          }`}
        >
          <Flame className="w-6 h-6" />
          <span>FIRE</span>
        </button>

        {/* ADS Toggle */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onUnlockAudio?.();
            const next = input?.toggleTouchAim() ?? false;
            setAdsActive(next);
          }}
          aria-label="Toggle Aim Down Sights"
          data-testid="touch-ads-btn"
          style={posStyle('ads')}
          className={`fixed z-10 w-12 h-12 rounded-full border-2 flex flex-col items-center justify-center font-mono text-[8px] font-bold uppercase pointer-events-auto touch-none ${
            adsActive || hud.isAiming
              ? 'bg-amber-500 text-zinc-950 border-amber-200'
              : 'bg-zinc-950/75 text-zinc-100 border-zinc-500/85'
          }`}
        >
          <Crosshair className="w-4 h-4" />
          <span>ADS</span>
        </button>

        {/* Jump */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onUnlockAudio?.();
            input?.triggerTouchJump();
          }}
          aria-label="Jump"
          data-testid="touch-jump-btn"
          style={posStyle('jump')}
          className="fixed z-10 w-12 h-12 rounded-full bg-zinc-950/75 border border-zinc-500/85 text-zinc-100 flex flex-col items-center justify-center font-mono text-[8px] font-bold uppercase pointer-events-auto touch-none active:bg-amber-500 active:text-zinc-950"
        >
          <ArrowUp className="w-4 h-4" />
          <span>JUMP</span>
        </button>

        {/* Reload */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onUnlockAudio?.();
            input?.triggerTouchReload();
            setAdsActive(false);
          }}
          aria-label="Reload Weapon"
          data-testid="touch-reload-btn"
          style={posStyle('reload')}
          className={`fixed z-10 w-12 h-12 rounded-full border flex flex-col items-center justify-center font-mono text-[8px] font-bold uppercase pointer-events-auto touch-none ${
            hud.isReloading
              ? 'bg-amber-500 text-zinc-950 border-amber-300'
              : 'bg-zinc-950/80 text-zinc-100 border-zinc-500/85'
          }`}
        >
          <RotateCw className="w-4 h-4" />
          <span>RLD</span>
        </button>

        {/* Crouch / Slide */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onUnlockAudio?.();
            if (hud.isSprinting) {
              input?.setTouchCrouch(true);
              setCrouchActive(true);
              window.setTimeout(() => {
                input?.setTouchCrouch(false);
                setCrouchActive(false);
              }, 420);
            } else {
              const next = input?.toggleTouchCrouch() ?? false;
              setCrouchActive(next);
            }
          }}
          aria-label="Crouch or Slide"
          data-testid="touch-crouch-btn"
          style={posStyle('crouch')}
          className={`fixed z-10 w-11 h-11 rounded-full border flex flex-col items-center justify-center font-mono text-[8px] font-bold uppercase pointer-events-auto touch-none ${
            crouchActive || hud.isCrouching || hud.isSliding
              ? 'bg-amber-500 text-zinc-950 border-amber-300'
              : 'bg-zinc-950/75 text-zinc-200 border-zinc-600/80'
          }`}
        >
          <ArrowDown className="w-3.5 h-3.5" />
          <span>{hud.isSprinting ? 'SLIDE' : 'CRCH'}</span>
        </button>

        {/* Melee Knife */}
        {!layout.melee.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.triggerTouchMelee();
            }}
            aria-label="Melee Knife"
            data-testid="touch-melee-btn"
            style={posStyle('melee')}
            className="fixed z-10 w-11 h-11 rounded-full bg-zinc-950/75 border border-zinc-600/80 text-zinc-200 flex items-center justify-center pointer-events-auto touch-none active:bg-amber-500 active:text-zinc-950"
          >
            <Swords className="w-4 h-4" />
          </button>
        )}

        {/* Throw Grenade */}
        {!layout.throwBtn.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.triggerTouchThrow();
            }}
            aria-label={`Throw ${throwableDef.name}`}
            data-testid="touch-throw-btn"
            style={posStyle('throwBtn')}
            className={`fixed z-10 px-2.5 h-10 rounded-full border flex items-center gap-1 font-mono text-[10px] font-bold uppercase pointer-events-auto touch-none whitespace-nowrap ${
              throwableCount > 0
                ? 'bg-zinc-950/80 border-amber-500/70 text-amber-300'
                : 'bg-zinc-950/55 border-zinc-700 text-zinc-500'
            }`}
          >
            <span>{throwableDef.name.split(' ')[0].slice(0, 5)}</span>
            <span>×{throwableCount}</span>
          </button>
        )}

        {/* Cycle Throwable */}
        {!layout.cycleThrow.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.triggerTouchCycleThrowable();
            }}
            aria-label="Cycle Throwable"
            data-testid="touch-cycle-throwable"
            style={posStyle('cycleThrow')}
            className="fixed z-10 w-9 h-9 rounded-full bg-zinc-950/75 border border-zinc-600/80 text-zinc-300 flex items-center justify-center pointer-events-auto touch-none active:bg-zinc-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Multi-Zoom Step Button */}
        {canCycleZoom && !layout.zoom.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.triggerTouchZoomCycle();
            }}
            aria-label="Cycle Scope Zoom"
            data-testid="touch-zoom-btn"
            style={posStyle('zoom')}
            className="fixed z-10 h-10 px-2.5 rounded-full bg-zinc-950/82 border border-amber-400/75 text-amber-300 flex items-center gap-1 font-mono text-[10px] font-bold pointer-events-auto touch-none active:bg-amber-500 active:text-zinc-950"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            {hud.zoomFovMult.toFixed(1)}x
          </button>
        )}

        {/* Tactical Lean / Peek Left */}
        {!layout.leanLeft.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.toggleTouchLean(-1);
            }}
            aria-label="Peek Left"
            data-testid="touch-lean-left"
            style={posStyle('leanLeft')}
            className={`fixed z-10 w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono text-[11px] font-bold uppercase pointer-events-auto touch-none ${
              hud.leanAmount < -0.2
                ? 'bg-amber-500 border-amber-200 text-zinc-950'
                : 'bg-zinc-950/75 border-zinc-500/80 text-zinc-200'
            }`}
          >
            ↖L
          </button>
        )}

        {/* Tactical Lean / Peek Right */}
        {!layout.leanRight.hidden && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onUnlockAudio?.();
              input?.toggleTouchLean(1);
            }}
            aria-label="Peek Right"
            data-testid="touch-lean-right"
            style={posStyle('leanRight')}
            className={`fixed z-10 w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono text-[11px] font-bold uppercase pointer-events-auto touch-none ${
              hud.leanAmount > 0.2
                ? 'bg-amber-500 border-amber-200 text-zinc-950'
                : 'bg-zinc-950/75 border-zinc-500/80 text-zinc-200'
            }`}
          >
            R↗
          </button>
        )}

        {/* Contextual Center Prompts (Buy Ammo / Hold Defuse) */}
        {(outOfAmmo || showDefuse) && (
          <div className="fixed left-1/2 -translate-x-1/2 top-[24%] z-20 flex items-center gap-2 pointer-events-auto">
            {outOfAmmo && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onUnlockAudio?.();
                  input?.triggerTouchBuyAmmo();
                }}
                data-testid="touch-buy-ammo-btn"
                className="flex items-center gap-1.5 px-3 py-2 bg-amber-500 text-zinc-950 border border-amber-300 font-mono text-[11px] font-bold uppercase touch-none"
              >
                <ShoppingCart className="w-4 h-4" />
                Buy Ammo (${hud.ammoPackPrice})
              </button>
            )}
            {showDefuse && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onUnlockAudio?.();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDefuseActive(true);
                  input?.setTouchInteract(true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  setDefuseActive(false);
                  input?.setTouchInteract(false);
                }}
                onPointerCancel={() => {
                  setDefuseActive(false);
                  input?.setTouchInteract(false);
                }}
                data-testid="touch-defuse-btn"
                className={`flex items-center gap-1.5 px-3.5 py-2 border font-mono text-[11px] font-bold uppercase touch-none ${
                  defuseActive
                    ? 'bg-sky-400 text-zinc-950 border-sky-200'
                    : 'bg-sky-950/90 text-sky-300 border-sky-400'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
                Hold Defuse
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
