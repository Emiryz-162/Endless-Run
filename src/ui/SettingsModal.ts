import { GameSettings, GameSettingsState } from '../settings/GameSettings';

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
  private readonly musicToggle: HTMLInputElement;
  private readonly fxToggle: HTMLInputElement;
  private readonly hapticsToggle: HTMLInputElement;

  constructor(
    private readonly settings: GameSettings,
    private readonly onUiClick: () => void,
  ) {
    this.root = requireElement<HTMLElement>('settings-modal');
    this.panel = requireElement<HTMLElement>('settings-panel');
    this.openButton = requireElement<HTMLButtonElement>('settings-button');
    this.closeButton = requireElement<HTMLButtonElement>('settings-close');
    this.musicToggle = requireElement<HTMLInputElement>('settings-music');
    this.fxToggle = requireElement<HTMLInputElement>('settings-fx');
    this.hapticsToggle = requireElement<HTMLInputElement>('settings-haptics');

    this.attachEvents();
    this.settings.subscribe((state) => this.sync(state));
  }

  private attachEvents(): void {
    this.openButton.addEventListener('click', () => {
      this.onUiClick();
      this.settings.triggerHaptic('light');
      this.open();
    });

    this.closeButton.addEventListener('click', () => {
      this.onUiClick();
      this.settings.triggerHaptic('light');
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
      this.settings.triggerHaptic('light');
    });

    this.fxToggle.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setFxEnabled(this.fxToggle.checked);
      this.settings.triggerHaptic('light');
    });

    this.hapticsToggle.addEventListener('change', () => {
      this.onUiClick();
      this.settings.setHapticsEnabled(this.hapticsToggle.checked);
      this.settings.triggerHaptic('light');
    });
  }

  private sync(state: GameSettingsState): void {
    this.musicToggle.checked = state.musicEnabled;
    this.fxToggle.checked = state.fxEnabled;
    this.hapticsToggle.checked = state.hapticsEnabled;
  }

  open(): void {
    this.root.classList.remove('hidden');
    this.panel.focus();
  }

  close(): void {
    this.root.classList.add('hidden');
  }
}
