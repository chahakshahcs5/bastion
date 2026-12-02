import type { ControllerPresetId, GyroMode, KeybindMap } from '../types/game';
import { DEFAULT_KEYBINDS, loadKeybinds } from '../utils/KeybindStore';
import { GamepadManager } from './GamepadManager';
import { GyroAimController } from './GyroAimController';

export interface InputSnapshot {
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  leanDir: -1 | 0 | 1; // -1 peek left, 0 center, +1 peek right
  sprint: boolean;
  crouch: boolean;
  crouchJustPressed: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  aimHeld: boolean;
  jumpJustPressed: boolean;
  jumpHeld: boolean;
  reloadJustPressed: boolean;
  meleeJustPressed: boolean;
  inspectJustPressed: boolean;
  interactHeld: boolean;
  interactJustPressed: boolean;
  abilityJustPressed: boolean;
  throwJustPressed: boolean;
  cycleThrowableJustPressed: boolean;
  zoomCycleJustPressed: boolean;
  buyAmmoJustPressed: boolean;
  slotSwitchIndex: number | null; // 0, 1, 2
  gadgetUseIndex: number | null; // 0=turret(4), 1=uav(5), 2=claymore(6), 3=orbital(7)
  wheelDelta: number; // -1, 0, +1
  nightVisionJustPressed: boolean;
  flashlightJustPressed: boolean;
  storeToggleJustPressed: boolean;
  cameraToggleJustPressed: boolean;
  pauseJustPressed: boolean;
  debugToggleJustPressed: boolean;
  muteJustPressed: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  gamepadLookDeltaX: number;
  gamepadLookDeltaY: number;
  isPointerLocked: boolean;
  gamepadConnected: boolean;
  armorPlateJustPressed: boolean;
  grappleJustPressed: boolean;
  droneToggleJustPressed: boolean;
  pingJustPressed: boolean;
  squadOrderJustPressed: boolean;
  scorestreakIndex: 0 | 1 | 2 | null;
  altFireToggleJustPressed: boolean;
  deployAWallJustPressed: boolean;
  breachC4JustPressed: boolean;
}

/**
 * Unified keyboard, PointerLock mouse, Gamepad, and Mobile Multi-Touch input manager.
 * Separates continuous held intents from single-frame edge triggers and
 * clears all held inputs on blur/visibility change so inputs never stick.
 */
export class InputManager {
  private heldKeys = new Set<string>();
  private justPressedKeys = new Set<string>();
  private mouseLeftDown = false;
  private mouseLeftJustPressed = false;
  private mouseMiddleJustPressed = false;
  private mouseRightDown = false;
  private accumMouseX = 0;
  private accumMouseY = 0;
  private accumWheel = 0;
  private pointerLockElement: HTMLElement | null = null;
  private onPointerLockChangeCb: ((locked: boolean) => void) | null = null;
  private isPlayingCheck: () => boolean;
  private gamepad = new GamepadManager();
  private gyro = new GyroAimController();
  private keybinds: KeybindMap = loadKeybinds();

  // Dedicated mobile multi-touch virtual input state (zero synthetic mouse events)
  private touchModeActive = false;
  private touchMoveX = 0; // -1..1 right
  private touchMoveY = 0; // -1..1 forward
  private touchSprint = false;
  private touchLookX = 0;
  private touchLookY = 0;
  private touchFireHeld = false;
  private touchFireJustPressed = false;
  private touchAimHeld = false;
  private touchCrouchHeld = false;
  private touchCrouchJustPressed = false;
  private touchInteractHeld = false;
  private touchInteractJustPressed = false;
  private touchAbilityJustPressed = false;
  private touchJumpJustPressed = false;
  private touchReloadJustPressed = false;
  private touchMeleeJustPressed = false;
  private touchThrowJustPressed = false;
  private touchCycleThrowableJustPressed = false;
  private touchZoomCycleJustPressed = false;
  private touchBuyAmmoJustPressed = false;
  private touchSlotSwitch: number | null = null;
  private touchGadgetUse: number | null = null;
  private touchLeanDir: -1 | 0 | 1 = 0;
  private touchArmorPlateJustPressed = false;
  private touchGrappleJustPressed = false;
  private touchDroneToggleJustPressed = false;
  private touchPingJustPressed = false;
  private touchSquadOrderJustPressed = false;
  private touchScorestreakIndex: 0 | 1 | 2 | null = null;
  private touchAltFireJustPressed = false;
  private touchAWallJustPressed = false;
  private touchBreachC4JustPressed = false;

