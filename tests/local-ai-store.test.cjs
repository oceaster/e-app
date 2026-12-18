'use strict';
// DOWNLOADS THAT TELL THE TRUTH: resume, atomic install, a hash mismatch as a NAMED STATE, and an
// engine binary that must carry the pinned Dory build. Adapted from the first cut, which had these
// right; the backend names are the product's now (cuda / vulkan / metal / rocm / cpu).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const { downloadVerified } = require('../desktop/local-ai/src/downloader.cjs');
const { Store, validateManifest } = require('../desktop/local-ai/src/store.cjs');
const IDS = require('../desktop/local-ai/src/config.cjs').ids;
const { ENGINE_META } = require('../desktop/local-ai/dev/fixtures.cjs');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lai-store-'));
// The installed engine binary and the manifest keys are OPAQUE IDS (config.ids): a person who opens
// their own application-data folder reads `en`, and our manifest is keyed `model-m1-q2`.
const EXE = process.platform === 'win32' ? IDS.binary.win32 : IDS.binary.unix;
const PREFIX = `${process.platform}-${process.arch}`;
const packKey = (backend) => `${PREFIX}-${IDS.backend[backend]}`;
const modelKey = (quant) => `${IDS.model}-${quant}`;

test('DeepSeek manifests describe complete ordered split sets and a shared vision projector', () => {
  const catalog = require('../desktop/local-ai/deepseek41-models.json');
  assert.equal(Object.keys(catalog.models).length, 5);
  assert.match(catalog.vision.sha256, /^[a-f0-9]{64}$/);
  assert.equal(catalog.vision.sharedWith.length, Object.keys(catalog.models).length);
  for (const model of Object.values(catalog.models)) {
    assert.equal(model.shards.reduce((sum, file) => sum + file.size, 0), model.size);
    for (const [index, file] of model.shards.entries()) {
      const split = /-(\d+)-of-(\d+)\.gguf$/.exec(file.name);
      assert.equal(Number(split[1]), index + 1);
      assert.equal(Number(split[2]), model.shards.length);
      assert.match(file.sha256, /^[a-f0-9]{64}$/);
      assert.ok(file.url.includes(`/resolve/${catalog.revision}/`));
    }
  }
});

/** Range-capable file server. `cutFirst`: the first full response is cut off after N bytes. */
function serve(files, { cutFirst } = {}) {
  const seen = [];
  let cut = !!cutFirst;
  const srv = http.createServer((req, res) => {
    const buf = files[req.url.slice(1)];
    if (!buf) { res.writeHead(404); return res.end(); }
    seen.push(req.headers.range || null);
    const match = /bytes=(\d+)-/.exec(req.headers.range || '');
    const start = match ? Number(match[1]) : 0;
    res.writeHead(match ? 206 : 200, { 'Content-Length': buf.length - start,
      ...(match ? { 'Content-Range': `bytes ${start}-${buf.length - 1}/${buf.length}` } : {}) });
    if (cut && !match) { cut = false; res.write(buf.subarray(0, cutFirst)); return setTimeout(() => res.destroy(), 30); }
    return res.end(buf.subarray(start));
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, seen, base: `http://127.0.0.1:${srv.address().port}` })));
}

const file = (name, buf, base) => ({ name, url: `${base}/${name}`, sha256: sha(buf), size: buf.length });
const manifestFor = (files, extra = {}, backend = 'cuda') => ({
  engine: { version: '1.0.0', build: '43e865ec059a', family: ENGINE_META.family, overrides: { ...ENGINE_META.overrides }, platforms: { [packKey(backend)]: { files } } },
  models: {},
  ...extra,
});

test('resume: an interrupted download continues with a Range request and verifies', async () => {
  const data = crypto.randomBytes(300000);
  const { srv, seen, base } = await serve({ m: data }, { cutFirst: 100000 });
  const dest = path.join(tmp(), 'm.gguf');
  try {
    await assert.rejects(downloadVerified({ url: `${base}/m`, dest, sha256: sha(data), size: data.length, allowInsecure: true }));
    assert.ok(fs.statSync(`${dest}.part`).size > 0 && !fs.existsSync(dest), 'a partial must stay a .part file, never at dest');
    await downloadVerified({ url: `${base}/m`, dest, sha256: sha(data), size: data.length, allowInsecure: true });
    assert.ok(seen.some((r) => r && /^bytes=\d+-$/.test(r)), `no Range request: ${seen}`);
    assert.strictEqual(sha(fs.readFileSync(dest)), sha(data));
    assert.ok(!fs.existsSync(`${dest}.part`));
  } finally { srv.close(); }
});

