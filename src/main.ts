import { Game } from './Game';
import { THEME } from './config/palette';
import { BootLoadingOverlay } from './ui/BootLoadingOverlay';

function requireCanvas(): HTMLCanvasElement {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Canvas element #game-canvas not found');
  }
  return canvas;
}

const canvas = requireCanvas();

const rootStyle = document.documentElement.style;
rootStyle.setProperty('--ui-text', THEME.uiText);
rootStyle.setProperty('--ui-muted-text', THEME.uiMutedText);
rootStyle.setProperty('--ui-panel-bg', `${THEME.panelBackground}CC`);
rootStyle.setProperty('--ui-panel-border', THEME.panelBorder);
rootStyle.setProperty('--ui-shadow', THEME.tunnelBackground);

const BOOT_READY_TIMEOUT_MS = 12000;

function waitForBootReady(game: Game): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    let rafId: number | null = null;

    const finish = (): void => {
      if (done) return;
      done = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      resolve();
    };

    const timeoutId = window.setTimeout(() => {
      console.warn(
        `[Boot] Ready check timed out after ${BOOT_READY_TIMEOUT_MS}ms. Continuing to avoid loading lock.`,
      );
      finish();
    }, BOOT_READY_TIMEOUT_MS);

    const tick = (): void => {
      if (game.isBootReady()) {
        window.clearTimeout(timeoutId);
        finish();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    tick();
  });
}

async function boot(): Promise<void> {
  const loadingOverlay = new BootLoadingOverlay();
  loadingOverlay.show();

  const game = new Game(canvas);
  await waitForBootReady(game);
  loadingOverlay.hide();
}

void boot();
