import * as THREE from 'three';
import { DeathCause, DifficultyParams, InputFrame, PickupType, PlayerState, Surface } from '../types';
import { CONFIG } from '../config';
import { ChunkManager } from '../world/ChunkManager';
import { CollisionSystem, SurfaceContact } from './CollisionSystem';
import { SurfaceSystem } from './SurfaceSystem';

export class PlayerController {
  private supportSurface: Surface | null = Surface.FLOOR;
  private gravitySurface: Surface = Surface.FLOOR;

  private transitionFrom: Surface = Surface.FLOOR;
  private transitionTo: Surface = Surface.FLOOR;
  private surfaceT = 1;

  private isGrounded = true;
  private isAlive = true;
  private deathCause: DeathCause = DeathCause.NONE;
  private collectedPickup: PickupType | -1 = -1;
  private consumedShield = false;
  private obstacleGhostTimer = 0;
  private shieldReady = false;
  private fallMode: 'none' | 'jump' | 'gap' = 'none';
  private distanceTraveled = 0;
  private landingJumpLock = 0;
  private startedFlip = false;

  private readonly position = new THREE.Vector3();
  private readonly previousPosition = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly gravityDir = new THREE.Vector3();
  private readonly landingContact: SurfaceContact = {
    surface: Surface.FLOOR,
    lateral: 0,
    distance: 0,
  };

  private readonly collision = new CollisionSystem();
  private _state: PlayerState;

  constructor() {
    this._state = this.buildState();
    this.reset();
  }

  update(
    dt: number,
    input: InputFrame,
    difficulty: DifficultyParams,
    chunks: ChunkManager,
  ): void {
    if (!this.isAlive) return;
    this.collectedPickup = -1;
    this.consumedShield = false;
    this.startedFlip = false;
    this.previousPosition.copy(this.position);
    if (this.obstacleGhostTimer > 0) {
      this.obstacleGhostTimer = Math.max(0, this.obstacleGhostTimer - dt);
    }

    this.advanceForward(dt, difficulty);
    this.updateLandingJumpLock(dt);
    this.applyLateralControl(dt, input, difficulty);
    this.tryJump(input, difficulty);
    this.integratePhysics(dt);
    const hardSideBlock = this.collision.resolveSolidPenetration(
      chunks,
      this.position,
      this.previousPosition,
      this.velocity,
      this.position.z,
      CONFIG.PLAYER_COLLIDER_RADIUS,
      this.isGrounded ? this.supportSurface : null,
    );
    if (hardSideBlock && this.isGrounded && this.supportSurface !== null) {
      this.position.z = this.previousPosition.z;
      this.distanceTraveled = Math.max(0, -this.position.z);
    }

    this.updateSupportState(input, chunks);
    this.checkPickupCollect(chunks);
    this.checkObstacleHit(chunks);

    if (this.collision.isCurrentSurfaceDeadzone(
      this.gravitySurface,
      this.position.x,
      this.position.y,
      CONFIG.PLAYER_COLLIDER_RADIUS,
    )) {
      this.die(DeathCause.FALL);
    }

    this._state = this.buildState();
  }

  get state(): PlayerState {
    return this._state;
  }

  setShieldReady(enabled: boolean): void {
    this.shieldReady = enabled;
  }

  reset(): void {
    this.supportSurface = Surface.FLOOR;
    this.gravitySurface = Surface.FLOOR;
    this.transitionFrom = Surface.FLOOR;
    this.transitionTo = Surface.FLOOR;
    this.surfaceT = 1;

    this.isGrounded = true;
    this.isAlive = true;
    this.deathCause = DeathCause.NONE;
    this.collectedPickup = -1;
    this.consumedShield = false;
    this.obstacleGhostTimer = 0;
    this.shieldReady = false;
    this.fallMode = 'none';
    this.distanceTraveled = 0;
    this.landingJumpLock = 0;
    this.startedFlip = false;

    this.velocity.set(0, 0, 0);
    SurfaceSystem.worldPosition(
      Surface.FLOOR,
      0,
      CONFIG.PLAYER_COLLIDER_RADIUS,
      0,
      this.position,
    );
    this.previousPosition.copy(this.position);

    this._state = this.buildState();
  }

  advanceTransition(dt: number): void {
    if (this.surfaceT >= 1) return;

    this.surfaceT += dt / CONFIG.SURFACE_TRANSITION_DURATION;
    if (this.surfaceT >= 1) {
      this.surfaceT = 1;
      this.transitionFrom = this.gravitySurface;
      this.transitionTo = this.gravitySurface;
    }

    this._state = this.buildState();
  }