test('a hash mismatch is a NAMED STATE: nothing at dest, partial removed, nothing ran', async () => {
  const data = crypto.randomBytes(5000);
  const { srv, base } = await serve({ m: data });
  const dest = path.join(tmp(), 'm.gguf');
  try {
    await assert.rejects(downloadVerified({ url: `${base}/m`, dest, sha256: sha(Buffer.from('other')), size: data.length, allowInsecure: true }), /E_VERIFY/);
    assert.ok(!fs.existsSync(dest) && !fs.existsSync(`${dest}.part`));
  } finally { srv.close(); }
});

test('https only, unless the caller explicitly allows a local http source', async () => {
  await assert.rejects(downloadVerified({ url: 'http://example.com/x', dest: path.join(tmp(), 'x'), sha256: 'a'.repeat(64), size: 1 }), /E_INSECURE/);
});

/**
 * THE TWO FIELDS THAT CARRY THE ENGINE'S METADATA, and the refusals that make them mandatory. A launch
 * with an empty --override-kv would silently run a different model configuration, so a manifest that
 * omits them is refused BY NAME — never defaulted.
 */
test('the manifest must carry engine.family and engine.overrides, refused by name when absent', () => {
  const good = file(EXE, Buffer.from('x'), 'https://h');
  const withEngine = (patch) => ({ ...manifestFor([good]), engine: { ...manifestFor([good]).engine, ...patch } });
  assert.ok(validateManifest(manifestFor([good])));
  assert.throws(() => validateManifest(withEngine({ family: '' })), /E_MANIFEST: engine\.family/);
  assert.throws(() => validateManifest(withEngine({ family: undefined })), /E_MANIFEST: engine\.family/);
  assert.throws(() => validateManifest(withEngine({ overrides: {} })), /E_MANIFEST: engine\.overrides\.loops/);
  assert.throws(() => validateManifest(withEngine({ overrides: { loops: ENGINE_META.overrides.loops } })), /E_MANIFEST: engine\.overrides\.cache/);
  // An override key that belongs to another family is a mismatch, not a launch.
  assert.throws(() => validateManifest(withEngine({ overrides: { loops: 'other.loops', cache: 'other.cache' } })),
    /E_MANIFEST: engine\.overrides\.loops must belong to engine\.family/);
  // And the validated pair is what a launch gets.
  const store = new Store({ dir: tmp(), manifest: manifestFor([good]) });
  assert.deepStrictEqual(store.launchData(), { family: ENGINE_META.family, overrides: ENGINE_META.overrides });
});

test('manifest validation: path traversal, a missing build family and a bad hash are all refused', () => {
  const good = file(EXE, Buffer.from('x'), 'https://h');
  assert.ok(validateManifest(manifestFor([good])));
  assert.throws(() => validateManifest(manifestFor([good, { ...good, name: '../evil' }])), /unsafe/);
  assert.throws(() => validateManifest({ ...manifestFor([good]), engine: { ...manifestFor([good]).engine, family: '' } }), /E_MANIFEST/);
  assert.throws(() => validateManifest(manifestFor([{ ...good, sha256: 'zz' }])), /sha256|E_MANIFEST/);
});

test('the engine pack a BACKEND needs is named per backend, and a CPU plan may reuse a GPU pack', () => {
  const exe = file(EXE, Buffer.from('x'), 'https://h');
  const store = new Store({
    dir: tmp(),
    manifest: {
      engine: {
        version: '1.0.0', build: '43e865ec059a', family: ENGINE_META.family, overrides: { ...ENGINE_META.overrides },
        platforms: { [packKey('vulkan')]: { files: [exe] } },
      },
      models: {},
    },
  });
  assert.strictEqual(store.variant('vulkan'), packKey('vulkan'));
  assert.strictEqual(store.variant('cpu'), packKey('vulkan'), 'the CPU floor runs the same binary with the devices hidden');
  assert.throws(() => store.variant('cuda'), /E_PACK: no engine files for/);
  // Nothing in a pack key names a backend: it is an id.
  assert.match(store.variant('vulkan'), new RegExp(`-${IDS.backend.vulkan}$`));
  assert.ok(!/cuda|vulkan|metal|rocm/.test(store.variant('vulkan')), 'a backend name reached a folder name');
});