  constructor(canvas: HTMLElement, isPlayingCheck: () => boolean) {
    this.pointerLockElement = canvas;
    this.isPlayingCheck = isPlayingCheck;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.clearHeld);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public setTouchModeActive(active: boolean): void {
    this.touchModeActive = active;
    if (active && this.isPointerLocked()) {
      this.exitPointerLock();
    }
    if (!active) {
      this.clearTouchState();
    }
  }

  public setTouchMove(right: number, forward: number, sprint: boolean): void {
    this.touchMoveX = Math.max(-1, Math.min(1, right));
    this.touchMoveY = Math.max(-1, Math.min(1, forward));
    this.touchSprint = sprint;
  }

  public triggerAltFireToggle(): void {
    this.touchAltFireJustPressed = true;
  }

  public triggerDeployAWall(): void {
    this.touchAWallJustPressed = true;
  }

  public triggerBreachC4(): void {
    this.touchBreachC4JustPressed = true;
  }

  public addTouchLook(dx: number, dy: number): void {
    const clampedX = Math.max(-180, Math.min(180, dx));
    const clampedY = Math.max(-180, Math.min(180, dy));
    this.touchLookX += clampedX;
    this.touchLookY += clampedY;
  }

  public setTouchFire(held: boolean): void {
    if (held && !this.touchFireHeld) {
      this.touchFireJustPressed = true;
    }
    this.touchFireHeld = held;
  }

  public setTouchAim(held: boolean): void {
    this.touchAimHeld = held;
  }

  public toggleTouchAim(): boolean {
    this.touchAimHeld = !this.touchAimHeld;
    return this.touchAimHeld;
  }

  public isTouchAimHeld(): boolean {
    return this.touchAimHeld;
  }

  public setTouchCrouch(held: boolean): void {
    if (held && !this.touchCrouchHeld) {
      this.touchCrouchJustPressed = true;
    }
    this.touchCrouchHeld = held;
  }

  public toggleTouchCrouch(): boolean {
    const next = !this.touchCrouchHeld;
    this.setTouchCrouch(next);
    return next;
  }

  public setTouchInteract(held: boolean): void {
    if (held && !this.touchInteractHeld) {
      this.touchInteractJustPressed = true;
    }
    this.touchInteractHeld = held;
  }

  public triggerTouchAbility(): void {
    this.touchAbilityJustPressed = true;
  }

  public triggerTouchJump(): void {
    this.touchJumpJustPressed = true;
  }

  public triggerTouchReload(): void {
    this.touchReloadJustPressed = true;
    this.touchAimHeld = false;
  }

  public triggerTouchMelee(): void {
    this.touchMeleeJustPressed = true;
  }

  public triggerTouchThrow(): void {
    this.touchThrowJustPressed = true;
  }

  public triggerTouchCycleThrowable(): void {
    this.touchCycleThrowableJustPressed = true;
  }

  public triggerTouchZoomCycle(): void {
    this.touchZoomCycleJustPressed = true;
  }

  public triggerTouchBuyAmmo(): void {
    this.touchBuyAmmoJustPressed = true;
  }

  public triggerTouchSlot(slotIndex: number): void {
    this.touchSlotSwitch = slotIndex;
    this.touchAimHeld = false;
  }

  public setKeybinds(map: KeybindMap): void {
    this.keybinds = { ...DEFAULT_KEYBINDS, ...map };
  }

  public getKeybinds(): KeybindMap {
    return { ...this.keybinds };
  }

  public setGyroConfig(mode: GyroMode, sensitivity: number): void {
    this.gyro.setConfig(mode, sensitivity);
  }

  public setTouchLean(dir: -1 | 0 | 1): void {
    this.touchLeanDir = dir;
  }

