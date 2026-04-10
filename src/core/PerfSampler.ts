export interface PerfSnapshot {
  fps: number;
  frameMs: number;
  drawCalls: number;
  activeChunks: number;
}

// Generic frame metrics sampler (no game knowledge).
// Keeps a short rolling average for FPS/frame time readability.
export class PerfSampler {
  private fpsAccumTime = 0;
  private fpsAccumFrames = 0;
  private fps = 0;
  private frameMs = 0;

  sample(dt: number, drawCalls: number, activeChunks: number): PerfSnapshot {
    this.fpsAccumTime += dt;
    this.fpsAccumFrames += 1;
    this.frameMs = dt * 1000;

    if (this.fpsAccumTime >= 0.5) {
      this.fps = this.fpsAccumFrames / this.fpsAccumTime;
      this.fpsAccumTime = 0;
      this.fpsAccumFrames = 0;
    }

    return {
      fps: this.fps,
      frameMs: this.frameMs,
      drawCalls,
      activeChunks,
    };
  }

  reset(): void {
    this.fpsAccumTime = 0;
    this.fpsAccumFrames = 0;
    this.fps = 0;
    this.frameMs = 0;
  }
}
