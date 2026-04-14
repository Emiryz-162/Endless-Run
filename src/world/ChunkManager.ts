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

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function shiftSurface(surface: Surface, direction: 1 | -1): Surface {
  return ((surface + direction + 4) % 4) as Surface;
}

export class ChunkManager {
  private static readonly RECENT_PICKUP_INIT = -9999;
  private static readonly TUTORIAL_OBSTACLE_COUNT = 4;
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
  private largeGapNextChunk = false;
  private largeGapCooldownChunks = 0;
  private obstacleRevealEnabled = false;
  private tutorialMode = false;
  private tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupStartChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupEndChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupType: PickupType | -1 = -1;
  private decorationDensityScale = 1;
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

    Chunk.setDecorationDensityScale(this.decorationDensityScale);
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

  notifyGroundedTileContact(worldZ: number, surface: Surface, lateralOffset: number): void {
    const chunk = this.getChunkAt(worldZ);
    if (!chunk || !chunk.data) return;

    const halfWidth = CONFIG.TUNNEL_HALF_WIDTH;
    if (lateralOffset < -halfWidth || lateralOffset > halfWidth) return;

    const lateralNorm = (lateralOffset + halfWidth) / (halfWidth * 2);
    const lateralIdx = Math.max(0, Math.min(N - 1, Math.floor(lateralNorm * N)));
    const tile = chunk.data.surfaces[surface]?.[lateralIdx];
    if (!tile || !tile.hasTile) return;
    if (tile.obstacleType !== ObstacleType.SAND_COLLAPSE) return;

    chunk.armSandTile(surface, lateralIdx);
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
    this.largeGapNextChunk = false;
    this.largeGapCooldownChunks = 0;
    this.resetPickupHistory();
    this.spawnInitialChunks();
  }

  get activeChunkCount(): number {
    return this.active.length;
  }

  hasInitialChunksReady(): boolean {
    return this.active.length >= this.getTargetChunksAhead() + 1;
  }

  isGrassDecorReady(): boolean {
    return Chunk.isGrassDecorAssetReady();
  }

