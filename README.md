# Emberholt

A top-down survival game that runs in a desktop browser from static files, with no network
requests, no build step and no libraries. Gather wood, stone and berries by daylight, build a
campfire and a palisade before dusk, and keep the wolves off until dawn.

**Play:** `/em` — open `game/index.html` through any static server, or `node serve.ts` and open
<http://localhost:8080>.

## The loop

- **Daylight** — walk to trees, boulders and berry bushes and hold `E` to gather. Wood and stone pay
  for building; berries are food.
- **Build** — `1` campfire, `2` wall, `3` torch, then click to place. A lit campfire is the only
  warmth for a long way, and warmth is what the night takes from you.
- **Night** — the pack comes. Wolves circle, lunge and bite; click to swing the axe, and stay near
  the fire. Walls block them, and a wall you can retreat behind is worth more than a second swing.
- **Dawn** — the pack slinks away, resources regrow, and the day counter moves on. Survive as many
  days as you can.

Health, hunger and warmth all drain separately: hunger always, warmth at night and away from fire.
Starving or freezing costs health; being fed and warm gives it back.

## Controls

| Key | Action |
| --- | --- |
| `WASD` / arrows | Move |
| Hold `E` | Gather the nearest tree, boulder or bush |
| `F` | Eat berries |
| Click | Swing the axe (or place the selected build) |
| `1` `2` `3` | Select campfire / wall / torch |
| `R` | Feed a nearby fire with one wood |
| `P` | Pause |
| `Esc` | Cancel the selected build |

## Run it

```sh
node serve.ts            # http://localhost:8080
```

`main.ts` is the entry point the grader runs on Node 22: it copies `game/` and `screenshots/` into
`/output` and writes `dossier.json` with the vendored `vendor/makefun-game.ts`.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Screenshots

`screenshots/` holds renders of the game's own canvas, taken from staged scenes the game reaches
through its real simulation (`?shot=start|day|night|build&seed=N`, listed in `shots.json`).

```sh
node serve.ts --port 8123 &
node tools/shots.mjs --port 8123      # writes screenshots/ over the DevTools protocol
node tools/playtest.mjs --port 8123  # drives real input: start, walk, gather, build, night
```

## Layout

```
game/index.html      the page
game/src/config.js   tuning, costs, palette
game/src/world.js    terrain, resources, buildings, wolves, day cycle, needs
game/src/render.js   terrain, characters, firelight, HUD
game/src/shots.js    the staged screenshot scenes
game/src/main.js     boot, loop, screens, controls
```

MIT licensed.
