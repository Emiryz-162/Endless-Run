import * as THREE from 'three';
import { ObjectPool } from '../core/ObjectPool';
import { Chunk } from './Chunk';
import { PatternLibrary } from './PatternLibrary';
import { ChunkData, DifficultyParams, ObstacleType, Surface, TileData } from '../types';
import { CONFIG } from '../config';

const N = CONFIG.TILES_PER_CHUNK;

function seededRandom(seed: number): () => number {
  let s = seed ^ 0xdeadbeef;
  return () => {
    s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
    s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
    s ^= s >>> 16;
    return (s >>> 0) / 0xffffffff;
  };
}

export class ChunkManager {
  private readonly pool: ObjectPool<Chunk>;
  private readonly active: Chunk[] = [];
  private nextIndex = 0;
  private elapsedTime = 0;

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
      chunk.updateObstacles(this.elapsedTime);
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

  reset(): void {
    for (const chunk of this.active) {
      chunk.deactivate(this.scene);
    }
    this.active.length = 0;
    this.pool.releaseAll();
    this.nextIndex = 0;
    this.elapsedTime = 0;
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
      gapChance: 0,
      forcedShiftRate: 0,
      level: 0,
    };

    for (let i = 0; i < CONFIG.CHUNKS_AHEAD + 1; i++) {
      this.spawnChunk(startParams);
    }
  }

  private spawnAhead(playerZ: number, difficulty: DifficultyParams): void {
    const lastChunk = this.active[this.active.length - 1];
    const frontZ = lastChunk ? lastChunk.worldZ - CONFIG.CHUNK_LENGTH : 0;
    const targetFrontZ = playerZ - CONFIG.CHUNKS_AHEAD * CONFIG.CHUNK_LENGTH;

    if (frontZ > targetFrontZ) {
      this.spawnChunk(difficulty);
    }
  }

  private spawnChunk(difficulty: DifficultyParams): void {
    const chunk = this.pool.acquire();
    if (!chunk) {
      console.warn('[ChunkManager] Pool exhausted, skipping chunk spawn.');
      return;
    }

    const worldZ =
      this.nextIndex === 0
        ? 0
        : (this.active[this.active.length - 1]?.worldZ ?? 0) - CONFIG.CHUNK_LENGTH;

    const data = this.generateChunkData(this.nextIndex, difficulty);
    chunk.activate(data, worldZ, this.scene);
    chunk.updateObstacles(this.elapsedTime);
    this.active.push(chunk);
    this.nextIndex++;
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
    const rng = seededRandom(index);

    if (index < 2) {
      const solidRow = (): TileData[] =>
        Array.from({ length: N }, () => ({ hasTile: true, obstacleType: -1 }));
      return {
        index,
        pattern: 'SAFE_START',
        forceShiftToSurface: -1,
        surfaces: [solidRow(), solidRow(), solidRow(), solidRow()],
      };
    }

    const pattern = this.library.getPattern(difficulty.level, rng());

    const surfaces = pattern.surfaces.map((surfaceTiles) =>
      surfaceTiles.map((tile): TileData => {
        if (!tile.hasTile) return { hasTile: false, obstacleType: -1 };

        if (rng() < difficulty.gapChance * 0.22) {
          return { hasTile: false, obstacleType: -1 };
        }

        if (!CONFIG.ENABLE_OBSTACLES) {
          return { hasTile: true, obstacleType: -1 };
        }

        let obstacleType = tile.obstacleType;

        if (obstacleType < 0 && rng() < difficulty.obstacleChance * 0.42) {
          const thornChance = difficulty.level >= 0.45 ? 0.35 : 0.12;
          obstacleType = rng() < thornChance ? ObstacleType.THORN_BALL_RAIL : ObstacleType.MUSHROOM;
        }

        return { hasTile: true, obstacleType };
      }),
    ) as [TileData[], TileData[], TileData[], TileData[]];

    return {
      index,
      pattern: pattern.name,
      forceShiftToSurface: pattern.forceShift,
      surfaces,
    };
  }
}
