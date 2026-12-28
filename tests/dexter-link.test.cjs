'use strict';
// Dexter's device link against the server's protocol (e-server core/dexter_devices.py): it reports
// the model's state, answers `complete` with the engine's own SSE payloads, and honours `cancel`.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createDexterLink, promptMessages } = require('../desktop/dexter.cjs');

function fakeSocket({ legacy = false } = {}) {
  const listeners = {};
  const sent = [];
  const ws = {
    readyState: 1, sent,
    send: value => sent.push(JSON.parse(value)),
    close: () => { ws.readyState = 3; (listeners.close || []).forEach(f => f()); },
    addEventListener: (kind, f) => { (listeners[kind] ||= []).push(f); },
    emit: (kind, value) => {
      (listeners[kind] || []).forEach(f => f(value));
      if (kind === 'open' && !legacy) ws.emit('message', { data: JSON.stringify({ type: 'dexnet', catalogVersion: 2 }) });
    },
  };
  return ws;
}

async function localEngine(lines, beforeReply = Promise.resolve()) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', async () => {
      seen.push(JSON.parse(body));
      await beforeReply;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(lines.map(line => 'data: ' + line + '\n\n').join(''));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, seen, baseUrl: 'http://127.0.0.1:' + server.address().port };
}

/**
 * A fake engine with the real API's shape. `tiers` lists what the manifest offers here; a tier
 * is installed when its `installed` flag is set (engineBytes/modelBytes 0, as capabilities() says).
 */
function engineWith({ installed, baseUrl, tiers = [{ tier: 1, installed: true }], startFails = [] }) {
  const engine = {
    notes: [], started: [], installs: [], running: null,
    capabilities: async () => ({ tiers: tiers.map(t => ({ tier: t.tier, available: true, contextTokens: t.contextTokens,
      download: { state: 'ready', engineBytes: t.installed ? 0 : 500, modelBytes: 0 } })) }),
    modelDownloadBytes: async () => (installed ? 0 : 1000),
    endpoint: () => (baseUrl && engine.running !== null ? { baseUrl, apiKey: 'local' } : null),
    start: async tier => {
      engine.started.push(tier);
      if (startFails.includes(tier)) throw Object.assign(Error('E_ENGINE_BUILD: no driver'), { name: 'Error' });
      engine.running = tier;
    },
    install: async tier => { engine.installs.push(tier); tiers.find(t => t.tier === tier).installed = true; return { tier, backend: tier === 3 ? 'cuda' : 'cpu', placement: 'GPU 1' }; },
    note: line => engine.notes.push(line),
    stop: async () => { engine.stopped = (engine.stopped || 0) + 1; engine.running = null; },
    status: () => ({ contextTokens: 8192, tier: engine.running, placement: 'GPU 1' }),
  };
  return engine;
}

const until = async check => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise(r => setTimeout(r, 10)); };

test('setup waits for the matching catalog and registration acknowledgement', async () => {
  const ws = fakeSocket({ legacy: true });
  const link = createDexterLink({ engine: engineWith({ installed: true }),
    server: () => 'https://example.test', deviceId: 'fixture-device', socket: url => {
      assert.equal(new URL(url).searchParams.get('device'), 'fixture-device');
      return ws;
    } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.state().state === 'ready');
    assert.ok(!ws.sent.some(message => message.type === 'state'), 'an old server must never receive reused tier IDs');
    await link.register({ required: false });
    assert.ok(!ws.sent.some(message => message.type === 'register'));
    ws.emit('message', { data: JSON.stringify({ type: 'dexnet', catalogVersion: 2 }) });
    const registering = link.register();
    await until(() => ws.sent.some(message => message.type === 'register'));
    assert.ok(ws.sent.some(message => message.type === 'register'));
    ws.emit('message', { data: JSON.stringify({ type: 'registered', ok: true }) });
    await registering;
  } finally {
    link.stop();
  }
});

test('an enabled tier missing its current checkpoint is downloaded automatically', async () => {
  const ws = fakeSocket();
  const enabled = engineWith({ installed: false, tiers: [{ tier: 1, installed: false }] });
  const disabled = engineWith({ installed: false, tiers: [{ tier: 1, installed: false }] });
  enabled.modelWasDownloaded = async () => true;
  disabled.modelWasDownloaded = async () => true;
  const install = enabled.install;
  enabled.install = async tier => {
    const result = await install(tier);
    enabled.modelDownloadBytes = async () => 0;
    return result;
  };
  const link = createDexterLink({ engine: enabled, models: { lite: disabled }, socket: () => ws,
    server: () => 'https://example.test', readHosting: () => ({ selected: ['nano'] }), log: { error() {} } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.state().state === 'ready');
    assert.deepEqual(enabled.installs, [1]);
    assert.deepEqual(disabled.installs, []);
    assert.equal(link.state().state, 'ready');
  } finally { await link.stop(); }
});

test('a changed server checkpoint requests an app update and never offers the stale model', async () => {
  const ws = fakeSocket({ legacy: true });
  const engine = engineWith({ installed: true });
  let updates = 0;
  const link = createDexterLink({ engine, artifacts: { nano: 'old' }, socket: () => ws,
    server: () => 'https://example.test', onCatalogMismatch: () => updates++, log: { error() {} } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.state().state === 'ready');
    const message = { type: 'dexnet', catalogVersion: 2, artifacts: { nano: 'new' } };
    ws.emit('message', { data: JSON.stringify(message) });
    ws.emit('message', { data: JSON.stringify(message) });
    assert.equal(updates, 1);
    assert.equal(link.localModels().nano.state, 'update-required');
    assert.equal(ws.sent.filter(row => row.type === 'state').at(-1).models.nano.state, 'missing');
    await assert.rejects(link.download('nano'), /Update e-app/);
    assert.deepEqual(engine.installs, []);
  } finally { await link.stop(); }
});

