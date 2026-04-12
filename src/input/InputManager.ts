import { InputFrame } from '../types';

type Zone = 'left' | 'center' | 'right';

interface TouchTrack {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  zone: Zone;
  consumedJumpSwipe: boolean;
}

// Keyboard + touch input to InputFrame.
// Touch behavior:
// - Hold left/right thirds for continuous lateral movement.
// - Tap center third to jump.
// - Swipe up anywhere to jump.
// Keyboard behavior:
// - Escape emits one-shot pause intent.
export class InputManager {
  private readonly keys: Set<string> = new Set();

  private readonly activeTouches: Map<number, TouchTrack> = new Map();
  private touchJumpQueued = false;
  private pauseQueued = false;
  private touchLeftHeld = false;
  private touchRightHeld = false;

  private static readonly TAP_MOVE_THRESHOLD = 18;
  private static readonly SWIPE_UP_THRESHOLD = 34;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        this.pauseQueued = true;
        e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.activeTouches.clear();
      this.touchLeftHeld = false;
      this.touchRightHeld = false;
      this.touchJumpQueued = false;
      this.pauseQueued = false;
    });

    this.registerTouchHandlers();
  }

  poll(): InputFrame {
    return {
      moveLeft: this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.touchLeftHeld,
      moveRight: this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touchRightHeld,
      jump:
        this.keys.has('Space') ||
        this.keys.has('KeyW') ||
        this.keys.has('ArrowUp') ||
        this.touchJumpQueued,
      restart: this.keys.has('KeyR'),
      pause: this.pauseQueued,
    };
  }

  clearOneShot(): void {
    this.touchJumpQueued = false;
    this.pauseQueued = false;
  }

  private registerTouchHandlers(): void {
    const canvas = document.getElementById('game-canvas');
    if (!canvas) return;

    const onStart = (e: TouchEvent): void => {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        this.activeTouches.set(t.identifier, {
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          lastY: t.clientY,
          zone: this.zoneForX(t.clientX),
          consumedJumpSwipe: false,
        });
      }
      this.recomputeHeldDirections();
    };

    const onMove = (e: TouchEvent): void => {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const track = this.activeTouches.get(t.identifier);
        if (!track) continue;

        const dx = t.clientX - track.startX;
        const dy = t.clientY - track.startY;

        track.lastX = t.clientX;
        track.lastY = t.clientY;
        track.zone = this.zoneForX(t.clientX);

        const upwardSwipe =
          dy <= -InputManager.SWIPE_UP_THRESHOLD &&
          Math.abs(dy) > Math.abs(dx) * 1.2;
        if (upwardSwipe && !track.consumedJumpSwipe) {
          this.touchJumpQueued = true;
          track.consumedJumpSwipe = true;
        }
      }
      this.recomputeHeldDirections();
    };

    const onEndLike = (e: TouchEvent): void => {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const track = this.activeTouches.get(t.identifier);
        if (!track) continue;

        const dx = t.clientX - track.startX;
        const dy = t.clientY - track.startY;
        const movedLittle =
          Math.abs(dx) <= InputManager.TAP_MOVE_THRESHOLD &&
          Math.abs(dy) <= InputManager.TAP_MOVE_THRESHOLD;

        if (movedLittle && track.zone === 'center') {
          this.touchJumpQueued = true;
        }

        this.activeTouches.delete(t.identifier);
      }
      this.recomputeHeldDirections();
    };

    canvas.addEventListener('touchstart', onStart, { passive: false });
    canvas.addEventListener('touchmove', onMove, { passive: false });
    canvas.addEventListener('touchend', onEndLike, { passive: false });
    canvas.addEventListener('touchcancel', onEndLike, { passive: false });
  }

  private zoneForX(x: number): Zone {
    const width = Math.max(window.innerWidth, 1);
    const normalized = x / width;
    if (normalized < 1 / 3) return 'left';
    if (normalized > 2 / 3) return 'right';
    return 'center';
  }

  private recomputeHeldDirections(): void {
    let left = false;
    let right = false;

    for (const track of this.activeTouches.values()) {
      if (track.zone === 'left') left = true;
      if (track.zone === 'right') right = true;
    }

    this.touchLeftHeld = left;
    this.touchRightHeld = right;
  }
}
