// The simulation: terrain, resources, buildings, wolves, the day cycle and the player's needs.
// It knows nothing about the canvas. Renderer reads `state`; main.js feeds it a command each
// frame. Everything here is seeded, so the same seed replays the same world and the same scene.

import { BUILD, FIELD, NIGHT, PLAYER, RESOURCE, STEP, TILE, WOLF, WORLD } from './config.js';

export const TERRAIN = { WATER: 0, GRASS: 1, GRASS_DARK: 2, GRASS_DRY: 3, DIRT: 4, STONE: 5 };

const GATHER_KINDS = { tree: 'wood', rock: 'stone', bush: 'berry' };

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smooth step between two edges, for the light curve. */
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createWorld(rng) {
  const cols = WORLD.cols;
  const rows = WORLD.rows;
  const tiles = new Uint8Array(cols * rows);

  const state = {
    time: 0,
    dayTime: 0,
    day: 1,
    night: 0,
    light: 1,
    phase: 'day',
    player: null,
    inventory: { wood: 0, stone: 0, berry: 0, flint: 0 },
    nodes: [],
    buildings: [],
    wolves: [],
    particles: [],
    selected: null,
    gatherKind: null,
    gatherProgress: 0,
    message: '',
    messageTimer: 0,
    dead: false,
    events: { nightBegan: false, dawnBegan: false, died: false },
    kills: 0,
  };

  const index = (col, row) => row * cols + col;
  const tileAt = (x, y) => {
    const col = Math.floor(x / TILE);
    const row = Math.floor(y / TILE);
    if (col < 0 || row < 0 || col >= cols || row >= rows) return TERRAIN.WATER;
    return tiles[index(col, row)] & 0xf;
  };
  const isWater = (x, y) => tileAt(x, y) === TERRAIN.WATER;

  // ---- generation ------------------------------------------------------

  function paint(col, row, value) {
    if (col < 0 || row < 0 || col >= cols || row >= rows) return;
    tiles[index(col, row)] = value;
  }

  /** A lake is a few overlapping circles with a jagged rim, so no edge is a clean arc. */
  function carveLake(cx, cy, radius) {
    for (let col = 0; col < cols; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        const dx = col - cx;
        const dy = row - cy;
        const wobble = 1 + Math.sin(col * 1.7 + row * 0.9) * 0.18 + Math.cos(row * 2.3 - col * 0.6) * 0.12;
        if (Math.hypot(dx, dy) < radius * wobble) paint(col, row, TERRAIN.WATER);
      }
    }
  }

  function generate() {
    tiles.fill(TERRAIN.GRASS);
    // Grass in three shades, in soft bands, so the ground is never one flat colour.
    for (let col = 0; col < cols; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        const n = Math.sin(col * 0.55 + row * 0.31) + Math.cos(row * 0.72 - col * 0.24);
        paint(col, row, n > 0.7 ? TERRAIN.GRASS_DARK : n < -0.9 ? TERRAIN.GRASS_DRY : TERRAIN.GRASS);
      }
    }
    // Lakes in the corners and one below the clearing.
    carveLake(6.5, 5.5, 4.2);
    carveLake(cols - 6.5, rows - 6, 4.6);
    carveLake(9, rows - 4.5, 3.2);
    // A dirt clearing where the run starts, and a bare stone shelf to the east.
    const spawnCol = Math.floor(cols / 2);
    const spawnRow = Math.floor(rows / 2);
    for (let col = 0; col < cols; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        const d = Math.hypot(col - spawnCol, row - spawnRow);
        if (d < 3.3) paint(col, row, TERRAIN.DIRT);
        const shelf = Math.hypot(col - (cols - 10), row - 7);
        if (shelf < 3.4) paint(col, row, TERRAIN.STONE);
      }
    }
  }

  /** Where resources stand: a clearing is left around the start so the first walk is short but open. */
  function scatterNodes() {
    state.nodes = [];
    const spawnX = (cols / 2) * TILE;
    const spawnY = (rows / 2) * TILE;
    for (let col = 1; col < cols - 1; col += 1) {
      for (let row = 1; row < rows - 1; row += 1) {
        const x = (col + 0.5) * TILE + rng.range(-12, 12);
        const y = (row + 0.5) * TILE + rng.range(-12, 12);
        if (isWater(x, y)) continue;
        const nearSpawn = Math.hypot(x - spawnX, y - spawnY) < 190;
        const roll = rng.next();
        const terrain = tileAt(x, y);
        if (terrain === TERRAIN.STONE) {
          if (roll < 0.30) state.nodes.push(makeNode('rock', x, y));
          continue;
        }
        if (nearSpawn) continue;
        if (roll < 0.16) state.nodes.push(makeNode('tree', x, y));
        else if (roll < 0.205) state.nodes.push(makeNode('rock', x, y));
        else if (roll < 0.255) state.nodes.push(makeNode('bush', x, y));
      }
    }
    // Two of each near the clearing, whatever the dice said, so the first minute always has work.
    const ring = [
      ['tree', spawnX + 250, spawnY - 120],
      ['tree', spawnX - 265, spawnY + 90],
      ['rock', spawnX + 120, spawnY + 235],
      ['bush', spawnX - 150, spawnY - 210],
      ['bush', spawnX + 300, spawnY + 190],
    ];
    for (const [kind, x, y] of ring) {
      if (!isWater(x, y)) state.nodes.push(makeNode(kind, x, y));
    }
  }

  function makeNode(kind, x, y) {
    const spec = RESOURCE[kind];
    return {
      kind,
      x,
      y,
      radius: spec.radius,
      health: spec.health,
      maxHealth: spec.health,
      regrow: 0,
      depleted: false,
      seed: rng.next() * 1000,
    };
  }

  // ---- lifecycle -------------------------------------------------------

  function reset() {
    generate();
    scatterNodes();
    state.time = 0;
    state.dayTime = 0;
    state.day = 1;
    state.night = 0;
    state.light = 1;
    state.phase = 'day';
    state.inventory = { wood: 0, stone: 0, berry: 0, flint: 0 };
    state.buildings = [];
    state.wolves = [];
    state.particles = [];
    state.selected = null;
    state.gatherKind = null;
    state.gatherProgress = 0;
    state.message = 'Gather wood and stone, then build a campfire before dusk.';
    state.messageTimer = 5.5;
    state.dead = false;
    state.kills = 0;
    state.events = { nightBegan: false, dawnBegan: false, died: false };
    state.player = {
      x: (cols / 2) * TILE,
      y: (rows / 2) * TILE,
      vx: 0,
      vy: 0,
      facing: Math.PI / 2,
      hp: PLAYER.maxHealth,
      hunger: PLAYER.maxHunger,
      warmth: PLAYER.maxWarmth,
      swing: 0,
      swingCooldown: 0,
      invulnerable: 0,
      sinceDamage: 99,
      walk: 0,
      moving: false,
      hurt: 0,
    };
  }

  // ---- helpers the scenes use -----------------------------------------

  function teleport(x, y) {
    state.player.x = x;
    state.player.y = y;
  }

  function give(kind, amount) {
    state.inventory[kind] = clamp((state.inventory[kind] ?? 0) + amount, 0, 99);
  }

  function say(text, seconds = 3) {
    state.message = text;
    state.messageTimer = seconds;
  }

  /** Pay for a build and put it down; used by clicks and by the staged scenes alike. */
  function placeBuilding(kind, x, y, free = false) {
    const cost = BUILD[kind];
    if (!cost) return false;
    if (isWater(x, y)) {
      say('Not on water.', 1.5);
      return false;
    }
    if (Math.hypot(x - state.player.x, y - state.player.y) > 220) {
      say('Too far away to build there.', 1.5);
      return false;
    }
    for (const other of state.buildings) {
      if (Math.hypot(other.x - x, other.y - y) < cost.radius * 1.1 && kind !== 'wall') {
        say('Something already stands there.', 1.5);
        return false;
      }
      if (kind === 'wall' && Math.hypot(other.x - x, other.y - y) < 30) {
        say('Something already stands there.', 1.5);
        return false;
      }
    }
    if (!free) {
      if (state.inventory.wood < cost.wood) {
        say(`Not enough wood for a ${cost.label.toLowerCase()}.`);
        return false;
      }
      if (state.inventory.stone < cost.stone) {
        say(`Not enough stone for a ${cost.label.toLowerCase()}.`);
        return false;
      }
      state.inventory.wood -= cost.wood;
      state.inventory.stone -= cost.stone;
    }
    state.buildings.push({ kind, x, y, seed: rng.next() * 1000, lit: kind === 'campfire', fuel: kind === 'campfire' ? 150 : 0 });
    say(`${cost.label} built.`, 2);
    return true;
  }

  function spawnWolf(x, y) {
    state.wolves.push({
      x,
      y,
      vx: 0,
      vy: 0,
      hp: WOLF.health,
      cooldown: 0,
      hurt: 0,
      dead: false,
      deadTimer: 0,
      facing: 0,
      walk: rng.next() * 6,
      seed: rng.next() * 1000,
    });
  }

  /** A ring of wolves around the player, each on open ground. */
  function spawnNightPack(count) {
    for (let i = 0; i < count; i += 1) {
      let x = 0;
      let y = 0;
      for (let tries = 0; tries < 40; tries += 1) {
        const angle = rng.range(0, Math.PI * 2);
        const distance = rng.range(NIGHT.spawnDistance * 0.7, NIGHT.spawnDistance);
        x = clamp(state.player.x + Math.cos(angle) * distance, 60, WORLD.width - 60);
        y = clamp(state.player.y + Math.sin(angle) * distance, 60, WORLD.height - 60);
        if (!isWater(x, y)) break;
      }
      spawnWolf(x, y);
    }
  }

  // ---- collision -------------------------------------------------------

  /** Is a circle at (x, y) of radius r inside something solid? Water, walls, trunks and boulders. */
  function blocked(x, y, r, forWolf = false) {
    if (x < r || y < r || x > WORLD.width - r || y > WORLD.height - r) return true;
    if (isWater(x, y) || isWater(x + r, y) || isWater(x - r, y) || isWater(x, y + r) || isWater(x, y - r)) return true;
    for (const node of state.nodes) {
      if (node.depleted || node.kind === 'bush') continue;
      if (Math.hypot(node.x - x, node.y - y) < node.radius * 0.62 + r) return true;
    }
    for (const building of state.buildings) {
      if (building.kind !== 'wall') continue;
      if (Math.hypot(building.x - x, building.y - y) < 21 + r) return true;
    }
    return false;
  }

  // ---- gathering -------------------------------------------------------

  function nearestNode(maxDistance) {
    const player = state.player;
    let best = null;
    let bestDistance = maxDistance;
    for (const node of state.nodes) {
      if (node.depleted) continue;
      const d = Math.hypot(node.x - player.x, node.y - player.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = node;
      }
    }
    return best;
  }

  function nodeLabel(kind) {
    return kind === 'tree' ? 'wood' : kind === 'rock' ? 'stone' : 'berries';
  }

  function gatherTick(dt) {
    const node = nearestNode(PLAYER.gatherReach + 12);
    if (!node) {
      state.gatherProgress = 0;
      state.gatherKind = null;
      return;
    }
    if (state.gatherKind !== node.kind) {
      state.gatherKind = node.kind;
      state.gatherProgress = 0;
    }
    state.gatherProgress += dt;
    if (state.gatherProgress < RESOURCE.gatherTime) return;
    state.gatherProgress = 0;
    node.health -= 1;
    const spec = RESOURCE[node.kind];
    const yielded = spec.yield;
    give(GATHER_KINDS[node.kind], yielded);
    if (node.kind === 'rock' && rng.chance(0.45)) give('flint', 1);
    emitBurst(node.x, node.y, node.kind === 'tree' ? 5 : 4, node.kind === 'bush' ? '#c8455a' : '#8a7a5a');
    if (node.health <= 0) {
      node.depleted = true;
      node.regrow = spec.regrow;
      say(`The ${node.kind === 'tree' ? 'tree' : node.kind === 'rock' ? 'boulder' : 'bush'} is spent.`, 2);
    } else {
      say(`+${yielded} ${nodeLabel(node.kind)}`, 1.4);
    }
  }

  // ---- particles -------------------------------------------------------

  function emitBurst(x, y, count, color) {
    for (let i = 0; i < count; i += 1) {
      const angle = rng.range(0, Math.PI * 2);
      const speed = rng.range(30, 90);
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        life: rng.range(0.4, 0.8),
        maxLife: 0.8,
        color,
        size: rng.range(1.5, 3.5),
        gravity: 90,
      });
    }
  }

  function updateParticles(dt) {
    const list = state.particles;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.gravity ?? 0) * dt;
      p.vx *= 0.98;
    }
    // Embers off every lit fire: the fire is what a night looks like.
    for (const building of state.buildings) {
      if (building.kind !== 'campfire' || !building.lit) continue;
      if (rng.chance(0.5)) {
        state.particles.push({
          x: building.x + rng.range(-10, 10),
          y: building.y + rng.range(-4, 4),
          vx: rng.range(-8, 8),
          vy: rng.range(-46, -22),
          life: rng.range(0.5, 1.3),
          maxLife: 1.3,
          color: rng.chance(0.4) ? '#ffd27a' : '#ff7a34',
          size: rng.range(1.2, 2.6),
          gravity: -6,
        });
      }
    }
    if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
  }

  // ---- combat ----------------------------------------------------------

  function swingAt(aimX, aimY) {
    const player = state.player;
    if (player.swingCooldown > 0) return;
    player.swingCooldown = PLAYER.swingCooldown;
    player.swing = PLAYER.swingTime;
    const angle = Math.atan2(aimY - player.y, aimX - player.x);
    player.facing = angle;
    let hits = 0;
    for (const wolf of state.wolves) {
      if (wolf.dead) continue;
      const dx = wolf.x - player.x;
      const dy = wolf.y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance > PLAYER.reach + WOLF.radius) continue;
      const toWolf = Math.atan2(dy, dx);
      let delta = Math.abs(((toWolf - angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (delta > 0.95) continue;
      wolf.hp -= 1;
      wolf.hurt = 0.2;
      const push = WOLF.knockback;
      wolf.x = clamp(wolf.x + Math.cos(toWolf) * push, 20, WORLD.width - 20);
      wolf.y = clamp(wolf.y + Math.sin(toWolf) * push, 20, WORLD.height - 20);
      hits += 1;
      emitBurst(wolf.x, wolf.y, 3, '#b9666b');
      if (wolf.hp <= 0) {
        wolf.dead = true;
        wolf.deadTimer = 2.4;
        state.kills += 1;
      }
    }
    if (hits > 0) say(hits > 1 ? 'The axe lands twice.' : 'The axe bites.', 1.2);
  }

  // ---- the clock -------------------------------------------------------

  function updateClock(dt) {
    const previous = state.phase;
    state.dayTime += dt;
    if (state.dayTime >= NIGHT.length) {
      state.dayTime -= NIGHT.length;
      state.day += 1;
      state.night = 0;
      say(`Dawn. Day ${state.day}.`, 3);
    }
    const f = state.dayTime / NIGHT.length;
    const dusk = NIGHT.dusk;
    const dawn = NIGHT.dawn;
    let phase;
    let light;
    if (f < dusk - 0.08) {
      phase = 'day';
      light = 1;
    } else if (f < dusk) {
      phase = 'dusk';
      light = 1 - smoothstep(dusk - 0.08, dusk, f) * 0.88;
    } else if (f < dawn - 0.02) {
      phase = 'night';
      light = 0.12;
    } else {
      phase = 'dawn';
      light = 0.12 + smoothstep(dawn - 0.02, 1, f) * 0.88;
    }
    state.phase = phase;
    state.light = light;

    if (phase === 'night' && previous !== 'night') {
      state.night += 1;
      const count = Math.min(NIGHT.wolvesMax, NIGHT.wolvesFirst + (state.night - 1) * NIGHT.wolvesPerNight);
      spawnNightPack(count);
      state.events.nightBegan = true;
      say(`Night ${state.night} falls. ${count} wolves are out.`, 4);
    }
    if (phase === 'dawn' && previous === 'night') {
      state.events.dawnBegan = true;
      say('The pack slinks away at first light.', 3);
    }
  }

  // ---- a step ----------------------------------------------------------

  function step(dt, cmd = {}) {
    const player = state.player;
    state.events = { nightBegan: false, dawnBegan: false, died: false };
    if (state.dead) return state;
    state.time += dt;
    if (state.messageTimer > 0) state.messageTimer = Math.max(0, state.messageTimer - dt);
    updateClock(dt);

    // Movement, axis by axis, so a wall stops one direction and not the other.
    const mx = clamp(cmd.mx ?? 0, -1, 1);
    const my = clamp(cmd.my ?? 0, -1, 1);
    const length = Math.hypot(mx, my) || 1;
    const speed = PLAYER.speed;
    const dx = (mx / length) * speed * dt;
    const dy = (my / length) * speed * dt;
    player.moving = mx !== 0 || my !== 0;
    if (player.moving) {
      player.facing = Math.atan2(my, mx);
      player.walk += dt * 9;
    }
    if (dx !== 0 && !blocked(player.x + dx, player.y, PLAYER.radius)) player.x += dx;
    if (dy !== 0 && !blocked(player.x, player.y + dy, PLAYER.radius)) player.y += dy;

    // Timers.
    player.swingCooldown = Math.max(0, player.swingCooldown - dt);
    player.swing = Math.max(0, player.swing - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.hurt = Math.max(0, player.hurt - dt);
    player.sinceDamage += dt;

    // Gather: hold the key beside a tree, boulder or bush.
    if (cmd.gather) gatherTick(dt);
    else {
      state.gatherProgress = 0;
      state.gatherKind = null;
    }

    // A click is a placement while a build is selected, an axe swing otherwise.
    if (cmd.clicked) {
      if (state.selected) {
        placeBuilding(state.selected, cmd.aimX ?? player.x, cmd.aimY ?? player.y);
      } else {
        swingAt(cmd.aimX ?? player.x + Math.cos(player.facing) * 40, cmd.aimY ?? player.y + Math.sin(player.facing) * 40);
      }
    }

    // Eating a handful of berries.
    if (cmd.eat) {
      if (state.inventory.berry > 0 && player.hunger < PLAYER.maxHunger - 1) {
        state.inventory.berry -= 1;
        player.hunger = clamp(player.hunger + 24, 0, PLAYER.maxHunger);
        say('You eat a handful of berries.', 1.6);
      }
    }

    // Needs: hunger always, warmth by the clock, both fed by a fire.
    const nearFire = state.buildings.some((b) => (b.kind === 'campfire' && b.lit) || b.kind === 'torch')
      ? state.buildings.reduce((best, b) => {
          if (!((b.kind === 'campfire' && b.lit) || b.kind === 'torch')) return best;
          const reach = b.kind === 'campfire' ? 165 : 92;
          const d = Math.hypot(b.x - player.x, b.y - player.y);
          return d < reach ? 1 : best;
        }, 0)
      : 0;

    player.hunger = clamp(player.hunger - PLAYER.hungerRate * dt, 0, PLAYER.maxHunger);
    const nightCold = state.phase === 'night' || state.phase === 'dusk';
    if (nightCold && !nearFire) player.warmth = clamp(player.warmth - PLAYER.warmthNightRate * dt, 0, PLAYER.maxWarmth);
    else if (nearFire) player.warmth = clamp(player.warmth + 14 * dt, 0, PLAYER.maxWarmth);
    else player.warmth = clamp(player.warmth - PLAYER.warmthDayRate * dt, 0, PLAYER.maxWarmth);

    // Health: drains when starving or freezing, returns when comfortable and out of the fight.
    if (player.hunger <= 0) player.hp -= PLAYER.starveRate * dt;
    if (player.warmth <= 0) player.hp -= PLAYER.freezeRate * dt;
    if (player.hunger > 25 && player.warmth > 25 && player.sinceDamage > PLAYER.regenDelay) {
      player.hp = Math.min(PLAYER.maxHealth, player.hp + PLAYER.regenRate * dt);
    }
    if (player.hp <= 0) {
      player.hp = 0;
      state.dead = true;
      state.events.died = true;
      say('The cold takes you.', 8);
      return state;
    }

    // Fires burn down; a dying fire is a thing to fix, not a thing that surprises you.
    for (const building of state.buildings) {
      if (building.kind !== 'campfire' || !building.lit) continue;
      building.fuel -= dt;
      if (building.fuel <= 0) {
        building.lit = false;
        building.fuel = 0;
        say('A campfire gutters out. Feed it wood with E.', 3.5);
      }
    }

    // Regrowth.
    for (const node of state.nodes) {
      if (!node.depleted) continue;
      node.regrow -= dt;
      if (node.regrow <= 0) {
        node.depleted = false;
        node.health = node.maxHealth;
      }
    }

    updateWolves(dt);
    updateParticles(dt);
    return state;
  }

  // ---- wolves ----------------------------------------------------------

  function updateWolves(dt) {
    const player = state.player;
    const nightBoost = state.phase === 'night' ? WOLF.speedNight : 1;
    for (let i = state.wolves.length - 1; i >= 0; i -= 1) {
      const wolf = state.wolves[i];
      if (wolf.dead) {
        wolf.deadTimer -= dt;
        if (wolf.deadTimer <= 0) state.wolves.splice(i, 1);
        continue;
      }
      wolf.cooldown = Math.max(0, wolf.cooldown - dt);
      wolf.hurt = Math.max(0, wolf.hurt - dt);
      const dx = player.x - wolf.x;
      const dy = player.y - wolf.y;
      const distance = Math.hypot(dx, dy) || 1;

      // At first light the pack turns for the treeline, and is gone by full day.
      if (state.phase === 'day' || state.phase === 'dawn') {
        wolf.vx = (-dx / distance) * WOLF.speed * 1.4;
        wolf.vy = (-dy / distance) * WOLF.speed * 1.4;
        wolf.facing = Math.atan2(wolf.vy, wolf.vx);
      } else {
        // Circle in, then lunge: a wolf that only walks straight is a wolf you can walk away from.
        const speed = WOLF.speed * nightBoost * (distance < WOLF.lungeRange ? 1.35 : 1);
        const wobble = Math.sin(state.time * 2.4 + wolf.seed) * 0.35;
        const angle = Math.atan2(dy, dx) + wobble * (distance > 140 ? 1 : 0.25);
        wolf.vx = Math.cos(angle) * speed;
        wolf.vy = Math.sin(angle) * speed;
        wolf.facing = angle;
        if (distance > 26) {
          const nx = wolf.x + wolf.vx * dt;
          const ny = wolf.y + wolf.vy * dt;
          if (!blocked(nx, wolf.y, WOLF.radius, true)) wolf.x = nx;
          if (!blocked(wolf.x, ny, WOLF.radius, true)) wolf.y = ny;
        }
      }
      wolf.walk += dt * 10;

      // Bite.
      if (distance < WOLF.radius + PLAYER.radius + 6 && wolf.cooldown <= 0 && state.phase === 'night') {
        wolf.cooldown = WOLF.attackCooldown;
        if (player.invulnerable <= 0) {
          player.hp -= WOLF.damage;
          player.invulnerable = PLAYER.invulnerable;
          player.hurt = 0.35;
          player.sinceDamage = 0;
          player.x = clamp(player.x + (dx / distance) * -14, 20, WORLD.width - 20);
          player.y = clamp(player.y + (dy / distance) * -14, 20, WORLD.height - 20);
          emitBurst(player.x, player.y, 6, '#d94a4a');
          say('A wolf draws blood.', 2);
        }
      }

      // Wolves spread out instead of stacking on one point.
      for (const other of state.wolves) {
        if (other === wolf || other.dead) continue;
        const ox = wolf.x - other.x;
        const oy = wolf.y - other.y;
        const od = Math.hypot(ox, oy);
        if (od > 0 && od < 46) {
          wolf.x += (ox / od) * 26 * dt;
          wolf.y += (oy / od) * 26 * dt;
        }
      }
    }

    // Despawn the ones that bolted off at dawn, so the day is quiet.
    if (state.phase === 'day' && state.wolves.length > 0) {
      state.wolves = state.wolves.filter((wolf) => Math.hypot(wolf.x - player.x, wolf.y - player.y) < 900);
    }
  }

  /** Refuel the nearest fire with one wood: the ritual that gets you through a night. */
  function refuel() {
    const player = state.player;
    let target = null;
    let bestDistance = 120;
    for (const building of state.buildings) {
      if (building.kind !== 'campfire') continue;
      const d = Math.hypot(building.x - player.x, building.y - player.y);
      if (d < bestDistance) {
        bestDistance = d;
        target = building;
      }
    }
    if (!target) return false;
    if (state.inventory.wood < 1) {
      say('No wood to feed the fire.', 2);
      return false;
    }
    state.inventory.wood -= 1;
    target.fuel = Math.min(300, target.fuel + 90);
    target.lit = true;
    say('You feed the fire.', 1.6);
    return true;
  }

  /** Camera position for a viewport, clamped to the world. */
  function camera(viewWidth, viewHeight) {
    const player = state.player;
    return {
      x: clamp(player.x - viewWidth / 2, 0, Math.max(0, WORLD.width - viewWidth)),
      y: clamp(player.y - viewHeight / 2, 0, Math.max(0, WORLD.height - viewHeight)),
    };
  }

  reset();

  return {
    state,
    step,
    reset,
    teleport,
    give,
    say,
    placeBuilding,
    spawnWolf,
    spawnNightPack,
    refuel,
    camera,
    isWater,
    tileAt,
    tiles,
    cols,
    rows,
  };
}