test('each effort becomes a thinking allowance, and a server that names none gets no thinking', async () => {
  const delta = JSON.stringify({ choices: [{ delta: { content: 'Hi' } }] });
  const endpoint = await localEngine([delta, '[DONE]']);
  const ws = fakeSocket();
  const link = createDexterLink({ engine: engineWith({ installed: true, baseUrl: endpoint.baseUrl }),
    server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.state().state === 'ready');
    assert.deepEqual(ws.sent.find(message => message.type === 'state').efforts, ['off', 'low', 'high']);
    for (const effort of [undefined, 'off', 'low', 'high', 'constructor']) {
      const id = 'turn ' + effort;
      ws.emit('message', { data: JSON.stringify({ type: 'complete', id, modelId: 'nano', effort,
        body: { messages: [{ role: 'user', content: 'hi' }] } }) });
      await until(() => ws.sent.some(message => message.type === 'done' && message.id === id));
    }
    assert.deepEqual(endpoint.seen.map(body => [body.chat_template_kwargs.enable_thinking,
      body.thinking_budget_tokens, body.max_tokens]),
    [[false, undefined, 1024], [false, undefined, 1024], [true, 512, 1536], [true, 2048, 3072], [false, undefined, 1024]]);
  } finally {
    link.stop();
    endpoint.server.close();
  }
});

test('the server is told how long a conversation each ready model holds, before and after it loads', async () => {
  const endpoint = await localEngine(['{"choices":[{"delta":{"content":"Hi"}}]}', '[DONE]']);
  const ws = fakeSocket();
  const link = createDexterLink({ engine: engineWith({ installed: true, baseUrl: endpoint.baseUrl,
    tiers: [{ tier: 2, installed: true, contextTokens: 131072 }] }),
  server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
  const reported = () => ws.sent.filter(message => message.type === 'state').at(-1)?.model;
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => reported()?.state === 'ready');
    assert.deepEqual(reported(), { state: 'ready', contextTokens: 131072 });
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'a', body: { messages: [{ role: 'user', content: 'hi' }] } }) });
    await until(() => reported().loaded);
    assert.deepEqual(reported(), { state: 'ready', loaded: true, contextTokens: 8192 }, 'a running model says what it really got');
    await until(() => ws.sent.some(message => message.type === 'done'));
    assert.equal(endpoint.seen[0].return_progress, true);
  } finally {
    link.stop();
    endpoint.server.close();
  }
});

test('a model the server expects is loaded early, and never while a reply is running', async () => {
  let finish;
  const endpoint = await localEngine(['[DONE]'], new Promise(resolve => { finish = resolve; }));
  const ws = fakeSocket();
  const lite = engineWith({ installed: true, baseUrl: endpoint.baseUrl });
  const pro = engineWith({ installed: true, baseUrl: endpoint.baseUrl });
  const missing = engineWith({ installed: false, tiers: [{ tier: 1, installed: false }] });
  const link = createDexterLink({ engine: lite, models: { pro, ultra: missing },
    server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
  const expectModel = modelId => ws.emit('message', { data: JSON.stringify({ type: 'expect', modelId }) });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => ws.sent.some(message => message.type === 'state' && message.models.pro?.state === 'ready'));
    expectModel('ultra'); expectModel('nonsense');
    expectModel('pro');
    await until(() => pro.endpoint());
    assert.ok(pro.endpoint());
    assert.deepEqual([lite.started, missing.started], [[], []]);
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'a', modelId: 'pro', body: { messages: [{ role: 'user', content: 'hi' }] } }) });
    await until(() => endpoint.seen.length);
    expectModel('nano');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual([lite.started, !!pro.endpoint()], [[], true], 'the running reply keeps its model');
    finish();
    await until(() => ws.sent.some(message => message.type === 'done'));
    expectModel('nano');
    await until(() => lite.endpoint());
    assert.ok(lite.endpoint(), 'the early load left nothing locked');
  } finally {
    finish();
    link.stop();
    endpoint.server.close();
  }
});

test('a model download tells the window its progress, and that it ended', async () => {
  const told = [];
  const engine = engineWith({ installed: false, tiers: [{ tier: 1, installed: false }] });
  const ws = fakeSocket();
  const link = createDexterLink({ engine, server: () => 'https://example.test', socket: () => ws,
    onDownload: progress => told.push(progress), log: { error() {} } });
  const install = engine.install;
  engine.install = async tier => {
    link.progress({ kind: 'engine', received: 1, total: 2 });
    link.progress({ kind: 'model', received: 42, total: 100 });
    return install(tier);
  };
  try {
    link.start('cookie');
    ws.emit('open');
    await link.download();
    link.progress({ kind: 'model', received: 50, total: 100 });
    assert.deepEqual(told, [0, 0.42, null]);
  } finally { link.stop(); }
});

test('a queued model switch waits until the previous model finishes streaming', async () => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const delta = JSON.stringify({ choices: [{ delta: { content: 'Hi' } }] });
  const liteEndpoint = await localEngine([delta, '[DONE]'], hold);
  const proEndpoint = await localEngine([delta, '[DONE]']);
  const lite = engineWith({ installed: true, baseUrl: liteEndpoint.baseUrl });
  const pro = engineWith({ installed: true, baseUrl: proEndpoint.baseUrl });
  const ws = fakeSocket();
  const link = createDexterLink({ engine: lite, models: { pro }, server: () => 'https://example.test',
    socket: () => ws, log: { error() {} } });
  const request = (id, modelId) => ws.emit('message', {
    data: JSON.stringify({ type: 'complete', id, modelId, body: { messages: [{ role: 'user', content: id }] } }),
  });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.localModels().pro?.state === 'ready');
    request('lite prompt', 'nano');
    await until(() => liteEndpoint.seen.length === 1);
    request('pro prompt', 'pro');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lite.stopped, undefined);
    assert.deepEqual(pro.started, []);
    release();
    await until(() => ws.sent.some(message => message.type === 'done' && message.id === 'pro prompt'));
    assert.deepEqual(ws.sent.filter(message => message.type === 'done').map(message => message.id),
      ['lite prompt', 'pro prompt']);
    assert.equal(proEndpoint.seen[0].messages[0].content, 'pro prompt');
    assert.equal(lite.stopped, 1);
  } finally {
    release();
    link.stop();
    liteEndpoint.server.close();
    proEndpoint.server.close();
  }
});

