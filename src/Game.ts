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
import {
  DeathCause,
  DifficultyParams,
  GamePhase,
  InputFrame,
  PickupType,
  PlayerCharacterId,
  PlayerState,
  Surface,
} from './types';
import { PerfSampler } from './core/PerfSampler';
import { SurfaceSystem } from './player/SurfaceSystem';
import { CONFIG } from './config';
import { AudioManager } from './audio/AudioManager';
import { GameSettings, GraphicsQuality } from './settings/GameSettings';
import { SettingsModal } from './ui/SettingsModal';
import { PauseMenu } from './ui/PauseMenu';
import { MainMenu } from './ui/MainMenu';
import { SpeedLinesOverlay } from './ui/SpeedLinesOverlay';
import { TutorialOverlay } from './ui/TutorialOverlay';

type TutorialStage =
  | 'intro'
  | 'move-burst'
  | 'prompt-surface-shift'
  | 'await-surface-shift'
  | 'post-shift-delay'
  | 'prompt-obstacle-start'
  | 'prompt-obstacle-cue'
  | 'obstacle-run'
  | 'prompt-pickup-cue'
  | 'pickup-run'
  | 'post-pickup-finish-delay'
  | 'prompt-complete';

interface TutorialObstacleCue {
  chunkOffset: number;
  title: string;
  body: string;
}

interface TutorialPickupCue {
  type: PickupType;
  title: string;
  body: string;
}

const EMPTY_INPUT: InputFrame = {
  moveLeft: false,
  moveRight: false,
  jump: false,
  restart: false,
  pause: false,
};

// Top-level orchestrator. Owns all systems, drives the state machine.
// Nothing outside this class wires systems together.

