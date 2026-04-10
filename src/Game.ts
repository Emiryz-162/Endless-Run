import { GameLoop } from './core/GameLoop';
import { Renderer } from './rendering/Renderer';
import { CameraController } from './rendering/CameraController';
import { PlayerVisual } from './rendering/PlayerVisual';
import { InputManager } from './input/InputManager';
import { PlayerController } from './player/PlayerController';
import { ChunkManager } from './world/ChunkManager';
import { DifficultyManager } from './world/DifficultyManager';
import { PatternLibrary } from './world/PatternLibrary';
import { HUD } from './ui/HUD';
import { DeathCause, GamePhase, PlayerState } from './types';
import { PerfSampler } from './core/PerfSampler';
import { SurfaceSystem } from './player/SurfaceSystem';
import { CONFIG } from './config';
import { AudioManager } from './audio/AudioManager';
import { GameSettings } from './settings/GameSettings';
import { SettingsModal } from './ui/SettingsModal';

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
  private readonly playerVisual: PlayerVisual;
  private readonly hud:        HUD;
  private readonly settings:   GameSettings;
  private readonly audio:      AudioManager;
  private readonly perf: PerfSampler;
  private lastPlayerState: PlayerState;
  private deathSequenceTimer = 0;
  private deathFallVelocity = 0;
  private deathFallDirX = 0;
  private deathFallDirY = -1;
  private deathSpeedSnapshot = 0;
  private deathShouldFall = true;

  constructor(canvas: HTMLCanvasElement) {
    this.loop       = new GameLoop();
    this.renderer   = new Renderer(canvas);
    this.camera     = new CameraController(this.renderer.camera);
    this.input      = new InputManager();
    this.difficulty = new DifficultyManager();
    this.hud        = new HUD();
    this.settings   = new GameSettings();
    new SettingsModal(this.settings);
    this.audio      = new AudioManager(this.settings);
    this.perf       = new PerfSampler();

    const library = new PatternLibrary();
    this.chunks   = new ChunkManager(this.renderer.scene, library);
    this.player   = new PlayerController();
    this.playerVisual = new PlayerVisual(this.renderer.scene);
    this.lastPlayerState = this.player.state;
    this.playerVisual.syncFromState(this.lastPlayerState);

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

      case GamePhase.DYING:
        this.tickDying(dt);
        break;

      case GamePhase.DEAD:
        if (input.restart || input.jump) {
          this.settings.triggerHaptic('light');
          this.audio.playRestart();
          this.phase = GamePhase.RESTART;
        }
        break;

      case GamePhase.RESTART:
        this.reset();
        this.phase = GamePhase.PLAYING;
        break;
    }

    this.playerVisual.update(dt, this.lastPlayerState, this.phase);
    this.input.clearOneShot();
    this.renderer.render();

    const perfSnapshot = this.perf.sample(
      dt,
      this.renderer.renderer.info.render.calls,
      this.chunks.activeChunkCount,
    );
    this.hud.updatePerf(perfSnapshot);
  }

  private tickPlaying(dt: number, input: ReturnType<InputManager['poll']>): void {
    const previousState = this.lastPlayerState;
    this.difficulty.update(dt);
    const diff = this.difficulty.params;

    // Update player movement + collision
    this.player.update(dt, input, diff, this.chunks);
    this.player.advanceTransition(dt);

    const state = this.player.state;
    this.playMovementSfx(previousState, state);
    this.lastPlayerState = state;

    // Spawn/despawn chunks based on player Z position
    this.chunks.update(state.z, diff, dt);

    // Sync player visual transform/orientation
    this.playerVisual.syncFromState(state);

    // Update camera follow
    this.camera.update(dt, state);

    // Update HUD overlay
    this.hud.update(state, diff.speed);

    // Death check
    if (!state.isAlive) {
      this.startDeathSequence(state, diff.speed);
    }
  }

  private startDeathSequence(state: PlayerState, speed: number): void {
    this.phase = GamePhase.DYING;
    this.deathSequenceTimer = 0;
    this.deathFallVelocity = 0;
    this.deathSpeedSnapshot = speed;
    this.deathShouldFall = state.deathCause !== DeathCause.OBSTACLE;

    const inward = SurfaceSystem.inwardNormal(state.surface);
    this.deathFallDirX = -inward.x;
    this.deathFallDirY = -inward.y;
    this.settings.triggerHaptic(state.deathCause === DeathCause.OBSTACLE ? 'heavy' : 'error');
    this.audio.playDeath(state.deathCause);
  }

  private tickDying(dt: number): void {
    this.deathSequenceTimer += dt;

    if (this.deathSequenceTimer < CONFIG.DEATH_SEQUENCE_DURATION_SECONDS) {
      if (this.deathShouldFall) {
        this.deathFallVelocity = Math.min(
          CONFIG.DEATH_FALL_MAX_SPEED,
          this.deathFallVelocity + CONFIG.DEATH_FALL_ACCEL * dt,
        );

        this.lastPlayerState = {
          ...this.lastPlayerState,
          x: this.lastPlayerState.x + this.deathFallDirX * this.deathFallVelocity * dt,
          y: this.lastPlayerState.y + this.deathFallDirY * this.deathFallVelocity * dt,
        };
      }

      this.playerVisual.syncFromState(this.lastPlayerState);
      this.camera.update(dt, this.lastPlayerState);
      this.hud.update(this.lastPlayerState, this.deathSpeedSnapshot);
      return;
    }

    this.phase = GamePhase.DEAD;
    this.settings.triggerHaptic('error');
    this.audio.playGameOver();
    this.hud.showGameOver(Math.floor(this.lastPlayerState.distanceTraveled));
  }

  private reset(): void {
    this.difficulty.reset();
    this.chunks.reset();
    this.player.reset();
    this.perf.reset();
    this.lastPlayerState = this.player.state;
    this.deathSequenceTimer = 0;
    this.deathFallVelocity = 0;
    this.deathFallDirX = 0;
    this.deathFallDirY = -1;
    this.deathSpeedSnapshot = 0;
    this.deathShouldFall = true;
    this.playerVisual.syncFromState(this.lastPlayerState);
    this.hud.reset();
    this.camera.snap(this.player.state);
  }

  private playMovementSfx(previous: PlayerState, current: PlayerState): void {
    if (!current.isAlive) return;

    const startedJump = previous.isGrounded && !current.isGrounded && current.jumpVelocity > 0.2;
    if (startedJump) {
      this.settings.triggerHaptic('light');
      this.audio.playJump();
    }

    const landed = !previous.isGrounded && current.isGrounded;
    if (landed) {
      this.settings.triggerHaptic('light');
      this.audio.playLand();
    }

    const startedSurfaceShift = current.surfaceT + 0.0001 < previous.surfaceT;
    if (startedSurfaceShift) {
      this.settings.triggerHaptic('medium');
      this.audio.playSurfaceShift();
    }
  }
}
