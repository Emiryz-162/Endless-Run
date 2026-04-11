import * as THREE from 'three';
import { PlayerState } from '../types';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { CONFIG } from '../config';

// Follow camera with smooth surface-aware up-vector lerp.
// PERF: Reuses Vector3 instances — no allocation in hot path.

export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private rigBehind: number = CONFIG.CAMERA_BEHIND;
  private rigAbove: number = CONFIG.CAMERA_ABOVE;
  private rigLookAhead: number = CONFIG.CAMERA_LOOK_AHEAD;
  private rigTargetBehind: number = CONFIG.CAMERA_BEHIND;
  private rigTargetAbove: number = CONFIG.CAMERA_ABOVE;
  private rigTargetLookAhead: number = CONFIG.CAMERA_LOOK_AHEAD;

  // Reusable vectors — never re-allocated in update()
  private readonly _targetPos   = new THREE.Vector3();
  private readonly _currentUp   = new THREE.Vector3(0, 1, 0);
  private readonly _lookAt      = new THREE.Vector3();
  private readonly _playerPos   = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.camera.position.set(0, this.rigAbove, this.rigBehind);
    this.camera.up.copy(this._currentUp);
  }

  setMenuRig(enabled: boolean): void {
    if (enabled) {
      this.rigTargetBehind = CONFIG.CAMERA_MENU_BEHIND;
      this.rigTargetAbove = CONFIG.CAMERA_MENU_ABOVE;
      this.rigTargetLookAhead = CONFIG.CAMERA_MENU_LOOK_AHEAD;
      return;
    }

    this.rigTargetBehind = CONFIG.CAMERA_BEHIND;
    this.rigTargetAbove = CONFIG.CAMERA_ABOVE;
    this.rigTargetLookAhead = CONFIG.CAMERA_LOOK_AHEAD;
  }

  update(dt: number, state: PlayerState): void {
    const rigBlend = Math.min(CONFIG.CAMERA_RIG_LERP * dt, 1);
    this.rigBehind += (this.rigTargetBehind - this.rigBehind) * rigBlend;
    this.rigAbove += (this.rigTargetAbove - this.rigAbove) * rigBlend;
    this.rigLookAhead += (this.rigTargetLookAhead - this.rigLookAhead) * rigBlend;

    this._playerPos.set(state.x, state.y, state.z);

    // ── Target surface up-vector ──────────────────────────────────────────
    // During transition: lerp between from-surface and to-surface camera ups.
    if (state.surfaceT < 1) {
      const t = state.surfaceT * state.surfaceT * (3 - 2 * state.surfaceT);
      SurfaceSystem.lerpCamUp(state.surface, state.targetSurface, t, this._currentUp);
    } else {
      // Smoothly lerp current up toward target up each frame (handles settling)
      const targetUp = SurfaceSystem.camUpForSurface(state.surface);
      const lerpSpeed = CONFIG.CAMERA_LERP_UP * dt;
      this._currentUp.lerp(targetUp, Math.min(lerpSpeed, 1)).normalize();
    }

    // ── Target camera position ────────────────────────────────────────────
    // Position = player + offset behind (+Z) + offset above (along surface normal)
    // "Behind" is always world +Z (tunnel runs in -Z direction)
    // "Above" follows the surface normal (= camera up direction)
    this._targetPos.set(
      this._playerPos.x + this._currentUp.x * this.rigAbove,
      this._playerPos.y + this._currentUp.y * this.rigAbove,
      this._playerPos.z + this.rigBehind,
    );

    // ── Lerp camera position ─────────────────────────────────────────────
    const posLerp = Math.min(CONFIG.CAMERA_LERP_POS * dt, 1);
    this.camera.position.lerp(this._targetPos, posLerp);

    // ── LookAt target ────────────────────────────────────────────────────
    // Look slightly ahead of the player so upcoming obstacles are visible
    const lookAhead = this.rigLookAhead + (state.isGrounded ? 0 : CONFIG.CAMERA_AIR_LOOK_AHEAD_BONUS);
    this._lookAt.set(
      this._playerPos.x,
      this._playerPos.y,
      this._playerPos.z - lookAhead,  // ahead = -Z
    );

    // camera.up must be set BEFORE lookAt for correct roll
    this.camera.up.copy(this._currentUp);
    this.camera.lookAt(this._lookAt);
  }

  // Instantly snap camera to player position (used on restart)
  snap(state: PlayerState): void {
    const up = SurfaceSystem.camUpForSurface(state.surface);
    this._currentUp.copy(up);
    this.camera.up.copy(up);
    this.camera.position.set(
      state.x + up.x * this.rigTargetAbove,
      state.y + up.y * this.rigTargetAbove,
      state.z + this.rigTargetBehind,
    );
    this.camera.lookAt(state.x, state.y, state.z - this.rigTargetLookAhead);
    this.rigAbove = this.rigTargetAbove;
    this.rigBehind = this.rigTargetBehind;
    this.rigLookAhead = this.rigTargetLookAhead;
  }
}