function addHostingBudget(engines, sizes, budget) {
  for (const [id, engine] of Object.entries(engines)) {
    const cost = { ram: sizes[id], devices: [] };
    const plan = { tier: 1, backend: 'cpu', gpus: [] };
    engine.probeHostingHardware = async () => ({ ramTotal: budget, gpus: [],
      ramFree: budget - Object.entries(engines).reduce((used, [key, local]) => used + (local.endpoint() ? sizes[key] : 0), 0) });
    engine.reserveHosting = (hw, cost) => hw.ramFree < cost.ram ? null : { ...hw, ramFree: hw.ramFree - cost.ram };
    engine.hostingPlans = async hw => engine.reserveHosting(hw, cost) ? [{ plan, cost }] : [];
    engine.hostingAllocation = async () => engine.endpoint() ? cost : null;
  }
}

/** A link over fake engines that share `budget` units of memory; `sizes` is what each needs at full size. */
async function sharedDesktop(sizes, budget, options = {}) {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const servers = {}, engines = {};
  for (const id of Object.keys(sizes)) {
    servers[id] = await localEngine(['[DONE]'], id === options.slow ? hold : undefined);
    engines[id] = engineWith({ installed: true, baseUrl: servers[id].baseUrl });
  }
  addHostingBudget(engines, sizes, budget);
  const ws = fakeSocket();
  const { nano, ...models } = engines;
  const link = createDexterLink({ engine: nano, models, server: () => 'https://example.test', socket: () => ws,
    log: { error() {} }, ...options });
  link.start('cookie');
  ws.emit('open');
  await until(() => Object.keys(sizes).every(id => link.localModels()[id]?.state === 'ready'));
  const loaded = () => Object.keys(engines).filter(id => engines[id].endpoint());
  return { engines, servers, ws, link, loaded, release, async close() {
    release();
    await link.stop();
    for (const { server } of Object.values(servers)) server.close();
  } };
}

test('models that fit together stay loaded and answer at once, whatever mode was saved', async () => {
  const saved = [];
  const desk = await sharedDesktop({ nano: 4, pro: 6 }, 10, { slow: 'nano',
    readHosting: () => ({ mode: 'on-demand', selected: null }), saveHosting: async value => { saved.push(value); } });
  try {
    const { ws, link, engines } = desk;
    const { mode, available, effective } = link.hostingStatus();
    assert.deepEqual([mode, available, effective], ['dynamic', 'dynamic', 'dynamic'], 'what an earlier page reads');
    const ongoing = turn(ws, 'nano-active');
    await until(() => desk.servers.nano.seen.length === 1);
    assert.deepEqual(desk.loaded(), ['nano'], 'nothing is loaded before it is wanted');
    assert.deepEqual(await turn(ws, 'pro-active', 'pro'), { type: 'done', id: 'pro-active' });
    assert.equal(ws.sent.some(m => m.type === 'done' && m.id === 'nano-active'), false);

    for (const old of ['parallel', 'on-demand']) await link.setHosting({ mode: old, selected: ['pro'] });
    assert.deepEqual(saved.at(-1), { selected: ['pro'], gpus: null });
    assert.equal(ws.sent.filter(m => m.type === 'state').at(-1).models.nano.state, 'missing');
    assert.ok(engines.nano.endpoint(), 'deselecting a model leaves its active stream intact');
    desk.release();
    assert.deepEqual(await ongoing, { type: 'done', id: 'nano-active' });
    await until(() => !engines.nano.endpoint());
    assert.deepEqual(desk.loaded(), ['pro']);
  } finally { await desk.close(); }
});

test('a model that fails to start beside another runs alone, and sharing is not tried again at once', async () => {
  const desk = await sharedDesktop({ nano: 4, pro: 6 }, 10);
  try {
    const { pro } = desk.engines;
    const start = pro.start;
    let shared = 0;
    pro.start = async (tier, options) => {
      if (options.hostingPlan) { shared += 1; throw Error('E_EXIT: not enough memory'); }
      return start(tier, options);
    };
    for (const round of [1, 2]) {
      assert.equal((await turn(desk.ws, 'nano-' + round)).type, 'done');
      assert.equal((await turn(desk.ws, 'pro-' + round, 'pro')).type, 'done');
      assert.deepEqual(desk.loaded().includes('pro'), true);
    }
    assert.equal(shared, 1);
  } finally { await desk.close(); }
});

test('making room unloads only what is in the way, and waits for a reply instead of shrinking', async () => {
  const desk = await sharedDesktop({ nano: 4, pro: 5, ultra: 6 }, 10, { slow: 'pro' });
  try {
    const { ws, engines } = desk;
    await turn(ws, 'nano');
    const ongoing = turn(ws, 'pro', 'pro');
    await until(() => desk.servers.pro.seen.length === 1);
    assert.deepEqual(desk.loaded(), ['nano', 'pro']);
    const queued = turn(ws, 'ultra', 'ultra');
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(desk.loaded(), ['nano', 'pro'], 'unloading Nano would not have made enough room');
    desk.release();
    assert.deepEqual(await ongoing, { type: 'done', id: 'pro' });
    assert.deepEqual(await queued, { type: 'done', id: 'ultra' });
    assert.deepEqual(desk.loaded(), ['nano', 'ultra'], 'Nano was used longest ago, but it fits');
    assert.equal(engines.nano.stopped, undefined);
  } finally { await desk.close(); }
});

