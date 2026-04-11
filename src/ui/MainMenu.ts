function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class MainMenu {
  private readonly root: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;

  constructor(
    private readonly onPlay: () => void,
    private readonly onOpenSettings: () => void,
  ) {
    this.root = requireElement<HTMLElement>('main-menu');
    this.playButton = requireElement<HTMLButtonElement>('main-menu-play');
    this.settingsButton = requireElement<HTMLButtonElement>('main-menu-settings');
    this.playButton.addEventListener('click', () => this.onPlay());
    this.settingsButton.addEventListener('click', () => this.onOpenSettings());
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}
