// ─── Central Config ────────────────────────────────────────────────────────
// All magic numbers live here. No other file should contain raw tuning values.

export const CONFIG = {
  // ── Tunnel geometry ───────────────────────────────────────────────────
  TUNNEL_HALF_WIDTH:  4.5,   // half-extent of tunnel cross-section (XY)
  CHUNK_LENGTH:       20,    // world units per chunk along -Z axis
  TILES_PER_CHUNK:    5,     // number of tile slots per surface per chunk (prototype)
  TILE_WIDTH:         2.5,   // lateral width of each tile (covers surface width / tiles)

  // ── Pool / chunk management ───────────────────────────────────────────
  CHUNK_POOL_SIZE:    14,    // total chunk objects allocated at startup
  OBSTACLE_POOL_SIZE: 80,    // total obstacle instances across all types
  CHUNKS_AHEAD:       8,     // spawn chunks this many ahead of player
  CHUNKS_BEHIND:      3,     // despawn chunks this many behind player

  // ── Player movement ───────────────────────────────────────────────────
  // PERF: These are scalars, not vectors. On-rails physics, no engine.
  GRAVITY_STRENGTH:   22,    // acceleration along -surfaceNormal when airborne
  PLAYER_HALF_X:      0.32,  // player AABB half-extents
  PLAYER_HALF_Y:      0.32,
  PLAYER_HALF_Z:      0.32,
  PLAYER_MODEL_HEIGHT:   1.05,       // target rabbit height in world units
  PLAYER_MODEL_OFFSET_Y: 0.32,       // visual lift from logical player center
  PLAYER_MODEL_YAW:      0,          // model forward-axis correction

  // ── Surface transition ─────────────────────────────────────────────────
  SURFACE_TRANSITION_DURATION: 0.22,  // seconds; fast enough to be snappy
  AIRBORNE_EDGE_SHIFT_ASSIST:  0.15,  // trigger edge shift slightly earlier while airborne + steering

  // ── Camera ─────────────────────────────────────────────────────────────
  FOV:                    62,
  NEAR:                   0.1,
  FAR:                    300,
  CAMERA_BEHIND:          10,   // units behind player along +Z
  CAMERA_ABOVE:           3.5,  // units above player along surface normal
  CAMERA_LERP_POS:        7,    // position lerp factor (× dt)
  CAMERA_LERP_UP:         5,    // up-vector lerp factor (× dt)
  CAMERA_LOOK_AHEAD:      4,    // units ahead of player for lookAt target

  // ── Difficulty curve ───────────────────────────────────────────────────
  DIFFICULTY: {
    RAMP_DURATION:     180,   // seconds to reach maximum difficulty

    SPEED_MIN:         8,
    SPEED_MAX:         26,

    LATERAL_RATIO:     0.65,  // lateral speed = forward speed × ratio

    JUMP_STRENGTH:     13.8,  // constant (not difficulty-scaled in prototype)

    OBS_CHANCE_MIN:    0.08,
    OBS_CHANCE_MAX:    0.52,

    GAP_CHANCE_MIN:    0.15,
    GAP_CHANCE_MAX:    0.65,

    SHIFT_RATE_MIN:    0.00,
    SHIFT_RATE_MAX:    0.28,
  },

  // ── Colors (placeholder visual) ─────────────────────────────────────────
  // Using simple hex colors for prototype geometry — no textures.
  COLOR: {
    TUNNEL_BG:        0x111122,  // dark background visible through gaps
    FLOOR:            0x4488ff,
    CEILING:          0x44cc88,
    WALL_LEFT:        0xff8844,
    WALL_RIGHT:       0xcc44ff,
    OBSTACLE:         0xff3344,
    PLAYER:           0xffee44,
    AMBIENT_LIGHT:    0xffffff,
    DIR_LIGHT:        0xffffff,
  },

  // ── Rendering ─────────────────────────────────────────────────────────
  PIXEL_RATIO_MAX:   2,   // cap for mobile battery/performance
} as const;

// Derived constants (computed once, not re-derived in hot path)
export const SURFACE_TILE_WIDTH = CONFIG.TUNNEL_HALF_WIDTH * 2 / CONFIG.TILES_PER_CHUNK;
export const CHUNK_TILE_DEPTH  = CONFIG.CHUNK_LENGTH / CONFIG.TILES_PER_CHUNK;
