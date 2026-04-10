import { CONFIG } from '../config';
import { DifficultyParams } from '../types';

// Lerp helper — defined here to keep DifficultyManager self-contained
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Ease-in quadratic for speed ramp (slow start, faster acceleration)
function easeIn(t: number): number {
  return t * t;
}

export class DifficultyManager {
  private elapsed: number = 0;

  update(dt: number): void {
    this.elapsed += dt;
  }

  // Normalized difficulty 0..1
  get level(): number {
    return Math.min(this.elapsed / CONFIG.DIFFICULTY.RAMP_DURATION, 1);
  }

  // Full difficulty snapshot — recomputed each frame, no shared mutable state
  get params(): DifficultyParams {
    const t  = this.level;
    const te = easeIn(t);  // eased for speed; linear for the rest

    const D = CONFIG.DIFFICULTY;
    const speed = lerp(D.SPEED_MIN, D.SPEED_MAX, te);

    return {
      speed,
      lateralSpeed:    speed * D.LATERAL_RATIO,
      jumpStrength:    D.JUMP_STRENGTH,
      obstacleChance:  lerp(D.OBS_CHANCE_MIN, D.OBS_CHANCE_MAX, t),
      gapChance:       lerp(D.GAP_CHANCE_MIN, D.GAP_CHANCE_MAX, t),
      forcedShiftRate: lerp(D.SHIFT_RATE_MIN, D.SHIFT_RATE_MAX, t),
      level:           t,
    };
  }

  reset(): void {
    this.elapsed = 0;
  }
}
