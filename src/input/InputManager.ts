import { InputFrame } from '../types';

// Keyboard input → InputFrame.
// Pull-based (poll once per frame) to keep input deterministic with game tick.
// Touch stubs are present — full implementation is a future milestone.

export class InputManager {
  private readonly keys: Set<string> = new Set();

  // Touch state (stubs for future implementation)
  private touchStartX: number = 0;
  private touchStartY: number = 0;
  private touchJump:   boolean = false;
  private touchLeft:   boolean = false;
  private touchRight:  boolean = false;
  private touchShiftL: boolean = false;
  private touchShiftR: boolean = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // TOUCH STUBS — architecture ready, not fully implemented yet
    this.registerTouchHandlers();
  }

  // Returns a clean InputFrame snapshot for this frame.
  // Consumed once by PlayerController — no mutable state shared.
  poll(): InputFrame {
    return {
      moveLeft:   this.keys.has('ArrowLeft')  || this.keys.has('KeyA') || this.touchLeft,
      moveRight:  this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touchRight,
      jump:       this.keys.has('Space') || this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchJump,
      shiftLeft:  this.keys.has('KeyQ') || this.touchShiftL,
      shiftRight: this.keys.has('KeyE') || this.touchShiftR,
      restart:    this.keys.has('KeyR'),
    };
  }

  // Clears one-frame inputs (e.g., jump should not fire every frame if held)
  // Called by Game after consuming the frame.
  clearOneShot(): void {
    this.touchJump   = false;
    this.touchShiftL = false;
    this.touchShiftR = false;
  }

  // ─── Touch Stubs ────────────────────────────────────────────────────────
  // Basic swipe detection placeholder. Thresholds need tuning.
  // Full touch UX is a separate milestone after keyboard prototype is solid.
  private registerTouchHandlers(): void {
    const canvas = document.getElementById('game-canvas');
    if (!canvas) return;

    canvas.addEventListener('touchstart', (e: Event) => {
      const te = e as TouchEvent;
      te.preventDefault();
      const touch = te.touches[0];
      this.touchStartX = touch.clientX;
      this.touchStartY = touch.clientY;
    }, { passive: false });

    canvas.addEventListener('touchend', (e: Event) => {
      const te = e as TouchEvent;
      te.preventDefault();
      const touch = te.changedTouches[0];
      const dx = touch.clientX - this.touchStartX;
      const dy = touch.clientY - this.touchStartY;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      const SWIPE_THRESHOLD = 30;

      if (adx < SWIPE_THRESHOLD && ady < SWIPE_THRESHOLD) {
        // Tap = jump
        this.touchJump = true;
      } else if (adx > ady) {
        // Horizontal swipe = move (held during swipe for lateral movement)
        // For now, treat as one-shot shift
        if (dx < 0) this.touchShiftL = true;
        else         this.touchShiftR = true;
      } else {
        // Vertical swipe — reserved
      }
    }, { passive: false });
  }
}
