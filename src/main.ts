import { Game } from './Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (!canvas) throw new Error('Canvas element #game-canvas not found');

// Kick off the game — no menu, straight to gameplay for prototype
new Game(canvas);
