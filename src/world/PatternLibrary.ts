import { TileData, Surface } from '../types';
import { CONFIG } from '../config';

const N = CONFIG.TILES_PER_CHUNK;

// ─── Pattern Definition ────────────────────────────────────────────────────
export interface Pattern {
  name:       string;
  minLevel:   number;
  forceShift: Surface | -1;
  // [FLOOR tiles, RIGHT tiles, CEILING tiles, LEFT tiles]
  // Each array has N entries (lateral strips). true=solid, false=gap.
  surfaces:   [TileData[], TileData[], TileData[], TileData[]];
}

// ─── Tile Helpers ──────────────────────────────────────────────────────────
function solid(obs = -1): TileData { return { hasTile: true,  obstacleType: obs }; }
function gap():          TileData { return { hasTile: false, obstacleType: -1  }; }

// Full solid row (N strips, no gaps)
function solidRow(): TileData[] {
  return Array.from({ length: N }, () => solid());
}

// Full gap row (no surface present on this wall)
function gapRow(): TileData[] {
  return Array.from({ length: N }, () => gap());
}

// Solid row with specific strip indices replaced by gaps
function withGaps(gapIdxs: number[]): TileData[] {
  return Array.from({ length: N }, (_, i) => gapIdxs.includes(i) ? gap() : solid());
}

// Solid row with obstacles at specific strip indices
function withObs(obsIdxs: number[]): TileData[] {
  return Array.from({ length: N }, (_, i) => obsIdxs.includes(i) ? solid(0) : solid());
}

// Only center strips solid (narrow corridor feel)
function narrowPath(leftEdge: number, rightEdge: number): TileData[] {
  return Array.from({ length: N }, (_, i) =>
    (i >= leftEdge && i <= rightEdge) ? solid() : gap()
  );
}

// ─── Pattern Library ───────────────────────────────────────────────────────
// Design philosophy:
//   - All 4 surfaces have tiles in basic patterns so player can freely shift.
//   - Gaps force the player to move laterally or shift to another surface.
//   - "Forced shift" patterns remove an entire surface to redirect the player.
//   - Difficulty increases gap/obstacle density and forces more surface changes.