test('engine pack installs atomically; a tampered binary is refused; the wrong commit is refused', async () => {
  const exe = Buffer.from('#!/usr/bin/env node\nprocess.stderr.write("version: 1 (43e865e)\\n")\n');
  const lib = crypto.randomBytes(2000);
  const { srv, base } = await serve({ [EXE]: exe, 'libggml.so': lib });
  const dir = tmp();
  try {
    const manifest = manifestFor([file(EXE, exe, base), file('libggml.so', lib, base)]);
    const store = new Store({ dir, manifest, allowInsecureHttp: true });
    const info = await store.ensureEngine('cuda');
    assert.ok(info.installed && !fs.existsSync(`${info.dir}.tmp`), 'installation is atomic: .tmp then rename');
    if (process.platform !== 'win32') {
      await store.verifyEngine('cuda'); // hash ok + --version reports the pinned commit
      const wrong = new Store({ dir, manifest: { ...manifest, engine: { ...manifest.engine, build: 'deadbeefcafe' } }, allowInsecureHttp: true });
      await assert.rejects(wrong.ensureEngine('cuda').then(() => wrong.verifyEngine('cuda')), /E_ENGINE_BUILD|E_NOT_INSTALLED/);
      fs.writeFileSync(info.exe, Buffer.alloc(exe.length, 65)); // same size, different bytes
      await assert.rejects(store.verifyEngine('cuda'), /E_ENGINE_HASH/);
    }
  } finally { srv.close(); }
});

test('a model install writes its marker; inventory maps opaque manifest ids back to settings', async () => {
  const model = crypto.randomBytes(40000);
  const exe = Buffer.from('x');
  const { srv, base } = await serve({ 'm1-q2.bin': model, [EXE]: exe });
  try {
    const store = new Store({
      dir: tmp(),
      manifest: manifestFor([file(EXE, exe, base)], { models: { [modelKey('q2')]: file('m1-q2.bin', model, base) } }),
      allowInsecureHttp: true,
    });
    assert.strictEqual(store.inventory().q2.installed, false);
    assert.strictEqual(store.inventory().q2.bytes, model.length);
    assert.ok(!/\.gguf$/.test(store.inventory().q2.name), 'a model file must not carry a format-name extension');
    const installed = await store.ensureModel('q2');
    assert.ok(store.inventory().q2.installed && fs.existsSync(installed));
    assert.ok(fs.existsSync(`${installed}.ok`), 'the marker is what makes an install trusted');
  } finally { srv.close(); }
});

test('installing a new checkpoint preserves the prior version until verification succeeds', async () => {
  const old = Buffer.from('old checkpoint');
  const replacement = Buffer.from('new checkpoint');
  const files = { 'm1-q4.bin': old, 'm1-q4-new.gguf': Buffer.alloc(replacement.length), [EXE]: old };
  const { srv, base } = await serve(files);
  const dir = tmp();
  const makeStore = model => new Store({ dir, allowInsecureHttp: true,
    manifest: manifestFor([file(EXE, old, base)], { models: { [modelKey('q4')]: model } }) });
  try {
    const previous = makeStore(file('m1-q4.bin', old, base));
    const oldPath = await previous.ensureModel('q4');
    const adopted = makeStore({ ...file('m1-q4-adopted.gguf', old, base), legacyName: 'm1-q4.bin' });
    assert.equal(adopted.modelInstalled('q4'), true);
    assert.equal(fs.readFileSync(adopted.modelPath('q4'), 'utf8'), old.toString());
    const next = makeStore(file('m1-q4-new.gguf', replacement, base));
    await assert.rejects(next.ensureModel('q4'), /E_VERIFY/);
    assert.equal(fs.readFileSync(oldPath, 'utf8'), old.toString());
    files['m1-q4-new.gguf'] = replacement;
    await next.ensureModel('q4');
    assert.equal(next.modelInstalled('q4'), true);
    assert.equal(fs.existsSync(oldPath), false);
    assert.equal(fs.existsSync(adopted.modelPath('q4')), false);
  } finally { srv.close(); }
});

