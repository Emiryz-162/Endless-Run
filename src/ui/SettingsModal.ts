import { GameSettings, GameSettingsState, GraphicsQuality } from '../settings/GameSettings';

interface SettingsModalCallbacks {
  onOpen?: () => void;
  onClose?: () => void;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class SettingsModal {
  private static readonly GRAPHICS_ORDER: readonly GraphicsQuality[] = ['low', 'medium', 'high'];
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly openButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly musicToggle: HTMLInputElement;
  private readonly fxToggle: HTMLInputElement;
  private readonly hapticsToggle: HTMLInputElement;
  private readonly graphicsPrevButton: HTMLButtonElement;
  private readonly graphicsNextButton: HTMLButtonElement;
  private readonly graphicsValueEl: HTMLElement;
  private readonly callbacks: SettingsModalCallbacks;
  private graphicsQuality: GraphicsQuality = 'medium';

  constructor(
    private readonly settings: GameSettings,
    private readonly onUiClick: () => void,
    callbacks: SettingsModalCallbacks = {},
  ) {
    this.root = requireElement<HTMLElement>('settings-modal');
    this.panel = requireElement<HTMLElement>('settings-panel');
    this.openButton = requireElement<HTMLButtonElement>('settings-button');
    this.closeButton = requireElement<HTMLButtonElement>('settings-close');
    this.musicToggle = requireElement<HTMLInputElement>('settings-music');
    this.fxToggle = requireElement<HTMLInputElement>('settings-fx');
    this.hapticsToggle = requireElement<HTMLInputElement>('settings-haptics');
    this.graphicsPrevButton = requireElement<HTMLButtonElement>('settings-graphics-prev');
    this.graphicsNextButton = requireElement<HTMLButtonElement>('settings-graphics-next');
    this.graphicsValueEl = requireElement<HTMLElement>('settings-graphics-value');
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
      event.preventDefault();
      event.stopPropagation();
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

    this.graphicsPrevButton.addEventListener('click', () => {
      this.onUiClick();
      this.stepGraphicsQuality(-1);
    });

    this.graphicsNextButton.addEventListener('click', () => {
      this.onUiClick();
      this.stepGraphicsQuality(1);
    });
  }

  private sync(state: GameSettingsState): void {
    this.musicToggle.checked = state.musicEnabled;
    this.fxToggle.checked = state.fxEnabled;
    this.hapticsToggle.checked = state.hapticsEnabled;
    this.graphicsQuality = state.graphicsQuality;
    this.renderGraphicsQuality();
    this.updateGraphicsArrowVisibility();
  }

  private stepGraphicsQuality(direction: -1 | 1): void {
    const currentIndex = SettingsModal.GRAPHICS_ORDER.indexOf(this.graphicsQuality);
    const safeIndex = currentIndex >= 0 ? currentIndex : 1;
    const maxIndex = SettingsModal.GRAPHICS_ORDER.length - 1;
    const hitBoundary = (direction < 0 && safeIndex <= 0) || (direction > 0 && safeIndex >= maxIndex);
    if (hitBoundary) return;

    const nextIndex = Math.max(0, Math.min(SettingsModal.GRAPHICS_ORDER.length - 1, safeIndex + direction));
    const nextQuality = SettingsModal.GRAPHICS_ORDER[nextIndex];
    if (nextQuality === this.graphicsQuality) return;
    this.settings.setGraphicsQuality(nextQuality);
  }

  private renderGraphicsQuality(): void {
    this.graphicsValueEl.textContent = this.graphicsLabel(this.graphicsQuality);
  }

  private updateGraphicsArrowVisibility(): void {
    const index = SettingsModal.GRAPHICS_ORDER.indexOf(this.graphicsQuality);
    const safeIndex = index >= 0 ? index : 1;
    const maxIndex = SettingsModal.GRAPHICS_ORDER.length - 1;

    this.graphicsPrevButton.classList.toggle('settings-graphics-arrow-gone', safeIndex <= 0);
    this.graphicsNextButton.classList.toggle('settings-graphics-arrow-gone', safeIndex >= maxIndex);
  }

  private graphicsLabel(quality: GraphicsQuality): string {
    if (quality === 'low') return 'Low';
    if (quality === 'medium') return 'Medium';
    return 'High';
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