test('two models trim their conversations to share, and a longer one gets its length back', async () => {
  // Each takes 2 units and one more per 16k of conversation; alone, either fills all ten.
  const K = 1024, full = 128 * K;
  const desk = await sharedDesktop({ nano: 2, pro: 2 }, 10);
  try {
    const { engines, ws, link } = desk;
    const cost = ctx => ({ ram: 2 + ctx / (16 * K), devices: [] });
    for (const engine of Object.values(engines)) {
      let ctx = full;
      const start = engine.start;
      engine.start = async (tier, options) => { ctx = options.hostingPlan?.plan.ctx ?? full; return start(tier); };
      engine.status = () => ({ contextTokens: ctx, tier: engine.running, placement: '' });
      engine.hostingAllocation = async () => engine.endpoint() ? cost(ctx) : null;
      engine.hostingPlans = async (hw, { floor, need = 0, slim }) => {
        const least = Math.min(full, Math.max(floor, need));
        const most = Math.min(full, (hw.ramFree - 2) * 16 * K);
        if (most < least) return [];
        const plan = { tier: 1, ctx: slim ? least : most };
        return [{ plan, cost: cost(plan.ctx), alone: full }];
      };
    }
    const probe = async () => ({ ramTotal: 10, gpus: [], ramFree: 10 - Object.values(engines)
      .reduce((used, engine) => used + (engine.endpoint() ? cost(engine.status().contextTokens).ram : 0), 0) });
    for (const engine of Object.values(engines)) engine.probeHostingHardware = probe;
    const lengths = () => desk.loaded().map(id => [id, engines[id].status().contextTokens / K]);

    await turn(ws, 'one');
    assert.deepEqual(lengths(), [['nano', 128]], 'alone it has everything');
    await turn(ws, 'two', 'pro');
    assert.deepEqual(lengths(), [['pro', 64]], 'Pro leaves room for Nano to come back');
    assert.equal(ws.sent.filter(m => m.type === 'state').at(-1).models.pro.contextTokens, full, 'the server still sees the full length');
    await turn(ws, 'three');
    assert.deepEqual(lengths(), [['nano', 32], ['pro', 64]]);
    const starts = engines.nano.started.length;
    await turn(ws, 'four');
    await turn(ws, 'five', 'pro');
    assert.equal(engines.nano.started.length, starts, 'neither is loaded again');

    const long = [{ role: 'user', content: 'x'.repeat(3 * 90 * K) }];
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'long', modelId: 'pro', body: { messages: long } }) });
    await until(() => ws.sent.some(m => m.type === 'done' && m.id === 'long'));
    assert.deepEqual(lengths(), [['pro', 128]]);
    assert.equal(desk.servers.pro.seen.at(-1).messages[0].content.length, long[0].content.length, 'nothing was cut');
  } finally { await desk.close(); }
});

test('a model stays on offer while it loads, though its own memory then looks taken', async () => {
  let finish;
  const desk = await sharedDesktop({ nano: 4, pro: 9 }, 10);
  try {
    const { engines, ws } = desk;
    const { start, capabilities } = engines.pro;
    engines.pro.start = async (...args) => {
      engines.pro.capabilities = async () => ({ tiers: [] });
      await new Promise(resolve => { finish = resolve; });
      engines.pro.capabilities = capabilities;
      return start(...args);
    };
    const reply = turn(ws, 'large', 'pro');
    await until(() => finish);
    const states = () => ws.sent.filter(m => m.type === 'state');
    const before = states().length;
    ws.emit('open');
    await until(() => states().length > before + 1);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual([...new Set(states().slice(before).map(m => m.models.pro.state))], ['ready']);
    finish();
    assert.equal((await reply).type, 'done');
  } finally { finish?.(); await desk.close(); }
});

test('a device without the model reports missing; with it, it streams the engine\'s payloads back', async () => {
  const delta = JSON.stringify({ choices: [{ delta: { content: 'Hi' } }] });
  const engine = await localEngine([delta, '[DONE]']);
  try {
    const ws = fakeSocket();
    const link = createDexterLink({ engine: engineWith({ installed: true, baseUrl: engine.baseUrl }),
      server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
    link.start('cookie');
    ws.emit('open');
    await until(() => ws.sent.some(m => m.type === 'state' && m.model.state === 'ready'));
    const tools = [{ type: 'function', function: { name: 'read_notes', parameters: { type: 'object' } } }];
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'r1', body: {
      messages: [{ role: 'system', content: 'You are Dexter.' }, { role: 'user', content: 'Hello' }], tools } }) });
    await until(() => ws.sent.some(m => m.type === 'done'));
    assert.deepStrictEqual(ws.sent.filter(m => m.id === 'r1'), [{ type: 'chunk', id: 'r1', data: delta }, { type: 'done', id: 'r1' }]);
    assert.deepStrictEqual(engine.seen[0].messages, [{ role: 'system', content: 'You are Dexter.' }, { role: 'user', content: 'Hello' }]);
    assert.deepStrictEqual(engine.seen[0].tools, tools, 'the model is offered the tools the server named');
    link.stop();
  } finally { engine.server.close(); }
});

test('a request before the model is downloaded answers a plain error, never a reply', async () => {
  const ws = fakeSocket();
  const engine = engineWith({ installed: false });
  const link = createDexterLink({ engine,
    server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
  link.start('cookie');
  ws.emit('open');
  await until(() => ws.sent.some(m => m.type === 'state' && m.model.state === 'missing'));
  ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'r2', body: { messages: [] } }) });
  await until(() => ws.sent.some(m => m.type === 'error'));
  assert.match(ws.sent.find(m => m.type === 'error').message, /not downloaded/);
  await link.stop();
  assert.equal(engine.stopped, 1, 'closing the link releases the engine');
});