  setDecorationDensityScale(scale: number): void {
    const clamped = Math.max(0, Math.min(1, scale));
    if (Math.abs(clamped - this.decorationDensityScale) < 0.0001) return;

    this.decorationDensityScale = clamped;
    Chunk.setDecorationDensityScale(clamped);
    for (const chunk of this.active) {
      chunk.refreshDecorationDensity();
    }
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

    if (this.largeGapCooldownChunks > 0) {
      this.largeGapCooldownChunks--;
    }

    if (this.largeGapNextChunk) {
      this.largeGapNextChunk = false;
      this.largeGapCooldownChunks = this.randomInt(
        CONFIG.DIFFICULTY.LARGE_GAP_COOLDOWN_CHUNKS_MIN,
        CONFIG.DIFFICULTY.LARGE_GAP_COOLDOWN_CHUNKS_MAX,
        rng,
      );
      const eventChunk = this.generateLargeGapChunkData(index, difficulty, rng);
      this.updateFloorSupportStreak(eventChunk.surfaces);
      return eventChunk;
    }

    if (this.shouldScheduleLargeGapEvent(difficulty, rng)) {
      this.largeGapNextChunk = true;
      const prepChunk = this.generatePrepChunkData(index, difficulty, rng);
      this.updateFloorSupportStreak(prepChunk.surfaces);
      return prepChunk;
    }

    const surfaces = this.createSolidSurfaces();
    const pressure = this.computeGenerationPressure(difficulty);
    const mustSupportFloor = this.lowFloorSupportStreak >= CONFIG.GENERATION.MAX_CONSECUTIVE_LOW_FLOOR_SUPPORT;
    const layoutKind = this.chooseLayoutKind(pressure, difficulty.elapsedSeconds, rng, mustSupportFloor);

    let primarySurface: Surface = Surface.FLOOR;
    let layoutForcedShift: Surface | -1 = -1;
    if (layoutKind === 'single') {
      const result = this.applySingleRouteLayout(surfaces, difficulty, rng, mustSupportFloor);
      primarySurface = result.primary;
      layoutForcedShift = result.forceShift;
    } else if (layoutKind === 'dual') {
      const result = this.applyDualRouteLayout(surfaces, difficulty, rng, mustSupportFloor);
      primarySurface = result.primary;
      layoutForcedShift = result.forceShift;
    } else {
      this.applyBreatherGaps(surfaces, difficulty, rng);
      primarySurface = this.pickPrimarySurface(rng, mustSupportFloor);
    }

    const depletion = this.applySurfaceDepletion(surfaces, difficulty, rng, primarySurface);

    const comfort = this.enforceComfortRoutes(
      surfaces,
      difficulty,
      rng,
      layoutForcedShift !== -1 ? layoutForcedShift : null,
    );
    const obstaclePlan: DepletionPlan = {
      mode: depletion.mode,
      emptied: this.getAllSurfaces().filter((surface) => !comfort.walkable.includes(surface)),
      survivors: [...comfort.walkable],
      forcedShift: layoutForcedShift !== -1 ? layoutForcedShift : comfort.primary,
    };

    this.applyObstacleLayout(surfaces, difficulty, rng, obstaclePlan);
    if (difficulty.elapsedSeconds < CONFIG.GENERATION.COMFORT_PRIMARY_OBSTACLE_CLEAR_SECONDS) {
      this.clearObstaclesOnSurface(surfaces, comfort.primary);
    }
    this.tuneComfortRouteObstacles(surfaces, comfort.walkable, comfort.primary, difficulty, rng);
    this.ensureAtLeastOneGap(surfaces, rng);
    this.placeGapCollapseTiles(surfaces, rng);
    this.applyPickupLayout(index, surfaces, difficulty, rng, comfort.walkable);
    this.sanitizeTileOccupancy(surfaces);

    this.lastPrimarySurface = primarySurface;
    this.lastLayoutKind = layoutKind;

    const patternHint = this.library.getPattern(difficulty.level, rng());
    const chunkData: ChunkData = {
      index,
      pattern: `${layoutKind.toUpperCase()}_${depletion.mode.toUpperCase()}_COMFORT_${patternHint.name}`,
      forceShiftToSurface: obstaclePlan.forcedShift,
      surfaces,
    };
    this.updateFloorSupportStreak(chunkData.surfaces);
    return chunkData;
  }

  private generatePrepChunkData(
    index: number,
    difficulty: DifficultyParams,
    rng: () => number,
  ): ChunkData {
    const D = CONFIG.DIFFICULTY;
    const pressure = this.computeGenerationPressure(difficulty);
    const surfaces = this.createSolidSurfaces();
    const primary = this.pickPrimarySurface(rng, false);
    const supportA = shiftSurface(primary, rng() < 0.5 ? 1 : -1);
    const supportB = shiftSurface(primary, supportA === shiftSurface(primary, 1) ? -1 : 1);
    const walkable: Surface[] = [primary, supportA, supportB];

    this.setSurfaceWalkable(
      surfaces[primary],
      lerp(D.PREP_PRIMARY_GAP_MIN, D.PREP_PRIMARY_GAP_MAX, pressure),
      4,
      rng,
    );
    this.setSurfaceWalkable(
      surfaces[supportA],
      lerp(D.PREP_SUPPORT_GAP_MIN, D.PREP_SUPPORT_GAP_MAX, pressure),
      3,
      rng,
    );
    this.setSurfaceWalkable(
      surfaces[supportB],
      lerp(D.PREP_SUPPORT_GAP_MIN, D.PREP_SUPPORT_GAP_MAX, pressure),
      2,
      rng,
    );

    const offRouteGap = lerp(D.PREP_OFF_ROUTE_GAP_MIN, D.PREP_OFF_ROUTE_GAP_MAX, pressure);
    for (const surface of this.getAllSurfaces()) {
      if (walkable.includes(surface)) continue;
      this.applyAggressiveGaps(surfaces[surface], offRouteGap, rng);
    }

    this.ensureAtLeastOneGap(surfaces, rng);
    this.placeGapCollapseTiles(surfaces, rng);
    this.applyPickupLayout(index, surfaces, difficulty, rng, walkable);
    this.sanitizeTileOccupancy(surfaces);
    this.lastPrimarySurface = primary;
    this.lastLayoutKind = 'breather';

    return {
      index,
      pattern: 'PREP_DENSE_FOR_LARGE_GAP',
      forceShiftToSurface: primary,
      surfaces,
    };
  }

