import * as THREE from 'three';
import { Surface } from '../types';
import { ChunkManager } from '../world/ChunkManager';
import { CONFIG } from '../config';
import { SurfaceSystem } from './SurfaceSystem';

export interface SurfaceContact {
  surface: Surface;
  lateral: number;
  distance: number;
}

export class CollisionSystem {
  hasSolidTile(chunks: ChunkManager, z: number, surface: Surface, lateral: number): boolean {
    const tile = chunks.getTileAt(z, surface, lateral);
    return tile !== null && tile.hasTile;
  }

  resolveSolidPenetration(
    chunks: ChunkManager,
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    z: number,
    radius: number,
  ): void {
    for (let s = 0; s < 4; s++) {
      const surface = s as Surface;
      const lateral = SurfaceSystem.lateralFromWorld(surface, position.x, position.y);
      if (!this.hasSolidTile(chunks, z, surface, lateral)) continue;

      const distance = SurfaceSystem.distanceToSurface(surface, position.x, position.y);
      if (distance >= radius) continue;

      const correction = radius - distance;
      const normal = SurfaceSystem.inwardNormal(surface);
      position.x += normal.x * correction;
      position.y += normal.y * correction;

      const normalVelocity = velocity.x * normal.x + velocity.y * normal.y;
      if (normalVelocity < 0) {
        velocity.x -= normal.x * normalVelocity;
        velocity.y -= normal.y * normalVelocity;
      }
    }
  }

  findLandingContact(
    chunks: ChunkManager,
    previousPosition: THREE.Vector3,
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    z: number,
    radius: number,
    preferredSurface: Surface,
    out: SurfaceContact,
    requireCrossing: boolean,
  ): boolean {
    let found = false;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < 4; i++) {
      const surface = ((preferredSurface + i) % 4) as Surface;
      const lateral = SurfaceSystem.lateralFromWorld(surface, position.x, position.y);
      if (!this.hasSolidTile(chunks, z, surface, lateral)) continue;

      const distance = SurfaceSystem.distanceToSurface(surface, position.x, position.y);
      if (distance > radius + CONFIG.LANDING_SNAP_DISTANCE) continue;
      if (distance < radius - CONFIG.MAX_LANDING_PENETRATION) continue;

      if (requireCrossing) {
        const previousDistance = SurfaceSystem.distanceToSurface(surface, previousPosition.x, previousPosition.y);
        const crossedIntoSupport =
          previousDistance > radius &&
          distance <= radius + CONFIG.LANDING_SNAP_DISTANCE;
        if (!crossedIntoSupport) continue;
      }

      const normal = SurfaceSystem.inwardNormal(surface);
      const normalVelocity = velocity.x * normal.x + velocity.y * normal.y;
      if (normalVelocity > CONFIG.LANDING_SEPARATION_SPEED_MAX) continue;

      if (distance < bestDistance) {
        bestDistance = distance;
        out.surface = surface;
        out.lateral = lateral;
        out.distance = distance;
        found = true;
      }
    }

    return found;
  }

  checkObstacle(
    chunks: ChunkManager,
    z: number,
    surface: Surface,
    lateral: number,
    heightAboveSurface: number,
  ): boolean {
    return chunks.checkObstacleHit(z, surface, lateral, heightAboveSurface);
  }

  isTileBacksideDeadzone(
    chunks: ChunkManager,
    z: number,
    x: number,
    y: number,
    radius: number,
  ): boolean {
    const startDepth = CONFIG.PLAYER_MODEL_HEIGHT * CONFIG.DEADZONE_TILE_START_RABBIT_HEIGHTS;
    const endDepth = CONFIG.PLAYER_MODEL_HEIGHT * CONFIG.DEADZONE_SURFACE_RABBIT_HEIGHTS;

    for (let s = 0; s < 4; s++) {
      const surface = s as Surface;
      const lateral = SurfaceSystem.lateralFromWorld(surface, x, y);
      if (!this.hasSolidTile(chunks, z, surface, lateral)) continue;

      const distance = SurfaceSystem.distanceToSurface(surface, x, y);
      const colliderOuterDistance = distance - radius;
      const outsideDepth = -colliderOuterDistance;
      if (outsideDepth >= startDepth && outsideDepth <= endDepth) {
        return true;
      }
    }

    return false;
  }

  isKillVolume(x: number, y: number, radius: number): boolean {
    const deadzoneOffset = CONFIG.PLAYER_MODEL_HEIGHT * CONFIG.DEADZONE_SURFACE_RABBIT_HEIGHTS;
    const deadzonePlaneDistance = CONFIG.TUNNEL_HALF_WIDTH + deadzoneOffset;
    const touchedDeadzone =
      Math.abs(x) + radius >= deadzonePlaneDistance ||
      Math.abs(y) + radius >= deadzonePlaneDistance;
    if (touchedDeadzone) return true;

    // Outer failsafe remains in place for out-of-bounds escapes.
    const hardLimit = CONFIG.TUNNEL_HALF_WIDTH + CONFIG.KILL_ZONE_EXTRA_DISTANCE;
    return Math.abs(x) > hardLimit || Math.abs(y) > hardLimit;
  }
}
