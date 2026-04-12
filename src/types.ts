// ─── Surface Identity ──────────────────────────────────────────────────────
// 4 runnable surfaces of the square tunnel, ordered clockwise when viewed from +Z.
export const enum Surface {
  FLOOR   = 0,   // world up: +Y
  RIGHT   = 1,   // world up: -X (wall on tunnel's +X side, normal points -X toward center)
  CEILING = 2,   // world up: -Y
  LEFT    = 3,   // world up: +X (wall on tunnel's -X side, normal points +X toward center)
}

// ─── Game Phase ────────────────────────────────────────────────────────────
export const enum GamePhase {
  MENU     = 'menu',
  TUTORIAL = 'tutorial',
  PLAYING  = 'playing',
  PAUSED   = 'paused',
  DYING    = 'dying',
  DEAD     = 'dead',
  RESTART  = 'restart',
}

export const enum ObstacleType {
  MUSHROOM = 0,
  THORN_BALL_RAIL = 1,
  TREE = 2,
  SAND_COLLAPSE = 3,
}

export const enum PickupType {
  SHIELD = 0,
  SLOW_TIME = 1,
  OBSTACLE_REVEAL = 2,
  MINI_DASH = 3,
}

export const enum DeathCause {
  NONE = 'none',
  OBSTACLE = 'obstacle',
  FALL = 'fall',
}

// ─── Difficulty Parameters ─────────────────────────────────────────────────
// Produced fresh each frame by DifficultyManager. Consumed by multiple systems.
export interface DifficultyParams {
  speed:           number;   // world units/second (forward auto-run)
  lateralSpeed:    number;   // world units/second (left/right movement)
  jumpStrength:    number;   // initial upward velocity
  obstacleChance:  number;   // 0..1 probability per tile slot
  gapChance:       number;   // 0..1 probability per tile slot (on current surface)
  forcedShiftRate: number;   // 0..1 probability that a new chunk forces a surface shift
  level:           number;   // 0..1 normalized difficulty level (for pattern selection)
  elapsedSeconds:  number;   // total run time in seconds
  difficultyStep:  number;   // difficulty step index (every STAGE_DURATION_SECONDS)
}

// ─── Tile Data ─────────────────────────────────────────────────────────────
// Represents one tile slot on one surface of a chunk.
export interface TileData {
  hasTile:      boolean;   // false = gap (void)
  obstacleType: number;    // -1 = no obstacle; >=0 = ObstacleType index
  pickupType:   number;    // -1 = no pickup; >=0 = PickupType index
}

// ─── Chunk Data ────────────────────────────────────────────────────────────
// Logical description of one tunnel segment. No Three.js references.
export interface ChunkData {
  index:    number;              // chunk sequence number (0, 1, 2, ...)
  surfaces: TileData[][];        // [Surface 0..3][tile 0..TILES_PER_CHUNK-1]
  pattern:  string;              // debug label
  forceShiftToSurface: Surface | -1; // -1 = no forced shift
}

// ─── Player State ──────────────────────────────────────────────────────────
// Written by PlayerController, read by CameraController and HUD. Never mutated externally.
export interface PlayerState {
  // World-space position of player center
  x: number;
  y: number;
  z: number;

  // Surface state — edge-crossing is instant, no transition animation on player side
  surface:       Surface;
  targetSurface: Surface;  // destination while transitioning
  surfaceT:      number;   // 0..1 transition progress
  lateralOffset: number;   // position along surface's lateral axis [-W..+W]

  // Movement state
  height:        number;   // distance above surface (0 = grounded)
  jumpVelocity:  number;   // velocity along surface normal (for jump arc)
  isGrounded:    boolean;
  startedFlip:   boolean;  // true only on jump-start frames that trigger flip

  // Game state
  isAlive:          boolean;
  distanceTraveled: number;  // world units
  deathCause:       DeathCause;
  collectedPickup:  PickupType | -1;
  consumedShield:   boolean;
  obstacleGhostSeconds: number;
}

// ─── Input Frame ───────────────────────────────────────────────────────────
// Produced once per frame by InputManager. Pure data, no references to DOM events.
export interface InputFrame {
  moveLeft:     boolean;
  moveRight:    boolean;
  jump:         boolean;
  restart:      boolean;   // R key
  pause:        boolean;   // Escape key (one-shot)
}

export type PlayerCharacterId = 'rabbit' | 'deer' | 'dog';
