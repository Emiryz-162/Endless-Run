import * as THREE from 'three';
import { CONFIG } from '../config';
import { Surface } from '../types';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { ROCKET_EFFECT_TEXTURE_URL } from '../assets/assetUrls';

interface SparkParticle {
  active: boolean;
  life: number;
  maxLife: number;
  baseOpacity: number;
  baseSize: number;
  angularVelocity: number;
  readonly sprite: THREE.Sprite;
  readonly material: THREE.SpriteMaterial;
  readonly velocity: THREE.Vector3;
}

const EFFECT_TEXTURE_PATH = ROCKET_EFFECT_TEXTURE_URL;

export class RocketPickupEffectSystem {
  private readonly loader = new THREE.TextureLoader();
  private texture: THREE.Texture | null = null;
  private readonly particles: SparkParticle[] = [];
  private cursor = 0;
  private readonly forward = new THREE.Vector3(0, 0, -1);
  private qualityDensity = 1;

  constructor(private readonly scene: THREE.Scene) {
    this.loadTexture();
    this.createPool();
  }

  spawnBurst(x: number, y: number, z: number, surface: Surface): void {
    if (!this.texture) return;

    const inward = SurfaceSystem.inwardNormal(surface);
    const lateral = SurfaceSystem.lateralAxis(surface);
    const baseCount = this.randomInt(CONFIG.EFFECTS.ROCKET_SPARK_BURST_MIN, CONFIG.EFFECTS.ROCKET_SPARK_BURST_MAX);
    const count = Math.round(baseCount * this.qualityDensity);
    if (count <= 0) return;

    for (let i = 0; i < count; i++) {
      const particle = this.acquireParticle();
      if (particle.material.map !== this.texture) {
        particle.material.map = this.texture;
        particle.material.needsUpdate = true;
      }
      particle.material.color.setHex(0xfff2a3);

      const jitterLat = this.randomRange(-CONFIG.EFFECTS.ROCKET_SPARK_LAT_SPREAD, CONFIG.EFFECTS.ROCKET_SPARK_LAT_SPREAD);
      const jitterBehind = this.randomRange(
        -CONFIG.EFFECTS.ROCKET_SPARK_BEHIND_SPREAD,
        CONFIG.EFFECTS.ROCKET_SPARK_BEHIND_SPREAD,
      );
      const behindBias = CONFIG.EFFECTS.ROCKET_SPARK_BEHIND_BIAS;
      const burstRadius = this.randomRange(0.04, CONFIG.EFFECTS.ROCKET_SPARK_LAT_SPREAD);
      particle.sprite.position.set(
        x
          + inward.x * CONFIG.EFFECTS.ROCKET_SPARK_SURFACE_OFFSET
          + lateral.x * jitterLat * burstRadius
          + this.forward.x * (behindBias + jitterBehind),
        y
          + inward.y * CONFIG.EFFECTS.ROCKET_SPARK_SURFACE_OFFSET
          + lateral.y * jitterLat * burstRadius
          + this.forward.y * (behindBias + jitterBehind),
        z
          + inward.z * CONFIG.EFFECTS.ROCKET_SPARK_SURFACE_OFFSET
          + lateral.z * jitterLat * burstRadius
          + this.forward.z * (behindBias + jitterBehind),
      );

      const speedLat = this.randomRange(CONFIG.EFFECTS.ROCKET_SPARK_SPEED_LAT_MIN, CONFIG.EFFECTS.ROCKET_SPARK_SPEED_LAT_MAX);
      const speedBehind = this.randomRange(
        CONFIG.EFFECTS.ROCKET_SPARK_SPEED_BEHIND_MIN,
        CONFIG.EFFECTS.ROCKET_SPARK_SPEED_BEHIND_MAX,
      );
      const speedInward = this.randomRange(
        CONFIG.EFFECTS.ROCKET_SPARK_SPEED_INWARD_MIN,
        CONFIG.EFFECTS.ROCKET_SPARK_SPEED_INWARD_MAX,
      );
      const speedScale = this.randomRange(0.8, 1.25);
      particle.velocity.set(
        (lateral.x * speedLat + this.forward.x * speedBehind + inward.x * speedInward) * speedScale,
        (lateral.y * speedLat + this.forward.y * speedBehind + inward.y * speedInward) * speedScale,
        (lateral.z * speedLat + this.forward.z * speedBehind + inward.z * speedInward) * speedScale,
      );

      particle.life = this.randomRange(CONFIG.EFFECTS.ROCKET_SPARK_LIFE_MIN, CONFIG.EFFECTS.ROCKET_SPARK_LIFE_MAX);
      particle.maxLife = particle.life;
      particle.baseOpacity = this.randomRange(
        CONFIG.EFFECTS.ROCKET_SPARK_OPACITY_MIN,
        CONFIG.EFFECTS.ROCKET_SPARK_OPACITY_MAX,
      );
      particle.baseSize = this.randomRange(CONFIG.EFFECTS.ROCKET_SPARK_SIZE_MIN, CONFIG.EFFECTS.ROCKET_SPARK_SIZE_MAX);
      particle.angularVelocity = this.randomRange(CONFIG.EFFECTS.ROCKET_SPARK_SPIN_MIN, CONFIG.EFFECTS.ROCKET_SPARK_SPIN_MAX);
      particle.sprite.scale.setScalar(particle.baseSize);
      particle.material.opacity = particle.baseOpacity;
      particle.material.rotation = this.randomRange(-Math.PI, Math.PI);
      particle.active = true;
      particle.sprite.visible = true;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const damping = Math.pow(CONFIG.EFFECTS.ROCKET_SPARK_DAMPING_60FPS, dt * 60);

    for (const particle of this.particles) {
      if (!particle.active) continue;

      particle.life -= dt;
      if (particle.life <= 0) {
        this.deactivateParticle(particle);
        continue;
      }

      const t = particle.life / particle.maxLife;
      particle.material.opacity = particle.baseOpacity * t * t;
      const scale = particle.baseSize * (1 + (1 - t) * CONFIG.EFFECTS.ROCKET_SPARK_GROWTH);
      particle.sprite.scale.setScalar(scale);
      particle.sprite.position.addScaledVector(particle.velocity, dt);
      particle.velocity.multiplyScalar(damping);
      particle.material.rotation += particle.angularVelocity * dt;
    }
  }

  private loadTexture(): void {
    this.loader.load(
      EFFECT_TEXTURE_PATH,
      (texture) => {
        this.texture = this.keyOutBackground(texture);
      },
      undefined,
      (err) => {
        console.warn(`[RocketPickupEffectSystem] Effect texture load failed for ${EFFECT_TEXTURE_PATH}.`, err);
      },
    );
  }

  private keyOutBackground(texture: THREE.Texture): THREE.Texture {
    const source = texture.image as CanvasImageSource & { width?: number; height?: number };
    const width = Number(source?.width ?? 0);
    const height = Number(source?.height ?? 0);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      this.tuneTexture(texture);
      return texture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      this.tuneTexture(texture);
      return texture;
    }

    ctx.drawImage(source, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const key = this.estimateKeyColor(data, width, height);
    const edge0 = CONFIG.EFFECTS.ROCKET_SPARK_KEY_THRESHOLD;
    const edge1 = edge0 + CONFIG.EFFECTS.ROCKET_SPARK_KEY_SOFTNESS;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = data[idx] / 255;
        const g = data[idx + 1] / 255;
        const b = data[idx + 2] / 255;
        const a = data[idx + 3] / 255;

        const dist = Math.sqrt((r - key.r) ** 2 + (g - key.g) ** 2 + (b - key.b) ** 2);
        let keep = this.smoothstep(edge0, edge1, dist);
        const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
        keep *= this.smoothstep(0.35, 0.9, luminance);
        keep *= a;

        if (keep < CONFIG.EFFECTS.ROCKET_SPARK_KEY_ALPHA_CUTOFF) {
          keep = 0;
        }
        data[idx + 3] = Math.round(data[idx + 3] * keep);
      }
    }

