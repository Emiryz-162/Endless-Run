import { DeathCause } from '../types';
import { GameSettings } from '../settings/GameSettings';
import { assetUrl } from '../core/assetUrl';

type SfxKey =
  | 'uiClick'
  | 'jump'
  | 'flip'
  | 'land'
  | 'hitObstacle'
  | 'fallVoid'
  | 'gameOver'
  | 'restart'
  | 'shieldPickup'
  | 'shieldBreak'
  | 'slowTimePickup'
  | 'miniDashPickup';

interface SfxPool {
  voices: HTMLAudioElement[];
  cursor: number;
}

type SfxBufferMap = Partial<Record<SfxKey, AudioBuffer>>;

const BGM_PATH = assetUrl('assets/audio/music/bgm_main_loop.ogg');

const SFX_CONFIG: Readonly<Record<SfxKey, { path: string; volume: number; voices: number }>> = {
  uiClick: { path: 'assets/audio/sfx/ui/click.ogg', volume: 0.50, voices: 3 },
  jump: { path: 'assets/audio/sfx/player/jump.ogg', volume: 0.50, voices: 2 },
  flip: { path: 'assets/audio/sfx/player/flip.ogg', volume: 0.45, voices: 2 },
  land: { path: 'assets/audio/sfx/player/land.ogg', volume: 0.54, voices: 2 },
  hitObstacle: { path: 'assets/audio/sfx/obstacles/hit_obstacle.ogg', volume: 0.82, voices: 2 },
  fallVoid: { path: 'assets/audio/sfx/obstacles/fall_void.ogg', volume: 0.50, voices: 1 },
  gameOver: { path: 'assets/audio/sfx/ui/game_over.ogg', volume: 0.6, voices: 1 },
  restart: { path: 'assets/audio/sfx/ui/restart.ogg', volume: 0.65, voices: 1 },
  shieldPickup: { path: 'assets/audio/sfx/pickups/shield_pickup.ogg', volume: 0.25, voices: 1 },
  shieldBreak: { path: 'assets/audio/sfx/pickups/shield_break_absorb.ogg', volume: 0.5, voices: 1 },
  slowTimePickup: { path: 'assets/audio/sfx/pickups/slow_time_pickup.ogg', volume: 0.8, voices: 1 },
  miniDashPickup: { path: 'assets/audio/sfx/pickups/mini_dash_pickup.ogg', volume: 0.45, voices: 1 },
} as const;

export class AudioManager {
  private readonly bgm: HTMLAudioElement;
  private readonly sfxPools: Record<SfxKey, SfxPool>;
  private readonly unlockHandler: () => void;
  private readonly audioContext: AudioContext | null;
  private readonly sfxBuffers: SfxBufferMap = {};
  private musicEnabled = true;
  private fxEnabled = true;

  constructor(settings: GameSettings) {
    this.audioContext = this.createAudioContext();
    this.bgm = new Audio(BGM_PATH);
    this.bgm.loop = true;
    this.bgm.preload = 'auto';
    this.bgm.volume = 0.45;

    this.sfxPools = {
      uiClick: this.createSfxPool('uiClick'),
      jump: this.createSfxPool('jump'),
      flip: this.createSfxPool('flip'),
      land: this.createSfxPool('land'),
      hitObstacle: this.createSfxPool('hitObstacle'),
      fallVoid: this.createSfxPool('fallVoid'),
      gameOver: this.createSfxPool('gameOver'),
      restart: this.createSfxPool('restart'),
      shieldPickup: this.createSfxPool('shieldPickup'),
      shieldBreak: this.createSfxPool('shieldBreak'),
      slowTimePickup: this.createSfxPool('slowTimePickup'),
      miniDashPickup: this.createSfxPool('miniDashPickup'),
    };

    this.unlockHandler = () => {
      void this.resumeAudioContext();
      void this.tryStartBgm();
    };

    settings.subscribe((state) => {
      this.musicEnabled = state.musicEnabled;
      this.fxEnabled = state.fxEnabled;
      this.applyMusicSetting();
    });

    this.attachUnlockListeners();
    void this.preloadSfxBuffers();
    void this.tryStartBgm();
  }

  playJump(): void {
    this.playSfx('jump');
  }

  playFlip(): void {
    this.playSfx('flip');
  }

  playUiClick(): void {
    this.playSfx('uiClick');
  }

  playLand(): void {
    this.playSfx('land');
  }

