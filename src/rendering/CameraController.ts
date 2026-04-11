import * as THREE from 'three';
import { PlayerState } from '../types';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { CONFIG } from '../config';

// Follow camera with smooth surface-aware orientation and damped look target.
// PERF: Reuses Vector3 instances, no allocation in update().

export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private rigBehind: number = CONFIG.CAMERA_BEHIND;
  private rigAbove: number = CONFIG.CAMERA_ABOVE;
  private rigLookAhead: number = CONFIG.CAMERA_LOOK_AHEAD;
  private rigTargetBehind: number = CONFIG.CAMERA_BEHIND;
  private rigTargetAbove: number = CONFIG.CAMERA_ABOVE;
  private rigTargetLookAhead: number = CONFIG.CAMERA_LOOK_AHEAD;

  // Reusable vectors.
  private readonly _targetPos = new THREE.Vector3();
  private readonly _currentUp = new THREE.Vector3(0, 1, 0);
  private readonly _desiredUp = new THREE.Vector3(0, 1, 0);
  private readonly _lookAt = new THREE.Vector3();
  private readonly _smoothedLookAt = new THREE.Vector3();
  private readonly _playerPos = new THREE.Vector3();
  private readonly _posStep = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.camera.position.set(0, this.rigAbove, this.rigBehind);
    this.camera.up.copy(this._currentUp);
    this._smoothedLookAt.set(0, 0, -this.rigLookAhead);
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

    // Build desired up from transition state, then smooth toward it.
    if (state.surfaceT < 1) {
      const t = state.surfaceT * state.surfaceT * (3 - 2 * state.surfaceT);
      SurfaceSystem.lerpCamUp(state.surface, state.targetSurface, t, this._desiredUp);
    } else {
      this._desiredUp.copy(SurfaceSystem.camUpForSurface(state.surface));
    }
    const upBlend = Math.min(CONFIG.CAMERA_LERP_UP * dt, 1);
    this._currentUp.lerp(this._desiredUp, upBlend).normalize();

    // Position = player + above offset (surface-aware) + behind offset (+Z)
    this._targetPos.set(
      this._playerPos.x + this._currentUp.x * this.rigAbove,
      this._playerPos.y + this._currentUp.y * this.rigAbove,
      this._playerPos.z + this.rigBehind,
    );

    // Damped follow with movement cap to avoid hard snaps.
    const posLerp = Math.min(CONFIG.CAMERA_LERP_POS * dt, 1);
    this._posStep.subVectors(this._targetPos, this.camera.position).multiplyScalar(posLerp);
    const maxStep = CONFIG.CAMERA_MAX_MOVE_SPEED * dt;
    const stepLen = this._posStep.length();
    if (stepLen > maxStep && stepLen > 0) {
      this._posStep.multiplyScalar(maxStep / stepLen);
    }
    this.camera.position.add(this._posStep);

    const lookAhead = this.rigLookAhead + (state.isGrounded ? 0 : CONFIG.CAMERA_AIR_LOOK_AHEAD_BONUS);
    this._lookAt.set(this._playerPos.x, this._playerPos.y, this._playerPos.z - lookAhead);

    const lookBlend = Math.min(CONFIG.CAMERA_LERP_LOOK * dt, 1);
    this._smoothedLookAt.lerp(this._lookAt, lookBlend);

    // camera.up must be set before lookAt for correct roll.
    this.camera.up.copy(this._currentUp);
    this.camera.lookAt(this._smoothedLookAt);
  }

  // Instantly snap camera to player position (used on restart).
  snap(state: PlayerState): void {
    const up = SurfaceSystem.camUpForSurface(state.surface);
    this._currentUp.copy(up);
    this._desiredUp.copy(up);
    this.camera.up.copy(up);
    this.camera.position.set(
      state.x + up.x * this.rigTargetAbove,
      state.y + up.y * this.rigTargetAbove,
      state.z + this.rigTargetBehind,
    );
    this._lookAt.set(state.x, state.y, state.z - this.rigTargetLookAhead);
    this._smoothedLookAt.copy(this._lookAt);
    this.camera.lookAt(this._lookAt);
    this.rigAbove = this.rigTargetAbove;
    this.rigBehind = this.rigTargetBehind;
    this.rigLookAhead = this.rigTargetLookAhead;
  }
}
