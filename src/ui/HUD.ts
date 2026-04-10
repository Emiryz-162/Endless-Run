import { PlayerState } from '../types';
import { SURFACE_NAMES } from '../player/SurfaceSystem';

// Minimal debug HUD — DOM text overlay only. No Three.js.
// In future: replace with polished UI. For now: readable debug info.

export class HUD {
  private readonly scoreEl:   HTMLElement;
  private readonly speedEl:   HTMLElement;
  private readonly surfaceEl: HTMLElement;
  private readonly overlay:   HTMLElement;
  private readonly overlayTitle: HTMLElement;

  constructor() {
    this.scoreEl       = document.getElementById('hud-score')!;
    this.speedEl       = document.getElementById('hud-speed')!;
    this.surfaceEl     = document.getElementById('hud-surface')!;
    this.overlay       = document.getElementById('overlay')!;
    this.overlayTitle  = document.getElementById('overlay-title')!;
  }

  update(state: PlayerState, speed: number): void {
    const score = Math.floor(state.distanceTraveled);
    this.scoreEl.textContent   = `Score: ${score}`;
    this.speedEl.textContent   = `Speed: ${speed.toFixed(1)}`;
    this.surfaceEl.textContent = `Surface: ${SURFACE_NAMES[state.surface]}`;
  }

  showGameOver(score: number): void {
    this.overlayTitle.textContent = `GAME OVER — ${score}m`;
    this.overlay.classList.remove('hidden');
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  reset(): void {
    this.hideOverlay();
    this.scoreEl.textContent   = 'Score: 0';
    this.speedEl.textContent   = 'Speed: 0';
    this.surfaceEl.textContent = 'Surface: FLOOR';
  }
}