  playDeath(cause: DeathCause): void {
    if (cause === DeathCause.OBSTACLE) {
      this.playSfx('hitObstacle');
      return;
    }
    this.playSfx('fallVoid');
  }

  playGameOver(): void {
    this.playSfx('gameOver');
  }

  playRestart(): void {
    this.playSfx('restart');
  }

  playShieldPickup(): void {
    this.playSfx('shieldPickup');
  }

  playShieldBreak(): void {
    this.playSfx('shieldBreak');
  }

  playSlowTimePickup(): void {
    this.playSfx('slowTimePickup');
  }

  playMiniDashPickup(): void {
    this.playSfx('miniDashPickup');
  }

  private createSfxPool(key: SfxKey): SfxPool {
    const cfg = SFX_CONFIG[key];
    const voices: HTMLAudioElement[] = [];

    for (let i = 0; i < cfg.voices; i++) {
      const voice = new Audio(assetUrl(cfg.path));
      voice.preload = 'auto';
      voice.loop = false;
      voice.volume = cfg.volume;
      voice.load();
      voices.push(voice);
    }

    return {
      voices,
      cursor: 0,
    };
  }

  private playSfx(key: SfxKey): void {
    if (!this.fxEnabled) return;
    if (this.playBufferedSfx(key)) return;
    this.playHtmlSfx(key);
  }

  private playHtmlSfx(key: SfxKey): void {
    const pool = this.sfxPools[key];
    const voices = pool.voices;
    if (voices.length === 0) return;

    let selectedIndex = pool.cursor;
    for (let i = 0; i < voices.length; i++) {
      const idx = (pool.cursor + i) % voices.length;
      const voice = voices[idx];
      if (voice.paused || voice.ended) {
        selectedIndex = idx;
        break;
      }
    }

    const selected = voices[selectedIndex];
    pool.cursor = (selectedIndex + 1) % voices.length;

    try {
      selected.currentTime = 0;
    } catch {
      // Some browsers may throw before metadata is available; play() still works.
    }
    void selected.play();
  }

  private playBufferedSfx(key: SfxKey): boolean {
    const ctx = this.audioContext;
    if (!ctx || ctx.state !== 'running') return false;

    const buffer = this.sfxBuffers[key];
    if (!buffer) return false;

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gainNode = ctx.createGain();
    gainNode.gain.value = SFX_CONFIG[key].volume;

    source.connect(gainNode);
    gainNode.connect(ctx.destination);
    source.start();
    return true;
  }

  private async tryStartBgm(): Promise<void> {
    if (!this.musicEnabled) return;
    if (!this.bgm.paused) return;
    try {
      await this.bgm.play();
      this.detachUnlockListeners();
    } catch {
      // Autoplay can be blocked until first user gesture.
    }
  }

  private createAudioContext(): AudioContext | null {
    const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      return new Ctx();
    } catch {
      return null;
    }
  }

  private async resumeAudioContext(): Promise<void> {
    if (!this.audioContext) return;
    if (this.audioContext.state === 'running') return;
    try {
      await this.audioContext.resume();
    } catch {
      // iOS can still reject resume until valid user gesture timing.
    }
  }

  private async preloadSfxBuffers(): Promise<void> {
    const ctx = this.audioContext;
    if (!ctx) return;

    const entries = Object.entries(SFX_CONFIG) as Array<[SfxKey, { path: string; volume: number; voices: number }]>;
    await Promise.all(
      entries.map(async ([key, cfg]) => {
        try {
          const response = await fetch(assetUrl(cfg.path));
          if (!response.ok) return;
          const data = await response.arrayBuffer();
          const decoded = await ctx.decodeAudioData(data.slice(0));
          this.sfxBuffers[key] = decoded;
        } catch {
          // Fallback to HTMLAudio pool when decode/load fails.
        }
      }),
    );
  }

  private attachUnlockListeners(): void {
    const opts: AddEventListenerOptions = { passive: true };
    window.addEventListener('pointerdown', this.unlockHandler, opts);
    window.addEventListener('keydown', this.unlockHandler, opts);
    window.addEventListener('touchstart', this.unlockHandler, opts);
  }

  private detachUnlockListeners(): void {
    window.removeEventListener('pointerdown', this.unlockHandler);
    window.removeEventListener('keydown', this.unlockHandler);
    window.removeEventListener('touchstart', this.unlockHandler);
  }

  private applyMusicSetting(): void {
    if (!this.musicEnabled) {
      this.bgm.pause();
      return;
    }

    void this.tryStartBgm();
  }
}
