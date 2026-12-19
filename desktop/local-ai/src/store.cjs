'use strict';
/**
 * Engine packs + models live in userData, never in the app bundle (the updater refuses >200 MB).
 * Everything is described by a manifest
 *   {engine:{version,build,family,overrides:{loops,cache},platforms},models}
 * — and `family`/`overrides` are how the engine's own metadata reaches a launch WITHOUT this bundle
 * ever containing it: they are downloaded with the manifest and passed through as data.
 * Files are individually sha256-pinned, so no archive extraction is needed.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('events');
const { downloadVerified, hashFile } = require('./downloader.cjs');

const DEFAULT_IDS = require('./config.cjs').ids;
const SAFE_NAME = /^[A-Za-z0-9][\w.\-]*$/;
/** The build family the pinned engine must declare and carry (internal: never printed to a person). */
// Tokens the manifest must supply for the engine's own metadata. Nothing here names a family.
const SAFE_TOKEN = /^[A-Za-z0-9_][\w.\-]{0,63}$/;
const isWin = process.platform === 'win32';
// The installed engine binary's own name is an ID (see config.ids.binary): a person browsing their
// own application-data folder reads `en`, not the engine's name.
const IDS = DEFAULT_IDS;
const EXE = isWin ? IDS.binary.win32 : IDS.binary.unix;
const engineInstalls = new Map();
const modelInstalls = new Map();

function validateManifest(m, { allowInsecure = false, bundledRoot } = {}) {
  const bad = (x) => { throw new Error(`E_MANIFEST: ${x}`); };
  const file = (f, where, platformPack = false) => {
    if (!f || !SAFE_NAME.test(f.name || '')) bad(`${where}: unsafe file name`);
    if (f.legacyName !== undefined && !SAFE_NAME.test(f.legacyName)) bad(`${where}: unsafe legacy file name`);
    if (!/^[0-9a-f]{64}$/i.test(f.sha256 || '')) bad(`${where}: sha256`);
    if (!Number.isInteger(f.size) || f.size <= 0) bad(`${where}: size`);
    if (f.bundled === true && platformPack && bundledRoot) return;
    let u; try { u = new URL(f.url); } catch { bad(`${where}: url`); }
    if (u.protocol !== 'https:' && !(allowInsecure && u.protocol === 'http:')) bad(`${where}: url must be https`);
  };
  if (!m || !m.engine) bad('engine');
  const e = m.engine;
  if (!/^[\w.\-]+$/.test(e.version || '')) bad('engine.version');
  if (!/^[0-9a-f]{7,40}$/i.test(e.build || '')) bad('engine.build id');
  // THE TWO FIELDS THAT CARRY THE ENGINE'S METADATA, refused BY NAME when absent: a launch must never
  // fall back to a hard-coded family or an empty override.
  //   engine.family               — the build family this pack belongs to
  //   engine.overrides.loops      — the metadata key for the model's loop count
  //   engine.overrides.cache      — the metadata key for its per-loop KV layout
  if (!SAFE_TOKEN.test(e.family || '')) bad('engine.family');
  const overrides = e.overrides || {};
  if (!['qwen35', 'qwen4exp', 'deepseek41'].includes(e.family) || e.overrides !== null) {
    for (const field of ['loops', 'cache']) {
      if (!SAFE_TOKEN.test(overrides[field] || '')) bad(`engine.overrides.${field}`);
      if (overrides[field].slice(0, e.family.length + 1) !== `${e.family}.`) bad(`engine.overrides.${field} must belong to engine.family`);
    }
  }
  for (const [k, pack] of Object.entries(e.platforms || {})) {
    if (!SAFE_NAME.test(k)) bad('unsafe platform key');
    if (!Array.isArray(pack.files) || !pack.files.some((f) => f.name === EXE)) bad(`platform ${k}: no engine binary`);
    pack.files.forEach((f) => file(f, `platform ${k}`, true));
  }
  for (const [q, f] of Object.entries(m.models || {})) {
    file(f, `model ${q}`);
    if (f.companions !== undefined && !Array.isArray(f.companions)) bad(`model ${q}: companions`);
    for (const companion of f.companions || []) file(companion, `model ${q} companion`);
    if (new Set([f, ...(f.companions || [])].map(shard => shard.name)).size !== 1 + (f.companions || []).length) {
      bad(`model ${q}: repeated shard`);
    }
    if (f.vision !== undefined) {
      file(f.vision, `model ${q} vision`);
      if (f.vision.sharedWith !== undefined && (!Array.isArray(f.vision.sharedWith) || f.vision.sharedWith.some(id => !SAFE_NAME.test(id)))) bad(`model ${q}: shared vision IDs`);
    }
  }
  return m;
}

