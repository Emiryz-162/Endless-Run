interface PauseMenuCallbacks {
  onResume?: () => void;
  onSettings?: () => void;
  onMainMenu?: () => void;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class PauseMenu {
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly mainMenuButton: HTMLButtonElement;
  private readonly callbacks: PauseMenuCallbacks;

  constructor(
    private readonly onUiClick: () => void,
    callbacks: PauseMenuCallbacks = {},
  ) {
    this.root = requireElement<HTMLElement>('pause-modal');
    this.panel = requireElement<HTMLElement>('pause-panel');
    this.resumeButton = requireElement<HTMLButtonElement>('pause-resume');
    this.settingsButton = requireElement<HTMLButtonElement>('pause-settings');
    this.mainMenuButton = requireElement<HTMLButtonElement>('pause-main-menu');
    this.callbacks = callbacks;
    this.attachEvents();
  }

  private attachEvents(): void {
    this.resumeButton.addEventListener('click', () => {
      this.onUiClick();
      this.callbacks.onResume?.();
    });

    this.settingsButton.addEventListener('click', () => {
      this.onUiClick();
      this.callbacks.onSettings?.();
    });

    this.mainMenuButton.addEventListener('click', () => {
      this.onUiClick();
      this.callbacks.onMainMenu?.();
    });
  }

  open(): void {
    if (!this.root.classList.contains('hidden')) return;
    this.root.classList.remove('hidden');
    this.panel.focus();
  }

  close(): void {
    if (this.root.classList.contains('hidden')) return;
    this.root.classList.add('hidden');
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }
}