export const PATTERNS: Readonly<Pattern[]> = [

  // ── EASY — all 4 surfaces open ───────────────────────────────────────────

  {
    name: 'OPEN',
    minLevel: 0.0,
    forceShift: -1,
    surfaces: [solidRow(), solidRow(), solidRow(), solidRow()],
  },

  {
    name: 'FLOOR_OBS_EASY',
    minLevel: 0.0,
    forceShift: -1,
    surfaces: [
      withObs([2, 7]),  // 2 obstacles on floor — easy to dodge
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_GAP_CENTER',
    minLevel: 0.05,
    forceShift: -1,
    surfaces: [
      withGaps([4, 5]),  // center gap on floor — go left or right, or shift to wall
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_SIDE_GAPS',
    minLevel: 0.08,
    forceShift: -1,
    surfaces: [
      withGaps([0, 1, 8, 9]),  // edge gaps — stay center on floor or shift
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  // ── MEDIUM — gaps + obstacles, walls still available ──────────────────────

  {
    name: 'FLOOR_ZIGZAG',
    minLevel: 0.12,
    forceShift: -1,
    surfaces: [
      Array.from({ length: N }, (_, i) => i % 3 === 1 ? gap() : solid()), // every 3rd strip is a gap
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_OBS_SLALOM',
    minLevel: 0.15,
    forceShift: -1,
    surfaces: [
      withObs([1, 4, 7]),  // 3 obstacles spaced across floor
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_NARROW',
    minLevel: 0.18,
    forceShift: -1,
    surfaces: [
      narrowPath(3, 6),   // only center 4 strips safe on floor
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_DOUBLE_GAP',
    minLevel: 0.22,
    forceShift: -1,
    surfaces: [
      withGaps([3, 4, 6, 7]),   // two gaps — need precise lateral routing
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'MULTI_OBS',
    minLevel: 0.28,
    forceShift: -1,
    surfaces: [
      withObs([0, 3, 6, 9]),   // dense obstacles on floor
      withObs([2, 7]),          // light obstacles on right wall
      solidRow(),
      solidRow(),
    ],
  },

  // ── SURFACE SHIFT NEEDED (minLevel 0.3+) ───────────────────────────────
  // These patterns make one surface dangerous to force the player to shift.

  {
    name: 'FLOOR_MOSTLY_GONE',
    minLevel: 0.30,
    forceShift: -1,
    surfaces: [
      narrowPath(0, 1),   // only left 2 strips on floor — very narrow or shift
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FORCE_RIGHT',
    minLevel: 0.35,
    forceShift: Surface.RIGHT,
    surfaces: [
      gapRow(),           // FLOOR: completely gone — must shift
      solidRow(),         // RIGHT: fully safe landing zone
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FORCE_LEFT',
    minLevel: 0.35,
    forceShift: Surface.LEFT,
    surfaces: [
      gapRow(),           // FLOOR: gone
      solidRow(),
      solidRow(),
      solidRow(),         // LEFT: safe
    ],
  },

  {
    name: 'FORCE_CEILING',
    minLevel: 0.40,
    forceShift: Surface.CEILING,
    surfaces: [
      gapRow(),           // FLOOR: gone
      gapRow(),           // RIGHT: gone
      solidRow(),         // CEILING: safe
      solidRow(),
    ],
  },

  {
    name: 'RIGHT_WALL_GAUNTLET',
    minLevel: 0.45,
    forceShift: Surface.RIGHT,
    surfaces: [
      gapRow(),
      withObs([2, 5, 8]),  // RIGHT has obstacles to dodge while wall-running
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'FLOOR_NARROW_OBS',
    minLevel: 0.50,
    forceShift: -1,
    surfaces: [
      Array.from({ length: N }, (_, i) => {
        if (i < 2 || i > 7) return gap();
        if (i === 4) return solid(0);  // obstacle in center of narrow path
        return solid();
      }),
      solidRow(),
      solidRow(),
      solidRow(),
    ],
  },

  // ── HARD (minLevel 0.55+) ─────────────────────────────────────────────────

  {
    name: 'TWO_SURFACES_GAPPED',
    minLevel: 0.55,
    forceShift: Surface.CEILING,
    surfaces: [
      gapRow(),
      gapRow(),            // both floor and right wall gone — must go ceiling or left
      solidRow(),
      solidRow(),
    ],
  },

  {
    name: 'CEILING_NARROW',
    minLevel: 0.60,
    forceShift: Surface.CEILING,
    surfaces: [
      gapRow(),
      gapRow(),
      narrowPath(2, 7),   // ceiling only, narrow corridor
      gapRow(),
    ],
  },

  {
    name: 'DENSE_ALL_SURFACES',
    minLevel: 0.65,
    forceShift: -1,
    surfaces: [
      withObs([1, 4, 7]),
      withObs([2, 6]),
      withObs([3, 7]),
      withObs([1, 5]),
    ],
  },

  {
    name: 'SPLIT_CHOICE',
    minLevel: 0.70,
    forceShift: -1,
    surfaces: [
      narrowPath(0, 3),    // left half of floor
      narrowPath(6, 9),    // right half of right wall
      solidRow(),
      solidRow(),
    ],
  },
];

// ─── Pattern Selector ──────────────────────────────────────────────────────
export class PatternLibrary {
  // For each difficulty bucket 0..9, pre-filter eligible patterns
  private readonly buckets: Pattern[][] = [];

  constructor() {
    for (let b = 0; b < 10; b++) {
      const maxLevel = (b + 1) / 10;
      this.buckets[b] = PATTERNS.filter(p => p.minLevel <= maxLevel);
    }
  }

  // rng: a 0..1 random number (can be seeded for determinism)
  getPattern(level: number, rng: number): Pattern {
    const bucket = Math.min(Math.floor(level * 10), 9);
    const pool   = this.buckets[bucket];
    const idx    = Math.floor(rng * pool.length);
    return pool[Math.max(0, Math.min(pool.length - 1, idx))];
  }
}
