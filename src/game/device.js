/** Touch / Safari / fullscreen helpers. */
export function isTouchPrimary() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const noHover = window.matchMedia?.('(hover: none)')?.matches;
  const touchPoints = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  // Prefer coarse pointer, but also catch iPadOS desktop UA with touch
  return !!(coarse || (noHover && touchPoints) || (touchPoints && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)));
}

export function supportsElementFullscreen() {
  const el = document.documentElement;
  const canRequest = !!(
    el.requestFullscreen ||
    el.webkitRequestFullscreen ||
    el.webkitRequestFullScreen
  );
  // iPhone Safari exposes webkitRequestFullscreen on video only; reject iPhone
  const iPhone = /iPhone|iPod/i.test(navigator.userAgent);
  return canRequest && !iPhone;
}

export function requestFullscreen(el = document.documentElement) {
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (!req) return Promise.reject(new Error('fullscreen unsupported'));
  return Promise.resolve(req.call(el));
}

export function exitFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
  if (!exit) return Promise.resolve();
  return Promise.resolve(exit.call(document));
}

export function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