    ctx.putImageData(imageData, 0, 0);
    texture.dispose();
    const cleaned = new THREE.CanvasTexture(canvas);
    this.tuneTexture(cleaned);
    return cleaned;
  }

  private tuneTexture(texture: THREE.Texture): void {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
  }

  private estimateKeyColor(data: Uint8ClampedArray, width: number, height: number): { r: number; g: number; b: number } {
    const points: Array<[number, number]> = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
      [Math.floor(width * 0.5), 0],
      [Math.floor(width * 0.5), height - 1],
      [0, Math.floor(height * 0.5)],
      [width - 1, Math.floor(height * 0.5)],
    ];

    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;

    for (const [x, y] of points) {
      const xx = Math.max(0, Math.min(width - 1, x));
      const yy = Math.max(0, Math.min(height - 1, y));
      const idx = (yy * width + xx) * 4;
      r += data[idx] / 255;
      g += data[idx + 1] / 255;
      b += data[idx + 2] / 255;
      n++;
    }

    const inv = n > 0 ? 1 / n : 1;
    return { r: r * inv, g: g * inv, b: b * inv };
  }

  private smoothstep(edge0: number, edge1: number, x: number): number {
    if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  private createPool(): void {
    for (let i = 0; i < CONFIG.EFFECTS.ROCKET_SPARK_POOL_SIZE; i++) {
      const material = new THREE.SpriteMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        alphaTest: 0.18,
        depthWrite: false,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 2;
      this.scene.add(sprite);

      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0,
        baseOpacity: 0,
        baseSize: 0,
        angularVelocity: 0,
        sprite,
        material,
        velocity: new THREE.Vector3(),
      });
    }
  }

  private acquireParticle(): SparkParticle {
    const len = this.particles.length;
    for (let i = 0; i < len; i++) {
      const idx = (this.cursor + i) % len;
      const particle = this.particles[idx];
      if (particle.active) continue;
      this.cursor = (idx + 1) % len;
      return particle;
    }

    const fallback = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % len;
    return fallback;
  }

  private deactivateParticle(particle: SparkParticle): void {
    particle.active = false;
    particle.sprite.visible = false;
    particle.material.opacity = 0;
  }

  private randomRange(min: number, max: number): number {
    return min + (max - min) * Math.random();
  }

  private randomInt(min: number, max: number): number {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  setGraphicsQuality(density: number): void {
    this.qualityDensity = Math.max(0, Math.min(1, density));
  }
}