  public toggleTouchLean(dir: -1 | 1): -1 | 0 | 1 {
    this.touchLeanDir = this.touchLeanDir === dir ? 0 : dir;
    return this.touchLeanDir;
  }

  public triggerTouchGadget(gadgetIndex: number): void {
    this.touchGadgetUse = gadgetIndex;
  }

  public triggerTouchArmorPlate(): void {
    this.touchArmorPlateJustPressed = true;
  }

  public triggerTouchGrapple(): void {
    this.touchGrappleJustPressed = true;
  }

  public triggerTouchDrone(): void {
    this.touchDroneToggleJustPressed = true;
  }

  public triggerTouchPing(): void {
    this.touchPingJustPressed = true;
  }

  public triggerTouchSquadOrder(): void {
    this.touchSquadOrderJustPressed = true;
  }

  public triggerTouchScorestreak(idx: 0 | 1 | 2): void {
    this.touchScorestreakIndex = idx;
  }

  private clearTouchState(): void {
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchLookX = 0;
    this.touchLookY = 0;
    this.touchFireHeld = false;
    this.touchFireJustPressed = false;
    this.touchAimHeld = false;
    this.touchCrouchHeld = false;
    this.touchCrouchJustPressed = false;
    this.touchInteractHeld = false;
    this.touchInteractJustPressed = false;
    this.touchAbilityJustPressed = false;
    this.touchJumpJustPressed = false;
    this.touchReloadJustPressed = false;
    this.touchMeleeJustPressed = false;
    this.touchThrowJustPressed = false;
    this.touchCycleThrowableJustPressed = false;
    this.touchZoomCycleJustPressed = false;
    this.touchBuyAmmoJustPressed = false;
    this.touchAltFireJustPressed = false;
    this.touchAWallJustPressed = false;
    this.touchBreachC4JustPressed = false;
    this.touchSlotSwitch = null;
    this.touchGadgetUse = null;
    this.touchLeanDir = 0;
    this.touchArmorPlateJustPressed = false;
    this.touchGrappleJustPressed = false;
    this.touchDroneToggleJustPressed = false;
    this.touchPingJustPressed = false;
    this.touchSquadOrderJustPressed = false;
    this.touchScorestreakIndex = null;
  }

  public setOnPointerLockChange(cb: (locked: boolean) => void): void {
    this.onPointerLockChangeCb = cb;
  }

