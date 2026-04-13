import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SurfaceSystem } from '../player/SurfaceSystem';
import { CONFIG } from '../config';
import { GamePhase, PlayerCharacterId, PlayerState, Surface } from '../types';
import { FootCloudEffectSystem } from './FootCloudEffectSystem';
import { RocketPickupEffectSystem } from './RocketPickupEffectSystem';
import { assetUrl } from '../core/assetUrl';

type AnimState = 'none' | 'run' | 'air' | 'death' | 'idle';

interface CharacterAssetDefinition {
  modelUrls: readonly string[];
  runClipKeys?: readonly string[];
  idleClipKeys?: readonly string[];
  deathClipKeys?: readonly string[];
  runTimeScale?: number;
}

const CHARACTER_ASSETS: Record<PlayerCharacterId, CharacterAssetDefinition> = {
  rabbit: {
    modelUrls: [assetUrl('assets/models/low_poly_rabbit.glb'), assetUrl('assets/models/rabbit.glb')],
  },
  deer: {
    modelUrls: [
      assetUrl('assets/models/low_poly_deer.glb'),
      assetUrl('assets/models/low-poly-deer.glb'),
      assetUrl('assets/models/deer.glb'),
    ],
    runClipKeys: ['run', 'walk', 'move'],
    // Request: use the deer eat animation while in menu/idle state.
    idleClipKeys: ['eat', 'idle'],
    deathClipKeys: ['death', 'die', 'dead', 'fall'],
    runTimeScale: 1.28,
  },
  dog: {
    modelUrls: [
      assetUrl('assets/models/stylized_dog_low_poly.glb'),
      assetUrl('assets/models/low_poly_dog.glb'),
      assetUrl('assets/models/dog_low_poly.glb'),
      assetUrl('assets/models/dog.glb'),
    ],
  },
};

export class PlayerVisual {
  private readonly root = new THREE.Group();
  private readonly modelAnchor = new THREE.Group();
  private readonly fallbackMesh: THREE.Mesh;
  private readonly shieldBubble: THREE.Mesh;
  private readonly loader = new GLTFLoader();
  private readonly _quat = new THREE.Quaternion();
  private readonly _up = new THREE.Vector3(0, 1, 0);
  private readonly _forward = new THREE.Vector3(0, 0, -1);
  private readonly _right = new THREE.Vector3(1, 0, 0);
  private readonly _basis = new THREE.Matrix4();
  private readonly _targetScale = new THREE.Vector3(1, 1, 1);
  private readonly _fxOrigin = new THREE.Vector3();
  private readonly _fxNormal = new THREE.Vector3();
  private readonly footCloudFx: FootCloudEffectSystem;
  private readonly rocketPickupFx: RocketPickupEffectSystem;

  private mixer: THREE.AnimationMixer | null = null;
  private runAction: THREE.AnimationAction | null = null;
  private idleAction: THREE.AnimationAction | null = null;
  private deathAction: THREE.AnimationAction | null = null;
  private animState: AnimState = 'none';
  private activeModelRoot: THREE.Object3D | null = null;
  private activeModelPivot: THREE.Group | null = null;
  private activeCharacter: PlayerCharacterId = 'rabbit';
  private modelLoadToken = 0;
  private loadingCharacter: PlayerCharacterId | null = null;

  private runPhase = 0;
  private prevLateralOffset = 0;
  private wasGrounded = true;
  private landingPunch = 0;
  private currentLean = 0;
  private jumpFlipActive = false;
  private jumpFlipAngle = 0;
  private jumpFlipDirection = 1;
  private shieldEnabled = false;
  private shieldGhostMode = false;
  private shieldFxPhase = 0;