test('the prompt keeps the system message and the newest turns that fit the local context', () => {
  // The harness composes Dexter's system prompt at ~3.2 KB (measured by
  // e-server tests/dexter_turn_electron.mjs); the smallest tier has 4096 tokens.
  const system = 'S'.repeat(3200);
  const whole = promptMessages([{ role: 'system', content: system }, { role: 'user', content: 'hi' }], 4096);
  assert.equal(whole[0].content, system, 'the system prompt reaches the smallest tier whole');
  const old = 'x'.repeat(6000);
  const messages = [{ role: 'system', content: 'S' }, { role: 'user', content: old }, { role: 'assistant', content: old },
    { role: 'user', content: 'latest' }];
  const fitted = promptMessages(messages, 4096);
  assert.equal(fitted[0].content, 'S');
  assert.equal(fitted.at(-1).content, 'latest');
  assert.ok(fitted.length < messages.length, 'an old turn was dropped to fit');
});

async function turn(ws, id, modelId = 'nano') {
  ws.emit('message', { data: JSON.stringify({ type: 'complete', id, modelId, body: { messages: [{ role: 'user', content: 'hi' }] } }) });
  await until(() => ws.sent.some(m => m.id === id && (m.type === 'done' || m.type === 'error')));
  return ws.sent.find(m => m.id === id && (m.type === 'done' || m.type === 'error'));
}

test('a turn never waits for the GPU pack: it runs on what is installed, the GPU pack arrives behind it, and the next turn switches', async () => {
  const delta = JSON.stringify({ choices: [{ delta: { content: 'ok' } }] });
  const local = await localEngine([delta, '[DONE]']);
  try {
    const ws = fakeSocket();
    let release;
    const gate = new Promise(r => { release = r; });
    const engine = engineWith({ installed: true, baseUrl: local.baseUrl, tiers: [{ tier: 3, installed: false }, { tier: 1, installed: true }] });
    const install = engine.install;
    engine.install = async tier => { await gate; return install(tier); };   // the CUDA download, still running
    const link = createDexterLink({ engine, server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
    link.start('cookie');
    ws.emit('open');
    await until(() => ws.sent.some(m => m.type === 'state' && m.model.state === 'ready'));
    assert.equal((await turn(ws, 'a')).type, 'done');
    assert.deepStrictEqual(engine.started, [1], 'the first turn ran on the installed CPU tier');
    release();
    await until(() => engine.installs.includes(3));
    assert.equal((await turn(ws, 'b')).type, 'done');
    assert.deepStrictEqual(engine.started, [1, 3], 'the next turn switched to the GPU tier');
    assert.ok(engine.notes.some(line => /running tier 3/.test(line)), engine.notes.join('\n'));
    link.stop();
  } finally { local.server.close(); }
});

test('a GPU engine that cannot start is passed over and the turn still answers on the CPU', async () => {
  const delta = JSON.stringify({ choices: [{ delta: { content: 'ok' } }] });
  const local = await localEngine([delta, '[DONE]']);
  try {
    const ws = fakeSocket();
    const engine = engineWith({ installed: true, baseUrl: local.baseUrl, startFails: [3],
      tiers: [{ tier: 3, installed: true }, { tier: 1, installed: true }] });
    const link = createDexterLink({ engine, server: () => 'https://example.test', socket: () => ws, log: { error() {} } });
    link.start('cookie');
    ws.emit('open');
    await until(() => ws.sent.some(m => m.type === 'state' && m.model.state === 'ready'));
    assert.equal((await turn(ws, 'c')).type, 'done');
    assert.deepStrictEqual(engine.started, [3, 1]);
    assert.ok(engine.notes.some(line => /tier 3 passed over/.test(line)));
    assert.equal((await turn(ws, 'd')).type, 'done');
    assert.deepStrictEqual(engine.started, [3, 1], 'a failed tier is not retried every turn');
    link.stop();
  } finally { local.server.close(); }
});

test('a tool call keeps its result and its question, and a long result is shortened to fit', () => {
  const call = { id: 'c1', type: 'function', function: { name: 'read_notes', arguments: '{"file":"TODO.md"}' } };
  const turn = [{ role: 'user', content: 'What is on my list?' }, { role: 'assistant', content: null, tool_calls: [call] },
    { role: 'tool', tool_call_id: 'c1', content: 'milk' }];
  assert.deepStrictEqual(promptMessages(turn, 4096, []), [turn[0], { ...turn[1], content: '' }, turn[2]]);
  const long = promptMessages([{ role: 'system', content: 'S' }, ...turn.slice(0, 2), { ...turn[2], content: 'é'.repeat(9000) }], 4096, []);
  assert.deepStrictEqual(long.map(m => m.role), ['system', 'user', 'assistant', 'tool']);
  assert.ok(Buffer.byteLength(JSON.stringify(long)) / 3 < 4096 - 1024, 'the turn fits beside a reply');
  assert.match(long[3].content, /\[shortened\]$/);
  const orphan = promptMessages([{ role: 'user', content: 'hi' }, turn[2]], 4096, []);
  assert.deepStrictEqual(orphan.map(m => m.role), ['user']);
  const dropped = promptMessages([{ ...turn[0], content: 'x'.repeat(9000) }, ...turn.slice(1), { role: 'user', content: 'next' }], 4096, []);
  assert.deepStrictEqual(dropped, [{ role: 'user', content: 'next' }], 'a turn is dropped whole');
});

test('deleting a model stops a background upgrade, reports it missing, and is refused during a reply', async () => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const local = await localEngine(['[DONE]'], hold);
  const lite = engineWith({ installed: true, baseUrl: local.baseUrl });
  const proState = { installed: true };
  const pro = engineWith({ installed: true, baseUrl: local.baseUrl, tiers: [{ tier: 3, installed: false }, { tier: 1, installed: true }] });
  const events = [];
  pro.modelDownloadBytes = async () => proState.installed ? 0 : 1000;
  pro.install = (tier, { signal }) => new Promise((resolve, reject) => {
    events.push('upgrade');
    signal.addEventListener('abort', () => { events.push('aborted'); reject(signal.reason); });
  });
  pro.removeModel = async quant => { events.push('removed ' + quant); proState.installed = false; };
  lite.removeModel = async () => assert.fail('a replying model must not be deleted');
  const ws = fakeSocket();
  const saved = [];
  const link = createDexterLink({ engine: lite, models: { pro }, server: () => 'https://example.test', socket: () => ws,
    readHosting: () => ({ mode: 'on-demand', selected: ['nano', 'pro'] }), saveHosting: async value => { saved.push(value); }, log: { error() {} } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => events.includes('upgrade') && link.localModels().pro.state === 'ready');
    await link.remove('pro');
    assert.deepStrictEqual(events, ['upgrade', 'aborted', 'removed q4'], 'nothing downloads it again');
    assert.equal(link.localModels().pro.state, 'missing');
    assert.equal(ws.sent.filter(m => m.type === 'state').at(-1).models.pro.state, 'missing');
    assert.deepStrictEqual(saved, [{ selected: ['nano'], gpus: null }]);

    const reply = turn(ws, 'busy');
    await until(() => local.seen.length === 1);
    await assert.rejects(link.remove('nano'), /in use/);
    assert.equal(link.localModels().nano.state, 'ready');
    release();
    assert.equal((await reply).type, 'done');
  } finally {
    release();
    await link.stop();
    local.server.close();
  }
});

test('a card that is no longer allowed is released once the reply ends, and the choice is saved', async () => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const local = await localEngine(['[DONE]'], hold);
  const lite = engineWith({ installed: true, baseUrl: local.baseUrl });
  const gpus = ['GPU-a', 'GPU-b'].map((id, index) => ({ id, index, name: 'Card ' + id, backend: 'cuda', totalBytes: 8, freeBytes: 8, freeKnown: true }));
  lite.probeHostingHardware = async () => ({ ramTotal: 10, ramFree: 10, gpus });
  lite.supportsGpu = async gpu => gpu.id !== 'GPU-b';
  let allowed = null;
  lite.allowGpus = ids => { allowed = ids; };
  lite.usesDisallowedGpu = () => lite.endpoint() !== null && allowed !== null && !allowed.includes('GPU-a');
  const saved = [];
  const ws = fakeSocket();
  const link = createDexterLink({ engine: lite, server: () => 'https://example.test', socket: () => ws,
    readHosting: () => ({ mode: 'on-demand', selected: null, gpus: ['GPU-a', 'GPU-unplugged'] }),
    saveHosting: async value => { saved.push(value); }, log: { error() {} } });
  try {
    link.start('cookie');
    assert.deepEqual(allowed, ['GPU-a', 'GPU-unplugged'], 'the saved choice applies before anything starts');
    ws.emit('open');
    await until(() => link.hostingStatus().cards.length === 2 && link.state().state === 'ready');
    assert.deepEqual(link.hostingStatus().cards.map(card => [card.id, card.allowed, card.supported]),
      [['GPU-a', true, true], ['GPU-b', false, false]]);
    const reply = turn(ws, 'on the card');
    await until(() => local.seen.length === 1);
    await link.setHosting({ mode: 'on-demand', selected: null });
    assert.deepEqual(saved.at(-1).gpus, ['GPU-a', 'GPU-unplugged'], 'an older page leaves the choice alone');
    await link.setHosting({ mode: 'on-demand', selected: null, gpus: [] });
    assert.deepEqual(saved.at(-1).gpus, []);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(lite.stopped, undefined, 'the reply is not cut off');
    release();
    assert.equal((await reply).type, 'done');
    await until(() => lite.stopped === 1);
    assert.equal(lite.stopped, 1);
    await assert.rejects(link.setHosting({ mode: 'on-demand', selected: null, gpus: [7] }), /Invalid/);
  } finally {
    release();
    await link.stop();
    local.server.close();
  }
});

