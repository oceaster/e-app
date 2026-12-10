'use strict';
// Dexter's device link against the server's protocol (e-server core/dexter_devices.py): it reports
// the model's state, answers `complete` with the engine's own SSE payloads, and honours `cancel`.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createDexterLink, promptMessages } = require('../desktop/dexter.cjs');

function fakeSocket() {
  const listeners = {};
  const sent = [];
  const ws = {
    readyState: 1, sent,
    send: value => sent.push(JSON.parse(value)),
    close: () => { ws.readyState = 3; (listeners.close || []).forEach(f => f()); },
    addEventListener: (kind, f) => { (listeners[kind] ||= []).push(f); },
    emit: (kind, value) => (listeners[kind] || []).forEach(f => f(value)),
  };
  return ws;
}

async function localEngine(lines) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(lines.map(line => 'data: ' + line + '\n\n').join(''));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, seen, baseUrl: 'http://127.0.0.1:' + server.address().port };
}

function engineWith({ installed, baseUrl }) {
  const engine = {
    capabilities: async () => ({ tiers: [{ tier: 1, available: true, download: { state: 'ready' } }] }),
    modelDownloadBytes: async () => (installed ? 0 : 1000),
    endpoint: () => (baseUrl ? { baseUrl, apiKey: 'local' } : null),
    start: async () => {},
    stop: async () => { engine.stopped = (engine.stopped || 0) + 1; },
    status: () => ({ contextTokens: 8192 }),
  };
  return engine;
}

const until = async check => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise(r => setTimeout(r, 10)); };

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
    ws.emit('message', { data: JSON.stringify({ type: 'complete', id: 'r1', body: {
      messages: [{ role: 'system', content: 'You are Dexter.' }, { role: 'user', content: 'Hello' }], tools: [{}] } }) });
    await until(() => ws.sent.some(m => m.type === 'done'));
    assert.deepStrictEqual(ws.sent.filter(m => m.id === 'r1'), [{ type: 'chunk', id: 'r1', data: delta }, { type: 'done', id: 'r1' }]);
    assert.deepStrictEqual(engine.seen[0].messages, [{ role: 'system', content: 'You are Dexter.' }, { role: 'user', content: 'Hello' }]);
    assert.equal(engine.seen[0].tools, undefined, 'Dexter is chat only');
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
  link.stop();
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
