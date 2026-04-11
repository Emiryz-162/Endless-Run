import * as THREE from 'three';
import { CONFIG } from '../config';

// Three.js scene, renderer, and basic lighting setup.
// PERF: No shadows, no post-processing, no anti-aliasing on mobile.

export class Renderer {
  readonly scene:    THREE.Scene;
  readonly camera:   THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly cloudDome = new THREE.Group();
  private readonly cloudLayers: Array<{
    map: THREE.Texture;
    speedU: number;
    speedV: number;
  }> = [];
  private readonly cloudLayerGeo = new THREE.SphereGeometry(180, 20, 12);
  private readonly cloudKeyThreshold = 0.22;
  private readonly cloudKeySoftness = 0.18;

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(CONFIG.COLOR.TUNNEL_BG);
    this.scene.fog = new THREE.Fog(CONFIG.COLOR.FOG, CONFIG.FOG_NEAR, CONFIG.FOG_FAR);

    const w = window.innerWidth;
    const h = window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(
      CONFIG.FOV,
      w / h,
      CONFIG.NEAR,
      CONFIG.FAR,
    );

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,  // PERF: always disabled for mobile stability
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.PIXEL_RATIO_MAX));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = false;  // PERF: no shadows

    // Lights — simple two-light setup
    const ambient = new THREE.AmbientLight(CONFIG.COLOR.AMBIENT_LIGHT, 0.6);
    this.scene.add(ambient);

    const dirLight = new THREE.DirectionalLight(CONFIG.COLOR.DIR_LIGHT, 0.9);
    dirLight.position.set(5, 10, 5);
    this.scene.add(dirLight);

    this.setupSkyVisuals();

    // Handle resize
    window.addEventListener('resize', () => this.onResize(canvas));
  }

  render(): void {
    this.updateSkyVisuals();
    this.renderer.render(this.scene, this.camera);
  }

  private setupSkyVisuals(): void {
    this.scene.background = this.createSoftSkyBackgroundTexture();

    const cloudTextures = [
      '/assets/sky/textures/cloud_soft_01.png',
      '/assets/sky/textures/cloud_soft_02.png',
      '/assets/sky/textures/cloud_soft_03.png',
    ] as const;

    this.cloudDome.renderOrder = -1;
    this.scene.add(this.cloudDome);

    for (let i = 0; i < cloudTextures.length; i++) {
      const path = cloudTextures[i];
      this.textureLoader.load(
        path,
        (texture) => {
          const cloudTexture = this.makeCloudCutoutTexture(texture);
          cloudTexture.colorSpace = THREE.SRGBColorSpace;
          cloudTexture.wrapS = THREE.RepeatWrapping;
          cloudTexture.wrapT = THREE.RepeatWrapping;
          cloudTexture.repeat.set(4.2 + i * 1.1, 2.9 + i * 0.8);
          cloudTexture.offset.set(i * 0.13, i * 0.09);

          const material = new THREE.MeshBasicMaterial({
            map: cloudTexture,
            transparent: true,
            opacity: 0.36 - i * 0.06,
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            alphaTest: 0.05,
          });

          const layer = new THREE.Mesh(this.cloudLayerGeo, material);
          const scalar = 1 - i * 0.08;
          layer.scale.setScalar(scalar);
          this.cloudDome.add(layer);
          this.cloudLayers.push({
            map: cloudTexture,
            speedU: 0.00008 + i * 0.00005,
            speedV: 0.00004 + i * 0.00003,
          });
        },
        undefined,
        (err) => {
          console.warn(`[Renderer] Cloud texture load failed for ${path}.`, err);
        },
      );
    }
  }

  private updateSkyVisuals(): void {
    this.cloudDome.position.set(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    for (const layer of this.cloudLayers) {
      layer.map.offset.x = (layer.map.offset.x + layer.speedU) % 1;
      layer.map.offset.y = (layer.map.offset.y + layer.speedV) % 1;
    }
  }

  private createSoftSkyBackgroundTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const data = new Uint8Array([120, 215, 255, 255]);
      const fallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
      fallback.colorSpace = THREE.SRGBColorSpace;
      fallback.mapping = THREE.EquirectangularReflectionMapping;
      fallback.needsUpdate = true;
      return fallback;
    }

    const w = canvas.width;
    const h = canvas.height;

    const skyGradient = ctx.createLinearGradient(0, 0, 0, h);
    skyGradient.addColorStop(0, '#9be8ff');
    skyGradient.addColorStop(0.46, '#68d7ff');
    skyGradient.addColorStop(1, '#49c5f6');
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, w, h);

    const sunGlow = ctx.createRadialGradient(w * 0.28, h * 0.2, 0, w * 0.28, h * 0.2, h * 0.65);
    sunGlow.addColorStop(0, 'rgba(255,255,255,0.38)');
    sunGlow.addColorStop(0.4, 'rgba(255,255,255,0.14)');
    sunGlow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    const horizonGlow = ctx.createLinearGradient(0, h * 0.64, 0, h);
    horizonGlow.addColorStop(0, 'rgba(240, 252, 255, 0)');
    horizonGlow.addColorStop(1, 'rgba(240, 252, 255, 0.22)');
    ctx.fillStyle = horizonGlow;
    ctx.fillRect(0, 0, w, h);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    return texture;
  }

  private makeCloudCutoutTexture(texture: THREE.Texture): THREE.Texture {
    const source = texture.image as CanvasImageSource & { width?: number; height?: number };
    const width = Number(source?.width ?? 0);
    const height = Number(source?.height ?? 0);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return texture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return texture;
    }

    ctx.drawImage(source, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const { data } = imageData;
    const key = this.estimateCloudKeyColor(data, width, height);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const dist = Math.sqrt((r - key.r) ** 2 + (g - key.g) ** 2 + (b - key.b) ** 2);
      const keep = this.smoothstep(this.cloudKeyThreshold, this.cloudKeyThreshold + this.cloudKeySoftness, dist);
      data[i + 3] = Math.round(data[i + 3] * keep);
    }

    ctx.putImageData(imageData, 0, 0);
    texture.dispose();

    const cleaned = new THREE.CanvasTexture(canvas);
    cleaned.colorSpace = THREE.SRGBColorSpace;
    return cleaned;
  }

  private estimateCloudKeyColor(
    data: Uint8ClampedArray,
    width: number,
    height: number,
  ): { r: number; g: number; b: number } {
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

  private onResize(_canvas: HTMLCanvasElement): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.PIXEL_RATIO_MAX));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
