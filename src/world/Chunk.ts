import * as THREE from 'three';
import { ChunkData, Surface } from '../types';
import { CONFIG } from '../config';

const W  = CONFIG.TUNNEL_HALF_WIDTH;   // 4.5
const CL = CONFIG.CHUNK_LENGTH;        // 20
const N  = CONFIG.TILES_PER_CHUNK;     // 5
const TW = (W * 2) / N;               // lateral strip width = 0.9

// Tile slab thickness (thin dimension perpendicular to surface)
const SLAB = 0.18;
// Obstacle half-height above tile surface
const OBS_HALF = 0.5;

// Running surface tile colors — distinct per surface for debug readability
const TILE_COLORS = [
  CONFIG.COLOR.FLOOR,      // FLOOR   — blue
  CONFIG.COLOR.WALL_RIGHT, // RIGHT   — purple
  CONFIG.COLOR.CEILING,    // CEILING — green
  CONFIG.COLOR.WALL_LEFT,  // LEFT    — orange
];

// Dark backdrop colors for tunnel walls
const BACKDROP_COLORS = [
  CONFIG.COLOR.BACKDROP_FLOOR,
  CONFIG.COLOR.BACKDROP_RIGHT,
  CONFIG.COLOR.BACKDROP_CEILING,
  CONFIG.COLOR.BACKDROP_LEFT,
];

// Backdrop PlaneGeometry rotation+position for each surface (in chunk-local space)
// Each backdrop is a full-surface panel at the tunnel wall position.
interface BackdropConfig { px: number; py: number; pz: number; rx: number; ry: number; rz: number; }
const BACKDROP_CFG: BackdropConfig[] = [
  { px:  0,  py: -(W + 0.02), pz: -CL / 2, rx: -Math.PI / 2, ry: 0,            rz: 0 }, // FLOOR
  { px:  W + 0.02, py:  0,    pz: -CL / 2, rx: 0,            ry:  Math.PI / 2, rz: 0 }, // RIGHT
  { px:  0,  py:  W + 0.02,  pz: -CL / 2, rx:  Math.PI / 2, ry: 0,            rz: 0 }, // CEILING
  { px: -(W + 0.02), py: 0,  pz: -CL / 2, rx: 0,            ry: -Math.PI / 2, rz: 0 }, // LEFT
];

export class Chunk {
  readonly group:          THREE.Group;
  readonly tileMeshes:     THREE.Mesh[][];  // [4 surfaces][N strips]
  readonly obstacleMeshes: THREE.Mesh[];    // N obstacle slots
  readonly backdropMeshes: THREE.Mesh[];    // 4 permanent wall panels

  data:     ChunkData | null = null;
  worldZ:   number   = 0;
  isActive: boolean  = false;
  index:    number   = -1;