  recoverFromShield(): void {
    if (this.isAlive) return;

    this.distanceTraveled = Math.max(0, this.distanceTraveled - CONFIG.SHIELD_RECOVER_BACKSTEP);
    this.position.z = -this.distanceTraveled;

    const recoverSurface = SurfaceSystem.nearestSurface(this.position.x, this.position.y);
    const recoverLateral = SurfaceSystem.clampLateral(
      SurfaceSystem.lateralFromWorld(recoverSurface, this.position.x, this.position.y),
      CONFIG.PLAYER_COLLIDER_RADIUS,
    );

    SurfaceSystem.worldPosition(
      recoverSurface,
      recoverLateral,
      CONFIG.PLAYER_COLLIDER_RADIUS,
      this.position.z,
      this.position,
    );

    this.previousPosition.copy(this.position);
    this.supportSurface = recoverSurface;
    this.gravitySurface = recoverSurface;
    this.transitionFrom = recoverSurface;
    this.transitionTo = recoverSurface;
    this.surfaceT = 1;

    this.isGrounded = true;
    this.isAlive = true;
    this.deathCause = DeathCause.NONE;
    this.fallMode = 'none';
    this.velocity.set(0, 0, 0);

    this._state = this.buildState();
  }

  private advanceForward(dt: number, difficulty: DifficultyParams): void {
    this.distanceTraveled += difficulty.speed * dt;
    this.position.z = -this.distanceTraveled;
  }

  private applyLateralControl(dt: number, input: InputFrame, difficulty: DifficultyParams): void {
    const intent = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);
    if (intent === 0) return;

    const controlSurface = this.supportSurface ?? this.gravitySurface;
    const axis = SurfaceSystem.lateralAxis(controlSurface);
    const controlRatio = this.isGrounded ? 1 : CONFIG.AIR_CONTROL_RATIO;
    const step = difficulty.lateralSpeed * controlRatio * dt * intent;

