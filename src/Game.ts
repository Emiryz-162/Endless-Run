import { GameLoop } from './core/GameLoop';
import { Renderer } from './rendering/Renderer';
import { CameraController } from './rendering/CameraController';
import { PlayerVisual } from './rendering/PlayerVisual';
import { InputManager } from './input/InputManager';
import { PlayerController } from './player/PlayerController';
import { ChunkManager } from './world/ChunkManager';
import { DifficultyManager } from './world/DifficultyManager';
import { PatternLibrary } from './world/PatternLibrary';
import { HUD, HudEffectsState } from './ui/HUD';
import { DeathCause, DifficultyParams, GamePhase, PickupType, PlayerState } from './types';
import { PerfSampler } from './core/PerfSampler';
import { SurfaceSystem } from './player/SurfaceSystem';
import { CONFIG } from './config';
import { AudioManager } from './audio/AudioManager';
import { GameSettings } from './settings/GameSettings';
import { SettingsModal } from './ui/SettingsModal';
import { MainMenu } from './ui/MainMenu';
import { SpeedLinesOverlay } from './ui/SpeedLinesOverlay';

// Top-level orchestrator. Owns all systems, drives the state machine.
// Nothing outside this class wires systems together.

export class Game {
  private phase: GamePhase = GamePhase.MENU;

  private readonly loop:       GameLoop;
  private readonly renderer:   Renderer;
  private readonly camera:     CameraController;
  private readonly input:      InputManager;
  private readonly difficulty: DifficultyManager;
  private readonly chunks:     ChunkManager;
  private readonly player:     PlayerController;
  private readonly playerVisual: PlayerVisual;
  private readonly hud:        HUD;
  private readonly menu:       MainMenu;
  private readonly settings:   GameSettings;
  private readonly settingsModal: SettingsModal;
  private readonly audio:      AudioManager;
  private readonly perf: PerfSampler;
  private readonly speedLines: SpeedLinesOverlay;
  private readonly settingsButtonEl: HTMLButtonElement;
  private lastPlayerState: PlayerState;
  private deathSequenceTimer = 0;
  private deathFallVelocity = 0;
  private deathFallDirX = 0;
  private deathFallDirY = -1;
  private deathSpeedSnapshot = 0;
  private deathShouldFall = false;
  private deathUiShown = false;
  private deathFinalScore = 0;
  private shieldCharges = 0;
  private slowTimeTimer = 0;
  private miniDashTimer = 0;
  private pausedBySettings = false;
  private speedLineIntensity = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.loop       = new GameLoop();
    this.renderer   = new Renderer(canvas);
    this.camera     = new CameraController(this.renderer.camera);
    this.input      = new InputManager();
    this.difficulty = new DifficultyManager();
    this.hud        = new HUD();
    this.settings   = new GameSettings();
    this.audio      = new AudioManager(this.settings);
    this.settingsModal = new SettingsModal(
      this.settings,
      () => this.audio.playUiClick(),
      {
        onOpen: () => this.onSettingsOpened(),
        onClose: () => this.onSettingsClosed(),
        onMainMenu: () => this.returnToMenuFromSettings(),
      },
    );
    this.menu       = new MainMenu(
      () => this.startRunFromMenu(),
      () => {
        this.settingsModal.open();
      },
      () => this.audio.playUiClick(),
    );
    this.hud.setGameOverActions({
      onRestart: () => {
        this.audio.playUiClick();
        this.restartFromGameOver();
      },
      onMainMenu: () => {
        this.audio.playUiClick();
        this.returnToMenuFromGameOver();
      },
    });
    this.perf       = new PerfSampler();
    this.speedLines = new SpeedLinesOverlay();
    this.settingsButtonEl = document.getElementById('settings-button') as HTMLButtonElement;

    const library = new PatternLibrary();
    this.chunks   = new ChunkManager(this.renderer.scene, library);
    this.chunks.setObstacleRevealEnabled(false);
    this.player   = new PlayerController();
    this.playerVisual = new PlayerVisual(this.renderer.scene);
    this.lastPlayerState = this.player.state;
    this.playerVisual.syncFromState(this.lastPlayerState);

