'use strict';
// A release may ship a rebuilt engine under the same version. The store must count the engine as
// installed only when the install record's hashes are this manifest's, so the new binary replaces
// the old one; a size-only check kept the old file and verifyEngine refused it forever as
// "damaged" (measured 2026-12-10: every Dexter turn on e-app 1.3.2 failed this way).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store } = require('../desktop/local-ai/src/store.cjs');

const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const variant = `${process.platform}-${process.arch}-b0`;
const EXE = process.platform === 'win32' ? 'en.exe' : 'en';

function pack(root, bytes) {
  fs.mkdirSync(path.join(root, variant), { recursive: true });
  fs.writeFileSync(path.join(root, variant, EXE), bytes);
  return {
    engine: { version: 'v1', build: 'abcdef0', family: 'fx', overrides: { loops: 'fx.loops', cache: 'fx.cache' },
      platforms: { [variant]: { files: [{ name: EXE, size: bytes.length, sha256: sha(bytes), bundled: true }] } } },
    models: {},
  };
}

test('a rebuilt engine of the same size and version is reinstalled, not kept', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-install-'));
  try {
    const oldRoot = path.join(dir, 'old'), newRoot = path.join(dir, 'new'), home = path.join(dir, 'home');
    const before = new Store({ dir: home, manifest: pack(oldRoot, Buffer.from('engine-AAAA')), bundledRoot: oldRoot });
    await before.ensureEngine('cpu');
    assert.equal(before.engineInfo('cpu').installed, true);

    const rebuilt = Buffer.from('engine-BBBB'); // same length, different bytes
    const after = new Store({ dir: home, manifest: pack(newRoot, rebuilt), bundledRoot: newRoot });
    assert.equal(after.engineInfo('cpu').installed, false, 'the old install is not this manifest\'s');
    const info = await after.ensureEngine('cpu');
    assert.equal(info.installed, true);
    assert.equal(sha(fs.readFileSync(info.exe)), sha(rebuilt), 'the rebuilt binary replaced the old one');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
