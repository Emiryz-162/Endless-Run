import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ChunkData, ObstacleType, Surface } from '../types';
import { CONFIG } from '../config';

const W = CONFIG.TUNNEL_HALF_WIDTH;
const CL = CONFIG.CHUNK_LENGTH;
const N = CONFIG.TILES_PER_CHUNK;
const TW = (W * 2) / N;
const SLAB = 0.18;
const MAX_OBSTACLES_PER_CHUNK = N * 4;

const TILE_COLORS = [
  CONFIG.COLOR.FLOOR,
  CONFIG.COLOR.WALL_RIGHT,
  CONFIG.COLOR.CEILING,
  CONFIG.COLOR.WALL_LEFT,
] as const;

const BACKDROP_COLORS = [
  CONFIG.COLOR.BACKDROP_FLOOR,
  CONFIG.COLOR.BACKDROP_RIGHT,
  CONFIG.COLOR.BACKDROP_CEILING,
  CONFIG.COLOR.BACKDROP_LEFT,
] as const;

interface BackdropConfig {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
}

const BACKDROP_CFG: BackdropConfig[] = [
  { px: 0, py: -(W + 0.02), pz: -CL / 2, rx: -Math.PI / 2, ry: 0, rz: 0 },
  { px: W + 0.02, py: 0, pz: -CL / 2, rx: 0, ry: Math.PI / 2, rz: 0 },
  { px: 0, py: W + 0.02, pz: -CL / 2, rx: Math.PI / 2, ry: 0, rz: 0 },
  { px: -(W + 0.02), py: 0, pz: -CL / 2, rx: 0, ry: -Math.PI / 2, rz: 0 },
];

const MUSHROOM_FALLBACK_CAP = new THREE.Color(0xef4444);
const MUSHROOM_FALLBACK_STEM = new THREE.Color(0xf5deb3);
const MUSHROOM_FALLBACK_SPOTS = new THREE.Color(0xfff7e6);

export interface ChunkSharedAssets {
  tileGeo: THREE.BoxGeometry;
  tileMats: THREE.MeshLambertMaterial[];
  backdropGeo: THREE.PlaneGeometry;
  backdropMats: THREE.MeshLambertMaterial[];
  mushroomFallbackGeo: THREE.CylinderGeometry;
  mushroomFallbackMat: THREE.MeshLambertMaterial;
  thornFallbackGeo: THREE.IcosahedronGeometry;
  thornFallbackMat: THREE.MeshLambertMaterial;
  railPostGeo: THREE.BoxGeometry;
  railPostMat: THREE.MeshLambertMaterial;
  railLineGeo: THREE.BoxGeometry;
  railLineMat: THREE.MeshLambertMaterial;
}

interface ObstacleSlot {
  root: THREE.Group;
  mushroomRoot: THREE.Group;
  mushroomFallback: THREE.Mesh;
  mushroomModel: THREE.Object3D | null;

  thornRoot: THREE.Group;
  thornBallRoot: THREE.Group;
  thornFallback: THREE.Mesh;
  thornModel: THREE.Object3D | null;
  railLeftPost: THREE.Mesh;
  railRightPost: THREE.Mesh;
  railLine: THREE.Mesh;

  type: number;
  surface: Surface;
  localZ: number;
  centerLateral: number;
  currentLateral: number;
  halfSpan: number;
  speed: number;
  phase: number;
  mushroomScaleMul: number;
  mushroomHitRadius: number;
  mushroomHitHalfDepth: number;
  mushroomHitHeight: number;
}

type UnknownRecord = Record<string, unknown>;

export class Chunk {
  private static readonly loader = new GLTFLoader();
  private static readonly bounds = new THREE.Box3();
  private static readonly size = new THREE.Vector3();
  private static readonly center = new THREE.Vector3();
  private static modelsRequested = false;
  private static mushroomTemplate: THREE.Object3D | null = null;
  private static thornTemplate: THREE.Object3D | null = null;
  private static mushroomScale = 1;
  private static thornScale = 1;
  private static mushroomHitRadius: number = TW * 0.25;
  private static mushroomHitHalfDepth: number = TW * 0.25;
  private static mushroomHitHeight: number = CONFIG.MUSHROOM_MODEL_HEIGHT;
  private static thornHitRadius: number = CONFIG.THORN_MODEL_RADIUS;
  private static thornHitHalfDepth: number = CONFIG.THORN_MODEL_RADIUS;
  private static readonly liveSlots = new Set<ObstacleSlot>();

