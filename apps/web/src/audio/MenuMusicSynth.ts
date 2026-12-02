import { clamp } from '../utils/MathUtils';

// D minor tactical progression: Dm -> Bb -> Gm -> A7sus4 (4 bars each = 16-bar evolving phrase)
const CHORD_PROGRESSION = [
  {
    root: 73.42,
    bass: 73.42,
    pad: [146.83, 220.0, 261.63, 329.63],
    arp: [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 329.63, 440.0],
  }, // Dm9
  {
    root: 58.27,
    bass: 58.27,
    pad: [116.54, 174.61, 220.0, 293.66],
    arp: [233.08, 293.66, 349.23, 440.0, 349.23, 293.66, 349.23, 523.25],
  }, // BbMaj7
  {
    root: 49.0,
    bass: 49.0,
    pad: [98.0, 146.83, 174.61, 233.08],
    arp: [196.0, 233.08, 293.66, 349.23, 293.66, 233.08, 261.63, 293.66],
  }, // Gm7
  {
    root: 55.0,
    bass: 55.0,
    pad: [110.0, 164.81, 220.0, 277.18],
    arp: [220.0, 277.18, 329.63, 440.0, 392.0, 329.63, 293.66, 329.63],
  }, // A7 / Asus
] as const;

const BPM = 96;
const STEP_SEC = 60 / BPM / 4; // 16th-note duration (~0.15625s)
const LOOKAHEAD_SEC = 0.16;
const SCHEDULER_INTERVAL_MS = 45;

/**
 * 100% Procedural Web Audio API Main Menu Soundtrack Synthesizer.
 * Generates an evolving 16-bar cinematic tactical score (D minor, 96 BPM)
 * featuring warm analog pads, pulsing sub-bass, delayed crystalline synth arps,
 * and muted cinematic percussion with smooth fade-in / fade-out transitions.
 */
export class MenuMusicSynth {
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private isPlaying = false;
  private enabled = true;
  private volume = 0.55;
  private timerId: number | null = null;
  private nextNoteTime = 0;
  private currentStep = 0; // 0..255 (16 bars * 16 sixteenth-notes)

  public attach(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer | null): void {
    if (this.ctx === ctx && this.musicBus) return;
    this.stopImmediate();
    this.ctx = ctx;
    this.noiseBuffer = noiseBuffer;

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.0001;
    this.musicBus.connect(destination);

    // Subtle atmospheric stereo-style echo delay bus for the lead motif
    this.delayNode = ctx.createDelay(1.0);
    this.delayNode.delayTime.value = STEP_SEC * 3; // dotted-8th tactical echo
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1900;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.34;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.32;

    this.delayNode.connect(delayFilter);
    delayFilter.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    delayFilter.connect(delayWet);
    delayWet.connect(this.musicBus);
  }