const photo = { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + 'A'.repeat(90_000) } };

test('a picture a tool returned stays with its turn and counts as a picture, not as its bytes', () => {
  const messages = [
    { role: 'system', content: 'You are Dexter.' },
    { role: 'user', content: 'What is at the gate?' },
    { role: 'assistant', content: '', tool_calls: [{ id: '1', type: 'function', function: { name: 'feed_view', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: '1', content: 'Front' },
    { role: 'user', content: [{ type: 'text', text: 'Attached image(s) from tool result:' }, photo] },
  ];
  const kept = promptMessages(messages, 8192);
  assert.deepEqual(kept.map(message => message.role), ['system', 'user', 'assistant', 'tool', 'user']);
  assert.deepEqual(kept.at(-1).content[1], photo);
  // Eight do not fit 8192 tokens: the oldest go, the newest stays.
  messages.at(-1).content = [messages.at(-1).content[0], ...Array(8).fill(photo)];
  const parts = promptMessages(messages, 8192).at(-1).content;
  assert.equal(parts[1].type, 'text');
  assert.deepEqual(parts.at(-1), photo);
});

test('the file that lets a model see arrives in the background, and an idle engine makes way for it', async () => {
  const endpoint = await localEngine(['[DONE]']);
  const ws = fakeSocket();
  const lite = engineWith({ installed: true });
  const pro = engineWith({ installed: true, baseUrl: endpoint.baseUrl });
  let here = false, sees = false;
  pro.running = 1;
  Object.assign(pro, { visionMissing: async () => here ? 0 : 900, sees: () => sees,
    installVision: async quant => { assert.equal(quant, 'q4'); await new Promise(r => setTimeout(r, 60)); here = true; return true; } });
  const link = createDexterLink({ engine: lite, models: { pro }, server: () => 'https://example.test', socket: () => ws,
    log: { error() {} } });
  const reported = () => ws.sent.filter(message => message.type === 'state').at(-1)?.models.pro;
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => here);
    await until(() => reported()?.images);
    assert.equal(pro.stopped >= 1, true);
    assert.ok(!ws.sent.some(message => message.models?.pro?.loaded && message.models.pro.images), 'an engine that started blind does not claim to see');
    assert.equal(reported().images, true);
  } finally { link.stop(); endpoint.server.close(); }
});

/** An engine whose server drops the first `crashes` turns the way a killed process does. */
async function crashingEngine(crashes, { partial = '', stepDown = () => true } = {}) {
  const reply = [JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hello.' } }] }), '[DONE]'];
  let left = crashes;
  const engine = engineWith({ installed: true, baseUrl: 'pending' });
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (left > 0) {
        left -= 1;
        res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: partial } }] }) + '\n\n', () => {
          engine.running = null;
          res.destroy();
        });
      } else res.end(reply.map(line => 'data: ' + line + '\n\n').join(''));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  engine.endpoint = () => engine.running === null ? null : { baseUrl: 'http://127.0.0.1:' + server.address().port, apiKey: 'local' };
  engine.steps = 0;
  engine.stepDown = until => { if (!until) return true; engine.steps += 1; return stepDown(); };
  return { engine, server };
}

