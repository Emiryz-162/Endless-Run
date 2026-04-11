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

  constructor(private readonly onPlay: () => void) {
    this.root = requireElement<HTMLElement>('main-menu');
    this.playButton = requireElement<HTMLButtonElement>('main-menu-play');
    this.playButton.addEventListener('click', () => this.onPlay());
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}
