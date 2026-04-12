import { CONFIG } from '../config';
import { DifficultyParams } from '../types';

function clampRange(
  value: number,
  minValue: number,
  maxValue: number,
): number {
  return Math.max(minValue, Math.min(maxValue, value));
}

export class DifficultyManager {
  private elapsed = 0;

  update(dt: number): void {
    this.elapsed += dt;
  }

  get level(): number {
    return clampRange(this.elapsed / CONFIG.DIFFICULTY.RAMP_DURATION, 0, 1);
  }

  get params(): DifficultyParams {
    const D = CONFIG.DIFFICULTY;
    const introSeconds = Math.min(this.elapsed, D.RAMP_DURATION);
    const postSeconds = Math.max(0, this.elapsed - D.RAMP_DURATION);

    const introSpeed =
      D.SPEED_MIN +
      D.SPEED_INTRO_LINEAR * introSeconds +
      D.SPEED_INTRO_QUADRATIC * introSeconds * introSeconds;
    const speed = postSeconds <= 0
      ? introSpeed
      : introSpeed +
        postSeconds * D.POST_SPEED_LINEAR +
        postSeconds * postSeconds * D.POST_SPEED_QUADRATIC +
        postSeconds * postSeconds * postSeconds * D.POST_SPEED_CUBIC;

    const obstacleBaseAtRamp = D.OBS_CHANCE_MIN + D.OBS_INTRO_LINEAR * D.RAMP_DURATION;
    const obstacleChance = postSeconds <= 0
      ? clampRange(
          D.OBS_CHANCE_MIN + D.OBS_INTRO_LINEAR * this.elapsed,
          D.OBS_CHANCE_MIN,
          D.OBS_CHANCE_MAX,
        )
      : clampRange(
          obstacleBaseAtRamp +
            postSeconds * D.OBS_POST_LINEAR +
            postSeconds * postSeconds * D.OBS_POST_QUADRATIC,
          D.OBS_CHANCE_MIN,
          D.OBS_CHANCE_MAX,
        );

    const gapBaseAtRamp = D.GAP_CHANCE_MIN + D.GAP_INTRO_LINEAR * D.RAMP_DURATION;
    const gapChance = postSeconds <= 0
      ? clampRange(
          D.GAP_CHANCE_MIN + D.GAP_INTRO_LINEAR * this.elapsed,
          D.GAP_CHANCE_MIN,
          D.GAP_CHANCE_MAX,
        )
      : clampRange(
          gapBaseAtRamp +
            postSeconds * D.GAP_POST_LINEAR +
            postSeconds * postSeconds * D.GAP_POST_QUADRATIC,
          D.GAP_CHANCE_MIN,
          D.GAP_CHANCE_MAX,
        );

    const shiftBaseAtRamp = D.SHIFT_RATE_MIN + D.SHIFT_INTRO_LINEAR * D.RAMP_DURATION;
    const forcedShiftRate = postSeconds <= 0
      ? clampRange(
          D.SHIFT_RATE_MIN + D.SHIFT_INTRO_LINEAR * this.elapsed,
          D.SHIFT_RATE_MIN,
          D.SHIFT_RATE_MAX,
        )
      : clampRange(
          shiftBaseAtRamp +
            postSeconds * D.SHIFT_POST_LINEAR +
            postSeconds * postSeconds * D.SHIFT_POST_QUADRATIC,
          D.SHIFT_RATE_MIN,
          D.SHIFT_RATE_MAX,
        );

    const step = Math.floor(this.elapsed / D.STAGE_DURATION_SECONDS);

    return {
      speed,
      lateralSpeed: speed * D.LATERAL_RATIO,
      jumpStrength: D.JUMP_STRENGTH,
      obstacleChance,
      gapChance,
      forcedShiftRate,
      level: this.level,
      elapsedSeconds: this.elapsed,
      difficultyStep: Math.min(step, D.MAX_STAGE_INDEX),
    };
  }

  reset(): void {
    this.elapsed = 0;
  }
}
