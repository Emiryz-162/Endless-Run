import { PlayerState } from '../types';
import { ChunkManager } from '../world/ChunkManager';
import { CONFIG } from '../config';

export class CollisionSystem {
  // Returns true if the tile directly under the player's feet is a gap.
  checkGap(state: PlayerState, chunks: ChunkManager): boolean {
    if (state.height > 0.5) return false;  // airborne

    const tile = chunks.getTileAt(state.z, state.surface, state.lateralOffset);
    if (tile === null) return false;  // no chunk data = assume solid (safety)
    return !tile.hasTile;
  }

  // Returns true if the player is standing on a tile that has an obstacle.
  checkObstacle(state: PlayerState, chunks: ChunkManager): boolean {
    const chunk = chunks.getChunkAt(state.z);
    if (!chunk || !chunk.data) return false;

    const tile = chunks.getTileAt(state.z, state.surface, state.lateralOffset);
    if (!tile || tile.obstacleType < 0) return false;

    if (state.height > 1.6) return false;  // jumped over obstacle

    return true;
  }

  // Returns true if the player has fallen completely out of the tunnel.
  checkFallOut(state: PlayerState): boolean {
    const W = CONFIG.TUNNEL_HALF_WIDTH;
    return state.height < -(W * 2 + 1);
  }
}