  readonly group: THREE.Group;
  readonly tileInstances: THREE.InstancedMesh[];
  readonly backdropMeshes: THREE.Mesh[];

  data: ChunkData | null = null;
  worldZ = 0;
  isActive = false;
  index = -1;

  private readonly obstacleSlots: ObstacleSlot[] = [];
  private readonly tileDummy = new THREE.Object3D();
  private readonly tileHiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly assets: ChunkSharedAssets) {
    this.group = new THREE.Group();
    this.tileInstances = [];
    this.backdropMeshes = [];

    for (let s = 0; s < 4; s++) {
      const mesh = new THREE.InstancedMesh(this.assets.tileGeo, this.assets.tileMats[s], N);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // PERF/ROBUSTNESS: Instanced bounds can be conservative and clip edge strips.
      // Disable frustum culling to prevent missing tiles on side walls.
      mesh.frustumCulled = false;
      for (let t = 0; t < N; t++) {
        mesh.setMatrixAt(t, this.tileHiddenMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
      this.tileInstances.push(mesh);
    }

    for (let s = 0; s < 4; s++) {
      const mesh = new THREE.Mesh(this.assets.backdropGeo, this.assets.backdropMats[s]);
      const cfg = BACKDROP_CFG[s];
      mesh.position.set(cfg.px, cfg.py, cfg.pz);
      mesh.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      this.group.add(mesh);
      this.backdropMeshes.push(mesh);
    }

    for (let i = 0; i < MAX_OBSTACLES_PER_CHUNK; i++) {
      const slot = this.createObstacleSlot();
      this.obstacleSlots.push(slot);
      this.group.add(slot.root);
      Chunk.liveSlots.add(slot);
      Chunk.applyModelsToSlot(slot);
    }

    Chunk.ensureModelsRequested();
  }

  activate(data: ChunkData, worldZ: number, scene: THREE.Scene): void {
    this.data = data;
    this.worldZ = worldZ;
    this.index = data.index;
    this.isActive = true;

    this.group.position.z = worldZ;
    this.applyData();
    scene.add(this.group);
  }

  deactivate(scene: THREE.Scene): void {
    this.isActive = false;
    this.data = null;
    scene.remove(this.group);

    for (let s = 0; s < 4; s++) {
      const instanced = this.tileInstances[s];
      for (let t = 0; t < N; t++) {
        instanced.setMatrixAt(t, this.tileHiddenMatrix);
      }
      instanced.instanceMatrix.needsUpdate = true;
    }

    for (const slot of this.obstacleSlots) {
      this.clearObstacleSlot(slot);
    }
  }

  updateObstacles(elapsedTime: number): void {
    if (!this.isActive) return;

    for (const slot of this.obstacleSlots) {
      if (slot.type !== ObstacleType.THORN_BALL_RAIL) continue;
      this.updateThornMotion(slot, elapsedTime);
    }
  }

  hasObstacleHit(surface: Surface, worldZ: number, lateral: number, heightAboveSurface: number): boolean {
    if (!this.isActive) return false;

    for (const slot of this.obstacleSlots) {
      if (slot.surface !== surface) continue;

      const hazardWorldZ = this.worldZ + slot.localZ;
      const zDelta = Math.abs(worldZ - hazardWorldZ);

      if (slot.type === ObstacleType.MUSHROOM) {
        if (heightAboveSurface > slot.mushroomHitHeight) continue;
        if (Math.abs(lateral - slot.centerLateral) > slot.mushroomHitRadius) continue;
        if (zDelta > slot.mushroomHitHalfDepth) continue;
        return true;
      }

      if (slot.type === ObstacleType.THORN_BALL_RAIL) {
        if (heightAboveSurface > CONFIG.THORN_CLEARANCE_HEIGHT) continue;
        if (Math.abs(lateral - slot.currentLateral) > Math.max(CONFIG.THORN_LATERAL_HIT_RADIUS, Chunk.thornHitRadius)) {
          continue;
        }
        if (zDelta > Math.max(CONFIG.THORN_Z_HIT_HALF, Chunk.thornHitHalfDepth)) continue;
        return true;
      }
    }

    return false;
  }

  private applyData(): void {
    if (!this.data) return;

    let obstacleSlotIdx = 0;

    for (let s = 0; s < 4; s++) {
      const surface = s as Surface;
      const surfData = this.data.surfaces[s];
      const instanced = this.tileInstances[s];

      for (let t = 0; t < N; t++) {
        const tile = surfData[t];

        if (!tile.hasTile) {
          instanced.setMatrixAt(t, this.tileHiddenMatrix);
          continue;
        }

        const lateral = -W + TW * 0.5 + t * TW;
        const localZ = -CL / 2;
        this.placeTile(surface, lateral, localZ);
        instanced.setMatrixAt(t, this.tileDummy.matrix);

        if (tile.obstacleType >= 0 && obstacleSlotIdx < this.obstacleSlots.length) {
          const slot = this.obstacleSlots[obstacleSlotIdx++];
          this.activateObstacleSlot(slot, surface, lateral, localZ, tile.obstacleType, obstacleSlotIdx);
        }
      }

      instanced.instanceMatrix.needsUpdate = true;
    }

    for (let i = obstacleSlotIdx; i < this.obstacleSlots.length; i++) {
      this.clearObstacleSlot(this.obstacleSlots[i]);
    }
  }

  private createObstacleSlot(): ObstacleSlot {
    const root = new THREE.Group();

    const mushroomRoot = new THREE.Group();
    const mushroomFallback = new THREE.Mesh(this.assets.mushroomFallbackGeo, this.assets.mushroomFallbackMat);
    mushroomFallback.visible = true;
    mushroomRoot.add(mushroomFallback);

    const thornRoot = new THREE.Group();
    const thornBallRoot = new THREE.Group();
    const thornFallback = new THREE.Mesh(this.assets.thornFallbackGeo, this.assets.thornFallbackMat);
    thornFallback.visible = true;
    thornBallRoot.add(thornFallback);

    const railLeftPost = new THREE.Mesh(this.assets.railPostGeo, this.assets.railPostMat);
    const railRightPost = new THREE.Mesh(this.assets.railPostGeo, this.assets.railPostMat);
    const railLine = new THREE.Mesh(this.assets.railLineGeo, this.assets.railLineMat);

    thornRoot.add(railLeftPost, railRightPost, railLine, thornBallRoot);

    root.add(mushroomRoot, thornRoot);
    root.visible = false;

    return {
      root,
      mushroomRoot,
      mushroomFallback,
      mushroomModel: null,
      thornRoot,
      thornBallRoot,
      thornFallback,
      thornModel: null,
      railLeftPost,
      railRightPost,
      railLine,
      type: -1,
      surface: Surface.FLOOR,
      localZ: 0,
      centerLateral: 0,
      currentLateral: 0,
      halfSpan: TW,
      speed: CONFIG.THORN_MOVE_SPEED_MIN,
      phase: 0,
      mushroomScaleMul: 1,
      mushroomHitRadius: Chunk.mushroomHitRadius,
      mushroomHitHalfDepth: Chunk.mushroomHitHalfDepth,
      mushroomHitHeight: Chunk.mushroomHitHeight,
    };
  }

  private clearObstacleSlot(slot: ObstacleSlot): void {
    slot.type = -1;
    slot.root.visible = false;
    slot.mushroomRoot.visible = false;
    slot.thornRoot.visible = false;
  }

  private activateObstacleSlot(
    slot: ObstacleSlot,
    surface: Surface,
    lateral: number,
    localZ: number,
    type: number,
    obstacleSlotIdx: number,
  ): void {
    slot.type = type;
    slot.surface = surface;
    slot.localZ = localZ;
    slot.centerLateral = lateral;
    slot.currentLateral = lateral;
    slot.root.visible = true;

    if (type === ObstacleType.THORN_BALL_RAIL) {
      slot.mushroomRoot.visible = false;
      slot.thornRoot.visible = true;
      this.configureThornMotion(slot, obstacleSlotIdx);
      this.updateThornMotion(slot, 0);
      return;
    }

    slot.thornRoot.visible = false;
    slot.mushroomRoot.visible = true;
    this.configureMushroom(slot, obstacleSlotIdx);
    this.placeSurfaceObject(slot.mushroomRoot, surface, lateral, localZ, SLAB + 0.01);
  }

  private configureMushroom(slot: ObstacleSlot, obstacleSlotIdx: number): void {
    const scaleRnd = this.obstacleRand01(obstacleSlotIdx, 0xa341316c);
    const minScale = CONFIG.MUSHROOM_SCALE_VARIATION_MIN;
    const maxScale = CONFIG.MUSHROOM_SCALE_VARIATION_MAX;
    slot.mushroomScaleMul = minScale + (maxScale - minScale) * scaleRnd;
    slot.mushroomRoot.scale.setScalar(slot.mushroomScaleMul);
    this.refreshMushroomHitMetrics(slot);
  }

  private obstacleRand01(obstacleSlotIdx: number, salt: number): number {
    let seed = (this.index + 1) ^ Math.imul(obstacleSlotIdx + 1, 0x9e3779b1) ^ salt;
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed ^= seed >>> 16;
    return (seed >>> 0) / 0xffffffff;
  }

  private refreshMushroomHitMetrics(slot: ObstacleSlot): void {
    slot.mushroomHitRadius = Math.max(0.1, Chunk.mushroomHitRadius * slot.mushroomScaleMul);
    slot.mushroomHitHalfDepth = Math.max(0.1, Chunk.mushroomHitHalfDepth * slot.mushroomScaleMul);
    slot.mushroomHitHeight = Math.max(0.15, Chunk.mushroomHitHeight * slot.mushroomScaleMul);
  }

  private configureThornMotion(slot: ObstacleSlot, obstacleSlotIdx: number): void {
    const seed = ((this.index + 1) * 2654435761 + obstacleSlotIdx * 1013904223) >>> 0;
    const phase01 = (seed & 1023) / 1023;
    const speed01 = ((seed >>> 10) & 1023) / 1023;

    const maxHalfSpan = Math.max(0.22, (W - 0.35) - Math.abs(slot.centerLateral));
    const targetHalfSpan = CONFIG.THORN_RAIL_HALF_SPAN_TILES * TW;
    slot.halfSpan = Math.max(0.22, Math.min(targetHalfSpan, maxHalfSpan));
    slot.phase = phase01 * Math.PI * 2;
    slot.speed =
      CONFIG.THORN_MOVE_SPEED_MIN +
      (CONFIG.THORN_MOVE_SPEED_MAX - CONFIG.THORN_MOVE_SPEED_MIN) * speed01;
  }

  private updateThornMotion(slot: ObstacleSlot, elapsedTime: number): void {
    const wave = Math.sin(elapsedTime * slot.speed + slot.phase);
    slot.currentLateral = slot.centerLateral + wave * slot.halfSpan;

    this.placeSurfaceObject(
      slot.railLine,
      slot.surface,
      slot.centerLateral,
      slot.localZ,
      SLAB + CONFIG.THORN_RAIL_HEIGHT,
    );
    slot.railLine.scale.set(slot.halfSpan * 2, 1, 1);

    this.placeSurfaceObject(
      slot.railLeftPost,
      slot.surface,
      slot.centerLateral - slot.halfSpan,
      slot.localZ,
      SLAB + CONFIG.THORN_RAIL_HEIGHT,
    );
    this.placeSurfaceObject(
      slot.railRightPost,
      slot.surface,
      slot.centerLateral + slot.halfSpan,
      slot.localZ,
      SLAB + CONFIG.THORN_RAIL_HEIGHT,
    );

    this.placeSurfaceObject(
      slot.thornBallRoot,
      slot.surface,
      slot.currentLateral,
      slot.localZ,
      SLAB + CONFIG.THORN_BALL_HEIGHT,
    );
  }

  private placeTile(surface: Surface, lateral: number, localZ: number): void {
    this.tileDummy.scale.set(1, 1, 1);

    switch (surface) {
      case Surface.FLOOR:
        this.tileDummy.position.set(lateral, -W + SLAB / 2, localZ);
        this.tileDummy.rotation.set(0, 0, 0);
        break;
      case Surface.RIGHT:
        this.tileDummy.position.set(W - SLAB / 2, lateral, localZ);
        this.tileDummy.rotation.set(0, 0, -Math.PI / 2);
        break;
      case Surface.CEILING:
        this.tileDummy.position.set(-lateral, W - SLAB / 2, localZ);
        this.tileDummy.rotation.set(0, 0, Math.PI);
        break;
      case Surface.LEFT:
        this.tileDummy.position.set(-W + SLAB / 2, -lateral, localZ);
        this.tileDummy.rotation.set(0, 0, Math.PI / 2);
        break;
    }

    this.tileDummy.updateMatrix();
  }

  private placeSurfaceObject(
    object: THREE.Object3D,
    surface: Surface,
    lateral: number,
    localZ: number,
    inwardOffset: number,
  ): void {
    switch (surface) {
      case Surface.FLOOR:
        object.position.set(lateral, -W + inwardOffset, localZ);
        object.rotation.set(0, 0, 0);
        break;
      case Surface.RIGHT:
        object.position.set(W - inwardOffset, lateral, localZ);
        // On RIGHT wall, model local +Y must point toward tunnel center (-X).
        object.rotation.set(0, 0, Math.PI / 2);
        break;
      case Surface.CEILING:
        object.position.set(-lateral, W - inwardOffset, localZ);
        object.rotation.set(0, 0, Math.PI);
        break;
      case Surface.LEFT:
        object.position.set(-W + inwardOffset, -lateral, localZ);
        // On LEFT wall, model local +Y must point toward tunnel center (+X).
        object.rotation.set(0, 0, -Math.PI / 2);
        break;
    }
  }

  private static ensureModelsRequested(): void {
    if (this.modelsRequested) return;
    this.modelsRequested = true;

    this.loader.load(
      '/assets/models/low_poly_mushroom.glb',
      (gltf) => {
        this.mushroomTemplate = gltf.scene;
        this.restoreMushroomColors(this.mushroomTemplate);
        this.bounds.setFromObject(gltf.scene);
        this.bounds.getSize(this.size);
        const sourceHeight = Math.max(this.size.y, 0.0001);
        this.mushroomScale = CONFIG.MUSHROOM_MODEL_HEIGHT / sourceHeight;
        Chunk.mushroomHitRadius = Math.max(
          0.12,
          (this.size.x * this.mushroomScale) * 0.5 * CONFIG.MUSHROOM_HIT_RADIUS_MULTIPLIER,
        );
        Chunk.mushroomHitHalfDepth = Math.max(
          0.12,
          (this.size.z * this.mushroomScale) * 0.5 * CONFIG.MUSHROOM_HIT_DEPTH_MULTIPLIER,
        );
        Chunk.mushroomHitHeight = Math.max(
          0.2,
          this.size.y * this.mushroomScale * CONFIG.MUSHROOM_HIT_HEIGHT_MULTIPLIER,
        );
        this.syncModelsToSlots();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Mushroom model load failed, using fallback.', err);
      },
    );

    this.loader.load(
      '/assets/models/thorn_ball.glb',
      (gltf) => {
        this.thornTemplate = gltf.scene;
        this.bounds.setFromObject(gltf.scene);
        this.bounds.getSize(this.size);
        const sourceDiameter = Math.max(this.size.x, this.size.y, this.size.z, 0.0001);
        this.thornScale = (CONFIG.THORN_MODEL_RADIUS * 2) / sourceDiameter;
        Chunk.thornHitRadius = Math.max(0.12, (this.size.x * this.thornScale) * 0.5);
        Chunk.thornHitHalfDepth = Math.max(0.12, (this.size.z * this.thornScale) * 0.5);
        this.syncModelsToSlots();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Thorn model load failed, using fallback.', err);
      },
    );
  }

  private static syncModelsToSlots(): void {
    for (const slot of this.liveSlots) {
      this.applyModelsToSlot(slot);
      slot.mushroomHitRadius = Math.max(0.1, Chunk.mushroomHitRadius * slot.mushroomScaleMul);
      slot.mushroomHitHalfDepth = Math.max(0.1, Chunk.mushroomHitHalfDepth * slot.mushroomScaleMul);
      slot.mushroomHitHeight = Math.max(0.15, Chunk.mushroomHitHeight * slot.mushroomScaleMul);
    }
  }

  private static applyModelsToSlot(slot: ObstacleSlot): void {
    if (this.mushroomTemplate && slot.mushroomModel === null) {
      const clone = this.mushroomTemplate.clone(true);
      clone.scale.setScalar(this.mushroomScale);
      this.bounds.setFromObject(clone);
      this.bounds.getCenter(this.center);
      // Keep mushroom base on the surface while centering lateral/depth axes.
      clone.position.x -= this.center.x;
      clone.position.z -= this.center.z;
      clone.position.y -= this.bounds.min.y;
      slot.mushroomRoot.add(clone);
      slot.mushroomModel = clone;
      slot.mushroomFallback.visible = false;
    }

    if (this.thornTemplate && slot.thornModel === null) {
      const clone = this.thornTemplate.clone(true);
      clone.scale.setScalar(this.thornScale);
      this.bounds.setFromObject(clone);
      this.bounds.getCenter(this.center);
      clone.position.sub(this.center);
      slot.thornBallRoot.add(clone);
      slot.thornModel = clone;
      slot.thornFallback.visible = false;
    }
  }

  private static restoreMushroomColors(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        const specGloss = this.extractSpecGlossDiffuse(material);
        if (specGloss !== null) {
          this.applyMaterialColor(material, specGloss.r, specGloss.g, specGloss.b);
          continue;
        }

        const name = material.name.toLowerCase();
        if (name.includes('001')) {
          this.applyMaterialColor(material, MUSHROOM_FALLBACK_CAP.r, MUSHROOM_FALLBACK_CAP.g, MUSHROOM_FALLBACK_CAP.b);
        } else if (name.includes('002')) {
          this.applyMaterialColor(
            material,
            MUSHROOM_FALLBACK_STEM.r,
            MUSHROOM_FALLBACK_STEM.g,
            MUSHROOM_FALLBACK_STEM.b,
          );
        } else if (name.includes('003')) {
          this.applyMaterialColor(
            material,
            MUSHROOM_FALLBACK_SPOTS.r,
            MUSHROOM_FALLBACK_SPOTS.g,
            MUSHROOM_FALLBACK_SPOTS.b,
          );
        }
      }
    });
  }

  private static applyMaterialColor(material: THREE.Material, r: number, g: number, b: number): void {
    const colored = material as THREE.Material & {
      color?: THREE.Color;
      emissive?: THREE.Color;
      metalness?: number;
      roughness?: number;
    };

    if (!(colored.color instanceof THREE.Color)) return;
    colored.color.setRGB(r, g, b);
    if (colored.emissive instanceof THREE.Color) {
      colored.emissive.setRGB(0, 0, 0);
    }
    if (typeof colored.metalness === 'number') {
      colored.metalness = 0;
    }
    if (typeof colored.roughness === 'number') {
      colored.roughness = 1;
    }
    material.needsUpdate = true;
  }

  private static extractSpecGlossDiffuse(material: THREE.Material): { r: number; g: number; b: number } | null {
    const userData = material.userData as UnknownRecord;
    const gltfExtensions = userData.gltfExtensions;
    if (!gltfExtensions || typeof gltfExtensions !== 'object') return null;

    const specGloss = (gltfExtensions as UnknownRecord).KHR_materials_pbrSpecularGlossiness;
    if (!specGloss || typeof specGloss !== 'object') return null;

    const diffuseFactor = (specGloss as UnknownRecord).diffuseFactor;
    if (!Array.isArray(diffuseFactor) || diffuseFactor.length < 3) return null;

    const r = Number(diffuseFactor[0]);
    const g = Number(diffuseFactor[1]);
    const b = Number(diffuseFactor[2]);

    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
    return { r, g, b };
  }

  static createSharedAssets(): ChunkSharedAssets {
    const tileGeo = new THREE.BoxGeometry(TW, SLAB, CL);
    const tileMats = TILE_COLORS.map((color) => new THREE.MeshLambertMaterial({ color }));

    const backdropGeo = new THREE.PlaneGeometry(W * 2, CL);
    const backdropMats = BACKDROP_COLORS.map(
      (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }),
    );

    const mushroomFallbackGeo = new THREE.CylinderGeometry(TW * 0.16, TW * 0.23, CONFIG.MUSHROOM_MODEL_HEIGHT, 8);
    const mushroomFallbackMat = new THREE.MeshLambertMaterial({ color: 0xb75e3a });

    const thornFallbackGeo = new THREE.IcosahedronGeometry(CONFIG.THORN_MODEL_RADIUS, 1);
    const thornFallbackMat = new THREE.MeshLambertMaterial({ color: CONFIG.COLOR.OBSTACLE });

    const railPostGeo = new THREE.BoxGeometry(CONFIG.THORN_POST_SIZE, CONFIG.THORN_POST_HEIGHT, CONFIG.THORN_POST_SIZE);
    const railPostMat = new THREE.MeshLambertMaterial({ color: 0x6f4b3e });

    const railLineGeo = new THREE.BoxGeometry(1, CONFIG.THORN_RAIL_THICKNESS, CONFIG.THORN_RAIL_THICKNESS);
    const railLineMat = new THREE.MeshLambertMaterial({ color: 0x9aa6b2 });

    return {
      tileGeo,
      tileMats,
      backdropGeo,
      backdropMats,
      mushroomFallbackGeo,
      mushroomFallbackMat,
      thornFallbackGeo,
      thornFallbackMat,
      railPostGeo,
      railPostMat,
      railLineGeo,
      railLineMat,
    };
  }
}
