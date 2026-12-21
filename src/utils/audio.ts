export type SoundEffect =
  | 'click'
  | 'shoot'
  | 'dash'
  | 'hit'
  | 'kill'
  | 'hurt'
  | 'pickup'
  | 'collect'
  | 'jump'
  | 'land'
  | 'slide'
  | 'merge'
  | 'drop'
  | 'win'
  | 'end'
  | 'telegraph'
  | 'lap';

export type MusicTheme = 'hub' | 'action' | 'racing' | 'strategy' | 'boss';

const MUTE_STORAGE_KEY = 'studio_muted_v1';
const MUSIC_STORAGE_KEY = 'studio_music_v1';

interface ThemePattern {
  stepMs: number;
  bassNotes: number[];
  leadNotes: number[];
  waveBass: OscillatorType;
  waveLead: OscillatorType;
  baseCutoff: number;
}

const THEME_PATTERNS: Record<MusicTheme, ThemePattern> = {
  hub: {
    stepMs: 210,
    bassNotes: [130.81, 0, 146.83, 0, 164.81, 0, 196.0, 0, 130.81, 0, 146.83, 0, 174.61, 0, 196.0, 0],
    leadNotes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0, 261.63, 329.63, 392.0, 523.25, 440.0, 392.0, 349.23, 329.63],
    waveBass: 'triangle',
    waveLead: 'sine',
    baseCutoff: 950,
  },
  action: {
    stepMs: 130,
    bassNotes: [110, 110, 0, 110, 130.81, 130.81, 0, 123.47, 98, 98, 0, 98, 123.47, 0, 146.83, 130.81],
    leadNotes: [220, 0, 329.63, 261.63, 0, 392, 329.63, 0, 196, 0, 293.66, 246.94, 329.63, 293.66, 261.63, 220],
    waveBass: 'sawtooth',
    waveLead: 'triangle',
    baseCutoff: 1150,
  },
  racing: {
    stepMs: 118,
    bassNotes: [130.81, 0, 130.81, 196, 146.83, 0, 146.83, 220, 164.81, 0, 164.81, 246.94, 146.83, 164.81, 196, 220],
    leadNotes: [523.25, 0, 659.25, 587.33, 523.25, 0, 783.99, 659.25, 587.33, 0, 659.25, 783.99, 880, 783.99, 659.25, 587.33],
    waveBass: 'sawtooth',
    waveLead: 'triangle',
    baseCutoff: 1450,
  },
  strategy: {
    stepMs: 240,
    bassNotes: [110, 0, 0, 164.81, 130.81, 0, 0, 196, 98, 0, 0, 146.83, 123.47, 0, 0, 164.81],
    leadNotes: [329.63, 392, 440, 0, 523.25, 493.88, 392, 0, 293.66, 349.23, 392, 0, 440, 392, 329.63, 293.66],
    waveBass: 'triangle',
    waveLead: 'sine',
    baseCutoff: 1050,
  },
  boss: {
    stepMs: 112,
    bassNotes: [82.41, 82.41, 110, 82.41, 82.41, 123.47, 82.41, 110, 73.42, 73.42, 98, 73.42, 87.31, 98, 110, 123.47],
    leadNotes: [329.63, 0, 392, 440, 493.88, 0, 440, 392, 293.66, 0, 349.23, 392, 440, 493.88, 523.25, 493.88],
    waveBass: 'sawtooth',
    waveLead: 'square',
    baseCutoff: 1750,
  },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private musicEnabled: boolean = true;
  private activeTheme: MusicTheme | null = null;
  private musicIntensity: number = 0.5;
  private musicStep: number = 0;
  private musicTimerId: number | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private gestureUnlockBound = false;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
        const savedMusic = window.localStorage.getItem(MUSIC_STORAGE_KEY);
        this.musicEnabled = savedMusic === null ? true : savedMusic === 'true';
      } catch {
        this.muted = false;
        this.musicEnabled = true;
      }
      this.bindUnlockGesture();
    }
  }

  private bindUnlockGesture(): void {
    if (this.gestureUnlockBound || typeof window === 'undefined') return;
    this.gestureUnlockBound = true;
    const unlock = () => {
      if (this.muted || !this.musicEnabled || !this.activeTheme) return;
      const ctx = this.getContext();
      if (ctx && ctx.state === 'running' && this.musicTimerId === null) {
        this.startSequencer();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, String(value));
      } catch {
        // Ignore storage restrictions
      }
    }
    this.syncMusicPlayback();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  setMusicEnabled(value: boolean): void {
    this.musicEnabled = value;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MUSIC_STORAGE_KEY, String(value));
      } catch {
        // Ignore storage restrictions
      }
    }
    this.syncMusicPlayback();
  }

  toggleMusic(): boolean {
    this.setMusicEnabled(!this.musicEnabled);
    return this.musicEnabled;
  }

  setMusicState(theme: MusicTheme | null, intensity = 0.5): void {
    const clampedIntensity = Math.max(0.15, Math.min(1, intensity));
    const themeChanged = this.activeTheme !== theme;
    this.activeTheme = theme;
    this.musicIntensity = clampedIntensity;

    if (this.musicFilter && this.ctx && theme) {
      const targetCutoff = THEME_PATTERNS[theme].baseCutoff * (0.75 + clampedIntensity * 0.75);
      this.musicFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.2);
    }

    if (themeChanged) {
      this.musicStep = 0;
      this.stopSequencer();
    }
    this.syncMusicPlayback();
  }

  private syncMusicPlayback(): void {
    if (this.muted || !this.musicEnabled || !this.activeTheme) {
      this.stopSequencer();
      return;
    }
    if (this.musicTimerId === null) {
      this.startSequencer();
    }
  }

  private ensureMusicBus(ctx: AudioContext): { gain: GainNode; filter: BiquadFilterNode } {
    if (!this.musicGain || !this.musicFilter) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      filter.Q.value = 0.9;

      const gain = ctx.createGain();
      gain.gain.value = 0.32;

      filter.connect(gain);
      gain.connect(ctx.destination);
      this.musicFilter = filter;
      this.musicGain = gain;
    }
    return { gain: this.musicGain, filter: this.musicFilter };
  }

  private startSequencer(): void {
    if (typeof window === 'undefined' || !this.activeTheme) return;
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    const pattern = THEME_PATTERNS[this.activeTheme];
    const stepMs = Math.max(88, Math.round(pattern.stepMs * (1.06 - this.musicIntensity * 0.16)));

    this.musicTimerId = window.setInterval(() => {
      this.tickMusic();
    }, stepMs);
  }

  private stopSequencer(): void {
    if (this.musicTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
  }

  private tickMusic(): void {
    if (this.muted || !this.musicEnabled || !this.activeTheme) return;
    const ctx = this.getContext(false);
    if (!ctx || ctx.state !== 'running') return;

    const pattern = THEME_PATTERNS[this.activeTheme];
    const { filter } = this.ensureMusicBus(ctx);
    const now = ctx.currentTime;
    const step = this.musicStep % pattern.bassNotes.length;
    this.musicStep = (this.musicStep + 1) % 64;

    const cutoff = pattern.baseCutoff * (0.75 + this.musicIntensity * 0.75);
    filter.frequency.setTargetAtTime(cutoff, now, 0.12);

    const bassFreq = pattern.bassNotes[step];
    if (bassFreq > 0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = pattern.waveBass;
      osc.frequency.setValueAtTime(bassFreq, now);
      const dur = (pattern.stepMs / 1000) * 0.85;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055 + this.musicIntensity * 0.025, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    const leadFreq = pattern.leadNotes[step];
    const playLead = leadFreq > 0 && (this.musicIntensity >= 0.35 || step % 2 === 0);
    if (playLead) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = pattern.waveLead;
      osc.frequency.setValueAtTime(leadFreq, now);
      const dur = (pattern.stepMs / 1000) * 0.72;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.032 + this.musicIntensity * 0.02, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
  }

  private getContext(allowCreate = true): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      if (!allowCreate) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended' && allowCreate) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  play(effect: SoundEffect): void {
    const ctx = this.getContext(true);
    if (!ctx) return;

    if (this.musicEnabled && this.activeTheme && this.musicTimerId === null) {
      this.startSequencer();
    }

    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    const playTone = (
      freqStart: number,
      freqEnd: number,
      duration: number,
      type: OscillatorType,
      gainPeak: number,
      delay = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, freqStart * jitter), now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd * jitter), now + delay + duration);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + duration + 0.02);
    };

    switch (effect) {
      case 'click':
        playTone(540, 380, 0.045, 'triangle', 0.06);
        break;
      case 'shoot':
        playTone(720, 260, 0.08, 'square', 0.04);
        break;
      case 'dash':
        playTone(320, 780, 0.12, 'sawtooth', 0.045);
        break;
      case 'hit':
        playTone(220, 95, 0.07, 'triangle', 0.07);
        break;
      case 'kill':
        playTone(360, 90, 0.14, 'sawtooth', 0.08);
        playTone(540, 180, 0.1, 'triangle', 0.05, 0.02);
        break;
      case 'hurt':
        playTone(170, 62, 0.22, 'sawtooth', 0.11);
        break;
      case 'pickup':
      case 'collect':
        playTone(520, 880, 0.1, 'sine', 0.07);
        playTone(780, 1180, 0.11, 'sine', 0.06, 0.06);
        break;
      case 'jump':
        playTone(260, 520, 0.11, 'triangle', 0.07);
        break;
      case 'land':
        playTone(130, 68, 0.065, 'sine', 0.06);
        break;
      case 'slide':
        playTone(280, 340, 0.05, 'sine', 0.04);
        break;
      case 'merge':
        playTone(440, 660, 0.1, 'triangle', 0.07);
        break;
      case 'drop':
        playTone(320, 145, 0.09, 'triangle', 0.075);
        break;
      case 'telegraph':
        playTone(300, 640, 0.24, 'sine', 0.04);
        break;
      case 'lap':
        playTone(587, 587, 0.09, 'triangle', 0.08, 0);
        playTone(880, 880, 0.16, 'triangle', 0.09, 0.08);
        break;
      case 'win':
        playTone(440, 440, 0.11, 'triangle', 0.08, 0);
        playTone(554, 554, 0.11, 'triangle', 0.08, 0.1);
        playTone(659, 659, 0.14, 'triangle', 0.09, 0.2);
        playTone(880, 880, 0.26, 'triangle', 0.09, 0.32);
        break;
      case 'end':
        playTone(340, 240, 0.16, 'sawtooth', 0.07, 0);
        playTone(240, 130, 0.28, 'sawtooth', 0.07, 0.14);
        break;
    }
  }

  playExtraCue(extraId: string): void {
    const ctx = this.getContext(true);
    if (!ctx) return;

    const now = ctx.currentTime;
    const tone = (
      freqStart: number,
      freqEnd: number,
      duration: number,
      type: OscillatorType,
      gainPeak: number,
      delay = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freqStart), now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + delay + duration);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + duration + 0.02);
    };

    switch (extraId) {
      case 'trail-aurora':
      case 'drift-prism-ice':
      case 'hexa-aurora-crystal':
        tone(660, 1046, 0.12, 'sine', 0.05, 0);
        tone(990, 1320, 0.16, 'triangle', 0.04, 0.04);
        break;
      case 'trail-solar':
        tone(280, 740, 0.14, 'sawtooth', 0.035, 0);
        tone(560, 880, 0.14, 'sine', 0.045, 0.03);
        break;
      case 'arrow-gilded':
        tone(520, 780, 0.1, 'triangle', 0.055, 0);
        tone(1040, 1180, 0.16, 'sine', 0.045, 0.035);
        break;
      case 'car-obsidian':
        tone(180, 620, 0.16, 'sawtooth', 0.035, 0);
        tone(360, 820, 0.14, 'triangle', 0.035, 0.04);
        break;
      case 'chess-marble-obsidian':
        tone(420, 310, 0.09, 'triangle', 0.06, 0);
        tone(840, 620, 0.11, 'sine', 0.035, 0.02);
        break;
      case 'sub-bathysphere-gold':
        tone(880, 1175, 0.18, 'sine', 0.06, 0);
        tone(1320, 990, 0.28, 'triangle', 0.04, 0.06);
        break;
      default:
        tone(580, 880, 0.1, 'sine', 0.05, 0);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
