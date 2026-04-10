import * as THREE from 'three';
import { Surface } from '../types';
import { CONFIG } from '../config';

// ─── Surface Math ──────────────────────────────────────────────────────────
// All methods are static. No state, no Three.js scene references.
// The tunnel runs along -Z. Cross-section is a square in XY plane.
// Surface normals point INWARD (toward tunnel center = toward player's "up").

const W = CONFIG.TUNNEL_HALF_WIDTH;

// Pre-computed quaternions for each surface (rotation around world Z axis).
// These rotate the player mesh so its local +Y aligns with the surface normal.
const SURFACE_QUATERNIONS: Readonly<[THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion]> = [
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0),                // FLOOR   : 0°
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),     // RIGHT   : -90°
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI),           // CEILING : 180°
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2),      // LEFT    : +90°
];

// Camera "up" direction per surface (= surface inward normal = player's head direction)
const SURFACE_CAM_UP: Readonly<[THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [
  new THREE.Vector3( 0,  1,  0),  // FLOOR
  new THREE.Vector3(-1,  0,  0),  // RIGHT
  new THREE.Vector3( 0, -1,  0),  // CEILING
  new THREE.Vector3( 1,  0,  0),  // LEFT
];

// Names for HUD/debug
export const SURFACE_NAMES: Readonly<string[]> = ['FLOOR', 'RIGHT', 'CEILING', 'LEFT'];

export class SurfaceSystem {
  // Shift surface CW (+1) or CCW (-1) around the tunnel ring
  static shift(surface: Surface, direction: 1 | -1): Surface {
    return ((surface + direction + 4) % 4) as Surface;
  }

  // World-space position of player given their surface parameters.
  // lateralOffset: signed position along the surface's lateral axis [-W..+W]
  // height: distance above surface (0 = grounded, positive = in air)
  // z: forward position along tunnel
  static worldPosition(
    surface: Surface,
    lateralOffset: number,
    height: number,
    z: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    switch (surface) {
      case Surface.FLOOR:
        // Base: bottom of tunnel (Y = -W). Normal: +Y.
        return out.set(lateralOffset, -W + height, z);

      case Surface.RIGHT:
        // Base: right wall (X = +W). Normal: -X (inward).
        // lateralOffset maps to Y axis on this surface.
        return out.set(W - height, lateralOffset, z);

      case Surface.CEILING:
        // Base: top of tunnel (Y = +W). Normal: -Y (inward).
        // Mirror lateralOffset so CW motion stays consistent from player's view.
        return out.set(-lateralOffset, W - height, z);

      case Surface.LEFT:
        // Base: left wall (X = -W). Normal: +X (inward).
        return out.set(-W + height, -lateralOffset, z);
    }
  }

  // Returns the pre-computed quaternion for a surface (no allocation).
  static quaternionForSurface(surface: Surface): THREE.Quaternion {
    return SURFACE_QUATERNIONS[surface];
  }

  // Slerp between two surface orientations (for player mesh during transition).
  // Writes into `out` to avoid allocation.
  static slerpQuaternion(
    from: Surface,
    to: Surface,
    t: number,
    out: THREE.Quaternion,
  ): THREE.Quaternion {
    return out.slerpQuaternions(SURFACE_QUATERNIONS[from], SURFACE_QUATERNIONS[to], t);
  }

  // Camera up-vector for a surface.
  static camUpForSurface(surface: Surface): THREE.Vector3 {
    return SURFACE_CAM_UP[surface];
  }

  // Lerp camera up-vector between two surfaces (no allocation — mutates `out`).
  static lerpCamUp(
    from: Surface,
    to: Surface,
    t: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    return out.lerpVectors(SURFACE_CAM_UP[from], SURFACE_CAM_UP[to], t).normalize();
  }

  // Returns true if the given lateral offset is within bounds (not fallen off surface).
  static isLateralInBounds(lateralOffset: number): boolean {
    return lateralOffset >= -W && lateralOffset <= W;
  }

  // Returns true if the given world position is inside the tunnel volume.
  static isInTunnel(x: number, y: number): boolean {
    return Math.abs(x) <= W + 0.5 && Math.abs(y) <= W + 0.5;
  }

  // Clamp lateral offset to valid range
  static clampLateral(offset: number): number {
    return Math.max(-W, Math.min(W, offset));
  }

  // Returns which surface a world-space point is closest to (used for gap fall detection)
  static nearestSurface(x: number, y: number): Surface {
    const absX = Math.abs(x);
    const absY = Math.abs(y);
    if (absY >= absX) {
      return y < 0 ? Surface.FLOOR : Surface.CEILING;
    }
    return x > 0 ? Surface.RIGHT : Surface.LEFT;
  }
}