  private generateLargeGapChunkData(
    index: number,
    difficulty: DifficultyParams,
    rng: () => number,
  ): ChunkData {
    const D = CONFIG.DIFFICULTY;
    const pressure = this.computeGenerationPressure(difficulty);
    const surfaces = this.createSolidSurfaces();
    const primary = this.pickShiftedSurface(this.comfortPrimarySurface, rng);
    const support = shiftSurface(primary, rng() < 0.5 ? 1 : -1);
    const escapeSurface = shiftSurface(primary, support === shiftSurface(primary, 1) ? -1 : 1);
    const walkable: Surface[] = [primary, support];

    for (const surface of this.getAllSurfaces()) {
      this.fillSurfaceAsGaps(surfaces[surface]);
    }

    this.setSurfaceWalkable(
      surfaces[primary],
      lerp(D.LARGE_GAP_PRIMARY_MIN, D.LARGE_GAP_PRIMARY_MAX, pressure),
      3,
      rng,
    );
    this.setSurfaceWalkable(
      surfaces[support],
      lerp(D.LARGE_GAP_SUPPORT_MIN, D.LARGE_GAP_SUPPORT_MAX, pressure),
      2,
      rng,
    );

    const escapeChance = lerp(
      D.LARGE_GAP_ESCAPE_SURFACE_CHANCE_MIN,
      D.LARGE_GAP_ESCAPE_SURFACE_CHANCE_MAX,
      pressure,
    );
    if (rng() < escapeChance) {
      this.ensureSolidCount(surfaces[escapeSurface], 1, rng);
      walkable.push(escapeSurface);
    }

    const obstaclePlan: DepletionPlan = {
      mode: 'multi_empty',
      emptied: this.getAllSurfaces().filter((surface) => !walkable.includes(surface)),
      survivors: [...walkable],
      forcedShift: primary,
    };

    this.applyObstacleLayout(surfaces, difficulty, rng, obstaclePlan);
    this.clearObstaclesOnSurface(surfaces, primary);
    if (walkable.length > 2) {
      this.clearObstaclesOnSurface(surfaces, walkable[2]);
    }
    this.ensureAtLeastOneGap(surfaces, rng);
    this.placeGapCollapseTiles(surfaces, rng);
    this.applyPickupLayout(index, surfaces, difficulty, rng, walkable);
    this.sanitizeTileOccupancy(surfaces);

    this.comfortPrimarySurface = primary;
    this.comfortPrimaryStreak = 1;
    this.lastPrimarySurface = primary;
    this.lastLayoutKind = 'single';

    return {
      index,
      pattern: 'LARGE_SURFACE_GAP_EVENT',
      forceShiftToSurface: primary,
      surfaces,
    };
  }

  private shouldScheduleLargeGapEvent(difficulty: DifficultyParams, rng: () => number): boolean {
    if (this.largeGapCooldownChunks > 0) return false;
    if (difficulty.elapsedSeconds < CONFIG.DIFFICULTY.LARGE_GAP_UNLOCK_SECONDS) return false;

    const postSeconds = Math.max(0, difficulty.elapsedSeconds - CONFIG.DIFFICULTY.RAMP_DURATION);
    const chance = Math.min(
      CONFIG.DIFFICULTY.LARGE_GAP_EVENT_CHANCE_CAP,
      CONFIG.DIFFICULTY.LARGE_GAP_EVENT_CHANCE_BASE +
      postSeconds * CONFIG.DIFFICULTY.LARGE_GAP_EVENT_CHANCE_PER_SECOND,
    );
    return rng() < chance;
  }

  private updateFloorSupportStreak(surfaces: TileData[][]): void {
    const floorSolidCount = this.countSolid(surfaces[Surface.FLOOR]);
    if (floorSolidCount <= 1) {
      this.lowFloorSupportStreak++;
      return;
    }
    this.lowFloorSupportStreak = 0;
  }

