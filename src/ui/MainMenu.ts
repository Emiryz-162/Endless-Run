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
  private readonly tutorialButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private isTransitioning = false;
  private playTransitionToken = 0;
  private static readonly PLAY_EXIT_MS = 360;

  constructor(
    private readonly onPlay: () => void,
    private readonly onTutorial: () => void,
    private readonly onOpenSettings: () => void,
    private readonly onUiClick: () => void,
  ) {
    this.root = requireElement<HTMLElement>('main-menu');
    this.playButton = requireElement<HTMLButtonElement>('main-menu-play');
    this.tutorialButton = requireElement<HTMLButtonElement>('main-menu-tutorial');
    this.settingsButton = requireElement<HTMLButtonElement>('main-menu-settings');
    this.playButton.addEventListener('click', () => this.handlePlayClick());
    this.tutorialButton.addEventListener('click', () => this.handleTutorialClick());
    this.settingsButton.addEventListener('click', () => this.handleSettingsClick());
  }

  private handlePlayClick(): void {
    if (this.isTransitioning) return;
    this.onUiClick();
    this.playExitTransition(() => this.onPlay());
  }

  private handleSettingsClick(): void {
    if (this.isTransitioning) return;
    this.onUiClick();
    this.onOpenSettings();
  }

  private handleTutorialClick(): void {
    if (this.isTransitioning) return;
    this.onUiClick();
    this.playExitTransition(() => this.onTutorial());
  }

  private playExitTransition(onDone: () => void): void {
    this.isTransitioning = true;
    this.playButton.disabled = true;
    this.tutorialButton.disabled = true;
    this.settingsButton.disabled = true;
    this.root.classList.add('menu-leaving');

    const token = ++this.playTransitionToken;
    window.setTimeout(() => {
      if (token !== this.playTransitionToken) return;
      this.root.classList.remove('menu-leaving');
      this.isTransitioning = false;
      this.playButton.disabled = false;
      this.tutorialButton.disabled = false;
      this.settingsButton.disabled = false;
      onDone();
    }, MainMenu.PLAY_EXIT_MS);
  }

  show(): void {
    this.playTransitionToken++;
    this.isTransitioning = false;
    this.root.classList.remove('menu-leaving');
    this.playButton.disabled = false;
    this.tutorialButton.disabled = false;
    this.settingsButton.disabled = false;
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.playTransitionToken++;
    this.isTransitioning = false;
    this.root.classList.remove('menu-leaving');
    this.playButton.disabled = false;
    this.tutorialButton.disabled = false;
    this.settingsButton.disabled = false;
    this.root.classList.add('hidden');
  }
}
