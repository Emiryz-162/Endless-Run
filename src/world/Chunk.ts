import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ChunkData, ObstacleType, PickupType, Surface, TileData } from '../types';
import { CONFIG } from '../config';
import { assetUrl } from '../core/assetUrl';

const W = CONFIG.TUNNEL_HALF_WIDTH;
const CL = CONFIG.CHUNK_LENGTH;
const N = CONFIG.TILES_PER_CHUNK;
const TW = (W * 2) / N;
const TILE_INNER_FACE_INSET = CONFIG.TILE_INNER_FACE_INSET;
const SLAB = TILE_INNER_FACE_INSET;
const TILE_VISUAL_THICKNESS = Math.max(CONFIG.TILE_VISUAL_THICKNESS, TILE_INNER_FACE_INSET);
const MAX_OBSTACLES_PER_CHUNK = N * 4;
const ENABLE_CHUNK_BACKDROP = false;
const MAX_SOLID_TILES_PER_CHUNK = N * 4;
const MAX_COLLAPSE_TILES_PER_CHUNK = N * 4;
const MAX_GRASS_DECOR_PER_CHUNK = MAX_SOLID_TILES_PER_CHUNK * CONFIG.DECORATION.GRASS_PER_TILE;
const MAX_FLOWER_DECOR_PER_CHUNK = MAX_SOLID_TILES_PER_CHUNK * CONFIG.DECORATION.FLOWERS_PER_TILE;
const GRASS_VARIANT_COUNT = 4;
const MAX_GRASS_DECOR_PER_VARIANT = Math.ceil(MAX_GRASS_DECOR_PER_CHUNK / GRASS_VARIANT_COUNT);
const MAX_PICKUPS_PER_CHUNK = MAX_SOLID_TILES_PER_CHUNK;
const PICKUP_TYPE_COUNT = 4;
const THORN_SIZE_SCALE = CONFIG.THORN_SIZE_SCALE;
const THORN_MIN_WORLD_LENGTH = CONFIG.THORN_MIN_LENGTH_TILES * TW;
const THORN_BASE_DIAMETER = Math.max(0.0001, CONFIG.THORN_MODEL_RADIUS * 2 * THORN_SIZE_SCALE);
const THORN_LENGTH_SCALE = Math.max(1, THORN_MIN_WORLD_LENGTH / THORN_BASE_DIAMETER);
const THORN_MIN_HIT_HALF_DEPTH = THORN_MIN_WORLD_LENGTH * 0.5;
const THORN_VISUAL_RADIUS = CONFIG.THORN_MODEL_RADIUS * THORN_SIZE_SCALE;

function tileCenterLateral(tileIndex: number): number {
  return -W + TW * 0.5 + tileIndex * TW;
}

const PICKUP_ICON_COLORS = [
  0x59e6ff, // Shield
  0x7e8dff, // Slow Time
  0xffef72, // Obstacle Reveal
  0xffa14c, // Mini Dash
] as const;
const PICKUP_BASE_SCALE = [1.0, 0.98, 1.06, 1.02] as const;

const PICKUP_MODEL_PATHS = [
  assetUrl('assets/models/iron_guard_shield_low_poly.glb'),
  assetUrl('assets/models/hourglass_low_poly.glb'),
  assetUrl('assets/models/low_poly_carrot.glb'),
  assetUrl('assets/models/low_poly_rocket_ship.glb'),
] as const;

const PICKUP_MODEL_HEIGHTS = [
  CONFIG.MUSHROOM_MODEL_HEIGHT * 0.95, // Shield
  CONFIG.MUSHROOM_MODEL_HEIGHT * 0.95, // Slow Time
  CONFIG.MUSHROOM_MODEL_HEIGHT * 0.95, // Obstacle Reveal (carrot)
  CONFIG.MUSHROOM_MODEL_HEIGHT * 0.95, // Mini Dash
] as const;

const DECOR_SALT_GRASS = 0x1f123bb5;
const DECOR_SALT_FLOWER = 0x6b5fca6a;
const DECOR_SALT_FLOWER_ALT = 0x02e5be93;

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
  collapseTileMat: THREE.MeshLambertMaterial;
  backdropGeo: THREE.PlaneGeometry;
  backdropMats: THREE.MeshLambertMaterial[];
  mushroomFallbackGeo: THREE.CylinderGeometry;
  mushroomFallbackMat: THREE.MeshLambertMaterial;
  treeFallbackGeo: THREE.ConeGeometry;
  treeFallbackMat: THREE.MeshLambertMaterial;
  revealMarkerGeo: THREE.RingGeometry;
  revealMarkerMat: THREE.MeshBasicMaterial;
  revealAuraGeo: THREE.SphereGeometry;
  revealAuraMat: THREE.MeshBasicMaterial;
  pickupGeos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  pickupMats: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshLambertMaterial];
  thornFallbackGeo: THREE.IcosahedronGeometry;
  thornFallbackMat: THREE.MeshLambertMaterial;
  railPostGeo: THREE.BoxGeometry;
  railPostMat: THREE.MeshLambertMaterial;
  railLineGeo: THREE.BoxGeometry;
  railLineMat: THREE.MeshLambertMaterial;
  decorGrassVariants: DecorationModelAsset[];
  decorFlowerGeo: THREE.BufferGeometry;
  decorFlowerMat: THREE.Material | THREE.Material[];
  decorFlowerAltGeo: THREE.BufferGeometry;
  decorFlowerAltMat: THREE.Material | THREE.Material[];
}

interface DecorationModelAsset {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

type DecorationMaterialKind = 'grass' | 'flower' | 'pickup';
type DecorationExtractMode = 'merge' | 'lowest_mesh';

interface DecorationCursor {
  grass: number[];
  flower: number;
  flowerAlt: number;
}

interface DecorationMeshEntry {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
  vertexCount: number;
  groups: Array<{ start: number; count: number; materialIndex: number }>;
}

interface ObstacleSlot {
  root: THREE.Group;
  mushroomRoot: THREE.Group;
  mushroomFallback: THREE.Mesh;
  mushroomModel: THREE.Object3D | null;
  mushroomRevealMarker: THREE.Mesh;
  mushroomRevealAura: THREE.Mesh;
  treeRoot: THREE.Group;
  treeFallback: THREE.Mesh;
  treeModel: THREE.Object3D | null;
  treeRevealMarker: THREE.Mesh;
  treeRevealAura: THREE.Mesh;

  thornRoot: THREE.Group;
  thornBallRoot: THREE.Group;
  thornFallback: THREE.Mesh;
  thornModel: THREE.Object3D | null;
  thornRevealMarker: THREE.Mesh;
  thornRevealAura: THREE.Mesh;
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
  treeScaleMul: number;
  treeHitRadius: number;
  treeHitHalfDepth: number;
  treeHitHeight: number;
}

interface PickupSlot {
  type: PickupType;
  surface: Surface;
  tileIndex: number;
  instanceIndex: number;
}

interface SandCollapseTileState {
  surface: Surface;
  tileIndex: number;
  phase: 'fuse' | 'fall';
  timer: number;
}

type UnknownRecord = Record<string, unknown>;
interface FadeMaterialEntry {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
}

export class Chunk {
  private static readonly loader = new GLTFLoader();
  private static readonly bounds = new THREE.Box3();
  private static readonly size = new THREE.Vector3();
  private static readonly center = new THREE.Vector3();
  private static modelsRequested = false;
  private static mushroomTemplate: THREE.Object3D | null = null;
  private static treeTemplate: THREE.Object3D | null = null;
  private static thornTemplate: THREE.Object3D | null = null;
  private static grassDecorAssets: DecorationModelAsset[] = [];
  private static flowerDecorAsset: DecorationModelAsset | null = null;
  private static flowerAltDecorAsset: DecorationModelAsset | null = null;
  private static pickupAssets: [DecorationModelAsset | null, DecorationModelAsset | null, DecorationModelAsset | null, DecorationModelAsset | null] = [
    null,
    null,
    null,
    null,
  ];
  private static mushroomScale = 1;
  private static treeScale = 1;
  private static thornScale = 1;
  private static decorationDensityScale = 1;
  private static mushroomHitRadius: number = TW * 0.25;
  private static mushroomHitHalfDepth: number = TW * 0.25;
  private static mushroomHitHeight: number = CONFIG.MUSHROOM_MODEL_HEIGHT;
  private static treeHitRadius: number = TW * 0.28;
  private static treeHitHalfDepth: number = TW * 0.28;
  private static treeHitHeight: number = CONFIG.TREE_MODEL_HEIGHT;
  private static thornHitRadius: number = CONFIG.THORN_MODEL_RADIUS * THORN_SIZE_SCALE;
  private static thornHitHalfDepth: number = THORN_MIN_HIT_HALF_DEPTH;
  private static readonly liveSlots = new Set<ObstacleSlot>();
  private static readonly liveChunks = new Set<Chunk>();