export class Game {
  private phase: GamePhase = GamePhase.MENU;
  private readonly characterCycle: readonly PlayerCharacterId[] = ['rabbit', 'deer', 'dog'];
  private selectedCharacter: PlayerCharacterId = 'rabbit';
  private appliedGraphicsQuality: GraphicsQuality | null = null;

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
  private readonly tutorial:   TutorialOverlay;
  private readonly settings:   GameSettings;
  private readonly settingsModal: SettingsModal;
  private readonly pauseMenu: PauseMenu;
  private readonly audio:      AudioManager;
  private readonly perf: PerfSampler;
  private readonly speedLines: SpeedLinesOverlay;
  private readonly settingsButtonEl: HTMLButtonElement;
  private readonly pauseButtonEl: HTMLButtonElement;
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
  private shieldTimer = 0;
  private slowTimeTimer = 0;
  private miniDashTimer = 0;
  private miniDashFxBurstCooldown = 0;
  private pausedByPauseMenu = false;
  private pausedBySettings = false;
  private pauseResumePhase: GamePhase.PLAYING | GamePhase.TUTORIAL = GamePhase.PLAYING;
  private settingsOpenedFromPauseMenu = false;
  private speedLineIntensity = 0;
  private tutorialStage: TutorialStage = 'intro';
  private tutorialMoveStartDistance = 0;
  private tutorialShiftOrigin: Surface = Surface.FLOOR;
  private tutorialPostShiftDelay = 0;
  private tutorialSurfaceReminderTimer = 0;
  private tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
  private tutorialLastObstacleChunk = Number.POSITIVE_INFINITY;
  private tutorialObstacleCueIndex = 0;
  private tutorialPickupCueIndex = 0;
  private tutorialActivePickupType: PickupType | -1 = -1;
  private tutorialPickupChunk = Number.POSITIVE_INFINITY;
  private tutorialPickupCueShown = false;
  private tutorialCompleteDelayTimer = 0;
  private tutorialToastHideTimer: number | null = null;
  private readonly tutorialObstacleCues: TutorialObstacleCue[] = [
    {
      chunkOffset: 0,
      title: 'Mushroom Ahead',
      body: 'Jump over it or sidestep to stay safe.',
    },
    {
      chunkOffset: CONFIG.TUTORIAL.OBSTACLE_SEQUENCE_CHUNK_GAP,
      title: 'Tree Ahead',
      body: 'Trees are taller, so side movement is the safer choice.',
    },
    {
      chunkOffset: CONFIG.TUTORIAL.OBSTACLE_SEQUENCE_CHUNK_GAP * 2,
      title: 'Thorn Rail Ahead',
      body: 'Time your jump and keep your lane clean.',
    },
    {
      chunkOffset: CONFIG.TUTORIAL.OBSTACLE_SEQUENCE_CHUNK_GAP * 3,
      title: 'Sand Tile Ahead',
      body: 'It collapses fast after contact, so jump out quickly.',
    },
  ];
  private readonly tutorialPickupCues: TutorialPickupCue[] = [
    {
      type: PickupType.SHIELD,
      title: 'Pickup 1/3: Shield',
      body: 'Grab the shield. It protects you from one mistake.',
    },
    {
      type: PickupType.SLOW_TIME,
      title: 'Pickup 2/3: Slow Time',
      body: 'Collect slow time to make reaction windows easier.',
    },
    {
      type: PickupType.MINI_DASH,
      title: 'Pickup 3/3: Mini Dash',
      body: 'Collect mini dash for a short burst of speed.',
    },
  ];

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
      },
    );
    this.pauseMenu = new PauseMenu(
      () => this.audio.playUiClick(),
      {
        onResume: () => this.resumeFromPauseMenu(),
        onSettings: () => this.openSettingsFromPauseMenu(),
        onMainMenu: () => this.returnToMenuFromPauseMenu(),
      },
    );
    this.menu       = new MainMenu(
      () => this.startRunFromMenu(),
      () => this.startTutorialFromMenu(),
      () => {
        this.settingsModal.open();
      },
      () => this.cycleCharacter(-1),
      () => this.cycleCharacter(1),
      () => this.audio.playUiClick(),
    );
    this.tutorial   = new TutorialOverlay(() => this.audio.playUiClick());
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
    this.pauseButtonEl = document.getElementById('pause-button') as HTMLButtonElement;
    this.pauseButtonEl.addEventListener('click', () => {
      this.audio.playUiClick();
      this.requestPauseMenu();
    });

    const library = new PatternLibrary();
    this.chunks   = new ChunkManager(this.renderer.scene, library);
    this.chunks.setTutorialMode(false);
    this.chunks.setObstacleRevealEnabled(false);
    this.player   = new PlayerController();
    this.playerVisual = new PlayerVisual(this.renderer.scene);
    this.applySelectedCharacter();
    this.settings.subscribe((state) => this.applyGraphicsQuality(state.graphicsQuality));
    this.lastPlayerState = this.player.state;
    this.playerVisual.syncFromState(this.lastPlayerState);

    // Snap camera before first frame
    this.camera.snap(this.player.state);
    this.enterMenu();
    this.loop.start((dt) => this.tick(dt));
  }

  isBootReady(): boolean {
    const hasCharacter = this.playerVisual.isCharacterAssetReady();
    const hasGrass = this.chunks.isGrassDecorReady();
    const hasNearbyChunks = this.chunks.hasInitialChunksReady();
    return hasCharacter && hasGrass && hasNearbyChunks;
  }

  private tick(dt: number): void {
    const input = this.input.poll();
    this.maybeTogglePauseFromInput(input);

    switch (this.phase) {
      case GamePhase.MENU:
        this.tickMenu(dt, input);
        this.speedLineIntensity = 0;
        break;

      case GamePhase.TUTORIAL:
        this.tickTutorial(dt, input);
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
        this.settingsButtonEl.classList.remove('hidden');
        this.settingsButtonEl.classList.add('ui-pending-entry');
        this.pauseButtonEl.classList.remove('hidden');
        this.pauseButtonEl.classList.add('ui-pending-entry');
        this.playInGameTopUiEntrance();
        this.phase = GamePhase.PLAYING;
        this.speedLineIntensity = 0;
        break;
    }

    const presentationDt = this.getPresentationDt(dt);
    if (this.phase !== GamePhase.PAUSED) {
      const visualPhase = this.phase === GamePhase.TUTORIAL && this.isTutorialFrozen()
        ? GamePhase.PAUSED
        : this.phase;
      this.playerVisual.update(presentationDt, this.lastPlayerState, visualPhase);
    }
    this.input.clearOneShot();
    this.speedLines.update(presentationDt, this.speedLineIntensity);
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
    // Intentional no-op: simulation is frozen while pause/settings overlays are active.
  }

  private maybeTogglePauseFromInput(input: InputFrame): void {
    if (!input.pause) return;
    if (this.settingsModal.isOpen()) return;

    if (this.phase === GamePhase.PAUSED && this.pausedByPauseMenu) {
      this.resumeFromPauseMenu();
      return;
    }

    this.requestPauseMenu();
  }

  private requestPauseMenu(): void {
    if (this.phase !== GamePhase.PLAYING && this.phase !== GamePhase.TUTORIAL) return;
    this.pauseResumePhase = this.phase;
    this.pausedByPauseMenu = true;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.phase = GamePhase.PAUSED;
    this.pauseMenu.open();
    this.hideRunTopButtons();
  }

  private resumeFromPauseMenu(): void {
    if (!this.pausedByPauseMenu) return;
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.phase = this.pauseResumePhase;
    this.showRunTopButtonsForPhase(this.pauseResumePhase);
  }

  private openSettingsFromPauseMenu(): void {
    if (this.phase !== GamePhase.PAUSED || !this.pausedByPauseMenu) return;
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = true;
    this.settingsOpenedFromPauseMenu = true;
    this.settingsModal.open();
  }

  private returnToMenuFromPauseMenu(): void {
    this.audio.playRestart();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.reset();
    this.enterMenu();
  }

  private hideRunTopButtons(): void {
    this.settingsButtonEl.classList.add('hidden');
    this.pauseButtonEl.classList.add('hidden');
    this.settingsButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.pauseButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
  }

  private showRunTopButtonsForPhase(phase: GamePhase.PLAYING | GamePhase.TUTORIAL): void {
    this.pauseButtonEl.classList.remove('hidden');
    this.pauseButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');

    if (phase === GamePhase.PLAYING) {
      this.settingsButtonEl.classList.remove('hidden');
    } else {
      this.settingsButtonEl.classList.add('hidden');
    }
    this.settingsButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
  }

  private cycleCharacter(step: number): void {
    const count = this.characterCycle.length;
    const currentIndex = this.characterCycle.indexOf(this.selectedCharacter);
    const safeCurrentIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (safeCurrentIndex + step + count) % count;
    this.selectedCharacter = this.characterCycle[nextIndex];
    this.applySelectedCharacter();
  }

  private applySelectedCharacter(): void {
    this.playerVisual.setCharacter(this.selectedCharacter);
    this.menu.setCharacterName(this.getCharacterDisplayName(this.selectedCharacter));
  }

  private getCharacterDisplayName(character: PlayerCharacterId): string {
    if (character === 'deer') return 'Deer';
    if (character === 'dog') return 'Dog';
    return 'Rabbit';
  }

  private applyGraphicsQuality(quality: GraphicsQuality): void {
    if (quality === this.appliedGraphicsQuality) return;

    const profile = this.getGraphicsQualityProfile(quality);
    this.renderer.setGraphicsQuality(
      profile.PIXEL_RATIO_CAP,
      profile.CLOUD_LAYER_COUNT,
      profile.CLOUD_MOTION_SCALE,
    );
    this.chunks.setDecorationDensityScale(profile.DECOR_DENSITY);
    this.speedLines.setGraphicsQuality(profile.SPEED_LINES_DENSITY, profile.SPEED_LINES_DPR_CAP);
    this.playerVisual.setEffectQuality(profile.FOOT_CLOUD_DENSITY, profile.ROCKET_SPARK_DENSITY);
    this.appliedGraphicsQuality = quality;
  }

  private getGraphicsQualityProfile(
    quality: GraphicsQuality,
  ): (typeof CONFIG.GRAPHICS_QUALITY)[keyof typeof CONFIG.GRAPHICS_QUALITY] {
    if (quality === 'low') return CONFIG.GRAPHICS_QUALITY.LOW;
    if (quality === 'medium') return CONFIG.GRAPHICS_QUALITY.MEDIUM;
    return CONFIG.GRAPHICS_QUALITY.HIGH;
  }

  private enterMenu(): void {
    this.clearTutorialToastTimer();
    this.phase = GamePhase.MENU;
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.pauseResumePhase = GamePhase.PLAYING;
    this.chunks.setTutorialMode(false);
    this.tutorial.hide();
    this.camera.setMenuRig(true);
    this.camera.setDeathFallFocus(false);
    this.camera.snap(this.lastPlayerState);
    this.hideRunTopButtons();
    this.hud.hideOverlay();
    this.hud.setVisible(false);
    this.applySelectedCharacter();
    this.menu.show();
  }

  private startRunFromMenu(): void {
    this.clearTutorialToastTimer();
    this.audio.playRestart();
    this.chunks.setTutorialMode(false);
    this.tutorial.hide();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.settingsButtonEl.classList.remove('hidden');
    this.settingsButtonEl.classList.add('ui-pending-entry');
    this.pauseButtonEl.classList.remove('hidden');
    this.pauseButtonEl.classList.add('ui-pending-entry');
    this.menu.hide();
    this.playInGameTopUiEntrance();
    this.camera.setMenuRig(false);
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.pauseResumePhase = GamePhase.PLAYING;
    this.phase = GamePhase.PLAYING;
  }

  private startTutorialFromMenu(): void {
    this.clearTutorialToastTimer();
    this.audio.playRestart();
    this.chunks.setTutorialMode(true);
    this.reset();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.menu.hide();
    this.camera.setMenuRig(false);
    this.pauseResumePhase = GamePhase.TUTORIAL;
    this.phase = GamePhase.TUTORIAL;
    this.settingsButtonEl.classList.add('hidden');
    this.settingsButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.pauseButtonEl.classList.remove('hidden');
    this.pauseButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.hud.setVisible(true);
    this.startTutorialIntro();
  }

  private playInGameTopUiEntrance(): void {
    window.requestAnimationFrame(() => {
      this.hud.setVisible(true);
      this.settingsButtonEl.classList.remove('ui-drop-enter');
      this.pauseButtonEl.classList.remove('ui-drop-enter');
      // Force reflow so animation can replay on every run start.
      void this.settingsButtonEl.offsetHeight;
      void this.pauseButtonEl.offsetHeight;
      this.settingsButtonEl.classList.remove('ui-pending-entry');
      this.settingsButtonEl.classList.add('ui-drop-enter');
      this.pauseButtonEl.classList.remove('ui-pending-entry');
      this.pauseButtonEl.classList.add('ui-drop-enter');
    });
  }

  private restartFromGameOver(): void {
    this.audio.playRestart();
    this.hud.hideOverlay();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.phase = GamePhase.RESTART;
  }

  private returnToMenuFromGameOver(): void {
    this.audio.playRestart();
    this.reset();
    this.enterMenu();
  }

  private onSettingsOpened(): void {
    if (this.phase === GamePhase.PLAYING || this.phase === GamePhase.TUTORIAL) {
      this.pauseResumePhase = this.phase;
      this.pausedByPauseMenu = false;
      this.pausedBySettings = true;
      this.settingsOpenedFromPauseMenu = false;
      this.phase = GamePhase.PAUSED;
      this.pauseMenu.close();
      this.hideRunTopButtons();
      return;
    }

    if (this.phase === GamePhase.PAUSED) {
      this.pausedByPauseMenu = false;
      this.pausedBySettings = true;
      this.pauseMenu.close();
      this.hideRunTopButtons();
    }
  }

  private onSettingsClosed(): void {
    if (this.phase !== GamePhase.PAUSED) return;
    if (!this.pausedBySettings) return;
    this.pausedBySettings = false;

    if (this.settingsOpenedFromPauseMenu) {
      this.settingsOpenedFromPauseMenu = false;
      this.pausedByPauseMenu = true;
      this.pauseMenu.open();
      this.hideRunTopButtons();
      return;
    }

    this.pausedByPauseMenu = false;
    this.phase = this.pauseResumePhase;
    this.showRunTopButtonsForPhase(this.pauseResumePhase);
  }

  private tickTutorial(dt: number, input: ReturnType<InputManager['poll']>): void {
    switch (this.tutorialStage) {
      case 'intro':
      case 'prompt-surface-shift':
      case 'prompt-obstacle-start':
      case 'prompt-obstacle-cue':
      case 'prompt-pickup-cue':
      case 'prompt-complete':
        this.tickTutorialFrozen(dt);
        return;

      case 'move-burst':
        this.runTutorialSimulation(dt, EMPTY_INPUT);
        if (
          this.lastPlayerState.distanceTraveled - this.tutorialMoveStartDistance >=
          CONFIG.TUTORIAL.MOVE_BURST_DISTANCE
        ) {
          this.showSurfaceShiftPrompt();
        }
        return;

      case 'await-surface-shift':
        this.runTutorialSimulation(dt, input);
        if (this.hasShiftedAwayFromTutorialOrigin()) {
          this.startPostShiftDelay();
          return;
        }
        this.tutorialSurfaceReminderTimer = Math.max(0, this.tutorialSurfaceReminderTimer - dt);
        if (this.tutorialSurfaceReminderTimer <= 0) {
          this.showSurfaceShiftReminderPrompt();
        }
        return;

      case 'post-shift-delay':
        this.runTutorialSimulation(dt, input);
        this.tutorialPostShiftDelay = Math.max(0, this.tutorialPostShiftDelay - dt);
        if (this.tutorialPostShiftDelay <= 0) {
          this.showObstacleStartPrompt();
        }
        return;

      case 'obstacle-run':
        if (this.runTutorialSimulation(dt, input)) {
          this.teleportToMushroomIntroAfterDeath();
          return;
        }
        this.maybeShowTutorialObstacleCue();
        this.maybeStartTutorialPickups();
        return;

      case 'pickup-run':
        if (this.runTutorialSimulation(dt, input)) {
          this.teleportToMushroomIntroAfterDeath();
          return;
        }
        this.maybeShowTutorialPickupCue();
        this.maybeAdvancePickupTraining();
        return;

      case 'post-pickup-finish-delay':
        if (this.runTutorialSimulation(dt, input)) {
          this.teleportToMushroomIntroAfterDeath();
          return;
        }
        this.tutorialCompleteDelayTimer = Math.max(0, this.tutorialCompleteDelayTimer - dt);
        if (this.tutorialCompleteDelayTimer <= 0) {
          this.showTutorialCompletePrompt();
        }
        return;
    }
  }

  private tickTutorialFrozen(dt: number): void {
    this.playerVisual.syncFromState(this.lastPlayerState);
    this.camera.update(dt, this.lastPlayerState);
    const diff = this.applyPickupDifficulty(this.getTutorialDifficulty());
    this.hud.update(this.lastPlayerState, diff.speed, this.buildHudEffectsState());
  }

  private startTutorialIntro(): void {
    this.clearTutorialToastTimer();
    this.tutorialStage = 'intro';
    this.tutorialMoveStartDistance = this.lastPlayerState.distanceTraveled;
    this.tutorialShiftOrigin = this.lastPlayerState.surface;
    this.tutorialPostShiftDelay = 0;
    this.tutorialSurfaceReminderTimer = 0;
    this.tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
    this.tutorialLastObstacleChunk = Number.POSITIVE_INFINITY;
    this.tutorialObstacleCueIndex = 0;
    this.tutorialPickupCueIndex = 0;
    this.tutorialActivePickupType = -1;
    this.tutorialPickupChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueShown = false;
    this.tutorialCompleteDelayTimer = 0;
    this.chunks.clearTutorialPickupSequence();
    this.tutorial.show(
      {
        title: 'Quick Tutorial',
        body: 'Left and right sides move your character. Center tap jumps.',
        hint: 'Tap anywhere to start.',
        blocking: true,
        zones: { left: true, center: true, right: true },
      },
      () => this.beginTutorialMoveBurst(),
    );
  }

  private beginTutorialMoveBurst(): void {
    this.tutorial.hide();
    this.input.clearOneShot();
    this.tutorialMoveStartDistance = this.lastPlayerState.distanceTraveled;
    this.tutorialStage = 'move-burst';
  }

  private showSurfaceShiftPrompt(): void {
    this.clearTutorialToastTimer();
    this.tutorialStage = 'prompt-surface-shift';
    this.tutorial.show(
      {
        title: 'Surface Shift',
        body: 'Hold left or right until the edge to snap onto a wall.',
        hint: 'Either side works.',
        actionLabel: 'Start',
        blocking: true,
        zones: { left: true, right: true },
      },
      () => this.beginSurfaceShiftPractice(),
    );
  }

  private showSurfaceShiftReminderPrompt(): void {
    this.clearTutorialToastTimer();
    this.tutorialStage = 'prompt-surface-shift';
    this.tutorial.show(
      {
        title: 'Need A Shift',
        body: 'Move to an edge and switch to a wall to continue.',
        hint: 'Keep holding left or right at the edge.',
        actionLabel: 'Try Again',
        blocking: true,
        zones: { left: true, right: true },
      },
      () => this.resumeSurfaceShiftPractice(),
    );
  }

  private beginSurfaceShiftPractice(): void {
    this.tutorial.hide();
    this.input.clearOneShot();
    this.tutorialShiftOrigin = this.lastPlayerState.targetSurface;
    this.tutorialSurfaceReminderTimer = CONFIG.TUTORIAL.SURFACE_SHIFT_REMINDER_SECONDS;
    this.tutorialStage = 'await-surface-shift';
  }

  private resumeSurfaceShiftPractice(): void {
    this.tutorial.hide();
    this.input.clearOneShot();
    this.tutorialSurfaceReminderTimer = CONFIG.TUTORIAL.SURFACE_SHIFT_REMINDER_SECONDS;
    this.tutorialStage = 'await-surface-shift';
  }

  private startPostShiftDelay(): void {
    this.tutorialStage = 'post-shift-delay';
    this.tutorialPostShiftDelay = 1.4;
  }

  private showObstacleStartPrompt(): void {
    if (!Number.isFinite(this.tutorialObstacleStartChunk)) {
      this.tutorialObstacleStartChunk =
        this.chunks.getNextChunkIndex() + CONFIG.TUTORIAL.SEQUENCE_SPAWN_CHUNK_OFFSET;
      this.tutorialLastObstacleChunk = this.getTutorialObstacleLastChunk(this.tutorialObstacleStartChunk);
      this.chunks.startTutorialObstacleSequence(this.tutorialObstacleStartChunk);
    }
    this.showTutorialTopNotification(
      {
        title: 'Great',
        body: 'Now we can learn obstacles.',
        hint: 'Keep running.',
      },
      CONFIG.TUTORIAL.OBSTACLE_CUE_NOTIFICATION_SECONDS,
    );
    this.beginObstacleRun(false);
  }

  private beginObstacleRun(hideOverlay = true): void {
    if (hideOverlay) {
      this.tutorial.hide();
    }
    this.input.clearOneShot();
    this.tutorialObstacleCueIndex = 0;
    this.tutorialPickupCueIndex = 0;
    this.tutorialActivePickupType = -1;
    this.tutorialPickupChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueShown = false;
    this.tutorialCompleteDelayTimer = 0;
    this.tutorialStage = 'obstacle-run';
  }

  private teleportToMushroomIntroAfterDeath(): void {
    this.chunks.setTutorialMode(true);
    this.reset();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.pauseResumePhase = GamePhase.TUTORIAL;
    this.phase = GamePhase.TUTORIAL;
    this.camera.setMenuRig(false);
    this.settingsButtonEl.classList.add('hidden');
    this.settingsButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.pauseButtonEl.classList.remove('hidden');
    this.pauseButtonEl.classList.remove('ui-pending-entry', 'ui-drop-enter');
    this.hud.setVisible(true);

    this.tutorialObstacleCueIndex = 0;
    this.tutorialPickupCueIndex = 0;
    this.tutorialActivePickupType = -1;
    this.tutorialPickupChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueShown = false;
    this.tutorialCompleteDelayTimer = 0;
    this.chunks.clearTutorialPickupSequence();

    this.tutorialObstacleStartChunk =
      this.chunks.getNextChunkIndex() + CONFIG.TUTORIAL.SEQUENCE_SPAWN_CHUNK_OFFSET;
    this.tutorialLastObstacleChunk = this.getTutorialObstacleLastChunk(this.tutorialObstacleStartChunk);
    this.chunks.startTutorialObstacleSequence(this.tutorialObstacleStartChunk);

    const mushroomCue = this.tutorialObstacleCues[0];
    this.showTutorialTopNotification(
      {
        title: `${mushroomCue.title} (Retry)`,
        body: mushroomCue.body,
        hint: 'Keep moving.',
      },
      CONFIG.TUTORIAL.RETRY_CUE_NOTIFICATION_SECONDS,
    );
    this.input.clearOneShot();
    this.tutorialObstacleCueIndex = 1;
    this.tutorialStage = 'obstacle-run';
  }

  private maybeShowTutorialObstacleCue(): void {
    if (this.tutorialObstacleCueIndex >= this.tutorialObstacleCues.length) return;
    if (!Number.isFinite(this.tutorialObstacleStartChunk)) return;

    const cue = this.tutorialObstacleCues[this.tutorialObstacleCueIndex];
    const chunkIndex = this.tutorialObstacleStartChunk + cue.chunkOffset;
    const cueTriggerDistance =
      this.chunkCenterDistance(chunkIndex) - CONFIG.TUTORIAL.OBSTACLE_CALLAHEAD_DISTANCE;

    if (this.lastPlayerState.distanceTraveled < cueTriggerDistance) return;

    this.tutorialObstacleCueIndex++;
    this.showTutorialTopNotification(
      {
        title: cue.title,
        body: cue.body,
        hint: 'Keep running.',
      },
      CONFIG.TUTORIAL.OBSTACLE_CUE_NOTIFICATION_SECONDS,
    );
  }

  private maybeStartTutorialPickups(): void {
    if (this.tutorialObstacleCueIndex < this.tutorialObstacleCues.length) return;
    if (!Number.isFinite(this.tutorialLastObstacleChunk)) return;

    const finishDistance =
      this.chunkCenterDistance(this.tutorialLastObstacleChunk) +
      CONFIG.TUTORIAL.COMPLETE_AFTER_LAST_OBSTACLE_DISTANCE;

    if (this.lastPlayerState.distanceTraveled < finishDistance) return;

    this.startTutorialPickupTraining();
  }

  private startTutorialPickupTraining(): void {
    this.tutorialPickupCueIndex = 0;
    this.spawnNextTutorialPickup();
  }

  private spawnNextTutorialPickup(): void {
    if (this.tutorialPickupCueIndex >= this.tutorialPickupCues.length) {
      this.showTutorialCompletePrompt();
      return;
    }

    const cue = this.tutorialPickupCues[this.tutorialPickupCueIndex];
    this.tutorialActivePickupType = cue.type;
    this.tutorialPickupChunk =
      this.chunks.getNextChunkIndex() + CONFIG.TUTORIAL.SEQUENCE_SPAWN_CHUNK_OFFSET;
    this.tutorialPickupCueShown = false;
    this.chunks.startTutorialPickupSequence(
      this.tutorialPickupChunk,
      cue.type,
      CONFIG.TUTORIAL.PICKUP_SEQUENCE_SPAN_CHUNKS,
    );
    this.tutorialStage = 'pickup-run';
  }

  private maybeShowTutorialPickupCue(): void {
    if (this.tutorialPickupCueShown) return;
    if (!Number.isFinite(this.tutorialPickupChunk)) return;

    const cue = this.tutorialPickupCues[this.tutorialPickupCueIndex];
    if (!cue) return;

    const cueTriggerDistance =
      this.chunkCenterDistance(this.tutorialPickupChunk) - CONFIG.TUTORIAL.PICKUP_CALLAHEAD_DISTANCE;
    if (this.lastPlayerState.distanceTraveled < cueTriggerDistance) return;

    this.tutorialPickupCueShown = true;
    this.showTutorialTopNotification(
      {
        title: cue.title,
        body: cue.body,
        hint: 'Collect it, or pass it.',
      },
      CONFIG.TUTORIAL.PICKUP_CUE_NOTIFICATION_SECONDS,
    );
  }

  private maybeAdvancePickupTraining(): void {
    if (this.tutorialActivePickupType < 0) return;
    const collected = this.lastPlayerState.collectedPickup === this.tutorialActivePickupType;
    const pickupEndChunk = this.tutorialPickupChunk + Math.max(0, CONFIG.TUTORIAL.PICKUP_SEQUENCE_SPAN_CHUNKS - 1);
    const passedPickupChunk = Number.isFinite(this.tutorialPickupChunk) &&
      this.lastPlayerState.distanceTraveled >
      this.chunkCenterDistance(pickupEndChunk) + CONFIG.CHUNK_LENGTH * 0.65;
    if (!collected && !passedPickupChunk) return;

    this.tutorialActivePickupType = -1;
    this.tutorialPickupChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueShown = false;
    this.chunks.clearTutorialPickupSequence();
    this.tutorialPickupCueIndex++;
    if (this.tutorialPickupCueIndex >= this.tutorialPickupCues.length) {
      this.tutorialCompleteDelayTimer = CONFIG.TUTORIAL.COMPLETE_AFTER_LAST_PICKUP_SECONDS;
      this.tutorialStage = 'post-pickup-finish-delay';
      return;
    }
    this.spawnNextTutorialPickup();
  }

  private showTutorialCompletePrompt(): void {
    this.clearTutorialToastTimer();
    this.tutorialStage = 'prompt-complete';
    this.chunks.clearTutorialPickupSequence();

    this.tutorial.show(
      {
        title: 'You Are Ready',
        body: 'Tutorial complete. Start your real endless run.',
        actionLabel: 'Start Run',
        blocking: true,
      },
      () => this.finishTutorialIntoRun(),
    );
  }

  private finishTutorialIntoRun(): void {
    this.clearTutorialToastTimer();
    this.audio.playRestart();
    this.tutorial.hide();
    this.chunks.clearTutorialPickupSequence();
    this.chunks.setTutorialMode(false);
    this.reset();
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.settingsOpenedFromPauseMenu = false;
    this.pauseResumePhase = GamePhase.PLAYING;
    this.settingsButtonEl.classList.remove('hidden');
    this.settingsButtonEl.classList.add('ui-pending-entry');
    this.pauseButtonEl.classList.remove('hidden');
    this.pauseButtonEl.classList.add('ui-pending-entry');
    this.playInGameTopUiEntrance();
    this.phase = GamePhase.PLAYING;
  }

  private runTutorialSimulation(dt: number, input: InputFrame): boolean {
    const previousState = this.lastPlayerState;
    this.updatePickupTimers(dt);
    const simulationDt = this.getSimulationDt(dt);
    const diff = this.applyPickupDifficulty(this.getTutorialDifficulty());
    let diedThisFrame = false;

    this.player.setShieldReady(false);
    this.player.update(simulationDt, input, diff, this.chunks);
    this.player.advanceTransition(simulationDt);

    let state = this.player.state;
    if (!state.isAlive) {
      diedThisFrame = true;
      this.player.recoverFromShield();
      state = this.player.state;
    }

    if (state.collectedPickup >= 0) {
      this.applyCollectedPickup(state.collectedPickup, state);
    }
    this.emitMiniDashTrailBurst(simulationDt, state);
    const shieldVisible = this.isShieldVisible();
    this.playerVisual.setShieldState(shieldVisible, state.obstacleGhostSeconds > 0);

    this.playMovementSfx(previousState, state);
    this.lastPlayerState = state;

    this.chunks.update(state.z, diff, simulationDt);
    this.playerVisual.syncFromState(state);
    this.camera.update(simulationDt, state);
    this.hud.update(state, diff.speed, this.buildHudEffectsState());
    return diedThisFrame;
  }

  private getTutorialDifficulty(): DifficultyParams {
    const speed = CONFIG.TUTORIAL.SPEED;
    return {
      speed,
      lateralSpeed: speed * CONFIG.TUTORIAL.LATERAL_RATIO,
      jumpStrength: CONFIG.TUTORIAL.JUMP_STRENGTH,
      obstacleChance: 0,
      gapChance: 0,
      forcedShiftRate: 0,
      level: 0,
      elapsedSeconds: 0,
      difficultyStep: 0,
    };
  }

  private hasShiftedAwayFromTutorialOrigin(): boolean {
    return (
      this.lastPlayerState.surface !== this.tutorialShiftOrigin ||
      this.lastPlayerState.targetSurface !== this.tutorialShiftOrigin
    );
  }

  private chunkCenterDistance(chunkIndex: number): number {
    const frontZ = (CONFIG.START_BACK_TILES / CONFIG.TILES_PER_CHUNK) * CONFIG.CHUNK_LENGTH;
    const centerZ = frontZ - chunkIndex * CONFIG.CHUNK_LENGTH - CONFIG.CHUNK_LENGTH * 0.5;
    return -centerZ;
  }

  private getTutorialObstacleLastChunk(startChunk: number): number {
    const lastCue = this.tutorialObstacleCues[this.tutorialObstacleCues.length - 1];
    const lastOffset = lastCue ? lastCue.chunkOffset : 0;
    return startChunk + lastOffset;
  }

  private isTutorialFrozen(): boolean {
    if (this.phase !== GamePhase.TUTORIAL) return false;
    return this.tutorialStage !== 'move-burst' &&
      this.tutorialStage !== 'await-surface-shift' &&
      this.tutorialStage !== 'post-shift-delay' &&
      this.tutorialStage !== 'obstacle-run' &&
      this.tutorialStage !== 'pickup-run' &&
      this.tutorialStage !== 'post-pickup-finish-delay';
  }

  private showTutorialTopNotification(
    view: Omit<Parameters<TutorialOverlay['show']>[0], 'blocking' | 'actionLabel' | 'zones'>,
    durationSeconds: number,
  ): void {
    this.clearTutorialToastTimer();
    this.tutorial.show(
      {
        title: view.title,
        body: view.body,
        hint: view.hint,
        blocking: false,
      },
    );

    const durationMs = Math.max(300, Math.floor(durationSeconds * 1000));
    this.tutorialToastHideTimer = window.setTimeout(() => {
      this.tutorialToastHideTimer = null;
      if (this.phase === GamePhase.TUTORIAL) {
        this.tutorial.hide();
      }
    }, durationMs);
  }

  private clearTutorialToastTimer(): void {
    if (this.tutorialToastHideTimer === null) return;
    window.clearTimeout(this.tutorialToastHideTimer);
    this.tutorialToastHideTimer = null;
  }

  private tickPlaying(dt: number, input: ReturnType<InputManager['poll']>): void {
    const previousState = this.lastPlayerState;
    this.updatePickupTimers(dt);
    const simulationDt = this.getSimulationDt(dt);
    // Difficulty progression is tied to real run time, not pickup-driven time scaling.
    this.difficulty.update(dt);
    const baseDiff = this.difficulty.params;
    const diff = this.applyPickupDifficulty(baseDiff);

    // Update player movement + collision
    this.player.setShieldReady(this.shieldCharges > 0);
    this.player.update(simulationDt, input, diff, this.chunks);
    this.player.advanceTransition(simulationDt);

    const state = this.player.state;
    const pendingPickup = state.collectedPickup;

    if (state.consumedShield && this.shieldCharges > 0) {
      this.shieldCharges = Math.max(0, this.shieldCharges - 1);
      if (this.shieldCharges <= 0) {
        this.shieldTimer = 0;
      }
      this.settings.triggerHaptic('success');
      this.audio.playShieldBreak();
    }

    this.playMovementSfx(previousState, state);
    if (state.isAlive && pendingPickup >= 0) {
      this.applyCollectedPickup(pendingPickup, state);
    }
    this.emitMiniDashTrailBurst(simulationDt, state);
    const shieldVisible = this.isShieldVisible();
    this.playerVisual.setShieldState(shieldVisible, state.obstacleGhostSeconds > 0);
    this.lastPlayerState = state;

    // Spawn/despawn chunks based on player Z position
    this.chunks.update(state.z, baseDiff, simulationDt);

    // Sync player visual transform/orientation
    this.playerVisual.syncFromState(state);

    // Update camera follow
    this.camera.update(simulationDt, state);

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
    this.pauseMenu.close();
    this.hideRunTopButtons();
    this.clearActivePickupEffects();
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
    this.clearTutorialToastTimer();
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
    this.pauseMenu.close();
    this.pausedByPauseMenu = false;
    this.pausedBySettings = false;
    this.pauseResumePhase = GamePhase.PLAYING;
    this.settingsOpenedFromPauseMenu = false;
    this.speedLineIntensity = 0;
    this.tutorialStage = 'intro';
    this.tutorialMoveStartDistance = 0;
    this.tutorialShiftOrigin = Surface.FLOOR;
    this.tutorialPostShiftDelay = 0;
    this.tutorialSurfaceReminderTimer = 0;
    this.tutorialObstacleStartChunk = Number.POSITIVE_INFINITY;
    this.tutorialObstacleCueIndex = 0;
    this.tutorialLastObstacleChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueIndex = 0;
    this.tutorialActivePickupType = -1;
    this.tutorialPickupChunk = Number.POSITIVE_INFINITY;
    this.tutorialPickupCueShown = false;
    this.tutorialCompleteDelayTimer = 0;
    this.chunks.clearTutorialPickupSequence();
    this.camera.setDeathFallFocus(false);
    this.tutorial.hide();
    this.playerVisual.syncFromState(this.lastPlayerState);
    this.playerVisual.setShieldState(false, false);
    this.hud.reset();
    this.camera.snap(this.player.state);
  }

  private updatePickupTimers(dt: number): void {
    if (this.shieldCharges > 0 && this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      if (this.shieldTimer <= 0) {
        this.shieldCharges = 0;
        this.audio.playShieldBreak();
      }
    }
    if (this.slowTimeTimer > 0) {
      this.slowTimeTimer = Math.max(0, this.slowTimeTimer - dt);
    }
    if (this.miniDashTimer > 0) {
      this.miniDashTimer = Math.max(0, this.miniDashTimer - dt);
    }
  }

  private emitMiniDashTrailBurst(dt: number, state: PlayerState): void {
    if (!state.isAlive || this.miniDashTimer <= 0) {
      this.miniDashFxBurstCooldown = 0;
      return;
    }

    this.miniDashFxBurstCooldown -= dt;
    while (this.miniDashFxBurstCooldown <= 0) {
      this.playerVisual.triggerRocketPickupBurst(state);
      this.miniDashFxBurstCooldown += CONFIG.PICKUPS.DASH_BURST_INTERVAL_SECONDS;
    }
  }

  private applyPickupDifficulty(base: DifficultyParams): DifficultyParams {
    let speedMultiplier = 1;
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
      this.shieldTimer = CONFIG.PICKUPS.SHIELD_DURATION_SECONDS;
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
      this.miniDashFxBurstCooldown = CONFIG.PICKUPS.DASH_BURST_INTERVAL_SECONDS;
      this.playerVisual.triggerRocketPickupBurst(state);
      this.audio.playMiniDashPickup();
    }
  }

  private buildHudEffectsState(): HudEffectsState {
    return {
      shieldCharges: this.shieldCharges,
      shieldSeconds: this.shieldTimer,
      shieldDurationSeconds: CONFIG.PICKUPS.SHIELD_DURATION_SECONDS,
      slowTimeSeconds: this.slowTimeTimer,
      slowTimeDurationSeconds: CONFIG.PICKUPS.SLOW_TIME_DURATION_SECONDS,
      revealSeconds: 0,
      dashSeconds: this.miniDashTimer,
      dashDurationSeconds: CONFIG.PICKUPS.DASH_DURATION_SECONDS,
    };
  }

  private clearActivePickupEffects(): void {
    this.slowTimeTimer = 0;
    this.miniDashTimer = 0;
    this.miniDashFxBurstCooldown = 0;
    this.chunks.setObstacleRevealEnabled(false);
  }

  private clearAllPickupState(): void {
    this.shieldCharges = 0;
    this.shieldTimer = 0;
    this.clearActivePickupEffects();
  }

  private isShieldVisible(): boolean {
    if (this.shieldCharges <= 0) return false;
    if (this.shieldTimer > CONFIG.PICKUPS.SHIELD_BLINK_START_SECONDS) {
      return true;
    }

    const blinkPhase = this.shieldTimer * CONFIG.PICKUPS.SHIELD_BLINK_FREQUENCY_HZ;
    return Math.floor(blinkPhase) % 2 === 0;
  }

  private playMovementSfx(previous: PlayerState, current: PlayerState): void {
    if (!current.isAlive) return;

    const startedJump = previous.isGrounded && !current.isGrounded && current.jumpVelocity > 0.2;
    if (startedJump) {
      if (current.startedFlip) {
        this.audio.playFlip();
      } else {
        this.audio.playJump();
      }
    }

    const landed = !previous.isGrounded && current.isGrounded;
    if (landed) {
      this.audio.playLand();
    }
  }

  private submitFinalScore(score: number): void {
    const w = window as Window & { submitScore?: (value: number) => void };
    if (typeof w.submitScore === 'function') {
      w.submitScore(score);
    }
  }

  private getSimulationDt(dt: number): number {
    if (dt <= 0) return 0;
    const slowScale = this.slowTimeTimer > 0 ? CONFIG.PICKUPS.SLOW_TIME_TIME_SCALE : 1;
    return dt * slowScale;
  }

  private getPresentationDt(dt: number): number {
    const simulationPhase =
      this.phase === GamePhase.PLAYING ||
      (this.phase === GamePhase.TUTORIAL && !this.isTutorialFrozen());
    if (!simulationPhase) return dt;
    return this.getSimulationDt(dt);
  }

  private computeSpeedLineIntensity(speed: number): number {
    const minSpeed = CONFIG.DIFFICULTY.SPEED_MIN;
    const maxSpeed = CONFIG.DIFFICULTY.SPEED_MAX * CONFIG.PICKUPS.DASH_SPEED_MULTIPLIER;
    const span = Math.max(0.001, maxSpeed - minSpeed);
    const normalized = (speed - minSpeed) / span;
    return Math.max(0, Math.min(1, normalized));
  }
}
