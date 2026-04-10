import * as THREE from 'three';
import { ObjectPool } from '../core/ObjectPool';
import { Chunk } from './Chunk';
import { PatternLibrary } from './PatternLibrary';
import { ChunkData, DifficultyParams, Surface, TileData } from '../types';
import { CONFIG } from '../config';

const N = CONFIG.TILES_PER_CHUNK;

// Simple seeded pseudo-random — deterministic per chunk index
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
  private nextIndex: number = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly library: PatternLibrary,
  ) {
    const assets = Chunk.createSharedAssets();

    this.pool = new ObjectPool<Chunk>(
      () => new Chunk(
        assets.tileGeo, assets.tileMats,
        assets.obstacleGeo, assets.obstacleMat,
        assets.backdropGeo, assets.backdropMats,
      ),
      (chunk) => { void chunk; /* reset handled in deactivate() */ },
      CONFIG.CHUNK_POOL_SIZE,
    );

    // Spawn initial chunks so the player starts with a full track
    this.spawnInitialChunks();
  }

  update(playerZ: number, difficulty: DifficultyParams): void {
    this.spawnAhead(playerZ, difficulty);
    this.despawnBehind(playerZ);
  }

  // Called by CollisionSystem — finds the chunk containing world Z
  getChunkAt(worldZ: number): Chunk | null {
    for (const chunk of this.active) {
      const start = chunk.worldZ;
      const end   = chunk.worldZ - CONFIG.CHUNK_LENGTH;
      if (worldZ <= start && worldZ >= end) {
        return chunk;
      }
    }
    return null;
  }

  // Returns tile data for a given world position
  getTileAt(worldZ: number, surface: Surface, lateralOffset: number): TileData | null {
    const chunk = this.getChunkAt(worldZ);
    if (!chunk || !chunk.data) return null;

    const localZ  = chunk.worldZ - worldZ;            // 0..CHUNK_LENGTH
    const tileIdx = Math.floor((localZ / CONFIG.CHUNK_LENGTH) * N);
    const W = CONFIG.TUNNEL_HALF_WIDTH;
    const lateralNorm = (lateralOffset + W) / (W * 2);  // 0..1
    const lateralIdx  = Math.max(0, Math.min(N - 1, Math.floor(lateralNorm * N)));

    // PatternLibrary uses tile index directly along the surface's lateral axis
    const surfaceData = chunk.data.surfaces[surface];
    void tileIdx;  // tileIdx computed for future Z-based lookup; currently using lateralIdx
    if (!surfaceData) return null;

    // Map lateralIdx to tile — PatternLibrary fills tiles left-to-right
    return surfaceData[lateralIdx] ?? null;
  }

  reset(): void {
    // Deactivate all active chunks and return to pool
    for (const chunk of this.active) {
      chunk.deactivate(this.scene);
    }
    this.active.length = 0;
    this.pool.releaseAll();
    this.nextIndex = 0;
    this.spawnInitialChunks();
  }

  get activeChunkCount(): number { return this.active.length; }

  // ─── Private ──────────────────────────────────────────────────────────────

  private spawnInitialChunks(): void {
    // Spawn a few guaranteed-safe chunks at the start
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
    // Front of last active chunk
    const frontZ = this.active.length > 0
      ? this.active[this.active.length - 1].worldZ - CONFIG.CHUNK_LENGTH
      : 0;

    const targetFrontZ = playerZ - CONFIG.CHUNKS_AHEAD * CONFIG.CHUNK_LENGTH;

    while (frontZ > targetFrontZ) {
      this.spawnChunk(difficulty);
      // Update frontZ reference after spawn — next iteration checks again
      if (this.active.length === 0) break;
      const last = this.active[this.active.length - 1];
      if (last.worldZ - CONFIG.CHUNK_LENGTH > frontZ) break; // safety guard
      break; // only spawn one per frame to spread load
    }
  }

  private spawnChunk(difficulty: DifficultyParams): void {
    const chunk = this.pool.acquire();
    if (!chunk) {
      console.warn('[ChunkManager] Pool exhausted — skipping spawn');
      return;
    }

    const worldZ = this.nextIndex === 0
      ? 0
      : (this.active[this.active.length - 1]?.worldZ ?? 0) - CONFIG.CHUNK_LENGTH;

    const data = this.generateChunkData(this.nextIndex, difficulty);
    chunk.activate(data, worldZ, this.scene);
    this.active.push(chunk);
    this.nextIndex++;
  }

  private despawnBehind(playerZ: number): void {
    const cutoffZ = playerZ + CONFIG.CHUNKS_BEHIND * CONFIG.CHUNK_LENGTH;

    let i = 0;
    while (i < this.active.length) {
      const chunk = this.active[i];
      // Chunk is fully behind player if its front (worldZ) is AHEAD of cutoff in +Z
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

    // First 5 chunks: all 4 surfaces fully solid — lets player learn surface shifting safely
    if (index < 1) {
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

    // Apply difficulty-driven variation to the pattern's tiles
    const surfaces = pattern.surfaces.map(surfaceTiles =>
      surfaceTiles.map((tile): TileData => {
        if (!tile.hasTile) return { hasTile: false, obstacleType: -1 };

        // Maybe add a gap based on difficulty
        if (rng() < difficulty.gapChance) {
          return { hasTile: false, obstacleType: -1 };
        }

        // Keep authored obstacles from pattern definitions.
        if (tile.obstacleType >= 0) {
          return { hasTile: true, obstacleType: tile.obstacleType };
        }

        // Add a light amount of procedural obstacles as difficulty rises.
        const proceduralObstacleChance = difficulty.obstacleChance * 0.35;
        if (rng() < proceduralObstacleChance) {
          return { hasTile: true, obstacleType: 0 };
        }

        return { hasTile: true, obstacleType: -1 };
      })
    ) as [TileData[], TileData[], TileData[], TileData[]];

    // Prototype tuning: keep gaps present on every surface.
    for (const surfaceTiles of surfaces) {
      const hasAnyGap = surfaceTiles.some((tile) => !tile.hasTile);
      if (!hasAnyGap && surfaceTiles.length > 0) {
        const gapIndex = Math.floor(rng() * surfaceTiles.length);
        surfaceTiles[gapIndex] = { hasTile: false, obstacleType: -1 };
      }
    }

    return {
      index,
      pattern: pattern.name,
      forceShiftToSurface: pattern.forceShift,
      surfaces,
    };
  }
}