  public requestPointerLock(): void {
    if (this.touchModeActive) return;
    if (!this.pointerLockElement) return;
    if (document.pointerLockElement === this.pointerLockElement) return;
    try {
      const result = this.pointerLockElement.requestPointerLock?.() as unknown as
        Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Ignore pointer lock rejection in headless/non-gesture contexts
        });
      }
    } catch {
      // Ignore pointer lock errors
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  public isPointerLocked(): boolean {
    return document.pointerLockElement === this.pointerLockElement;
  }

  public isGamepadConnected(): boolean {
    return this.gamepad.isConnected();
  }

  public rumble(durationMs: number, weak: number, strong: number): void {
    this.gamepad.rumble(durationMs, weak, strong);
    if (
      this.touchModeActive &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      const intensity = Math.max(weak, strong);
      const ms = Math.max(
        10,
        Math.min(75, Math.round(durationMs * 0.45 * Math.max(0.4, intensity))),
      );
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore vibration permission errors
      }
    }
  }

  public clearAll(): void {
    this.heldKeys.clear();
    this.justPressedKeys.clear();
    this.mouseLeftDown = false;
    this.mouseLeftJustPressed = false;
    this.mouseRightDown = false;
    this.accumMouseX = 0;
    this.accumMouseY = 0;
    this.accumWheel = 0;
    this.clearTouchState();
    this.gamepad.syncButtonsSilent();
  }

  private clearHeld = (): void => {
    this.heldKeys.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.accumMouseX = 0;
    this.accumMouseY = 0;
    this.accumWheel = 0;
    this.clearTouchState();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeld();
    }
  };

  private onPointerLockChange = (): void => {
    const locked = this.isPointerLocked();
    if (!locked) {
      this.mouseLeftDown = false;
      this.mouseRightDown = false;
    }
    this.onPointerLockChangeCb?.(locked);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.isPlayingCheck()) {
      e.preventDefault();
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      this.isPlayingCheck() &&
      (code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'AltLeft' ||
        code === 'F3')
    ) {
      e.preventDefault();
    }
    if (!this.heldKeys.has(code)) {
      this.justPressedKeys.add(code);
    }
    this.heldKeys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isPlayingCheck()) return;
    if (this.isPointerLocked()) {
      const dx = Math.max(-180, Math.min(180, e.movementX || 0));
      const dy = Math.max(-180, Math.min(180, e.movementY || 0));
      this.accumMouseX += dx;
      this.accumMouseY += dy;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.isPlayingCheck()) return;
    if (this.touchModeActive) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, [data-ui-interactive="true"]')) {
      return;
    }
    if (e.button === 0) {
      if (!this.isPointerLocked()) {
        this.requestPointerLock();
      }
      if (!this.mouseLeftDown) {
        this.mouseLeftJustPressed = true;
      }
      this.mouseLeftDown = true;
    } else if (e.button === 1) {
      e.preventDefault();
      this.mouseMiddleJustPressed = true;
    } else if (e.button === 2) {
      this.mouseRightDown = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseLeftDown = false;
    } else if (e.button === 2) {
      this.mouseRightDown = false;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.isPlayingCheck()) return;
    if (Math.abs(e.deltaY) > 4) {
      this.accumWheel += e.deltaY > 0 ? 1 : -1;
    }
  };

  public consumeSnapshot(
    dt = 0.016,
    gamepadSensitivity = 1.0,
    gamepadDeadzone = 0.15,
    touchSensitivity = 1.2,
    controllerPreset: ControllerPresetId = 'default',
  ): InputSnapshot {
    const gp = this.isPlayingCheck()
      ? this.gamepad.pollGameplay(dt, gamepadSensitivity, gamepadDeadzone, controllerPreset)
      : null;

    if (!this.isPlayingCheck()) {
      this.gamepad.syncButtonsSilent();
    }

    const kb = this.keybinds;
    const kbForward =
      (this.heldKeys.has(kb.moveForward) || this.heldKeys.has('ArrowUp') ? 1 : 0) -
      (this.heldKeys.has(kb.moveBackward) || this.heldKeys.has('ArrowDown') ? 1 : 0);
    const kbRight =
      (this.heldKeys.has(kb.moveRight) || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      (this.heldKeys.has(kb.moveLeft) || this.heldKeys.has('ArrowLeft') ? 1 : 0);

    const forward = Math.max(-1, Math.min(1, kbForward + (gp?.moveZ ?? 0) + this.touchMoveY));
    const right = Math.max(-1, Math.min(1, kbRight + (gp?.moveX ?? 0) + this.touchMoveX));

    // Tactical Lean / Peek Left (-1) or Right (+1)
    let leanDir: -1 | 0 | 1 = this.touchLeanDir;
    const kbLeanLeft = this.heldKeys.has(kb.leanLeft);
    const kbLeanRight = this.heldKeys.has(kb.leanRight);
    if (kbLeanLeft && !kbLeanRight) leanDir = -1;
    else if (kbLeanRight && !kbLeanLeft) leanDir = 1;

    // Optional keyboard look fallback ([ / ]) for accessibility & non-pointerlock testing
    const keyTurn =
      (this.heldKeys.has('BracketRight') ? 14 : 0) - (this.heldKeys.has('BracketLeft') ? 14 : 0);

    let slotSwitchIndex: number | null = this.touchSlotSwitch;
    if (this.justPressedKeys.has('Digit1')) slotSwitchIndex = 0;
    else if (this.justPressedKeys.has('Digit2')) slotSwitchIndex = 1;
    else if (this.justPressedKeys.has('Digit3')) slotSwitchIndex = 2;

    let gadgetUseIndex: number | null = this.touchGadgetUse;
    if (this.justPressedKeys.has('Digit4')) gadgetUseIndex = 0;
    else if (this.justPressedKeys.has('Digit5')) gadgetUseIndex = 1;
    else if (this.justPressedKeys.has('Digit6')) gadgetUseIndex = 2;
    else if (this.justPressedKeys.has('Digit7')) gadgetUseIndex = 3;
    else if (gp && gp.gadgetJustPressed > 0) gadgetUseIndex = gp.gadgetJustPressed - 1;

    const rawWheel = this.accumWheel > 0 ? 1 : this.accumWheel < 0 ? -1 : 0;
    const wheelDelta = rawWheel !== 0 ? rawWheel : (gp?.cycleWeaponDir ?? 0);

    const aimHeld = this.mouseRightDown || Boolean(gp?.adsHeld) || this.touchAimHeld;
    const gyroDelta = this.isPlayingCheck() ? this.gyro.consumeDelta(aimHeld) : { dx: 0, dy: 0 };

    // Scale touch drag pixels to match natural pointer-lock turn feel
    const touchLookScale = 1.65 * touchSensitivity;

    const snapshot: InputSnapshot = {
      moveForward: forward,
      moveRight: right,
      leanDir,
      sprint:
        this.heldKeys.has(kb.sprint) ||
        this.heldKeys.has('ShiftRight') ||
        Boolean(gp?.sprintHeld) ||
        this.touchSprint,
      crouch:
        this.heldKeys.has(kb.crouch) ||
        this.heldKeys.has('ControlLeft') ||
        this.heldKeys.has('ControlRight') ||
        Boolean(gp?.crouchHeld) ||
        this.touchCrouchHeld,
      crouchJustPressed:
        this.justPressedKeys.has(kb.crouch) ||
        this.justPressedKeys.has('ControlLeft') ||
        this.justPressedKeys.has('ControlRight') ||
        Boolean(gp?.crouchJustPressed) ||
        this.touchCrouchJustPressed,
      fireHeld: this.mouseLeftDown || Boolean(gp?.fireHeld) || this.touchFireHeld,
      fireJustPressed:
        this.mouseLeftJustPressed || Boolean(gp?.fireJustPressed) || this.touchFireJustPressed,
      aimHeld,
      jumpJustPressed:
        this.justPressedKeys.has(kb.jump) ||
        Boolean(gp?.jumpJustPressed) ||
        this.touchJumpJustPressed,
      jumpHeld: this.heldKeys.has(kb.jump) || Boolean(gp?.jumpHeld),
      reloadJustPressed:
        this.justPressedKeys.has(kb.reload) ||
        Boolean(gp?.reloadJustPressed) ||
        this.touchReloadJustPressed,
      meleeJustPressed:
        this.justPressedKeys.has(kb.melee) ||
        Boolean(gp?.meleeJustPressed) ||
        this.touchMeleeJustPressed,
      inspectJustPressed: this.justPressedKeys.has('KeyI'),
      interactHeld: this.heldKeys.has('KeyE') || Boolean(gp?.defuseHeld) || this.touchInteractHeld,
      interactJustPressed: this.justPressedKeys.has('KeyE') || this.touchInteractJustPressed,
      abilityJustPressed:
        this.justPressedKeys.has(kb.operatorAbility) ||
        this.touchAbilityJustPressed ||
        (Boolean(gp?.throwJustPressed) && Boolean(gp?.meleeJustPressed)),
      throwJustPressed:
        this.justPressedKeys.has(kb.throwGrenade) ||
        Boolean(gp?.throwJustPressed) ||
        this.touchThrowJustPressed,
      cycleThrowableJustPressed:
        this.justPressedKeys.has(kb.cycleThrowable) ||
        Boolean(gp?.cycleThrowableJustPressed) ||
        this.touchCycleThrowableJustPressed,
      zoomCycleJustPressed:
        this.justPressedKeys.has(kb.zoomCycle) ||
        Boolean(gp?.zoomCycleJustPressed) ||
        this.touchZoomCycleJustPressed,
      buyAmmoJustPressed:
        this.justPressedKeys.has(kb.buyAmmo) ||
        Boolean(gp?.buyAmmoJustPressed) ||
        this.touchBuyAmmoJustPressed,
      slotSwitchIndex,
      gadgetUseIndex,
      wheelDelta,
      nightVisionJustPressed: this.justPressedKeys.has('KeyN'),
      flashlightJustPressed: this.justPressedKeys.has('KeyL'),
      storeToggleJustPressed: this.justPressedKeys.has(kb.armory) || Boolean(gp?.storeJustPressed),
      cameraToggleJustPressed:
        this.justPressedKeys.has(kb.cameraToggle) || Boolean(gp?.cameraToggleJustPressed),
      pauseJustPressed:
        this.justPressedKeys.has('KeyP') ||
        this.justPressedKeys.has('Escape') ||
        Boolean(gp?.pauseJustPressed),
      debugToggleJustPressed:
        this.justPressedKeys.has('F3') || this.justPressedKeys.has('Backquote'),
      muteJustPressed: this.justPressedKeys.has('KeyM'),
      lookDeltaX: this.accumMouseX + keyTurn + this.touchLookX * touchLookScale + gyroDelta.dx,
      lookDeltaY: this.accumMouseY + this.touchLookY * touchLookScale + gyroDelta.dy,
      gamepadLookDeltaX: gp?.lookDeltaX ?? 0,
      gamepadLookDeltaY: gp?.lookDeltaY ?? 0,
      isPointerLocked: this.isPointerLocked(),
      gamepadConnected: Boolean(gp?.connected || this.gamepad.isConnected()),
      armorPlateJustPressed: this.justPressedKeys.has('KeyH') || this.touchArmorPlateJustPressed,
      grappleJustPressed:
        this.justPressedKeys.has('KeyJ') ||
        this.justPressedKeys.has('AltLeft') ||
        this.touchGrappleJustPressed,
      droneToggleJustPressed: this.justPressedKeys.has('KeyY') || this.touchDroneToggleJustPressed,
      pingJustPressed:
        this.mouseMiddleJustPressed ||
        this.justPressedKeys.has('KeyO') ||
        this.touchPingJustPressed,
      squadOrderJustPressed: this.justPressedKeys.has('KeyK') || this.touchSquadOrderJustPressed,
      scorestreakIndex:
        this.touchScorestreakIndex !== null
          ? this.touchScorestreakIndex
          : this.justPressedKeys.has('Digit8')
            ? 0
            : this.justPressedKeys.has('Digit9')
              ? 1
              : this.justPressedKeys.has('Digit0')
                ? 2
                : null,
      altFireToggleJustPressed:
        this.justPressedKeys.has('Semicolon') || this.touchAltFireJustPressed,
      deployAWallJustPressed: this.justPressedKeys.has('Comma') || this.touchAWallJustPressed,
      breachC4JustPressed: this.justPressedKeys.has('Period') || this.touchBreachC4JustPressed,
    };

    // Reset single-frame edge triggers & deltas
    this.justPressedKeys.clear();
    this.mouseLeftJustPressed = false;
    this.mouseMiddleJustPressed = false;
    this.accumMouseX = 0;
    this.accumMouseY = 0;
    this.accumWheel = 0;
    this.touchLookX = 0;
    this.touchLookY = 0;
    this.touchFireJustPressed = false;
    this.touchCrouchJustPressed = false;
    this.touchJumpJustPressed = false;
    this.touchReloadJustPressed = false;
    this.touchMeleeJustPressed = false;
    this.touchThrowJustPressed = false;
    this.touchCycleThrowableJustPressed = false;
    this.touchZoomCycleJustPressed = false;
    this.touchBuyAmmoJustPressed = false;
    this.touchInteractJustPressed = false;
    this.touchAbilityJustPressed = false;
    this.touchArmorPlateJustPressed = false;
    this.touchGrappleJustPressed = false;
    this.touchDroneToggleJustPressed = false;
    this.touchPingJustPressed = false;
    this.touchSquadOrderJustPressed = false;
    this.touchScorestreakIndex = null;
    this.touchAltFireJustPressed = false;
    this.touchAWallJustPressed = false;
    this.touchBreachC4JustPressed = false;
    this.touchSlotSwitch = null;
    this.touchGadgetUse = null;

    return snapshot;
  }

  public dispose(): void {
    this.gyro.dispose();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.clearHeld);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
