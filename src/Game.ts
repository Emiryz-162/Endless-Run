import * as THREE from 'three';
import { GameLoop } from './core/GameLoop';
import { Renderer } from './rendering/Renderer';
import { CameraController } from './rendering/CameraController';
import { InputManager } from './input/InputManager';
import { PlayerController } from './player/PlayerController';
import { SurfaceSystem } from './player/SurfaceSystem';
import { ChunkManager } from './world/ChunkManager';
import { DifficultyManager } from './world/DifficultyManager';
import { PatternLibrary } from './world/PatternLibrary';
import { HUD } from './ui/HUD';
import { GamePhase, Surface } from './types';

// Top-level orchestrator. Owns all systems, drives the state machine.
// Nothing outside this class wires systems together.

export class Game {
  private phase: GamePhase = GamePhase.PLAYING;

  private readonly loop:       GameLoop;
  private readonly renderer:   Renderer;
  private readonly camera:     CameraController;
  private readonly input:      InputManager;
  private readonly difficulty: DifficultyManager;
  private readonly chunks:     ChunkManager;
  private readonly player:     PlayerController;
  private readonly hud:        HUD;

  // Placeholder player mesh (yellow cube)
  private readonly playerMesh: THREE.Mesh;

  // Reusable quaternion to avoid allocation in hot path
  private readonly _playerQuat = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement) {
    this.loop       = new GameLoop();
    this.renderer   = new Renderer(canvas);
    this.camera     = new CameraController(this.renderer.camera);
    this.input      = new InputManager();
    this.difficulty = new DifficultyManager();
    this.hud        = new HUD();

    const library = new PatternLibrary();
    this.chunks   = new ChunkManager(this.renderer.scene, library);
    this.player   = new PlayerController();

    // Placeholder player mesh
    const geo = new THREE.BoxGeometry(0.64, 0.64, 0.64);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffee44 });
    this.playerMesh = new THREE.Mesh(geo, mat);
    this.renderer.scene.add(this.playerMesh);

    // Snap camera before first frame
    this.camera.snap(this.player.state);

    // Start immediately in PLAYING (no menu for prototype)
    this.loop.start((dt) => this.tick(dt));
  }

  private tick(dt: number): void {
    const input = this.input.poll();

    switch (this.phase) {
      case GamePhase.PLAYING:
        this.tickPlaying(dt, input);
        break;

      case GamePhase.DEAD:
        if (input.restart) {
          this.phase = GamePhase.RESTART;
        }
        break;

      case GamePhase.RESTART:
        this.reset();
        this.phase = GamePhase.PLAYING;
        break;
    }

    this.input.clearOneShot();
    this.renderer.render();
  }

  private tickPlaying(dt: number, input: ReturnType<InputManager['poll']>): void {
    this.difficulty.update(dt);
    const diff = this.difficulty.params;

    // Update player movement + collision
    this.player.update(dt, input, diff, this.chunks);
    this.player.advanceTransition(dt);

    const state = this.player.state;

    // Spawn/despawn chunks based on player Z position
    this.chunks.update(state.z, diff);

    // Sync player mesh position
    this.playerMesh.position.set(state.x, state.y, state.z);

    // Sync player mesh rotation (slerp during surface transition)
    this.syncPlayerRotation(state.surface, state.targetSurface, state.surfaceT);

    // Update camera follow
    this.camera.update(dt, state);

    // Update HUD overlay
    this.hud.update(state, diff.speed);

    // Death check
    if (!state.isAlive) {
      this.phase = GamePhase.DEAD;
      this.hud.showGameOver(Math.floor(state.distanceTraveled));
      // AUDIO HOOK: playDeathSound()
    }
  }

  private syncPlayerRotation(
    surface: Surface,
    targetSurface: Surface,
    t: number,
  ): void {
    if (t >= 1) {
      this.playerMesh.quaternion.copy(SurfaceSystem.quaternionForSurface(surface));
    } else {
      SurfaceSystem.slerpQuaternion(surface, targetSurface, t, this._playerQuat);
      this.playerMesh.quaternion.copy(this._playerQuat);
    }
  }

  private reset(): void {
    this.difficulty.reset();
    this.chunks.reset();
    this.player.reset();
    this.hud.reset();
    this.camera.snap(this.player.state);
    // AUDIO HOOK: onRestart()
  }
}