  readonly group: THREE.Group;
  readonly tileInstances: THREE.InstancedMesh[];
  readonly collapseTileInstances: THREE.InstancedMesh;
  readonly backdropMeshes: THREE.Mesh[];
  readonly grassDecorInstances: THREE.InstancedMesh[];
  readonly flowerDecorInstances: THREE.InstancedMesh;
  readonly flowerAltDecorInstances: THREE.InstancedMesh;
  readonly pickupInstances: [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh];

  data: ChunkData | null = null;
  worldZ = 0;
  isActive = false;
  index = -1;

  private readonly obstacleSlots: ObstacleSlot[] = [];
  private readonly pickupSlots: PickupSlot[] = [];
  private readonly sandCollapseStates: SandCollapseTileState[] = [];
  private readonly tileDummy = new THREE.Object3D();
  private readonly decorDummy = new THREE.Object3D();
  private readonly pickupDummy = new THREE.Object3D();
  private readonly tileHiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private spawnFadeT = 1;
  private spawnFadeAlpha = 1;
  private readonly spawnFadeMaterials: FadeMaterialEntry[] = [];
  private obstacleRevealEnabled = false;
  private readonly decorationCursor: DecorationCursor = {
    grass: Array.from({ length: GRASS_VARIANT_COUNT }, () => 0),
    flower: 0,
    flowerAlt: 0,
  };

