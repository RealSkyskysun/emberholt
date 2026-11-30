// Input only: which keys are held, where the pointer is, and the clicks since the last frame.
// Every action the game takes is read from here, so a staged screenshot can drive the same
// interface instead of the keyboard.

const MOVE_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
};

export function createInput(canvas) {
  const held = new Set();
  const mouse = { x: 0, y: 0, down: false };
  let clicks = 0;
  let pressed = new Set();

  function onKeyDown(event) {
    if (event.repeat) return;
    held.add(event.code);
    pressed.add(event.code);
    // Keys the page would scroll with are ours while the game runs.
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
  }
  function onKeyUp(event) {
    held.delete(event.code);
  }
  function onPointerMove(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = event.clientX - rect.left;
    mouse.y = event.clientY - rect.top;
  }
  function onPointerDown(event) {
    if (event.button === 0) {
      clicks += 1;
      mouse.down = true;
      onPointerMove(event);
    }
  }
  function onPointerUp() {
    mouse.down = false;
  }
  function onBlur() {
    held.clear();
    mouse.down = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);

  const axis = (names) => (names.some((code) => held.has(code)) ? 1 : 0);

  return {
    mouse,
    /** Held state of one key code. */
    held: (code) => held.has(code),
    /** True once for each press since the last call. */
    consume: (code) => pressed.has(code),
    /** Direction the player is steering, each -1, 0 or 1. */
    moveX: () => axis(MOVE_KEYS.right) - axis(MOVE_KEYS.left),
    moveY: () => axis(MOVE_KEYS.down) - axis(MOVE_KEYS.up),
    gather: () => held.has('KeyE'),
    eat: () => held.has('KeyF'),
    /** Clicks since the last frame, then cleared. */
    takeClicks: () => {
      const n = clicks;
      clicks = 0;
      return n;
    },
    /** Drop the press flags at the end of a frame. */
    endFrame: () => {
      pressed = new Set();
    },
    destroy: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', onPointerUp);
    },
  };
}

/** A stand-in for a staged screenshot: the same interface, driven by numbers. */
export function createScriptedInput() {
  const state = { mx: 0, my: 0, gather: false, eat: false, click: 0 };
  return {
    mouse: { x: 0, y: 0, down: false },
    state,
    held: () => false,
    consume: () => false,
    moveX: () => state.mx,
    moveY: () => state.my,
    gather: () => state.gather,
    eat: () => state.eat,
    takeClicks: () => {
      const n = state.click;
      state.click = 0;
      return n;
    },
    endFrame: () => {},
    destroy: () => {},
  };
}
