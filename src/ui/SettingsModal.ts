import { GameSettings, GameSettingsState, GraphicsQuality } from '../settings/GameSettings';

interface SettingsModalCallbacks {
  onOpen?: () => void;
  onClose?: () => void;
  onMainMenu?: () => void;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class SettingsModal {
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly openButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly mainMenuButton: HTMLButtonElement;
  private readonly musicToggle: HTMLInputElement;
  private readonly fxToggle: HTMLInputElement;
  private readonly hapticsToggle: HTMLInputElement;
  private readonly graphicsSelect: HTMLSelectElement;
  private readonly callbacks: SettingsModalCallbacks;

  constructor(
    private readonly settings: GameSettings,
    private readonly onUiClick: () => void,
    callbacks: SettingsModalCallbacks = {},
  ) {
    this.root = requireElement<HTMLElement>('settings-modal');
    this.panel = requireElement<HTMLElement>('settings-panel');
    this.openButton = requireElement<HTMLButtonElement>('settings-button');
    this.closeButton = requireElement<HTMLButtonElement>('settings-close');
    this.mainMenuButton = requireElement<HTMLButtonElement>('settings-main-menu');
    this.musicToggle = requireElement<HTMLInputElement>('settings-music');
    this.fxToggle = requireElement<HTMLInputElement>('settings-fx');
    this.hapticsToggle = requireElement<HTMLInputElement>('settings-haptics');
    this.graphicsSelect = requireElement<HTMLSelectElement>('settings-graphics');
    this.callbacks = callbacks;

    this.attachEvents();
    this.settings.subscribe((state) => this.sync(state));
  }

  private attachEvents(): void {
    this.openButton.addEventListener('click', () => {
      this.onUiClick();
      this.open();
    });

    this.closeButton.addEventListener('click', () => {
      this.onUiClick();
      this.close();
    });

    this.root.addEventListener('click', (event) => {
      if (event.target !== this.root) return;
      this.onUiClick();
      this.close();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (this.root.classList.contains('hidden')) return;
      this.close();
    });

    this.musicToggle.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setMusicEnabled(this.musicToggle.checked);
    });

    this.fxToggle.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setFxEnabled(this.fxToggle.checked);
    });

    this.hapticsToggle.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setHapticsEnabled(this.hapticsToggle.checked);
    });

    this.graphicsSelect.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setGraphicsQuality(this.graphicsSelect.value as GraphicsQuality);
    });

    this.mainMenuButton.addEventListener('click', () => {
      this.onUiClick();
      this.close();
      this.callbacks.onMainMenu?.();
    });
  }

  private sync(state: GameSettingsState): void {
    this.musicToggle.checked = state.musicEnabled;
    this.fxToggle.checked = state.fxEnabled;
    this.hapticsToggle.checked = state.hapticsEnabled;
    this.graphicsSelect.value = state.graphicsQuality;
  }

  open(): void {
    if (!this.root.classList.contains('hidden')) return;
    this.root.classList.remove('hidden');
    this.panel.focus();
    this.callbacks.onOpen?.();
  }

  close(): void {
    if (this.root.classList.contains('hidden')) return;
    this.root.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }
}
