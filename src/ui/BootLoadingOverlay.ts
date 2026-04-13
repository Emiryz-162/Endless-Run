export class BootLoadingOverlay {
  private static readonly TICK_MS = 340;

  private readonly root: HTMLElement;
  private readonly text: HTMLElement;
  private tickHandle: number | null = null;
  private dotFrame = 0;

  constructor() {
    const root = document.getElementById('boot-loading');
    const text = document.getElementById('boot-loading-text');
    if (!root || !text) {
      throw new Error('Boot loading overlay elements not found');
    }

    this.root = root;
    this.text = text;
  }

  show(): void {
    this.root.classList.remove('hidden');
    this.dotFrame = 0;
    this.syncText();

    if (this.tickHandle !== null) {
      window.clearInterval(this.tickHandle);
    }
    this.tickHandle = window.setInterval(() => {
      this.dotFrame = (this.dotFrame + 1) % 3;
      this.syncText();
    }, BootLoadingOverlay.TICK_MS);
  }

  hide(): void {
    if (this.tickHandle !== null) {
      window.clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    this.root.classList.add('hidden');
  }

  private syncText(): void {
    const dotCount = this.dotFrame + 1;
    this.text.textContent = `Loading${'.'.repeat(dotCount)}`;
  }
}