  public setSettings(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = clamp(volume, 0, 1);
    if (!this.enabled) {
      this.stop(0.35);
      return;
    }
    if (this.isPlaying && this.ctx && this.musicBus) {
      const target = Math.max(0.0001, this.volume * 0.42);
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  public isRunning(): boolean {
    return this.isPlaying;
  }

  public start(): void {
    if (!this.enabled || !this.ctx || !this.musicBus) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const targetGain = Math.max(0.0001, this.volume * 0.42);

    if (this.isPlaying) {
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(targetGain, now, 0.15);
      return;
    }

    this.isPlaying = true;
    this.currentStep = 0;
    this.nextNoteTime = now + 0.06;

    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(0.0001, now);
    this.musicBus.gain.linearRampToValueAtTime(targetGain, now + 1.15);

    this.scheduler();
    this.timerId = window.setInterval(this.scheduler, SCHEDULER_INTERVAL_MS);
  }

  public stop(fadeSec = 0.5): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx && this.musicBus) {
      const now = this.ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(Math.max(0.0001, this.musicBus.gain.value), now);
      this.musicBus.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.06, fadeSec));
    }
  }

  public stopImmediate(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx && this.musicBus) {
      const now = this.ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setValueAtTime(0.0001, now);
    }
  }

  private scheduler = (): void => {
    if (!this.isPlaying || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Prevent runaway catch-up if tab was throttled
    if (this.nextNoteTime < now - 0.5) {
      this.nextNoteTime = now + 0.05;
    }
    while (this.nextNoteTime < now + LOOKAHEAD_SEC) {
      this.scheduleStep(this.currentStep, this.nextNoteTime);
      this.nextNoteTime += STEP_SEC;
      this.currentStep = (this.currentStep + 1) % 256; // 16-bar phrase
    }
  };

  private scheduleStep(step: number, time: number): void {
    const bar = Math.floor(step / 16); // 0..15
    const stepInBar = step % 16; // 0..15
    const chordIdx = Math.floor(bar / 4) % CHORD_PROGRESSION.length;
    const chord = CHORD_PROGRESSION[chordIdx];

    // 1. Lush Cinematic Pad Swell at the start of every 2-bar section (steps 0 of even bars)
    if (stepInBar === 0 && bar % 2 === 0) {
      this.triggerPadChord(chord.pad, time, STEP_SEC * 32);
    }

    // 2. Deep Sub Drone Hit on beat 1 of each chord change (every 4 bars)
    if (stepInBar === 0 && bar % 4 === 0) {
      this.triggerSubDrone(chord.root, time, STEP_SEC * 48);
    }

    // 3. Tactical Pulsing 16th Bass Line (enters lightly at bar 2, full drive at bar 4+)
    if (bar >= 2) {
      const pulsePattern = [1, 0, 0.55, 0, 0.85, 0, 0.65, 0.4, 1, 0, 0.55, 0, 0.75, 0.45, 0.6, 0];
      const vel = pulsePattern[stepInBar];
      if (vel > 0) {
        const octBoost = stepInBar === 14 ? 2 : 1;
        const barIntensity = bar < 4 ? 0.55 : 1.0;
        this.triggerBassPulse(chord.bass * octBoost, time, vel * barIntensity);
      }
    }

    // 4. Haunting Tactical Synth-Bell Motif (8th-note syncopated melody with echo delay)
    if (stepInBar % 2 === 0) {
      const motifIndex = (stepInBar / 2) % chord.arp.length;
      const playMask = bar % 4 === 3 ? [1, 0, 1, 1, 0, 1, 0, 1] : [1, 0, 0, 1, 1, 0, 1, 0];
      if (playMask[motifIndex]) {
        const freq = chord.arp[motifIndex] * (bar >= 8 && motifIndex === 3 ? 2 : 1);
        this.triggerMotifNote(freq, time, bar >= 8 ? 0.2 : 0.14);
      }
    }

    // 5. Muted Tactical Percussion (Deep kick + crisp filtered metallic tick in bars 4..15)
    if (bar >= 4) {
      if (stepInBar === 0 || stepInBar === 6 || stepInBar === 10) {
        this.triggerKick(time, stepInBar === 0 ? 0.42 : 0.24);
      }
      if (stepInBar === 4 || stepInBar === 12) {
        this.triggerRimClick(time, 0.11);
      }
      if (bar >= 8 && (stepInBar % 2 === 0 || stepInBar === 15)) {
        this.triggerHiHat(time, stepInBar % 4 === 2 ? 0.065 : 0.032);
      }
    }
  }

  private triggerPadChord(freqs: readonly number[], time: number, duration: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(260, time);
    filter.frequency.linearRampToValueAtTime(640, time + duration * 0.45);
    filter.frequency.linearRampToValueAtTime(280, time + duration);
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.11, time + 0.9);
    env.gain.setValueAtTime(0.095, time + duration - 0.9);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.15);

    filter.connect(env);
    env.connect(this.musicBus);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, time);
      osc.detune.setValueAtTime((idx - 1.5) * 5.5, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.2);
    });
  }

  private triggerSubDrone(freq: number, time: number, duration: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.24, time + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + duration + 0.05);
  }

  private triggerBassPulse(freq: number, time: number, velocity: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(760 * velocity + 180, time);
    lp.frequency.exponentialRampToValueAtTime(160, time + STEP_SEC * 0.85);
    lp.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.2 * velocity, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + STEP_SEC * 0.9);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + STEP_SEC);
  }

  private triggerMotifNote(freq: number, time: number, level: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    // Gentle harmonic shimmer an octave above
    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, time);
    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.22, time);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(level, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + STEP_SEC * 3.4);

    osc.connect(g);
    overtone.connect(overtoneGain);
    overtoneGain.connect(g);
    g.connect(this.musicBus);
    if (this.delayNode) {
      g.connect(this.delayNode);
    }

    osc.start(time);
    overtone.start(time);
    osc.stop(time + STEP_SEC * 3.6);
    overtone.stop(time + STEP_SEC * 3.6);
  }

  private triggerKick(time: number, level: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.14);

    const g = ctx.createGain();
    g.gain.setValueAtTime(level, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  private triggerRimClick(time: number, level: number): void {
    if (!this.ctx || !this.musicBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, time);
    bp.Q.value = 2.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(level, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.085);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.musicBus);
    src.start(time);
    src.stop(time + 0.095);
  }

  private triggerHiHat(time: number, level: number): void {
    if (!this.ctx || !this.musicBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6800, time);

    const g = ctx.createGain();
    g.gain.setValueAtTime(level, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicBus);
    src.start(time);
    src.stop(time + 0.045);
  }

  public dispose(): void {
    this.stopImmediate();
    this.musicBus = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.ctx = null;
  }
}
