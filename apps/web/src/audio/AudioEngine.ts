import { ASSET_MANIFEST, type AudioAssetKey } from '../assetSystem/AssetManifest';
import { assetManager } from '../assetSystem/AssetManager';
import type {
  CombatMusicIntensity,
  EnemyArchetype,
  GameSettings,
  PickupType,
  WeaponCategory,
} from '../types/game';
import { clamp } from '../utils/MathUtils';
import { CombatMusicSynth } from './CombatMusicSynth';
import { MenuMusicSynth } from './MenuMusicSynth';

/**
 * Hybrid Real-Sample + Web Audio API Sound Engine.
 * Decodes and plays real open-source WAV/MP3/OGG weapon, explosion, reload,
 * melee, footstep, pickup, hitmarker, UI, and ambient audio samples from /assets/audio/,
 * falling back seamlessly to Web Audio synthesis if a sample is still decoding.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private decodedBuffers: Partial<Record<AudioAssetKey, AudioBuffer>> = {};
  private sampleDecodeStarted = false;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;
  private volume = 0.75;
  private muted = false;
  private menuMusicEnabled = true;
  private combatMusicEnabled = true;
  private musicVolume = 0.55;
  private menuMusicDesired = false;
  private combatMusicDesired = false;
  private combatMusicIntensity: CombatMusicIntensity = 'calm';
  private menuMusic = new MenuMusicSynth();
  private combatMusic = new CombatMusicSynth();
  private lastVoiceMs = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onUserGesture, { passive: true });
      window.addEventListener('keydown', this.onUserGesture, { passive: true });
      window.addEventListener('touchstart', this.onUserGesture, { passive: true });
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private onUserGesture = (): void => {
    this.unlock();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.menuMusic.stop(0.2);
      this.combatMusic.stop(0.2);
      this.syncAmbientTrack();
    } else {
      if (this.menuMusicDesired) this.syncMenuMusicPlayback();
      if (this.combatMusicDesired) this.syncCombatMusicPlayback();
      this.syncAmbientTrack();
    }
  };

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.menuMusic.attach(this.ctx, this.masterGain, this.noiseBuffer);
      this.menuMusic.setSettings(this.menuMusicEnabled, this.musicVolume);
      this.combatMusic.attach(this.ctx, this.masterGain, this.noiseBuffer);
      this.combatMusic.setSettings(this.combatMusicEnabled, this.musicVolume);
      this.preloadAndDecodeSamples();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => {
          this.syncMenuMusicPlayback();
          this.syncCombatMusicPlayback();
        })
        .catch(() => {
          // Ignore resume errors before user gesture
        });
    } else {
      this.syncMenuMusicPlayback();
      this.syncCombatMusicPlayback();
    }
  }

  private preloadAndDecodeSamples(): void {
    if (this.sampleDecodeStarted || !this.ctx) return;
    this.sampleDecodeStarted = true;
    const ctx = this.ctx;
    for (const key of Object.keys(ASSET_MANIFEST.audio) as AudioAssetKey[]) {
      void assetManager
        .fetchAudioBytes(key)
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((decoded) => {
          this.decodedBuffers[key] = decoded;
          if (key === 'musicAmbient' && this.menuMusicDesired) {
            this.syncAmbientTrack();
          }
        })
        .catch(() => {
          // Graceful fallback to procedural synth
        });
    }
  }

  private playSample(
    key: AudioAssetKey,
    opts: { gain?: number; rate?: number; filterHz?: number; jitter?: number } = {},
  ): boolean {
    const buf = this.decodedBuffers[key];
    if (!buf || !this.ctx || !this.masterGain) return false;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const jitterAmt = opts.jitter ?? 0.06;
    const rate = (opts.rate ?? 1.0) * (1 + (Math.random() - 0.5) * 2 * jitterAmt);
    src.playbackRate.setValueAtTime(clamp(rate, 0.3, 2.5), now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(clamp(opts.gain ?? 0.5, 0.01, 1.4), now);

    if (opts.filterHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(opts.filterHz, now);
      src.connect(filter);
      filter.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.masterGain);
    src.start(now);
    return true;
  }

  private syncAmbientTrack(): void {
    const shouldPlay =
      this.menuMusicDesired &&
      this.menuMusicEnabled &&
      !this.muted &&
      !document.hidden &&
      Boolean(this.ctx && this.masterGain && this.ctx.state === 'running');
    const buf = this.decodedBuffers.musicAmbient;

    if (!shouldPlay || !buf || !this.ctx || !this.masterGain) {
      if (this.ambientSource) {
        try {
          this.ambientSource.stop();
        } catch {
          // Already stopped
        }
        this.ambientSource.disconnect();
        this.ambientSource = null;
      }
      if (this.ambientGain) {
        this.ambientGain.disconnect();
        this.ambientGain = null;
      }
      return;
    }

    if (this.ambientSource && this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(this.musicVolume * 0.22, this.ctx.currentTime, 0.15);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(this.musicVolume * 0.22, this.ctx.currentTime + 1.2);
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.ambientSource = src;
    this.ambientGain = gain;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.02,
      );
    }
    this.syncMenuMusicPlayback();
    this.syncCombatMusicPlayback();
  }

  public applySettings(
    settings: Pick<GameSettings, 'masterVolume' | 'muted'> &
      Partial<Pick<GameSettings, 'menuMusicEnabled' | 'musicVolume' | 'combatMusicEnabled'>>,
  ): void {
    this.setVolume(settings.masterVolume);
    this.setMuted(settings.muted);
    if (typeof settings.menuMusicEnabled === 'boolean') {
      this.menuMusicEnabled = settings.menuMusicEnabled;
    }
    if (typeof settings.combatMusicEnabled === 'boolean') {
      this.combatMusicEnabled = settings.combatMusicEnabled;
    }
    if (typeof settings.musicVolume === 'number') {
      this.musicVolume = clamp(settings.musicVolume, 0, 1);
    }
    this.menuMusic.setSettings(this.menuMusicEnabled, this.musicVolume);
    this.combatMusic.setSettings(this.combatMusicEnabled, this.musicVolume);
    this.syncMenuMusicPlayback();
    this.syncCombatMusicPlayback();
  }

  public setMenuMusicActive(active: boolean): void {
    this.menuMusicDesired = active;
    if (active) {
      this.combatMusicDesired = false;
      this.combatMusic.stop(0.35);
      this.unlock();
      this.syncMenuMusicPlayback();
    } else {
      this.menuMusic.stop(0.55);
    }
  }

  public setCombatMusicState(active: boolean, intensity: CombatMusicIntensity = 'calm'): void {
    this.combatMusicDesired = active;
    this.combatMusicIntensity = intensity;
    this.combatMusic.setIntensity(intensity);
    if (active) {
      this.menuMusicDesired = false;
      this.menuMusic.stop(0.35);
      this.syncCombatMusicPlayback();
    } else {
      this.combatMusic.stop(0.45);
    }
  }

  public isMenuMusicPlaying(): boolean {
    return this.menuMusic.isRunning();
  }

  private syncMenuMusicPlayback(): void {
    if (!this.menuMusicDesired || !this.menuMusicEnabled || this.muted || document.hidden) {
      this.menuMusic.stop(0.35);
      this.syncAmbientTrack();
      return;
    }
    if (this.ctx && this.masterGain && this.ctx.state === 'running') {
      this.menuMusic.attach(this.ctx, this.masterGain, this.noiseBuffer);
      this.menuMusic.setSettings(this.menuMusicEnabled, this.musicVolume);
      this.menuMusic.start();
      this.syncAmbientTrack();
    }
  }

  private syncCombatMusicPlayback(): void {
    if (!this.combatMusicDesired || !this.combatMusicEnabled || this.muted || document.hidden) {
      this.combatMusic.stop(0.35);
      return;
    }
    if (this.ctx && this.masterGain && this.ctx.state === 'running') {
      this.combatMusic.attach(this.ctx, this.masterGain, this.noiseBuffer);
      this.combatMusic.setSettings(this.combatMusicEnabled, this.musicVolume);
      this.combatMusic.setIntensity(this.combatMusicIntensity);
      this.combatMusic.start();
    }
  }

  private ready(): boolean {
    return Boolean(
      this.ctx && this.masterGain && this.noiseBuffer && !this.muted && this.volume > 0.001,
    );
  }

  public playWeaponShot(category: WeaponCategory, suppressed = false): void {
    if (!this.ready()) return;
    if (suppressed) {
      if (this.playSample('shotSuppressed', { gain: 0.44, rate: 1.04, jitter: 0.06 })) {
        return;
      }
      if (this.playSample('shotPlasma', { gain: 0.24, rate: 1.55, filterHz: 2400, jitter: 0.08 })) {
        return;
      }
    } else {
      const sampleMap: Record<WeaponCategory, { key: AudioAssetKey; gain: number; rate: number }> =
        {
          assault: { key: 'shotRifle', gain: 0.56, rate: 1.02 },
          smg: { key: 'shotRifle', gain: 0.42, rate: 1.32 },
          shotgun: { key: 'shotShotgun', gain: 0.72, rate: 0.96 },
          sniper: { key: 'shotSniper', gain: 0.74, rate: 0.88 },
          lmg: { key: 'shotRifle', gain: 0.62, rate: 0.84 },
          pistol: { key: 'shotRifle', gain: 0.44, rate: 1.2 },
        };
      const cfg = sampleMap[category];
      if (this.playSample(cfg.key, { gain: cfg.gain, rate: cfg.rate, jitter: 0.07 })) {
        return;
      }
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;

    if (suppressed) {
      // Crisp pneumatic suppressed thwip + soft bolt
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.noiseBuffer!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600 * jitter, now);
      bp.Q.value = 1.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      hiss.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain!);
      hiss.start(now);
      hiss.stop(now + 0.07);

      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(240 * jitter, now);
      thump.frequency.exponentialRampToValueAtTime(68, now + 0.05);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.22, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      thump.connect(tg);
      tg.connect(this.masterGain!);
      thump.start(now);
      thump.stop(now + 0.06);
      return;
    }

    const profiles: Record<
      WeaponCategory,
      {
        crackFreq: number;
        crackDur: number;
        thumpStart: number;
        thumpEnd: number;
        thumpGain: number;
        crackGain: number;
      }
    > = {
      assault: {
        crackFreq: 1750,
        crackDur: 0.13,
        thumpStart: 165,
        thumpEnd: 42,
        thumpGain: 0.52,
        crackGain: 0.45,
      },
      smg: {
        crackFreq: 2350,
        crackDur: 0.085,
        thumpStart: 210,
        thumpEnd: 65,
        thumpGain: 0.36,
        crackGain: 0.36,
      },
      shotgun: {
        crackFreq: 920,
        crackDur: 0.28,
        thumpStart: 120,
        thumpEnd: 26,
        thumpGain: 0.78,
        crackGain: 0.65,
      },
      sniper: {
        crackFreq: 1450,
        crackDur: 0.34,
        thumpStart: 140,
        thumpEnd: 24,
        thumpGain: 0.75,
        crackGain: 0.68,
      },
      lmg: {
        crackFreq: 1320,
        crackDur: 0.15,
        thumpStart: 138,
        thumpEnd: 34,
        thumpGain: 0.58,
        crackGain: 0.48,
      },
      pistol: {
        crackFreq: 2100,
        crackDur: 0.095,
        thumpStart: 220,
        thumpEnd: 58,
        thumpGain: 0.42,
        crackGain: 0.4,
      },
    };
    const p = profiles[category];

    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(p.crackFreq * jitter, now);
    filter.Q.value = category === 'shotgun' ? 0.55 : 0.85;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(p.crackGain, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + p.crackDur);
    crack.connect(filter);
    filter.connect(cg);
    cg.connect(this.masterGain!);
    crack.start(now);
    crack.stop(now + p.crackDur + 0.02);

    const thump = ctx.createOscillator();
    thump.type = category === 'sniper' || category === 'shotgun' ? 'sawtooth' : 'triangle';
    thump.frequency.setValueAtTime(p.thumpStart * jitter, now);
    thump.frequency.exponentialRampToValueAtTime(
      p.thumpEnd,
      now + Math.min(0.18, p.crackDur * 0.8),
    );
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 380;
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(p.thumpGain, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.22, p.crackDur * 0.9));
    thump.connect(lowpass);
    lowpass.connect(tg);
    tg.connect(this.masterGain!);
    thump.start(now);
    thump.stop(now + Math.min(0.24, p.crackDur));
  }

  public playRifleShot(): void {
    this.playWeaponShot('assault', false);
  }

  public playDryFire(): void {
    if (!this.ready()) return;
    if (this.playSample('uiClick', { gain: 0.35, rate: 1.35, jitter: 0.04 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1250, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playEmptyClick(): void {
    this.playDryFire();
  }

  public playWeaponSwitch(): void {
    if (!this.ready()) return;
    if (this.playSample('weaponSwitch', { gain: 0.42, rate: 1.05, jitter: 0.05 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.06);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playAdsToggle(zoomIn: boolean): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(zoomIn ? 380 : 520, now);
    osc.frequency.exponentialRampToValueAtTime(zoomIn ? 540 : 320, now + 0.055);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playZoomStep(stepIndex: number): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const base = 620 + stepIndex * 180;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.045);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playReloadStage(stage: 'magOut' | 'magIn' | 'bolt'): void {
    if (!this.ready()) return;
    const sampleKey: AudioAssetKey =
      stage === 'magOut' ? 'reloadOut' : stage === 'magIn' ? 'reloadIn' : 'reloadBolt';
    if (this.playSample(sampleKey, { gain: 0.48, rate: 1.0, jitter: 0.04 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    if (stage === 'magOut') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.09);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else if (stage === 'magIn') {
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.06);
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.08);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    }
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playReloadStart(): void {
    this.playReloadStage('magOut');
  }

  public playReloadEnd(): void {
    this.playReloadStage('bolt');
  }

  public playGrenadeThrow(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  public playGrenadeBounce(): void {
    if (!this.ready()) return;
    if (this.playSample('grenadeBounce', { gain: 0.34, rate: 1.25, jitter: 0.1 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1150, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playExplosion(distance = 12): void {
    if (!this.ready()) return;
    const att = clamp(1 - distance / 65, 0.22, 1.0);
    const sampleKey: AudioAssetKey = distance < 8 ? 'explosion' : 'barrelExplode';
    if (this.playSample(sampleKey, { gain: 0.82 * att, rate: 0.94, jitter: 0.08 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Deep sub-bass detonation boom
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.55);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.85 * att, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    sub.connect(sg);
    sg.connect(this.masterGain!);
    sub.start(now);
    sub.stop(now + 0.62);

    // Broadband blast debris roar
    const roar = ctx.createBufferSource();
    roar.buffer = this.noiseBuffer!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.72);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.72 * att, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    roar.connect(lp);
    lp.connect(rg);
    rg.connect(this.masterGain!);
    roar.start(now);
    roar.stop(now + 0.78);
  }

  public playFlashbang(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const crack = ctx.createOscillator();
    crack.type = 'sine';
    crack.frequency.setValueAtTime(3400, now);
    crack.frequency.exponentialRampToValueAtTime(2800, now + 0.45);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.24, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    crack.connect(cg);
    cg.connect(this.masterGain!);
    crack.start(now);
    crack.stop(now + 0.52);
  }

  public playSmokeHiss(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer!;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    hiss.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain!);
    hiss.start(now);
    hiss.stop(now + 0.95);
  }

  public playSmokeDeploy(): void {
    this.playSmokeHiss();
  }

  public playThermiteIgnite(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const sizzle = ctx.createBufferSource();
    sizzle.buffer = this.noiseBuffer!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2800;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    sizzle.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain!);
    sizzle.start(now);
    sizzle.stop(now + 0.72);
  }

  public playStorePurchase(): void {
    if (!this.ready()) return;
    if (this.playSample('uiConfirm', { gain: 0.45, rate: 1.05, jitter: 0.02 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const notes = [587.33, 880];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18, now + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.14);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.15);
    });
  }

  public playStoreBuy(): void {
    this.playStorePurchase();
  }

  public playFootstep(isSprint: boolean): void {
    if (!this.ready()) return;
    if (
      this.playSample('footstep', {
        gain: isSprint ? 0.24 : 0.15,
        rate: isSprint ? 1.15 : 0.92,
        filterHz: isSprint ? 750 : 520,
        jitter: 0.12,
      })
    ) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = (isSprint ? 420 : 290) * (0.9 + Math.random() * 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isSprint ? 0.18 : 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.08);
  }

  public playJump(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playLand(impactIntensity: number): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const strength = clamp(impactIntensity, 0.25, 1.0);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.11);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playHitMarker(isHeadshot: boolean, isKill = false): void {
    if (!this.ready()) return;
    if (
      this.playSample('hitmarker', {
        gain: isKill ? 0.55 : isHeadshot ? 0.48 : 0.34,
        rate: isHeadshot ? 1.45 : isKill ? 1.25 : 1.0,
        jitter: 0.04,
      })
    ) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHeadshot ? 2450 : 1650, now);
    osc.frequency.exponentialRampToValueAtTime(isHeadshot ? 1900 : 1100, now + 0.055);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isHeadshot ? 0.28 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.065);

    if (isKill) {
      const killOsc = ctx.createOscillator();
      killOsc.type = 'triangle';
      killOsc.frequency.setValueAtTime(980, now + 0.035);
      killOsc.frequency.exponentialRampToValueAtTime(1480, now + 0.12);
      const killGain = ctx.createGain();
      killGain.gain.setValueAtTime(0.24, now + 0.035);
      killGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      killOsc.connect(killGain);
      killGain.connect(this.masterGain!);
      killOsc.start(now + 0.035);
      killOsc.stop(now + 0.15);
    }
  }

  public playKillConfirm(): void {
    this.playHitMarker(true, true);
  }

  public playEnemyWindup(archetype: EnemyArchetype, distance: number): void {
    if (!this.ready()) return;
    const att = clamp(1 - distance / 55, 0.15, 1);
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = archetype === 'marksman' || archetype === 'drone' ? 'sine' : 'sawtooth';
    const startFreq =
      archetype === 'marksman'
        ? 640
        : archetype === 'drone'
          ? 760
          : archetype === 'heavy'
            ? 260
            : archetype === 'rusher'
              ? 380
              : 480;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.45, now + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11 * att, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playEnemyShot(distance: number): void {
    if (!this.ready()) return;
    const att = clamp(1 - distance / 60, 0.12, 0.85);
    if (
      this.playSample('shotRifle', {
        gain: 0.36 * att,
        rate: 0.82,
        filterHz: clamp(2200 - distance * 25, 650, 2200),
        jitter: 0.1,
      })
    ) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950 * (0.9 + Math.random() * 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32 * att, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.12);
  }

  public playPlayerHurt(): void {
    if (!this.ready()) return;
    if (this.playSample('playerHurt', { gain: 0.5, rate: 0.98, jitter: 0.08 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playPickup(type: PickupType): void {
    if (!this.ready()) return;
    const rateMap: Record<PickupType, number> = {
      medkit: 1.05,
      armor: 0.92,
      ammo: 1.0,
      grenade: 0.88,
      credits: 1.25,
      overdrive: 1.3,
      quad_damage: 1.18,
      gadget_pack: 1.12,
      adrenaline: 1.22,
      intel_cache: 1.35,
    };
    if (this.playSample('pickup', { gain: 0.45, rate: rateMap[type] ?? 1.0, jitter: 0.03 })) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const map: Record<PickupType, number[]> = {
      medkit: [523.25, 659.25, 783.99],
      armor: [392, 523.25, 659.25],
      ammo: [440, 587.33],
      grenade: [349.23, 466.16],
      credits: [783.99, 1046.5, 1318.5],
      overdrive: [440, 659.25, 880, 1174.66],
      quad_damage: [330, 493.88, 659.25, 987.77],
      gadget_pack: [587.33, 880, 1174.66],
      adrenaline: [523.25, 783.99, 1046.5],
      intel_cache: [659.25, 987.77, 1318.5, 1567.98],
    };
    const notes = map[type] ?? map.ammo;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = type === 'overdrive' || type === 'quad_damage' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.15);
    });
  }

  public playWaveClear(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [330, 440, 554.37, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.15, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.38);
    });
  }

  public playVictory(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.7);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.72);
    });
  }

  public playDefeat(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [220, 196, 155.56].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.14, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.45);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.48);
    });
  }

  public playMeleeSlash(): void {
    if (!this.ready()) return;
    if (this.playSample('melee', { gain: 0.55, rate: 1.08, jitter: 0.08 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.14);
    bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  public playSlideWhoosh(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(920, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.42);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    noise.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.48);
  }

  public playCrateBreak(): void {
    if (!this.ready()) return;
    if (this.playSample('woodBreak', { gain: 0.58, rate: 1.0, jitter: 0.08 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, now);
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain!);
    noise.start(now);
    noise.stop(now + 0.26);
  }

  public playGlassShatter(): void {
    if (!this.ready()) return;
    if (this.playSample('glassShatter', { gain: 0.62, rate: 1.02, jitter: 0.08 })) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const freqs = [2850, 3620, 4480, 5120];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f + Math.random() * 250, now + idx * 0.015);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, now + idx * 0.015 + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, now + idx * 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.015 + 0.16);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.015);
      osc.stop(now + idx * 0.015 + 0.17);
    });
  }

  public playBeamShot(): void {
    if (!this.ready()) return;
    if (this.playSample('shotBeam', { gain: 0.36, rate: 1.05, jitter: 0.05 })) return;
    this.playWeaponShot('assault', true);
  }

  public playMissileLock(locked = false): void {
    if (!this.ready()) return;
    if (
      this.playSample('missileLock', {
        gain: locked ? 0.52 : 0.32,
        rate: locked ? 1.35 : 0.95,
        jitter: 0.02,
      })
    ) {
      return;
    }
    this.playDefuseBeep();
  }

  public playRicochet(): void {
    if (!this.ready()) return;
    this.playSample('ricochet', { gain: 0.42, rate: 1.05, jitter: 0.12 });
  }

  public playShieldBlock(): void {
    if (!this.ready()) return;
    if (this.playSample('shieldBlock', { gain: 0.56, rate: 1.0, jitter: 0.08 })) return;
    this.playRicochet();
  }

  public playArmorPlate(): void {
    if (!this.ready()) return;
    this.playSample('armorPlate', { gain: 0.54, rate: 1.0, jitter: 0.04 });
  }

  public playArmorBreak(): void {
    if (!this.ready()) return;
    this.playSample('armorBreak', { gain: 0.62, rate: 1.0, jitter: 0.06 });
  }

  public playGrappleZip(): void {
    if (!this.ready()) return;
    this.playSample('grappleZip', { gain: 0.52, rate: 1.05, jitter: 0.05 });
  }

  public playDroneHum(): void {
    if (!this.ready()) return;
    this.playSample('droneHum', { gain: 0.35, rate: 1.0, jitter: 0.04 });
  }

  public playJetFlyby(): void {
    if (!this.ready()) return;
    this.playSample('jetFlyby', { gain: 0.68, rate: 1.0, jitter: 0.04 });
  }

  public playEmpBlast(): void {
    if (!this.ready()) return;
    if (this.playSample('empBlast', { gain: 0.72, rate: 1.0, jitter: 0.04 })) return;
    this.playOrbitalWarning();
  }

  public playBreachBlast(): void {
    if (!this.ready()) return;
    if (this.playSample('breachBlast', { gain: 0.82, rate: 0.96, jitter: 0.04 })) return;
    this.playExplosion(2);
  }

  public playRadioCallout(): void {
    if (!this.ready()) return;
    this.playSample('radioCallout', { gain: 0.44, rate: 1.0, jitter: 0.03 });
  }

  public playSurfaceFootstep(
    isSprint: boolean,
    surface: 'concrete' | 'snow' | 'grass' | 'wood' = 'concrete',
  ): void {
    if (!this.ready()) return;
    const keyMap: Record<'concrete' | 'snow' | 'grass' | 'wood', AudioAssetKey> = {
      concrete: 'footstepConcrete',
      snow: 'footstepSnow',
      grass: 'footstepGrass',
      wood: 'footstepWood',
    };
    const key = keyMap[surface];
    if (
      this.playSample(key, {
        gain: isSprint ? 0.34 : 0.22,
        rate: isSprint ? 1.12 : 0.96,
        jitter: 0.1,
      })
    ) {
      return;
    }
    this.playSample('footstep', {
      gain: isSprint ? 0.32 : 0.2,
      rate: isSprint ? 1.15 : 0.95,
      jitter: 0.1,
    });
  }

  public playVoiceCallout(
    key: Extract<
      AudioAssetKey,
      | 'voFireInTheHole'
      | 'voReloading'
      | 'voTargetDestroyed'
      | 'voTargetEngaged'
      | 'voGoGoGo'
      | 'voHold'
      | 'voCoverMe'
      | 'voMedic'
      | 'voSuppressingFire'
      | 'voBackup'
      | 'voLookOut'
      | 'voMissionCompleted'
      | 'voMissionFailed'
      | 'voObjectiveAchieved'
      | 'voPowerUp'
      | 'voMultiKill'
      | 'voFinalRound'
      | 'voPrepare'
    >,
    force = false,
  ): void {
    if (!this.ready()) return;
    const nowMs = performance.now();
    if (!force && nowMs - this.lastVoiceMs < 2400) return;
    if (this.playSample(key, { gain: 0.62, rate: 1.0, jitter: 0.02 })) {
      this.lastVoiceMs = nowMs;
    }
  }

  public playTurretShot(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.055);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playUavPing(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.24);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.26);
    });
  }

  public playClaymoreTrip(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1850, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playOrbitalWarning(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 1.1);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 1.18);
  }

  public playOrbitalImpact(): void {
    this.playExplosion(2);
  }

  public playBossRoar(): void {
    if (!this.ready()) return;
    if (this.playSample('shotLauncher', { gain: 0.72, rate: 0.48, filterHz: 600, jitter: 0.04 })) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.85);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.95);
  }

  public playDefuseBeep(): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playDefuseComplete(): void {
    this.playWaveClear();
  }

  public playNvgToggle(enabled: boolean): void {
    if (!this.ready()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(enabled ? 420 : 1200, now);
    osc.frequency.exponentialRampToValueAtTime(enabled ? 2200 : 320, now + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.masterGain!);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onUserGesture);
      window.removeEventListener('keydown', this.onUserGesture);
      window.removeEventListener('touchstart', this.onUserGesture);
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.ambientSource) {
      try {
        this.ambientSource.stop();
      } catch {
        // Ignore stop errors
      }
      this.ambientSource.disconnect();
      this.ambientSource = null;
    }
    this.ambientGain?.disconnect();
    this.ambientGain = null;
    this.menuMusic.dispose();
    this.combatMusic.dispose();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
