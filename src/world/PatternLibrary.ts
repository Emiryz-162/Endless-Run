import { TileData, Surface, ObstacleType } from '../types';
import { CONFIG } from '../config';

const N = CONFIG.TILES_PER_CHUNK;

export interface Pattern {
  name: string;
  minLevel: number;
  forceShift: Surface | -1;
  surfaces: [TileData[], TileData[], TileData[], TileData[]];
}

function solid(obstacleType = -1): TileData {
  return { hasTile: true, obstacleType, pickupType: -1 };
}

function gap(): TileData {
  return { hasTile: false, obstacleType: -1, pickupType: -1 };
}

function solidRow(): TileData[] {
  return Array.from({ length: N }, () => solid());
}

function gapRow(): TileData[] {
  return Array.from({ length: N }, () => gap());
}

function withGaps(indices: number[]): TileData[] {
  return Array.from({ length: N }, (_, i) => (indices.includes(i) ? gap() : solid()));
}

function withObstacles(indices: number[], type: ObstacleType): TileData[] {
  return Array.from({ length: N }, (_, i) => (indices.includes(i) ? solid(type) : solid()));
}

function narrowPath(left: number, right: number): TileData[] {
  return Array.from({ length: N }, (_, i) => (i >= left && i <= right ? solid() : gap()));
}

const C = Math.floor(N / 2);
const L = Math.max(0, C - 1);
const R = Math.min(N - 1, C + 1);

export const PATTERNS: Readonly<Pattern[]> = [
  {
    name: 'OPEN',
    minLevel: 0,
    forceShift: -1,
    surfaces: [solidRow(), solidRow(), solidRow(), solidRow()],
  },
  {
    name: 'FLOOR_MUSHROOM_EASY',
    minLevel: 0.05,
    forceShift: -1,
    surfaces: [
      withObstacles([C], ObstacleType.MUSHROOM),
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },
  {
    name: 'FLOOR_GAP_CENTER',
    minLevel: 0.1,
    forceShift: -1,
    surfaces: [withGaps([C]), solidRow(), solidRow(), solidRow()],
  },
  {
    name: 'FLOOR_SIDE_GAPS',
    minLevel: 0.14,
    forceShift: -1,
    surfaces: [withGaps([0, N - 1]), solidRow(), solidRow(), solidRow()],
  },
  {
    name: 'FLOOR_SLALOM',
    minLevel: 0.2,
    forceShift: -1,
    surfaces: [
      withObstacles([L, R], ObstacleType.MUSHROOM),
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },
  {
    name: 'FORCE_RIGHT_THORN',
    minLevel: 0.32,
    forceShift: Surface.RIGHT,
    surfaces: [
      gapRow(),
      withObstacles([L, R], ObstacleType.THORN_BALL_RAIL),
      solidRow(),
      solidRow(),
    ],
  },
  {
    name: 'FORCE_LEFT_THORN',
    minLevel: 0.36,
    forceShift: Surface.LEFT,
    surfaces: [
      gapRow(),
      solidRow(),
      solidRow(),
      withObstacles([L, R], ObstacleType.THORN_BALL_RAIL),
    ],
  },
  {
    name: 'FLOOR_NARROW_MUSHROOM',
    minLevel: 0.42,
    forceShift: -1,
    surfaces: [
      Array.from({ length: N }, (_, i) => {
        if (i < L || i > R) return gap();
        if (i === C) return solid(ObstacleType.MUSHROOM);
        return solid();
      }),
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },
  {
    name: 'RIGHT_WALL_THORN_GAUNTLET',
    minLevel: 0.5,
    forceShift: Surface.RIGHT,
    surfaces: [
      gapRow(),
      withObstacles([L, C, R], ObstacleType.THORN_BALL_RAIL),
      solidRow(),
      solidRow(),
    ],
  },
  {
    name: 'CEILING_ESCAPE',
    minLevel: 0.56,
    forceShift: Surface.CEILING,
    surfaces: [
      gapRow(),
      gapRow(),
      narrowPath(L, R),
      withObstacles([C], ObstacleType.MUSHROOM),
    ],
  },
  {
    name: 'DENSE_MIX',
    minLevel: 0.65,
    forceShift: -1,
    surfaces: [
      withObstacles([L, R], ObstacleType.MUSHROOM),
      withObstacles([C], ObstacleType.THORN_BALL_RAIL),
      withObstacles([L], ObstacleType.MUSHROOM),
      withObstacles([R], ObstacleType.THORN_BALL_RAIL),
    ],
  },
];

export class PatternLibrary {
  private readonly buckets: Pattern[][] = [];

  constructor() {
    for (let b = 0; b < 10; b++) {
      const maxLevel = (b + 1) / 10;
      this.buckets[b] = PATTERNS.filter((p) => p.minLevel <= maxLevel);
    }
  }

  getPattern(level: number, rng: number): Pattern {
    const bucket = Math.min(Math.floor(level * 10), 9);
    const pool = this.buckets[bucket];
    const idx = Math.floor(rng * pool.length);
    return pool[Math.max(0, Math.min(pool.length - 1, idx))];
  }
}
