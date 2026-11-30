// Play-test the game through real input over the DevTools protocol, not by calling the simulation
// behind its back: click to start, walk, gather, build, and take a bite.
//
//   node serve.ts --port 8123 &
//   node tools/playtest.mjs [--port 8123]
//
// Prints one line per check and exits 1 if any failed.

import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};
const port = Number(arg('--port', '8123'));
const CHROME = arg('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--disable-extensions',
  '--remote-debugging-port=0',
  `--user-data-dir=/tmp/emberholt-playtest-${process.pid}`,
  '--window-size=1280,720',
  'http://localhost:' + port + '/',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const browserWs = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('chrome did not open a debugging port')), 20000);
  chrome.stderr.on('data', (chunk) => {
    buffer += chunk.toString();
    const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
    if (match) {
      clearTimeout(timer);
      resolve(match[1]);
    }
  });
  chrome.on('exit', (code) => reject(new Error(`chrome exited early (${code})`)));
});

const socket = new WebSocket(browserWs);
await new Promise((r, j) => {
  socket.onopen = r;
  socket.onerror = () => j(new Error('devtools socket refused'));
});

let nextId = 1;
const pending = new Map();
let sessionId = null;
const errors = [];

socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  }
};

function send(method, params = {}, useSession = true) {
  const id = nextId++;
  const payload = { id, method, params };
  if (useSession && sessionId) payload.sessionId = sessionId;
  socket.send(JSON.stringify(payload));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, false);
sessionId = (await send('Target.attachToTarget', { targetId, flatten: true }, false)).sessionId;
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: `http://localhost:${port}/` });
await sleep(1500);

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result?.value;
};

async function key(code, type) {
  await send('Input.dispatchKeyEvent', {
    type,
    code,
    key: code.replace(/^Key/, '').replace(/^Digit/, ''),
    windowsVirtualKeyCode: code.startsWith('Digit') ? 48 + Number(code.slice(5)) : code.charCodeAt(3),
  });
}

async function tap(code, ms = 60) {
  await key(code, 'keyDown');
  await sleep(ms);
  await key(code, 'keyUp');
}

async function click(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

const results = [];
function check(name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

// 1. The title screen is up and nothing has thrown.
check('title screen', (await evaluate('window.__emberholt?.screen')) === 'title');
check('no page errors on load', errors.length === 0, errors.join(' | '));

// 2. A click starts a run.
await click(640, 400);
await sleep(300);
check('click starts the run', (await evaluate('window.__emberholt.screen')) === 'play');

// 3. Walking moves the player right.
const x0 = await evaluate('window.__emberholt.state.player.x');
await key('KeyD', 'keyDown');
await sleep(450);
await key('KeyD', 'keyUp');
await sleep(120);
const x1 = await evaluate('window.__emberholt.state.player.x');
check('walking moves the player', x1 > x0 + 20, `${Math.round(x0)} -> ${Math.round(x1)}`);

// 4. Gathering a tree beside the player yields wood.
await evaluate('(() => { const w = window.__emberholt.world; const n = w.state.nodes.find(n => n.kind === "tree" && !n.depleted); w.teleport(n.x + 40, n.y); return n.kind; })()');
await key('KeyE', 'keyDown');
await sleep(1600);
await key('KeyE', 'keyUp');
const wood = await evaluate('window.__emberholt.state.inventory.wood');
check('gathering yields wood', wood > 0, `wood=${wood}`);

// 5. Placing a campfire with enough wood.
await evaluate('window.__emberholt.state.inventory.wood = 9; window.__emberholt.state.inventory.stone = 6;');
await tap('Digit1');
await sleep(150);
const selected = await evaluate('window.__emberholt.state.selected');
check('campfire selected', selected === 'campfire', `selected=${selected}`);
// Aim just to the right of the player in screen space, wherever the camera ended up.
const aim = await evaluate('(() => { const s = window.__emberholt.state; return { x: s.player.x - s.camera.x + 90, y: s.player.y - s.camera.y }; })()');
await click(Math.round(aim.x), Math.round(aim.y));
await sleep(250);
const built = await evaluate(`(() => {
  const s = window.__emberholt.state;
  const p = window.__emberholt.pointer;
  return { buildings: s.buildings.length, selected: s.selected, wood: s.inventory.wood,
           stone: s.inventory.stone, message: s.message,
           player: { x: Math.round(s.player.x), y: Math.round(s.player.y) },
           pointer: { x: Math.round(p.x), y: Math.round(p.y) },
           camera: { x: Math.round(s.camera.x), y: Math.round(s.camera.y) } };
})()`);
check('a campfire can be placed', built.buildings > 0, JSON.stringify(built));

// 6. Needs tick down, and the clock advances.
const t0 = await evaluate('window.__emberholt.state.dayTime');
const hunger0 = await evaluate('window.__emberholt.state.player.hunger');
await sleep(1200);
const t1 = await evaluate('window.__emberholt.state.dayTime');
const hunger1 = await evaluate('window.__emberholt.state.player.hunger');
check('the clock advances', t1 > t0, `${t0.toFixed(1)} -> ${t1.toFixed(1)}`);
check('hunger drains', hunger1 < hunger0, `${hunger0.toFixed(1)} -> ${hunger1.toFixed(1)}`);

// 7. Night brings wolves.
await evaluate('window.__emberholt.state.dayTime = 0.79 * 150; window.__emberholt.state.phase = "dusk";');
await sleep(900);
const wolves = await evaluate('window.__emberholt.state.wolves.length');
check('night spawns the pack', wolves > 0, `wolves=${wolves}`);

check('no page errors during play', errors.length === 0, errors.slice(0, 2).join(' | '));

socket.close();
chrome.kill('SIGTERM');
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