  private generateTutorialChunkData(index: number): ChunkData {
    const surfaces = this.createSolidSurfaces();
    const center = Math.floor(N / 2);
    const obstacleGapChunks = Math.max(1, Math.floor(CONFIG.TUTORIAL.OBSTACLE_SEQUENCE_CHUNK_GAP));

    const start = this.tutorialObstacleStartChunk;
    if (Number.isFinite(start)) {
      const relative = index - start;
      let obstacleType: ObstacleType | -1 = -1;
      if (relative >= 0 && relative <= obstacleGapChunks * (ChunkManager.TUTORIAL_OBSTACLE_COUNT - 1)) {
        if (relative === 0) {
          obstacleType = ObstacleType.MUSHROOM;
        } else if (relative === obstacleGapChunks) {
          obstacleType = ObstacleType.TREE;
        } else if (relative === obstacleGapChunks * 2) {
          obstacleType = ObstacleType.THORN_BALL_RAIL;
        } else if (relative === obstacleGapChunks * 3) {
          obstacleType = ObstacleType.SAND_COLLAPSE;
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
      const tutorialPickupSurface = Surface.FLOOR;
      const tile = surfaces[tutorialPickupSurface][center];
      tile.obstacleType = -1;
      tile.pickupType = this.tutorialPickupType;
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
    preferredPrimary: Surface | null = null,
  ): ComfortRoutePlan {
    const G = CONFIG.GENERATION;
    const pressure = this.computeGenerationPressure(difficulty);
    const hardenElapsed = Math.max(0, difficulty.elapsedSeconds - G.COMFORT_HARDEN_SECONDS);
    const lateHardening = clamp01(hardenElapsed / Math.max(1, G.COMFORT_LATE_RAMP_SECONDS));
    const comfortPressure = Math.max(pressure, lateHardening);
    const shiftChance = lerp(G.COMFORT_SHIFT_CHANCE_MIN, G.COMFORT_SHIFT_CHANCE_MAX, pressure);
    const mustShift = this.comfortPrimaryStreak >= G.COMFORT_MAX_PRIMARY_STREAK;
    let primary = preferredPrimary ?? this.comfortPrimarySurface;

    if (preferredPrimary !== null) {
      this.comfortPrimaryStreak = 1;
    } else if (mustShift || rng() < shiftChance) {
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
      pressure,
    );

    const walkable: Surface[] = [primary, supportA];
    if (rng() < secondSupportChance) {
      walkable.push(supportB);
    }

    const primaryGapMin = lerp(G.COMFORT_PRIMARY_GAP_MIN, G.COMFORT_PRIMARY_GAP_LATE_MIN, lateHardening);
    const primaryGapMax = lerp(G.COMFORT_PRIMARY_GAP_MAX, G.COMFORT_PRIMARY_GAP_LATE_MAX, lateHardening);
    const primaryMinSolid = Math.max(
      1,
      Math.round(lerp(G.COMFORT_PRIMARY_MIN_SOLID, G.COMFORT_PRIMARY_MIN_SOLID_LATE, lateHardening)),
    );
    const primaryGapChance = lerp(primaryGapMin, primaryGapMax, comfortPressure);
    this.setSurfaceWalkable(surfaces[primary], primaryGapChance, primaryMinSolid, rng);

    for (const support of walkable) {
      if (support === primary) continue;
      const supportGapMin = lerp(G.COMFORT_SUPPORT_GAP_MIN, G.COMFORT_SUPPORT_GAP_LATE_MIN, lateHardening);
      const supportGapMax = lerp(G.COMFORT_SUPPORT_GAP_MAX, G.COMFORT_SUPPORT_GAP_LATE_MAX, lateHardening);
      const supportMinSolid = Math.max(
        1,
        Math.round(lerp(G.COMFORT_SUPPORT_MIN_SOLID, G.COMFORT_SUPPORT_MIN_SOLID_LATE, lateHardening)),
      );
      const supportGapChance = lerp(supportGapMin, supportGapMax, comfortPressure);
      this.setSurfaceWalkable(surfaces[support], supportGapChance, supportMinSolid, rng);
    }

    const offRouteGapMin = lerp(G.COMFORT_OFF_ROUTE_GAP_MIN, G.COMFORT_OFF_ROUTE_GAP_LATE_MIN, lateHardening);
    const offRouteGapMax = lerp(G.COMFORT_OFF_ROUTE_GAP_MAX, G.COMFORT_OFF_ROUTE_GAP_LATE_MAX, lateHardening);
    const offRouteGapChance = lerp(offRouteGapMin, offRouteGapMax, comfortPressure);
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
    const clampedChance = clamp01(gapChance);
    for (const tile of surface) {
      if (tile.hasTile && rng() < clampedChance) {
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

  private chooseLayoutKind(
    level: number,
    elapsedSeconds: number,
    rng: () => number,
    mustSupportFloor: boolean,
  ): LayoutKind {
    const G = CONFIG.GENERATION;
    const breatherDisabled = elapsedSeconds >= G.BREATHER_DISABLE_SECONDS;

    if (breatherDisabled) {
      if (mustSupportFloor) return 'dual';
      const wSingle = lerp(G.SINGLE_ROUTE_WEIGHT_MIN, G.SINGLE_ROUTE_WEIGHT_MAX, level);
      const wDual = lerp(G.DUAL_ROUTE_WEIGHT_MIN, G.DUAL_ROUTE_WEIGHT_MAX, level);
      const total = Math.max(0.0001, wSingle + wDual);
      return rng() < (wSingle / total) ? 'single' : 'dual';
    }

    if (mustSupportFloor) {
      return rng() < 0.65 ? 'dual' : 'breather';
    }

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
    const pressure = this.computeGenerationPressure(difficulty);
    const gapPressure = this.computeGapPressure(difficulty);
    const primary = this.pickPrimarySurface(rng, mustSupportFloor);
    const secondary = shiftSurface(primary, rng() < 0.5 ? 1 : -1);

    for (let s = 0; s < 4; s++) {
      this.fillSurfaceAsGaps(surfaces[s]);
    }

    for (const tile of surfaces[primary]) {
      tile.hasTile = true;
      tile.obstacleType = -1;
    }

    const routeGapChance = lerp(
      G.SINGLE_ROUTE_GAP_MIN,
      G.SINGLE_ROUTE_GAP_MAX,
      Math.max(pressure * 0.85, gapPressure),
    );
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
    const pressure = this.computeGenerationPressure(difficulty);
    const gapPressure = this.computeGapPressure(difficulty);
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

    const dualGapChance = lerp(
      G.DUAL_ROUTE_GAP_MIN,
      G.DUAL_ROUTE_GAP_MAX,
      Math.max(pressure * 0.9, gapPressure),
    );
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
    const pressure = this.computeGenerationPressure(difficulty);
    const gapPressure = this.computeGapPressure(difficulty);
    const gapChance = lerp(
      G.BREATHER_GAP_MIN,
      G.BREATHER_GAP_MAX,
      Math.max(pressure * 0.7, gapPressure),
    );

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
    const level = this.computeGenerationPressure(difficulty);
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
    const D = CONFIG.DIFFICULTY;
    const pressure = this.computeGenerationPressure(difficulty);
    const canSpawnAdvancedObstacles =
      difficulty.elapsedSeconds >= Math.max(G.OBSTACLE_GRACE_SECONDS, D.OBSTACLE_INTRO_GRACE_SECONDS);
    const baseSpawnChance = lerp(G.MUSHROOM_CHANCE_MIN, G.MUSHROOM_CHANCE_MAX, pressure);
    const spawnChance = clamp01(Math.max(difficulty.obstacleChance, baseSpawnChance));

    const configuredMaxPerSurface = this.randomInt(
      G.MAX_OBSTACLES_PER_SURFACE_MIN,
      G.MAX_OBSTACLES_PER_SURFACE_MAX,
      rng,
    );
    const dynamicMaxPerSurface = this.computeSpeedScaledObstacleCap(difficulty);
    const maxPerSurface = Math.min(configuredMaxPerSurface, dynamicMaxPerSurface);
    const minObstacleGapTiles = Math.max(0, Math.floor(G.OBSTACLE_MIN_TILE_GAP));

    const survivorKeep = lerp(
      G.SURVIVOR_OBSTACLE_KEEP_RATIO_MIN,
      G.SURVIVOR_OBSTACLE_KEEP_RATIO_MAX,
      pressure,
    );

    let treeBlend = clamp01(
      (difficulty.elapsedSeconds - D.TREE_UNLOCK_SECONDS) / Math.max(1, D.TREE_BLEND_SECONDS),
    );
    let thornBlend = clamp01(
      (difficulty.elapsedSeconds - D.THORN_UNLOCK_SECONDS) / Math.max(1, D.THORN_BLEND_SECONDS),
    );
    if (!canSpawnAdvancedObstacles) {
      treeBlend = 0;
      thornBlend = 0;
    }
    const thornShare = clamp01(D.THORN_PICK_CHANCE_MAX * thornBlend);
    const treeShare = clamp01(
      D.TREE_PICK_CHANCE_MAX * treeBlend * (1 - thornBlend * D.THORN_TREE_SUPPRESSION),
    );
    const treeThreshold = Math.min(1, thornShare + treeShare);

    for (let s = 0; s < 4; s++) {
      const surface = surfaces[s];
      let placedOnSurface = 0;

      const isEmptiedSurface = depletion.emptied.includes(s as Surface);
      if (isEmptiedSurface) continue;

      for (let i = 0; i < surface.length; i++) {
        const tile = surface[i];
        if (!tile.hasTile || tile.obstacleType >= 0) continue;
        if (placedOnSurface >= maxPerSurface) break;
        if (!this.hasObstacleGapAround(surface, i, minObstacleGapTiles)) continue;

        if (rng() > spawnChance) continue;

        const typeRoll = rng();
        if (thornShare > 0 && typeRoll < thornShare) {
          this.ensureThornSupportTiles(surface, i);
          tile.obstacleType = ObstacleType.THORN_BALL_RAIL;
        } else if (treeShare > 0 && typeRoll < treeThreshold) {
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

  private ensureThornSupportTiles(surface: TileData[], centerIndex: number): void {
    const minTiles = Math.max(1, Math.min(CONFIG.THORN_MIN_LENGTH_TILES, surface.length));
    let start = centerIndex - Math.floor((minTiles - 1) * 0.5);
    let end = start + minTiles - 1;

    if (start < 0) {
      end = Math.min(surface.length - 1, end - start);
      start = 0;
    }
    if (end >= surface.length) {
      const overflow = end - (surface.length - 1);
      start = Math.max(0, start - overflow);
      end = surface.length - 1;
    }

    for (let i = start; i <= end; i++) {
      const tile = surface[i];
      tile.hasTile = true;
      if (i !== centerIndex) {
        tile.obstacleType = -1;
      }
      tile.pickupType = -1;
    }
  }

  private hasObstacleGapAround(surface: TileData[], tileIndex: number, gapTiles: number): boolean {
    if (gapTiles <= 0) return true;
    const start = Math.max(0, tileIndex - gapTiles);
    const end = Math.min(surface.length - 1, tileIndex + gapTiles);
    for (let i = start; i <= end; i++) {
      if (i === tileIndex) continue;
      if (surface[i].obstacleType >= 0) return false;
    }
    return true;
  }

  private applyPickupLayout(
    chunkIndex: number,
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    difficulty: DifficultyParams,
    rng: () => number,
    walkableSurfaces: Surface[],
  ): void {
    if (!CONFIG.PICKUPS.ENABLED) return;

    const blockedByThorn = this.computeThornBlockedSurfaces(surfaces);
    const minGapFromObstacle = Math.max(0, Math.floor(CONFIG.PICKUPS.MIN_TILE_GAP_FROM_OBSTACLE));
    const minGapBetweenPickups = Math.max(0, Math.floor(CONFIG.PICKUPS.MIN_TILE_GAP_BETWEEN_PICKUPS));
    const chance = lerp(
      CONFIG.PICKUPS.BASE_SPAWN_CHANCE_MIN,
      CONFIG.PICKUPS.BASE_SPAWN_CHANCE_MAX,
      this.computeGenerationPressure(difficulty),
    );
    const maxPerChunk = CONFIG.PICKUPS.MAX_PER_CHUNK;
    const usedTypesInChunk = new Set<PickupType>();
    let placed = 0;

    for (const surface of walkableSurfaces) {
      if (blockedByThorn[surface]) continue;
      const row = surfaces[surface];
      for (let i = 0; i < row.length; i++) {
        if (placed >= maxPerChunk) return;

        const tile = row[i];
        if (!tile.hasTile) continue;
        if (tile.obstacleType >= 0 && tile.obstacleType !== ObstacleType.SAND_COLLAPSE) continue;
        if (tile.pickupType >= 0) continue;
        if (!this.canPlacePickupOnTile(
          surfaces,
          surface,
          i,
          minGapFromObstacle,
          minGapBetweenPickups,
          blockedByThorn,
        )) {
          continue;
        }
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

  private computeThornBlockedSurfaces(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
  ): [boolean, boolean, boolean, boolean] {
    return [
      this.surfaceHasThorn(surfaces[Surface.FLOOR]),
      this.surfaceHasThorn(surfaces[Surface.RIGHT]),
      this.surfaceHasThorn(surfaces[Surface.CEILING]),
      this.surfaceHasThorn(surfaces[Surface.LEFT]),
    ];
  }

  private surfaceHasThorn(surface: TileData[]): boolean {
    for (const tile of surface) {
      if (tile.obstacleType === ObstacleType.THORN_BALL_RAIL) {
        return true;
      }
    }
    return false;
  }

  private canPlacePickupOnTile(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    surface: Surface,
    tileIndex: number,
    obstacleGapTiles: number,
    pickupGapTiles: number,
    blockedByThorn: [boolean, boolean, boolean, boolean],
  ): boolean {
    if (blockedByThorn[surface]) return false;
    const row = surfaces[surface];

    const obstacleStart = Math.max(0, tileIndex - obstacleGapTiles);
    const obstacleEnd = Math.min(row.length - 1, tileIndex + obstacleGapTiles);
    for (let i = obstacleStart; i <= obstacleEnd; i++) {
      if (row[i].obstacleType >= 0 && row[i].obstacleType !== ObstacleType.SAND_COLLAPSE) return false;
    }

    const pickupStart = Math.max(0, tileIndex - pickupGapTiles);
    const pickupEnd = Math.min(row.length - 1, tileIndex + pickupGapTiles);
    for (let i = pickupStart; i <= pickupEnd; i++) {
      if (row[i].pickupType >= 0) return false;
    }

    return true;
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
        if (tile.obstacleType >= 0 && tile.obstacleType !== ObstacleType.SAND_COLLAPSE) {
          tile.pickupType = -1;
        }
      }
    }
  }

  private computeSpeedScaledObstacleCap(difficulty: DifficultyParams): number {
    const G = CONFIG.GENERATION;
    const speedOverMin = Math.max(0, difficulty.speed - CONFIG.DIFFICULTY.SPEED_MIN);
    const tier = Math.floor(speedOverMin / Math.max(0.001, G.OBSTACLE_SPEED_STEP));
    const scaledCap = 1 + tier;
    return Math.max(1, Math.min(G.MAX_OBSTACLES_PER_SURFACE_HARD_CAP, scaledCap));
  }

  private tuneComfortRouteObstacles(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    walkableSurfaces: Surface[],
    primarySurface: Surface,
    difficulty: DifficultyParams,
    rng: () => number,
  ): void {
    const G = CONFIG.GENERATION;
    const hardenComfort = difficulty.elapsedSeconds >= G.COMFORT_HARDEN_SECONDS;
    const speedScaledCap = this.computeSpeedScaledObstacleCap(difficulty);
    const comfortObstacleCap = hardenComfort
      ? Math.max(1, Math.min(G.COMFORT_OBSTACLE_CAP_MAX, speedScaledCap - G.COMFORT_OBSTACLE_CAP_OFFSET))
      : 0;

    for (const surface of walkableSurfaces) {
      const row = surfaces[surface];
      const obstacleIndices: number[] = [];
      for (let i = 0; i < row.length; i++) {
        if (!row[i].hasTile) continue;
        if (row[i].obstacleType >= 0) {
          obstacleIndices.push(i);
        }
      }

      while (obstacleIndices.length > comfortObstacleCap) {
        const pick = this.randomInt(0, obstacleIndices.length - 1, rng);
        const tileIndex = obstacleIndices.splice(pick, 1)[0];
        row[tileIndex].obstacleType = -1;
      }

      let safeSolidCount = 0;
      const unsafeSolidIndices: number[] = [];
      for (let i = 0; i < row.length; i++) {
        if (!row[i].hasTile) continue;
        if (row[i].obstacleType < 0) {
          safeSolidCount++;
        } else {
          unsafeSolidIndices.push(i);
        }
      }

      const requiredSafeTiles = surface === primarySurface && hardenComfort
        ? G.COMFORT_ROUTE_SAFE_TILE_PRIMARY_LATE
        : G.COMFORT_ROUTE_SAFE_TILE_MIN;

      while (safeSolidCount < requiredSafeTiles && unsafeSolidIndices.length > 0) {
        const pick = this.randomInt(0, unsafeSolidIndices.length - 1, rng);
        const tileIndex = unsafeSolidIndices.splice(pick, 1)[0];
        row[tileIndex].obstacleType = -1;
        safeSolidCount++;
      }
    }
  }

  private placeGapCollapseTiles(
    surfaces: [TileData[], TileData[], TileData[], TileData[]],
    rng: () => number,
  ): void {
    const spawnChance = clamp01(CONFIG.GENERATION.GAP_COLLAPSE_TILE_CHANCE);
    if (spawnChance <= 0) return;

    const gapCandidates: Array<{ surface: Surface; tileIndex: number }> = [];
    for (let s = 0; s < 4; s++) {
      for (let i = 0; i < N; i++) {
        if (surfaces[s][i].hasTile) continue;
        gapCandidates.push({ surface: s as Surface, tileIndex: i });
      }
    }
    if (gapCandidates.length === 0) return;

    // Shuffle to avoid directional bias from traversal order.
    for (let i = gapCandidates.length - 1; i > 0; i--) {
      const swapIndex = this.randomInt(0, i, rng);
      const tmp = gapCandidates[i];
      gapCandidates[i] = gapCandidates[swapIndex];
      gapCandidates[swapIndex] = tmp;
    }

    let remainingGaps = gapCandidates.length;
    for (const candidate of gapCandidates) {
      // Keep at least one true gap in the chunk.
      if (remainingGaps <= 1) break;
      if (rng() > spawnChance) continue;

      const tile = surfaces[candidate.surface][candidate.tileIndex];
      if (tile.hasTile) continue;
      tile.hasTile = true;
      tile.obstacleType = ObstacleType.SAND_COLLAPSE;
      tile.pickupType = -1;
      remainingGaps--;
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
    const clampedChance = clamp01(chance);
    for (const tile of surface) {
      if (!tile.hasTile) continue;
      if (rng() < clampedChance) {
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

  private normalizeDifficultyValue(value: number, minValue: number, maxValue: number): number {
    const span = Math.max(0.0001, maxValue - minValue);
    return clamp01((value - minValue) / span);
  }

  private computeGapPressure(difficulty: DifficultyParams): number {
    return this.normalizeDifficultyValue(
      difficulty.gapChance,
      CONFIG.DIFFICULTY.GAP_CHANCE_MIN,
      CONFIG.DIFFICULTY.GAP_CHANCE_MAX,
    );
  }

  private computeObstaclePressure(difficulty: DifficultyParams): number {
    return this.normalizeDifficultyValue(
      difficulty.obstacleChance,
      CONFIG.DIFFICULTY.OBS_CHANCE_MIN,
      CONFIG.DIFFICULTY.OBS_CHANCE_MAX,
    );
  }

  private computeShiftPressure(difficulty: DifficultyParams): number {
    return this.normalizeDifficultyValue(
      difficulty.forcedShiftRate,
      CONFIG.DIFFICULTY.SHIFT_RATE_MIN,
      CONFIG.DIFFICULTY.SHIFT_RATE_MAX,
    );
  }

  private computeGenerationPressure(difficulty: DifficultyParams): number {
    const gap = this.computeGapPressure(difficulty);
    const obstacle = this.computeObstaclePressure(difficulty);
    const shift = this.computeShiftPressure(difficulty);
    const postSeconds = Math.max(0, difficulty.elapsedSeconds - CONFIG.DIFFICULTY.RAMP_DURATION);
    const postBoost = clamp01(postSeconds / 300);
    return clamp01(gap * 0.45 + obstacle * 0.35 + shift * 0.2 + postBoost * 0.12);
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
