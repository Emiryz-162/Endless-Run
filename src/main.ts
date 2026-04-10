import { Game } from './Game';
import { THEME } from './config/palette';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (!canvas) throw new Error('Canvas element #game-canvas not found');

const rootStyle = document.documentElement.style;
rootStyle.setProperty('--ui-text', THEME.uiText);
rootStyle.setProperty('--ui-muted-text', THEME.uiMutedText);
rootStyle.setProperty('--ui-panel-bg', `${THEME.panelBackground}CC`);
rootStyle.setProperty('--ui-panel-border', THEME.panelBorder);
rootStyle.setProperty('--ui-shadow', THEME.tunnelBackground);

new Game(canvas);
