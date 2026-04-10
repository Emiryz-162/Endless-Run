// requestAnimationFrame driver with clamped delta time.
// PERF: dt clamped at 1/20s — prevents spiral-of-death after tab focus loss.

const MAX_DT = 1 / 20;

export class GameLoop {
  private rafId:    number = 0;
  private lastTime: number = 0;
  private running:  boolean = false;

  start(onTick: (dt: number) => void): void {
    if (this.running) return;
    this.running  = true;
    this.lastTime = performance.now();

    const tick = (now: number) => {
      if (!this.running) return;

      const dt = Math.min((now - this.lastTime) / 1000, MAX_DT);
      this.lastTime = now;

      onTick(dt);

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
}