    this.position.x += axis.x * step;
    this.position.y += axis.y * step;
  }

  private tryJump(input: InputFrame, difficulty: DifficultyParams): void {
    if (!input.jump || !this.isGrounded || this.supportSurface === null) return;
    if (this.landingJumpLock > 0) return;

    const normal = SurfaceSystem.inwardNormal(this.supportSurface);

    this.isGrounded = false;
    this.supportSurface = null;
    this.fallMode = 'jump';
    this.startedFlip = Math.random() < CONFIG.CHARACTER_ANIM.JUMP_FLIP_CHANCE;

    this.velocity.x = normal.x * difficulty.jumpStrength;
    this.velocity.y = normal.y * difficulty.jumpStrength;
  }

  private integratePhysics(dt: number): void {
    if (this.isGrounded) {
      this.velocity.set(0, 0, 0);
      return;
    }

    const relativeHeight = this.heightRelativeToSurface(this.gravitySurface);
    const deepGapFall =
      this.fallMode === 'gap' &&
      relativeHeight <= CONFIG.FALL_RECOVERY_LOCK_HEIGHT;
    const gravityMultiplier = deepGapFall ? CONFIG.FALL_LOCK_GRAVITY_MULTIPLIER : 1;

    SurfaceSystem.gravityDirection(this.gravitySurface, this.gravityDir);
    this.velocity.x += this.gravityDir.x * CONFIG.GRAVITY_STRENGTH * gravityMultiplier * dt;
    this.velocity.y += this.gravityDir.y * CONFIG.GRAVITY_STRENGTH * gravityMultiplier * dt;

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
  }

  private updateSupportState(input: InputFrame, chunks: ChunkManager): void {
    if (this.isGrounded && this.supportSurface !== null) {
      const surface = this.supportSurface;
      const lateralRaw = SurfaceSystem.lateralFromWorld(surface, this.position.x, this.position.y);

      // Try edge transition first; if destination is invalid we continue to support test.
      if (this.tryEdgeSwitch(input, chunks, lateralRaw)) {
        return;
      }

      const hasSupport = this.collision.hasSolidTile(chunks, this.position.z, surface, lateralRaw);
      const supportDistance = SurfaceSystem.distanceToSurface(surface, this.position.x, this.position.y);
      const isTooFarFromSurface = supportDistance > CONFIG.PLAYER_COLLIDER_RADIUS + CONFIG.GROUND_SNAP_DISTANCE;

      if (!hasSupport || isTooFarFromSurface) {
        this.isGrounded = false;
        this.supportSurface = null;
        this.fallMode = 'gap';
      } else {
        this.alignToSurface(surface);
        this.gravitySurface = surface;
        chunks.notifyGroundedTileContact(this.position.z, surface, lateralRaw);
        this.velocity.set(0, 0, 0);
      }
    }

    if (!this.isGrounded) {
      const landed = this.collision.findLandingContact(
        chunks,
        this.previousPosition,
        this.position,
        this.velocity,
        this.position.z,
        CONFIG.PLAYER_COLLIDER_RADIUS,
        this.gravitySurface,
        this.landingContact,
        true,
      );

      if (landed) {
        this.landOnSurface(this.landingContact.surface);
        return;
      }

      // Fallback for "last-moment save" cases:
      // crossing-based landing can miss when penetration resolution already
      // snapped the capsule close to the surface in the same frame.
      const fallbackSurface = this.gravitySurface;
      const fallbackLateral = SurfaceSystem.lateralFromWorld(
        fallbackSurface,
        this.position.x,
        this.position.y,
      );
      if (!this.collision.hasSolidTile(chunks, this.position.z, fallbackSurface, fallbackLateral)) {
        return;
      }

      const fallbackDistance = SurfaceSystem.distanceToSurface(
        fallbackSurface,
        this.position.x,
        this.position.y,
      );
      const withinFallbackBand =
        fallbackDistance <= CONFIG.PLAYER_COLLIDER_RADIUS + CONFIG.GROUND_SNAP_DISTANCE &&
        fallbackDistance >= CONFIG.PLAYER_COLLIDER_RADIUS - CONFIG.MAX_LANDING_PENETRATION;
      if (!withinFallbackBand) {
        return;
      }

      const fallbackNormal = SurfaceSystem.inwardNormal(fallbackSurface);
      const fallbackNormalVelocity =
        this.velocity.x * fallbackNormal.x + this.velocity.y * fallbackNormal.y;
      if (fallbackNormalVelocity > CONFIG.LANDING_SEPARATION_SPEED_MAX) {
        return;
      }

      this.landOnSurface(fallbackSurface);
    }
  }

  private tryEdgeSwitch(input: InputFrame, chunks: ChunkManager, lateral: number): boolean {
    if (this.supportSurface === null) return false;

    const edge = CONFIG.TUNNEL_HALF_WIDTH - CONFIG.PLAYER_COLLIDER_RADIUS;
    const intent = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);

    if (intent > 0 && lateral >= edge - CONFIG.SURFACE_SWITCH_EDGE_EPSILON) {
      return this.trySwitchDirection(1, chunks);
    }

    if (intent < 0 && lateral <= -edge + CONFIG.SURFACE_SWITCH_EDGE_EPSILON) {
      return this.trySwitchDirection(-1, chunks);
    }

    return false;
  }

  private trySwitchDirection(direction: 1 | -1, chunks: ChunkManager): boolean {
    const sourceSurface = this.supportSurface;
    if (sourceSurface === null) return false;

    const targetSurface = SurfaceSystem.shift(sourceSurface, direction);
    const targetLateral = SurfaceSystem.clampLateral(
      SurfaceSystem.lateralFromWorld(targetSurface, this.position.x, this.position.y),
      CONFIG.PLAYER_COLLIDER_RADIUS,
    );

    const distance = SurfaceSystem.distanceToSurface(targetSurface, this.position.x, this.position.y);
    if (distance < -CONFIG.MAX_LANDING_PENETRATION) {
      return false;
    }
    if (distance > CONFIG.PLAYER_COLLIDER_RADIUS + CONFIG.SURFACE_SWITCH_CONTACT_TOLERANCE) {
      return false;
    }

    if (!this.collision.hasSolidTile(chunks, this.position.z, targetSurface, targetLateral)) {
      return false;
    }

    this.landOnSurface(targetSurface);
    return true;
  }

  private landOnSurface(surface: Surface): void {
    const wasGrounded = this.isGrounded;
    const previous = this.gravitySurface;

    this.supportSurface = surface;
    this.gravitySurface = surface;
    this.isGrounded = true;
    this.fallMode = 'none';
    this.velocity.set(0, 0, 0);
    this.alignToSurface(surface);
    if (!wasGrounded) {
      this.landingJumpLock = CONFIG.LANDING_JUMP_LOCK_SECONDS;
    }

    if (previous !== surface) {
      this.transitionFrom = previous;
      this.transitionTo = surface;
      this.surfaceT = 0;
    }
  }

  private alignToSurface(surface: Surface): void {
    const distance = SurfaceSystem.distanceToSurface(surface, this.position.x, this.position.y);
    const correction = CONFIG.PLAYER_COLLIDER_RADIUS - distance;
    const normal = SurfaceSystem.inwardNormal(surface);
    this.position.x += normal.x * correction;
    this.position.y += normal.y * correction;
  }

  private heightRelativeToSurface(surface: Surface): number {
    return SurfaceSystem.distanceToSurface(surface, this.position.x, this.position.y) - CONFIG.PLAYER_COLLIDER_RADIUS;
  }

  private checkObstacleHit(chunks: ChunkManager): void {
    if (this.obstacleGhostTimer > 0) return;

    // Check all tunnel surfaces so obstacles on adjacent/opposite surfaces can also collide.
    for (let s = 0; s < 4; s++) {
      const obstacleSurface = s as Surface;
      const lateral = SurfaceSystem.lateralFromWorld(obstacleSurface, this.position.x, this.position.y);
      const heightAboveSurface = Math.max(
        0,
        SurfaceSystem.distanceToSurface(obstacleSurface, this.position.x, this.position.y) - CONFIG.PLAYER_COLLIDER_RADIUS,
      );

      if (this.collision.checkObstacle(chunks, this.position.z, obstacleSurface, lateral, heightAboveSurface)) {
        if (this.shieldReady) {
          this.consumedShield = true;
          this.obstacleGhostTimer = CONFIG.PICKUPS.SHIELD_GHOST_DURATION_SECONDS;
          return;
        }
        this.die(DeathCause.OBSTACLE);
        return;
      }
    }
  }

  private checkPickupCollect(chunks: ChunkManager): void {
    // Match obstacle collision behavior: allow pickup collection from any surface
    // if the player capsule is close enough to that surface's pickup volume.
    for (let s = 0; s < 4; s++) {
      const pickupSurface = s as Surface;
      const lateral = SurfaceSystem.lateralFromWorld(pickupSurface, this.position.x, this.position.y);
      const heightAboveSurface = Math.max(
        0,
        SurfaceSystem.distanceToSurface(pickupSurface, this.position.x, this.position.y) - CONFIG.PLAYER_COLLIDER_RADIUS,
      );

      const pickup = chunks.tryCollectPickup(this.position.z, pickupSurface, lateral, heightAboveSurface);
      if (pickup < 0) continue;
      this.collectedPickup = pickup;
      return;
    }
  }

  private die(cause: DeathCause): void {
    if (!this.isAlive) return;

    this.isAlive = false;
    this.deathCause = cause;
    this.isGrounded = false;
    this.supportSurface = null;
    this.fallMode = 'none';
  }

  private updateLandingJumpLock(dt: number): void {
    if (this.landingJumpLock <= 0) return;
    this.landingJumpLock = Math.max(0, this.landingJumpLock - dt);
  }

  private buildState(): PlayerState {
    const metricSurface = this.supportSurface ?? this.gravitySurface;
    const lateralOffset = SurfaceSystem.lateralFromWorld(metricSurface, this.position.x, this.position.y);
    const height = Math.max(
      0,
      SurfaceSystem.distanceToSurface(metricSurface, this.position.x, this.position.y) - CONFIG.PLAYER_COLLIDER_RADIUS,
    );

    const normal = SurfaceSystem.inwardNormal(metricSurface);
    const jumpVelocity = this.velocity.x * normal.x + this.velocity.y * normal.y;

    const visualSurface = this.surfaceT < 1 ? this.transitionFrom : this.gravitySurface;
    const visualTarget = this.surfaceT < 1 ? this.transitionTo : this.gravitySurface;

    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      surface: visualSurface,
      targetSurface: visualTarget,
      surfaceT: this.surfaceT,
      lateralOffset,
      height,
      jumpVelocity,
      isGrounded: this.isGrounded,
      startedFlip: this.startedFlip,
      isAlive: this.isAlive,
      distanceTraveled: this.distanceTraveled,
      deathCause: this.deathCause,
      collectedPickup: this.collectedPickup,
      consumedShield: this.consumedShield,
      obstacleGhostSeconds: this.obstacleGhostTimer,
    };
  }
}
