import { PlayerState } from '../types';
import { PerfSnapshot } from '../core/PerfSampler';

export interface HudEffectsState {
  shieldCharges: number;
  shieldSeconds: number;
  shieldDurationSeconds: number;
  slowTimeSeconds: number;
  slowTimeDurationSeconds: number;
  revealSeconds: number;
  dashSeconds: number;
  dashDurationSeconds: number;
}

interface GameOverActions {
  onRestart: () => void;
  onMainMenu: () => void;
}

// Minimal debug HUD: DOM text overlay only. No Three.js.
// In future: replace with polished UI. For now: readable debug info.

export class HUD {
  private readonly root: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly effectsRowEl: HTMLElement;
  private readonly shieldEffectEl: HTMLElement;
  private readonly slowTimeEffectEl: HTMLElement;
  private readonly dashEffectEl: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;
  private readonly overlayScore: HTMLElement;
  private readonly overlayRestartBtn: HTMLButtonElement;
  private readonly overlayMainMenuBtn: HTMLButtonElement;

  constructor() {
    this.root = document.getElementById('hud')!;
    this.scoreEl = document.getElementById('hud-score')!;
    this.effectsRowEl = document.getElementById('hud-effects')!;
    this.shieldEffectEl = document.getElementById('hud-effect-shield')!;
    this.slowTimeEffectEl = document.getElementById('hud-effect-slow-time')!;
    this.dashEffectEl = document.getElementById('hud-effect-dash')!;
    this.overlay = document.getElementById('overlay')!;
    this.overlayTitle = document.getElementById('overlay-title')!;
    this.overlayScore = document.getElementById('overlay-score')!;
    this.overlayRestartBtn = document.getElementById('overlay-restart') as HTMLButtonElement;
    this.overlayMainMenuBtn = document.getElementById('overlay-menu') as HTMLButtonElement;
  }

  update(state: PlayerState, speed: number, effects: HudEffectsState): void {
    void speed;
    const score = Math.floor(state.distanceTraveled);
    this.scoreEl.textContent = `Score: ${score}`;

    const shieldActive = effects.shieldCharges > 0 && effects.shieldSeconds > 0;
    const shieldRatio = this.computeRatio(effects.shieldSeconds, effects.shieldDurationSeconds);
    this.updateEffect(this.shieldEffectEl, shieldActive, shieldRatio);

    const slowTimeActive = effects.slowTimeSeconds > 0;
    const slowTimeRatio = this.computeRatio(effects.slowTimeSeconds, effects.slowTimeDurationSeconds);
    this.updateEffect(this.slowTimeEffectEl, slowTimeActive, slowTimeRatio);

    const dashActive = effects.dashSeconds > 0;
    const dashRatio = this.computeRatio(effects.dashSeconds, effects.dashDurationSeconds);
    this.updateEffect(this.dashEffectEl, dashActive, dashRatio);

    const hasAnyActiveEffect = shieldActive || slowTimeActive || dashActive;
    this.effectsRowEl.classList.toggle('hidden', !hasAnyActiveEffect);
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
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  reset(): void {
    this.hideOverlay();
    this.scoreEl.textContent = 'Score: 0';
    this.effectsRowEl.classList.add('hidden');
    this.updateEffect(this.shieldEffectEl, false, 0);
    this.updateEffect(this.slowTimeEffectEl, false, 0);
    this.updateEffect(this.dashEffectEl, false, 0);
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

  private updateEffect(element: HTMLElement, active: boolean, ratio: number): void {
    if (!active) {
      element.classList.add('hidden');
      element.style.setProperty('--ratio', '0');
      return;
    }

    element.classList.remove('hidden');
    element.style.setProperty('--ratio', ratio.toFixed(3));
  }

  private computeRatio(seconds: number, duration: number): number {
    if (duration <= 0) return 0;
    const ratio = seconds / duration;
    return Math.max(0, Math.min(1, ratio));
  }

}