test('a stale download owner is reclaimed without discarding the model data', async () => {
  const model = Buffer.from('checkpoint');
  const { srv, base } = await serve({ 'm1-q4.bin': model, [EXE]: model });
  const dir = tmp();
  const lock = path.join(dir, 'm', '.m1.download');
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, '2147483647-dead'), '');
  try {
    const store = new Store({ dir, allowInsecureHttp: true,
      manifest: manifestFor([file(EXE, model, base)], { models: { [modelKey('q4')]: file('m1-q4.bin', model, base) } }) });
    await store.ensureModel('q4');
    assert.equal(store.modelInstalled('q4'), true);
    assert.equal(fs.existsSync(lock), false);
  } finally { srv.close(); }
});

test('an obsolete checkpoint can be replaced without room for two complete copies', async t => {
  const old = Buffer.from('old checkpoint');
  const replacement = Buffer.from('new checkpoint');
  const files = { 'm1-q4-old.gguf': old, 'm1-q4-new.gguf': Buffer.alloc(replacement.length), [EXE]: old };
  const { srv, base } = await serve(files);
  const dir = tmp();
  const makeStore = model => new Store({ dir, allowInsecureHttp: true,
    manifest: manifestFor([file(EXE, old, base)], { models: { [modelKey('q4')]: model } }) });
  try {
    const oldPath = await makeStore(file('m1-q4-old.gguf', old, base)).ensureModel('q4');
    const next = makeStore(file('m1-q4-new.gguf', replacement, base));
    t.mock.method(fs, 'statfsSync', () => ({ bsize: 1, bavail: 10 * 1024 ** 3 + (fs.existsSync(oldPath) ? 4 : 100) }));
    const info = next.modelDownloadInfo('q4');
    assert.equal(info.fits, true);
    assert.equal(info.reclaimable, old.length);
    await assert.rejects(next.ensureModel('q4'), /E_VERIFY/);
    assert.equal(fs.existsSync(oldPath), false);
    assert.equal(next.modelWasDownloaded(), true, 'the enabled replacement remains pending after a failure');
    files['m1-q4-new.gguf'] = replacement;
    await next.ensureModel('q4');
    assert.equal(next.modelInstalled('q4'), true);
    await next.removeModel('q4');
    assert.equal(next.modelWasDownloaded(), false);
  } finally { srv.close(); }
});

test('a split model is available only after every shard verifies', async () => {
  const first = 'fixture-00001-of-00002.gguf';
  const second = 'fixture-00002-of-00002.gguf';
  const head = Buffer.from('first shard');
  const tail = Buffer.from('second shard');
  const files = { [first]: head, [second]: Buffer.alloc(tail.length), [EXE]: head };
  const { srv, base, seen } = await serve(files);
  try {
    const model = { ...file(first, head, base), companions: [file(second, tail, base)] };
    const store = new Store({
      dir: tmp(),
      manifest: manifestFor([file(EXE, head, base)], { models: { [modelKey('q2')]: model } }),
      allowInsecureHttp: true,
    });
    const modelPath = store.modelPath('q2');
    assert.strictEqual(store.inventory().q2.bytes, head.length + tail.length);
    await assert.rejects(store.ensureModel('q2'), /E_VERIFY/);
    assert.ok(fs.existsSync(`${modelPath}.ok`));
    assert.strictEqual(store.modelInstalled('q2'), false);
    files[second] = tail;
    assert.strictEqual(await store.ensureModel('q2'), modelPath);
    assert.strictEqual(store.modelInstalled('q2'), true);
    assert.strictEqual(seen.length, 3, 'retry downloads only the unverified shard');
    const models = path.dirname(modelPath);
    fs.writeFileSync(path.join(models, 'other.bin'), 'another model');
    fs.writeFileSync(`${modelPath}.part`, 'partial');
    await store.ensureEngine('cuda');
    await store.removeModel('q2');
    assert.deepStrictEqual(fs.readdirSync(models), ['other.bin'], 'every shard, marker and partial goes; other models stay');
    assert.strictEqual(store.engineInfo('cuda').installed, true, 'the shared engine pack stays');
    assert.strictEqual(store.modelInstalled('q2'), false);
  } finally { srv.close(); }
});
