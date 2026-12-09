import './style.css';
import { Game } from './game/Game.js';

const canvas = document.getElementById('game-canvas');
const game = new Game(canvas);
game.begin();

// Auto-start for automated smoke tests when ?autostart=1
const params = new URLSearchParams(location.search);
if (params.get('autostart') === '1') {
  game.start();
}

window.__GAME__ = game;
