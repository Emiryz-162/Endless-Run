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
    this.handleSurfaceShift(dt, input);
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
    if (input.moveLeft)  this.lateralOffset -= speed;
    if (input.moveRight) this.lateralOffset += speed;

    // Clamp to surface bounds — player cannot walk off the surface edge
    // (surface edge triggers shift, not here — just clamp)
    const W = CONFIG.TUNNEL_HALF_WIDTH;
    this.lateralOffset = Math.max(-W + 0.4, Math.min(W - 0.4, this.lateralOffset));
  }

  private handleJump(dt: number, input: InputFrame, difficulty: DifficultyParams): void {
    void dt;
    if (input.jump && this.isGrounded) {
      this.jumpVelocity = difficulty.jumpStrength;
      this.isGrounded   = false;
      this.height       = 0.01;  // just off surface
      // ANIM HOOK: onJump()
    }
  }

  private handleSurfaceShift(dt: number, input: InputFrame): void {
    void dt;
    // Surface shift only allowed while grounded (jump mid-shift is complex + disorienting)
    if (!this.isGrounded) return;
    if (this.surfaceT < 1) return;  // already transitioning

    if (input.shiftLeft) {
      this.beginShift(SurfaceSystem.shift(this.surface, -1));
    } else if (input.shiftRight) {
      this.beginShift(SurfaceSystem.shift(this.surface, 1));
    }
  }

  private beginShift(newSurface: Surface): void {
    this.targetSurface = newSurface;
    this.surfaceT      = 0;
    // ANIM HOOK: onSurfaceShiftBegin(this.surface, newSurface)
  }

  private applyGravity(dt: number, difficulty: DifficultyParams): void {
    void difficulty;
    if (this.isGrounded) return;

    this.jumpVelocity -= CONFIG.GRAVITY_STRENGTH * dt;
    this.height       += this.jumpVelocity * dt;

    if (this.height <= 0) {
      this.height       = 0;
      this.jumpVelocity = 0;
      this.isGrounded   = true;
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
      // lateralOffset resets to 0 on surface transition (player lands center)
      // This gives a clean "snapped in" feel consistent with Run 3
      this.lateralOffset = 0;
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
      // During transition: lerp between two surface positions
      const fromPos = SurfaceSystem.worldPosition(this.surface, this.lateralOffset, this.height, playerZ, new THREE.Vector3());
      const toPos   = SurfaceSystem.worldPosition(this.targetSurface, 0, this.height, playerZ, new THREE.Vector3());
      this._worldPos.lerpVectors(fromPos, toPos, this.surfaceT);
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

  // Called each frame AFTER handleSurfaceShift to advance transition
  // Exposed so Game can call it in the correct tick order
  advanceTransition(dt: number): void {
    this.updateTransition(dt);
    this._state = this.buildState();
  }
}
