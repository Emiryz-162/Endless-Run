import * as THREE from 'three';
import { CONFIG } from '../config';

// Three.js scene, renderer, and basic lighting setup.
// PERF: No shadows, no post-processing, no anti-aliasing on mobile.

export class Renderer {
  readonly scene:    THREE.Scene;
  readonly camera:   THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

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

    // Handle resize
    window.addEventListener('resize', () => this.onResize(canvas));
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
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
