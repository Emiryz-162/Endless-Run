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

  private isSolidTileIndex(chunks: ChunkManager, z: number, surface: Surface, index: number): boolean {
    if (index < 0 || index >= CONFIG.TILES_PER_CHUNK) return false;
    const halfWidth = CONFIG.TUNNEL_HALF_WIDTH;
    const tileWidth = (halfWidth * 2) / CONFIG.TILES_PER_CHUNK;
    const sampleLateral = -halfWidth + tileWidth * (index + 0.5);
    return this.hasSolidTile(chunks, z, surface, sampleLateral);
  }

  resolveSolidPenetration(
    chunks: ChunkManager,
    position: THREE.Vector3,
    previousPosition: THREE.Vector3,
    velocity: THREE.Vector3,
    z: number,
    radius: number,
    constrainedSurface: Surface | null = null,
  ): boolean {
    const slabThickness = CONFIG.TILE_VISUAL_THICKNESS;
    const slabMidDistance = -slabThickness * 0.5;
    const innerTargetDistance = radius;
    const outerTargetDistance = -slabThickness - radius;
    let hardSideBlock = false;

    for (let s = 0; s < 4; s++) {
      const surface = s as Surface;
      if (constrainedSurface !== null && surface !== constrainedSurface) continue;
      const lateral = SurfaceSystem.lateralFromWorld(surface, position.x, position.y);
      if (!this.hasSolidTile(chunks, z, surface, lateral)) continue;

      const distance = SurfaceSystem.distanceToSurface(surface, position.x, position.y);
      const previousDistance = SurfaceSystem.distanceToSurface(
        surface,
        previousPosition.x,
        previousPosition.y,
      );

      // Finite-thickness slab collision:
      // no influence outside the slab plus collider radius margins.
      if (distance >= innerTargetDistance) continue;
      if (distance <= outerTargetDistance) continue;

      const wasOutside = previousDistance < slabMidDistance;
      const targetDistance = wasOutside ? outerTargetDistance : innerTargetDistance;
      const rawCorrection = targetDistance - distance;
      const correction = Math.max(
        -CONFIG.MAX_SURFACE_RESOLVE_PENETRATION,
        Math.min(CONFIG.MAX_SURFACE_RESOLVE_PENETRATION, rawCorrection),
      );
      const normal = SurfaceSystem.inwardNormal(surface);
      position.x += normal.x * correction;
      position.y += normal.y * correction;

      const normalVelocity = velocity.x * normal.x + velocity.y * normal.y;
      if (!wasOutside && normalVelocity < 0) {
        velocity.x -= normal.x * normalVelocity;
        velocity.y -= normal.y * normalVelocity;
      } else if (wasOutside && normalVelocity > 0) {
        velocity.x -= normal.x * normalVelocity;
        velocity.y -= normal.y * normalVelocity;
      }

      // Exposed tile side faces: collide only where a solid tile meets a gap.
      // Internal seams between two solid neighboring tiles stay non-colliding.
      const lateralAxis = SurfaceSystem.lateralAxis(surface);
      let lateralNow = SurfaceSystem.lateralFromWorld(surface, position.x, position.y);
      const normalNow = SurfaceSystem.distanceToSurface(surface, position.x, position.y);
      if (normalNow <= outerTargetDistance || normalNow > innerTargetDistance) continue;

      const halfWidth = CONFIG.TUNNEL_HALF_WIDTH;
      const tileWidth = (halfWidth * 2) / CONFIG.TILES_PER_CHUNK;

      for (let boundaryIndex = 0; boundaryIndex <= CONFIG.TILES_PER_CHUNK; boundaryIndex++) {
        const boundary = -halfWidth + boundaryIndex * tileWidth;
        const leftSolid = this.isSolidTileIndex(chunks, z, surface, boundaryIndex - 1);
        const rightSolid = this.isSolidTileIndex(chunks, z, surface, boundaryIndex);
        if (leftSolid === rightSolid) continue;

        const boundaryDelta = lateralNow - boundary;
        const solidOnLeft = leftSolid;
        const insideSolidNow = solidOnLeft ? boundaryDelta < 0 : boundaryDelta > 0;
        const touchingWallFromGapSide = !insideSolidNow && Math.abs(boundaryDelta) < radius;
        if (!insideSolidNow && !touchingWallFromGapSide) continue;
        if (insideSolidNow) {
          hardSideBlock = true;
        }

        const targetLateral = solidOnLeft ? boundary + radius : boundary - radius;
        const lateralCorrection = targetLateral - lateralNow;
        position.x += lateralAxis.x * lateralCorrection;
        position.y += lateralAxis.y * lateralCorrection;
        lateralNow += lateralCorrection;

        // Prevent immediate re-entry into the side wall.
        const lateralVelocity = velocity.x * lateralAxis.x + velocity.y * lateralAxis.y;
        velocity.x -= lateralAxis.x * lateralVelocity;
        velocity.y -= lateralAxis.y * lateralVelocity;
        break;
      }
    }

    return hardSideBlock;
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

  isCurrentSurfaceDeadzone(surface: Surface, x: number, y: number, radius: number): boolean {
    const distance = SurfaceSystem.distanceToSurface(surface, x, y);
    const relativeHeight = distance - radius;
    return relativeHeight <= -CONFIG.ACTIVE_SURFACE_DEADZONE_DEPTH;
  }
}
