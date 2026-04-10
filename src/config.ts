import { THEME } from './config/palette';

// Central config. All gameplay and rendering tunables live here.
export const CONFIG = {
  // Tunnel geometry
  TUNNEL_HALF_WIDTH: 4.5,
  CHUNK_LENGTH: 20,
  TILES_PER_CHUNK: 5,
  TILE_WIDTH: 2.5,

  // Pool / chunk management
  CHUNK_POOL_SIZE: 14,
  OBSTACLE_POOL_SIZE: 80,
  CHUNKS_AHEAD: 8,
  CHUNKS_BEHIND: 3,

  // Player movement
  GRAVITY_STRENGTH: 22,
  PLAYER_HALF_X: 0.32,
  PLAYER_HALF_Y: 0.32,
  PLAYER_HALF_Z: 0.32,
  PLAYER_MODEL_HEIGHT: 1.22,
  PLAYER_MODEL_OFFSET_Y: 0.4,
  PLAYER_MODEL_YAW: 0,

  // Surface transition
  SURFACE_TRANSITION_DURATION: 0.22,
  AIRBORNE_EDGE_SHIFT_ASSIST: 0.15,

  // Camera
  FOV: 62,
  NEAR: 0.1,
  FAR: 300,
  CAMERA_BEHIND: 10,
  CAMERA_ABOVE: 3.5,
  CAMERA_LERP_POS: 7,
  CAMERA_LERP_UP: 5,
  CAMERA_LOOK_AHEAD: 4,
  FOG_NEAR: 32,
  FOG_FAR: 190,

  // Difficulty curve
  DIFFICULTY: {
    RAMP_DURATION: 180,
    SPEED_MIN: 8,
    SPEED_MAX: 26,
    LATERAL_RATIO: 0.65,
    JUMP_STRENGTH: 13.8,
    OBS_CHANCE_MIN: 0.08,
    OBS_CHANCE_MAX: 0.52,
    GAP_CHANCE_MIN: 0.15,
    GAP_CHANCE_MAX: 0.65,
    SHIFT_RATE_MIN: 0,
    SHIFT_RATE_MAX: 0.28,
  },

  // Palette-driven colors (single source: src/config/palette.ts)
  COLOR: {
    TUNNEL_BG: THEME.tunnelBackground,
    FOG: THEME.fog,
    FLOOR: THEME.floor,
    CEILING: THEME.ceiling,
    WALL_LEFT: THEME.leftWall,
    WALL_RIGHT: THEME.rightWall,
    OBSTACLE: THEME.danger,
    PLAYER: THEME.rabbitFallback,
    BACKDROP_FLOOR: THEME.backdropFloor,
    BACKDROP_RIGHT: THEME.backdropRight,
    BACKDROP_CEILING: THEME.backdropCeiling,
    BACKDROP_LEFT: THEME.backdropLeft,
    AMBIENT_LIGHT: THEME.uiText,
    DIR_LIGHT: THEME.uiText,
  },

  // Rendering
  PIXEL_RATIO_MAX: 2,
} as const;

export const SURFACE_TILE_WIDTH = (CONFIG.TUNNEL_HALF_WIDTH * 2) / CONFIG.TILES_PER_CHUNK;
export const CHUNK_TILE_DEPTH = CONFIG.CHUNK_LENGTH / CONFIG.TILES_PER_CHUNK;