  constructor(
    tileGeo:     THREE.BoxGeometry,
    tileMats:    THREE.MeshLambertMaterial[],
    obstacleGeo: THREE.BoxGeometry,
    obstacleMat: THREE.MeshLambertMaterial,
    backdropGeo: THREE.PlaneGeometry,
    backdropMats: THREE.MeshLambertMaterial[],
  ) {
    this.group          = new THREE.Group();
    this.tileMeshes     = [];
    this.obstacleMeshes = [];
    this.backdropMeshes = [];

    // ── Tile strip meshes ─────────────────────────────────────────────────
    for (let s = 0; s < 4; s++) {
      this.tileMeshes[s] = [];
      for (let t = 0; t < N; t++) {
        const mesh = new THREE.Mesh(tileGeo, tileMats[s]);
        mesh.visible = false;
        this.group.add(mesh);
        this.tileMeshes[s].push(mesh);
      }
    }

    // ── Obstacle meshes ───────────────────────────────────────────────────
    for (let i = 0; i < N; i++) {
      const mesh = new THREE.Mesh(obstacleGeo, obstacleMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.obstacleMeshes.push(mesh);
    }

    // ── Backdrop panels (always visible when chunk is active) ─────────────
    // These give the tunnel its visual square cross-section.
    for (let s = 0; s < 4; s++) {
      const mesh = new THREE.Mesh(backdropGeo, backdropMats[s]);
      const cfg  = BACKDROP_CFG[s];
      mesh.position.set(cfg.px, cfg.py, cfg.pz);
      mesh.rotation.set(cfg.rx, cfg.ry, cfg.rz);
      this.group.add(mesh);
      this.backdropMeshes.push(mesh);
    }
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  activate(data: ChunkData, worldZ: number, scene: THREE.Scene): void {
    this.data     = data;
    this.worldZ   = worldZ;
    this.index    = data.index;
    this.isActive = true;

    this.group.position.z = worldZ;
    this.applyData();
    scene.add(this.group);
  }

  deactivate(scene: THREE.Scene): void {
    this.isActive = false;
    this.data     = null;
    scene.remove(this.group);

    for (let s = 0; s < 4; s++) {
      for (let t = 0; t < N; t++) {
        this.tileMeshes[s][t].visible = false;
      }
    }
    for (const obs of this.obstacleMeshes) obs.visible = false;
    // backdropMeshes: hidden with group via scene.remove — no extra work needed
  }

  // ── Private: tile/obstacle placement ──────────────────────────────────────

  private applyData(): void {
    if (!this.data) return;
    let obsIdx = 0;

    for (let s = 0; s < 4; s++) {
      const surface  = s as Surface;
      const surfData = this.data.surfaces[s];

      for (let t = 0; t < N; t++) {
        const tile = surfData[t];
        const mesh = this.tileMeshes[s][t];

        if (!tile.hasTile) {
          mesh.visible = false;
          continue;
        }

        mesh.visible = true;

        // BUG FIX: lateral and Z are INDEPENDENT.
        // lateral = position of strip t along the surface's lateral axis.
        // localZ  = always the center of the chunk depth (fixed).
        const lateral = -W + TW * 0.5 + t * TW;   // strip center along lateral axis
        const localZ  = -CL / 2;                    // fixed: chunk center along Z

        this.placeTile(mesh, surface, lateral, localZ);

        if (tile.obstacleType >= 0 && obsIdx < this.obstacleMeshes.length) {
          const obs = this.obstacleMeshes[obsIdx++];
          obs.visible = true;
          this.placeObstacle(obs, surface, lateral, localZ);
        }
      }
    }

    for (let i = obsIdx; i < this.obstacleMeshes.length; i++) {
      this.obstacleMeshes[i].visible = false;
    }
  }

  // Place a tile strip on a surface.
  // The shared tileGeo is BoxGeometry(TW-0.08, SLAB, CL-0.05) — flat slab in XZ.
  // Each surface rotates it 90° increments around Z so the slab lies on the wall.
  private placeTile(
    mesh: THREE.Mesh,
    surface: Surface,
    lateral: number,
    localZ: number,
  ): void {
    switch (surface) {
      case Surface.FLOOR:
        // Slab lies flat: wide in X (lateral), thin in Y, deep in Z.
        // Surface at Y = -W. Tile center at Y = -W + SLAB/2.
        mesh.position.set(lateral, -W + SLAB / 2, localZ);
        mesh.rotation.set(0, 0, 0);
        break;

      case Surface.RIGHT:
        // Slab rotated -90° around Z: wide in Y (lateral), thin in X, deep in Z.
        // Surface at X = +W. Tile center at X = W - SLAB/2.
        mesh.position.set(W - SLAB / 2, lateral, localZ);
        mesh.rotation.set(0, 0, -Math.PI / 2);
        break;

      case Surface.CEILING:
        // Slab rotated 180°: wide in -X (lateral mirrored), thin in -Y, deep in Z.
        // Surface at Y = +W. Tile center at Y = W - SLAB/2.
        // -lateral keeps CW consistency from player's perspective when upside-down.
        mesh.position.set(-lateral, W - SLAB / 2, localZ);
        mesh.rotation.set(0, 0, Math.PI);
        break;

      case Surface.LEFT:
        // Slab rotated +90° around Z: wide in -Y (lateral mirrored), thin in X, deep in Z.
        // Surface at X = -W. Tile center at X = -W + SLAB/2.
        mesh.position.set(-W + SLAB / 2, -lateral, localZ);
        mesh.rotation.set(0, 0, Math.PI / 2);
        break;
    }
  }

  // Place an obstacle on a tile (resting on the tile surface, pointing inward).
  private placeObstacle(
    mesh: THREE.Mesh,
    surface: Surface,
    lateral: number,
    localZ: number,
  ): void {
    // Obstacle is a cube BoxGeometry(side, side, side) — same from all angles.
    switch (surface) {
      case Surface.FLOOR:
        mesh.position.set(lateral, -W + SLAB + OBS_HALF, localZ);
        mesh.rotation.set(0, 0, 0);
        break;
      case Surface.RIGHT:
        mesh.position.set(W - SLAB - OBS_HALF, lateral, localZ);
        mesh.rotation.set(0, 0, -Math.PI / 2);
        break;
      case Surface.CEILING:
        mesh.position.set(-lateral, W - SLAB - OBS_HALF, localZ);
        mesh.rotation.set(0, 0, Math.PI);
        break;
      case Surface.LEFT:
        mesh.position.set(-W + SLAB + OBS_HALF, -lateral, localZ);
        mesh.rotation.set(0, 0, Math.PI / 2);
        break;
    }
  }

  // ── Static factory ─────────────────────────────────────────────────────────

  static createSharedAssets(): {
    tileGeo:      THREE.BoxGeometry;
    tileMats:     THREE.MeshLambertMaterial[];
    obstacleGeo:  THREE.BoxGeometry;
    obstacleMat:  THREE.MeshLambertMaterial;
    backdropGeo:  THREE.PlaneGeometry;
    backdropMats: THREE.MeshLambertMaterial[];
  } {
    // BUG FIX: depth = CL (full chunk length), not TD (which was chunk/N = 2 units).
    // Each strip spans the entire chunk depth so tile rows are continuous, not diagonal.
    const tileGeo = new THREE.BoxGeometry(TW - 0.08, SLAB, CL - 0.05);

    const tileMats = TILE_COLORS.map(color =>
      new THREE.MeshLambertMaterial({ color })
    );

    // Obstacle: uniform cube, visible from all surfaces
    const side = TW * 0.75;
    const obstacleGeo = new THREE.BoxGeometry(side, side, side);
    const obstacleMat = new THREE.MeshLambertMaterial({ color: CONFIG.COLOR.OBSTACLE });

    // Backdrop: full-surface plane (W*2 wide, CL deep)
    const backdropGeo  = new THREE.PlaneGeometry(W * 2, CL);
    const backdropMats = BACKDROP_COLORS.map(color =>
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })
    );

    return { tileGeo, tileMats, obstacleGeo, obstacleMat, backdropGeo, backdropMats };
  }
}