class Store extends EventEmitter {
  /** @param {{dir:string, manifest:object, allowInsecureHttp?:boolean, bundledRoot?:string}} o */
  constructor({ dir, manifest, allowInsecureHttp = false, ids = IDS, bundledRoot }) {
    super();
    this.dir = dir;
    this.allowInsecure = allowInsecureHttp;
    this.ids = ids;
    this.bundledRoot = bundledRoot;
    this.manifest = validateManifest(manifest, { allowInsecure: allowInsecureHttp, bundledRoot });
    for (const model of Object.values(this.manifest.models)) {
      for (const shard of [model, ...(model.companions || []), ...(model.vision ? [model.vision] : [])]) this.adoptLegacyShard(shard);
    }
  }

  /** The manifest key for one weight build. */
  modelKey(quant) {
    return `${this.ids.model}-${quant}`;
  }

  /**
   * The engine pack a backend needs: `<platform>-<arch>-<backend>` for cuda/vulkan/metal/rocm, or
   * `-cpu` for the floor. A CPU plan may run any GPU pack with the devices hidden (it is the same
   * binary), so the CPU variant falls back to whichever pack this platform publishes.
   */
  variant(backend) {
    const prefix = `${process.platform}-${process.arch}`;
    const platforms = this.manifest.engine.platforms || {};
    const code = (this.ids.backend || {})[backend] || backend;
    const want = `${prefix}-${code}`;
    if (platforms[want]) return want;
    if (backend === 'cpu') {
      const any = Object.values(this.ids.backend || {}).find((code) => platforms[`${prefix}-${code}`]);
      if (any) return `${prefix}-${any}`;
    }
    throw new Error(`E_PACK: no engine files for ${want}`);
  }

  engineInfo(backend) {
    const variant = this.variant(backend);
    const pack = this.manifest.engine.platforms[variant];
    const dir = path.join(this.dir, 'e', this.manifest.engine.version, variant);
    const exeFile = pack.files.find((f) => f.name === EXE) || pack.files.find((f) => f.name.startsWith(this.ids.binary.unix));
    // INSTALLED MEANS THIS MANIFEST'S FILES, not files of the same size: a release can ship a rebuilt
    // engine under the same version, and a size-only check kept the old binary forever while
    // verifyEngine refused it as damaged (measured 2026-12-10 on e-app 1.3.2). The install record
    // carries each file's hash, so a pack whose hashes moved is reinstalled instead.
    let record = null;
    try { record = JSON.parse(fs.readFileSync(path.join(dir, '.installed.json'), 'utf8')); } catch { record = null; }
    const recorded = new Map((record?.files || []).map((f) => [f.name, String(f.sha256 || '').toLowerCase()]));
    const installed = !!record && pack.files.every((f) => {
      try { return fs.statSync(path.join(dir, f.name)).size === f.size && recorded.get(f.name) === f.sha256.toLowerCase(); } catch { return false; }
    });
    return { variant, dir, pack, exe: path.join(dir, exeFile.name), exeFile, installed, bytes: pack.files.reduce((a, f) => a + f.size, 0) };
  }

