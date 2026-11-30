// Every tuning number, cost and colour for Emberholt. The playfield is a fixed logical area and
// the world is a fixed larger grid of tiles; the renderer scales the field to the window.

export const FIELD = { width: 1280, height: 720 };

/** The world is a tile grid; the camera follows the player and is clamped to these bounds. */
export const TILE = 48;
export const WORLD = { cols: 44, rows: 26, width: 44 * 48, height: 26 * 48 };

/** Fixed simulation step: 60 updates a second whatever the display does. */
export const STEP = 1 / 60;

export const PLAYER = {
  radius: 13,
  speed: 196,
  maxHealth: 100,
  maxHunger: 100,
  maxWarmth: 100,
  /** Hunger points lost each second, and warmth at night away from a fire. */
  hungerRate: 0.55,
  warmthNightRate: 1.9,
  warmthDayRate: -2.4,
  /** Health lost each second while starving or freezing. */
  starveRate: 3.2,
  freezeRate: 4.5,
  /** Health regained each second while fed, warm and out of combat. */
  regenRate: 1.6,
  regenDelay: 6,
  /** Reach of the axe swing and of the gather action. */
  reach: 74,
  gatherReach: 62,
  swingTime: 0.26,
  swingCooldown: 0.44,
  invulnerable: 0.7,
};

export const NIGHT = {
  /** Seconds in one full day. */
  length: 150,
  /** Fraction of the day that is night, and where it sits: day ends at 0.68, dawn at 0.98. */
  dusk: 0.66,
  dawn: 0.96,
  /** Wolves that come on the first night, and each night after. */
  wolvesFirst: 2,
  wolvesPerNight: 1,
  wolvesMax: 9,
  /** How far from the player a wolf appears, and how long a corpse stays. */
  spawnDistance: 620,
};

export const WOLF = {
  radius: 15,
  speed: 118,
  speedNight: 1.14,
  health: 2,
  damage: 11,
  attackCooldown: 1.15,
  lungeRange: 96,
  /** Health regained by the player's axe per hit, and the knockback it gives. */
  knockback: 46,
  xp: 1,
};

export const RESOURCE = {
  tree: { health: 3, yield: 2, regrow: 74, radius: 20 },
  rock: { health: 3, yield: 2, regrow: 88, radius: 17 },
  bush: { health: 2, yield: 1, regrow: 46, radius: 15 },
  /** Seconds of holding the gather key to take one point of a resource. */
  gatherTime: 0.62,
};

/** What each build costs and how it is drawn. */
export const BUILD = {
  campfire: { wood: 3, stone: 2, label: 'Campfire', key: '1', radius: 26 },
  wall: { wood: 2, stone: 0, label: 'Wall', key: '2', radius: 26 },
  torch: { wood: 1, stone: 1, label: 'Torch', key: '3', radius: 12 },
};

export const PALETTE = {
  backdrop: '#0b0d12',
  nightTint: 'rgba(16, 26, 54, 0.78)',
  duskTint: 'rgba(58, 34, 44, 0.30)',
  grass: ['#3f5236', '#465b3b', '#4d6440', '#556d47'],
  dirt: ['#4a3b2d', '#524232', '#5a4836'],
  water: ['#263b4a', '#2c4557'],
  rock: ['#5d626b', '#6a707a', '#757b86'],
  trunk: '#4a3524',
  pine: ['#2f4530', '#37503a', '#3f5b42'],
  leaf: '#7d8f4a',
  berry: '#c8455a',
  ember: '#ff7a34',
  emberHot: '#ffd27a',
  playerCloak: '#3b6ea5',
  playerTrim: '#e8c87a',
  skin: '#d9a06b',
  wolf: '#4b4e57',
  wolfDark: '#35383f',
  hp: '#d94a4a',
  hunger: '#d9924a',
  warmth: '#5aa9d6',
  panel: 'rgba(10, 13, 19, 0.86)',
  panelEdge: 'rgba(232, 200, 122, 0.35)',
  text: '#efe6d4',
  muted: '#9d9684',
  gold: '#e8c87a',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The inventory is small on purpose: four stacks, one for each thing you can carry. */
export const INVENTORY_SLOTS = ['wood', 'stone', 'berry', 'flint'];
export const SLOT_LABEL = { wood: 'Wood', stone: 'Stone', berry: 'Berries', flint: 'Flint' };
export const BEST_KEY = 'emberholt.best';
