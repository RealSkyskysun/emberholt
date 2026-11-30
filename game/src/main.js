// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps, and
// the renderer paints it. Four screens: title, play, paused, dead.
//
// ?seed=N fixes the world. ?shot=start|day|night|build stages a scene, paints it twice and sets
// window.__shotReady, which is what the screenshots are taken from.

import { BEST_KEY, FIELD, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import { createInput } from './input.js';
import { createRenderer, SCREEN_DEAD, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { shotPointer, stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const state = world.state;
const renderer = createRenderer(canvas);

/** What the renderer reads: the tile grid and the camera, refreshed before each paint. */
state.tiles = world.tiles;
state.camera = world.camera(FIELD.width, FIELD.height);

// A handle for tools/playtest.mjs, and for poking at a run from the console.
window.__emberholt = { world, state, screen: SCREEN_TITLE };

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off: the best run then lasts this visit only.
  }
}

function announce(message) {
  status.textContent = message;
}

// ---- staged scenes -----------------------------------------------------

function runShot(name) {
  const scene = stageShot(name, world);
  const pointer = shotPointer(scene);
  state.camera = world.camera(FIELD.width, FIELD.height);
  let painted = 0;
  function paint() {
    renderer.draw(state, scene.screen, scene.best, pointer);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

// ---- the game ----------------------------------------------------------

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let pointer = { x: state.player.x, y: state.player.y };
  /** A click waits here until a step can take it: a frame that lands between steps must not drop it. */
  let pendingClick = false;

  function startGame() {
    world.reset();
    state.tiles = world.tiles;
    accumulator = 0;
    pointer = { x: state.player.x, y: state.player.y };
    screen = SCREEN_PLAY;
    announce('Emberholt. Gather wood and stone, build a campfire before dusk.');
  }

  function endGame() {
    screen = SCREEN_DEAD;
    const run = Math.max(1, state.day);
    if (run > best) {
      best = run;
      saveBest(best);
    }
    announce(`You died on day ${run}. Best run ${best} days.`);
  }

  function handleKeys() {
    if (input.consume('Space') || input.consume('Enter')) {
      if (screen === SCREEN_TITLE || screen === SCREEN_DEAD) startGame();
    }
    if (input.consume('KeyP')) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (input.consume('Digit1')) state.selected = state.selected === 'campfire' ? null : 'campfire';
    if (input.consume('Digit2')) state.selected = state.selected === 'wall' ? null : 'wall';
    if (input.consume('Digit3')) state.selected = state.selected === 'torch' ? null : 'torch';
    if (input.consume('Escape')) state.selected = null;
    if (input.consume('KeyR') && screen === SCREEN_PLAY) world.refuel();
  }

  /** One simulation step. `clicked` is true on the first step after a click, so a click places or swings once. */
  function step(clicked) {
    world.step(STEP, {
      mx: input.moveX(),
      my: input.moveY(),
      gather: input.gather(),
      eat: input.eat(),
      clicked,
      aimX: pointer.x,
      aimY: pointer.y,
    });
    if (state.events.died) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleKeys();

    const field = renderer.toField(input.mouse.x, input.mouse.y);
    state.camera = world.camera(FIELD.width, FIELD.height);
    pointer = { x: field.x + state.camera.x, y: field.y + state.camera.y };

    // A click starts a run from the title or the death screen; in play it is the step's one click.
    let clicked = input.takeClicks() > 0;
    if (clicked && (screen === SCREEN_TITLE || screen === SCREEN_DEAD)) {
      startGame();
      clicked = false;
    }
    if (clicked) pendingClick = true;
    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP) {
        step(pendingClick);
        pendingClick = false;
        accumulator -= STEP;
        if (screen !== SCREEN_PLAY) break;
      }
    } else {
      accumulator = 0;
      pendingClick = false;
    }
    input.endFrame();

    window.__emberholt.screen = screen;
    window.__emberholt.pointer = pointer;
    renderer.draw(state, screen, best, screen === SCREEN_PLAY ? pointer : null);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Emberholt. Press Space or click to begin.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
