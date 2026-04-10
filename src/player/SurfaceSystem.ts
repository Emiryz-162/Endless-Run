import * as THREE from 'three';
import { Surface } from '../types';
import { CONFIG } from '../config';

// Static square-tunnel surface math used by player/camera systems.
const W = CONFIG.TUNNEL_HALF_WIDTH;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

const SURFACE_QUATERNIONS: Readonly<[THREE.Quaternion, THREE.Quaternion, THREE.Quaternion, THREE.Quaternion]> = [
  new THREE.Quaternion().setFromAxisAngle(Z_AXIS, 0),
  new THREE.Quaternion().setFromAxisAngle(Z_AXIS, -Math.PI / 2),
  new THREE.Quaternion().setFromAxisAngle(Z_AXIS, Math.PI),
  new THREE.Quaternion().setFromAxisAngle(Z_AXIS, Math.PI / 2),
];

// Inward normals point toward tunnel center.
const SURFACE_INWARD_NORMALS: Readonly<[THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(1, 0, 0),
];

// Tangent axis used for left/right motion on each surface.
const SURFACE_LATERAL_AXIS: Readonly<[THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, -1, 0),
];

export const SURFACE_NAMES: Readonly<string[]> = ['FLOOR', 'RIGHT', 'CEILING', 'LEFT'];

export class SurfaceSystem {
  static shift(surface: Surface, direction: 1 | -1): Surface {
    return ((surface + direction + 4) % 4) as Surface;
  }

  static worldPosition(
    surface: Surface,
    lateralOffset: number,
    height: number,
    z: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    switch (surface) {
      case Surface.FLOOR:
        return out.set(lateralOffset, -W + height, z);
      case Surface.RIGHT:
        return out.set(W - height, lateralOffset, z);
      case Surface.CEILING:
        return out.set(-lateralOffset, W - height, z);
      case Surface.LEFT:
        return out.set(-W + height, -lateralOffset, z);
    }
  }

  static quaternionForSurface(surface: Surface): THREE.Quaternion {
    return SURFACE_QUATERNIONS[surface];
  }

  static slerpQuaternion(
    from: Surface,
    to: Surface,
    t: number,
    out: THREE.Quaternion,
  ): THREE.Quaternion {
    return out.slerpQuaternions(SURFACE_QUATERNIONS[from], SURFACE_QUATERNIONS[to], t);
  }

  static camUpForSurface(surface: Surface): THREE.Vector3 {
    return SURFACE_INWARD_NORMALS[surface];
  }

  static lerpCamUp(
    from: Surface,
    to: Surface,
    t: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    return out.lerpVectors(SURFACE_INWARD_NORMALS[from], SURFACE_INWARD_NORMALS[to], t).normalize();
  }

  static inwardNormal(surface: Surface): THREE.Vector3 {
    return SURFACE_INWARD_NORMALS[surface];
  }

  static gravityDirection(surface: Surface, out: THREE.Vector3): THREE.Vector3 {
    const n = SURFACE_INWARD_NORMALS[surface];
    return out.set(-n.x, -n.y, -n.z);
  }

  static lateralAxis(surface: Surface): THREE.Vector3 {
    return SURFACE_LATERAL_AXIS[surface];
  }

  static lateralFromWorld(surface: Surface, x: number, y: number): number {
    switch (surface) {
      case Surface.FLOOR:
        return x;
      case Surface.RIGHT:
        return y;
      case Surface.CEILING:
        return -x;
      case Surface.LEFT:
        return -y;
    }
  }

  static distanceToSurface(surface: Surface, x: number, y: number): number {
    switch (surface) {
      case Surface.FLOOR:
        return y + W;
      case Surface.RIGHT:
        return W - x;
      case Surface.CEILING:
        return W - y;
      case Surface.LEFT:
        return x + W;
    }
  }

  static clampLateral(offset: number, margin = 0): number {
    const limit = W - margin;
    return Math.max(-limit, Math.min(limit, offset));
  }

  static nearestSurface(x: number, y: number): Surface {
    const absX = Math.abs(x);
    const absY = Math.abs(y);
    if (absY >= absX) {
      return y < 0 ? Surface.FLOOR : Surface.CEILING;
    }
    return x > 0 ? Surface.RIGHT : Surface.LEFT;
  }
}
