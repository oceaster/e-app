'use strict';
// Health and diagnostics, the desktop half (desktop/diagnostics.cjs): scrubbed, grouped, kept in a
// file until it can be sent, and sent only while the person's setting is on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Diagnostics, framesOf } = require('../desktop/diagnostics.cjs');

const facts = { version: '1.5.17', os: 'win32 10.0.26100', arch: 'x64', gpu: '' };
function make(options = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'diag-')), 'diagnostics.json');
  const sent = [];
  const diagnostics = new Diagnostics({ file, facts, allowed: async () => true,
    send: async reports => { sent.push(reports); return true; }, ...options });
  return { diagnostics, sent, file };
}

test('a repeated problem is one report with a count, and details are scrubbed', async () => {
  const { diagnostics, sent } = make();
  for (let i = 0; i < 3; i++) diagnostics.capture('crash', 'RendererGone', 'oom for ada@example.com at 192.0.2.4');
  await diagnostics.flush();
  assert.equal(sent.length, 1);
  const [report] = sent[0];
  assert.equal(report.context.occurrences, '3');
  assert.equal(report.message, 'oom for <email> at <ip>');
  assert.equal(report.version, '1.5.17');
});

test('stack frames lose the home folder of whoever ran the app', () => {
  const frames = framesOf('Error: x\n    at run (C:\\Users\\Ada\\AppData\\e-app\\main.js:1:2)\n    at /home/ada/app.js:3:4');
  assert.deepEqual(frames, ['run (C:\\Users\\~\\AppData\\e-app\\main.js:1:2)', '/home/~/app.js:3:4']);
});

test('reports wait while the setting is unknown, survive a restart, and go once it is known', async () => {
  const first = make({ allowed: async () => null });
  first.diagnostics.capture('failure', 'DexterEngine', 'tier 3 passed over: Error', [], { surface: 'dexter-engine' });
  assert.deepEqual(await first.diagnostics.flush(), { held: 1 });
  const sent = [];
  const again = new Diagnostics({ file: first.file, facts, allowed: async () => true,
    send: async reports => { sent.push(reports); return true; } });
  assert.deepEqual(await again.flush(), { sent: 1 });
  assert.equal(sent[0][0].surface, 'dexter-engine');
  assert.deepEqual(JSON.parse(fs.readFileSync(first.file, 'utf8')), []);
});

test('a person who turned reports off sends nothing and keeps nothing', async () => {
  const { diagnostics, sent, file } = make({ allowed: async () => false });
  diagnostics.capture('crash', 'GPUProcessGone', 'crashed');
  assert.deepEqual(await diagnostics.flush(), { discarded: 1 });
  assert.equal(sent.length, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

test('a failed send keeps the reports for the next try', async () => {
  const { diagnostics, file } = make({ send: async () => false });
  diagnostics.capture('crash', 'RendererGone', 'crashed');
  assert.deepEqual(await diagnostics.flush(), { sent: 0 });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 1);
});
