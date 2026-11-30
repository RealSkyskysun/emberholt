// Drawing only: world state in, pixels out. The 1280x720 field is scaled to the window and the
// camera follows the player. Flat shapes and gradients only, no image files and no network.

import { BUILD, FIELD, FONT, INVENTORY_SLOTS, NIGHT, PALETTE, PLAYER, RESOURCE, SLOT_LABEL, TILE, WORLD } from './config.js';
import { TERRAIN } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_DEAD = 'dead';

/** A stable pseudo-random number from two integers: the same tile looks the same every frame. */
function hash(col, row, salt = 0) {
  let h = col * 374761393 + row * 668265263 + salt * 1442695040;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };

  // The darkness of a night is painted on its own canvas, then laid over the world: that way the
  // holes cut for firelight never eat into what is underneath.
  const night = document.createElement('canvas');
  night.width = FIELD.width;
  night.height = FIELD.height;
  const nightCtx = night.getContext('2d');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function font(size, weight = 400) {
    const key = `${size}:${weight}`;
    if (!fonts.has(key)) fonts.set(key, `${weight} ${size}px ${FONT}`);
    return fonts.get(key);
  }

  function text(value, x, y, size, color, align = 'left', weight = 400, baseline = 'alphabetic') {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(value, x, y);
  }

  function shadowEllipse(x, y, rx, ry, alpha = 0.28) {
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- terrain ---------------------------------------------------------

  function terrainColor(kind, n) {
    if (kind === TERRAIN.WATER) return PALETTE.water[n > 0.5 ? 1 : 0];
    if (kind === TERRAIN.DIRT) return PALETTE.dirt[n > 0.5 ? 0 : 1];
    if (kind === TERRAIN.STONE) return PALETTE.rock[n > 0.6 ? 2 : 0];
    if (kind === TERRAIN.GRASS_DARK) return PALETTE.grass[2];
    if (kind === TERRAIN.GRASS_DRY) return PALETTE.grass[1];
    return PALETTE.grass[n > 0.55 ? 3 : 0];
  }

  /**
   * Ground is drawn as overlapping soft blobs, one per tile, not as rectangles: a grid of squares
   * reads as a chessboard from above, while blobs read as ground.
   */
  function drawTerrain(camera) {
    const tiles = rendererTiles;
    const firstCol = Math.max(0, Math.floor(camera.x / TILE) - 1);
    const lastCol = Math.min(WORLD.cols - 1, Math.ceil((camera.x + FIELD.width) / TILE) + 1);
    const firstRow = Math.max(0, Math.floor(camera.y / TILE) - 1);
    const lastRow = Math.min(WORLD.rows - 1, Math.ceil((camera.y + FIELD.height) / TILE) + 1);

    ctx.fillStyle = PALETTE.grass[0];
    ctx.fillRect(camera.x - TILE, camera.y - TILE, FIELD.width + TILE * 2, FIELD.height + TILE * 2);

    for (let col = firstCol; col <= lastCol; col += 1) {
      for (let row = firstRow; row <= lastRow; row += 1) {
        const kind = tiles[row * WORLD.cols + col] & 0xf;
        const n = hash(col, row);
        const cx = col * TILE + TILE / 2 + (hash(col, row, 1) - 0.5) * 10;
        const cy = row * TILE + TILE / 2 + (hash(col, row, 2) - 0.5) * 10;
        ctx.fillStyle = terrainColor(kind, n);
        ctx.beginPath();
        ctx.ellipse(cx, cy, TILE * 0.74, TILE * 0.74, hash(col, row, 3) * Math.PI, 0, Math.PI * 2);
        ctx.fill();

        if (kind === TERRAIN.WATER) {
          if (n > 0.45) {
            ctx.strokeStyle = 'rgba(150, 200, 220, 0.12)';
            ctx.lineWidth = 2;
            const drift = (n * TILE + performance.now() * 0.012) % TILE;
            ctx.beginPath();
            ctx.moveTo(cx - 15, cy + 2 + drift * 0.1);
            ctx.lineTo(cx + 15, cy + 2 + drift * 0.1);
            ctx.stroke();
          }
        } else if (n > 0.55) {
          // Tufts and grit: three short blades where the hash says the ground is rough.
          ctx.strokeStyle = kind === TERRAIN.DIRT ? 'rgba(30, 22, 14, 0.20)' : 'rgba(24, 40, 22, 0.30)';
          ctx.lineWidth = 2;
          const bx = cx - 8 + n * 12;
          const by = cy + 4 + hash(col, row, 4) * 8;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx - 3, by - 7);
          ctx.moveTo(bx + 5, by);
          ctx.lineTo(bx + 5, by - 8);
          ctx.moveTo(bx + 10, by);
          ctx.lineTo(bx + 13, by - 6);
          ctx.stroke();
        }
      }
    }
  }

  // ---- world things ----------------------------------------------------

  function drawTree(node) {
    const sway = Math.sin(performance.now() * 0.0009 + node.seed) * 2.2;
    // A little size spread, so the treeline is not a row of clones.
    const scale = 0.82 + (Math.sin(node.seed * 12.9898) * 0.5 + 0.5) * 0.42;
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.scale(scale, scale);
    ctx.translate(-node.x, -node.y);
    shadowEllipse(node.x + 4, node.y + 8, 26, 10, 0.3);
    if (node.depleted) {
      ctx.fillStyle = PALETTE.trunk;
      ctx.fillRect(node.x - 5, node.y - 12, 10, 20);
      ctx.fillStyle = '#6b5a3f';
      ctx.beginPath();
      ctx.ellipse(node.x, node.y - 12, 6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    ctx.fillStyle = PALETTE.trunk;
    ctx.fillRect(node.x - 6, node.y - 26, 12, 36);
    for (let layer = 0; layer < 4; layer += 1) {
      const width = 40 - layer * 8;
      const top = node.y - 26 - layer * 26;
      ctx.fillStyle = PALETTE.pine[layer % 3];
      ctx.beginPath();
      ctx.moveTo(node.x + sway * (layer / 4), top - 34);
      ctx.lineTo(node.x + width, top + 10);
      ctx.lineTo(node.x - width, top + 10);
      ctx.closePath();
      ctx.fill();
    }
    // A few trunks catch the light on their right side.
    ctx.fillStyle = 'rgba(255, 214, 150, 0.10)';
    ctx.fillRect(node.x + 2, node.y - 24, 4, 30);
    ctx.restore();
  }

  function drawRock(node) {
    shadowEllipse(node.x + 3, node.y + 6, node.radius + 6, 8, 0.32);
    if (node.depleted) {
      ctx.fillStyle = '#4a4d55';
      ctx.beginPath();
      ctx.ellipse(node.x, node.y - 2, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const points = 7;
    ctx.beginPath();
    for (let i = 0; i < points; i += 1) {
      const angle = (i / points) * Math.PI * 2;
      const r = node.radius * (0.72 + hash(i, Math.floor(node.seed), 2) * 0.4);
      const px = node.x + Math.cos(angle) * r;
      const py = node.y - 4 + Math.sin(angle) * r * 0.72;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = PALETTE.rock[1];
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 22, 26, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 240, 220, 0.14)';
    ctx.beginPath();
    ctx.ellipse(node.x - 4, node.y - 10, 7, 4, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBush(node) {
    shadowEllipse(node.x + 2, node.y + 5, 18, 7, 0.26);
    if (node.depleted) {
      ctx.strokeStyle = '#4a4030';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(node.x - 8, node.y);
      ctx.lineTo(node.x, node.y - 10);
      ctx.lineTo(node.x + 9, node.y - 1);
      ctx.stroke();
      return;
    }
    ctx.fillStyle = '#35502f';
    ctx.beginPath();
    ctx.arc(node.x - 7, node.y - 4, 12, 0, Math.PI * 2);
    ctx.arc(node.x + 7, node.y - 5, 11, 0, Math.PI * 2);
    ctx.arc(node.x, node.y - 12, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.berry;
    for (let i = 0; i < 5; i += 1) {
      const angle = hash(i, Math.floor(node.seed), 5) * Math.PI * 2;
      const r = 4 + hash(i, Math.floor(node.seed), 6) * 7;
      ctx.beginPath();
      ctx.arc(node.x + Math.cos(angle) * r, node.y - 6 + Math.sin(angle) * r * 0.7, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCampfire(building, time) {
    const { x, y } = building;
    shadowEllipse(x, y + 8, 30, 10, 0.3);
    // Ring of stones.
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2;
      ctx.fillStyle = i % 2 === 0 ? '#5d626b' : '#6a707a';
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(angle) * 24, y + Math.sin(angle) * 15 + 4, 6.5, 4.5, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    // Charred logs.
    ctx.strokeStyle = '#3a2a1c';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 15, y + 6);
    ctx.lineTo(x + 13, y - 3);
    ctx.moveTo(x - 12, y - 5);
    ctx.lineTo(x + 15, y + 7);
    ctx.stroke();
    if (!building.lit) {
      ctx.fillStyle = 'rgba(120, 120, 130, 0.5)';
      for (let i = 0; i < 3; i += 1) {
        const t = (time * 0.4 + i * 0.33) % 1;
        ctx.beginPath();
        ctx.arc(x + Math.sin(time + i) * 5, y - 6 - t * 22, 4 + t * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    // Flames: three tongues, each a little out of step with the others.
    for (let i = 0; i < 3; i += 1) {
      const wobble = Math.sin(time * 7 + i * 2.1) * 3;
      const height = 30 + Math.sin(time * 9 + i) * 8 + i * 4;
      ctx.fillStyle = i === 0 ? PALETTE.ember : i === 1 ? '#ffa347' : PALETTE.emberHot;
      ctx.beginPath();
      ctx.moveTo(x - 11 + i * 9, y + 4);
      ctx.quadraticCurveTo(x - 6 + i * 9 + wobble, y - height * 0.6, x + i * 9 + wobble * 0.5, y - height);
      ctx.quadraticCurveTo(x + 6 + i * 9 + wobble, y - height * 0.6, x + 11 + i * 9, y + 4);
      ctx.closePath();
      ctx.fill();
    }
    // Warm light on the ground around it.
    const glow = ctx.createRadialGradient(x, y, 4, x, y, 150);
    glow.addColorStop(0, 'rgba(255, 150, 60, 0.30)');
    glow.addColorStop(0.5, 'rgba(255, 120, 40, 0.10)');
    glow.addColorStop(1, 'rgba(255, 110, 30, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 150, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWall(building) {
    const { x, y } = building;
    shadowEllipse(x + 3, y + 8, 26, 8, 0.32);
    ctx.fillStyle = '#6b4b30';
    ctx.fillRect(x - 24, y - 28, 48, 36);
    ctx.fillStyle = '#7d5a39';
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(x - 22 + i * 16, y - 26, 13, 32);
      ctx.fillStyle = i === 2 ? '#7d5a39' : '#8a6642';
    }
    ctx.strokeStyle = 'rgba(30, 20, 12, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 24, y - 28, 48, 36);
    ctx.fillStyle = 'rgba(255, 235, 200, 0.12)';
    ctx.fillRect(x - 24, y - 28, 48, 4);
  }

  function drawTorch(building, time) {
    const { x, y } = building;
    shadowEllipse(x, y + 4, 10, 4, 0.28);
    ctx.strokeStyle = '#593f28';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 34);
    ctx.stroke();
    const flick = Math.sin(time * 11) * 2;
    ctx.fillStyle = PALETTE.ember;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 34);
    ctx.quadraticCurveTo(x + flick, y - 52, x + 6, y - 34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.emberHot;
    ctx.beginPath();
    ctx.ellipse(x + flick * 0.3, y - 38, 3, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    const glow = ctx.createRadialGradient(x, y - 38, 2, x, y - 38, 90);
    glow.addColorStop(0, 'rgba(255, 170, 80, 0.26)');
    glow.addColorStop(1, 'rgba(255, 150, 60, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 38, 90, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWolf(wolf, nightTime) {
    const { x, y } = wolf;
    if (wolf.dead) {
      ctx.save();
      ctx.globalAlpha = clamp(wolf.deadTimer / 2.4, 0, 1) * 0.85;
      shadowEllipse(x, y + 6, 20, 7, 0.25);
      ctx.fillStyle = PALETTE.wolfDark;
      ctx.beginPath();
      ctx.ellipse(x, y, 18, 8, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    const step = Math.sin(wolf.walk) * 3;
    shadowEllipse(x, y + 12, 19, 7, 0.3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(wolf.facing);

    // Legs.
    ctx.strokeStyle = PALETTE.wolfDark;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const [lx, ly, phase] of [[-8, -7, 1], [-8, 7, -1], [9, -7, -1], [9, 7, 1]]) {
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + step * phase, ly + (ly > 0 ? 6 : -6) + step * phase * 0.4);
      ctx.stroke();
    }

    // Body and tail.
    ctx.fillStyle = wolf.hurt > 0 ? '#a05a5a' : PALETTE.wolf;
    ctx.beginPath();
    ctx.ellipse(0, 0, 19, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.wolf;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.quadraticCurveTo(-27, Math.sin(wolf.walk) * 6, -31, -6 + Math.sin(wolf.walk) * 4);
    ctx.stroke();

    // Head, ears, muzzle.
    ctx.fillStyle = wolf.hurt > 0 ? '#b06a6a' : PALETTE.wolf;
    ctx.beginPath();
    ctx.ellipse(17, 0, 11, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.wolfDark;
    ctx.beginPath();
    ctx.moveTo(12, -8);
    ctx.lineTo(16, -16);
    ctx.lineTo(19, -8);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, 8);
    ctx.lineTo(16, 15);
    ctx.lineTo(19, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2c2e34';
    ctx.beginPath();
    ctx.ellipse(26, 0, 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes catch the firelight at night.
    if (nightTime) {
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(21, -4, 1.9, 0, Math.PI * 2);
      ctx.arc(21, 4, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlayer(player, time) {
    const { x, y } = player;
    shadowEllipse(x, y + 13, 15, 6, 0.34);
    const bob = player.moving ? Math.sin(player.walk) * 1.8 : Math.sin(time * 2) * 0.6;

    // Cloak.
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.beginPath();
    ctx.ellipse(x, y + bob, 13, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20, 40, 70, 0.45)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + bob + 3, 10, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hood and face, turned toward where the player faces.
    const fx = Math.cos(player.facing) * 3;
    const fy = Math.sin(player.facing) * 3;
    ctx.fillStyle = '#2c527d';
    ctx.beginPath();
    ctx.arc(x + fx * 0.4, y + bob - 6, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.skin;
    ctx.beginPath();
    ctx.arc(x + fx, y + bob - 5, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#24303c';
    ctx.beginPath();
    ctx.arc(x + fx - 2, y + bob - 6, 1.4, 0, Math.PI * 2);
    ctx.arc(x + fx + 2, y + bob - 6, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // The axe, sweeping through a swing.
    const swing = player.swing > 0 ? 1 - player.swing / PLAYER.swingTime : 0;
    const angle = player.facing + (swing > 0 ? -1.1 + swing * 2.2 : -0.5);
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(angle);
    ctx.strokeStyle = '#7d5a39';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(20, 0);
    ctx.stroke();
    ctx.fillStyle = '#b9c0c9';
    ctx.beginPath();
    ctx.moveTo(19, -5);
    ctx.lineTo(27, -2);
    ctx.lineTo(27, 3);
    ctx.lineTo(19, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Swing arc, visible for the two frames it lasts.
    if (swing > 0) {
      ctx.strokeStyle = `rgba(255, 226, 160, ${0.55 * (1 - swing)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, PLAYER.reach - 8, player.facing - 0.9, player.facing + 0.9);
      ctx.stroke();
    }

    // Hurt flash.
    if (player.hurt > 0) {
      ctx.fillStyle = `rgba(220, 60, 60, ${player.hurt * 0.8})`;
      ctx.beginPath();
      ctx.arc(x, y + bob, 17, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gathering gauge: a ring over the head, filled as the next piece of wood is won.
    if (stateGather >= 0) {
      const gy = y - 40;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.65)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, gy, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(x, gy, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * stateGather);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }

  function drawParticles(particles) {
    for (const p of particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---- the darkness ----------------------------------------------------

  function drawDarkness(state, camera) {
    const darkness = clamp(1 - state.light, 0, 1);
    if (darkness < 0.02) return;
    nightCtx.setTransform(1, 0, 0, 1, 0, 0);
    nightCtx.clearRect(0, 0, FIELD.width, FIELD.height);
    const dusk = state.phase === 'dusk' || state.phase === 'dawn';
    nightCtx.fillStyle = dusk ? `rgba(46, 30, 58, ${0.55 * darkness})` : `rgba(10, 18, 42, ${0.9 * darkness})`;
    nightCtx.fillRect(0, 0, FIELD.width, FIELD.height);

    nightCtx.globalCompositeOperation = 'destination-out';
    const holes = [];
    for (const building of state.buildings) {
      if (building.kind === 'campfire' && building.lit) holes.push([building.x, building.y, 200, 0.95]);
      if (building.kind === 'torch') holes.push([building.x, building.y - 30, 120, 0.8]);
    }
    holes.push([state.player.x, state.player.y, 120, 0.5]);
    for (const [x, y, radius, strength] of holes) {
      const sx = x - camera.x;
      const sy = y - camera.y;
      if (sx < -radius || sy < -radius || sx > FIELD.width + radius || sy > FIELD.height + radius) continue;
      const gradient = nightCtx.createRadialGradient(sx, sy, 0, sx, sy, radius);
      gradient.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
      gradient.addColorStop(0.55, `rgba(0, 0, 0, ${strength * 0.55})`);
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      nightCtx.fillStyle = gradient;
      nightCtx.beginPath();
      nightCtx.arc(sx, sy, radius, 0, Math.PI * 2);
      nightCtx.fill();
    }
    nightCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(night, 0, 0, FIELD.width, FIELD.height);
  }

  // ---- HUD -------------------------------------------------------------

  function bar(x, y, width, height, value, max, color, label) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(x - 2, y - 2, width + 4, height + 4);
    ctx.fillStyle = 'rgba(28, 32, 40, 0.95)';
    ctx.fillRect(x, y, width, height);
    const ratio = clamp(value / max, 0, 1);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width * ratio, height);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(x, y, width * ratio, height * 0.4);
    ctx.strokeStyle = 'rgba(240, 230, 210, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    text(label, x + 8, y + height - 2, 11, 'rgba(255,255,255,0.72)', 'left', 600, 'alphabetic');
    text(String(Math.ceil(value)), x + width - 8, y + height - 2, 11, 'rgba(255,255,255,0.85)', 'right', 600);
  }

  function drawHeartIcon(x, y, filled) {
    ctx.fillStyle = filled ? PALETTE.hp : '#3a3f48';
    ctx.beginPath();
    ctx.moveTo(x, y + 8);
    ctx.bezierCurveTo(x - 1, y + 3, x - 9, y + 1, x - 9, y - 4);
    ctx.bezierCurveTo(x - 9, y - 9, x - 2, y - 10, x, y - 5);
    ctx.bezierCurveTo(x + 2, y - 10, x + 9, y - 9, x + 9, y - 4);
    ctx.bezierCurveTo(x + 9, y + 1, x + 1, y + 3, x, y + 8);
    ctx.fill();
  }

  function drawItemIcon(kind, x, y, size) {
    const cx = x + size / 2;
    const cy = y + size / 2;
    if (kind === 'wood') {
      ctx.fillStyle = '#7d5a39';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.4);
      ctx.fillRect(-size * 0.34, -size * 0.16, size * 0.68, size * 0.32);
      ctx.fillStyle = '#a9855a';
      ctx.beginPath();
      ctx.ellipse(size * 0.34, 0, size * 0.09, size * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (kind === 'stone') {
      ctx.fillStyle = '#7b818c';
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.3, cy + size * 0.2);
      ctx.lineTo(cx - size * 0.12, cy - size * 0.26);
      ctx.lineTo(cx + size * 0.24, cy - size * 0.14);
      ctx.lineTo(cx + size * 0.3, cy + size * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.ellipse(cx - size * 0.05, cy - size * 0.08, size * 0.1, size * 0.06, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'berry') {
      ctx.fillStyle = PALETTE.berry;
      for (const [dx, dy] of [[-0.12, 0.06], [0.12, 0.06], [0, -0.14]]) {
        ctx.beginPath();
        ctx.arc(cx + dx * size, cy + dy * size, size * 0.13, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#3f5f43';
      ctx.beginPath();
      ctx.ellipse(cx, cy - size * 0.24, size * 0.14, size * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#c9b48f';
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.2, cy - size * 0.22);
      ctx.lineTo(cx + size * 0.26, cy - size * 0.04);
      ctx.lineTo(cx + size * 0.05, cy + size * 0.24);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawClock(state) {
    const x = FIELD.width / 2;
    const y = 44;
    const radius = 26;
    ctx.fillStyle = 'rgba(10, 13, 19, 0.7)';
    ctx.beginPath();
    ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 200, 122, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
    ctx.stroke();

    // The day as a ring: day arc gold, night arc blue.
    const f = state.dayTime / NIGHT.length;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(60, 66, 78, 0.9)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(f, NIGHT.dusk));
    ctx.stroke();
    ctx.strokeStyle = '#5aa9d6';
    ctx.beginPath();
    ctx.arc(x, y, radius, -Math.PI / 2 + Math.PI * 2 * NIGHT.dusk, -Math.PI / 2 + Math.PI * 2 * NIGHT.dawn);
    ctx.stroke();

    const angle = -Math.PI / 2 + Math.PI * 2 * f;
    const markerX = x + Math.cos(angle) * radius;
    const markerY = y + Math.sin(angle) * radius;
    ctx.fillStyle = state.phase === 'night' ? '#cfe4f5' : PALETTE.emberHot;
    ctx.beginPath();
    ctx.arc(markerX, markerY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    text(state.phase === 'night' ? 'Night' : state.phase === 'dusk' ? 'Dusk' : state.phase === 'dawn' ? 'Dawn' : 'Day', x, y + 4, 11, PALETTE.muted, 'center', 600);
    text(`DAY ${state.day}`, x, y + radius + 24, 15, PALETTE.text, 'center', 700);
  }

  function drawInventory(state) {
    const slot = 62;
    const gap = 8;
    const totalWidth = INVENTORY_SLOTS.length * slot + (INVENTORY_SLOTS.length - 1) * gap;
    const startX = 24;
    const y = FIELD.height - slot - 26;
    ctx.fillStyle = 'rgba(10, 13, 19, 0.72)';
    ctx.fillRect(startX - 10, y - 26, totalWidth + 20, slot + 40);
    ctx.strokeStyle = 'rgba(232, 200, 122, 0.18)';
    ctx.strokeRect(startX - 10, y - 26, totalWidth + 20, slot + 40);
    text('SATCHEL', startX, y - 10, 11, PALETTE.muted, 'left', 700);

    INVENTORY_SLOTS.forEach((kind, index) => {
      const x = startX + index * (slot + gap);
      const amount = state.inventory[kind] ?? 0;
      ctx.fillStyle = 'rgba(30, 35, 44, 0.92)';
      ctx.fillRect(x, y, slot, slot);
      ctx.strokeStyle = amount > 0 ? 'rgba(232, 200, 122, 0.45)' : 'rgba(120, 128, 140, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, slot - 2, slot - 2);
      if (amount > 0) drawItemIcon(kind, x + 10, y + 8, slot - 20);
      text(String(amount), x + slot - 7, y + slot - 7, 14, amount > 0 ? PALETTE.text : PALETTE.muted, 'right', 700);
      text(SLOT_LABEL[kind], x + 6, y + 14, 9, 'rgba(240, 230, 210, 0.45)', 'left', 600);
    });
  }

  function drawBuildPalette(state) {
    const items = Object.entries(BUILD);
    const width = 150;
    const gap = 8;
    const totalWidth = items.length * width + (items.length - 1) * gap;
    const startX = FIELD.width - totalWidth - 24;
    const y = FIELD.height - 96;
    items.forEach(([kind, cost], index) => {
      const x = startX + index * (width + gap);
      const selected = state.selected === kind;
      const affordable = state.inventory.wood >= cost.wood && state.inventory.stone >= cost.stone;
      ctx.fillStyle = selected ? 'rgba(232, 200, 122, 0.20)' : 'rgba(10, 13, 19, 0.74)';
      ctx.fillRect(x, y, width, 70);
      ctx.strokeStyle = selected ? PALETTE.gold : 'rgba(232, 200, 122, 0.18)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, width - 1, 70);
      text(`${cost.key}  ${cost.label}`, x + 10, y + 22, 14, affordable ? PALETTE.text : '#8a7f70', 'left', 700);
      const parts = [];
      if (cost.wood) parts.push(`${cost.wood} wood`);
      if (cost.stone) parts.push(`${cost.stone} stone`);
      text(parts.join(' · '), x + 10, y + 44, 11, affordable ? PALETTE.muted : '#7a5c5c', 'left');

      // A tiny sketch of what goes down.
      if (kind === 'campfire') {
        ctx.fillStyle = PALETTE.ember;
        ctx.beginPath();
        ctx.moveTo(x + width - 26, y + 46);
        ctx.quadraticCurveTo(x + width - 22, y + 30, x + width - 16, y + 46);
        ctx.closePath();
        ctx.fill();
      } else if (kind === 'wall') {
        ctx.fillStyle = '#7d5a39';
        ctx.fillRect(x + width - 38, y + 30, 26, 20);
      } else {
        ctx.strokeStyle = '#593f28';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + width - 26, y + 50);
        ctx.lineTo(x + width - 26, y + 30);
        ctx.stroke();
        ctx.fillStyle = PALETTE.emberHot;
        ctx.beginPath();
        ctx.arc(x + width - 26, y + 27, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    text('Click to place  ·  Esc to cancel  ·  R to feed a fire', startX + totalWidth, y - 8, 11, PALETTE.muted, 'right');
  }

  function drawMessage(state) {
    if (state.messageTimer <= 0 || !state.message) return;
    const alpha = clamp(state.messageTimer / 0.6, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.font = font(17, 600);
    const width = ctx.measureText(state.message).width + 36;
    const x = FIELD.width / 2 - width / 2;
    const y = FIELD.height - 150;
    ctx.fillStyle = 'rgba(10, 13, 19, 0.85)';
    ctx.fillRect(x, y, width, 38);
    ctx.strokeStyle = 'rgba(232, 200, 122, 0.3)';
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, 37);
    text(state.message, FIELD.width / 2, y + 25, 17, PALETTE.text, 'center', 600);
    ctx.globalAlpha = 1;
  }

  function drawHud(state) {
    // Left column: the three things that can kill you, on a plate so the HUD reads over any ground.
    ctx.fillStyle = 'rgba(10, 13, 19, 0.55)';
    ctx.fillRect(14, 14, 248, 120);
    ctx.strokeStyle = 'rgba(232, 200, 122, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(14.5, 14.5, 247, 119);
    const x = 26;
    let y = 34;
    drawHeartIcon(x - 8, y + 2, state.player.hp > 0);
    bar(x + 12, y - 6, 190, 16, state.player.hp, PLAYER.maxHealth, PALETTE.hp, 'HEALTH');
    y += 30;
    drawItemIcon('berry', x - 16, y - 12, 24);
    bar(x + 12, y - 6, 190, 16, state.player.hunger, PLAYER.maxHunger, PALETTE.hunger, 'HUNGER');
    y += 30;
    ctx.fillStyle = PALETTE.warmth;
    ctx.beginPath();
    ctx.moveTo(x - 4, y + 8);
    ctx.quadraticCurveTo(x - 12, y - 2, x - 4, y - 8);
    ctx.quadraticCurveTo(x + 4, y - 2, x - 4, y + 8);
    ctx.fill();
    bar(x + 12, y - 6, 190, 16, state.player.warmth, PLAYER.maxWarmth, PALETTE.warmth, 'WARMTH');
    y += 30;

    text(`Kills ${state.kills}`, x + 4, y + 4, 12, PALETTE.muted, 'left', 600);

    drawClock(state);
    drawInventory(state);
    if (state.selected) drawBuildPalette(state);
    else {
      text('1 Campfire   2 Wall   3 Torch', FIELD.width - 24, FIELD.height - 100, 12, PALETTE.muted, 'right');
      text('E gather · F eat · Click swing', FIELD.width - 24, FIELD.height - 82, 12, PALETTE.muted, 'right');
    }
    drawMessage(state);
  }

  function drawPanel(title, lines, prompt, accent = PALETTE.gold) {
    const width = 660;
    const height = 132 + lines.length * 30 + 60;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    ctx.fillStyle = 'rgba(8, 10, 15, 0.90)';
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = 'rgba(232, 200, 122, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, width - 2, height - 2);
    // Corner ticks: a board, not a browser alert.
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + width, y, -1, 1], [x, y + height, 1, -1], [x + width, y + height, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * 22, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * 22);
      ctx.stroke();
    }
    text(title, FIELD.width / 2, y + 74, 46, PALETTE.text, 'center', 800);
    lines.forEach((line, index) => {
      text(line, FIELD.width / 2, y + 116 + index * 30, 17, index === 0 ? PALETTE.text : PALETTE.muted, 'center');
    });
    const pulse = 0.65 + Math.sin(performance.now() * 0.003) * 0.35;
    ctx.globalAlpha = pulse;
    text(prompt, FIELD.width / 2, y + height - 34, 19, accent, 'center', 700);
    ctx.globalAlpha = 1;
  }

  // ---- the frame -------------------------------------------------------

  let rendererTiles = new Uint8Array(0);
  let stateGather = -1;

  function draw(state, screen, best, pointer) {
    rendererTiles = state.tiles;
    stateGather = state.gatherKind ? clamp(state.gatherProgress / RESOURCE.gatherTime, 0, 1) : -1;
    const camera = state.camera;
    const now = performance.now() / 1000;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

    // The world, in the camera's frame.
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    drawTerrain(camera);

    // Shadows and props are drawn in depth order: things above the player come last.
    const drawables = [];
    for (const node of state.nodes) {
      if (node.x < camera.x - 80 || node.y < camera.y - 140 || node.x > camera.x + FIELD.width + 80 || node.y > camera.y + FIELD.height + 80) continue;
      drawables.push({ y: node.y, draw: () => (node.kind === 'tree' ? drawTree(node) : node.kind === 'rock' ? drawRock(node) : drawBush(node)) });
    }
    for (const building of state.buildings) {
      drawables.push({
        y: building.y,
        draw: () =>
          building.kind === 'campfire' ? drawCampfire(building, now) : building.kind === 'wall' ? drawWall(building) : drawTorch(building, now),
      });
    }
    for (const wolf of state.wolves) {
      drawables.push({ y: wolf.y, draw: () => drawWolf(wolf, state.phase === 'night' || state.phase === 'dusk') });
    }
    drawables.push({ y: state.player.y, draw: () => drawPlayer(state.player, now) });
    drawables.sort((a, b) => a.y - b.y);
    for (const item of drawables) item.draw();

    drawParticles(state.particles);

    // Where a building would go, before the click.
    if (state.selected && pointer) {
      const cost = BUILD[state.selected];
      const affordable = state.inventory.wood >= cost.wood && state.inventory.stone >= cost.stone;
      ctx.strokeStyle = affordable ? 'rgba(232, 200, 122, 0.9)' : 'rgba(217, 74, 74, 0.9)';
      ctx.fillStyle = affordable ? 'rgba(232, 200, 122, 0.14)' : 'rgba(217, 74, 74, 0.14)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, cost.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    drawDarkness(state, camera);
    if (screen !== SCREEN_TITLE) drawHud(state);

    if (screen === SCREEN_TITLE) {
      drawPanel(
        'EMBERHOLT',
        ['Gather wood, stone and berries by daylight.', 'Build a fire before dusk, and keep the wolves off.', `Best run: ${best} ${best === 1 ? 'day' : 'days'}`],
        'Click or press Space to begin',
      );
    } else if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The fire waits for you.'], 'Press P to resume');
    } else if (screen === SCREEN_DEAD) {
      drawPanel(
        'The cold takes you',
        [`You survived ${state.day - 1} ${state.day - 1 === 1 ? 'night' : 'nights'} and killed ${state.kills} ${state.kills === 1 ? 'wolf' : 'wolves'}.`, `Best run: ${best} ${best === 1 ? 'day' : 'days'}`],
        'Click or press Space to try again',
        PALETTE.hp,
      );
    }
  }

  resize();
  window.addEventListener('resize', resize);

  return {
    draw,
    resize,
    view,
    /** Canvas-relative CSS pixels (as input.js reports) to field coordinates. */
    toField(x, y) {
      const ratio = window.devicePixelRatio || 1;
      const px = x * ratio;
      const py = y * ratio;
      return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
    },
  };
}
