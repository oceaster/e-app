'use strict';
// WIRED INTO THE APP, NOT VENDORED BESIDE IT.
//
// desktop/main.cjs and desktop/preload.cjs cannot be executed by a unit test (they only run inside
// Electron), so this suite does two things a static check cannot: it DRIVES createLocalAI with fake
// app / ipcMain / BrowserWindow objects through a synthetic machine, and it pins the shape of the
// two files the app actually loads — the preload bridge is one self-contained block requiring only
// 'electron', the trust list is read LIVE, and the engine stops on a server switch, a window going
// away, and a quit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'desktop', 'local-ai');
const SRC = path.join(MODULE, 'src');
const DEV = path.join(MODULE, 'dev');
const IDS = require('../desktop/local-ai/src/config.cjs').ids;
const EXE = process.platform === 'win32' ? IDS.binary.win32 : IDS.binary.unix;
const { createLocalAI } = require('../desktop/local-ai/src/index.cjs');
const fixtures = require('../desktop/local-ai/dev/fixtures.cjs');
const { ENGINE_META } = fixtures;

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ------------------------------------------------------------------ a fake Electron */

function fakeElectron({ userData }) {
  const handlers = new Map();
  const listeners = new Map();
  const app = new EventEmitter();
  app.getPath = () => userData;
  app.quitCalls = 0;
  app.quit = () => { app.quitCalls += 1; app.emit('before-quit', { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }); };
  const ipcMain = new EventEmitter();
  ipcMain.handle = (channel, fn) => handlers.set(channel, fn);
  ipcMain.removeHandler = (channel) => handlers.delete(channel);
  ipcMain.on = (channel, fn) => { const list = listeners.get(channel) || []; list.push(fn); listeners.set(channel, list); return ipcMain; };
  ipcMain.removeAllListeners = (channel) => { listeners.delete(channel); return ipcMain; };
  const BrowserWindow = { getAllWindows: () => [] };
  return { app, ipcMain, BrowserWindow, handlers, listeners };
}

/** A frame the main process would consider: spec-compliant enough for `senderFrame === mainFrame`. */
const frame = (url) => ({ url });
function event(origin) {
  const main = frame(`${origin}/chat`);
  return { senderFrame: main, sender: { mainFrame: main, isDestroyed: () => false, on() {}, once() {}, removeListener() {} } };
}

const MACHINE = fixtures.byId('two-nvidia-gpus');

/** The message a call refuses with, whether it threw synchronously or rejected. */
async function refusal(fn) {
  try { await fn(); } catch (error) { return error.message; }
  return '';
}
const options = (dir, extra = {}) => ({
  config: {},
  manifest: {
    engine: {
      version: '1.0.0', build: '43e865ec059a', family: ENGINE_META.family, overrides: { ...ENGINE_META.overrides },
      platforms: { [`${process.platform}-${process.arch}-${IDS.backend.cuda}`]: { files: [{ name: EXE, url: 'https://example.invalid/e', sha256: 'a'.repeat(64), size: 10 }] } },
    },
    models: { [`${IDS.model}-q2`]: { name: `${IDS.model}-q2.bin`, url: 'https://example.invalid/m', sha256: 'b'.repeat(64), size: 1000 } },
  },
  wireIpc: true,
  exec: fixtures.stubExec(MACHINE),
  ...extra,
});

/* ------------------------------------------------------------------ the live trust surface */

test('the bridge answers ONLY a main frame on a currently trusted origin, read live', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lai-wire-'));
  let server = 'https://one.example';
  const electron = fakeElectron({ userData: dir });
  createLocalAI({ app: electron.app, ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow, trustedOrigins: () => [server], ...options(dir) });

  const status = electron.handlers.get('localai:status');
  assert.ok(status, 'the status channel is registered');

  const allowed = await status(event(server));
  assert.strictEqual(allowed.state, 'stopped');

  // The person switches servers: the SAME handler now refuses the old origin, with no restart.
  server = 'https://two.example';
  assert.match(await refusal(() => status(event('https://one.example'))), /untrusted sender/);
  await status(event('https://two.example'));

  // A sub-frame is never trusted, whatever its origin.
  const main = frame(`${server}/chat`);
  const sub = { senderFrame: frame(`${server}/child`), sender: { mainFrame: main, isDestroyed: () => false, on() {}, once() {}, removeEventListener() {}, removeListener() {} } };
  assert.match(await refusal(() => status(sub)), /untrusted sender/);

  // The preload's synchronous question answers the same way.
  const trust = electron.listeners.get('localai:isTrusted')[0];
  const answer = (url) => { const e = event(url); trust(e); return e.returnValue; };
  assert.strictEqual(answer(server), true);
  assert.strictEqual(answer('https://one.example'), false);
  assert.strictEqual(answer('file:///tmp/x.html'), false);
});

