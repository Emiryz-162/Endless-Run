interface TutorialZoneState {
  left: boolean;
  center: boolean;
  right: boolean;
}

export interface TutorialOverlayView {
  title: string;
  body: string;
  hint?: string;
  actionLabel?: string;
  blocking?: boolean;
  zones?: Partial<TutorialZoneState>;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class TutorialOverlay {
  private readonly root: HTMLElement;
  private readonly card: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly continueButton: HTMLButtonElement;
  private readonly zoneLeft: HTMLElement;
  private readonly zoneCenter: HTMLElement;
  private readonly zoneRight: HTMLElement;
  private continueHandler: (() => void) | null = null;
  private blocking = false;

  constructor(private readonly onUiClick: () => void) {
    this.root = requireElement<HTMLElement>('tutorial-overlay');
    this.card = requireElement<HTMLElement>('tutorial-card');
    this.titleEl = requireElement<HTMLElement>('tutorial-title');
    this.bodyEl = requireElement<HTMLElement>('tutorial-body');
    this.hintEl = requireElement<HTMLElement>('tutorial-hint');
    this.continueButton = requireElement<HTMLButtonElement>('tutorial-continue');
    this.zoneLeft = requireElement<HTMLElement>('tutorial-zone-left');
    this.zoneCenter = requireElement<HTMLElement>('tutorial-zone-center');
    this.zoneRight = requireElement<HTMLElement>('tutorial-zone-right');

    this.root.addEventListener('pointerdown', (event) => {
      if (!this.blocking) return;
      event.preventDefault();
      this.onUiClick();
      this.consumeContinue();
    });

    this.card.addEventListener('pointerdown', (event) => {
      if (!this.blocking) return;
      if (this.continueButton.classList.contains('hidden')) return;
      event.stopPropagation();
    });

    this.continueButton.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });

    this.continueButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.onUiClick();
      this.consumeContinue();
    });
  }

  show(view: TutorialOverlayView, onContinue?: () => void): void {
    this.continueHandler = onContinue ?? null;
    this.blocking = view.blocking ?? false;
    this.root.classList.remove('hidden');
    this.root.classList.toggle('tutorial-blocking', this.blocking);

    this.titleEl.textContent = view.title;
    this.bodyEl.textContent = view.body;
    this.hintEl.textContent = view.hint ?? '';
    this.hintEl.classList.toggle('hidden', !view.hint);

    const label = view.actionLabel ?? '';
    this.continueButton.textContent = label;
    const showButton = label.length > 0;
    this.continueButton.classList.toggle('hidden', !showButton);

    this.applyZones(view.zones);
  }

  hide(): void {
    this.continueHandler = null;
    this.blocking = false;
    this.root.classList.remove('tutorial-blocking');
    this.root.classList.add('hidden');
    this.applyZones();
  }

  private consumeContinue(): void {
    const handler = this.continueHandler;
    if (!handler) return;
    this.continueHandler = null;
    handler();
  }

  private applyZones(zones?: Partial<TutorialZoneState>): void {
    const showTouchZones = typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
    if (!showTouchZones) {
      this.zoneLeft.classList.add('hidden');
      this.zoneCenter.classList.add('hidden');
      this.zoneRight.classList.add('hidden');
      return;
    }

    const state: TutorialZoneState = {
      left: zones?.left ?? false,
      center: zones?.center ?? false,
      right: zones?.right ?? false,
    };

    this.zoneLeft.classList.toggle('hidden', !state.left);
    this.zoneCenter.classList.toggle('hidden', !state.center);
    this.zoneRight.classList.toggle('hidden', !state.right);
  }
}
