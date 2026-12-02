import type { CombatMusicIntensity } from '../types/game';
import { clamp } from '../utils/MathUtils';

/**
 * Procedural Web Audio adaptive combat soundtrack:
 * - 'calm': subtle tactical pulse & low drone
 * - 'combat': driving 124 BPM bassline + crisp hi-hat percussion
 * - 'tension': urgent 138 BPM pulse + alarm synth (low HP / bomb timer)
 * - 'boss': heavy 142 BPM industrial synth brass + sub-kick (TITAN-X Mech)
 */
export class CombatMusicSynth {
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private timer: number | null = null;
  private running = false;
  private enabled = true;
  private volume = 0.55;
  private intensity: CombatMusicIntensity = 'calm';
  private step = 0;

  public attach(ctx: AudioContext, destination: GainNode, noiseBuffer: AudioBuffer | null): void {
    if (this.ctx === ctx && this.musicBus) {
      this.noiseBuffer = noiseBuffer;
      return;
    }
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.0001;
    this.musicBus.connect(destination);
  }

  public setSettings(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = clamp(volume, 0, 1);
    if (this.running && this.ctx && this.musicBus) {
      const target = this.enabled ? this.getTargetBusGain() : 0.0001;
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
    }
  }

  public setIntensity(intensity: CombatMusicIntensity): void {
    if (this.intensity === intensity) return;
    this.intensity = intensity;
    if (this.running && this.ctx && this.musicBus && this.enabled) {
      this.musicBus.gain.setTargetAtTime(this.getTargetBusGain(), this.ctx.currentTime, 0.25);
    }
  }

  private getTargetBusGain(): number {
    const mult =
      this.intensity === 'boss'
        ? 0.42
        : this.intensity === 'tension'
          ? 0.36
          : this.intensity === 'combat'
            ? 0.28
            : 0.16;
    return Math.max(0.0001, this.volume * mult);
  }

  public start(): void {
    if (!this.ctx || !this.musicBus || !this.enabled || this.running) return;
    this.running = true;
    this.step = 0;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(Math.max(0.0001, this.musicBus.gain.value), now);
    this.musicBus.gain.exponentialRampToValueAtTime(this.getTargetBusGain(), now + 0.65);

    this.scheduleNextTick();
  }

  private scheduleNextTick(): void {
    if (!this.running) return;
    const bpm =
      this.intensity === 'boss'
        ? 142
        : this.intensity === 'tension'
          ? 138
          : this.intensity === 'combat'
            ? 124
            : 102;
    const sixteenthMs = Math.round((60_000 / bpm) / 4);
    this.playStep(this.step);
    this.step = (this.step + 1) % 32;
    this.timer = window.setTimeout(() => this.scheduleNextTick(), sixteenthMs);
  }

  private playStep(step: number): void {
    if (!this.ctx || !this.musicBus || !this.enabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.015;
    const mode = this.intensity;

    // 1. Sub bassline (D minor / Phrygian industrial pattern)
    const bassNotesCalm = [73.42, 0, 0, 0, 73.42, 0, 87.31, 0];
    const bassNotesCombat = [73.42, 73.42, 0, 87.31, 73.42, 0, 65.41, 82.41];
    const bassNotesBoss = [55.0, 55.0, 58.27, 55.0, 65.41, 55.0, 49.0, 58.27];
    const seq =
      mode === 'boss' ? bassNotesBoss : mode === 'calm' ? bassNotesCalm : bassNotesCombat;
    const freq = seq[step % seq.length];
    if (freq > 0) {
      const osc = ctx.createOscillator();
      osc.type = mode === 'boss' ? 'sawtooth' : mode === 'calm' ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(mode === 'boss' ? 420 : mode === 'calm' ? 210 : 320, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(mode === 'calm' ? 0.22 : 0.34, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.musicBus);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    // 2. Kick drum on quarter notes in combat/tension/boss
    if (mode !== 'calm' && (step % 4 === 0 || (mode === 'boss' && step % 8 === 6))) {
      const kick = ctx.createOscillator();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(mode === 'boss' ? 135 : 115, now);
      kick.frequency.exponentialRampToValueAtTime(34, now + 0.11);
      const kg = ctx.createGain();
      kg.gain.setValueAtTime(mode === 'boss' ? 0.65 : 0.45, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      kick.connect(kg);
      kg.connect(this.musicBus);
      kick.start(now);
      kick.stop(now + 0.14);
    }

    // 3. Hi-hat / snare noise pulse in combat+
    if (this.noiseBuffer && mode !== 'calm' && step % 2 === 1) {
      const hat = ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = step % 4 === 3 ? 4200 : 6800;
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(step % 4 === 3 ? 0.14 : 0.08, now);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      hat.connect(hp);
      hp.connect(hg);
      hg.connect(this.musicBus);
      hat.start(now);
      hat.stop(now + 0.055);
    }

    // 4. Tension / Boss aggressive brass lead stabs
    if ((mode === 'tension' || mode === 'boss') && step % 8 === 0) {
      const leadFreq =
        mode === 'boss'
          ? [146.83, 155.56, 130.81, 164.81][Math.floor(step / 8) % 4]
          : [293.66, 311.13, 261.63, 293.66][Math.floor(step / 8) % 4];
      const lead = ctx.createOscillator();
      lead.type = 'sawtooth';
      lead.frequency.setValueAtTime(leadFreq, now);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(mode === 'boss' ? 760 : 1240, now);
      bp.Q.value = 1.4;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(mode === 'boss' ? 0.28 : 0.18, now);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      lead.connect(bp);
      bp.connect(lg);
      lg.connect(this.musicBus);
      lead.start(now);
      lead.stop(now + 0.45);
    }
  }

  public stop(fadeSec = 0.35): void {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.running = false;
    if (this.ctx && this.musicBus) {
      const now = this.ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(Math.max(0.0001, this.musicBus.gain.value), now);
      this.musicBus.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.05, fadeSec));
    }
  }

  public isRunning(): boolean {
    return this.running;
  }

  public dispose(): void {
    this.stop(0.05);
    if (this.musicBus) {
      try {
        this.musicBus.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.musicBus = null;
    }
    this.ctx = null;
  }
}