  async ensureEngine(backend, { signal } = {}) {
    const info = this.engineInfo(backend);
    if (info.installed) return info;
    if (engineInstalls.has(info.dir)) {
      const installed = await engineInstalls.get(info.dir);
      signal?.throwIfAborted();
      return installed;
    }
    const install = this.installEngine(info, backend, signal);
    engineInstalls.set(info.dir, install);
    try { return await install; } finally { engineInstalls.delete(info.dir); }
  }

  async installEngine(info, backend, signal) {
    const tmp = `${info.dir}.tmp`;
    fs.mkdirSync(tmp, { recursive: true });
    let base = 0;
    for (const f of info.pack.files) {
      const dest = path.join(tmp, f.name);
      if (f.bundled && this.bundledRoot) {
        signal?.throwIfAborted();
        const data = await fs.promises.readFile(path.join(this.bundledRoot, info.variant, f.name));
        await fs.promises.writeFile(dest, data);
        if ((await hashFile(dest)) !== f.sha256.toLowerCase()) throw Error('E_ENGINE_HASH: the packaged runtime does not match its manifest');
      } else {
        await downloadVerified({ url: f.url, dest, sha256: f.sha256, size: f.size, allowInsecure: this.allowInsecure, signal,
          onProgress: (p) => this.emit('progress', { kind: 'engine', name: f.name, received: base + p.received, total: info.bytes }) });
      }
      base += f.size;
      if (!isWin && (f.exec || f.name === EXE)) fs.chmodSync(path.join(tmp, f.name), 0o755);
    }
    fs.writeFileSync(path.join(tmp, '.installed.json'), JSON.stringify({ version: this.manifest.engine.version, files: info.pack.files.map(({ name, size, sha256 }) => ({ name, size, sha256 })) }));
    fs.rmSync(info.dir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(info.dir), { recursive: true });
    // Atomic install. On Windows a virus scanner holds a just-written .exe for a moment and the rename
    // answers EPERM/EACCES/EBUSY (seen in CI); retry for up to ~10 s, as graceful-fs does, then fail.
    for (let wait = 50; ; wait *= 2) {
      try { fs.renameSync(tmp, info.dir); break; } catch (error) {
        if (!isWin || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || wait > 5000) throw error;
        await new Promise(resolve => setTimeout(resolve, wait));
      }
    }
    return this.engineInfo(backend);
  }

  /** Refuse a binary whose hash does not match the manifest, and one that is not the pinned build. */
  async verifyEngine(backend) {
    const info = this.engineInfo(backend);
    if (!info.installed) throw new Error('E_NOT_INSTALLED: the local engine is not installed');
    const got = await hashFile(info.exe);
    if (got !== info.exeFile.sha256.toLowerCase()) throw new Error('E_ENGINE_HASH: the installed engine does not match its manifest entry');
    await this.probeVersion(info.exe);
    return info;
  }

  /** The engine prints "version: N (<build id>)". It must contain the manifest's pinned build id. */
  probeVersion(exe) {
    const want = this.manifest.engine.build.slice(0, 7).toLowerCase();
    return new Promise((resolve, reject) => {
      execFile(exe, ['--version'], { cwd: path.dirname(exe), timeout: 15000, windowsHide: true }, (err, stdout, stderr) => {
        const out = `${stdout || ''}${stderr || ''}`.toLowerCase();
        if (out.includes(want)) return resolve(out.trim());
        return reject(new Error(`E_ENGINE_BUILD: the installed engine is not the pinned build (expected ${want})`));
      });
    });
  }

  /**
   * What a launch needs from the manifest, already validated: the build family and the two metadata
   * keys. This is the ONLY way they reach the engine, so the bundle never carries them itself.
   */
  launchData() {
    const engine = this.manifest.engine;
    return { family: engine.family, overrides: engine.overrides };
  }

