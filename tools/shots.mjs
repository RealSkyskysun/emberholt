// Capture the staged scenes as real screenshots, driving Chrome over the DevTools protocol.
// Node 22 standard library only: global WebSocket, fetch and child_process.
//
//   node serve.ts --port 8123 &
//   node tools/shots.mjs [--port 8123] [--out screenshots] [--keep-png]
//
// It reads shots.json, waits for window.__shotReady on each scene, captures 1280x720, converts to
// JPEG with sips (macOS) and prints any page errors it saw, which is why it exists at all.

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};
const port = Number(arg('--port', '8123'));
const outDir = resolve(here, arg('--out', 'screenshots'));
const keepPng = args.includes('--keep-png');
const CHROME = arg('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const WIDTH = 1280;
const HEIGHT = 720;

const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8')).map((shot) => ({
  ...shot,
  url: `http://localhost:${port}/${shot.query}`,
}));

mkdirSync(outDir, { recursive: true });
const profile = `/tmp/emberholt-shot-profile-${process.pid}`;
rmSync(profile, { recursive: true, force: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Chrome prints the debugging address on stderr once it is listening.
const browserWs = await new Promise((resolvePromise, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('chrome did not open a debugging port')), 20000);
  chrome.stderr.on('data', (chunk) => {
    buffer += chunk.toString();
    const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
    if (match) {
      clearTimeout(timer);
      resolvePromise(match[1]);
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
const pageErrors = [];

socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve: done, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else done(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    const detail = message.params.exceptionDetails;
    pageErrors.push(`exception: ${detail.exception?.description ?? detail.text}`);
  } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    pageErrors.push(`console.error: ${message.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
    pageErrors.push(`log: ${message.params.entry.text}`);
  }
};

function send(method, params = {}, useSession = true) {
  const id = nextId++;
  const payload = { id, method, params };
  if (useSession && sessionId) payload.sessionId = sessionId;
  socket.send(JSON.stringify(payload));
  return new Promise((resolvePromise, reject) => pending.set(id, { resolve: resolvePromise, reject }));
}

const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, false);
const attached = await send('Target.attachToTarget', { targetId, flatten: true }, false);
sessionId = attached.sessionId;

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH,
  height: HEIGHT,
  deviceScaleFactor: 1,
  mobile: false,
});

let failed = 0;
for (const shot of shots) {
  pageErrors.length = 0;
  await send('Page.navigate', { url: shot.url });
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await sleep(100);
    const result = await send('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true });
    if (result.result?.value === true) {
      ready = true;
      break;
    }
  }
  if (!ready) {
    failed += 1;
    console.error(`FAIL ${shot.name}: window.__shotReady never became true`);
    for (const line of pageErrors) console.error(`      ${line}`);
    continue;
  }
  // Two frames after ready, so the second paint is what is captured.
  await sleep(220);
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const pngPath = join(outDir, shot.name.replace(/\.(jpe?g|png)$/i, '.png'));
  writeFileSync(pngPath, Buffer.from(data, 'base64'));
  const jpgPath = join(outDir, shot.name);
  try {
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', pngPath, '--out', jpgPath], { stdio: 'ignore' });
    if (!keepPng) rmSync(pngPath);
  } catch {
    console.error(`sips missing: kept ${pngPath}`);
  }
  const bytes = readFileSync(jpgPath).length;
  if (pageErrors.length > 0) {
    failed += 1;
    console.error(`FAIL ${shot.name}: captured but the page logged errors`);
    for (const line of pageErrors) console.error(`      ${line}`);
  } else {
    console.log(`ok   ${shot.name}  ${(bytes / 1024).toFixed(0)} KB`);
  }
}

await send('Target.closeTarget', { targetId }, false).catch(() => {});
socket.close();
chrome.kill('SIGTERM');
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  // Chrome can still hold a file in the profile for a moment; /tmp cleans up after itself.
}
process.exit(failed === 0 ? 0 : 1);