async function answer(engine) {
  const ws = fakeSocket();
  const link = createDexterLink({ engine, socket: () => ws, server: () => 'https://example.test', log: { error() {} } });
  link.start('cookie');
  ws.emit('open');
  await until(() => link.state().state === 'ready');
  ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 't', body: { messages: [{ role: 'user', content: 'Hi' }] } }) });
  for (let i = 0; i < 500 && !ws.sent.some(m => ['done', 'error'].includes(m.type)); i += 1) await new Promise(r => setTimeout(r, 10));
  link.stop();
  return ws.sent.filter(m => m.id === 't');
}

test('an engine that dies before it says anything starts smaller and finishes the same turn', async () => {
  const { engine, server } = await crashingEngine(2);
  try {
    const sent = await answer(engine);
    assert.equal(sent.at(-1).type, 'done');
    assert.match(sent.map(m => m.data || '').join(''), /Hello/);
    assert.equal(engine.steps, 2, 'each restart is smaller than the one that died');
    assert.equal(engine.started.length, 3);
  } finally { server.close(); }
});

test('a reply that was already being shown is never started over, but the next start is smaller', async () => {
  const { engine, server } = await crashingEngine(1, { partial: 'Half a' });
  try {
    const sent = await answer(engine);
    assert.equal(sent.at(-1).type, 'error');
    assert.equal(engine.started.length, 1);
    assert.equal(engine.steps, 1);
  } finally { server.close(); }
});

test('an engine that dies at its smallest is passed over instead of started for ever', async () => {
  const { engine, server } = await crashingEngine(9, { stepDown: () => false });
  try {
    const sent = await answer(engine);
    assert.equal(sent.at(-1).type, 'error');
    assert.equal(engine.started.length, 1);
    assert.ok(engine.notes.some(note => /passed over/.test(note)));
  } finally { server.close(); }
});

test('a turn fetches the missing engine when nothing installed will start', async () => {
  const endpoint = await localEngine([JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hello.' } }] }), '[DONE]']);
  const engine = engineWith({ installed: true, baseUrl: endpoint.baseUrl, startFails: [2],
    tiers: [{ tier: 2, installed: true }, { tier: 1, installed: false }] });
  try {
    const sent = await answer(engine);
    assert.equal(sent.at(-1).type, 'done');
    assert.deepEqual(engine.installs, [1]);
    assert.deepEqual(engine.started, [2, 1]);
  } finally { endpoint.server.close(); }
});

test('a prompt the engine counts as too long is shortened and sent again', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push(body.length);
      if (seen.length === 1) { res.writeHead(400); res.end('{"error":{"type":"exceed_context_size_error"}}'); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hello.' } }] }) + '\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const engine = engineWith({ installed: true, baseUrl: 'http://127.0.0.1:' + server.address().port });
  const ws = fakeSocket();
  const link = createDexterLink({ engine, socket: () => ws, server: () => 'https://example.test', log: { error() {} } });
  try {
    link.start('cookie');
    ws.emit('open');
    await until(() => link.state().state === 'ready');
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 't', body: { messages: Array.from({ length: 40 }, (_, i) => ({ role: 'user', content: 'x'.repeat(600) + i })) } }) });
    await until(() => ws.sent.some(m => ['done', 'error'].includes(m.type)));
    assert.equal(ws.sent.at(-1).type === 'state' ? 'done' : ws.sent.at(-1).type, 'done');
    assert.equal(seen.length, 2);
    assert.ok(seen[1] < seen[0]);
  } finally { link.stop(); server.close(); }
});

/** A link on a window that can be unlocked, locked and moved, and the sockets it opens. */
function nodeLink() {
  const sockets = [];
  const saved = {};
  const window = { origin: 'https://one.test' };
  const engine = engineWith({ installed: true });
  const link = createDexterLink({ engine, deviceId: 'fixture-device', server: () => window.origin,
    saveCredential: (origin, token) => { saved[origin] = token; },
    socket: (url, signIn) => {
      const ws = fakeSocket();
      sockets.push(Object.assign(ws, { origin: new URL(url).origin.replace('wss:', 'https:'), signIn }));
      return ws;
    } });
  const say = (ws, message) => ws.emit('message', { data: JSON.stringify(message) });
  return { link, sockets, saved, window, engine, say };
}