  modelPath(quant) {
    const model = this.manifest.models[this.modelKey(quant)];
    if (!model) throw new Error('E_MODEL: this build has no model for that setting');
    return path.join(this.dir, 'm', model.name);
  }

  modelInstalled(quant) {
    const f = this.manifest.models[this.modelKey(quant)];
    return Boolean(f && [f, ...(f.companions || [])].every(shard => this.modelShardInstalled(shard)));
  }

  modelWasDownloaded() {
    const prefix = `${this.ids.model}-`;
    if (fs.existsSync(path.join(this.dir, 'm', `.${this.ids.model}.wanted`))) return true;
    try {
      return fs.readdirSync(path.join(this.dir, 'm')).some(name => name.startsWith(prefix) && name.endsWith('.ok'));
    } catch { return false; }
  }

  modelDownloadInfo(quant) {
    const model = this.manifest.models[this.modelKey(quant)];
    if (!model) throw Error('E_MODEL: the local model is unavailable');
    const dir = path.join(this.dir, 'm');
    fs.mkdirSync(dir, { recursive: true });
    const remaining = [model, ...(model.companions || [])].reduce((n, shard) => n + shard.size - this.modelShardProgress(shard), 0);
    const disk = fs.statfsSync(dir);
    const available = disk.bavail * disk.bsize - 10 * 1024 ** 3;
    const obsolete = this.obsoleteModelFiles(quant);
    const groups = new Map();
    for (const file of obsolete) {
      const key = `${file.stat.dev}:${file.stat.ino || file.path}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(file);
    }
    const reclaimable = [...groups.values()].reduce((sum, group) =>
      sum + (group.length === group[0].stat.nlink ? group[0].stat.size : 0), 0);
    return { remaining, available, reclaimable, fits: remaining === 0 || remaining <= available + reclaimable };
  }

  modelShardProgress(shard) {
    if (this.modelShardInstalled(shard)) return shard.size;
    try {
      const partial = fs.statSync(path.join(this.dir, 'm', `${shard.name}.part`)).size;
      return partial <= shard.size ? partial : 0;
    } catch { return 0; }
  }

  obsoleteModelFiles(quant) {
    const model = this.manifest.models[this.modelKey(quant)];
    if (!model) return [];
    const keep = new Set(Object.values(this.manifest.models).flatMap(row =>
      [row, ...(row.companions || []), ...(row.vision ? [row.vision] : [])].map(file => file.name)));
    const dir = path.join(this.dir, 'm');
    const prefix = `${this.ids.model}-`;
    const obsolete = [];
    for (const name of fs.readdirSync(dir)) {
      if (!name.startsWith(prefix) || !name.endsWith('.ok')) continue;
      const file = name.slice(0, -3);
      if (!SAFE_NAME.test(file) || keep.has(file)) continue;
      const filename = path.join(dir, file);
      try {
        const stat = fs.statSync(filename);
        const marker = JSON.parse(fs.readFileSync(`${filename}.ok`, 'utf8'));
        if (stat.size === marker.size && stat.mtimeMs === marker.mtimeMs && /^[0-9a-f]{64}$/i.test(marker.sha256)) obsolete.push({ path: filename, stat });
      } catch { /* a missing or invalid marker does not identify a reclaimable weight file */ }
    }
    return obsolete;
  }

  /** Retain the previous checkpoint until its replacement verifies, if disk capacity permits. */
  async reclaimObsoleteModelFiles(quant, { necessary = false } = {}) {
    if (!necessary && !this.modelInstalled(quant)) return;
    for (const file of this.obsoleteModelFiles(quant)) {
      try {
        await fs.promises.rm(file.path, { force: true });
        await fs.promises.rm(`${file.path}.ok`, { force: true });
      } catch { /* an open old model may still be held on Windows; retry on next install */ }
    }
  }

  modelShardInstalled(shard) {
    const p = path.join(this.dir, 'm', shard.name);
    try {
      const st = fs.statSync(p);
      const mark = JSON.parse(fs.readFileSync(`${p}.ok`, 'utf8'));
      return st.size === shard.size && mark.size === shard.size
        && mark.mtimeMs === st.mtimeMs && mark.sha256 === shard.sha256.toLowerCase();
    } catch { return false; }
  }

  adoptLegacyShard(shard) {
    if (!shard.legacyName || shard.legacyName === shard.name || this.modelShardInstalled(shard)) return;
    const legacy = { ...shard, name: shard.legacyName };
    if (!this.modelShardInstalled(legacy)) return;
    const oldPath = path.join(this.dir, 'm', legacy.name);
    const newPath = path.join(this.dir, 'm', shard.name);
    try {
      fs.linkSync(oldPath, newPath);
      fs.copyFileSync(`${oldPath}.ok`, `${newPath}.ok`, fs.constants.COPYFILE_EXCL);
    } catch { /* an existing target or unsupported filesystem will use the normal download path */ }
  }

  async ensureModel(quant, { signal } = {}) {
    const key = this.modelPath(quant);
    if (modelInstalls.has(key)) {
      const installed = await modelInstalls.get(key);
      signal?.throwIfAborted();
      return installed;
    }
    const install = this.installModel(quant, signal);
    modelInstalls.set(key, install);
    try { return await install; } finally { modelInstalls.delete(key); }
  }

  async installModel(quant, signal) {
    const release = await this.acquireModelLock(quant, signal);
    try { return await this.installModelFiles(quant, signal); } finally { await release(); }
  }

  async acquireModelLock(quant, signal) {
    if (!this.manifest.models[this.modelKey(quant)]) throw Error('E_MODEL: this build has no model for that setting');
    const directory = path.join(this.dir, 'm');
    await fs.promises.mkdir(directory, { recursive: true });
    const lock = path.join(directory, `.${this.ids.model}.download`);
    const owner = `${process.pid}-${randomUUID()}`;
    for (;;) {
      signal?.throwIfAborted();
      try {
        await fs.promises.mkdir(lock);
        await fs.promises.writeFile(path.join(lock, owner), '', { flag: 'wx', mode: 0o600 });
        break;
      } catch (error) {
        if (error.code !== 'EEXIST' && error.code !== 'ENOENT') throw error;
        // An interrupted downloader leaves its partials intact. Reclaim only a marker whose
        // process is gone; a competing installer can never remove the new owner's unique name.
        let owners = [];
        try { owners = await fs.promises.readdir(lock); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        for (const name of owners) {
          const pid = Number(/^(\d+)-[a-f0-9-]+$/.exec(name)?.[1]);
          if (!pid) continue;
          try { process.kill(pid, 0); }
          catch (e) { if (e.code === 'ESRCH') await fs.promises.rm(path.join(lock, name), { force: true }); }
        }
        try {
          if (owners.length || Date.now() - (await fs.promises.stat(lock)).mtimeMs > 60000) await fs.promises.rmdir(lock);
        } catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e; }
        const model = this.manifest.models[this.modelKey(quant)];
        const shards = [model, ...(model.companions || [])];
        this.emit('progress', { kind: 'model', name: model.name,
          received: shards.reduce((n, shard) => n + this.modelShardProgress(shard), 0),
          total: shards.reduce((n, shard) => n + shard.size, 0) });
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    return async () => {
      await fs.promises.rm(path.join(lock, owner), { force: true });
      await fs.promises.rmdir(lock).catch(error => { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; });
    };
  }

  async installModelFiles(quant, signal) {
    const f = this.manifest.models[this.modelKey(quant)];
    if (!f) throw new Error('E_MODEL: this build has no model for that setting');
    const p = this.modelPath(quant);
    await fs.promises.writeFile(path.join(this.dir, 'm', `.${this.ids.model}.wanted`), '', { mode: 0o600 });
    if (this.modelInstalled(quant)) {
      await this.reclaimObsoleteModelFiles(quant);
      return p;
    }
    if (this.bundledRoot) {
      const notices = path.join(this.bundledRoot, 'notices');
      const files = this.manifest.engine.family === 'qwen4exp'
        ? ['NOTICE-QWEN-LICENSE.txt', 'NOTICE-PRO.txt']
        : this.manifest.engine.family === 'qwen35' ? ['NOTICE-QWEN-LICENSE.txt']
          : this.manifest.engine.family === 'deepseek41' ? ['NOTICE-DEEPSEEK.txt', 'NOTICE-DEEPSEEK-LICENSE.txt'] : ['NOTICE-MODEL.md', 'NOTICE-LICENSE.txt'];
      await fs.promises.mkdir(path.dirname(p), { recursive: true });
      for (const name of files) {
        await fs.promises.writeFile(path.join(path.dirname(p), name), await fs.promises.readFile(path.join(notices, name)));
      }
    }
    const shards = [f, ...(f.companions || [])];
    const total = shards.reduce((n, shard) => n + shard.size, 0);
    const disk = this.modelDownloadInfo(quant);
    if (!disk.fits) {
      throw Error('E_DISK: free up disk space to download this model');
    }
    if (disk.remaining > disk.available) {
      // The old artifact is no longer eligible to serve this tier. Reclaim it only when doing
      // so makes the replacement fit, and keep the new checkpoint unavailable until verified.
      await this.reclaimObsoleteModelFiles(quant, { necessary: true });
      const after = this.modelDownloadInfo(quant);
      if (after.remaining > after.available) throw Error('E_DISK: free up disk space to download this model');
    }
    const installed = shards.map(shard => this.modelShardInstalled(shard));
    const received = shards.map(shard => this.modelShardProgress(shard));
    const abort = new AbortController();
    const transferSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
    let next = 0;
    const worker = async () => {
      try {
        while (next < shards.length) {
          transferSignal.throwIfAborted();
          const index = next++;
          const shard = shards[index];
          if (installed[index]) continue;
          await this.fetchShard(shard, { signal: transferSignal, onProgress: (x) => {
            received[index] = x.received;
            this.emit('progress', { kind: 'model', name: f.name, received: received.reduce((n, bytes) => n + bytes, 0), total });
          } });
          received[index] = shard.size;
        }
      } catch (error) { abort.abort(error); throw error; }
    };
    // Independent files can stream in parallel on the very large disk-backed models.
    const count = this.manifest.engine.family === 'deepseek41' ? Math.min(2, shards.length) : 1;
    const transfers = await Promise.allSettled(Array.from({ length: count }, worker));
    const failed = transfers.find(result => result.status === 'rejected');
    if (failed) throw abort.signal.reason ?? failed.reason;
    await this.reclaimObsoleteModelFiles(quant);
    return p;
  }

  /** The part that lets a model see pictures: its path once it is here, else null. */
  visionPath(quant) {
    const vision = this.manifest.models[this.modelKey(quant)]?.vision;
    return vision && this.modelShardInstalled(vision) ? path.join(this.dir, 'm', vision.name) : null;
  }

  /** Bytes still to download before this model can see; null when it never can. */
  visionMissing(quant) {
    const vision = this.manifest.models[this.modelKey(quant)]?.vision;
    return !vision ? null : this.modelShardInstalled(vision) ? 0 : vision.size;
  }

  async ensureVision(quant, { signal } = {}) {
    const vision = this.manifest.models[this.modelKey(quant)]?.vision;
    if (!vision) return null;
    if (!this.modelShardInstalled(vision)) {
      const dir = path.join(this.dir, 'm');
      fs.mkdirSync(dir, { recursive: true });
      const disk = fs.statfsSync(dir);
      if (vision.size - this.modelShardProgress(vision) > disk.bavail * disk.bsize - 10 * 1024 ** 3) throw Error('E_DISK: free up disk space to download image support');
      await this.fetchShard(vision, { signal });
    }
    return this.visionPath(quant);
  }

  async fetchShard(shard, { signal, onProgress }) {
    const dest = path.join(this.dir, 'm', shard.name);
    await downloadVerified({ url: shard.url, dest, sha256: shard.sha256, size: shard.size,
      allowInsecure: this.allowInsecure, signal, onProgress });
    const st = fs.statSync(dest);
    fs.writeFileSync(`${dest}.ok`, JSON.stringify({ size: st.size, mtimeMs: st.mtimeMs, sha256: shard.sha256.toLowerCase() }));
  }

  /** Delete one model's files. Engine packs stay: every model shares them. */
  async removeModel(quant) {
    let release;
    try { release = await this.acquireModelLock(quant, AbortSignal.timeout(1500)); }
    catch (error) { if (error.name === 'TimeoutError') throw Error('E_BUSY: this model is being downloaded'); throw error; }
    try { await this.removeModelFiles(quant); } finally { await release(); }
  }

  async removeModelFiles(quant) {
    const f = this.manifest.models[this.modelKey(quant)];
    if (!f) throw new Error('E_MODEL: this build has no model for that setting');
    const sharedVision = f.vision?.sharedWith;
    let keepVision = false;
    if (sharedVision) {
      try {
        const names = await fs.promises.readdir(path.join(this.dir, 'm'));
        keepVision = sharedVision.some(id => id !== this.ids.model && names.some(name => name.startsWith(`${id}-`) && name.endsWith('.ok')));
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const shards = [f, ...(f.companions || []), ...(f.vision && !keepVision ? [f.vision] : [])];
    const dir = path.join(this.dir, 'm');
    const names = new Set(shards.flatMap(shard => [shard.name, ...(shard.legacyName ? [shard.legacyName] : [])]));
    const keep = new Set(Object.entries(this.manifest.models).filter(([key]) => key !== this.modelKey(quant)).flatMap(([, model]) =>
      [model, ...(model.companions || []), ...(model.vision ? [model.vision] : [])].map(shard => shard.name)));
    try {
      for (const name of await fs.promises.readdir(dir)) {
        if (!name.startsWith(`${this.ids.model}-`) || !name.endsWith('.ok')) continue;
        const file = name.slice(0, -3);
        if (SAFE_NAME.test(file) && !keep.has(file)) names.add(file);
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const paths = [...names].map(name => path.join(dir, name));
    await fs.promises.rm(path.join(dir, `.${this.ids.model}.wanted`), { force: true });
    // Markers go first, so an interrupted removal reads as not installed. Windows can hold a file
    // briefly after its engine exits; `recursive` is what makes Node honour the retries.
    for (const suffix of ['.ok', '.part', '']) {
      for (const p of paths) await fs.promises.rm(p + suffix, { force: true, recursive: true, maxRetries: 8, retryDelay: 100 });
    }
  }

  /** quant -> { bytes, name, installed, path }  (sizes come from the manifest even before download) */
  /**
   * quant -> { bytes, name, installed, path }. The MANIFEST is keyed by opaque ids; the planner and
   * the config speak quant names. This is the one place the mapping happens, inside the bundle.
   */
  inventory() {
    const inv = {};
    for (const [key, f] of Object.entries(this.manifest.models || {})) {
      // `m1-q2` -> the build id `q2`; anything that is not ours is left alone.
      const quant = key.startsWith(`${this.ids.model}-`) ? key.slice(this.ids.model.length + 1) : key;
      const bytes = (f.companions || []).reduce((n, shard) => n + shard.size, f.size);
      inv[quant] = { bytes, visionBytes: this.visionPath(quant) ? f.vision.size : 0, name: f.name, installed: this.modelInstalled(quant), path: path.join(this.dir, 'm', f.name) };
    }
    return inv;
  }
}

module.exports = { Store, validateManifest };