    // Snap camera before first frame
    this.camera.snap(this.player.state);
    this.enterMenu();
    this.loop.start((dt) => this.tick(dt));
  }

  private tick(dt: number): void {
    const input = this.input.poll();

    switch (this.phase) {
      case GamePhase.MENU:
        this.tickMenu(dt, input);
        this.speedLineIntensity = 0;
        break;

      case GamePhase.PLAYING:
        this.tickPlaying(dt, input);
        break;

      case GamePhase.PAUSED:
        this.tickPaused();
        this.speedLineIntensity = 0;
        break;

      case GamePhase.DYING:
        this.tickDying(dt);
        this.speedLineIntensity = 0;
        break;

      case GamePhase.DEAD:
        this.tickDead(dt, input);
        this.speedLineIntensity = 0;
        break;

      case GamePhase.RESTART:
        this.reset();
        this.phase = GamePhase.PLAYING;
        this.speedLineIntensity = 0;
        break;
    }

    if (this.phase !== GamePhase.PAUSED) {
      this.playerVisual.update(dt, this.lastPlayerState, this.phase);
    }
    this.input.clearOneShot();
    this.speedLines.update(dt, this.speedLineIntensity);
    this.renderer.render();

    const perfSnapshot = this.perf.sample(
      dt,
      this.renderer.renderer.info.render.calls,
      this.chunks.activeChunkCount,
    );
    this.hud.updatePerf(perfSnapshot);
  }

  private tickMenu(dt: number, input: ReturnType<InputManager['poll']>): void {
    this.playerVisual.syncFromState(this.lastPlayerState);
    this.camera.update(dt, this.lastPlayerState);

    if (input.jump || input.restart) {
      this.startRunFromMenu();
    }
  }

  private tickPaused(): void {
    // Intentional no-op: simulation is frozen while settings modal is open in-game.
  }

  private enterMenu(): void {
    this.phase = GamePhase.MENU;
    this.pausedBySettings = false;
    this.camera.setMenuRig(true);
    this.camera.setDeathFallFocus(false);
    this.camera.snap(this.lastPlayerState);
    this.settingsButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.hud.hideOverlay();
    this.hud.setVisible(false);
    this.menu.show();
  }

  private startRunFromMenu(): void {
    this.audio.playRestart();
    this.reset();
    this.settingsButtonEl.classList.add('ui-pending-entry');
    this.menu.hide();
    this.playInGameTopUiEntrance();
    this.camera.setMenuRig(false);
    this.pausedBySettings = false;
    this.phase = GamePhase.PLAYING;
  }

  private playInGameTopUiEntrance(): void {
    window.requestAnimationFrame(() => {
      this.hud.setVisible(true);
      this.settingsButtonEl.classList.remove('ui-drop-enter');
      // Force reflow so animation can replay on every run start.
      void this.settingsButtonEl.offsetHeight;
      this.settingsButtonEl.classList.remove('ui-pending-entry');
      this.settingsButtonEl.classList.add('ui-drop-enter');
    });
  }

  private restartFromGameOver(): void {
    this.audio.playRestart();
    this.hud.hideOverlay();
    this.pausedBySettings = false;
    this.phase = GamePhase.RESTART;
  }

  private returnToMenuFromGameOver(): void {
    this.audio.playRestart();
    this.reset();
    this.enterMenu();
  }

  private returnToMenuFromSettings(): void {
    this.pausedBySettings = false;
    this.reset();
    this.enterMenu();
  }

  private onSettingsOpened(): void {
    if (this.phase !== GamePhase.PLAYING) return;
    this.pausedBySettings = true;
    this.phase = GamePhase.PAUSED;
  }

  private onSettingsClosed(): void {
    if (this.phase !== GamePhase.PAUSED) return;
    if (!this.pausedBySettings) return;
    this.pausedBySettings = false;
    this.phase = GamePhase.PLAYING;
  }

  private tickPlaying(dt: number, input: ReturnType<InputManager['poll']>): void {
    const previousState = this.lastPlayerState;
    const wasSlowTimeActive = this.slowTimeTimer > 0;
    this.updatePickupTimers(dt);
    if (wasSlowTimeActive && this.slowTimeTimer <= 0) {
      this.audio.playSlowTimeEnd();
    }
    this.difficulty.update(dt);
    const diff = this.applyPickupDifficulty(this.difficulty.params);

    // Update player movement + collision
    this.player.setShieldReady(this.shieldCharges > 0);
    this.player.update(dt, input, diff, this.chunks);
    this.player.advanceTransition(dt);

    const state = this.player.state;
    const pendingPickup = state.collectedPickup;

    if (state.consumedShield && this.shieldCharges > 0) {
      this.shieldCharges = Math.max(0, this.shieldCharges - 1);
      this.settings.triggerHaptic('success');
      this.audio.playShieldBreak();
    }

    this.playMovementSfx(previousState, state);
    if (state.isAlive && pendingPickup >= 0) {
      this.applyCollectedPickup(pendingPickup, state);
    }
    this.audio.setShieldLoopActive(this.shieldCharges > 0);
    this.audio.setSlowTimeLoopActive(this.slowTimeTimer > 0);
    this.playerVisual.setShieldState(this.shieldCharges > 0, state.obstacleGhostSeconds > 0);
    this.lastPlayerState = state;

    // Spawn/despawn chunks based on player Z position
    this.chunks.update(state.z, diff, dt);

    // Sync player visual transform/orientation
    this.playerVisual.syncFromState(state);

    // Update camera follow
    this.camera.update(dt, state);

    // Update HUD overlay
    this.hud.update(state, diff.speed, this.buildHudEffectsState());
    this.speedLineIntensity = this.computeSpeedLineIntensity(diff.speed);

    // Death check
    if (!state.isAlive) {
      this.startDeathSequence(state, diff.speed);
    }
  }

  private startDeathSequence(state: PlayerState, speed: number): void {
    this.phase = GamePhase.DYING;
    this.clearActivePickupEffects();
    this.audio.stopPickupLoops();
    this.playerVisual.setShieldState(false, false);
    this.deathSequenceTimer = 0;
    this.deathFallVelocity = 0;
    this.deathSpeedSnapshot = speed;
    this.deathShouldFall = state.deathCause === DeathCause.FALL;
    this.deathUiShown = false;
    this.deathFinalScore = Math.floor(state.distanceTraveled);
    this.camera.setDeathFallFocus(this.deathShouldFall);

    const inward = SurfaceSystem.inwardNormal(state.surface);
    this.deathFallDirX = -inward.x;
    this.deathFallDirY = -inward.y;
    if (state.deathCause === DeathCause.OBSTACLE) {
      this.settings.triggerHaptic('heavy');
    }
    this.audio.playDeath(state.deathCause);
  }

  private tickDying(dt: number): void {
    this.deathSequenceTimer += dt;

    if (this.deathShouldFall) {
      this.advanceDeathFall(dt);

      const shouldFollowCamera = this.deathSequenceTimer < CONFIG.DEATH_CAMERA_FOLLOW_SECONDS;
      if (shouldFollowCamera) {
        this.camera.update(dt, this.lastPlayerState);
      }

      if (!this.deathUiShown && this.deathSequenceTimer >= CONFIG.FALL_GAME_OVER_SHOW_DELAY_SECONDS) {
        this.showGameOverUi();
      }

      this.playerVisual.syncFromState(this.lastPlayerState);
      this.hud.update(this.lastPlayerState, this.deathSpeedSnapshot, this.buildHudEffectsState());

      if (this.deathSequenceTimer >= CONFIG.DEATH_CAMERA_FOLLOW_SECONDS) {
        if (!this.deathUiShown) this.showGameOverUi();
        this.phase = GamePhase.DEAD;
      }
      return;
    }

    if (this.deathSequenceTimer < CONFIG.DEATH_SEQUENCE_DURATION_SECONDS) {
      this.playerVisual.syncFromState(this.lastPlayerState);
      this.camera.update(dt, this.lastPlayerState);
      this.hud.update(this.lastPlayerState, this.deathSpeedSnapshot, this.buildHudEffectsState());
      return;
    }

    this.showGameOverUi();
    this.phase = GamePhase.DEAD;
  }

  private tickDead(dt: number, input: ReturnType<InputManager['poll']>): void {
    if (this.deathShouldFall) {
      this.advanceDeathFall(dt);
      this.playerVisual.syncFromState(this.lastPlayerState);
    }

    if (input.restart || input.jump) {
      this.restartFromGameOver();
    }
  }

  private advanceDeathFall(dt: number): void {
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

  private showGameOverUi(): void {
    if (this.deathUiShown) return;
    this.settings.triggerHaptic('error');
    this.audio.playGameOver();
    this.submitFinalScore(this.deathFinalScore);
    this.hud.showGameOver(this.deathFinalScore);
    this.deathUiShown = true;
  }

  private reset(): void {
    this.difficulty.reset();
    this.chunks.reset();
    this.player.reset();
    this.perf.reset();
    this.clearAllPickupState();
    this.lastPlayerState = this.player.state;
    this.deathSequenceTimer = 0;
    this.deathFallVelocity = 0;
    this.deathFallDirX = 0;
    this.deathFallDirY = -1;
    this.deathSpeedSnapshot = 0;
    this.deathShouldFall = false;
    this.deathUiShown = false;
    this.deathFinalScore = 0;
    this.pausedBySettings = false;
    this.speedLineIntensity = 0;
    this.camera.setDeathFallFocus(false);
    this.playerVisual.syncFromState(this.lastPlayerState);
    this.playerVisual.setShieldState(false, false);
    this.audio.stopPickupLoops();
    this.hud.reset();
    this.camera.snap(this.player.state);
  }

  private updatePickupTimers(dt: number): void {
    if (this.slowTimeTimer > 0) {
      this.slowTimeTimer = Math.max(0, this.slowTimeTimer - dt);
    }
    if (this.miniDashTimer > 0) {
      this.miniDashTimer = Math.max(0, this.miniDashTimer - dt);
    }
  }

  private applyPickupDifficulty(base: DifficultyParams): DifficultyParams {
    let speedMultiplier = 1;
    if (this.slowTimeTimer > 0) {
      speedMultiplier *= CONFIG.PICKUPS.SLOW_TIME_SPEED_MULTIPLIER;
    }
    if (this.miniDashTimer > 0) {
      speedMultiplier *= CONFIG.PICKUPS.DASH_SPEED_MULTIPLIER;
    }

    return {
      ...base,
      speed: base.speed * speedMultiplier,
      lateralSpeed: base.lateralSpeed * speedMultiplier,
    };
  }

  private applyCollectedPickup(pickup: PickupType | -1, state: PlayerState): void {
    if (pickup < 0) return;

    this.settings.triggerHaptic('medium');
    if (pickup === PickupType.SHIELD) {
      this.shieldCharges = Math.min(CONFIG.PICKUPS.SHIELD_MAX_CHARGES, this.shieldCharges + 1);
      this.audio.playShieldPickup();
      return;
    }

    if (pickup === PickupType.SLOW_TIME) {
      this.slowTimeTimer = CONFIG.PICKUPS.SLOW_TIME_DURATION_SECONDS;
      this.audio.playSlowTimePickup();
      return;
    }

    if (pickup === PickupType.OBSTACLE_REVEAL) {
      // Obstacle-reveal feature is intentionally disabled for now.
      return;
    }

    if (pickup === PickupType.MINI_DASH) {
      this.miniDashTimer = CONFIG.PICKUPS.DASH_DURATION_SECONDS;
      this.playerVisual.triggerRocketPickupBurst(state);
      this.audio.playMiniDashPickup();
    }
  }

  private buildHudEffectsState(): HudEffectsState {
    return {
      shieldCharges: this.shieldCharges,
      slowTimeSeconds: this.slowTimeTimer,
      revealSeconds: 0,
      dashSeconds: this.miniDashTimer,
    };
  }

  private clearActivePickupEffects(): void {
    this.slowTimeTimer = 0;
    this.miniDashTimer = 0;
    this.chunks.setObstacleRevealEnabled(false);
  }

  private clearAllPickupState(): void {
    this.shieldCharges = 0;
    this.clearActivePickupEffects();
  }

  private playMovementSfx(previous: PlayerState, current: PlayerState): void {
    if (!current.isAlive) return;

    const startedJump = previous.isGrounded && !current.isGrounded && current.jumpVelocity > 0.2;
    if (startedJump) {
      this.audio.playJump();
    }

    const landed = !previous.isGrounded && current.isGrounded;
    if (landed) {
      this.audio.playLand();
    }

    const startedSurfaceShift = current.surfaceT + 0.0001 < previous.surfaceT;
    if (startedSurfaceShift) {
      this.audio.playSurfaceShift();
    }
  }

  private submitFinalScore(score: number): void {
    const w = window as Window & { submitScore?: (value: number) => void };
    if (typeof w.submitScore === 'function') {
      w.submitScore(score);
    }
  }

  private computeSpeedLineIntensity(speed: number): number {
    const minSpeed = CONFIG.DIFFICULTY.SPEED_MIN * CONFIG.PICKUPS.SLOW_TIME_SPEED_MULTIPLIER;
    const maxSpeed = CONFIG.DIFFICULTY.SPEED_MAX * CONFIG.PICKUPS.DASH_SPEED_MULTIPLIER;
    const span = Math.max(0.001, maxSpeed - minSpeed);
    const normalized = (speed - minSpeed) / span;
    return Math.max(0, Math.min(1, normalized));
  }
}