test('capabilities on a synthetic machine reaches the planner: tiers carry placement, why and downloads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lai-wire-'));
  const electron = fakeElectron({ userData: dir });
  const ai = createLocalAI({ app: electron.app, ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow, trustedOrigins: () => ['https://one.example'], ...options(dir) });
  const snapshot = await ai.capabilities();
  assert.strictEqual(snapshot.hardware.gpus.length, 2, 'the fake machine had two cards');
  assert.strictEqual(snapshot.manifest.state, 'ready');
  for (const tier of snapshot.tiers) {
    if (tier.available) {
      assert.ok(tier.placement && tier.why, `tier ${tier.tier} lost its placement or why on the way out`);
      assert.ok(tier.download && tier.download.state === 'ready');
      assert.ok(Number.isInteger(tier.download.engineBytes) && Number.isInteger(tier.download.modelBytes));
    } else {
      assert.ok(tier.reason);
    }
  }
  // The manifest is loadable but nothing is installed: the engine download is the whole pack.
  const flash = snapshot.tiers.find((t) => t.tier === 2);
  assert.strictEqual(flash.available, true, flash.reason);
  assert.ok(flash.download.engineBytes > 0);
});

test('a manifest that cannot be read is a NAMED state, not a thrown capabilities()', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lai-wire-'));
  const electron = fakeElectron({ userData: dir });
  const ai = createLocalAI({ app: electron.app, ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow, trustedOrigins: () => ['https://one.example'], config: {}, exec: fixtures.stubExec(MACHINE) });
  const snapshot = await ai.capabilities();
  assert.strictEqual(snapshot.manifest.state, 'unavailable');
  assert.match(snapshot.manifest.reason, /E_MANIFEST/);
  assert.ok(snapshot.tiers.every((t) => typeof t.available === 'boolean'));
  // A rung is still offered: its size is ESTIMATED from the model's parameter count.
  assert.ok(snapshot.tiers.some((t) => t.available));
});

/* ------------------------------------------------------------------ lifetime */

test('quit is PREVENTED until the engine is gone, and then allowed through once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lai-wire-'));
  const electron = fakeElectron({ userData: dir });
  createLocalAI({ app: electron.app, ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow, trustedOrigins: () => [], ...options(dir) });

  const first = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  electron.app.emit('before-quit', first);
  assert.strictEqual(first.defaultPrevented, true, 'the first quit must be prevented so the kill can finish');
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.strictEqual(electron.app.quitCalls, 1, 'quit is attempted after the engine stopped');

  const later = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  electron.app.emit('before-quit', later);
  assert.strictEqual(later.defaultPrevented, false, 'a quit after the kill must not be blocked again');
});

