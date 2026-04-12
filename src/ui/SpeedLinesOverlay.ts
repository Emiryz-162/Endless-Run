import { CONFIG } from '../config';

interface SpeedLine {
  active: boolean;
  angle: number;
  radius: number;
  speed: number;
  length: number;
  width: number;
  alpha: number;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Required element not found: #${id}`);
  }
  return element as T;
}

export class SpeedLinesOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly lines: SpeedLine[] = [];
  private width = 1;
  private height = 1;
  private dpr = 1;
  private intensity = 0;
  private spawnAccumulator = 0;
  private qualityDensity = 1;
  private dprCap = 1.5;
  private rngState = 0x9e3779b9;

  constructor() {
    this.canvas = requireElement<HTMLCanvasElement>('speed-lines');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D context not available for #speed-lines');
    }
    this.ctx = ctx;

    for (let i = 0; i < CONFIG.EFFECTS.SPEED_LINES_POOL_SIZE; i++) {
      this.lines.push({
        active: false,
        angle: 0,
        radius: 0,
        speed: 0,
        length: 0,
        width: 1,
        alpha: 0,
      });
    }

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  update(dt: number, targetIntensity: number): void {
    const clampedTarget = this.clamp(targetIntensity, 0, 1);
    const blend = Math.min(CONFIG.EFFECTS.SPEED_LINES_INTENSITY_LERP * dt, 1);
    this.intensity += (clampedTarget - this.intensity) * blend;

    this.clear();

    const spawnRate = this.lerp(
      CONFIG.EFFECTS.SPEED_LINES_SPAWN_RATE_MIN,
      CONFIG.EFFECTS.SPEED_LINES_SPAWN_RATE_MAX,
      this.intensity,
    ) * this.qualityDensity;
    this.spawnAccumulator += dt * spawnRate;
    while (this.spawnAccumulator >= 1) {
      this.spawnAccumulator -= 1;
      this.spawnLine();
    }

    const maxRadius = this.maxRadius();
    const visibleMinRadius = maxRadius * CONFIG.EFFECTS.SPEED_LINES_VISIBLE_MIN_RATIO;
    const centerX = this.width * 0.5;
    const centerY = this.height * 0.5;
    this.ctx.globalCompositeOperation = 'lighter';
    this.ctx.lineCap = 'round';

    for (const line of this.lines) {
      if (!line.active) continue;

      line.radius += line.speed * dt;
      if (line.radius - line.length > maxRadius) {
        line.active = false;
        continue;
      }

      const start = Math.max(visibleMinRadius, line.radius - line.length);
      const end = line.radius;
      if (end <= visibleMinRadius) {
        continue;
      }
      const cos = Math.cos(line.angle);
      const sin = Math.sin(line.angle);

      const x1 = centerX + cos * start;
      const y1 = centerY + sin * start;
      const x2 = centerX + cos * end;
      const y2 = centerY + sin * end;

      const edgeFade = 1 - this.clamp(end / maxRadius, 0, 1) * 0.2;
      const alpha = line.alpha * edgeFade;
      this.ctx.strokeStyle = `rgba(241, 255, 249, ${alpha.toFixed(3)})`;
      this.ctx.lineWidth = line.width;
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.stroke();
    }

    this.ctx.globalCompositeOperation = 'source-over';
  }

  private spawnLine(): void {
    const slot = this.acquireLine();
    if (!slot) return;
    if (this.qualityDensity <= 0) return;

    const intensity = this.intensity;
    const maxRadius = this.maxRadius();

    slot.active = true;
    slot.angle = this.nextRandom() * Math.PI * 2;
    slot.radius = maxRadius * this.randomRange(
      CONFIG.EFFECTS.SPEED_LINES_EDGE_SPAWN_MIN_RATIO,
      CONFIG.EFFECTS.SPEED_LINES_EDGE_SPAWN_MAX_RATIO,
    );
    slot.length = this.lerp(
      CONFIG.EFFECTS.SPEED_LINES_LENGTH_MIN,
      CONFIG.EFFECTS.SPEED_LINES_LENGTH_MAX,
      intensity,
    ) * this.randomRange(0.7, 1.25) * this.qualityDensity;
    slot.width = this.lerp(
      CONFIG.EFFECTS.SPEED_LINES_WIDTH_MIN,
      CONFIG.EFFECTS.SPEED_LINES_WIDTH_MAX,
      intensity,
    ) * this.randomRange(0.8, 1.2) * this.qualityDensity;
    slot.alpha = this.lerp(
      CONFIG.EFFECTS.SPEED_LINES_ALPHA_MIN,
      CONFIG.EFFECTS.SPEED_LINES_ALPHA_MAX,
      intensity,
    ) * this.randomRange(0.8, 1.2) * this.qualityDensity;
    slot.speed = this.lerp(
      CONFIG.EFFECTS.SPEED_LINES_SPEED_MIN,
      CONFIG.EFFECTS.SPEED_LINES_SPEED_MAX,
      intensity,
    ) * this.randomRange(0.8, 1.25);
  }

  private acquireLine(): SpeedLine | null {
    for (const line of this.lines) {
      if (!line.active) return line;
    }
    return null;
  }

  private resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  private maxRadius(): number {
    return Math.hypot(this.width * 0.5, this.height * 0.5) + 40;
  }

  private lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }

  private clamp(v: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, v));
  }

  private randomRange(min: number, max: number): number {
    return min + (max - min) * this.nextRandom();
  }

  private nextRandom(): number {
    // Xorshift32 PRNG keeps spawn randomness deterministic and avoids Math.random in frame-time paths.
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x | 0;
    return ((this.rngState >>> 0) / 0xffffffff);
  }

  setGraphicsQuality(density: number, dprCap: number): void {
    this.qualityDensity = this.clamp(density, 0, 1);
    this.dprCap = Math.max(0.75, dprCap);
    this.resize();
  }
}
