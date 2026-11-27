// Ridge Runner input: keyboard + mouse drag. Arrows (or WASD) fly the plane,
// Shift/Ctrl (or +/-) work the throttle, mouse drag steers the same way, and
// the usual keys pause, restart, mute and switch the camera.
import { clamp } from './rng.js';

export function makeInput() {
  const keys = new Set();
  const state = {
    pitch: 0, // -1 dive .. +1 climb
    roll: 0, // -1 left .. +1 right
    throttle: 0, // -1 cut .. +1 open
    dragPitch: 0,
    dragRoll: 0,
    dragging: false,
  };

  let lastX = 0;
  let lastY = 0;

  function recompute() {
    const up = keys.has('arrowup') || keys.has('w');
    const down = keys.has('arrowdown') || keys.has('s');
    const left = keys.has('arrowleft') || keys.has('a');
    const right = keys.has('arrowright') || keys.has('d');
    const thrUp = keys.has('shift') || keys.has('=') || keys.has('+');
    const thrDown = keys.has('control') || keys.has('-') || keys.has('_');
    state.pitch = (up ? 1 : 0) - (down ? 1 : 0) + state.dragPitch;
    state.roll = (right ? 1 : 0) - (left ? 1 : 0) + state.dragRoll;
    state.throttle = (thrUp ? 1 : 0) - (thrDown ? 1 : 0);
    state.pitch = clamp(state.pitch, -1, 1);
    state.roll = clamp(state.roll, -1, 1);
  }

  function keyName(e) {
    const k = e.key.toLowerCase();
    return k === ' ' ? 'space' : k;
  }

  const onKeyDown = (e) => {
    const k = keyName(e);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'space'].includes(k)) {
      e.preventDefault();
    }
    keys.add(k);
    recompute();
  };
  const onKeyUp = (e) => {
    keys.delete(keyName(e));
    recompute();
  };

  const onPointerDown = (e) => {
    if (e.target.closest('.overlay') || e.target.closest('button')) return;
    state.dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onPointerMove = (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    state.dragRoll = clamp(state.dragRoll + dx * 0.004, -1, 1);
    state.dragPitch = clamp(state.dragPitch - dy * 0.004, -1, 1);
    recompute();
  };
  const onPointerUp = () => {
    state.dragging = false;
    state.dragRoll = 0;
    state.dragPitch = 0;
    recompute();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('blur', () => {
    keys.clear();
    onPointerUp();
  });

  // Single-press actions: the game polls these and clears them.
  const pressed = new Set();
  const onPress = (e) => {
    pressed.add(keyName(e));
  };
  window.addEventListener('keydown', onPress);

  return {
    state,
    wasPressed(k) {
      return pressed.has(k.toLowerCase());
    },
    clearPressed() {
      pressed.clear();
    },
  };
}
