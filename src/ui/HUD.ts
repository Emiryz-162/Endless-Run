import { PlayerState } from '../types';
import { PerfSnapshot } from '../core/PerfSampler';

export interface HudEffectsState {
  shieldCharges: number;
  slowTimeSeconds: number;
  revealSeconds: number;
  dashSeconds: number;
}

interface GameOverActions {
  onRestart: () => void;
  onMainMenu: () => void;
  onSettings: () => void;
}

// Minimal debug HUD: DOM text overlay only. No Three.js.
// In future: replace with polished UI. For now: readable debug info.

export class HUD {
  private readonly root: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlayScore: HTMLElement;
  private readonly overlayRestartBtn: HTMLButtonElement;
  private readonly overlayMainMenuBtn: HTMLButtonElement;
  private readonly overlaySettingsBtn: HTMLButtonElement;

  constructor() {
    this.root = document.getElementById('hud')!;
    this.scoreEl = document.getElementById('hud-score')!;
    this.overlay = document.getElementById('overlay')!;
    this.overlayTitle = document.getElementById('overlay-title')!;
    this.overlayScore = document.getElementById('overlay-score')!;
    this.overlayRestartBtn = document.getElementById('overlay-restart') as HTMLButtonElement;
    this.overlayMainMenuBtn = document.getElementById('overlay-menu') as HTMLButtonElement;
    this.overlaySettingsBtn = document.getElementById('overlay-settings') as HTMLButtonElement;
  }

  update(state: PlayerState, speed: number, effects: HudEffectsState): void {
    void speed;
    void effects;
    const score = Math.floor(state.distanceTraveled);
    this.scoreEl.textContent = `Score: ${score}`;
  }

  updatePerf(perf: PerfSnapshot): void {
    void perf;
  }

  showGameOver(score: number): void {
    this.overlayTitle.textContent = 'Run Over';
    this.overlayScore.textContent = `Distance: ${score}m`;
    this.overlay.classList.remove('hidden');
  }

  setGameOverActions(actions: GameOverActions): void {
    this.overlayRestartBtn.onclick = actions.onRestart;
    this.overlayMainMenuBtn.onclick = actions.onMainMenu;
    this.overlaySettingsBtn.onclick = actions.onSettings;
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  reset(): void {
    this.hideOverlay();
    this.scoreEl.textContent = 'Score: 0';
  }

  setVisible(visible: boolean): void {
    if (visible) {
      this.root.classList.remove('hidden');
      this.root.classList.remove('hud-enter');
      // Force reflow so the drop animation can replay on every start.
      void this.root.offsetHeight;
      this.root.classList.add('hud-enter');
      return;
    }
    this.root.classList.remove('hud-enter');
    this.root.classList.add('hidden');
  }

}