  constructor(private readonly scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(
      CONFIG.PLAYER_HALF_X * 2,
      CONFIG.PLAYER_HALF_Y * 2,
      CONFIG.PLAYER_HALF_Z * 2,
    );
    const mat = new THREE.MeshLambertMaterial({ color: CONFIG.COLOR.PLAYER });
    this.fallbackMesh = new THREE.Mesh(geo, mat);
    this.fallbackMesh.visible = false;
    const bubbleGeo = new THREE.SphereGeometry(CONFIG.PLAYER_HALF_Y * 2.5, 18, 14);
    const bubbleMat = new THREE.MeshBasicMaterial({
      color: 0x5ab9ff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    this.shieldBubble = new THREE.Mesh(bubbleGeo, bubbleMat);
    this.shieldBubble.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y + CONFIG.PLAYER_HALF_Y * 1.50;
    this.shieldBubble.visible = false;

    this.modelAnchor.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y;
    this.modelAnchor.add(this.fallbackMesh);
    this.root.add(this.modelAnchor);
    this.root.add(this.shieldBubble);
    this.scene.add(this.root);
    this.footCloudFx = new FootCloudEffectSystem(this.scene);
    this.rocketPickupFx = new RocketPickupEffectSystem(this.scene);

    this.setCharacter('rabbit');
  }

  setShieldState(enabled: boolean, ghostMode: boolean): void {
    this.shieldEnabled = enabled;
    this.shieldGhostMode = ghostMode;
  }

  setEffectQuality(footCloudDensity: number, rocketSparkDensity: number): void {
    this.footCloudFx.setGraphicsQuality(footCloudDensity);
    this.rocketPickupFx.setGraphicsQuality(rocketSparkDensity);
  }

  setCharacter(character: PlayerCharacterId): void {
    if (character === this.activeCharacter && (this.activeModelRoot || this.loadingCharacter === character)) return;
    this.activeCharacter = character;
    this.modelLoadToken++;
    this.loadingCharacter = character;
    this.loadCharacterAt(character, 0, this.modelLoadToken);
  }

  syncFromState(state: PlayerState): void {
    this.root.position.set(state.x, state.y, state.z);
    this.syncRotation(state.surface, state.targetSurface, state.surfaceT);
  }

  update(dt: number, state: PlayerState, phase: GamePhase): void {
    this.updateAnimState(state, phase);
    if (this.mixer) {
      this.mixer.update(dt);
    }
    this.updateSecondaryMotion(dt, state, phase);
    this.footCloudFx.update(dt);
    this.rocketPickupFx.update(dt);
  }

  triggerRocketPickupBurst(state: PlayerState): void {
    this.rocketPickupFx.spawnBurst(state.x, state.y, state.z, state.surface);
  }

  private syncRotation(surface: Surface, targetSurface: Surface, t: number): void {
    if (t >= 1) {
      this._up.copy(SurfaceSystem.camUpForSurface(surface));
    } else {
      SurfaceSystem.lerpCamUp(surface, targetSurface, t, this._up);
    }

    // Build a stable orientation from tunnel-forward and surface-up.
    this._right.crossVectors(this._up, this._forward).normalize();
    this._up.normalize();
    this._basis.makeBasis(this._right, this._up, this._forward);
    this._quat.setFromRotationMatrix(this._basis);
    this.root.quaternion.copy(this._quat);
  }

  private updateSecondaryMotion(dt: number, state: PlayerState, phase: GamePhase): void {
    const A = CONFIG.CHARACTER_ANIM;
    const gameplayPhase = phase === GamePhase.PLAYING || phase === GamePhase.TUTORIAL;
    const safeDt = Math.max(dt, 1 / 240);
    const startedJump = this.wasGrounded && !state.isGrounded && state.jumpVelocity > 0.35;

    if (!this.wasGrounded && state.isGrounded) {
      this.landingPunch = 1;
      this.jumpFlipActive = false;
      if (gameplayPhase && state.isAlive) {
        this.emitFootCloudBurst(state);
      }
    }
    this.wasGrounded = state.isGrounded;
    this.landingPunch = Math.max(0, this.landingPunch - dt * A.LAND_PUNCH_DECAY);

    if (startedJump) {
      if (gameplayPhase && state.isAlive) {
        this.emitFootCloudBurst(state);
      }
      if (state.startedFlip) {
        this.jumpFlipActive = true;
        this.jumpFlipDirection = Math.random() < 0.5 ? -1 : 1;
      }
    }

    const lateralVelocity = (state.lateralOffset - this.prevLateralOffset) / safeDt;
    this.prevLateralOffset = state.lateralOffset;

    const leanTarget = gameplayPhase
      ? THREE.MathUtils.clamp(lateralVelocity * A.LEAN_FACTOR, -A.LEAN_MAX, A.LEAN_MAX)
      : 0;
    const leanBlend = Math.min(A.LEAN_SMOOTH * dt, 0.35);
    this.currentLean += (leanTarget - this.currentLean) * leanBlend;
    this.modelAnchor.rotation.z = this.currentLean;

    if (gameplayPhase && !state.isGrounded && this.jumpFlipActive) {
      this.jumpFlipAngle += dt * A.JUMP_FLIP_SPEED * this.jumpFlipDirection;
    } else {
      this.jumpFlipAngle += (0 - this.jumpFlipAngle) * Math.min(A.JUMP_FLIP_RESET_LERP * dt, 1);
    }
    this.modelAnchor.rotation.x = this.jumpFlipAngle;

    if (!state.isAlive || phase === GamePhase.DEAD) {
      this.jumpFlipActive = false;
      this._targetScale.set(A.DEATH_SCALE_XZ, A.DEATH_SCALE_Y, A.DEATH_SCALE_XZ);
      this.modelAnchor.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y - A.DEATH_DROP;
    } else if (!gameplayPhase) {
      this._targetScale.set(1, 1, 1);
      this.modelAnchor.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y;
    } else if (state.isGrounded) {
      this.runPhase += dt * A.RUN_PHASE_SPEED;
      const stride = Math.sin(this.runPhase);
      const strideAbs = Math.abs(stride);
      const punch = this.landingPunch;
      const rebound = Math.sin((1 - punch) * Math.PI * 1.6) * punch * A.LAND_REBOUND;
      const bob = strideAbs * A.RUN_BOB;
      const squash = 1 - strideAbs * A.RUN_SQUASH - punch * A.LAND_PUNCH_SQUASH;
      const spread = 1 + strideAbs * A.RUN_SPREAD + punch * A.LAND_PUNCH_SPREAD;

      this._targetScale.set(spread, Math.max(0.82, squash), spread);
      this.modelAnchor.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y - bob + rebound;
    } else {
      const lift = THREE.MathUtils.clamp(state.jumpVelocity * A.AIR_LIFT_FACTOR, -A.AIR_LIFT_MAX, A.AIR_LIFT_MAX);
      const hangT = 1 - THREE.MathUtils.clamp(Math.abs(state.jumpVelocity) / A.JUMP_HANG_VELOCITY, 0, 1);
      const airY = A.AIR_STRETCH_Y + hangT * A.AIR_HANG_BOOST;
      this._targetScale.set(A.AIR_STRETCH_XZ, airY, A.AIR_STRETCH_XZ);
      this.modelAnchor.position.y = CONFIG.PLAYER_MODEL_OFFSET_Y + lift + hangT * 0.04;
    }

    this.modelAnchor.scale.lerp(this._targetScale, Math.min(A.SCALE_LERP_SPEED * dt, 1));
    this.updateShieldVisual(dt, phase);
  }

  private updateShieldVisual(dt: number, phase: GamePhase): void {
    this.shieldFxPhase += dt * 6;

    // Shield bubble should vanish the moment the shield is consumed by collision.
    const bubbleActive = this.shieldEnabled && !this.shieldGhostMode;
    this.shieldBubble.visible = bubbleActive;

    if (bubbleActive) {
      const pulse = 1 + Math.sin(this.shieldFxPhase) * 0.06;
      this.shieldBubble.scale.setScalar(pulse);

      const bubbleMat = this.shieldBubble.material as THREE.MeshBasicMaterial;
      if (this.shieldGhostMode) {
        bubbleMat.opacity = 0.28 + Math.sin(this.shieldFxPhase * 1.8) * 0.08;
      } else {
        bubbleMat.opacity = 0.16 + Math.sin(this.shieldFxPhase * 1.4) * 0.05;
      }
    }

    if (this.shieldGhostMode && (phase === GamePhase.PLAYING || phase === GamePhase.TUTORIAL)) {
      const blink = Math.sin(this.shieldFxPhase * 11) > -0.08;
      this.modelAnchor.visible = blink;
    } else {
      this.modelAnchor.visible = true;
    }
  }

  private emitFootCloudBurst(state: PlayerState): void {
    const contactSurface = state.surface;
    this._fxNormal.copy(SurfaceSystem.inwardNormal(contactSurface));
    this._fxOrigin.set(
      state.x - this._fxNormal.x * CONFIG.PLAYER_COLLIDER_RADIUS,
      state.y - this._fxNormal.y * CONFIG.PLAYER_COLLIDER_RADIUS,
      state.z,
    );
    this.footCloudFx.spawnBurst(this._fxOrigin.x, this._fxOrigin.y, this._fxOrigin.z, contactSurface);
  }

  private loadCharacterAt(character: PlayerCharacterId, index: number, token: number): void {
    const definition = CHARACTER_ASSETS[character];
    const url = definition.modelUrls[index];
    if (!url) {
      if (token !== this.modelLoadToken) return;
      this.loadingCharacter = null;
      console.warn(`[PlayerVisual] All model paths failed for "${character}". Using fallback mesh.`);
      return;
    }

    this.loader.load(
      url,
      (gltf) => {
        if (token !== this.modelLoadToken || character !== this.activeCharacter) {
          this.disposeModelObject(gltf.scene);
          return;
        }

        const clipNames = gltf.animations.map((clip) => clip.name);
        console.info(`[PlayerVisual] ${character} loaded from ${url}. Clips: ${clipNames.join(', ')}`);

        const modelRoot = gltf.scene;
        this.fitCharacterScale(modelRoot);

        const modelPivot = new THREE.Group();
        modelPivot.rotation.y = CONFIG.PLAYER_MODEL_YAW;
        modelPivot.add(modelRoot);

        // Swap only after the next character is fully prepared so we never flash the fallback cube.
        this.clearAnimationBindings();
        this.clearLoadedModel();
        this.modelAnchor.add(modelPivot);

        this.activeModelRoot = modelRoot;
        this.activeModelPivot = modelPivot;
        this.loadingCharacter = null;

        this.bindAnimations(modelRoot, gltf.animations);
      },
      undefined,
      (error) => {
        if (token !== this.modelLoadToken || character !== this.activeCharacter) return;
        console.warn(`[PlayerVisual] ${url} failed to load, trying fallback path if available.`, error);
        this.loadCharacterAt(character, index + 1, token);
      },
    );
  }

  private fitCharacterScale(model: THREE.Object3D): void {
    const bounds = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    bounds.getSize(size);

    if (size.y > 0.0001) {
      const scale = CONFIG.PLAYER_MODEL_HEIGHT / size.y;
      model.scale.setScalar(scale);
      bounds.setFromObject(model);
    }

    model.position.y -= bounds.min.y;
  }

  private bindAnimations(modelRoot: THREE.Object3D, clips: THREE.AnimationClip[]): void {
    this.mixer = new THREE.AnimationMixer(modelRoot);
    const asset = CHARACTER_ASSETS[this.activeCharacter];

    const runClip = this.findClip(clips, asset.runClipKeys ?? ['run', 'walk', 'move']);
    const idleClip = this.findClip(clips, asset.idleClipKeys ?? ['idle']);
    const deathClip = this.findClip(clips, asset.deathClipKeys ?? ['death', 'die', 'fall']);

    this.runAction = runClip ? this.mixer.clipAction(runClip) : null;
    if (this.runAction) {
      this.runAction.setLoop(THREE.LoopRepeat, Infinity);
      this.runAction.clampWhenFinished = false;
    }

    this.idleAction = idleClip ? this.mixer.clipAction(idleClip) : null;
    if (this.idleAction) {
      this.idleAction.setLoop(THREE.LoopRepeat, Infinity);
      this.idleAction.clampWhenFinished = false;
    }

    this.deathAction = deathClip ? this.mixer.clipAction(deathClip) : null;
    if (this.deathAction) {
      this.deathAction.setLoop(THREE.LoopOnce, 1);
      this.deathAction.clampWhenFinished = true;
    }

    this.animState = 'none';

    console.info(
      `[PlayerVisual] Clips found -> run: ${this.runAction !== null}, idle: ${this.idleAction !== null}, death: ${this.deathAction !== null}`,
    );
  }

  private clearAnimationBindings(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.activeModelRoot) {
        this.mixer.uncacheRoot(this.activeModelRoot);
      }
    }

    this.mixer = null;
    this.runAction = null;
    this.idleAction = null;
    this.deathAction = null;
    this.animState = 'none';
  }

