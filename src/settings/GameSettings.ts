import { CONFIG } from '../config';

export type HapticType = 'light' | 'medium' | 'heavy' | 'success' | 'error';

export interface GameSettingsState {
  musicEnabled: boolean;
  fxEnabled: boolean;
  hapticsEnabled: boolean;
}

type Listener = (state: GameSettingsState) => void;

const STORAGE_KEY = 'run3.settings.v1';

const DEFAULT_SETTINGS: GameSettingsState = {
  musicEnabled: true,
  fxEnabled: true,
  hapticsEnabled: true,
};

export class GameSettings {
  private state: GameSettingsState;
  private readonly listeners = new Set<Listener>();
  private lastHapticAt = Number.NEGATIVE_INFINITY;
  private readonly lastHapticByType: Record<HapticType, number> = {
    light: Number.NEGATIVE_INFINITY,
    medium: Number.NEGATIVE_INFINITY,
    heavy: Number.NEGATIVE_INFINITY,
    success: Number.NEGATIVE_INFINITY,
    error: Number.NEGATIVE_INFINITY,
  };

  constructor() {
    this.state = this.load();
  }

  get snapshot(): GameSettingsState {
    return { ...this.state };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setMusicEnabled(enabled: boolean): void {
    if (this.state.musicEnabled === enabled) return;
    this.state = { ...this.state, musicEnabled: enabled };
    this.persist();
    this.emit();
  }

  setFxEnabled(enabled: boolean): void {
    if (this.state.fxEnabled === enabled) return;
    this.state = { ...this.state, fxEnabled: enabled };
    this.persist();
    this.emit();
  }

  setHapticsEnabled(enabled: boolean): void {
    if (this.state.hapticsEnabled === enabled) return;
    this.state = { ...this.state, hapticsEnabled: enabled };
    this.persist();
    this.emit();
  }

  triggerHaptic(type: HapticType): void {
    if (!this.state.hapticsEnabled) return;
    const now = this.nowMs();
    const typeCooldown = this.cooldownFor(type);
    if (now - this.lastHapticAt < CONFIG.HAPTICS.GLOBAL_COOLDOWN_MS) return;
    if (now - this.lastHapticByType[type] < typeCooldown) return;

    let didTrigger = false;
    const w = window as Window & { triggerHaptic?: (kind: HapticType) => void };
    if (typeof w.triggerHaptic === 'function') {
      w.triggerHaptic(type);
      didTrigger = true;
    } else {
      const duration = this.vibrateDurationFor(type);
      if (duration > 0 && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        didTrigger = navigator.vibrate(duration);
      }
    }

    if (didTrigger) {
      this.lastHapticAt = now;
      this.lastHapticByType[type] = now;
    }
  }

  private cooldownFor(type: HapticType): number {
    if (type === 'light') return CONFIG.HAPTICS.LIGHT_COOLDOWN_MS;
    if (type === 'medium') return CONFIG.HAPTICS.MEDIUM_COOLDOWN_MS;
    if (type === 'heavy') return CONFIG.HAPTICS.HEAVY_COOLDOWN_MS;
    if (type === 'success') return CONFIG.HAPTICS.SUCCESS_COOLDOWN_MS;
    return CONFIG.HAPTICS.ERROR_COOLDOWN_MS;
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  private vibrateDurationFor(type: HapticType): number {
    if (type === 'light') return 12;
    if (type === 'medium') return 20;
    if (type === 'heavy') return 30;
    if (type === 'success') return 24;
    return 36;
  }

  private emit(): void {
    const current = this.snapshot;
    for (const listener of this.listeners) {
      listener(current);
    }
  }

  private load(): GameSettingsState {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };

    try {
      const parsed = JSON.parse(raw) as Partial<GameSettingsState>;
      return {
        musicEnabled: parsed.musicEnabled ?? DEFAULT_SETTINGS.musicEnabled,
        fxEnabled: parsed.fxEnabled ?? DEFAULT_SETTINGS.fxEnabled,
        hapticsEnabled: parsed.hapticsEnabled ?? DEFAULT_SETTINGS.hapticsEnabled,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private persist(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
  }
}