test('an engine started under a trusted origin stops when that window navigates away, on destroy, and on a server switch', {
  skip: process.platform === 'win32' && 'The install fixture is a Unix executable script. Windows child-process lifecycle is covered in local-ai-runtime.test.cjs.',
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lai-live-'));
  const http = require('node:http');
  const crypto = require('node:crypto');
  // A REAL start: the fake engine and a model are served over loopback and installed into userData,
  // so this exercises download -> verify -> spawn -> /health -> ready, and then the three lifetime
  // rules the ticket names. It costs about a second and proves the wiring end to end.
  // Served under opaque names and installed under the opaque binary/model ids the manifest names.
  const files = {
    e: fs.readFileSync(path.join(DEV, 'fake-llama-server.cjs')),
    m: crypto.randomBytes(4096),
  };
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const srv = http.createServer((req, res) => {
    const buf = files[req.url.slice(1)];
    if (!buf) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Length': buf.length });
    return res.end(buf);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const sha256 = '43e865ec059a'.padEnd(64, '0').slice(0, 64);
  const manifest = {
    engine: {
      version: '1.0.0', build: '43e865ec059a', family: ENGINE_META.family, overrides: { ...ENGINE_META.overrides },
      platforms: { [`${process.platform}-${process.arch}-${IDS.backend.cuda}`]: { files: [{ name: EXE, url: `${base}/e`, sha256: sha(files.e), size: files.e.length }] } },
    },
    models: { [`${IDS.model}-q4`]: { name: `${IDS.model}-q4.bin`, url: `${base}/m`, sha256: sha(files.m), size: files.m.length } },
  };
  let server = 'https://one.example';
  const electron = fakeElectron({ userData: dir });
  const ai = createLocalAI({
    app: electron.app, ipcMain: electron.ipcMain, BrowserWindow: electron.BrowserWindow,
    trustedOrigins: () => [server, 'https://two.example'], allowInsecureHttp: true, manifest,
    config: { quant: { cpu: ['q4'], t1: ['q4'] }, server: { healthIntervalMs: 50 } },
    exec: fixtures.stubExec(fixtures.byId('no-gpu')),
  });
  const sender = () => Object.assign(new EventEmitter(), { isDestroyed: () => false });
  try {
    const window = sender();
    const started = await ai.start(0, { sender: window, origin: 'https://one.example' });
    assert.strictEqual(started.state, 'ready', `the engine did not start: ${started.error}`);
    assert.ok(ai.endpoint() && ai.endpoint().baseUrl.startsWith('http://127.0.0.1:'), 'a ready engine publishes its endpoint');

    // 1. the window navigated to another origin: the engine is not that window's any more.
    window.emit('did-navigate', {}, 'https://elsewhere.example/');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(ai.status().state, 'stopped', 'navigating away from the trusted origin must stop the engine');

    // 2. the window went away.
    const second = sender();
    await ai.start(0, { sender: second, origin: 'https://one.example' });
    assert.strictEqual(ai.status().state, 'ready');
    second.emit('destroyed');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(ai.status().state, 'stopped', 'a destroyed window must stop the engine');

    // 3. the person switched server: the live trust list no longer holds the engine's origin.
    const third = sender();
    await ai.start(0, { sender: third, origin: 'https://one.example' });
    assert.strictEqual(ai.status().state, 'ready');
    server = 'https://three.example';
    await ai.syncTrust();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.strictEqual(ai.status().state, 'stopped', 'a server switch must retire the engine of the old origin');
    assert.strictEqual(ai.endpoint(), null);
  } finally {
    await ai.stop();
    srv.close();
  }
});

/* ------------------------------------------------------------------ the two files Electron loads */

test('main.cjs creates a desktop-only engine and recovers its process at boot', () => {
  const main = read('desktop/main.cjs');
  // The app loads the engine through the one debug-aware resolver: the bundle in production, the
  // readable sources in debug (desktop/debug.cjs's `engineEntry`).
  assert.match(main, /const \{createLocalAI,userFailure,detailFor,redact\}=require\(ENGINE_ENTRY\.require\)/);
  assert.match(main, /const ENGINE_ENTRY=engineEntry\(\{debug:DEBUG_MODE,base:__dirname\}\)/);
  assert.match(main, /localAI=createLocalAI\(\{[\s\S]*?wireIpc:false/, 'the connected server cannot control the engine');
  assert.match(main, /await localAI\.recover\(\)/, 'a crash may leave an engine holding VRAM: adopt or kill it at boot');
});

test('the Harness frame gets Dexter model management, and no conversation IPC exists', () => {
  const preload = read('desktop/preload.cjs');
  assert.match(preload, /sendSync\('dexter:available',location\.origin\+location\.pathname\)/);
  const bridge = preload.match(/exposeInMainWorld\('eAppDexter',\{([\s\S]*?)\}\)/)?.[1] ?? '';
  assert.deepStrictEqual([...bridge.matchAll(/^\s*(\w+):[^\n]*\.invoke\('([^']+)'/gm)]
    .map(([, method, channel]) => [method, channel]), [
    ['download', 'dexter:download'], ['addDesktop', 'dexter:download'],
    ['deviceId', 'dexter:device-id'],
    ['models', 'dexter:models'], ['downloadModel', 'dexter:download'],
    ['removeModel', 'dexter:remove'],
    ['hosting', 'dexter:hosting'], ['setHosting', 'dexter:hosting'],
  ]);
  assert.match(read('desktop/main.cjs'), /handle\('dexter:hosting',async \(event,value\)=>\{\s*if\(!dexterFrame\(event\)\)throw/);
  assert.match(read('desktop/main.cjs'), /handle\('dexter:remove',async \(event,modelId\)=>\{\s*if\(!dexterFrame\(event\)\)throw/);
  assert.doesNotMatch(preload, /localai:|e-app-dexter|dexter:(history|send|chunk|stop|share|channels|url)/);
  for (const gone of ['dexter.html', 'dexter.mjs', 'dexter.css']) {
    assert.equal(fs.existsSync(path.join(ROOT, 'desktop', gone)), false, gone + ' is gone: his conversation lives on the e-server');
  }
  const requires = [...preload.matchAll(/require\((['"])([^'"]+)\1\)/g)].map(match => match[2]);
  assert.deepStrictEqual([...new Set(requires)], ['electron']);
  // Both files must PARSE: a claimed gate is not a run.
  for (const file of ['desktop/main.cjs', 'desktop/preload.cjs']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  }
});

test('Dexter can identify the Harness preload before its frame URL commits', () => {
  const { isHarnessFrame } = require('../desktop/dexter.cjs');
  const origin = 'https://server.example';
  const contents = { mainFrame: {} };
  const parent = { origin, url: origin + '/agent/harness?shell=1', parent: contents.mainFrame };
  const frame = { url: '', parent };
  assert.equal(isHarnessFrame(contents, frame, origin), false);
  assert.equal(isHarnessFrame(contents, frame, origin, origin + ':8443/'), true);
  assert.equal(isHarnessFrame(contents, frame, origin, 'https://other.example:8443/'), false);
  assert.equal(isHarnessFrame(contents, frame, origin, origin + ':8443/account'), false);
  assert.equal(isHarnessFrame(contents, { ...frame, parent: contents.mainFrame }, origin, origin + ':8443/'), false);
  assert.equal(isHarnessFrame(contents, { ...frame, url: origin + ':8443/' }, origin), true);
});

test('the engine module ships no UI of its own', () => {
  const files = fs.readdirSync(SRC);
  for (const name of files) {
    assert.ok(!/\.(html?|css|mjs|jsx|tsx|svg|png)$/i.test(name), `${name} is a user-visible asset in the engine module`);
  }
});

test('the model is ALWAYS a local path: -m, never -hf, anywhere in the module', () => {
  for (const name of fs.readdirSync(SRC).filter((n) => n.endsWith('.cjs'))) {
    const source = fs.readFileSync(path.join(SRC, name), 'utf8');
    const live = source.replace(/^\s*\*.*$/gm, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/'(-hf|--hf)'/.test(live), `${name} can pass -hf to the engine`);
  }
  assert.match(read('desktop/local-ai/src/index.cjs'), /modelArgs: \['-m', storeNow\.modelPath\(plan\.quant\), \.\.\.modelArgs\]/);
});

test('the app test entry reaches these suites', () => {
  const pkg = JSON.parse(read('package.json'));
  // Force-exit AFTER the runner has reported every test: a Windows job object can keep the
  // process alive after a passing suite, which is a hang in cleanup, not a test result.
  assert.strictEqual(pkg.scripts.test, 'node --test --test-force-exit tests/*.test.cjs');
  for (const suite of ['local-ai-planner', 'local-ai-hardware', 'local-ai-matrix', 'local-ai-store', 'local-ai-runtime', 'local-ai-wiring']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'tests', `${suite}.test.cjs`)), `tests/${suite}.test.cjs is missing`);
  }
});