  private clearLoadedModel(): void {
    if (!this.activeModelRoot || !this.activeModelPivot) return;
    this.activeModelPivot.remove(this.activeModelRoot);
    this.modelAnchor.remove(this.activeModelPivot);
    this.disposeModelObject(this.activeModelRoot);
    this.activeModelRoot = null;
    this.activeModelPivot = null;
  }

  private disposeModelObject(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        for (const material of mesh.material) material.dispose();
      } else {
        mesh.material.dispose();
      }
    });
  }

  private findClip(clips: THREE.AnimationClip[], keys: readonly string[]): THREE.AnimationClip | null {
    const loweredKeys = keys.map((key) => key.toLowerCase());
    for (const clip of clips) {
      const name = clip.name.toLowerCase();
      if (loweredKeys.some((key) => name === key || name.includes(key))) {
        return clip;
      }
    }
    return null;
  }

  private getRunTimeScale(): number {
    return CHARACTER_ASSETS[this.activeCharacter].runTimeScale ?? 1;
  }

  private updateAnimState(state: PlayerState, phase: GamePhase): void {
    if (!this.mixer) return;
    const gameplayPhase = phase === GamePhase.PLAYING || phase === GamePhase.TUTORIAL;

    if (!state.isAlive || phase === GamePhase.DEAD) {
      this.playDeath();
      return;
    }

    if (!gameplayPhase) {
      this.playIdle();
      return;
    }

    if (!state.isGrounded) {
      this.freezeRun();
      return;
    }

    this.playRun();
  }

  private playRun(): void {
    if (!this.runAction) {
      this.playIdle();
      return;
    }
    const runTimeScale = this.getRunTimeScale();

    if (this.animState === 'air') {
      this.runAction.paused = false;
      this.runAction.setEffectiveTimeScale(runTimeScale);
      this.animState = 'run';
      return;
    }

    if (this.animState === 'run') {
      this.runAction.setEffectiveTimeScale(runTimeScale);
      return;
    }

    this.fadeOutOthers(this.runAction);
    this.runAction.reset();
    this.runAction.paused = false;
    this.runAction.setEffectiveTimeScale(runTimeScale);
    this.runAction.fadeIn(0.1).play();
    this.animState = 'run';
  }

  private freezeRun(): void {
    if (!this.runAction) return;
    const runTimeScale = this.getRunTimeScale();

    if (this.animState !== 'run' && this.animState !== 'air') {
      this.fadeOutOthers(this.runAction);
      this.runAction.reset();
      this.runAction.paused = false;
      this.runAction.setEffectiveTimeScale(runTimeScale);
      this.runAction.fadeIn(0.08).play();
    }

    this.runAction.paused = true;
    this.animState = 'air';
  }

  private playDeath(): void {
    if (this.animState === 'death') return;

    if (!this.deathAction) {
      if (this.runAction) this.runAction.paused = true;
      if (this.idleAction) this.idleAction.paused = true;
      this.animState = 'death';
      return;
    }

    this.fadeOutOthers(this.deathAction);
    this.deathAction.reset();
    this.deathAction.paused = false;
    this.deathAction.setLoop(THREE.LoopOnce, 1);
    this.deathAction.clampWhenFinished = true;
    this.deathAction.fadeIn(0.08).play();
    this.animState = 'death';
  }

  private playIdle(): void {
    if (!this.idleAction) {
      if (this.runAction) this.runAction.paused = true;
      this.animState = 'idle';
      return;
    }

    if (this.animState === 'idle') return;

    this.fadeOutOthers(this.idleAction);
    this.idleAction.reset();
    this.idleAction.paused = false;
    this.idleAction.fadeIn(0.1).play();
    this.animState = 'idle';
  }

  private fadeOutOthers(active: THREE.AnimationAction): void {
    const actions = [this.runAction, this.idleAction, this.deathAction];
    for (const action of actions) {
      if (!action || action === active) continue;
      action.paused = false;
      action.fadeOut(0.08);
    }
  }
}
