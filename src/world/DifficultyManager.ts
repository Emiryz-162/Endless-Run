import { CONFIG } from '../config';
import { DifficultyParams } from '../types';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothstep01(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function rampWithPostCurve(
  contentProgress: number,
  postSeconds: number,
  minValue: number,
  contentTarget: number,
  postLinear: number,
  postQuadratic: number,
  hardCap: number,
): number {
  const introValue = lerp(minValue, contentTarget, contentProgress);
  if (postSeconds <= 0) return introValue;

  const postValue = postSeconds * postLinear + postSeconds * postSeconds * postQuadratic;
  return Math.min(introValue + postValue, hardCap);
}

export class DifficultyManager {
  private elapsed = 0;

  update(dt: number): void {
    this.elapsed += dt;
  }

  get level(): number {
    return clamp01(this.elapsed / CONFIG.DIFFICULTY.RAMP_DURATION);
  }

  get params(): DifficultyParams {
    const D = CONFIG.DIFFICULTY;
    const contentProgress = this.level;
    const postSeconds = Math.max(0, this.elapsed - D.RAMP_DURATION);

    // 0-60s: gentle intro ramp. 60s+: accelerating endless climb (no hard speed cap).
    const contentSpeed = lerp(D.SPEED_MIN, D.SPEED_MAX, smoothstep01(contentProgress));
    const speed =
      contentSpeed +
      postSeconds * D.POST_SPEED_LINEAR +
      postSeconds * postSeconds * D.POST_SPEED_QUADRATIC;

    const step = Math.floor(this.elapsed / D.STAGE_DURATION_SECONDS);

    return {
      speed,
      lateralSpeed: speed * D.LATERAL_RATIO,
      jumpStrength: D.JUMP_STRENGTH,
      obstacleChance: rampWithPostCurve(
        contentProgress,
        postSeconds,
        D.OBS_CHANCE_MIN,
        D.OBS_CONTENT_TARGET,
        D.OBS_POST_LINEAR,
        D.OBS_POST_QUADRATIC,
        D.OBS_CHANCE_MAX,
      ),
      gapChance: rampWithPostCurve(
        contentProgress,
        postSeconds,
        D.GAP_CHANCE_MIN,
        D.GAP_CONTENT_TARGET,
        D.GAP_POST_LINEAR,
        D.GAP_POST_QUADRATIC,
        D.GAP_CHANCE_MAX,
      ),
      forcedShiftRate: rampWithPostCurve(
        contentProgress,
        postSeconds,
        D.SHIFT_RATE_MIN,
        D.SHIFT_CONTENT_TARGET,
        D.SHIFT_POST_LINEAR,
        D.SHIFT_POST_QUADRATIC,
        D.SHIFT_RATE_MAX,
      ),
      level: contentProgress,
      elapsedSeconds: this.elapsed,
      difficultyStep: Math.min(step, D.MAX_STAGE_INDEX),
    };
  }

  reset(): void {
    this.elapsed = 0;
  }
}
