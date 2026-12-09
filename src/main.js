import './style.css';
import { Game } from './game/Game.js';

const canvas = document.getElementById('game-canvas');

// Block page scroll / pinch / double-tap zoom interactions on the game surface
canvas.style.touchAction = 'none';
document.documentElement.style.touchAction = 'none';
document.body.style.touchAction = 'none';

const blockGesture = (e) => {
  if (e.cancelable) e.preventDefault();
};

['gesturestart', 'gesturechange', 'gestureend'].forEach((type) => {
  document.addEventListener(type, blockGesture, { passive: false });
});

document.addEventListener(
  'touchmove',
  (e) => {
    if (e.cancelable) e.preventDefault();
  },
  { passive: false },
);

// Kill iOS double-tap zoom while keeping multi-touch for controls
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      if (e.cancelable) e.preventDefault();
    }
    lastTouchEnd = now;
  },
  { passive: false },
);

const game = new Game(canvas);
game.begin();

const params = new URLSearchParams(location.search);
if (params.get('touch') === '1') {
  document.documentElement.classList.add('touch-device');
  game.isTouch = true;
  game._autoQuality = true;
  if (game.quality !== 'low') game.applyQuality('low', { silent: true });
  game._setupTouchUi();
}
if (params.get('autostart') === '1') {
  // Autostart for smoke tests — unlock audio best-effort
  game.audio.unlock();
  game.start();
}

window.__GAME__ = game;
