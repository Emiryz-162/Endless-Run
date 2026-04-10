import * as THREE from 'three';
import { PlayerState } from '../types';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { CONFIG } from '../config';

// Follow camera with smooth surface-aware up-vector lerp.
// PERF: Reuses Vector3 instances — no allocation in hot path.

export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;

  // Reusable vectors — never re-allocated in update()
  private readonly _targetPos   = new THREE.Vector3();
  private readonly _currentUp   = new THREE.Vector3(0, 1, 0);
  private readonly _lookAt      = new THREE.Vector3();
  private readonly _playerPos   = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.camera.position.set(0, CONFIG.CAMERA_ABOVE, CONFIG.CAMERA_BEHIND);
    this.camera.up.copy(this._currentUp);
  }

  update(dt: number, state: PlayerState): void {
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
      this._playerPos.x + this._currentUp.x * CONFIG.CAMERA_ABOVE,
      this._playerPos.y + this._currentUp.y * CONFIG.CAMERA_ABOVE,
      this._playerPos.z + CONFIG.CAMERA_BEHIND,
    );

    // ── Lerp camera position ─────────────────────────────────────────────
    const posLerp = Math.min(CONFIG.CAMERA_LERP_POS * dt, 1);
    this.camera.position.lerp(this._targetPos, posLerp);

    // ── LookAt target ────────────────────────────────────────────────────
    // Look slightly ahead of the player so upcoming obstacles are visible
    const lookAhead = CONFIG.CAMERA_LOOK_AHEAD + (state.isGrounded ? 0 : CONFIG.CAMERA_AIR_LOOK_AHEAD_BONUS);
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
      state.x + up.x * CONFIG.CAMERA_ABOVE,
      state.y + up.y * CONFIG.CAMERA_ABOVE,
      state.z + CONFIG.CAMERA_BEHIND,
    );
    this.camera.lookAt(state.x, state.y, state.z - CONFIG.CAMERA_LOOK_AHEAD);
  }
}
