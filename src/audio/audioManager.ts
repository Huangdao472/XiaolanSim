export type MusicScene = "menu" | "game";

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
  | "complete";

const BGM_VOLUME: Record<MusicScene, number> = {
  menu: 0.22,
  game: 0.17,
};

const SFX_VOLUME = 0.42;

class AudioManager {
  private readonly tracks: Record<MusicScene, HTMLAudioElement>;
  private readonly pools = new Map<SfxName, HTMLAudioElement[]>();
  private scene: MusicScene = "menu";
  private musicEnabled = true;
  private soundEnabled = true;
  private unlocked = false;
  private fadeFrames = new Map<HTMLAudioElement, number>();
  private musicTransition = 0;

  constructor() {
    this.tracks = {
      menu: this.createTrack("menu-theme.ogg"),
      game: this.createTrack("game-theme.ogg"),
    };
    window.addEventListener("pointerdown", this.unlock, { once: true, capture: true });
    window.addEventListener("keydown", this.unlock, { once: true, capture: true });
  }

  private createTrack(file: string) {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/bgm/${file}`);
    audio.loop = true;
    audio.preload = "auto";
    audio.volume = 0;
    return audio;
  }

  private createSfx(name: SfxName) {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/sfx/${name}.ogg`);
    audio.preload = "auto";
    audio.volume = SFX_VOLUME;
    return audio;
  }

  private unlock = () => {
    this.unlocked = true;
    if (this.musicEnabled) void this.playCurrentTrack();
  };

  private activeTrack() {
    return this.tracks[this.scene];
  }

  private inactiveTrack() {
    return this.tracks[this.scene === "menu" ? "game" : "menu"];
  }

  private async playCurrentTrack() {
    const active = this.activeTrack();
    const inactive = this.inactiveTrack();
    inactive.pause();
    try {
      await active.play();
      this.fadeTrack(active, BGM_VOLUME[this.scene]);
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
    if (!enabled) {
      for (const track of Object.values(this.tracks)) this.fadeTrack(track, 0);
      return;
    }
    if (this.unlocked) void this.playCurrentTrack();
  }

  setSoundEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
  }

  setScene(scene: MusicScene) {
    if (this.scene === scene) return;
    this.musicTransition += 1;
    const transition = this.musicTransition;
    const previous = this.activeTrack();
    this.scene = scene;
    if (!this.musicEnabled || !this.unlocked) return;

    for (const track of Object.values(this.tracks)) {
      if (track !== this.activeTrack()) this.fadeTrack(track, 0);
    }
    this.activeTrack().volume = 0;
    void this.activeTrack().play().then(() => {
      if (transition === this.musicTransition) {
        this.fadeTrack(this.activeTrack(), BGM_VOLUME[scene]);
      }
    }).catch(() => {
      // The next pointer or keyboard gesture will retry playback.
    });
    if (previous !== this.activeTrack()) this.fadeTrack(previous, 0);
  }

  playSfx(name: SfxName) {
    if (!this.soundEnabled || !this.unlocked) return;
    let pool = this.pools.get(name);
    if (!pool) {
      pool = [this.createSfx(name), this.createSfx(name), this.createSfx(name)];
      this.pools.set(name, pool);
    }
    const audio = pool.find((item) => item.paused || item.ended) ?? pool[0];
    if (!audio) return;
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // Missing or unsupported audio should never interrupt gameplay.
    });
  }
}

export const audioManager = new AudioManager();
