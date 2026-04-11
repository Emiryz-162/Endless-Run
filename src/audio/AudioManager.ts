import { DeathCause } from '../types';
import { GameSettings } from '../settings/GameSettings';

type SfxKey =
  | 'jump'
  | 'land'
  | 'surfaceShift'
  | 'hitObstacle'
  | 'fallVoid'
  | 'gameOver'
  | 'restart'
  | 'shieldPickup'
  | 'shieldBreak'
  | 'slowTimePickup'
  | 'slowTimeEnd'
  | 'miniDashPickup';

interface SfxPool {
  voices: HTMLAudioElement[];
  cursor: number;
}

const BGM_PATH = '/assets/audio/music/bgm_main_loop.ogg';

const SFX_CONFIG: Readonly<Record<SfxKey, { path: string; volume: number; voices: number }>> = {
  jump: { path: '/assets/audio/sfx/player/jump.ogg', volume: 0.62, voices: 2 },
  land: { path: '/assets/audio/sfx/player/land.ogg', volume: 0.54, voices: 2 },
  surfaceShift: { path: '/assets/audio/sfx/player/surface_shift.ogg', volume: 0.5, voices: 2 },
  hitObstacle: { path: '/assets/audio/sfx/obstacles/hit_obstacle.ogg', volume: 0.82, voices: 2 },
  fallVoid: { path: '/assets/audio/sfx/obstacles/fall_void.ogg', volume: 0.62, voices: 1 },
  gameOver: { path: '/assets/audio/sfx/ui/game_over.ogg', volume: 0.6, voices: 1 },
  restart: { path: '/assets/audio/sfx/ui/restart.ogg', volume: 0.72, voices: 1 },
  shieldPickup: { path: '/assets/audio/sfx/pickups/shield_pickup.ogg', volume: 0.66, voices: 1 },
  shieldBreak: { path: '/assets/audio/sfx/pickups/shield_break_absorb.ogg', volume: 0.72, voices: 1 },
  slowTimePickup: { path: '/assets/audio/sfx/pickups/slow_time_pickup.ogg', volume: 0.64, voices: 1 },
  slowTimeEnd: { path: '/assets/audio/sfx/pickups/slow_time_end.ogg', volume: 0.58, voices: 1 },
  miniDashPickup: { path: '/assets/audio/sfx/pickups/mini_dash_pickup.ogg', volume: 0.68, voices: 1 },
} as const;

export class AudioManager {
  private readonly bgm: HTMLAudioElement;
  private readonly sfxPools: Record<SfxKey, SfxPool>;
  private readonly unlockHandler: () => void;
  private musicEnabled = true;
  private fxEnabled = true;

  constructor(settings: GameSettings) {
    this.bgm = new Audio(BGM_PATH);
    this.bgm.loop = true;
    this.bgm.preload = 'auto';
    this.bgm.volume = 0.45;

    this.sfxPools = {
      jump: this.createSfxPool('jump'),
      land: this.createSfxPool('land'),
      surfaceShift: this.createSfxPool('surfaceShift'),
      hitObstacle: this.createSfxPool('hitObstacle'),
      fallVoid: this.createSfxPool('fallVoid'),
      gameOver: this.createSfxPool('gameOver'),
      restart: this.createSfxPool('restart'),
      shieldPickup: this.createSfxPool('shieldPickup'),
      shieldBreak: this.createSfxPool('shieldBreak'),
      slowTimePickup: this.createSfxPool('slowTimePickup'),
      slowTimeEnd: this.createSfxPool('slowTimeEnd'),
      miniDashPickup: this.createSfxPool('miniDashPickup'),
    };

    this.unlockHandler = () => {
      void this.tryStartBgm();
    };

    settings.subscribe((state) => {
      this.musicEnabled = state.musicEnabled;
      this.fxEnabled = state.fxEnabled;
      this.applyMusicSetting();
    });

    this.attachUnlockListeners();
    void this.tryStartBgm();
  }

  playJump(): void {
    this.playSfx('jump');
  }

  playLand(): void {
    this.playSfx('land');
  }

  playSurfaceShift(): void {
    this.playSfx('surfaceShift');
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

  playSlowTimeEnd(): void {
    this.playSfx('slowTimeEnd');
  }

  playMiniDashPickup(): void {
    this.playSfx('miniDashPickup');
  }

  // Pickup loop audio is intentionally disabled.
  setShieldLoopActive(active: boolean): void {
    void active;
  }

  // Pickup loop audio is intentionally disabled.
  setSlowTimeLoopActive(active: boolean): void {
    void active;
  }

  // Pickup loop audio is intentionally disabled.
  stopPickupLoops(): void {
    // no-op
  }

  private createSfxPool(key: SfxKey): SfxPool {
    const cfg = SFX_CONFIG[key];
    const voices: HTMLAudioElement[] = [];

    for (let i = 0; i < cfg.voices; i++) {
      const voice = new Audio(cfg.path);
      voice.preload = 'auto';
      voice.loop = false;
      voice.volume = cfg.volume;
      voices.push(voice);
    }

    return {
      voices,
      cursor: 0,
    };
  }

  private playSfx(key: SfxKey): void {
    if (!this.fxEnabled) return;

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
