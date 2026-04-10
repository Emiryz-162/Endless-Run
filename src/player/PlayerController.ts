import * as THREE from 'three';
import { PlayerState, Surface, DifficultyParams, InputFrame } from '../types';
import { SurfaceSystem } from './SurfaceSystem';
import { CollisionSystem } from './CollisionSystem';
import { ChunkManager } from '../world/ChunkManager';
import { CONFIG } from '../config';

// On-rails player movement.
// State is three scalars + surface enum — no physics engine.
// Hooks for animation system are marked with // ANIM HOOK:

export class PlayerController {
  // Current mutable state — read externally via getState()
  private surface:        Surface  = Surface.FLOOR;
  private targetSurface:  Surface  = Surface.FLOOR;
  private surfaceT:       number   = 1;       // 1 = fully settled
  private lateralOffset:  number   = 0;
  private height:         number   = 0;
  private jumpVelocity:   number   = 0;
  private isGrounded:     boolean  = true;
  private isGapFalling:   boolean  = false;
  private isAlive:        boolean  = true;
  private distanceTraveled: number = 0;

  // Reusable Vector3 — avoid allocation in hot path
  private readonly _worldPos = new THREE.Vector3();

  // Cached state snapshot — rebuilt each frame
  private _state: PlayerState = this.buildState();

  private readonly collision = new CollisionSystem();

  // Called once per frame by Game.tick()
  update(
    dt: number,
    input: InputFrame,
    difficulty: DifficultyParams,
    chunks: ChunkManager,
  ): void {
    if (!this.isAlive) return;

    this.advanceForward(dt, difficulty);
    this.handleLateral(dt, input, difficulty);
    this.handleJump(dt, input, difficulty);
    this.handleEdgeSurfaceTransition(input);
    this.applyGravity(dt, difficulty);
    this._state = this.buildState();  // build state before collision so checks use current position
    this.resolveCollisions(chunks);
  }

  get state(): PlayerState { return this._state; }

  reset(): void {
    this.surface         = Surface.FLOOR;
    this.targetSurface   = Surface.FLOOR;
    this.surfaceT        = 1;
    this.lateralOffset   = 0;
    this.height          = 0;
    this.jumpVelocity    = 0;
    this.isGrounded      = true;
    this.isGapFalling    = false;
    this.isAlive         = true;
    this.distanceTraveled = 0;
    this._state          = this.buildState();
  }

  // ─── Private: Movement ────────────────────────────────────────────────────

  private advanceForward(dt: number, difficulty: DifficultyParams): void {
    // Player moves in -Z direction (into the tunnel)
    // distanceTraveled is tracked in world units for score
    this.distanceTraveled += difficulty.speed * dt;
  }

  private handleLateral(dt: number, input: InputFrame, difficulty: DifficultyParams): void {
    const speed = difficulty.lateralSpeed * dt;
    let delta = 0;
    if (input.moveLeft)  delta -= speed;
    if (input.moveRight) delta += speed;
    if (delta === 0) return;

    this.lateralOffset += delta;
  }

  private handleJump(dt: number, input: InputFrame, difficulty: DifficultyParams): void {
    void dt;
    if (input.jump && this.isGrounded) {
      this.jumpVelocity = difficulty.jumpStrength;
      this.isGrounded   = false;
      this.isGapFalling = false;
      this.height       = 0.01;  // just off surface
      // ANIM HOOK: onJump()
    }
  }

  private handleEdgeSurfaceTransition(input: InputFrame): void {
    if (this.surfaceT < 1) return;  // already transitioning

    const W = CONFIG.TUNNEL_HALF_WIDTH;
    const airborneAssist = CONFIG.AIRBORNE_EDGE_SHIFT_ASSIST;
    const canAirShiftRight = !this.isGrounded && input.moveRight && this.lateralOffset >= (W - airborneAssist);
    const canAirShiftLeft = !this.isGrounded && input.moveLeft && this.lateralOffset <= (-W + airborneAssist);

    if (this.lateralOffset >= W || canAirShiftRight) {
      this.beginShift(SurfaceSystem.shift(this.surface, 1), 1);
      return;
    }

    if (this.lateralOffset <= -W || canAirShiftLeft) {
      this.beginShift(SurfaceSystem.shift(this.surface, -1), -1);
    }
  }

