import type { GyroMode } from '../types/game';

/**
 * Landscape-aware DeviceOrientation / DeviceMotion gyroscope aiming controller.
 * Supports iOS 13+ permission flow (`requestPermission`) and Android browsers.
 */
export class GyroAimController {
  private listening = false;
  private mode: GyroMode = 'off';
  private sensitivity = 1.0;
  private accumX = 0;
  private accumY = 0;
  private lastAlpha: number | null = null;
  private lastBeta: number | null = null;
  private lastGamma: number | null = null;

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  public static requiresExplicitPermission(): boolean {
    if (typeof window === 'undefined') return false;
    const doe = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    return typeof doe?.requestPermission === 'function';
  }

  public static async requestPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
    if (!GyroAimController.isSupported()) return 'unsupported';
    const doe = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof doe?.requestPermission === 'function') {
      try {
        const res = await doe.requestPermission();
        return res === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    }
    return 'granted';
  }

  public setConfig(mode: GyroMode, sensitivity: number): void {
    this.mode = mode;
    this.sensitivity = Math.max(0.3, Math.min(3.0, sensitivity));
    if (mode !== 'off' && !this.listening) {
      this.startListening();
    } else if (mode === 'off' && this.listening) {
      this.stopListening();
    }
  }

  private startListening(): void {
    if (typeof window === 'undefined' || this.listening) return;
    this.resetReference();
    window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
    this.listening = true;
  }

  private stopListening(): void {
    if (typeof window === 'undefined' || !this.listening) return;
    window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    this.listening = false;
    this.resetReference();
  }

  public resetReference(): void {
    this.lastAlpha = null;
    this.lastBeta = null;
    this.lastGamma = null;
    this.accumX = 0;
    this.accumY = 0;
  }

  private onDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (this.mode === 'off') return;
    if (e.alpha === null || e.beta === null || e.gamma === null) return;

    if (this.lastAlpha === null || this.lastBeta === null || this.lastGamma === null) {
      this.lastAlpha = e.alpha;
      this.lastBeta = e.beta;
      this.lastGamma = e.gamma;
      return;
    }

    // Wrap-around safe angular delta for alpha (0..360)
    let dAlpha = e.alpha - this.lastAlpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;

    const dBeta = e.beta - this.lastBeta;
    const dGamma = e.gamma - this.lastGamma;

    this.lastAlpha = e.alpha;
    this.lastBeta = e.beta;
    this.lastGamma = e.gamma;

    // Ignore sudden sensor spikes (> 35 deg single frame)
    if (Math.abs(dAlpha) > 35 || Math.abs(dBeta) > 35 || Math.abs(dGamma) > 35) {
      return;
    }

    const angle =
      typeof screen !== 'undefined' && screen.orientation
        ? screen.orientation.angle
        : ((window as unknown as { orientation?: number }).orientation ?? 0);

    let yawDeg = -dAlpha;
    let pitchDeg = -dBeta;

    if (angle === 90) {
      // Landscape-primary (home/port on right)
      yawDeg = -dAlpha;
      pitchDeg = dGamma;
    } else if (angle === 270 || angle === -90) {
      // Landscape-secondary
      yawDeg = -dAlpha;
      pitchDeg = -dGamma;
    }

    const scale = 6.2 * this.sensitivity;
    this.accumX += yawDeg * scale;
    this.accumY += pitchDeg * scale;
  };

  public consumeDelta(isAiming: boolean): { dx: number; dy: number } {
    const dx = this.accumX;
    const dy = this.accumY;
    this.accumX = 0;
    this.accumY = 0;
    if (this.mode === 'off') return { dx: 0, dy: 0 };
    if (this.mode === 'ads' && !isAiming) return { dx: 0, dy: 0 };
    return {
      dx: Math.max(-140, Math.min(140, dx)),
      dy: Math.max(-140, Math.min(140, dy)),
    };
  }

  public dispose(): void {
    this.stopListening();
  }
}
