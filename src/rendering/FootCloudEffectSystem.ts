import * as THREE from 'three';
import { CONFIG } from '../config';
import { Surface } from '../types';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { assetUrl } from '../core/assetUrl';

interface CloudParticle {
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

const EFFECT_TEXTURE_PATHS = [
  assetUrl('assets/effects/cloud_effect_01.png'),
  assetUrl('assets/effects/cloud_effect_02.png'),
  assetUrl('assets/effects/cloud_effect_03.png'),
] as const;

export class FootCloudEffectSystem {
  private readonly loader = new THREE.TextureLoader();
  private readonly textures: THREE.Texture[] = [];
  private readonly particles: CloudParticle[] = [];
  private cursor = 0;
  private readonly forward = new THREE.Vector3(0, 0, -1);
  private qualityDensity = 1;

  constructor(private readonly scene: THREE.Scene) {
    this.loadTextures();
    this.createPool();
  }

  spawnBurst(x: number, y: number, z: number, surface: Surface): void {
    if (this.textures.length === 0) return;

    const inward = SurfaceSystem.inwardNormal(surface);
    const lateral = SurfaceSystem.lateralAxis(surface);
    const baseCount = this.randomInt(CONFIG.EFFECTS.FOOT_CLOUD_BURST_MIN, CONFIG.EFFECTS.FOOT_CLOUD_BURST_MAX);
    const count = Math.round(baseCount * this.qualityDensity);
    if (count <= 0) return;

    for (let i = 0; i < count; i++) {
      const particle = this.acquireParticle();
      const texture = this.textures[this.randomInt(0, this.textures.length - 1)];
      if (particle.material.map !== texture) {
        particle.material.map = texture;
        particle.material.needsUpdate = true;
      }

      const jitterLat = this.randomRange(-CONFIG.EFFECTS.FOOT_CLOUD_LAT_SPREAD, CONFIG.EFFECTS.FOOT_CLOUD_LAT_SPREAD);
      const jitterFwd = this.randomRange(-CONFIG.EFFECTS.FOOT_CLOUD_FWD_SPREAD, CONFIG.EFFECTS.FOOT_CLOUD_FWD_SPREAD);
      const forwardBias = CONFIG.EFFECTS.FOOT_CLOUD_FORWARD_BIAS;
      particle.sprite.position.set(
        x + inward.x * CONFIG.EFFECTS.FOOT_CLOUD_SURFACE_OFFSET + lateral.x * jitterLat + this.forward.x * (forwardBias + jitterFwd),
        y + inward.y * CONFIG.EFFECTS.FOOT_CLOUD_SURFACE_OFFSET + lateral.y * jitterLat + this.forward.y * (forwardBias + jitterFwd),
        z + inward.z * CONFIG.EFFECTS.FOOT_CLOUD_SURFACE_OFFSET + lateral.z * jitterLat + this.forward.z * (forwardBias + jitterFwd),
      );

      const speedLat = this.randomRange(CONFIG.EFFECTS.FOOT_CLOUD_SPEED_LAT_MIN, CONFIG.EFFECTS.FOOT_CLOUD_SPEED_LAT_MAX);
      const speedFwd = this.randomRange(CONFIG.EFFECTS.FOOT_CLOUD_SPEED_FWD_MIN, CONFIG.EFFECTS.FOOT_CLOUD_SPEED_FWD_MAX);
      const speedInward = this.randomRange(
        CONFIG.EFFECTS.FOOT_CLOUD_SPEED_INWARD_MIN,
        CONFIG.EFFECTS.FOOT_CLOUD_SPEED_INWARD_MAX,
      );
      particle.velocity.set(
        lateral.x * speedLat + this.forward.x * speedFwd + inward.x * speedInward,
        lateral.y * speedLat + this.forward.y * speedFwd + inward.y * speedInward,
        lateral.z * speedLat + this.forward.z * speedFwd + inward.z * speedInward,
      );

      particle.life = this.randomRange(CONFIG.EFFECTS.FOOT_CLOUD_LIFE_MIN, CONFIG.EFFECTS.FOOT_CLOUD_LIFE_MAX);
      particle.maxLife = particle.life;
      particle.baseOpacity = this.randomRange(
        CONFIG.EFFECTS.FOOT_CLOUD_OPACITY_MIN,
        CONFIG.EFFECTS.FOOT_CLOUD_OPACITY_MAX,
      );
      particle.baseSize = this.randomRange(CONFIG.EFFECTS.FOOT_CLOUD_SIZE_MIN, CONFIG.EFFECTS.FOOT_CLOUD_SIZE_MAX);
      particle.angularVelocity = this.randomRange(CONFIG.EFFECTS.FOOT_CLOUD_SPIN_MIN, CONFIG.EFFECTS.FOOT_CLOUD_SPIN_MAX);
      particle.sprite.scale.setScalar(particle.baseSize);
      particle.material.opacity = particle.baseOpacity;
      particle.material.rotation = this.randomRange(-Math.PI, Math.PI);
      particle.active = true;
      particle.sprite.visible = true;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const damping = Math.pow(CONFIG.EFFECTS.FOOT_CLOUD_DAMPING_60FPS, dt * 60);

    for (const particle of this.particles) {
      if (!particle.active) continue;

      particle.life -= dt;
      if (particle.life <= 0) {
        this.deactivateParticle(particle);
        continue;
      }

      const t = particle.life / particle.maxLife;
      particle.material.opacity = particle.baseOpacity * t * t;
      const scale = particle.baseSize * (1 + (1 - t) * CONFIG.EFFECTS.FOOT_CLOUD_GROWTH);
      particle.sprite.scale.setScalar(scale);
      particle.sprite.position.addScaledVector(particle.velocity, dt);
      particle.velocity.multiplyScalar(damping);
      particle.material.rotation += particle.angularVelocity * dt;
    }
  }

  private loadTextures(): void {
    for (const path of EFFECT_TEXTURE_PATHS) {
      this.loader.load(
        path,
        (texture) => {
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.magFilter = THREE.LinearFilter;
          texture.generateMipmaps = true;
          texture.wrapS = THREE.ClampToEdgeWrapping;
          texture.wrapT = THREE.ClampToEdgeWrapping;
          texture.needsUpdate = true;
          this.textures.push(texture);
        },
        undefined,
        (err) => {
          console.warn(`[FootCloudEffectSystem] Effect texture load failed for ${path}.`, err);
        },
      );
    }
  }

  private createPool(): void {
    for (let i = 0; i < CONFIG.EFFECTS.FOOT_CLOUD_POOL_SIZE; i++) {
      const material = new THREE.SpriteMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 1;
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

  private acquireParticle(): CloudParticle {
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

  private deactivateParticle(particle: CloudParticle): void {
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
