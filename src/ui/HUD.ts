import { PlayerState } from '../types';
import { SURFACE_NAMES } from '../player/SurfaceSystem';
import { PerfSnapshot } from '../core/PerfSampler';

export interface HudEffectsState {
  shieldCharges: number;
  slowTimeSeconds: number;
  revealSeconds: number;
  dashSeconds: number;
}

// Minimal debug HUD: DOM text overlay only. No Three.js.
// In future: replace with polished UI. For now: readable debug info.

export class HUD {
  private readonly root: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly surfaceEl: HTMLElement;
  private readonly effectsEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly frameMsEl: HTMLElement;
  private readonly drawCallsEl: HTMLElement;
  private readonly chunksEl: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly overlayTitle: HTMLElement;

  constructor() {
    this.root = document.getElementById('hud')!;
    this.scoreEl = document.getElementById('hud-score')!;
    this.speedEl = document.getElementById('hud-speed')!;
    this.surfaceEl = document.getElementById('hud-surface')!;
    this.effectsEl = document.getElementById('hud-effects')!;
    this.fpsEl = document.getElementById('hud-fps')!;
    this.frameMsEl = document.getElementById('hud-frame-ms')!;
    this.drawCallsEl = document.getElementById('hud-draw-calls')!;
    this.chunksEl = document.getElementById('hud-chunks')!;
    this.overlay = document.getElementById('overlay')!;
    this.overlayTitle = document.getElementById('overlay-title')!;
  }

  update(state: PlayerState, speed: number, effects: HudEffectsState): void {
    const score = Math.floor(state.distanceTraveled);
    this.scoreEl.textContent = `Score: ${score}`;
    this.speedEl.textContent = `Speed: ${speed.toFixed(1)}`;
    this.surfaceEl.textContent = `Surface: ${SURFACE_NAMES[state.surface]}`;
    this.effectsEl.textContent = this.formatEffects(effects);
  }

  updatePerf(perf: PerfSnapshot): void {
    this.fpsEl.textContent = `FPS: ${perf.fps.toFixed(1)}`;
    this.frameMsEl.textContent = `Frame: ${perf.frameMs.toFixed(2)} ms`;
    this.drawCallsEl.textContent = `Draw Calls: ${perf.drawCalls}`;
    this.chunksEl.textContent = `Active Chunks: ${perf.activeChunks}`;
  }

  showGameOver(score: number): void {
    this.overlayTitle.textContent = `GAME OVER - ${score}m`;
    this.overlay.classList.remove('hidden');
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  reset(): void {
    this.hideOverlay();
    this.scoreEl.textContent = 'Score: 0';
    this.speedEl.textContent = 'Speed: 0';
    this.surfaceEl.textContent = 'Surface: FLOOR';
    this.effectsEl.textContent = 'Powers: -';
    this.fpsEl.textContent = 'FPS: 0';
    this.frameMsEl.textContent = 'Frame: 0.00 ms';
    this.drawCallsEl.textContent = 'Draw Calls: 0';
    this.chunksEl.textContent = 'Active Chunks: 0';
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

  private formatEffects(effects: HudEffectsState): string {
    const items: string[] = [];
    if (effects.shieldCharges > 0) {
      items.push(`S${effects.shieldCharges}`);
    }
    if (effects.slowTimeSeconds > 0) {
      items.push(`T${effects.slowTimeSeconds.toFixed(1)}`);
    }
    if (effects.revealSeconds > 0) {
      items.push(`R${effects.revealSeconds.toFixed(1)}`);
    }
    if (effects.dashSeconds > 0) {
      items.push(`D${effects.dashSeconds.toFixed(1)}`);
    }

    return items.length > 0 ? `Powers: ${items.join(' | ')}` : 'Powers: -';
  }
}