  constructor(private readonly assets: ChunkSharedAssets) {
    this.group = new THREE.Group();
    this.tileInstances = [];
    this.backdropMeshes = [];

    for (let s = 0; s < 4; s++) {
      const tileMat = this.assets.tileMats[s].clone();
      const mesh = new THREE.InstancedMesh(this.assets.tileGeo, tileMat, N);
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

    this.collapseTileInstances = new THREE.InstancedMesh(
      this.assets.tileGeo,
      this.assets.collapseTileMat.clone(),
      MAX_COLLAPSE_TILES_PER_CHUNK,
    );
    this.collapseTileInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.collapseTileInstances.frustumCulled = false;
    for (let i = 0; i < MAX_COLLAPSE_TILES_PER_CHUNK; i++) {
      this.collapseTileInstances.setMatrixAt(i, this.tileHiddenMatrix);
    }
    this.collapseTileInstances.instanceMatrix.needsUpdate = true;
    this.group.add(this.collapseTileInstances);

    if (ENABLE_CHUNK_BACKDROP) {
      for (let s = 0; s < 4; s++) {
        const backdropMat = this.assets.backdropMats[s].clone();
        const mesh = new THREE.Mesh(this.assets.backdropGeo, backdropMat);
        const cfg = BACKDROP_CFG[s];
        mesh.position.set(cfg.px, cfg.py, cfg.pz);
        mesh.rotation.set(cfg.rx, cfg.ry, cfg.rz);
        this.group.add(mesh);
        this.backdropMeshes.push(mesh);
      }
    }

    this.grassDecorInstances = [];
    for (let i = 0; i < GRASS_VARIANT_COUNT; i++) {
      const variant = this.assets.decorGrassVariants[i] ?? this.assets.decorGrassVariants[0];
      const grassMat = Chunk.cloneMaterialCollection(variant.material);
      const mesh = new THREE.InstancedMesh(
        variant.geometry,
        grassMat,
        MAX_GRASS_DECOR_PER_VARIANT,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      this.grassDecorInstances.push(mesh);
    }

    this.flowerDecorInstances = new THREE.InstancedMesh(
      this.assets.decorFlowerGeo,
      Chunk.cloneMaterialCollection(this.assets.decorFlowerMat),
      MAX_FLOWER_DECOR_PER_CHUNK,
    );
    this.flowerDecorInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flowerDecorInstances.frustumCulled = false;
    this.flowerDecorInstances.count = 0;
    this.group.add(this.flowerDecorInstances);

    this.flowerAltDecorInstances = new THREE.InstancedMesh(
      this.assets.decorFlowerAltGeo,
      Chunk.cloneMaterialCollection(this.assets.decorFlowerAltMat),
      MAX_FLOWER_DECOR_PER_CHUNK,
    );
    this.flowerAltDecorInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flowerAltDecorInstances.frustumCulled = false;
    this.flowerAltDecorInstances.count = 0;
    this.group.add(this.flowerAltDecorInstances);

    this.pickupInstances = [
      new THREE.InstancedMesh(this.assets.pickupGeos[0], this.assets.pickupMats[0].clone(), MAX_PICKUPS_PER_CHUNK),
      new THREE.InstancedMesh(this.assets.pickupGeos[1], this.assets.pickupMats[1].clone(), MAX_PICKUPS_PER_CHUNK),
      new THREE.InstancedMesh(this.assets.pickupGeos[2], this.assets.pickupMats[2].clone(), MAX_PICKUPS_PER_CHUNK),
      new THREE.InstancedMesh(this.assets.pickupGeos[3], this.assets.pickupMats[3].clone(), MAX_PICKUPS_PER_CHUNK),
    ];

    for (const pickupMesh of this.pickupInstances) {
      pickupMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      pickupMesh.frustumCulled = false;
      pickupMesh.count = 0;
      this.group.add(pickupMesh);
    }

    for (let i = 0; i < MAX_OBSTACLES_PER_CHUNK; i++) {
      const slot = this.createObstacleSlot();
      this.obstacleSlots.push(slot);
      this.group.add(slot.root);
      Chunk.liveSlots.add(slot);
      Chunk.applyModelsToSlot(slot);
    }

    Chunk.liveChunks.add(this);
    this.applyDecorationModelOverrides();
    this.rebuildSpawnFadeMaterials();
    this.applySpawnFade(1);
    Chunk.ensureModelsRequested();
  }

  activate(data: ChunkData, worldZ: number, scene: THREE.Scene, fadeIn = true): void {
    this.data = data;
    this.worldZ = worldZ;
    this.index = data.index;
    this.isActive = true;

    this.group.position.z = worldZ;
    this.applyData();
    this.rebuildSpawnFadeMaterials();
    this.spawnFadeT = fadeIn ? 0 : 1;
    this.applySpawnFade(fadeIn ? 0 : 1);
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
    for (let i = 0; i < MAX_COLLAPSE_TILES_PER_CHUNK; i++) {
      this.collapseTileInstances.setMatrixAt(i, this.tileHiddenMatrix);
    }
    this.collapseTileInstances.instanceMatrix.needsUpdate = true;
    this.sandCollapseStates.length = 0;

    for (const grassMesh of this.grassDecorInstances) {
      grassMesh.count = 0;
      grassMesh.visible = false;
      grassMesh.instanceMatrix.needsUpdate = true;
    }
    this.flowerDecorInstances.count = 0;
    this.flowerDecorInstances.visible = false;
    this.flowerDecorInstances.instanceMatrix.needsUpdate = true;
    this.flowerAltDecorInstances.count = 0;
    this.flowerAltDecorInstances.visible = false;
    this.flowerAltDecorInstances.instanceMatrix.needsUpdate = true;
    for (const pickupMesh of this.pickupInstances) {
      pickupMesh.count = 0;
      pickupMesh.instanceMatrix.needsUpdate = true;
    }
    this.pickupSlots.length = 0;
    this.spawnFadeT = 1;
    this.applySpawnFade(1);

    for (const slot of this.obstacleSlots) {
      this.clearObstacleSlot(slot);
    }
  }

  static setDecorationDensityScale(scale: number): void {
    this.decorationDensityScale = THREE.MathUtils.clamp(scale, 0, 1);
  }

  refreshDecorationDensity(): void {
    this.rebuildDecorationInstances();
  }

  updateObstacles(elapsedTime: number, dt: number): void {
    if (!this.isActive) return;

    this.updateSpawnFade(dt);
    this.updateRevealPulse(elapsedTime);
    this.updateSandCollapseStates(dt);

    for (const slot of this.obstacleSlots) {
      if (slot.type !== ObstacleType.THORN_BALL_RAIL) continue;
      this.updateThornMotion(slot, elapsedTime);
    }

    this.updatePickupBobbing(elapsedTime);
  }

  armSandTile(surface: Surface, tileIndex: number): void {
    if (!this.isActive || !this.data) return;
    const row = this.data.surfaces[surface];
    const tile = row?.[tileIndex];
    if (!tile || !tile.hasTile) return;
    if (tile.obstacleType !== ObstacleType.SAND_COLLAPSE) return;

    const alreadyArmed = this.sandCollapseStates.some(
      (entry) => entry.surface === surface && entry.tileIndex === tileIndex,
    );
    if (alreadyArmed) return;

    this.sandCollapseStates.push({
      surface,
      tileIndex,
      phase: 'fuse',
      timer: CONFIG.SAND_COLLAPSE_FUSE_SECONDS,
    });
  }

  private updateRevealPulse(elapsedTime: number): void {
    const pulseA = 0.5 + Math.sin(elapsedTime * CONFIG.PICKUPS.REVEAL_PULSE_SPEED) * 0.5;
    const pulseB = 0.5 + Math.sin(elapsedTime * CONFIG.PICKUPS.REVEAL_AURA_PULSE_SPEED + 0.7) * 0.5;

    // Sweep between warm tones (red -> orange -> yellow) to make reveal obvious at a glance.
    const hue = THREE.MathUtils.lerp(0.02, 0.14, pulseA);
    this.assets.revealMarkerMat.color.setHSL(hue, 1, 0.56);
    this.assets.revealAuraMat.color.setHSL(Math.max(0, hue - 0.02), 1, 0.52);

    this.assets.revealMarkerMat.opacity = THREE.MathUtils.lerp(
      CONFIG.PICKUPS.REVEAL_RING_OPACITY_MIN,
      CONFIG.PICKUPS.REVEAL_RING_OPACITY_MAX,
      pulseA,
    );
    this.assets.revealAuraMat.opacity = THREE.MathUtils.lerp(
      CONFIG.PICKUPS.REVEAL_AURA_OPACITY_MIN,
      CONFIG.PICKUPS.REVEAL_AURA_OPACITY_MAX,
      pulseB,
    );
  }

  private updateSandCollapseStates(dt: number): void {
    if (this.sandCollapseStates.length === 0) return;

    const fallDuration = Math.max(0.001, CONFIG.SAND_COLLAPSE_FALL_DURATION_SECONDS);

    for (let i = this.sandCollapseStates.length - 1; i >= 0; i--) {
      const entry = this.sandCollapseStates[i];
      entry.timer -= dt;

      if (entry.phase === 'fuse') {
        if (entry.timer > 0) continue;
        entry.phase = 'fall';
        entry.timer = fallDuration;
      }

      const t = 1 - Math.max(0, entry.timer) / fallDuration;
      this.writeCollapsingSandTile(entry.surface, entry.tileIndex, t);

      if (entry.timer > 0) continue;
      const tile = this.data?.surfaces[entry.surface]?.[entry.tileIndex];
      if (tile) {
        tile.hasTile = false;
        tile.obstacleType = -1;
        tile.pickupType = -1;
      }
      this.hideTile(entry.surface, entry.tileIndex);
      this.sandCollapseStates.splice(i, 1);
    }
  }

  private writeCollapsingSandTile(surface: Surface, tileIndex: number, t: number): void {
    const clampedT = THREE.MathUtils.clamp(t, 0, 1);
    const eased = clampedT * clampedT;
    const lateral = tileCenterLateral(tileIndex);
    const localZ = -CL * 0.5;
    this.placeTile(surface, lateral, localZ);

    const drop = CONFIG.SAND_COLLAPSE_FALL_DISTANCE * eased;
    if (surface === Surface.FLOOR) {
      this.tileDummy.position.y -= drop;
    } else if (surface === Surface.RIGHT) {
      this.tileDummy.position.x += drop;
    } else if (surface === Surface.CEILING) {
      this.tileDummy.position.y += drop;
    } else {
      this.tileDummy.position.x -= drop;
    }

    this.tileDummy.updateMatrix();
    const collapseIndex = this.collapseInstanceIndex(surface, tileIndex);
    this.collapseTileInstances.setMatrixAt(collapseIndex, this.tileDummy.matrix);
    this.collapseTileInstances.instanceMatrix.needsUpdate = true;
  }

  private hideTile(surface: Surface, tileIndex: number): void {
    const collapseIndex = this.collapseInstanceIndex(surface, tileIndex);
    this.collapseTileInstances.setMatrixAt(collapseIndex, this.tileHiddenMatrix);
    this.collapseTileInstances.instanceMatrix.needsUpdate = true;
  }

  private updateSpawnFade(dt: number): void {
    if (this.spawnFadeT >= 1) return;
    const fadeDuration = Math.max(0.001, CONFIG.CHUNK_SPAWN_FADE_SECONDS);
    this.spawnFadeT = Math.min(1, this.spawnFadeT + dt / fadeDuration);
    const eased = this.spawnFadeT * this.spawnFadeT * (3 - 2 * this.spawnFadeT);
    this.applySpawnFade(eased);
  }

  setObstacleRevealEnabled(enabled: boolean): void {
    this.obstacleRevealEnabled = enabled;
    for (const slot of this.obstacleSlots) {
      this.syncRevealMarkers(slot);
    }
  }

  clearPickupVisual(surface: Surface, tileIndex: number, type: PickupType): void {
    for (let i = 0; i < this.pickupSlots.length; i++) {
      const slot = this.pickupSlots[i];
      if (slot.surface !== surface || slot.tileIndex !== tileIndex || slot.type !== type) continue;

      this.pickupInstances[type].setMatrixAt(slot.instanceIndex, this.tileHiddenMatrix);
      this.pickupInstances[type].instanceMatrix.needsUpdate = true;
      this.pickupSlots.splice(i, 1);
      this.rebuildPickupInstances();
      return;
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

      if (slot.type === ObstacleType.TREE) {
        if (heightAboveSurface > slot.treeHitHeight) continue;
        if (Math.abs(lateral - slot.centerLateral) > slot.treeHitRadius) continue;
        if (zDelta > slot.treeHitHalfDepth) continue;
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
    this.pickupSlots.length = 0;
    this.sandCollapseStates.length = 0;

    for (let s = 0; s < 4; s++) {
      const surface = s as Surface;
      const surfData = this.data.surfaces[s];
      const instanced = this.tileInstances[s];

      for (let t = 0; t < N; t++) {
        const tile = surfData[t];
        const collapseInstanceIndex = this.collapseInstanceIndex(surface, t);

        if (!tile.hasTile) {
          instanced.setMatrixAt(t, this.tileHiddenMatrix);
          this.collapseTileInstances.setMatrixAt(collapseInstanceIndex, this.tileHiddenMatrix);
          continue;
        }

        const lateral = -W + TW * 0.5 + t * TW;
        const localZ = -CL / 2;
        this.placeTile(surface, lateral, localZ);
        if (tile.obstacleType === ObstacleType.SAND_COLLAPSE) {
          instanced.setMatrixAt(t, this.tileHiddenMatrix);
          this.collapseTileInstances.setMatrixAt(collapseInstanceIndex, this.tileDummy.matrix);
        } else {
          instanced.setMatrixAt(t, this.tileDummy.matrix);
          this.collapseTileInstances.setMatrixAt(collapseInstanceIndex, this.tileHiddenMatrix);
        }

        if (tile.pickupType >= 0 && this.pickupSlots.length < MAX_PICKUPS_PER_CHUNK) {
          this.pickupSlots.push({
            type: tile.pickupType as PickupType,
            surface,
            tileIndex: t,
            instanceIndex: 0,
          });
        }

        if (
          tile.obstacleType >= 0 &&
          tile.obstacleType !== ObstacleType.SAND_COLLAPSE &&
          obstacleSlotIdx < this.obstacleSlots.length
        ) {
          const slot = this.obstacleSlots[obstacleSlotIdx++];
          this.activateObstacleSlot(
            slot,
            surface,
            lateral,
            localZ,
            tile.obstacleType,
            obstacleSlotIdx,
            t,
            surfData,
          );
        }
      }

      instanced.instanceMatrix.needsUpdate = true;
    }
    this.collapseTileInstances.instanceMatrix.needsUpdate = true;

    for (let i = obstacleSlotIdx; i < this.obstacleSlots.length; i++) {
      this.clearObstacleSlot(this.obstacleSlots[i]);
    }

    this.rebuildDecorationInstances();

    this.rebuildPickupInstances();
  }

  private rebuildDecorationInstances(): void {
    for (let i = 0; i < GRASS_VARIANT_COUNT; i++) {
      this.decorationCursor.grass[i] = 0;
    }
    this.decorationCursor.flower = 0;
    this.decorationCursor.flowerAlt = 0;

    if (CONFIG.DECORATION.ENABLED && this.isActive && this.data) {
      const localZ = -CL / 2;
      for (let s = 0; s < 4; s++) {
        const surface = s as Surface;
        const surfaceRow = this.data.surfaces[s];
        for (let t = 0; t < N; t++) {
          if (!surfaceRow[t].hasTile) continue;
          if (surfaceRow[t].obstacleType === ObstacleType.SAND_COLLAPSE) continue;
          const lateral = -W + TW * 0.5 + t * TW;
          this.scatterDecorationsOnTile(surface, lateral, localZ, s, t);
        }
      }
    }

    for (let i = 0; i < this.grassDecorInstances.length; i++) {
      const grassMesh = this.grassDecorInstances[i];
      grassMesh.count = this.decorationCursor.grass[i] ?? 0;
      grassMesh.visible = grassMesh.count > 0;
      grassMesh.instanceMatrix.needsUpdate = true;
    }
    this.flowerDecorInstances.count = this.decorationCursor.flower;
    this.flowerDecorInstances.visible = this.flowerDecorInstances.count > 0;
    this.flowerDecorInstances.instanceMatrix.needsUpdate = true;
    this.flowerAltDecorInstances.count = this.decorationCursor.flowerAlt;
    this.flowerAltDecorInstances.visible = this.flowerAltDecorInstances.count > 0;
    this.flowerAltDecorInstances.instanceMatrix.needsUpdate = true;
  }

  private scatterDecorationsOnTile(
    surface: Surface,
    lateral: number,
    localZ: number,
    surfaceIdx: number,
    tileIdx: number,
  ): void {
    if (!CONFIG.DECORATION.ENABLED) return;

    const grassPerTile = this.resolveDecorCountPerTile(
      CONFIG.DECORATION.GRASS_PER_TILE,
      surfaceIdx,
      tileIdx,
      DECOR_SALT_GRASS ^ 0x4f127a95,
    );
    for (let i = 0; i < grassPerTile; i++) {
      const slot = i + 1;
      const preferredVariant = Math.floor(
        this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_GRASS ^ 0x2bb4d1a7) * GRASS_VARIANT_COUNT,
      );
      const assigned = this.acquireGrassSlot(preferredVariant);
      if (!assigned) break;

      const lateralJitter = this.decorSignedRange(
        surfaceIdx,
        tileIdx,
        slot,
        DECOR_SALT_GRASS ^ 0x11af2673,
        TW * 0.42,
      );
      const zJitter = this.decorSignedRange(
        surfaceIdx,
        tileIdx,
        slot,
        DECOR_SALT_GRASS ^ 0x5c9f2f41,
        CL * 0.38,
      );
      const scale = THREE.MathUtils.lerp(
        CONFIG.DECORATION.GRASS_SCALE_MIN,
        CONFIG.DECORATION.GRASS_SCALE_MAX,
        this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_GRASS ^ 0x7f4a7c15),
      );
      const spin = this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_GRASS ^ 0x2d0f6e39) * Math.PI * 2;

      this.writeDecorationInstance(
        this.grassDecorInstances[assigned.variant],
        assigned.index,
        surface,
        lateral,
        localZ,
        lateralJitter,
        zJitter,
        scale,
        spin,
      );
    }

    const flowersPerTile = this.resolveDecorCountPerTile(
      CONFIG.DECORATION.FLOWERS_PER_TILE,
      surfaceIdx,
      tileIdx,
      DECOR_SALT_FLOWER ^ 0x58f12cc7,
    );
    for (let i = 0; i < flowersPerTile; i++) {
      const slot = i + 1;
      const useAlt =
        this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_FLOWER ^ 0x775b6a05) < CONFIG.DECORATION.FLOWER_ALT_RATIO;
      const targetMesh = useAlt ? this.flowerAltDecorInstances : this.flowerDecorInstances;
      const targetLimit = MAX_FLOWER_DECOR_PER_CHUNK;
      const targetIndex = useAlt ? this.decorationCursor.flowerAlt : this.decorationCursor.flower;
      if (targetIndex >= targetLimit) continue;

      const lateralJitter = this.decorSignedRange(
        surfaceIdx,
        tileIdx,
        slot,
        DECOR_SALT_FLOWER ^ 0x40b9f219,
        TW * CONFIG.DECORATION.LATERAL_SPREAD_RATIO * 0.5,
      );
      const zJitter = this.decorSignedRange(
        surfaceIdx,
        tileIdx,
        slot,
        DECOR_SALT_FLOWER ^ 0x3a1d4ceb,
        CL * CONFIG.DECORATION.DEPTH_SPREAD_RATIO * 0.5,
      );
      const scale = THREE.MathUtils.lerp(
        CONFIG.DECORATION.FLOWER_SCALE_MIN,
        CONFIG.DECORATION.FLOWER_SCALE_MAX,
        this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_FLOWER_ALT ^ 0x16b6ad79),
      );
      const spin = this.decorRand01(surfaceIdx, tileIdx, slot, DECOR_SALT_FLOWER_ALT ^ 0x0f7e4d2a) * Math.PI * 2;

      this.writeDecorationInstance(
        targetMesh,
        targetIndex,
        surface,
        lateral,
        localZ,
        lateralJitter,
        zJitter,
        scale,
        spin,
      );
      if (useAlt) {
        this.decorationCursor.flowerAlt++;
      } else {
        this.decorationCursor.flower++;
      }
    }
  }

