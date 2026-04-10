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

    const w = window as Window & { triggerHaptic?: (kind: HapticType) => void };
    if (typeof w.triggerHaptic === 'function') {
      w.triggerHaptic(type);
    }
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

