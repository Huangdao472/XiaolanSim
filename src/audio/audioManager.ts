export type MusicScene = "menu" | "game" | "editor";

export type SfxName =
  | "click"
  | "select"
  | "station"
  | "dispatch"
  | "arrive"
  | "notification"
  | "task"
  | "warning"
  | "error"
  | "complete"
  | "toggleOn"
  | "toggleOff"
  | "modalOpen"
  | "modalClose"
  | "hover"
  | "speed"
  | "editorPlace"
  | "editorUndo";

const BGM_VOLUME: Record<MusicScene, number> = {
  menu: 0.28,
  game: 0.22,
  editor: 0.2,
};

const SYNTH_MAX_GAIN = 0.7;
const FALLBACK_SFX_MAX_VOLUME = 0.45;

const FALLBACK_OGG_SFX = new Set<SfxName>([
  "click",
  "select",
  "station",
  "dispatch",
  "arrive",
  "notification",
  "task",
  "warning",
  "error",
  "complete",
]);

const PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
];

class AudioManager {
  private readonly tracks: Record<MusicScene, HTMLAudioElement> | null = null;
  private readonly pools = new Map<SfxName, HTMLAudioElement[]>();
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private scene: MusicScene = "menu";
  private musicEnabled = true;
  private soundEnabled = true;
  private musicVolume = 0.8;
  private soundVolume = 0.8;
  private unlocked = false;
  private lastHoverAt = 0;
  private fadeFrames = new Map<HTMLAudioElement, number>();
  private musicTransition = 0;
  private backgroundSuspended = false;
  private resumeMusicOnForeground = false;

  constructor() {
    if (typeof window === "undefined" || typeof Audio === "undefined") return;
    this.tracks = {
      menu: this.createTrack("menu-theme.ogg", "auto"),
      game: this.createTrack("game-theme.ogg", "none"),
      editor: this.createTrack("editor-theme.ogg", "none"),
    };
    window.addEventListener("pointerdown", this.unlock, { once: true, capture: true });
    window.addEventListener("keydown", this.unlock, { once: true, capture: true });
  }