  private beginShift(newSurface: Surface, direction: 1 | -1): void {
    const W = CONFIG.TUNNEL_HALF_WIDTH;

    let newLateral: number;
    let newHeight: number;

    if (direction === 1) {
      newLateral = -W + this.height;
      newHeight  = W - this.lateralOffset;
    } else {
      newLateral = W - this.height;
      newHeight  = W + this.lateralOffset;
    }

    this.targetSurface = newSurface;
    this.surfaceT      = 0;
    this.lateralOffset = newLateral;
    this.height        = Math.max(0, newHeight);
    if (this.height === 0 && this.jumpVelocity < 0) {
      this.jumpVelocity = 0;
      this.isGrounded   = true;
      this.isGapFalling = false;
    }
    // ANIM HOOK: onSurfaceShiftBegin(this.surface, newSurface)
  }

  private applyGravity(dt: number, difficulty: DifficultyParams): void {
    void difficulty;
    if (this.isGrounded) return;

    if (this.isGapFalling) {
      // Gap fall goes away from the current surface (negative height).
      this.jumpVelocity -= CONFIG.GRAVITY_STRENGTH * dt;
      this.height       += this.jumpVelocity * dt;
      return;
    }

    this.jumpVelocity -= CONFIG.GRAVITY_STRENGTH * dt;
    this.height       += this.jumpVelocity * dt;

    if (this.height <= 0) {
      this.height       = 0;
      this.jumpVelocity = 0;
      this.isGrounded   = true;
      this.isGapFalling = false;
      // ANIM HOOK: onLand()
    }
  }

  // ─── Private: Surface Transition ──────────────────────────────────────────

  // Advance surface transition each frame
  private updateTransition(dt: number): void {
    if (this.surfaceT >= 1) return;

    this.surfaceT += dt / CONFIG.SURFACE_TRANSITION_DURATION;

    if (this.surfaceT >= 1) {
      this.surfaceT = 1;
      this.surface  = this.targetSurface;
      // ANIM HOOK: onSurfaceShiftComplete(this.surface)
    }
  }

  // ─── Private: Collision ────────────────────────────────────────────────────

  private resolveCollisions(chunks: ChunkManager): void {
    const activeSurface = this.surfaceT >= 1 ? this.surface : this.targetSurface;

    // Gap detection — only on the active/target surface when grounded
    if (this.isGrounded && this.surfaceT >= 0.8) {
      if (this.collision.checkGap(this._state, chunks)) {
        // Start falling — player is in a gap
        this.isGrounded   = false;
        this.isGapFalling = true;
        this.jumpVelocity = 0;
        this.height       = 0;
      }
    }

    // Obstacle collision
    if (this.collision.checkObstacle(this._state, chunks)) {
      this.die();
      return;
    }

    // Fall-out detection: player fell through tunnel
    if (!this.isGrounded && this.collision.checkFallOut(this._state)) {
      this.die();
      return;
    }

    void activeSurface;
  }

  private die(): void {
    this.isAlive = false;
    // AUDIO HOOK: playDeathSound()
  }

  // ─── State Snapshot ────────────────────────────────────────────────────────

  private buildState(): PlayerState {
    // Compute world position from surface + offset + height
    const playerZ = -this.distanceTraveled;  // moves in -Z direction

    if (this.surfaceT < 1) {
      // Position follows the target surface mapping immediately so no forced reroute.
      SurfaceSystem.worldPosition(this.targetSurface, this.lateralOffset, this.height, playerZ, this._worldPos);
    } else {
      SurfaceSystem.worldPosition(this.surface, this.lateralOffset, this.height, playerZ, this._worldPos);
    }

    return {
      x: this._worldPos.x,
      y: this._worldPos.y,
      z: this._worldPos.z,
      surface:          this.surface,
      targetSurface:    this.targetSurface,
      surfaceT:         this.surfaceT,
      lateralOffset:    this.lateralOffset,
      height:           this.height,
      jumpVelocity:     this.jumpVelocity,
      isGrounded:       this.isGrounded,
      isAlive:          this.isAlive,
      distanceTraveled: this.distanceTraveled,
    };
  }

  // Called each frame AFTER edge transition detection to advance transition
  // Exposed so Game can call it in the correct tick order
  advanceTransition(dt: number): void {
    this.updateTransition(dt);
    this._state = this.buildState();
  }
}
