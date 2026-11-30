// The staged scenes behind ?shot=start|day|night|build. Each one builds a real world through the
// game's own functions (teleport, give, placeBuilding, spawnWolf) and returns the moment to paint,
// so a screenshot is the renderer drawing genuine state rather than a drawing of its own.

import { FIELD, NIGHT, STEP } from './config.js';
import { SCREEN_PLAY, SCREEN_TITLE } from './render.js';

/** Walk the simulation forward without moving the player: wolves close in, fire flickers, particles rise. */
function settle(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) world.step(STEP, { mx: 0, my: 0 });
}

function setClock(world, fraction, phase) {
  world.state.dayTime = fraction * NIGHT.length;
  world.state.phase = phase;
  world.state.light = phase === 'night' ? 0.12 : phase === 'dusk' || phase === 'dawn' ? 0.5 : 1;
}

/** A camp with a fire, a short palisade and a torch: the thing the first day is for. */
function buildCamp(world, cx, cy) {
  world.placeBuilding('campfire', cx + 74, cy + 16, true);
  world.placeBuilding('torch', cx - 96, cy - 42, true);
  for (let i = 0; i < 5; i += 1) world.placeBuilding('wall', cx - 150 + i * 46, cy + 108, true);
  world.placeBuilding('wall', cx + 92, cy - 70, true);
}

export function stageShot(name, world) {
  world.reset();
  const state = world.state;
  const cx = state.player.x;
  const cy = state.player.y;

  if (name === 'day') {
    world.teleport(cx - 130, cy);
    setClock(world, 0.24, 'day');
    world.give('wood', 7);
    world.give('stone', 4);
    world.give('berry', 9);
    world.give('flint', 2);
    buildCamp(world, cx - 120, cy);
    state.player.hp = 82;
    state.player.hunger = 64;
    state.player.warmth = 91;
    state.kills = 2;
    state.day = 3;
    // Mid-gather, at a tree the camp was built beside.
    state.gatherKind = 'tree';
    state.gatherProgress = 0.34;
    state.player.facing = 0.4;
    state.message = '+2 wood';
    state.messageTimer = 3;
    settle(world, 0.9);
    state.gatherKind = 'tree';
    state.gatherProgress = 0.34;
    state.messageTimer = 3;
    return { screen: SCREEN_PLAY, best: 3, pointer: { x: cx + 120, y: cy - 40 } };
  }

  if (name === 'night') {
    world.teleport(cx - 40, cy);
    setClock(world, 0.78, 'night');
    world.give('wood', 3);
    world.give('stone', 1);
    world.give('berry', 4);
    buildCamp(world, cx - 60, cy);
    state.day = 4;
    state.player.hp = 46;
    state.player.hunger = 38;
    state.player.warmth = 57;
    state.player.facing = -0.5;
    state.kills = 5;
    // The pack, close enough to read on screen and already circling.
    const pack = [
      [-250, -60],
      [210, 40],
      [60, -220],
      [-120, 190],
    ];
    for (const [dx, dy] of pack) world.spawnWolf(cx + dx, cy + dy);
    settle(world, 1.2);
    state.player.hp = 46;
    state.message = 'Night 4 falls. 5 wolves are out.';
    state.messageTimer = 4;
    return { screen: SCREEN_PLAY, best: 3, pointer: { x: cx + 210, y: cy + 40 } };
  }

  if (name === 'build') {
    world.teleport(cx - 60, cy + 30);
    setClock(world, 0.52, 'day');
    world.give('wood', 12);
    world.give('stone', 7);
    world.give('berry', 14);
    world.give('flint', 3);
    buildCamp(world, cx - 70, cy + 10);
    state.selected = 'campfire';
    state.player.hp = 91;
    state.player.hunger = 72;
    state.player.warmth = 84;
    state.day = 2;
    state.kills = 1;
    state.message = 'Campfire built.';
    state.messageTimer = 2;
    settle(world, 0.6);
    state.selected = 'campfire';
    state.messageTimer = 2;
    return { screen: SCREEN_PLAY, best: 3, pointer: { x: cx + 150, y: cy + 90 } };
  }

  // 'start' and anything else: a base that has already survived a few nights, behind the title.
  world.teleport(cx - 40, cy);
  setClock(world, 0.30, 'day');
  world.give('wood', 9);
  world.give('stone', 5);
  world.give('berry', 11);
  world.give('flint', 2);
  buildCamp(world, cx - 60, cy);
  state.day = 5;
  state.player.hp = 88;
  state.player.hunger = 70;
  state.player.warmth = 93;
  state.kills = 11;
  state.message = '';
  state.messageTimer = 0;
  settle(world, 1.1);
  state.message = '';
  state.messageTimer = 0;
  return { screen: SCREEN_TITLE, best: 4, pointer: { x: cx + 90, y: cy } };
}

/** Field-space pointer for a staged scene, so the build ghost sits where the scene wants it. */
export function shotPointer(scene) {
  return scene.pointer ?? { x: FIELD.width / 2, y: FIELD.height / 2 };
}