  private resolveDecorCountPerTile(baseCount: number, surfaceIdx: number, tileIdx: number, salt: number): number {
    const scaled = baseCount * Chunk.decorationDensityScale;
    const whole = Math.floor(scaled);
    const fraction = scaled - whole;
    if (fraction <= 0) return whole;
    const bonus = this.decorRand01(surfaceIdx, tileIdx, 0, salt) < fraction ? 1 : 0;
    return whole + bonus;
  }

  private writeDecorationInstance(
    mesh: THREE.InstancedMesh,
    index: number,
    surface: Surface,
    baseLateral: number,
    baseLocalZ: number,
    lateralJitter: number,
    zJitter: number,
    scale: number,
    spin: number,
  ): void {
    this.placeSurfaceObject(
      this.decorDummy,
      surface,
      baseLateral + lateralJitter,
      baseLocalZ + zJitter,
      SLAB + CONFIG.DECORATION.INWARD_OFFSET,
    );
    // Keep decoration flush to the current surface, spin only around local surface-normal axis.
    this.decorDummy.rotateY(spin);
    this.decorDummy.scale.setScalar(scale);
    this.decorDummy.updateMatrix();
    mesh.setMatrixAt(index, this.decorDummy.matrix);
  }

  private decorSignedRange(
    surfaceIdx: number,
    tileIdx: number,
    slotIdx: number,
    salt: number,
    span: number,
  ): number {
    return (this.decorRand01(surfaceIdx, tileIdx, slotIdx, salt) - 0.5) * span * 2;
  }

  private acquireGrassSlot(preferredVariant: number): { variant: number; index: number } | null {
    for (let attempt = 0; attempt < GRASS_VARIANT_COUNT; attempt++) {
      const variant = (preferredVariant + attempt) % GRASS_VARIANT_COUNT;
      const index = this.decorationCursor.grass[variant] ?? 0;
      if (index >= MAX_GRASS_DECOR_PER_VARIANT) continue;
      this.decorationCursor.grass[variant] = index + 1;
      return { variant, index };
    }
    return null;
  }