  private createTrack(file: string, preload: HTMLAudioElement["preload"] = "auto") {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/bgm/${file}`);
    audio.loop = true;
    audio.preload = preload;
    audio.volume = 0;
    return audio;
  }

  private createSfx(name: SfxName) {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/sfx/${name}.ogg`);
    audio.preload = "auto";
    audio.volume = Math.max(0, Math.min(1, FALLBACK_SFX_MAX_VOLUME * this.soundVolume));
    return audio;
  }

  private ensureSynth(): { ctx: AudioContext; out: GainNode } | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        const ctx = new AudioCtx();
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 4200;
        filter.Q.value = 0.55;

        const gain = ctx.createGain();
        gain.gain.value = SYNTH_MAX_GAIN * this.soundVolume;

        gain.connect(filter);
        filter.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = gain;
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.masterGain ? { ctx: this.ctx, out: this.masterGain } : null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      // Gentle pink-tinted noise so air whooshes sound warm instead of hissy.
      last = last * 0.72 + white * 0.28;
      data[i] = last;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private unlock = () => {
    this.unlocked = true;
    this.ensureSynth();
    if (this.musicEnabled) void this.playCurrentTrack();
  };

  private activeTrack() {
    return this.tracks ? this.tracks[this.scene] : null;
  }

  private targetMusicVolume(scene: MusicScene) {
    return Math.max(0, Math.min(1, BGM_VOLUME[scene] * this.musicVolume));
  }

  private async playCurrentTrack() {
    const active = this.activeTrack();
    if (!active || !this.tracks || this.backgroundSuspended) return;
    active.preload = "auto";
    for (const track of Object.values(this.tracks)) {
      if (track !== active) track.pause();
    }
    try {
      await active.play();
      this.fadeTrack(active, this.targetMusicVolume(this.scene));
    } catch {
      // Browsers may still wait for the next direct user interaction.
    }
  }

  private fadeTrack(audio: HTMLAudioElement, target: number) {
    const previousFrame = this.fadeFrames.get(audio);
    if (previousFrame !== undefined) cancelAnimationFrame(previousFrame);
    const startedAt = performance.now();
    const initial = audio.volume;
    const duration = 650;
    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      audio.volume = Math.max(0, Math.min(1, initial + (target - initial) * progress));
      if (progress < 1) {
        this.fadeFrames.set(audio, requestAnimationFrame(step));
      } else if (target === 0) {
        audio.pause();
        this.fadeFrames.delete(audio);
      } else {
        this.fadeFrames.delete(audio);
      }
    };
    this.fadeFrames.set(audio, requestAnimationFrame(step));
  }

  setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (!this.tracks) return;
    if (!enabled) {
      this.resumeMusicOnForeground = false;
      for (const track of Object.values(this.tracks)) this.fadeTrack(track, 0);
      return;
    }
    if (this.backgroundSuspended) {
      this.resumeMusicOnForeground = this.unlocked;
      return;
    }
    if (this.unlocked) void this.playCurrentTrack();
  }

  setSoundEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
  }

  setMusicVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
    this.musicVolume = clamped;
    const active = this.activeTrack();
    if (!active || !this.musicEnabled || this.backgroundSuspended) return;
    const activeFade = this.fadeFrames.get(active);
    if (activeFade !== undefined) {
      cancelAnimationFrame(activeFade);
      this.fadeFrames.delete(active);
    }
    if (!active.paused) {
      active.volume = this.targetMusicVolume(this.scene);
    }
  }

  setSoundVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
    this.soundVolume = clamped;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(SYNTH_MAX_GAIN * clamped, this.ctx.currentTime);
    }
    const fallbackVol = Math.max(0, Math.min(1, FALLBACK_SFX_MAX_VOLUME * clamped));
    for (const pool of this.pools.values()) {
      for (const audio of pool) {
        audio.volume = fallbackVol;
      }
    }
  }

  suspendForBackground() {
    if (this.backgroundSuspended) return;
    this.backgroundSuspended = true;
    for (const frame of this.fadeFrames.values()) {
      cancelAnimationFrame(frame);
    }
    this.fadeFrames.clear();
    const active = this.activeTrack();
    this.resumeMusicOnForeground = Boolean(
      active && !active.paused && this.musicEnabled && this.unlocked,
    );
    if (this.tracks) {
      for (const track of Object.values(this.tracks)) {
        track.pause();
      }
    }
    if (this.ctx && this.ctx.state === "running") {
      void this.ctx.suspend().catch(() => {});
    }
  }

  resumeFromBackground() {
    if (!this.backgroundSuspended) return;
    this.backgroundSuspended = false;
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    const shouldResume = this.resumeMusicOnForeground;
    this.resumeMusicOnForeground = false;
    if (shouldResume && this.musicEnabled && this.unlocked) {
      void this.playCurrentTrack();
    }
  }

  setScene(scene: MusicScene) {
    if (this.scene === scene) return;
    this.musicTransition += 1;
    const transition = this.musicTransition;
    const previous = this.activeTrack();
    this.scene = scene;
    const next = this.activeTrack();
    if (!next) return;
    next.preload = "auto";
    next.currentTime = 0;
    next.volume = 0;
    if (!this.musicEnabled || !this.unlocked || !this.tracks || this.backgroundSuspended) return;

    for (const track of Object.values(this.tracks)) {
      if (track !== next) this.fadeTrack(track, 0);
    }
    void next
      .play()
      .then(() => {
        if (transition === this.musicTransition) {
          this.fadeTrack(next, this.targetMusicVolume(scene));
        }
      })
      .catch(() => {});
    if (previous && previous !== next) this.fadeTrack(previous, 0);
  }

  /**
   * Plays a warm marimba/bell-like acoustic voice with soft attack and harmonic overtone.
   */
  private playTone(
    ctx: AudioContext,
    out: GainNode,
    opts: {
      freq: number;
      endFreq?: number;
      start?: number;
      duration: number;
      gain: number;
      type?: OscillatorType;
      overtone?: number;
      overtoneRatio?: number;
      attack?: number;
    },
  ) {
    const t0 = ctx.currentTime + (opts.start ?? 0);
    const attack = opts.attack ?? 0.006;
    const end = t0 + Math.max(attack + 0.015, opts.duration);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(opts.freq, t0);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), end);
    }

    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(opts.gain, t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(env);
    env.connect(out);
    osc.start(t0);
    osc.stop(end + 0.02);

    if (opts.overtone && opts.overtone > 0) {
      const ov = ctx.createOscillator();
      const ovEnv = ctx.createGain();
      const ratio = opts.overtoneRatio ?? 2;
      ov.type = "sine";
      ov.frequency.setValueAtTime(opts.freq * ratio, t0);
      if (opts.endFreq !== undefined) {
        ov.frequency.exponentialRampToValueAtTime(Math.max(80, opts.endFreq * ratio), end);
      }
      const ovEnd = t0 + Math.max(attack + 0.01, opts.duration * 0.58);
      ovEnv.gain.setValueAtTime(0.0001, t0);
      ovEnv.gain.linearRampToValueAtTime(opts.gain * opts.overtone, t0 + attack);
      ovEnv.gain.exponentialRampToValueAtTime(0.0001, ovEnd);
      ov.connect(ovEnv);
      ovEnv.connect(out);
      ov.start(t0);
      ov.stop(ovEnd + 0.02);
    }
  }

  /**
   * Plays a soft filtered air puff / whoosh for graceful modal & page transitions.
   */
  private playAir(
    ctx: AudioContext,
    out: GainNode,
    opts: { startFreq: number; endFreq: number; duration: number; gain: number; start?: number; q?: number },
  ) {
    const t0 = ctx.currentTime + (opts.start ?? 0);
    const end = t0 + opts.duration;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = opts.q ?? 1.4;
    filter.frequency.setValueAtTime(opts.startFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, opts.endFreq), end);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(opts.gain, t0 + opts.duration * 0.28);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    source.connect(filter);
    filter.connect(env);
    env.connect(out);
    source.start(t0);
    source.stop(end + 0.02);
  }

  private playSynthesized(name: SfxName, pitchStep = 0): boolean {
    const synth = this.ensureSynth();
    if (!synth) return false;
    const { ctx, out } = synth;

    switch (name) {
      case "click": {
        // Warm cushioned wooden tap — crisp and subtle
        this.playTone(ctx, out, {
          freq: 460,
          endFreq: 270,
          duration: 0.052,
          gain: 0.22,
          type: "triangle",
          overtone: 0.14,
          attack: 0.003,
        });
        this.playAir(ctx, out, { startFreq: 1600, endFreq: 750, duration: 0.026, gain: 0.05, q: 1.8 });
        break;
      }
      case "select": {
        // Bright friendly kalimba pluck
        this.playTone(ctx, out, {
          freq: 659.25,
          duration: 0.115,
          gain: 0.24,
          type: "sine",
          overtone: 0.22,
          attack: 0.004,
        });
        this.playTone(ctx, out, {
          freq: 987.77,
          start: 0.018,
          duration: 0.095,
          gain: 0.1,
          type: "sine",
          attack: 0.004,
        });
        break;
      }
      case "hover": {
        // Whisper-soft pentatonic marimba note along the campaign map
        const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, pitchStep));
        const freq = PENTATONIC_HZ[idx] ?? 659.25;
        this.playTone(ctx, out, {
          freq,
          duration: 0.09,
          gain: 0.11,
          type: "sine",
          overtone: 0.16,
          attack: 0.004,
        });
        break;
      }
      case "toggleOn": {
        // Bouncy upward wooden pop
        this.playTone(ctx, out, {
          freq: 523.25,
          endFreq: 587.33,
          duration: 0.065,
          gain: 0.2,
          type: "triangle",
          attack: 0.003,
        });
        this.playTone(ctx, out, {
          freq: 783.99,
          start: 0.045,
          duration: 0.11,
          gain: 0.22,
          type: "sine",
          overtone: 0.2,
          attack: 0.004,
        });
        break;
      }
      case "toggleOff": {
        // Cushioned downward settle
        this.playTone(ctx, out, {
          freq: 659.25,
          endFreq: 587.33,
          duration: 0.055,
          gain: 0.17,
          type: "triangle",
          attack: 0.003,
        });
        this.playTone(ctx, out, {
          freq: 440,
          start: 0.04,
          duration: 0.095,
          gain: 0.18,
          type: "sine",
          attack: 0.004,
        });
        break;
      }
      case "modalOpen": {
        // Gentle upward breeze + crystalline shimmer
        this.playAir(ctx, out, { startFreq: 520, endFreq: 1450, duration: 0.16, gain: 0.09, q: 1.2 });
        this.playTone(ctx, out, {
          freq: 523.25,
          duration: 0.14,
          gain: 0.16,
          type: "sine",
          overtone: 0.18,
          attack: 0.01,
        });
        this.playTone(ctx, out, {
          freq: 783.99,
          start: 0.045,
          duration: 0.18,
          gain: 0.17,
          type: "sine",
          overtone: 0.2,
          attack: 0.008,
        });
        break;
      }
      case "modalClose": {
        // Soft downward exhale + gentle damped chime
        this.playAir(ctx, out, { startFreq: 1150, endFreq: 420, duration: 0.13, gain: 0.07, q: 1.3 });
        this.playTone(ctx, out, {
          freq: 659.25,
          duration: 0.09,
          gain: 0.14,
          type: "sine",
          attack: 0.006,
        });
        this.playTone(ctx, out, {
          freq: 493.88,
          start: 0.038,
          duration: 0.13,
          gain: 0.14,
          type: "sine",
          attack: 0.008,
        });
        break;
      }
      case "station": {
        // Clean ceramic-glass ping with subtle harmonic shimmer
        this.playTone(ctx, out, {
          freq: 783.99,
          duration: 0.15,
          gain: 0.22,
          type: "sine",
          overtone: 0.26,
          overtoneRatio: 2,
          attack: 0.004,
        });
        this.playTone(ctx, out, {
          freq: 1174.66,
          start: 0.012,
          duration: 0.11,
          gain: 0.09,
          type: "sine",
          attack: 0.004,
        });
        break;
      }
      case "dispatch": {
        // Cheerful bicycle-bell / convoy dispatch arpeggio + warm body thump
        this.playTone(ctx, out, {
          freq: 196,
          endFreq: 130,
          duration: 0.08,
          gain: 0.2,
          type: "triangle",
          attack: 0.004,
        });
        this.playTone(ctx, out, { freq: 523.25, start: 0.0, duration: 0.13, gain: 0.22, overtone: 0.24 });
        this.playTone(ctx, out, { freq: 659.25, start: 0.055, duration: 0.15, gain: 0.24, overtone: 0.24 });
        this.playTone(ctx, out, { freq: 783.99, start: 0.11, duration: 0.21, gain: 0.25, overtone: 0.26 });
        break;
      }
      case "arrive": {
        // Warm satisfying delivery resolve chime
        this.playTone(ctx, out, { freq: 783.99, start: 0, duration: 0.15, gain: 0.22, overtone: 0.22 });
        this.playTone(ctx, out, {
          freq: 1046.5,
          start: 0.068,
          duration: 0.25,
          gain: 0.25,
          overtone: 0.28,
          overtoneRatio: 2,
        });
        break;
      }
      case "task": {
        // Uplifting 3-note hero launch chime
        this.playTone(ctx, out, { freq: 523.25, start: 0, duration: 0.15, gain: 0.22, overtone: 0.2 });
        this.playTone(ctx, out, { freq: 783.99, start: 0.06, duration: 0.18, gain: 0.24, overtone: 0.22 });
        this.playTone(ctx, out, { freq: 1046.5, start: 0.125, duration: 0.28, gain: 0.26, overtone: 0.26 });
        break;
      }
      case "notification": {
        // Friendly soft campus bubble-bell ding
        this.playTone(ctx, out, { freq: 880, start: 0, duration: 0.12, gain: 0.18, overtone: 0.18 });
        this.playTone(ctx, out, { freq: 1318.51, start: 0.065, duration: 0.17, gain: 0.16, overtone: 0.16 });
        break;
      }
      case "warning": {
        // Calm warm wooden two-tone alert (clear without being grating)
        this.playTone(ctx, out, {
          freq: 392.0,
          duration: 0.13,
          gain: 0.24,
          type: "triangle",
          overtone: 0.14,
          attack: 0.008,
        });
        this.playTone(ctx, out, {
          freq: 329.63,
          start: 0.11,
          duration: 0.18,
          gain: 0.24,
          type: "triangle",
          overtone: 0.12,
          attack: 0.008,
        });
        break;
      }
      case "error": {
        // Polite cushioned low double-knock
        this.playTone(ctx, out, {
          freq: 293.66,
          endFreq: 240,
          duration: 0.08,
          gain: 0.22,
          type: "triangle",
          attack: 0.004,
        });
        this.playTone(ctx, out, {
          freq: 246.94,
          endFreq: 196,
          start: 0.075,
          duration: 0.11,
          gain: 0.22,
          type: "triangle",
          attack: 0.004,
        });
        break;
      }
      case "complete": {
        // Sparkling 5-note celebratory campus fanfare
        const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
        notes.forEach((freq, i) => {
          this.playTone(ctx, out, {
            freq,
            start: i * 0.085,
            duration: i === notes.length - 1 ? 0.56 : 0.22,
            gain: i === notes.length - 1 ? 0.27 : 0.21,
            overtone: 0.28,
            attack: 0.008,
          });
        });
        this.playTone(ctx, out, {
          freq: 261.63,
          start: 0.02,
          duration: 0.65,
          gain: 0.16,
          type: "sine",
          attack: 0.03,
        });
        break;
      }
      case "speed": {
        // Crisp tactile speed/pause ratchet blip
        const stepHz = [523.25, 659.25, 880][Math.max(0, Math.min(2, pitchStep))] ?? 659.25;
        this.playTone(ctx, out, {
          freq: stepHz * 0.88,
          endFreq: stepHz,
          duration: 0.075,
          gain: 0.2,
          type: "triangle",
          overtone: 0.16,
          attack: 0.003,
        });
        break;
      }
      case "editorPlace": {
        // Soft rubber-stamp thock + crisp placement ping
        this.playTone(ctx, out, {
          freq: 240,
          endFreq: 145,
          duration: 0.055,
          gain: 0.22,
          type: "triangle",
          attack: 0.003,
        });
        this.playTone(ctx, out, {
          freq: 698.46,
          start: 0.015,
          duration: 0.095,
          gain: 0.18,
          type: "sine",
          overtone: 0.2,
          attack: 0.004,
        });
        break;
      }
      case "editorUndo": {
        // Quick paper-flip swoosh pluck
        this.playAir(ctx, out, { startFreq: 1300, endFreq: 600, duration: 0.075, gain: 0.08, q: 1.5 });
        this.playTone(ctx, out, {
          freq: 523.25,
          endFreq: 415,
          duration: 0.08,
          gain: 0.16,
          type: "sine",
          attack: 0.004,
        });
        break;
      }
    }
    return true;
  }

  playHoverNote(levelIndex: number) {
    if (!this.soundEnabled || !this.unlocked) return;
    const now = performance.now();
    if (now - this.lastHoverAt < 58) return;
    this.lastHoverAt = now;
    this.playSynthesized("hover", Math.max(0, levelIndex - 1));
  }

  playSfx(name: SfxName, pitchStep = 0) {
    if (!this.soundEnabled) return;
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (this.playSynthesized(name, pitchStep)) return;
    if (!FALLBACK_OGG_SFX.has(name) || typeof Audio === "undefined") return;
    let pool = this.pools.get(name);
    if (!pool) {
      pool = [this.createSfx(name), this.createSfx(name), this.createSfx(name)];
      this.pools.set(name, pool);
    }
    const audio = pool.find((item) => item.paused || item.ended) ?? pool[0];
    if (!audio) return;
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  }
}

export const audioManager = new AudioManager();
