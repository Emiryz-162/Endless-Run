import * as THREE from 'three';
import { ObjectPool } from '../core/ObjectPool';
import { Chunk } from './Chunk';
import { PatternLibrary } from './PatternLibrary';
import { ChunkData, DifficultyParams, ObstacleType, PickupType, Surface, TileData } from '../types';
import { CONFIG } from '../config';

const N = CONFIG.TILES_PER_CHUNK;

type LayoutKind = 'single' | 'dual' | 'breather';
type DepletionMode = 'none' | 'floor_empty' | 'multi_empty' | 'rotation';

interface DepletionPlan {
  mode: DepletionMode;
  emptied: Surface[];
  survivors: Surface[];
  forcedShift: Surface | -1;
}

interface ComfortRoutePlan {
  primary: Surface;
  walkable: Surface[];
}

function seededRandom(seed: number): () => number {
  let s = seed ^ 0xdeadbeef;
  return () => {
    s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
    s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
    s ^= s >>> 16;
    return (s >>> 0) / 0xffffffff;
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function shiftSurface(surface: Surface, direction: 1 | -1): Surface {
  return ((surface + direction + 4) % 4) as Surface;
}

export class ChunkManager {
  private static readonly RECENT_PICKUP_INIT = -9999;
  private static readonly TUTORIAL_OBSTACLE_COUNT = 3;
  private readonly pool: ObjectPool<Chunk>;
  private readonly active: Chunk[] = [];
  private nextIndex = 0;
  private elapsedTime = 0;
  private runSeed: number = (Math.random() * 0xffffffff) >>> 0;
  private lastPrimarySurface: Surface = Surface.FLOOR;
  private lastLayoutKind: LayoutKind = 'dual';
  private lowFloorSupportStreak = 0;
  private rotationChunksRemaining = 0;
  private rotationCursorSurface: Surface = Surface.FLOOR;
  private comfortPrimarySurface: Surface = Surface.FLOOR;
  private comfortPrimaryStreak = 0;
  private obstacleRevealEnabled = false;
  private tutorialMode = false;
  private tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupStartChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupEndChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupType: PickupType | -1 = -1;
  private readonly pickupLastChunkByType: [number, number, number, number] = [
    ChunkManager.RECENT_PICKUP_INIT,
    ChunkManager.RECENT_PICKUP_INIT,
    ChunkManager.RECENT_PICKUP_INIT,
    ChunkManager.RECENT_PICKUP_INIT,
  ];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly library: PatternLibrary,
  ) {
    const assets = Chunk.createSharedAssets();

    this.pool = new ObjectPool<Chunk>(
      () => new Chunk(assets),
      (chunk) => {
        void chunk;
      },
      CONFIG.CHUNK_POOL_SIZE,
    );

    this.spawnInitialChunks();
  }

  update(playerZ: number, difficulty: DifficultyParams, dt: number): void {
    this.elapsedTime += dt;
    this.spawnAhead(playerZ, difficulty);
    this.despawnBehind(playerZ);

    for (const chunk of this.active) {
      chunk.updateObstacles(this.elapsedTime, dt);
    }
  }

  getChunkAt(worldZ: number): Chunk | null {
    for (const chunk of this.active) {
      const start = chunk.worldZ;
      const end = chunk.worldZ - CONFIG.CHUNK_LENGTH;
      if (worldZ <= start && worldZ >= end) {
        return chunk;
      }
    }
    return null;
  }

  getTileAt(worldZ: number, surface: Surface, lateralOffset: number): TileData | null {
    const chunk = this.getChunkAt(worldZ);
    if (!chunk || !chunk.data) return null;

    const W = CONFIG.TUNNEL_HALF_WIDTH;
    if (lateralOffset < -W || lateralOffset > W) {
      return null;
    }

    const localZ = chunk.worldZ - worldZ;
    const tileIdx = Math.floor((localZ / CONFIG.CHUNK_LENGTH) * N);
    void tileIdx;

    const lateralNorm = (lateralOffset + W) / (W * 2);
    const lateralIdx = Math.max(0, Math.min(N - 1, Math.floor(lateralNorm * N)));

    const surfaceData = chunk.data.surfaces[surface];
    if (!surfaceData) return null;

    return surfaceData[lateralIdx] ?? null;
  }

  checkObstacleHit(worldZ: number, surface: Surface, lateral: number, heightAboveSurface: number): boolean {
    if (!CONFIG.ENABLE_OBSTACLES) return false;

    const chunk = this.getChunkAt(worldZ);
    if (!chunk) return false;

    return chunk.hasObstacleHit(surface, worldZ, lateral, heightAboveSurface);
  }

  tryCollectPickup(
    worldZ: number,
    surface: Surface,
    lateral: number,
    heightAboveSurface: number,
  ): PickupType | -1 {
    if (!CONFIG.PICKUPS.ENABLED) return -1;
    if (heightAboveSurface > CONFIG.PICKUPS.MAX_HEIGHT_ABOVE_SURFACE) return -1;

    const chunk = this.getChunkAt(worldZ);
    if (!chunk || !chunk.data) return -1;

    const pickupWorldZ = chunk.worldZ - CONFIG.CHUNK_LENGTH * 0.5;
    if (Math.abs(worldZ - pickupWorldZ) > CONFIG.PICKUPS.Z_COLLECT_HALF) return -1;

    const W = CONFIG.TUNNEL_HALF_WIDTH;
    const lateralNorm = (lateral + W) / (W * 2);
    const lateralIdx = Math.max(0, Math.min(N - 1, Math.floor(lateralNorm * N)));

    const surfaceData = chunk.data.surfaces[surface];
    const tile = surfaceData?.[lateralIdx];
    if (!tile || !tile.hasTile || tile.pickupType < 0) return -1;

    const pickupType = tile.pickupType as PickupType;
    tile.pickupType = -1;
    chunk.clearPickupVisual(surface, lateralIdx, pickupType);
    return pickupType;
  }

  setObstacleRevealEnabled(enabled: boolean): void {
    if (this.obstacleRevealEnabled === enabled) return;
    this.obstacleRevealEnabled = enabled;
    for (const chunk of this.active) {
      chunk.setObstacleRevealEnabled(enabled);
    }
  }

  reset(): void {
    for (const chunk of this.active) {
      chunk.deactivate(this.scene);
    }
    this.active.length = 0;
    this.pool.releaseAll();
    this.nextIndex = 0;
    this.elapsedTime = 0;
    this.runSeed = (Math.random() * 0xffffffff) >>> 0;
    this.lastPrimarySurface = Surface.FLOOR;
    this.lastLayoutKind = 'dual';
    this.lowFloorSupportStreak = 0;
    this.rotationChunksRemaining = 0;
    this.rotationCursorSurface = Surface.FLOOR;
    this.comfortPrimarySurface = Surface.FLOOR;
    this.comfortPrimaryStreak = 0;
    this.resetPickupHistory();
    this.spawnInitialChunks();
  }

  get activeChunkCount(): number {
    return this.active.length;
  }

  private spawnInitialChunks(): void {
    const startParams: DifficultyParams = {
      speed: CONFIG.DIFFICULTY.SPEED_MIN,
      lateralSpeed: CONFIG.DIFFICULTY.SPEED_MIN * CONFIG.DIFFICULTY.LATERAL_RATIO,
      jumpStrength: CONFIG.DIFFICULTY.JUMP_STRENGTH,
      obstacleChance: 0,
      gapChance: CONFIG.DIFFICULTY.GAP_CHANCE_MIN,
      forcedShiftRate: CONFIG.DIFFICULTY.SHIFT_RATE_MIN,
      level: 0,
      elapsedSeconds: 0,
      difficultyStep: 0,
    };

    for (let i = 0; i < this.getTargetChunksAhead() + 1; i++) {
      this.spawnChunk(startParams, false);
    }
  }

  setTutorialMode(enabled: boolean): void {
    this.tutorialMode = enabled;
    this.tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupStartChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupEndChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupType = -1;
  }

  getNextChunkIndex(): number {
    return this.nextIndex;
  }

  startTutorialObstacleSequence(startChunkIndex: number): void {
    this.tutorialObstacleStartChunk = Math.max(0, Math.floor(startChunkIndex));
  }

  startTutorialPickupSequence(startChunkIndex: number, pickupType: PickupType, spanChunks = 1): void {
    this.tutorialPickupStartChunk = Math.max(0, Math.floor(startChunkIndex));
    this.tutorialPickupEndChunk = this.tutorialPickupStartChunk + Math.max(0, Math.floor(spanChunks) - 1);
    this.tutorialPickupType = pickupType;
  }

  clearTutorialPickupSequence(): void {
    this.tutorialPickupStartChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupEndChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupType = -1;
  }

  private spawnAhead(playerZ: number, difficulty: DifficultyParams): void {
    const lastChunk = this.active[this.active.length - 1];
    const frontZ = lastChunk ? lastChunk.worldZ - CONFIG.CHUNK_LENGTH : 0;
    const targetFrontZ = playerZ - this.getTargetChunksAhead() * CONFIG.CHUNK_LENGTH;

    if (frontZ > targetFrontZ) {
      this.spawnChunk(difficulty, true);
    }
  }

  private getTargetChunksAhead(): number {
    if (this.tutorialMode) {
      return Math.max(1, CONFIG.TUTORIAL.CHUNKS_AHEAD);
    }
    return CONFIG.CHUNKS_AHEAD;
  }

  private spawnChunk(difficulty: DifficultyParams, fadeIn: boolean): void {
    const chunk = this.pool.acquire();
    if (!chunk) {
      console.warn('[ChunkManager] Pool exhausted, skipping chunk spawn.');
      return;
    }

    const worldZ =
      this.nextIndex === 0
        ? this.getInitialFrontWorldZ()
        : (this.active[this.active.length - 1]?.worldZ ?? 0) - CONFIG.CHUNK_LENGTH;

    const data = this.generateChunkData(this.nextIndex, difficulty);
    chunk.activate(data, worldZ, this.scene, fadeIn);
    chunk.setObstacleRevealEnabled(this.obstacleRevealEnabled);
    chunk.updateObstacles(this.elapsedTime, 0);
    this.active.push(chunk);
    this.nextIndex++;
  }

  private getInitialFrontWorldZ(): number {
    const maxBackTiles = CONFIG.TILES_PER_CHUNK;
    const backTiles = Math.max(0, Math.min(CONFIG.START_BACK_TILES, maxBackTiles));
    return (backTiles / CONFIG.TILES_PER_CHUNK) * CONFIG.CHUNK_LENGTH;
  }

  private despawnBehind(playerZ: number): void {
    const cutoffZ = playerZ + CONFIG.CHUNKS_BEHIND * CONFIG.CHUNK_LENGTH;

    let i = 0;
    while (i < this.active.length) {
      const chunk = this.active[i];
      if (chunk.worldZ > cutoffZ) {
        chunk.deactivate(this.scene);
        this.pool.release(chunk);
        this.active.splice(i, 1);
      } else {
        i++;
      }
    }
  }

  private generateChunkData(index: number, difficulty: DifficultyParams): ChunkData {
    if (this.tutorialMode) {
      return this.generateTutorialChunkData(index);
    }

    const rng = seededRandom((index ^ this.runSeed) >>> 0);

    if (index < CONFIG.GENERATION.SAFE_START_CHUNKS) {
      const surfaces = this.createSolidSurfaces();
      return {
        index,
        pattern: 'SAFE_SOLID',
        forceShiftToSurface: -1,
        surfaces,
      };
    }

    const surfaces = this.createSolidSurfaces();
    const mustSupportFloor = this.lowFloorSupportStreak >= CONFIG.GENERATION.MAX_CONSECUTIVE_LOW_FLOOR_SUPPORT;
    const layoutKind = this.chooseLayoutKind(difficulty.level, rng, mustSupportFloor);

    let primarySurface: Surface = Surface.FLOOR;
    if (layoutKind === 'single') {
      const result = this.applySingleRouteLayout(surfaces, difficulty, rng, mustSupportFloor);
      primarySurface = result.primary;
      void result.forceShift;
    } else if (layoutKind === 'dual') {
      const result = this.applyDualRouteLayout(surfaces, difficulty, rng, mustSupportFloor);
      primarySurface = result.primary;
      void result.forceShift;
    } else {
      this.applyBreatherGaps(surfaces, difficulty, rng);
      primarySurface = this.pickPrimarySurface(rng, mustSupportFloor);
    }

    const depletion = this.applySurfaceDepletion(surfaces, difficulty, rng, primarySurface);

    const comfort = this.enforceComfortRoutes(surfaces, difficulty, rng);
    const obstaclePlan: DepletionPlan = {
      mode: depletion.mode,
      emptied: this.getAllSurfaces().filter((surface) => !comfort.walkable.includes(surface)),
      survivors: [...comfort.walkable],
      forcedShift: comfort.primary,
    };

    this.applyObstacleLayout(surfaces, difficulty, rng, obstaclePlan);
    this.clearObstaclesOnSurface(surfaces, comfort.primary);
    this.applyPickupLayout(index, surfaces, difficulty, rng, comfort.walkable);
    this.ensureAtLeastOneGap(surfaces, rng);
    this.sanitizeTileOccupancy(surfaces);

    this.lastPrimarySurface = primarySurface;
    this.lastLayoutKind = layoutKind;

    const floorSolidCount = this.countSolid(surfaces[Surface.FLOOR]);
    if (floorSolidCount <= 1) {
      this.lowFloorSupportStreak++;
    } else {
      this.lowFloorSupportStreak = 0;
    }

    const patternHint = this.library.getPattern(difficulty.level, rng());
    return {
      index,
      pattern: `${layoutKind.toUpperCase()}_${depletion.mode.toUpperCase()}_COMFORT_${patternHint.name}`,
      forceShiftToSurface: comfort.primary,
      surfaces,
    };
  }

  private generateTutorialChunkData(index: number): ChunkData {
    const surfaces = this.createSolidSurfaces();
    const center = Math.floor(N / 2);

    const start = this.tutorialObstacleStartChunk;
    if (Number.isFinite(start)) {
      const relative = index - start;
      let obstacleType: ObstacleType | -1 = -1;
      if (relative >= 0 && relative < ChunkManager.TUTORIAL_OBSTACLE_COUNT) {
        if (relative === 0) {
          obstacleType = ObstacleType.MUSHROOM;
        } else if (relative === 1) {
          obstacleType = ObstacleType.TREE;
        } else if (relative === 2) {
          obstacleType = ObstacleType.THORN_BALL_RAIL;
        }

        if (obstacleType >= 0) {
          for (let s = 0; s < 4; s++) {
            surfaces[s as Surface][center].obstacleType = obstacleType;
          }
        }
      }
    }

    if (
      Number.isFinite(this.tutorialPickupStartChunk) &&
      this.tutorialPickupType >= 0 &&
      index >= this.tutorialPickupStartChunk &&
      index <= this.tutorialPickupEndChunk
    ) {
      for (let s = 0; s < 4; s++) {
        const tile = surfaces[s as Surface][center];
        tile.obstacleType = -1;
        tile.pickupType = this.tutorialPickupType;
      }
    }

    this.sanitizeTileOccupancy(surfaces);
    return {
      index,
      pattern: `TUTORIAL_${index}`,
      forceShiftToSurface: -1,
      surfaces,
    };
  }

  private enforceComfortRoutes(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
  ): ComfortRoutePlan {
    const G = CONFIG.GENERATION;
    const shiftChance = lerp(G.COMFORT_SHIFT_CHANCE_MIN, G.COMFORT_SHIFT_CHANCE_MAX, difficulty.level);
    const mustShift = this.comfortPrimaryStreak >= G.COMFORT_MAX_PRIMARY_STREAK;
    let primary = this.comfortPrimarySurface;

    if (mustShift || rng() < shiftChance) {
      primary = this.pickShiftedSurface(primary, rng);
      this.comfortPrimaryStreak = 1;
    } else {
      this.comfortPrimaryStreak++;
    }

    this.comfortPrimarySurface = primary;

    const supportDir: 1 | -1 = rng() < 0.5 ? 1 : -1;
    const supportA = shiftSurface(primary, supportDir);
    const oppositeDir: 1 | -1 = supportDir === 1 ? -1 : 1;
    const supportB = shiftSurface(primary, oppositeDir);
    const secondSupportChance = lerp(
      G.COMFORT_SECOND_SUPPORT_CHANCE_MIN,
      G.COMFORT_SECOND_SUPPORT_CHANCE_MAX,
      difficulty.level,
    );

    const walkable: Surface[] = [primary, supportA];
    if (rng() < secondSupportChance) {
      walkable.push(supportB);
    }

    const primaryGapChance = lerp(G.COMFORT_PRIMARY_GAP_MIN, G.COMFORT_PRIMARY_GAP_MAX, difficulty.level);
    this.setSurfaceWalkable(surfaces[primary], primaryGapChance, G.COMFORT_PRIMARY_MIN_SOLID, rng);

    for (const support of walkable) {
      if (support === primary) continue;
      const supportGapChance = lerp(G.COMFORT_SUPPORT_GAP_MIN, G.COMFORT_SUPPORT_GAP_MAX, difficulty.level);
      this.setSurfaceWalkable(surfaces[support], supportGapChance, G.COMFORT_SUPPORT_MIN_SOLID, rng);
    }

    const offRouteGapChance = lerp(G.COMFORT_OFF_ROUTE_GAP_MIN, G.COMFORT_OFF_ROUTE_GAP_MAX, difficulty.level);
    for (const surface of this.getAllSurfaces()) {
      if (walkable.includes(surface)) continue;
      this.applyAggressiveGaps(surfaces[surface], offRouteGapChance, rng);
    }

    return { primary, walkable };
  }

  private pickShiftedSurface(current: Surface, rng: () => number): Surface {
    const dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
    const adjacent = shiftSurface(current, dir);
    if (rng() < 0.78) return adjacent;

    const all = this.getAllSurfaces().filter((surface) => surface !== current);
    return all[this.randomInt(0, all.length - 1, rng)];
  }

  private setSurfaceWalkable(surface: TileData[], gapChance: number, minSolid: number, rng: () => number): void {
    for (const tile of surface) {
      tile.hasTile = true;
      tile.obstacleType = -1;
      tile.pickupType = -1;
    }
    this.applyRandomGaps(surface, gapChance, rng);
    this.ensureSolidCount(surface, minSolid, rng);
  }

  private applyAggressiveGaps(surface: TileData[], gapChance: number, rng: () => number): void {
    for (const tile of surface) {
      if (tile.hasTile && rng() < gapChance) {
        tile.hasTile = false;
        tile.obstacleType = -1;
        tile.pickupType = -1;
      }
    }
  }

  private clearObstaclesOnSurface(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    surface: Surface,
  ): void {
    for (const tile of surfaces[surface]) {
      if (!tile.hasTile) continue;
      tile.obstacleType = -1;
    }
  }

  private chooseLayoutKind(level: number, rng: () => number, mustSupportFloor: boolean): LayoutKind {
    if (mustSupportFloor) {
      return rng() < 0.65 ? 'dual' : 'breather';
    }

    const G = CONFIG.GENERATION;
    const wSingle = lerp(G.SINGLE_ROUTE_WEIGHT_MIN, G.SINGLE_ROUTE_WEIGHT_MAX, level);
    const wDual = lerp(G.DUAL_ROUTE_WEIGHT_MIN, G.DUAL_ROUTE_WEIGHT_MAX, level);
    const wBreather = lerp(G.BREATHER_WEIGHT_MIN, G.BREATHER_WEIGHT_MAX, level);

    const total = wSingle + wDual + wBreather;
    const pick = rng() * total;

    let selected: LayoutKind;
    if (pick < wSingle) selected = 'single';
    else if (pick < wSingle + wDual) selected = 'dual';
    else selected = 'breather';

    // Avoid repeating the exact same layout too often; keeps pacing fresh.
    if (selected === this.lastLayoutKind && rng() < 0.38) {
      if (selected === 'single') return 'dual';
      if (selected === 'dual') return rng() < 0.5 ? 'single' : 'breather';
      return 'dual';
    }

    return selected;
  }

  private applySingleRouteLayout(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    mustSupportFloor: boolean,
  ): { primary: Surface; forceShift: Surface | -1 } {
    const G = CONFIG.GENERATION;
    const primary = this.pickPrimarySurface(rng, mustSupportFloor);
    const secondary = shiftSurface(primary, rng() < 0.5 ? 1 : -1);

    for (let s = 0; s < 4; s++) {
      this.fillSurfaceAsGaps(surfaces[s]);
    }

    for (const tile of surfaces[primary]) {
      tile.hasTile = true;
      tile.obstacleType = -1;
    }

    const routeGapChance = lerp(G.SINGLE_ROUTE_GAP_MIN, G.SINGLE_ROUTE_GAP_MAX, difficulty.level);
    this.applyRandomGaps(surfaces[primary], routeGapChance, rng);
    this.ensureSolidCount(surfaces[primary], G.MIN_SOLID_SINGLE_ROUTE, rng);

    const sparseSolidCount = this.randomInt(G.SPARSE_SOLID_MIN, G.SPARSE_SOLID_MAX, rng);
    this.ensureSolidCount(surfaces[secondary], sparseSolidCount, rng);

    // Keep at least one additional surface with sparse support so it is not trivially one-rail forever.
    const tertiary = shiftSurface(secondary, rng() < 0.5 ? 1 : -1);
    this.ensureSolidCount(surfaces[tertiary], 1, rng);

    const forceShiftChance = Math.min(1, G.FORCE_SHIFT_SINGLE_BASE + difficulty.forcedShiftRate * 0.7);
    const forceShift = rng() < forceShiftChance ? primary : -1;
    return { primary, forceShift };
  }

  private applyDualRouteLayout(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    mustSupportFloor: boolean,
  ): { primary: Surface; forceShift: Surface | -1 } {
    const G = CONFIG.GENERATION;
    const primary = this.pickPrimarySurface(rng, mustSupportFloor);
    const secondary = shiftSurface(primary, rng() < 0.5 ? 1 : -1);

    for (let s = 0; s < 4; s++) {
      this.fillSurfaceAsGaps(surfaces[s]);
    }

    for (const tile of surfaces[primary]) {
      tile.hasTile = true;
      tile.obstacleType = -1;
    }
    for (const tile of surfaces[secondary]) {
      tile.hasTile = true;
      tile.obstacleType = -1;
    }

    const dualGapChance = lerp(G.DUAL_ROUTE_GAP_MIN, G.DUAL_ROUTE_GAP_MAX, difficulty.level);
    this.applyRandomGaps(surfaces[primary], dualGapChance, rng);
    this.applyRandomGaps(surfaces[secondary], dualGapChance, rng);

    this.ensureSolidCount(surfaces[primary], G.MIN_SOLID_DUAL_ROUTE, rng);
    this.ensureSolidCount(surfaces[secondary], G.MIN_SOLID_DUAL_ROUTE, rng);

    // Complementary cuts to force switching between the two routes.
    const idxA = this.randomInt(0, N - 1, rng);
    const idxB = this.randomInt(0, N - 1, rng);
    if (idxA !== idxB) {
      surfaces[primary][idxA].hasTile = false;
      surfaces[primary][idxA].obstacleType = -1;
      surfaces[secondary][idxB].hasTile = false;
      surfaces[secondary][idxB].obstacleType = -1;

      surfaces[primary][idxB].hasTile = true;
      surfaces[primary][idxB].obstacleType = -1;
      surfaces[secondary][idxA].hasTile = true;
      surfaces[secondary][idxA].obstacleType = -1;
    }

    const sparseSolidCount = this.randomInt(G.SPARSE_SOLID_MIN, G.SPARSE_SOLID_MAX, rng);
    const otherA = shiftSurface(secondary, 1);
    const otherB = shiftSurface(secondary, -1);
    this.ensureSolidCount(surfaces[otherA], sparseSolidCount, rng);
    this.ensureSolidCount(surfaces[otherB], sparseSolidCount, rng);

    const forceShiftChance = Math.min(1, G.FORCE_SHIFT_DUAL_BASE + difficulty.forcedShiftRate * 0.5);
    const forceShift = rng() < forceShiftChance ? (rng() < 0.5 ? primary : secondary) : -1;
    return { primary, forceShift };
  }

  private applyBreatherGaps(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
  ): void {
    const G = CONFIG.GENERATION;
    const gapChance = lerp(G.BREATHER_GAP_MIN, G.BREATHER_GAP_MAX, difficulty.level);

    for (let s = 0; s < 4; s++) {
      for (const tile of surfaces[s]) {
        tile.hasTile = true;
        tile.obstacleType = -1;
        tile.pickupType = -1;
      }
      this.applyRandomGaps(surfaces[s], gapChance, rng);
      this.ensureSolidCount(surfaces[s], G.MIN_SOLID_BREATHER, rng);
    }
  }

  private applySurfaceDepletion(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    primarySurface: Surface,
  ): DepletionPlan {
    const G = CONFIG.GENERATION;
    const level = difficulty.level;
    const allSurfaces = this.getAllSurfaces();

    let mode: DepletionMode = 'none';
    let emptied: Surface[] = [];
    let forcedShift: Surface | -1 = -1;

    const rotationChance = lerp(G.ROTATION_SEQUENCE_CHANCE_MIN, G.ROTATION_SEQUENCE_CHANCE_MAX, level);
    const runRotation = this.rotationChunksRemaining > 0 || rng() < rotationChance;

    if (runRotation) {
      if (this.rotationChunksRemaining <= 0) {
        this.rotationChunksRemaining = this.randomInt(
          G.ROTATION_SEQUENCE_LEN_MIN,
          G.ROTATION_SEQUENCE_LEN_MAX,
          rng,
        );
        this.rotationCursorSurface = shiftSurface(primarySurface, 1);
      }

      const emptiedSurface = this.rotationCursorSurface;
      emptied = [emptiedSurface];
      mode = 'rotation';
      this.rotationChunksRemaining = Math.max(0, this.rotationChunksRemaining - 1);
      this.rotationCursorSurface = shiftSurface(emptiedSurface, 1);
      forcedShift = this.rotationCursorSurface;
    } else {
      this.rotationChunksRemaining = 0;

      const multiChance = lerp(G.MULTI_EMPTY_CHANCE_MIN, G.MULTI_EMPTY_CHANCE_MAX, level);
      const floorEmptyChance = lerp(G.FLOOR_EMPTY_CHANCE_MIN, G.FLOOR_EMPTY_CHANCE_MAX, level);

      if (rng() < multiChance) {
        let emptyCount = 2;
        if (level >= G.TRIPLE_EMPTY_UNLOCK_LEVEL) {
          const tripleChance = lerp(G.TRIPLE_EMPTY_CHANCE_MIN, G.TRIPLE_EMPTY_CHANCE_MAX, level);
          if (rng() < tripleChance) {
            emptyCount = 3;
          }
        }

        emptied = this.chooseDistinctSurfaces(emptyCount, rng, primarySurface);
        mode = 'multi_empty';
      } else if (rng() < floorEmptyChance) {
        emptied = [Surface.FLOOR];
        mode = 'floor_empty';
      }
    }

    if (emptied.length === 0) {
      return {
        mode: 'none',
        emptied: [],
        survivors: allSurfaces,
        forcedShift: -1,
      };
    }

    for (const surface of emptied) {
      this.fillSurfaceAsGaps(surfaces[surface]);
    }

    const survivors = allSurfaces.filter((surface) => !emptied.includes(surface));
    for (const survivor of survivors) {
      const gapPenalty = mode === 'rotation' ? 0.78 : 0.6;
      const gapChance = lerp(
        CONFIG.GENERATION.BREATHER_GAP_MIN,
        CONFIG.GENERATION.DUAL_ROUTE_GAP_MAX,
        level * gapPenalty,
      );
      this.applyRandomGaps(surfaces[survivor], gapChance, rng);
      this.ensureSolidCount(surfaces[survivor], Math.max(1, CONFIG.GENERATION.MIN_SOLID_DUAL_ROUTE), rng);
    }

    if (mode === 'rotation' && survivors.length > 0) {
      const preferred = shiftSurface(emptied[0], 1);
      this.ensureSolidCount(surfaces[preferred], CONFIG.GENERATION.MIN_SOLID_DUAL_ROUTE + 1, rng);
    }

    if (forcedShift === -1 && survivors.length > 0) {
      forcedShift = survivors[this.randomInt(0, survivors.length - 1, rng)];
    }

    return { mode, emptied, survivors, forcedShift };
  }

  private applyObstacleLayout(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    depletion: DepletionPlan,
  ): void {
    if (!CONFIG.ENABLE_OBSTACLES) return;

    const G = CONFIG.GENERATION;
    const canSpawnAdvancedObstacles = difficulty.elapsedSeconds >= G.OBSTACLE_GRACE_SECONDS;
    const mushroomChance = lerp(G.MUSHROOM_CHANCE_MIN, G.MUSHROOM_CHANCE_MAX, difficulty.level);
    const treeToMushroomRatio = Math.max(0, G.TREE_TO_MUSHROOM_RATIO);
    const treeShareWithinGrounded = treeToMushroomRatio / (1 + treeToMushroomRatio);

    let thornProgress = 0;
    if (difficulty.level > G.THORN_UNLOCK_LEVEL) {
      const span = Math.max(0.001, 1 - G.THORN_UNLOCK_LEVEL);
      thornProgress = (difficulty.level - G.THORN_UNLOCK_LEVEL) / span;
    }
    const thornChance = lerp(G.THORN_CHANCE_MIN, G.THORN_CHANCE_MAX, thornProgress);

    const maxPerSurface = this.randomInt(
      G.MAX_OBSTACLES_PER_SURFACE_MIN,
      G.MAX_OBSTACLES_PER_SURFACE_MAX,
      rng,
    );

    const survivorKeep = lerp(
      G.SURVIVOR_OBSTACLE_KEEP_RATIO_MIN,
      G.SURVIVOR_OBSTACLE_KEEP_RATIO_MAX,
      difficulty.level,
    );

    for (let s = 0; s < 4; s++) {
      const surface = surfaces[s];
      let placedOnSurface = 0;

      const isEmptiedSurface = depletion.emptied.includes(s as Surface);
      if (isEmptiedSurface) continue;

      for (let i = 0; i < surface.length; i++) {
        const tile = surface[i];
        if (!tile.hasTile || tile.obstacleType >= 0) continue;
        if (placedOnSurface >= maxPerSurface) break;

        if (rng() > mushroomChance) continue;

        if (canSpawnAdvancedObstacles && thornProgress > 0 && rng() < thornChance) {
          tile.obstacleType = ObstacleType.THORN_BALL_RAIL;
        } else if (canSpawnAdvancedObstacles && rng() < treeShareWithinGrounded) {
          tile.obstacleType = ObstacleType.TREE;
        } else {
          tile.obstacleType = ObstacleType.MUSHROOM;
        }
        tile.pickupType = -1;

        placedOnSurface++;
      }
    }

    if (depletion.emptied.length >= 2) {
      for (const survivor of depletion.survivors) {
        for (const tile of surfaces[survivor]) {
          if (tile.obstacleType < 0) continue;
          if (rng() > survivorKeep) {
            tile.obstacleType = -1;
          }
        }
      }
    }
  }

  private applyPickupLayout(
    chunkIndex: number,
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    walkableSurfaces: Surface[],
  ): void {
    if (!CONFIG.PICKUPS.ENABLED) return;

    const chance = lerp(
      CONFIG.PICKUPS.BASE_SPAWN_CHANCE_MIN,
      CONFIG.PICKUPS.BASE_SPAWN_CHANCE_MAX,
      difficulty.level,
    );
    const maxPerChunk = CONFIG.PICKUPS.MAX_PER_CHUNK;
    const usedTypesInChunk = new Set<PickupType>();
    let placed = 0;

    for (const surface of walkableSurfaces) {
      const row = surfaces[surface];
      for (let i = 0; i < row.length; i++) {
        if (placed >= maxPerChunk) return;

        const tile = row[i];
        if (!tile.hasTile) continue;
        if (tile.obstacleType >= 0) continue;
        if (tile.pickupType >= 0) continue;
        if (rng() > chance) continue;

        const pickupType = this.pickPickupType(rng, chunkIndex, usedTypesInChunk);
        if (pickupType === null) continue;
        tile.pickupType = pickupType;
        this.pickupLastChunkByType[pickupType] = chunkIndex;
        usedTypesInChunk.add(pickupType);
        placed++;
      }
    }
  }

  private pickPickupType(
    rng: () => number,
    chunkIndex: number,
    usedTypesInChunk: Set<PickupType>,
  ): PickupType | null {
    const candidates: Array<{ type: PickupType; weight: number }> = [];
    const wShield = CONFIG.PICKUPS.SHIELD_WEIGHT;
    const wSlow = CONFIG.PICKUPS.SLOW_TIME_WEIGHT;
    const wReveal = CONFIG.PICKUPS.REVEAL_WEIGHT;
    const wDash = CONFIG.PICKUPS.DASH_WEIGHT;

    if (
      wShield > 0 &&
      this.canSpawnPickupType(PickupType.SHIELD, chunkIndex, usedTypesInChunk)
    ) {
      candidates.push({ type: PickupType.SHIELD, weight: wShield });
    }
    if (
      wSlow > 0 &&
      this.canSpawnPickupType(PickupType.SLOW_TIME, chunkIndex, usedTypesInChunk)
    ) {
      candidates.push({ type: PickupType.SLOW_TIME, weight: wSlow });
    }
    if (
      wReveal > 0 &&
      this.canSpawnPickupType(PickupType.OBSTACLE_REVEAL, chunkIndex, usedTypesInChunk)
    ) {
      candidates.push({ type: PickupType.OBSTACLE_REVEAL, weight: wReveal });
    }
    if (
      wDash > 0 &&
      this.canSpawnPickupType(PickupType.MINI_DASH, chunkIndex, usedTypesInChunk)
    ) {
      candidates.push({ type: PickupType.MINI_DASH, weight: wDash });
    }

    if (candidates.length === 0) return null;

    let total = 0;
    for (const candidate of candidates) {
      total += candidate.weight;
    }
    if (total <= 0) return null;

    let pick = rng() * total;
    for (const candidate of candidates) {
      pick -= candidate.weight;
      if (pick <= 0) return candidate.type;
    }
    return candidates[candidates.length - 1].type;
  }

  private ensureAtLeastOneGap(surfaces: [TileData[], TileData[], TileData[], TileData[]], rng: () => number): void {
    for (let s = 0; s < 4; s++) {
      for (const tile of surfaces[s]) {
        if (!tile.hasTile) return;
      }
    }

    const targetSurface = this.pickPrimarySurface(rng, false);
    const idx = this.randomInt(0, N - 1, rng);
    surfaces[targetSurface][idx].hasTile = false;
    surfaces[targetSurface][idx].obstacleType = -1;
    surfaces[targetSurface][idx].pickupType = -1;
  }

  private canSpawnPickupType(
    pickupType: PickupType,
    chunkIndex: number,
    usedTypesInChunk: Set<PickupType>,
  ): boolean {
    if (usedTypesInChunk.has(pickupType)) return false;
    const cooldown = CONFIG.PICKUPS.SAME_TYPE_CHUNK_COOLDOWN;
    const lastChunkIndex = this.pickupLastChunkByType[pickupType];
    return chunkIndex - lastChunkIndex > cooldown;
  }

  private sanitizeTileOccupancy(surfaces: [TileData[], TileData[], TileData[], TileData[]]): void {
    for (let s = 0; s < 4; s++) {
      for (const tile of surfaces[s]) {
        if (!tile.hasTile) {
          tile.obstacleType = -1;
          tile.pickupType = -1;
          continue;
        }
        if (tile.obstacleType >= 0) {
          tile.pickupType = -1;
        }
      }
    }
  }

  private pickPrimarySurface(rng: () => number, forceFloor: boolean): Surface {
    if (forceFloor) return Surface.FLOOR;

    const candidates: Surface[] = [Surface.FLOOR, Surface.RIGHT, Surface.CEILING, Surface.LEFT];
    if (!CONFIG.GENERATION.AVOID_REPEAT_PRIMARY_SURFACE) {
      return candidates[this.randomInt(0, candidates.length - 1, rng)];
    }

    const filtered = candidates.filter((s) => s !== this.lastPrimarySurface);
    if (filtered.length === 0) {
      return this.lastPrimarySurface;
    }

    return filtered[this.randomInt(0, filtered.length - 1, rng)];
  }

  private createSolidSurfaces(): [TileData[], TileData[], TileData[], TileData[]] {
    return [
      this.createSolidSurface(),
      this.createSolidSurface(),
      this.createSolidSurface(),
      this.createSolidSurface(),
    ];
  }

  private createSolidSurface(): TileData[] {
    return Array.from({ length: N }, () => ({ hasTile: true, obstacleType: -1, pickupType: -1 }));
  }

  private fillSurfaceAsGaps(surface: TileData[]): void {
    for (const tile of surface) {
      tile.hasTile = false;
      tile.obstacleType = -1;
      tile.pickupType = -1;
    }
  }

  private applyRandomGaps(surface: TileData[], chance: number, rng: () => number): void {
    for (const tile of surface) {
      if (!tile.hasTile) continue;
      if (rng() < chance) {
        tile.hasTile = false;
        tile.obstacleType = -1;
        tile.pickupType = -1;
      }
    }
  }

  private ensureSolidCount(surface: TileData[], minSolidCount: number, rng: () => number): void {
    let solidCount = this.countSolid(surface);
    while (solidCount < minSolidCount) {
      const idx = this.randomInt(0, surface.length - 1, rng);
      if (surface[idx].hasTile) continue;
      surface[idx].hasTile = true;
      surface[idx].obstacleType = -1;
      surface[idx].pickupType = -1;
      solidCount++;
    }
  }

  private countSolid(surface: TileData[]): number {
    let count = 0;
    for (const tile of surface) {
      if (tile.hasTile) count++;
    }
    return count;
  }

  private getAllSurfaces(): Surface[] {
    return [Surface.FLOOR, Surface.RIGHT, Surface.CEILING, Surface.LEFT];
  }

  private chooseDistinctSurfaces(
    count: number,
    rng: () => number,
    preferredFirst: Surface,
  ): Surface[] {
    const pool = this.getAllSurfaces();
    const picked: Surface[] = [];

    if (!picked.includes(preferredFirst) && rng() < 0.52) {
      picked.push(preferredFirst);
    }

    while (picked.length < count && pool.length > 0) {
      const idx = this.randomInt(0, pool.length - 1, rng);
      const candidate = pool.splice(idx, 1)[0];
      if (!picked.includes(candidate)) {
        picked.push(candidate);
      }
    }

    while (picked.length < count) {
      const candidate = this.getAllSurfaces()[this.randomInt(0, 3, rng)];
      if (!picked.includes(candidate)) {
        picked.push(candidate);
      }
    }

    return picked;
  }

  private randomInt(min: number, max: number, rng: () => number): number {
    if (max <= min) return min;
    return min + Math.floor(rng() * (max - min + 1));
  }

  private resetPickupHistory(): void {
    for (let i = 0; i < this.pickupLastChunkByType.length; i++) {
      this.pickupLastChunkByType[i] = ChunkManager.RECENT_PICKUP_INIT;
    }
  }
}