  private rebuildPickupInstances(): void {
    const pickupCounts = [0, 0, 0, 0] as [number, number, number, number];

    for (let i = 0; i < this.pickupSlots.length; i++) {
      const slot = this.pickupSlots[i];
      slot.instanceIndex = pickupCounts[slot.type];
      this.writePickupMatrix(slot, this.elapsedPickupPhase(0));
      pickupCounts[slot.type] += 1;
    }

    for (let type = 0; type < PICKUP_TYPE_COUNT; type++) {
      const mesh = this.pickupInstances[type as PickupType];
      mesh.count = pickupCounts[type];
      for (let i = pickupCounts[type]; i < MAX_PICKUPS_PER_CHUNK; i++) {
        mesh.setMatrixAt(i, this.tileHiddenMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updatePickupBobbing(elapsedTime: number): void {
    if (this.pickupSlots.length === 0) return;
    if (!this.data) return;

    for (let i = 0; i < this.pickupSlots.length; i++) {
      const slot = this.pickupSlots[i];
      this.writePickupMatrix(slot, this.elapsedPickupPhase(elapsedTime));
    }

    for (const mesh of this.pickupInstances) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private elapsedPickupPhase(elapsedTime: number): number {
    return elapsedTime * CONFIG.PICKUPS.VISUAL_BOB_SPEED;
  }

  private writePickupMatrix(slot: PickupSlot, phase: number): void {
    const row = this.data?.surfaces[slot.surface];
    if (!row) return;

    const tile = row[slot.tileIndex];
    if (!tile || !tile.hasTile || tile.pickupType !== slot.type) return;

    const lateral = -W + TW * 0.5 + slot.tileIndex * TW;
    const localZ = -CL / 2;
    const bobWave = Math.sin(phase + slot.instanceIndex * 0.9);
    const bob = bobWave * CONFIG.PICKUPS.VISUAL_BOB_AMPLITUDE;
    const inwardOffset = SLAB + CONFIG.PICKUPS.INWARD_OFFSET + bob;
    const scalePulse = 1 + bobWave * 0.08;
    const baseScale = PICKUP_BASE_SCALE[slot.type];

    this.placeSurfaceObject(this.pickupDummy, slot.surface, lateral, localZ, inwardOffset);
    this.pickupDummy.rotateY(phase + slot.instanceIndex * 0.37);
    this.pickupDummy.scale.setScalar(baseScale * scalePulse);
    this.pickupDummy.updateMatrix();

    this.pickupInstances[slot.type].setMatrixAt(slot.instanceIndex, this.pickupDummy.matrix);
  }

  private createObstacleSlot(): ObstacleSlot {
    const root = new THREE.Group();

    const mushroomRoot = new THREE.Group();
    const mushroomFallback = new THREE.Mesh(this.assets.mushroomFallbackGeo, this.assets.mushroomFallbackMat);
    mushroomFallback.visible = true;
    mushroomRoot.add(mushroomFallback);
    const mushroomRevealMarker = new THREE.Mesh(this.assets.revealMarkerGeo, this.assets.revealMarkerMat);
    mushroomRevealMarker.rotation.x = Math.PI * 0.5;
    mushroomRevealMarker.visible = false;
    mushroomRoot.add(mushroomRevealMarker);
    const mushroomRevealAura = new THREE.Mesh(this.assets.revealAuraGeo, this.assets.revealAuraMat);
    mushroomRevealAura.visible = false;
    mushroomRoot.add(mushroomRevealAura);

    const treeRoot = new THREE.Group();
    const treeFallback = new THREE.Mesh(this.assets.treeFallbackGeo, this.assets.treeFallbackMat);
    treeFallback.visible = true;
    treeRoot.add(treeFallback);
    const treeRevealMarker = new THREE.Mesh(this.assets.revealMarkerGeo, this.assets.revealMarkerMat);
    treeRevealMarker.rotation.x = Math.PI * 0.5;
    treeRevealMarker.visible = false;
    treeRoot.add(treeRevealMarker);
    const treeRevealAura = new THREE.Mesh(this.assets.revealAuraGeo, this.assets.revealAuraMat);
    treeRevealAura.visible = false;
    treeRoot.add(treeRevealAura);

    const thornRoot = new THREE.Group();
    const thornBallRoot = new THREE.Group();
    const thornFallback = new THREE.Mesh(this.assets.thornFallbackGeo, this.assets.thornFallbackMat);
    thornFallback.scale.set(THORN_SIZE_SCALE, THORN_SIZE_SCALE, THORN_SIZE_SCALE * THORN_LENGTH_SCALE);
    thornFallback.visible = true;
    thornBallRoot.add(thornFallback);
    const thornRevealMarker = new THREE.Mesh(this.assets.revealMarkerGeo, this.assets.revealMarkerMat);
    thornRevealMarker.rotation.x = Math.PI * 0.5;
    thornRevealMarker.visible = false;
    thornBallRoot.add(thornRevealMarker);
    const thornRevealAura = new THREE.Mesh(this.assets.revealAuraGeo, this.assets.revealAuraMat);
    thornRevealAura.visible = false;
    thornBallRoot.add(thornRevealAura);

    const railLeftPost = new THREE.Mesh(this.assets.railPostGeo, this.assets.railPostMat);
    const railRightPost = new THREE.Mesh(this.assets.railPostGeo, this.assets.railPostMat);
    const railLine = new THREE.Mesh(this.assets.railLineGeo, this.assets.railLineMat);

    thornRoot.add(railLeftPost, railRightPost, railLine, thornBallRoot);

    root.add(mushroomRoot, treeRoot, thornRoot);
    root.visible = false;

    return {
      root,
      mushroomRoot,
      mushroomFallback,
      mushroomModel: null,
      mushroomRevealMarker,
      mushroomRevealAura,
      treeRoot,
      treeFallback,
      treeModel: null,
      treeRevealMarker,
      treeRevealAura,
      thornRoot,
      thornBallRoot,
      thornFallback,
      thornModel: null,
      thornRevealMarker,
      thornRevealAura,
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
      treeScaleMul: 1,
      treeHitRadius: Chunk.treeHitRadius,
      treeHitHalfDepth: Chunk.treeHitHalfDepth,
      treeHitHeight: Chunk.treeHitHeight,
    };
  }

  private clearObstacleSlot(slot: ObstacleSlot): void {
    slot.type = -1;
    slot.root.visible = false;
    slot.mushroomRoot.visible = false;
    slot.treeRoot.visible = false;
    slot.thornRoot.visible = false;
    slot.mushroomRevealMarker.visible = false;
    slot.mushroomRevealAura.visible = false;
    slot.treeRevealMarker.visible = false;
    slot.treeRevealAura.visible = false;
    slot.thornRevealMarker.visible = false;
    slot.thornRevealAura.visible = false;
  }

  private activateObstacleSlot(
    slot: ObstacleSlot,
    surface: Surface,
    lateral: number,
    localZ: number,
    type: number,
    obstacleSlotIdx: number,
    tileIndex: number,
    surfaceRow: TileData[],
  ): void {
    slot.type = type;
    slot.surface = surface;
    slot.localZ = localZ;
    slot.centerLateral = lateral;
    slot.currentLateral = lateral;
    slot.root.visible = true;

    if (type === ObstacleType.THORN_BALL_RAIL) {
      slot.mushroomRoot.visible = false;
      slot.treeRoot.visible = false;
      slot.thornRoot.visible = true;
      this.configureThornMotion(slot, obstacleSlotIdx, tileIndex, surfaceRow);
      this.updateThornMotion(slot, 0);
      this.syncRevealMarkers(slot);
      return;
    }

    if (type === ObstacleType.TREE) {
      slot.thornRoot.visible = false;
      slot.mushroomRoot.visible = false;
      slot.treeRoot.visible = true;
      this.configureTree(slot, obstacleSlotIdx);
      this.placeSurfaceObject(slot.treeRoot, surface, lateral, localZ, SLAB + 0.01);
      this.syncRevealMarkers(slot);
      return;
    }

    slot.thornRoot.visible = false;
    slot.treeRoot.visible = false;
    slot.mushroomRoot.visible = true;
    this.configureMushroom(slot, obstacleSlotIdx);
    this.placeSurfaceObject(slot.mushroomRoot, surface, lateral, localZ, SLAB + 0.01);
    this.syncRevealMarkers(slot);
  }

  private configureMushroom(slot: ObstacleSlot, obstacleSlotIdx: number): void {
    const scaleRnd = this.obstacleRand01(obstacleSlotIdx, 0xa341316c);
    const minScale = CONFIG.MUSHROOM_SCALE_VARIATION_MIN;
    const maxScale = CONFIG.MUSHROOM_SCALE_VARIATION_MAX;
    slot.mushroomScaleMul = minScale + (maxScale - minScale) * scaleRnd;
    slot.mushroomRoot.scale.setScalar(slot.mushroomScaleMul);
    slot.mushroomRevealMarker.position.set(0, CONFIG.MUSHROOM_MODEL_HEIGHT * 0.72, 0);
    slot.mushroomRevealAura.position.set(0, CONFIG.MUSHROOM_MODEL_HEIGHT * 0.48, 0);
    slot.mushroomRevealAura.scale.set(0.7, 0.95, 0.7);
    this.refreshMushroomHitMetrics(slot);
  }

  private configureTree(slot: ObstacleSlot, obstacleSlotIdx: number): void {
    const scaleRnd = this.obstacleRand01(obstacleSlotIdx, 0x51633e2d);
    const minScale = CONFIG.TREE_SCALE_VARIATION_MIN;
    const maxScale = CONFIG.TREE_SCALE_VARIATION_MAX;
    slot.treeScaleMul = minScale + (maxScale - minScale) * scaleRnd;
    slot.treeRoot.scale.setScalar(slot.treeScaleMul);
    slot.treeRevealMarker.position.set(0, CONFIG.TREE_MODEL_HEIGHT * 0.58, 0);
    slot.treeRevealAura.position.set(0, CONFIG.TREE_MODEL_HEIGHT * 0.52, 0);
    slot.treeRevealAura.scale.set(0.95, 1.3, 0.95);
    this.refreshTreeHitMetrics(slot);
  }

  private obstacleRand01(obstacleSlotIdx: number, salt: number): number {
    let seed = (this.index + 1) ^ Math.imul(obstacleSlotIdx + 1, 0x9e3779b1) ^ salt;
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed ^= seed >>> 16;
    return (seed >>> 0) / 0xffffffff;
  }

  private decorRand01(surfaceIdx: number, tileIdx: number, slotIdx: number, salt: number): number {
    let seed =
      (this.index + 1) ^
      Math.imul(surfaceIdx + 1, 0x9e3779b1) ^
      Math.imul(tileIdx + 1, 0x85ebca6b) ^
      Math.imul(slotIdx + 1, 0xc2b2ae35) ^
      salt;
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

  private refreshTreeHitMetrics(slot: ObstacleSlot): void {
    slot.treeHitRadius = Math.max(0.15, Chunk.treeHitRadius * slot.treeScaleMul);
    slot.treeHitHalfDepth = Math.max(0.15, Chunk.treeHitHalfDepth * slot.treeScaleMul);
    slot.treeHitHeight = Math.max(0.2, Chunk.treeHitHeight * slot.treeScaleMul);
  }

  private syncRevealMarkers(slot: ObstacleSlot): void {
    const show = this.obstacleRevealEnabled && slot.root.visible;
    slot.mushroomRevealMarker.visible = show && slot.type === ObstacleType.MUSHROOM;
    slot.mushroomRevealAura.visible = show && slot.type === ObstacleType.MUSHROOM;
    slot.treeRevealMarker.visible = show && slot.type === ObstacleType.TREE;
    slot.treeRevealAura.visible = show && slot.type === ObstacleType.TREE;
    slot.thornRevealMarker.visible = show && slot.type === ObstacleType.THORN_BALL_RAIL;
    slot.thornRevealAura.visible = show && slot.type === ObstacleType.THORN_BALL_RAIL;
  }

  private configureThornMotion(
    slot: ObstacleSlot,
    obstacleSlotIdx: number,
    tileIndex: number,
    surfaceRow: TileData[],
  ): void {
    const seed = ((this.index + 1) * 2654435761 + obstacleSlotIdx * 1013904223) >>> 0;
    const phase01 = (seed & 1023) / 1023;
    const speed01 = ((seed >>> 10) & 1023) / 1023;

    let left = tileIndex;
    let right = tileIndex;

    while (left > 0 && surfaceRow[left - 1]?.hasTile) {
      left--;
    }
    while (right < surfaceRow.length - 1 && surfaceRow[right + 1]?.hasTile) {
      right++;
    }

    const leftLateral = tileCenterLateral(left);
    const rightLateral = tileCenterLateral(right);
    slot.centerLateral = (leftLateral + rightLateral) * 0.5;
    slot.currentLateral = slot.centerLateral;

    const supportHalfSpan = Math.max(0.22, (rightLateral - leftLateral) * 0.5);
    const tunnelHalfSpanLimit = Math.max(0.22, (W - 0.35) - Math.abs(slot.centerLateral));
    const maxHalfSpan = Math.max(0.22, Math.min(supportHalfSpan, tunnelHalfSpanLimit));
    const targetHalfSpan = CONFIG.THORN_RAIL_HALF_SPAN_TILES * TW;
    const minHalfSpanByTiles = Math.max(0, ((CONFIG.THORN_MIN_LENGTH_TILES - 1) * TW) * 0.5);
    const requiredHalfSpan = Math.min(minHalfSpanByTiles, maxHalfSpan);
    slot.halfSpan = Math.max(requiredHalfSpan, Math.min(targetHalfSpan, maxHalfSpan));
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
    slot.thornRevealMarker.position.set(0, THORN_VISUAL_RADIUS * 1.9, 0);
    slot.thornRevealAura.position.set(0, THORN_VISUAL_RADIUS * 0.95, 0);
    slot.thornRevealAura.scale.set(1.08, 1.08, 1.08);
  }

  private collapseInstanceIndex(surface: Surface, tileIndex: number): number {
    return surface * N + tileIndex;
  }

  private placeTile(surface: Surface, lateral: number, localZ: number): void {
    this.tileDummy.scale.set(1, 1, 1);
    const halfThickness = TILE_VISUAL_THICKNESS * 0.5;
    // Keep the inner/play-facing tile face fixed, extend extra thickness outward only.
    const innerFaceInset = TILE_INNER_FACE_INSET;

    switch (surface) {
      case Surface.FLOOR:
        this.tileDummy.position.set(lateral, -W + innerFaceInset - halfThickness, localZ);
        this.tileDummy.rotation.set(0, 0, 0);
        break;
      case Surface.RIGHT:
        this.tileDummy.position.set(W - innerFaceInset + halfThickness, lateral, localZ);
        this.tileDummy.rotation.set(0, 0, -Math.PI / 2);
        break;
      case Surface.CEILING:
        this.tileDummy.position.set(-lateral, W - innerFaceInset + halfThickness, localZ);
        this.tileDummy.rotation.set(0, 0, Math.PI);
        break;
      case Surface.LEFT:
        this.tileDummy.position.set(-W + innerFaceInset - halfThickness, -lateral, localZ);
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

  private applyDecorationModelOverrides(): void {
    if (Chunk.grassDecorAssets.length > 0) {
      for (let i = 0; i < this.grassDecorInstances.length; i++) {
        const asset = Chunk.grassDecorAssets[i] ?? Chunk.grassDecorAssets[Chunk.grassDecorAssets.length - 1];
        if (!asset) continue;
        this.grassDecorInstances[i].geometry = asset.geometry;
        this.grassDecorInstances[i].material = Chunk.cloneMaterialCollection(asset.material);
      }
    }

    if (Chunk.flowerDecorAsset) {
      this.flowerDecorInstances.geometry = Chunk.flowerDecorAsset.geometry;
      this.flowerDecorInstances.material = Chunk.cloneMaterialCollection(Chunk.flowerDecorAsset.material);
    }

    if (Chunk.flowerAltDecorAsset) {
      this.flowerAltDecorInstances.geometry = Chunk.flowerAltDecorAsset.geometry;
      this.flowerAltDecorInstances.material = Chunk.cloneMaterialCollection(Chunk.flowerAltDecorAsset.material);
    }

    for (let type = 0; type < PICKUP_TYPE_COUNT; type++) {
      const asset = Chunk.pickupAssets[type as PickupType];
      if (!asset) continue;
      const pickupMesh = this.pickupInstances[type as PickupType];
      pickupMesh.geometry = asset.geometry;
      pickupMesh.material = Chunk.cloneMaterialCollection(asset.material);
      pickupMesh.instanceMatrix.needsUpdate = true;
    }

    this.rebuildSpawnFadeMaterials();
    this.applySpawnFade(this.spawnFadeAlpha);
  }

  private rebuildSpawnFadeMaterials(): void {
    this.spawnFadeMaterials.length = 0;
    const seen = new Set<string>();

    for (const mesh of this.tileInstances) {
      this.collectFadeMaterials(mesh.material, seen);
    }
    this.collectFadeMaterials(this.collapseTileInstances.material, seen);
    for (const mesh of this.backdropMeshes) {
      this.collectFadeMaterials(mesh.material, seen);
    }
    for (const mesh of this.grassDecorInstances) {
      this.collectFadeMaterials(mesh.material, seen);
    }
    this.collectFadeMaterials(this.flowerDecorInstances.material, seen);
    this.collectFadeMaterials(this.flowerAltDecorInstances.material, seen);
    for (const mesh of this.pickupInstances) {
      this.collectFadeMaterials(mesh.material, seen);
    }
  }

  private collectFadeMaterials(
    material: THREE.Material | THREE.Material[],
    seen: Set<string>,
  ): void {
    if (Array.isArray(material)) {
      for (const entry of material) {
        this.collectFadeMaterials(entry, seen);
      }
      return;
    }
    if (seen.has(material.uuid)) return;
    seen.add(material.uuid);
    this.spawnFadeMaterials.push({
      material,
      baseOpacity: material.opacity,
      baseTransparent: material.transparent,
      baseDepthWrite: material.depthWrite,
    });
  }

  private applySpawnFade(alpha: number): void {
    const clamped = THREE.MathUtils.clamp(alpha, 0, 1);
    this.spawnFadeAlpha = clamped;
    for (const entry of this.spawnFadeMaterials) {
      entry.material.opacity = entry.baseOpacity * clamped;
      entry.material.transparent = clamped < 0.999 ? true : entry.baseTransparent;
      entry.material.depthWrite = clamped < 0.999 ? false : entry.baseDepthWrite;
      entry.material.needsUpdate = true;
    }
  }

  private static ensureModelsRequested(): void {
    if (this.modelsRequested) return;
    this.modelsRequested = true;

    this.loader.load(
      assetUrl('assets/models/low_poly_mushroom.glb'),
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
      assetUrl('assets/models/low_poly_tree.glb'),
      (gltf) => {
        this.treeTemplate = gltf.scene;
        this.bounds.setFromObject(gltf.scene);
        this.bounds.getSize(this.size);
        const sourceHeight = Math.max(this.size.y, 0.0001);
        this.treeScale = CONFIG.TREE_MODEL_HEIGHT / sourceHeight;
        Chunk.treeHitRadius = Math.max(
          0.14,
          (this.size.x * this.treeScale) * 0.5 * CONFIG.TREE_HIT_RADIUS_MULTIPLIER,
        );
        Chunk.treeHitHalfDepth = Math.max(
          0.14,
          (this.size.z * this.treeScale) * 0.5 * CONFIG.TREE_HIT_DEPTH_MULTIPLIER,
        );
        Chunk.treeHitHeight = Math.max(
          0.2,
          this.size.y * this.treeScale * CONFIG.TREE_HIT_HEIGHT_MULTIPLIER,
        );
        this.syncModelsToSlots();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Tree model load failed, using fallback.', err);
      },
    );

    this.loader.load(
      assetUrl('assets/models/thorn_ball.glb'),
      (gltf) => {
        this.thornTemplate = gltf.scene;
        this.bounds.setFromObject(gltf.scene);
        this.bounds.getSize(this.size);
        const sourceDiameter = Math.max(this.size.x, this.size.y, this.size.z, 0.0001);
        this.thornScale = (CONFIG.THORN_MODEL_RADIUS * 2) / sourceDiameter;
        Chunk.thornHitRadius = Math.max(
          CONFIG.THORN_LATERAL_HIT_RADIUS,
          (this.size.x * this.thornScale) * 0.5 * THORN_SIZE_SCALE,
        );
        Chunk.thornHitHalfDepth = Math.max(
          THORN_MIN_HIT_HALF_DEPTH,
          (this.size.z * this.thornScale) * 0.5 * THORN_SIZE_SCALE * THORN_LENGTH_SCALE,
        );
        this.syncModelsToSlots();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Thorn model load failed, using fallback.', err);
      },
    );

    this.loader.load(
      assetUrl('assets/models/low_poly_grass_pack.glb'),
      (gltf) => {
        const decor = this.extractDecorationVariants(
          gltf.scene,
          CONFIG.DECORATION.GRASS_MODEL_HEIGHT,
          'grass',
          GRASS_VARIANT_COUNT,
        );
        if (decor.length === 0) {
          console.warn('[Chunk] Grass model has no mesh, using fallback.');
          return;
        }
        this.grassDecorAssets = decor;
        this.syncDecorationModelsToChunks();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Grass model load failed, using fallback.', err);
      },
    );

    this.loader.load(
      assetUrl('assets/models/flower.glb'),
      (gltf) => {
        const decor = this.extractDecorationAsset(
          gltf.scene,
          CONFIG.DECORATION.FLOWER_MODEL_HEIGHT,
          'flower',
          'lowest_mesh',
        );
        if (!decor) {
          console.warn('[Chunk] Flower model has no mesh, using fallback.');
          return;
        }
        this.flowerDecorAsset = decor;
        this.syncDecorationModelsToChunks();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Flower model load failed, using fallback.', err);
      },
    );

    this.loader.load(
      assetUrl('assets/models/low_poly_flower.glb'),
      (gltf) => {
        const decor = this.extractDecorationAsset(
          gltf.scene,
          CONFIG.DECORATION.FLOWER_ALT_MODEL_HEIGHT,
          'flower',
          'merge',
        );
        if (!decor) {
          console.warn('[Chunk] Alt flower model has no mesh, using fallback.');
          return;
        }
        this.flowerAltDecorAsset = decor;
        this.syncDecorationModelsToChunks();
      },
      undefined,
      (err) => {
        console.warn('[Chunk] Alt flower model load failed, using fallback.', err);
      },
    );

    for (let type = 0; type < PICKUP_TYPE_COUNT; type++) {
      const pickupType = type as PickupType;
      const path = PICKUP_MODEL_PATHS[pickupType];
      const targetHeight = PICKUP_MODEL_HEIGHTS[pickupType];
      this.loader.load(
        path,
        (gltf) => {
          const decor = this.extractDecorationAsset(
            gltf.scene,
            targetHeight,
            'pickup',
            'merge',
          );
          if (!decor) {
            console.warn(`[Chunk] Pickup model has no mesh (${path}), using fallback.`);
            return;
          }
          this.pickupAssets[pickupType] = decor;
          this.syncDecorationModelsToChunks();
        },
        undefined,
        (err) => {
          console.warn(`[Chunk] Pickup model load failed (${path}), using fallback.`, err);
        },
      );
    }
  }

  private static syncModelsToSlots(): void {
    for (const slot of this.liveSlots) {
      this.applyModelsToSlot(slot);
      slot.mushroomHitRadius = Math.max(0.1, Chunk.mushroomHitRadius * slot.mushroomScaleMul);
      slot.mushroomHitHalfDepth = Math.max(0.1, Chunk.mushroomHitHalfDepth * slot.mushroomScaleMul);
      slot.mushroomHitHeight = Math.max(0.15, Chunk.mushroomHitHeight * slot.mushroomScaleMul);
      slot.treeHitRadius = Math.max(0.15, Chunk.treeHitRadius * slot.treeScaleMul);
      slot.treeHitHalfDepth = Math.max(0.15, Chunk.treeHitHalfDepth * slot.treeScaleMul);
      slot.treeHitHeight = Math.max(0.2, Chunk.treeHitHeight * slot.treeScaleMul);
    }
  }

  private static syncDecorationModelsToChunks(): void {
    for (const chunk of this.liveChunks) {
      chunk.applyDecorationModelOverrides();
    }
  }

  private static extractDecorationAsset(
    root: THREE.Object3D,
    targetHeight: number,
    materialKind: DecorationMaterialKind,
    mode: DecorationExtractMode,
  ): DecorationModelAsset | null {
    const meshEntries = this.collectDecorationMeshEntries(root, materialKind);

    if (meshEntries.length === 0) return null;

    if (mode === 'lowest_mesh') {
      let lightest = meshEntries[0];
      for (let i = 1; i < meshEntries.length; i++) {
        if (meshEntries[i].vertexCount < lightest.vertexCount) {
          lightest = meshEntries[i];
        }
      }

      const lightweightGeometry = lightest.geometry;
      lightweightGeometry.computeBoundingBox();
      if (!lightweightGeometry.boundingBox) return null;

      const lightweightBounds = lightweightGeometry.boundingBox;
      const lightweightHeight = Math.max(lightweightBounds.max.y - lightweightBounds.min.y, 0.0001);
      const centerX = (lightweightBounds.min.x + lightweightBounds.max.x) * 0.5;
      const centerZ = (lightweightBounds.min.z + lightweightBounds.max.z) * 0.5;
      lightweightGeometry.translate(-centerX, -lightweightBounds.min.y, -centerZ);
      const scale = targetHeight / lightweightHeight;
      lightweightGeometry.scale(scale, scale, scale);
      lightweightGeometry.computeBoundingSphere();

      return {
        geometry: this.normalizeDecorationGeometry(lightweightGeometry, targetHeight),
        material: lightest.materials.length === 1 ? lightest.materials[0] : lightest.materials,
      };
    }

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    for (const entry of meshEntries) {
      const materialOffset = materials.length;
      for (const material of entry.materials) {
        materials.push(material);
      }

      const geometry = entry.geometry;
      geometry.clearGroups();
      const indexedCount = geometry.getIndex()?.count ?? geometry.attributes.position.count;
      if (entry.materials.length > 1) {
        if (entry.groups.length > 0) {
          for (const group of entry.groups) {
            geometry.addGroup(group.start, group.count, materialOffset + group.materialIndex);
          }
        } else {
          geometry.addGroup(0, indexedCount, materialOffset);
        }
      } else {
        geometry.addGroup(0, indexedCount, materialOffset);
      }
      geometries.push(geometry);
    }

    const geometry = mergeGeometries(geometries, true);
    if (!geometry) return null;
    return {
      geometry: this.normalizeDecorationGeometry(geometry, targetHeight),
      material: materials.length === 1 ? materials[0] : materials,
    };
  }

  private static extractDecorationVariants(
    root: THREE.Object3D,
    targetHeight: number,
    materialKind: DecorationMaterialKind,
    maxVariants: number,
  ): DecorationModelAsset[] {
    const entries = this.collectDecorationMeshEntries(root, materialKind);
    if (entries.length === 0) return [];

    entries.sort((a, b) => a.vertexCount - b.vertexCount);
    const selected = entries.slice(0, Math.max(1, maxVariants));
    const variants: DecorationModelAsset[] = selected.map((entry) => ({
      geometry: this.normalizeDecorationGeometry(entry.geometry, targetHeight),
      material: entry.materials.length === 1 ? entry.materials[0] : entry.materials,
    }));

    while (variants.length < maxVariants) {
      const src = variants[variants.length % selected.length];
      variants.push({
        geometry: src.geometry.clone(),
        material: this.cloneMaterialCollection(src.material),
      });
    }

    return variants;
  }

  private static collectDecorationMeshEntries(
    root: THREE.Object3D,
    materialKind: DecorationMaterialKind,
  ): DecorationMeshEntry[] {
    const entries: DecorationMeshEntry[] = [];
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
      if (!mesh.isMesh) return;
      if (!(mesh.geometry instanceof THREE.BufferGeometry)) return;

      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((mat) =>
        this.cloneAndNormalizeMaterial(mat, materialKind),
      );
      const groups = mesh.geometry.groups.map((group) => ({
        start: group.start,
        count: group.count,
        materialIndex: group.materialIndex ?? 0,
      }));
      const vertexCount = geometry.attributes.position?.count ?? 0;
      entries.push({ geometry, materials, groups, vertexCount });
    });
    return entries;
  }

  private static normalizeDecorationGeometry(
    geometry: THREE.BufferGeometry,
    targetHeight: number,
  ): THREE.BufferGeometry {
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) return geometry;

    const bounds = geometry.boundingBox;
    const sourceHeight = Math.max(bounds.max.y - bounds.min.y, 0.0001);
    const centerX = (bounds.min.x + bounds.max.x) * 0.5;
    const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
    geometry.translate(-centerX, -bounds.min.y, -centerZ);
    const scale = targetHeight / sourceHeight;
    geometry.scale(scale, scale, scale);
    geometry.computeBoundingSphere();
    return geometry;
  }

  private static cloneMaterialCollection(
    material: THREE.Material | THREE.Material[],
  ): THREE.Material | THREE.Material[] {
    if (Array.isArray(material)) {
      return material.map((entry) => entry.clone());
    }
    return material.clone();
  }

  private static cloneAndNormalizeMaterial(
    material: THREE.Material,
    kind: DecorationMaterialKind,
  ): THREE.Material {
    const cloned = material.clone() as THREE.Material & {
      color?: THREE.Color;
      emissive?: THREE.Color;
      metalness?: number;
      roughness?: number;
    };

    if (cloned.emissive instanceof THREE.Color) {
      cloned.emissive.setRGB(0, 0, 0);
    }
    if (typeof cloned.metalness === 'number') cloned.metalness = 0;
    if (typeof cloned.roughness === 'number') cloned.roughness = 1;

    if (kind === 'flower' && cloned.color instanceof THREE.Color) {
      const luminance = 0.2126 * cloned.color.r + 0.7152 * cloned.color.g + 0.0722 * cloned.color.b;
      if (luminance < 0.09) {
        cloned.color.setHex(0x2f7d32);
      }
    }

    cloned.needsUpdate = true;
    return cloned;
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

    if (this.treeTemplate && slot.treeModel === null) {
      const clone = this.treeTemplate.clone(true);
      clone.scale.setScalar(this.treeScale);
      this.bounds.setFromObject(clone);
      this.bounds.getCenter(this.center);
      // Keep tree base on the surface while centering lateral/depth axes.
      clone.position.x -= this.center.x;
      clone.position.z -= this.center.z;
      clone.position.y -= this.bounds.min.y;
      slot.treeRoot.add(clone);
      slot.treeModel = clone;
      slot.treeFallback.visible = false;
    }

    if (this.thornTemplate && slot.thornModel === null) {
      const clone = this.thornTemplate.clone(true);
      clone.scale.set(
        this.thornScale * THORN_SIZE_SCALE,
        this.thornScale * THORN_SIZE_SCALE,
        this.thornScale * THORN_SIZE_SCALE * THORN_LENGTH_SCALE,
      );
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
    const tileGeo = new THREE.BoxGeometry(TW, TILE_VISUAL_THICKNESS, CL);
    const tileMats = TILE_COLORS.map(
      (color) => new THREE.MeshLambertMaterial({ color }),
    );
    const collapseTileMat = new THREE.MeshLambertMaterial({ color: CONFIG.COLOR.SAND_TILE });

    const backdropGeo = new THREE.PlaneGeometry(W * 2, CL);
    const backdropMats = BACKDROP_COLORS.map(
      (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }),
    );

    const mushroomFallbackGeo = new THREE.CylinderGeometry(TW * 0.16, TW * 0.23, CONFIG.MUSHROOM_MODEL_HEIGHT, 8);
    const mushroomFallbackMat = new THREE.MeshLambertMaterial({ color: 0xb75e3a });

    const treeFallbackGeo = new THREE.ConeGeometry(TW * 0.34, CONFIG.TREE_MODEL_HEIGHT, 8);
    const treeFallbackMat = new THREE.MeshLambertMaterial({ color: 0x3f8f4e });

    const revealMarkerGeo = new THREE.RingGeometry(TW * 0.16, TW * 0.28, 18);
    const revealMarkerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const revealAuraGeo = new THREE.SphereGeometry(1, 14, 10);
    const revealAuraMat = new THREE.MeshBasicMaterial({
      color: 0xff7a1a,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      wireframe: true,
    });

    const pickupTargetHeight = CONFIG.MUSHROOM_MODEL_HEIGHT * 0.95;
    const pickupRoundRadius = pickupTargetHeight * 0.34;
    const pickupCubeSize = pickupTargetHeight * 0.78;
    const pickupConeRadius = pickupTargetHeight * 0.24;

    const shieldGeo = new THREE.IcosahedronGeometry(pickupRoundRadius, 1);
    shieldGeo.translate(0, pickupRoundRadius, 0);

    const slowTimeGeo = new THREE.BoxGeometry(pickupCubeSize, pickupCubeSize, pickupCubeSize);
    slowTimeGeo.translate(0, pickupCubeSize * 0.5, 0);

    const revealGeo = new THREE.OctahedronGeometry(pickupRoundRadius * 0.96, 1);
    revealGeo.translate(0, pickupRoundRadius * 0.96, 0);

    const dashGeo = new THREE.ConeGeometry(pickupConeRadius, pickupTargetHeight, 8);
    dashGeo.translate(0, pickupTargetHeight * 0.5, 0);

    const pickupGeos: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] = [
      shieldGeo,   // Shield
      slowTimeGeo, // Slow Time
      revealGeo,   // Obstacle Reveal
      dashGeo,     // Mini Dash
    ];
    const pickupMats: [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshLambertMaterial] = [
      new THREE.MeshLambertMaterial({ color: PICKUP_ICON_COLORS[0] }),
      new THREE.MeshLambertMaterial({ color: PICKUP_ICON_COLORS[1] }),
      new THREE.MeshLambertMaterial({ color: PICKUP_ICON_COLORS[2] }),
      new THREE.MeshLambertMaterial({ color: PICKUP_ICON_COLORS[3] }),
    ];

    const thornFallbackGeo = new THREE.IcosahedronGeometry(CONFIG.THORN_MODEL_RADIUS, 1);
    const thornFallbackMat = new THREE.MeshLambertMaterial({ color: CONFIG.COLOR.OBSTACLE });

    const railPostGeo = new THREE.BoxGeometry(CONFIG.THORN_POST_SIZE, CONFIG.THORN_POST_HEIGHT, CONFIG.THORN_POST_SIZE);
    const railPostMat = new THREE.MeshLambertMaterial({ color: 0x6f4b3e });

    const railLineGeo = new THREE.BoxGeometry(1, CONFIG.THORN_RAIL_THICKNESS, CONFIG.THORN_RAIL_THICKNESS);
    const railLineMat = new THREE.MeshLambertMaterial({ color: 0x9aa6b2 });

    const decorGrassVariants: DecorationModelAsset[] = [
      {
        geometry: new THREE.ConeGeometry(TW * 0.055, CONFIG.DECORATION.GRASS_MODEL_HEIGHT, 4),
        material: new THREE.MeshLambertMaterial({ color: 0x46a758 }),
      },
      {
        geometry: new THREE.ConeGeometry(TW * 0.05, CONFIG.DECORATION.GRASS_MODEL_HEIGHT * 0.92, 5),
        material: new THREE.MeshLambertMaterial({ color: 0x3f9b54 }),
      },
      {
        geometry: new THREE.ConeGeometry(TW * 0.06, CONFIG.DECORATION.GRASS_MODEL_HEIGHT * 0.86, 3),
        material: new THREE.MeshLambertMaterial({ color: 0x4db56a }),
      },
      {
        geometry: new THREE.ConeGeometry(TW * 0.048, CONFIG.DECORATION.GRASS_MODEL_HEIGHT * 1.04, 6),
        material: new THREE.MeshLambertMaterial({ color: 0x3aa84f }),
      },
    ];

    const decorFlowerGeo = new THREE.ConeGeometry(TW * 0.048, CONFIG.DECORATION.FLOWER_MODEL_HEIGHT, 5);
    const decorFlowerMat = new THREE.MeshLambertMaterial({ color: 0xf973a4 });

    const decorFlowerAltGeo = new THREE.ConeGeometry(TW * 0.052, CONFIG.DECORATION.FLOWER_ALT_MODEL_HEIGHT, 5);
    const decorFlowerAltMat = new THREE.MeshLambertMaterial({ color: 0xfacc15 });

    return {
      tileGeo,
      tileMats,
      collapseTileMat,
      backdropGeo,
      backdropMats,
      mushroomFallbackGeo,
      mushroomFallbackMat,
      treeFallbackGeo,
      treeFallbackMat,
      revealMarkerGeo,
      revealMarkerMat,
      revealAuraGeo,
      revealAuraMat,
      pickupGeos,
      pickupMats,
      thornFallbackGeo,
      thornFallbackMat,
      railPostGeo,
      railPostMat,
      railLineGeo,
      railLineMat,
      decorGrassVariants,
      decorFlowerGeo,
      decorFlowerMat,
      decorFlowerAltGeo,
      decorFlowerAltMat,
    };
  }
}
