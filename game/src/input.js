// Input is state, not events: handlers write into this object, the update
// step reads it once per fixed step. Keyboard (WASD/arrows + Space/X/Shift),
// mouse (click = shoot toward the click point) and basic touch (drag to move,
// tap to shoot) all feed the same state.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SHOOT = 4;
export const ACTION_PASS = 8;
export const ACTION_RESTART = 16;
export const ACTION_MUTE = 32;

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let mouseX = 0;
  let mouseY = 0;
  let mouseClicked = false;
  let touchActive = false;
  let touchX = 0;
  let touchY = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchMoved = false;

  function keyDown(e) {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    if (k === 'enter' || k === ' ') actions |= ACTION_CONFIRM;
    if (k === 'p' || k === 'escape') actions |= ACTION_PAUSE;
    if (k === 'x') actions |= ACTION_PASS;
    if (k === 'r') actions |= ACTION_RESTART;
    if (k === 'm') actions |= ACTION_MUTE;
  }
  function keyUp(e) { keys.delete(e.key.toLowerCase()); }
  function blur() { keys.clear(); }

  function mousePos(e) {
    const r = canvas.getBoundingClientRect();
    mouseX = e.clientX - r.left;
    mouseY = e.clientY - r.top;
  }
  function mouseDown(e) {
    mousePos(e);
    mouseClicked = true;
    actions |= ACTION_SHOOT;
  }
  function touchStart(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    const r = canvas.getBoundingClientRect();
    touchStartX = t.clientX - r.left;
    touchStartY = t.clientY - r.top;
    touchX = touchStartX;
    touchY = touchStartY;
    touchActive = true;
    touchMoved = false;
  }
  function touchMove(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    const r = canvas.getBoundingClientRect();
    touchX = t.clientX - r.left;
    touchY = t.clientY - r.top;
    if (Math.hypot(touchX - touchStartX, touchY - touchStartY) > 14) touchMoved = true;
  }
  function touchEnd(e) {
    e.preventDefault();
    touchActive = false;
    if (!touchMoved) { mouseX = touchX; mouseY = touchY; mouseClicked = true; actions |= ACTION_SHOOT; }
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', blur);
  canvas.addEventListener('mousedown', mouseDown);
  canvas.addEventListener('mousemove', mousePos);
  canvas.addEventListener('touchstart', touchStart, { passive: false });
  canvas.addEventListener('touchmove', touchMove, { passive: false });
  canvas.addEventListener('touchend', touchEnd, { passive: false });

  return {
    // Movement vector from keys or touch drag, normalised, in screen space
    // (x right, y down). The world maps screen y to pitch y directly.
    direction() {
      let x = 0;
      let y = 0;
      if (keys.has('a') || keys.has('arrowleft')) x -= 1;
      if (keys.has('d') || keys.has('arrowright')) x += 1;
      if (keys.has('w') || keys.has('arrowup')) y -= 1;
      if (keys.has('s') || keys.has('arrowdown')) y += 1;
      if (x === 0 && y === 0 && touchActive && touchMoved) {
        x = touchX - touchStartX;
        y = touchY - touchStartY;
        const len = Math.hypot(x, y);
        if (len > 8) { x /= len; y /= len; return { x, y, mag: Math.min(1, len / 60) }; }
        return { x: 0, y: 0, mag: 0 };
      }
      const len = Math.hypot(x, y);
      if (len === 0) return { x: 0, y: 0, mag: 0 };
      return { x: x / len, y: y / len, mag: 1 };
    },
    get sprint() { return keys.has('shift'); },
    get shootHeld() { return keys.has(' '); },
    // Mouse click point in CSS pixels (the renderer converts to world coords).
    takeClick() {
      if (!mouseClicked) return null;
      mouseClicked = false;
      return { x: mouseX, y: mouseY };
    },
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
  };
}