test('a node keeps serving when the window leaves its server, and another server is served beside it', async () => {
  const { link, sockets, saved, window, engine, say } = nodeLink();
  try {
    link.start('pin');
    const [first] = sockets;
    assert.deepEqual(first.signIn, { cookie: 'pin' });
    first.emit('open');
    say(first, { type: 'credential', token: 'node-one' });
    await until(() => saved['https://one.test'] === 'node-one');
    link.leave();
    assert.equal(first.readyState, 1, 'the open connection is untouched');
    assert.equal(engine.stopped, undefined);
    window.origin = 'https://two.test';
    link.start('other-pin');
    assert.equal(sockets[1].origin, 'https://two.test');
    sockets[1].emit('open');
    link.leave();
    assert.equal(sockets[1].readyState, 3, 'a server this desktop is not a node of is left');
    assert.equal(first.readyState, 1);
    assert.ok(link.serving());
  } finally { link.stop(); }
});

test('a node connects with its own credential before any PIN, and an unlock does not disturb it', async () => {
  const { link, sockets, window } = nodeLink();
  try {
    window.origin = '';
    link.resume({ 'https://one.test': 'node-one', 'https://two.test': 'node-two' });
    assert.deepEqual(sockets.map(ws => [ws.origin, ws.signIn]),
      [['https://one.test', { token: 'node-one' }], ['https://two.test', { token: 'node-two' }]]);
    sockets.forEach(ws => ws.emit('open'));
    window.origin = 'https://one.test';
    link.start('pin');
    assert.equal(sockets.length, 2);
    assert.ok(sockets.every(ws => ws.readyState === 1));
  } finally { link.stop(); }
});

test('a removed node forgets its credential, and only an unlocked window connects again', async () => {
  const { link, sockets, saved, window } = nodeLink();
  const refuse = ws => { ws.readyState = 3; ws.emit('close', { code: 4401 }); };
  try {
    link.resume({ 'https://one.test': 'node-one' });
    refuse(sockets[0]);
    await until(() => saved['https://one.test'] === null);
    assert.equal(sockets.length, 1);
    assert.ok(!link.serving());
    window.origin = 'https://two.test';
    link.resume({ 'https://two.test': 'node-two' });
    link.start('pin');
    refuse(sockets[1]);
    assert.deepEqual(sockets[2].signIn, { cookie: 'pin' });
  } finally { link.stop(); }
});

test('losing one server ends its own reply and not the one another server is waiting for', async () => {
  let release;
  const { server, baseUrl } = await localEngine([
    JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: 'stop' }] }), '[DONE]'],
  new Promise(resolve => { release = resolve; }));
  const { link, sockets, say, engine } = nodeLink();
  engine.endpoint = () => (engine.running !== null ? { baseUrl, apiKey: 'local' } : null);
  try {
    link.resume({ 'https://one.test': 'a', 'https://two.test': 'b' });
    sockets.forEach(ws => ws.emit('open'));
    await until(() => link.state().state === 'ready');
    say(sockets[1], { type: 'complete', id: 'same', body: { messages: [{ role: 'user', content: 'hi' }] } });
    say(sockets[0], { type: 'complete', id: 'same', body: { messages: [{ role: 'user', content: 'hi' }] } });
    await until(() => link.answering() && engine.running !== null);
    sockets[0].close();
    release();
    await until(() => sockets[1].sent.some(message => message.type === 'done'));
    assert.ok(sockets[1].sent.some(message => message.type === 'done' && message.id === 'same'));
    assert.ok(!sockets[0].sent.some(message => message.type === 'done'));
  } finally { link.stop(); server.close(); }
});

test('a desktop lists the servers it is a node of and leaves one without opening it', async () => {
  const { link, sockets, saved, window, say } = nodeLink();
  try {
    window.origin = '';
    link.resume({ 'https://one.test': 'node-one', 'https://two.test': 'node-two' });
    sockets.forEach(ws => ws.emit('open'));
    await until(() => link.nodes()[0].models.length);
    assert.deepEqual(link.nodes().map(node => [node.origin, node.state, node.answers]),
      [['https://one.test', 'connected', 0], ['https://two.test', 'connected', 0]]);
    const leaving = link.leaveNode('https://one.test');
    assert.equal(sockets[0].sent.at(-1).type, 'unregister');
    say(sockets[0], { type: 'complete', id: 'late', body: { messages: [] } });
    assert.ok(!link.answering(), 'nothing is answered for a server that was left');
    say(sockets[0], { type: 'unregistered' });
    assert.equal(await leaving, true);
    assert.equal(saved['https://one.test'], null);
    assert.equal(sockets[0].readyState, 3);
    assert.deepEqual(link.nodes().map(node => node.origin), ['https://two.test']);
    assert.equal(sockets[1].readyState, 1, 'the other server is untouched');
    await assert.rejects(link.leaveNode('https://one.test'), /not a node/);
  } finally { link.stop(); }
});

test('a server that cannot be reached is left at once and told when it returns, after a restart too', async () => {
  const { link, sockets, saved } = nodeLink();
  link.resume({ 'https://one.test': 'node-one' });
  sockets[0].emit('open');
  sockets[0].close();
  const answer = link.leaveNode('https://one.test');
  assert.equal(link.nodes()[0].state, 'leaving');
  assert.ok(!link.serving());
  assert.equal(await answer, false);
  const kept = saved['https://one.test'];
  assert.equal(kept.token, 'node-one');
  link.stop();
  const next = nodeLink();
  try {
    next.link.resume({ 'https://one.test': kept });
    next.sockets[0].emit('open');
    assert.deepEqual(next.sockets[0].sent.map(message => message.type), ['unregister'], 'no model is offered');
    next.say(next.sockets[0], { type: 'unregistered' });
    assert.equal(next.saved['https://one.test'], null);
    assert.deepEqual(next.link.nodes(), []);
    next.link.resume({ 'https://old.test': { token: 'x', leaving: Date.now() - 8 * 86400_000 } });
    assert.equal(next.sockets.length, 1, 'given up after a week');
  } finally { next.link.stop(); }
});
