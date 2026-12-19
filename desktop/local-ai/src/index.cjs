'use strict';
/**
 * index.cjs — the module the Electron main process creates: measure, plan, install, run, report.
 *
 *   const {createLocalAI} = require('./local-ai/index.cjs');
 *   const ai = createLocalAI({ app, ipcMain, BrowserWindow,
 *     manifestUrl: 'https://<server>/local-ai/manifest.json',   // or manifest: {...}
 *     trustedOrigins: () => [config.server] });                 // a FUNCTION: read live, every call
 *   await ai.recover();                                        // once at boot: adopt or kill an orphan
 *
 * THE TRUST LIST IS READ LIVE AND IT FOLLOWS THE PERSON'S SERVER. `trustedOrigins` is a function, not
 * an array, because the client switches servers at run time (`config.server` in desktop/main.cjs).
 * Every IPC call re-reads it, the preload asks about itself synchronously, and `syncTrust()` — called
 * by the host when the connected server changes — stops the engine if its owner is no longer trusted.
 * The engine also stops when its window navigates off the trusted origin, is destroyed, or the app
 * quits (and `before-quit` is prevented until the kill has actually happened: a llama-server left
 * behind holds VRAM the next launch would then be blamed for).
 *
 * NOTHING A PERSON SEES IS BUILT HERE. This is the engine and its data; the tier control and the
 * download surface are a separate piece of work with their own design.
 */
const fs = require('fs');
const path = require('path');
const defaults = require('./config.cjs');
const { detect } = require('./hardware.cjs');
const { planTier, planAll, hostingCost, reserveHosting } = require('./planner.cjs');
const { Store } = require('./store.cjs');
const { Runtime } = require('./runtime.cjs');
const { runSelfTest } = require('./selftest.cjs');
const { userFailure, detailFor, redact } = require('./messages.cjs');

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * WHAT CROSSES THE BRIDGE, AND WHAT NEVER DOES.
 *
 * A person's own hardware is theirs to read — the card in their own machine, the RAM they bought —
 * but OUR stack is not: the backend (CUDA / Vulkan / Metal / ROCm), the quant ladder, the KV layouts,
 * the loop count and the arithmetic that chose them are the design, and they are not in any shape the
 * page can read. `capabilities()` answers availability, a placement, one sentence, a context size and
 * a download size; `status()` answers state and error; everything else stays in `diagnostics()`, which
 * exists for whoever maintains this and is reachable only from the trusted page's main frame.
 */
const BACKEND_WORD = /\b(CUDA|Vulkan|Metal|ROCM)\s+/g;
const plain = (text) => String(text == null ? '' : text).replace(BACKEND_WORD, '');
const gib = (bytes) => (bytes == null ? null : Math.round((Number(bytes) / 1024 ** 3) * 10) / 10);

/** The machine as its owner may see it: their own parts, and whether each is in use. */
function publicMachine(hw) {
  return {
    platform: hw.platform,
    arch: hw.arch,
    cpu: hw.cpu.model,
    threads: hw.cpu.logical,
    ramGiB: gib(hw.ramTotal),
    ramFreeGiB: gib(hw.ramFree),
    unifiedMemory: !!hw.unifiedMemory,
    gpus: (hw.gpus || []).map((gpu) => ({
      name: gpu.name,
      totalGiB: gib(gpu.totalBytes),
      freeGiB: gpu.freeKnown ? gib(gpu.freeBytes) : null,
      presentsDisplay: !!gpu.display,
      inUse: gpu.busy ? { by: plain(gpu.busyOwner), kind: gpu.busy } : null,
    })),
    streaming: { active: !!(hw.streaming && hw.streaming.active) },
  };
}

/**
 * THE SENTENCE THE PAGE GETS IS NOT THE PLANNER'S SENTENCE. The planner's `why` explains itself to a
 * maintainer — the quant, the loops, the cache layout — and none of that reaches a person: these are
 * the tiers as a product states them, plus whatever the machine's owner needs to know about their
 * own hardware.
 */
const TIER_SENTENCE = {
  0: 'Runs on the CPU, using half of it, so the rest of this computer keeps up.',
  1: 'The light setting: a small local model in the background, at low priority.',
  2: 'The fast setting: one graphics card, full-precision conversation memory, long conversations.',
  3: 'The most capable setting this computer can hold, with the longest conversation memory.',
};

function publicWhy(plan) {
  const parts = [TIER_SENTENCE[plan.tier] || ''];
  if ((plan.displayGpus || []).length) parts.push('It also drives the display, so some of its memory is left for that.');
  const skipped = (plan.skippedGpus || [])[0];
  if (skipped) parts.push(`${plain(skipped.why)}.`.replace(/\.\.$/, '.'));
  return parts.filter(Boolean).join(' ').trim();
}

/** One rung, as the page may see it: no quant, no backend, no loop count, no estimate. */
function publicTier(plan) {
  if (!plan.ok) {
    return { tier: plan.tier, label: plan.label, available: false, reason: plain(plan.reason) };
  }
  return {
    tier: plan.tier,
    label: plan.label,
    available: true,
    placement: plain(plan.placement),
    why: publicWhy(plan),
    contextTokens: plan.ctx,
    download: plan.download,
  };
}
const merge = (base, over) => {
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k];
  return out;
};
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };

async function loadManifest({ manifest, manifestUrl, cacheFile }) {
  if (manifest) return manifest;
  if (!manifestUrl) throw new Error('E_MANIFEST: no manifest source is configured');
  try {
    const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`E_MANIFEST: HTTP ${res.status}`);
    const body = await res.json();
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(body));
    return body;
  } catch (e) {
    try { return JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { throw new Error(`E_MANIFEST: unavailable (${e.message}) and nothing cached`); }
  }
}

// One per app, shared by every model's engine: they all run on the same cards.
const machineVulkan = {};

function createLocalAI({ app, ipcMain, BrowserWindow, config = {}, manifest, manifestUrl, bundledRoot, onProgress, trustedOrigins = [], allowInsecureHttp = false, wireIpc = true, exec, probe, debug = false, runtimeId }) {
  // `exec` and `probe` exist for ONE reason: a test must be able to drive this whole stack (probes ->
  // planner -> tiers) against a synthetic machine, because no test in this repository may read the
  // hardware of the computer it happens to run on. `probe` carries a machine's platform/arch/os, which
  // is everything `detect` would otherwise take from the host.
  const vulkanMemo = exec || probe ? {} : machineVulkan;
  const probeHardware = () => detect({ cfg, vulkanMemo, ...(exec ? { exec } : {}), ...(probe || {}) });
  const cfg = merge(defaults, config);
  // The cards a person lets the engine use, by id; null is every card. Only planning sees this:
  // the machine's own description keeps every card.
  let allowedGpus = null;
  const permitted = hw => allowedGpus === null ? hw : { ...hw, gpus: hw.gpus.filter(gpu => allowedGpus.includes(gpu.id)) };
  // NOTHING HERE IS NAMED FOR WHAT IT IS. A person can open their own AppData / Application Support
  // folder, so the engine's directory, cache, pidfile and log are opaque and short: `e1` is the local
  // engine, and the file names say nothing about what runs inside it. (The ticket's rule, and the
  // reason the readable sources are excluded from the packaged build.)
  const dataDir = path.join(app.getPath('userData'), 'e1');
  const runtimeDir = runtimeId ? path.join(dataDir, runtimeId) : dataDir;
  const data = { dir: dataDir, cacheFile: path.join(dataDir, 'c'), manifest, manifestUrl };
  const runtime = new Runtime({
    pidFile: path.join(runtimeDir, 'p'),
    logFile: path.join(runtimeDir, 'l', 'l'),
    imageNames: (cfg.engine && cfg.engine.imageNames) || ['en'],
    vram: () => probeHardware().then((hw) => hw.gpus),
  });
  let store = null;
  let manifestState = { state: 'unknown', reason: null };
  let lastHw = null;
  let abort = null;
  let owner = null;
  let sees = false, visionFailed = false;
  let trustOverride = null;
  let chain = Promise.resolve();
  const serial = (fn) => { const r = chain.then(fn); chain = r.catch(() => {}); return r; };

  const broadcast = (ch, payload) => {
    if (!wireIpc) return;
    for (const w of BrowserWindow.getAllWindows()) {
      try { if (!w.isDestroyed()) w.webContents.send(ch, payload); } catch { /* closing */ }
    }
  };
  runtime.on('status', (s) => broadcast('localai:status', s));

  async function getStore() {
    if (store) return store;
    const m = await loadManifest(data);
    store = new Store({ dir: dataDir, manifest: m, allowInsecureHttp, ids: cfg.ids, bundledRoot });
    store.on('progress', p => {
      broadcast('localai:progress', p);
      onProgress?.(p);
    });
    manifestState = { state: 'ready', reason: null };
    return store;
  }

  /** The store if the manifest is readable, else null plus a NAMED state: capabilities never throws. */
  async function storeOrNull() {
    try { return await getStore(); } catch (e) { manifestState = { state: 'unavailable', reason: e.message }; return null; }
  }

  function hardwareForPacks(hw, storeNow) {
    if (!bundledRoot || !storeNow) return hw;
    return { ...hw, gpus: hw.gpus.filter(gpu => {
      try { storeNow.variant(gpu.backend); return true; } catch { return false; }
    }) };
  }

  /* ---- trust: a live list, re-evaluated on every call ---- */
  const trustedList = () => {
    try {
      const value = typeof trustedOrigins === 'function' ? trustedOrigins() : trustedOrigins;
      return (trustOverride || value || []).filter(Boolean);
    } catch { return []; }
  };
  const isTrustedOrigin = (o) => !!o && trustedList().includes(o);
  const senderOk = (e) => !!e.senderFrame && e.senderFrame === e.sender.mainFrame && isTrustedOrigin(originOf(e.senderFrame.url));

  function clearOwner() { if (owner) { owner.cleanup(); owner = null; } }
  function setOwner(sender, origin) {
    clearOwner();
    if (!sender) return;
    const onNav = (_e, url) => { if (originOf(url) !== origin) api.stop(); }; // the person switched servers
    const onGone = () => api.stop();
    sender.on('did-navigate', onNav);
    sender.once('destroyed', onGone);
    sender.once('render-process-gone', onGone);
    owner = {
      origin,
      cleanup: () => {
        try {
          if (!sender.isDestroyed()) {
            sender.removeListener('did-navigate', onNav);
            sender.removeListener('destroyed', onGone);
            sender.removeListener('render-process-gone', onGone);
          }
        } catch { /* the window is already gone */ }
      },
    };
  }

  /**
   * Free VRAM already includes our own engine while it runs, so a plan computed mid-run would look
   * poorer than the machine is. Add back exactly what our process holds.
   */
  function withOwnVramBack(hw) {
    const d = runtime.diagnostics();
    if (runtime.state !== 'ready' || !d.vramBefore || !d.vramAfter) return hw;
    const used = new Map(d.vramBefore.map((b) => {
      const after = d.vramAfter.find((x) => x.index === b.index);
      return [b.index, after ? Math.max(0, (b.freeBytes || 0) - (after.freeBytes || 0)) : 0];
    }));
    return {
      ...hw,
      gpus: hw.gpus.map(gpu => {
        const reclaimed = used.get(gpu.index);
        if (!reclaimed) return gpu;
        const ownHolder = runtime.pid && gpu.busy === 'compute' && !gpu.busyOwner.includes(', ')
          && gpu.busyOwner.endsWith(` (pid ${runtime.pid})`);
        return { ...gpu, freeBytes: Math.min(gpu.totalBytes || Infinity, (gpu.freeBytes || 0) + reclaimed),
          freeKnown: true, ...(ownHolder ? { busy: false, busyOwner: '' } : {}) };
      }),
    };
  }

  let capped = { ctx: Infinity, until: 0 };
  const withinCap = plan => plan.ctx > capped.ctx && Date.now() < capped.until ? { ...plan, ctx: capped.ctx } : plan;
  const api = {
    planningHardware: () => probeHardware().then(withOwnVramBack).then(permitted),
    allowGpus(ids) { allowedGpus = ids; },
    /** Whether the running engine holds a card it may no longer use. Unknown cards count as held. */
    usesDisallowedGpu() {
      const plan = runtime.plan;
      if (allowedGpus === null || !api.endpoint() || !plan?.gpus?.length) return false;
      return !plan.gpuIds || plan.gpuIds.some(id => !allowedGpus.includes(id));
    },
    /** Whether this build has an engine for a card. */
    async supportsGpu(gpu) {
      const storeNow = await storeOrNull();
      return !!storeNow && hardwareForPacks({ gpus: [gpu] }, storeNow).gpus.length > 0;
    },
    probeHostingHardware: probeHardware,
    hostingPid: () => runtime.pid,
    async hostingAllocation() {
      if (!api.endpoint() || !runtime.plan) return null;
      return hostingCost(runtime.plan, cfg, (await getStore()).inventory());
    },
    async hostingPlans(hardware) {
      const storeNow = await storeOrNull();
      if (!storeNow) return [];
      const inv = storeNow.inventory();
      const installed = Object.fromEntries(Object.entries(inv).filter(([, row]) => row.installed));
      if (!Object.keys(installed).length) return [];
      const compact = { ...cfg, ctx: { ...cfg.ctx, target: cfg.ctx.min } };
      const hw = hardwareForPacks(hardware, storeNow);
      const placements = [hw.gpus, ...hw.gpus.map(gpu => [gpu]), []];
      const seen = new Set();
      const candidates = [];
      for (const gpus of placements) {
        for (const plan of planAll({ ...hw, gpus }, compact, inv).reverse()) {
          if (!plan.ok || !installed[plan.quant]) continue;
          try { if (!storeNow.engineInfo(plan.backend).installed) continue; } catch { continue; }
          const key = [plan.tier, plan.backend, plan.gpus.join(','), plan.quant, plan.nkvo].join(':');
          if (seen.has(key)) continue;
          seen.add(key);
          const sharedMemory = gpus.some(gpu => gpu.unified && gpu.backend === plan.backend && plan.gpus.includes(gpu.index));
          const launch = { ...plan, sharedMemory };
          const cost = hostingCost(launch, compact, inv);
          if (reserveHosting(hw, cost, compact)) candidates.push({ plan: launch, cost });
        }
      }
      return candidates;
    },
    reserveHosting: (hardware, cost) => reserveHosting(hardware, cost, cfg),
    async modelDownloadBytes(quant) {
      const storeNow = await getStore();
      const model = storeNow.inventory()[quant];
      if (!model) throw Error('E_MODEL: the local model is unavailable');
      return model.installed ? 0 : model.bytes;
    },
    async modelWasDownloaded() { return (await getStore()).modelWasDownloaded(); },
    async modelDownloadInfo(quant) { return (await getStore()).modelDownloadInfo(quant); },

    /** What this machine can hold. Never throws; an unreadable manifest is a named state. */
    async capabilities({ hardware } = {}) {
      const storeNow = await storeOrNull();
      const hw = hardware || await api.planningHardware();
      lastHw = hw;
      const inv = storeNow ? storeNow.inventory() : {};
      const tiers = planAll(hardwareForPacks(hw, storeNow), cfg, inv).map((plan) => {
        if (!plan.ok) return plan;
        const download = { engineBytes: null, modelBytes: (inv[plan.quant] && inv[plan.quant].bytes) || null, state: manifestState.state };
        if (storeNow) {
          try {
            const engine = storeNow.engineInfo(plan.backend);
            download.engineBytes = engine.installed ? 0 : engine.bytes;
            download.modelBytes = inv[plan.quant] && !inv[plan.quant].installed ? inv[plan.quant].bytes : 0;
            download.state = 'ready';
          } catch (e) {
            download.state = 'no-engine-pack';
            download.reason = e.message;
          }
        } else {
          download.reason = manifestState.reason;
        }
        return { ...plan, download };
      }).map(withinCap).map(publicTier);
      return { hardware: publicMachine(hw), manifest: { state: manifestState.state, reason: manifestState.reason }, tiers };
    },

    /**
     * The engine died while it was answering: its next start holds half the conversation, because the
     * same start would die the same way. False when it is already at its smallest. `until` is when it
     * may be planned at full size again; 0 forgets the crash.
     */
    stepDown(until) {
      if (!until) { capped = { ctx: Infinity, until: 0 }; return true; }
      const ctx = runtime.plan?.ctx;
      const half = Math.floor((ctx || 0) / 2 / 1024) * 1024;
      if (half < Math.max(cfg.server.minContext || 0, cfg.ctx.min[0])) return false;
      capped = { ctx: half, until };
      return true;
    },
    start(tier, ctxOwner) {
      return serial(async () => {
        const signal = ctxOwner?.signal;
        signal?.throwIfAborted();
        const storeNow = await getStore();
        await runtime.stop();                     // measure free VRAM WITHOUT our own engine
        const hw = permitted(ctxOwner?.hostingPlan ? await ctxOwner.hostingHardware() : await probeHardware());
        signal?.throwIfAborted();
        lastHw = hw;
        let planned = ctxOwner?.hostingPlan?.plan
          ?? planTier(Number(tier), hardwareForPacks(hw, storeNow), cfg, storeNow.inventory());
        planned = withinCap(planned);
        const plan = planned.gpus?.length ? { ...planned, gpuIds: planned.gpus.map(index =>
          hw.gpus.find(gpu => gpu.index === index && gpu.backend === planned.backend)?.id) } : planned;
        if (!plan.ok) throw new Error(`Tier ${tier} is not available on this computer: ${plan.reason}`);
        if (ctxOwner?.hostingPlan && !reserveHosting(hw, ctxOwner.hostingPlan.cost, cfg)) {
          throw Error('The desktop no longer has enough free memory for this hosting plan');
        }
        abort = new AbortController();
        const installSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
        runtime.setState('installing', { plan, error: null });
        try {
          if (ctxOwner?.installedOnly) {
            if (!storeNow.inventory()[plan.quant]?.installed || !storeNow.engineInfo(plan.backend).installed) {
              throw Error('E_MODEL: model or engine is not installed for the current hardware');
            }
          } else {
            await storeNow.ensureEngine(plan.backend, { signal: installSignal });
            await storeNow.ensureModel(plan.quant, { signal: installSignal });
          }
        } catch (e) {
          runtime.note(`install failed: ${detailFor(e, debug)}`);
          runtime.setState('error', { error: e.message });
          throw e;
        }
        if (installSignal.aborted) { runtime.setState('stopped'); return runtime.status(); }
        let engine;
        try { engine = await storeNow.verifyEngine(plan.backend); } catch (e) { runtime.note(`engine refused: ${detailFor(e, debug)}`); runtime.setState('error', { error: e.message }); throw e; }
        installSignal.throwIfAborted();
        if (ctxOwner?.sender) setOwner(ctxOwner.sender, ctxOwner.origin);
        // THE ENGINE'S OWN METADATA COMES FROM THE MANIFEST, not from this bundle: `launchData()` is
        // validated at manifest parse (E_MANIFEST names the missing field), so a launch can never fall
        // back to a hard-coded family or an empty --override-kv.
        const meta = storeNow.launchData();
        // The model is ALWAYS a local path: `-m <file>` and never `-hf`, because a launch is not a download.
        const launch = async modelArgs => {
          const options = { binaryPath: engine.exe, modelArgs: ['-m', storeNow.modelPath(plan.quant), ...modelArgs], cfg, overrides: meta.overrides, family: meta.family, signal: installSignal };
          try { return await runtime.start(plan, options); }
          catch (error) {
            if (!plan.speculativeMtp || installSignal.aborted) throw error;
            runtime.note('speculative decoding unavailable on this placement; using ordinary decoding');
            return runtime.start({ ...plan, speculativeMtp: false }, options);
          }
        };
        const vision = visionFailed ? null : storeNow.visionPath(plan.quant);
        sees = false;
        if (!vision) return launch([]);
        try {
          const started = await launch(['--mmproj', vision, '--no-mmproj-offload', '--image-max-tokens', String(cfg.server.imageTokens)]);
          sees = runtime.state === 'ready';
          return started;
        } catch (e) {
          if (installSignal.aborted) throw e;
          // A model that cannot see here still answers.
          visionFailed = true;
          runtime.note(`vision passed over for this launch: ${detailFor(e, debug)}`);
          return launch([]);
        }
      });
    },

    /**
     * Fetch and verify one tier's engine and model WITHOUT starting it, so a better pack (a GPU
     * engine) can arrive in the background while the running engine keeps answering. Deliberately
     * NOT serialised with start(): a download of several hundred MB must never queue in front of a
     * turn. The store installs into a temporary folder and renames, so it cannot tear a running pack.
     * Resolves with the tier's plan summary; rejects when the tier cannot run here.
     */
    async install(tier, { signal, hardware } = {}) {
      const storeNow = await getStore();
      const hw = permitted(hardware ?? withOwnVramBack(await probeHardware()));
      lastHw = hw;
      const plan = planTier(Number(tier), hardwareForPacks(hw, storeNow), cfg, storeNow.inventory());
      if (!plan.ok) throw new Error(`Tier ${tier} is not available on this computer: ${plan.reason}`);
      await storeNow.ensureEngine(plan.backend, { signal });
      await storeNow.ensureModel(plan.quant, { signal });
      try { await storeNow.verifyEngine(plan.backend); } catch (e) { runtime.note(`engine refused: ${detailFor(e, debug)}`); throw e; }
      return { tier: plan.tier, backend: plan.backend, placement: plain(plan.placement) };
    },
    /** Whether the running engine reads pictures. */
    sees: () => sees && runtime.state === 'ready',
    /** Bytes to fetch before this model can see pictures; null when it cannot on this computer. */
    async visionMissing(quant) { return visionFailed ? null : (await getStore()).visionMissing(quant); },
    async installVision(quant, { signal } = {}) { return !!await (await getStore()).ensureVision(quant, { signal }); },
    /** Delete one model from disk, after the engine that may hold its file open has exited. */
    removeModel(quant) {
      return serial(async () => {
        await api.stop();
        await (await getStore()).removeModel(quant);
      });
    },
    /** One line in the engine's own log (e1/l/l): what was chosen, and why a choice was passed over. */
    note: (line) => runtime.note(String(line)),
    async stop() { clearOwner(); if (abort) abort.abort(); await runtime.stop(); },
    /**
     * The public status: what is running, on which rung, how much room it has, and — when something
     * failed — ONE SENTENCE AND A NEXT STEP. The raw failure only ever appears in `detail`, and only
     * in debug; the engine's log has it either way.
     */
    status() {
      const current = runtime.status();
      const plan = runtime.plan;
      const out = {
        state: current.state,
        tier: current.tier,
        label: current.label,
        ready: current.state === 'ready',
        contextTokens: plan ? plan.effectiveCtx || plan.ctx : null,
        placement: plan ? plain(plan.placement) : null,
        error: current.error ? userFailure(current.error) : null,
      };
      if (debug && current.error) out.detail = detailFor(current.error, true);
      return out;
    },
    endpoint: () => (runtime.state === 'ready' ? { baseUrl: runtime.baseUrl, apiKey: runtime.apiKey } : null),
    // DELIBERATELY FULL, AND DELIBERATELY DEBUG-ONLY: hardware, the whole plan, the redacted argv, the
    // KV calibration and 40+40 log lines. A debug build answers it to the trusted page's main frame;
    // production refuses it by name, because an argv and a path are exactly what a copier wants.
    diagnostics() {
      if (!debug) throw new Error('E_DEBUG_ONLY: the local engine diagnostics are only available in debug mode');
      return {
      hardware: lastHw,
      manifest: manifestState,
      engine: store ? { version: store.manifest.engine.version, commit: store.manifest.engine.build, family: store.manifest.engine.family } : null,
      ...runtime.diagnostics(),
      };
    },
    async selfTest() {
      const endpoint = api.endpoint();
      if (!endpoint) throw new Error('the local engine is not running');
      return runSelfTest({ ...endpoint, ctx: (runtime.plan && runtime.plan.effectiveCtx) || 8192 });
    },
    /** Replace the trusted list (a person picked another server). Stops an engine it no longer trusts. */
    setTrustedOrigins(list) { trustOverride = list; api.syncTrust(); },
    /** Re-read the live list and stop the engine if its owner is not on it any more. */
    syncTrust() {
      if (owner && !isTrustedOrigin(owner.origin)) return api.stop();
      return Promise.resolve();
    },
    recover: () => runtime.recover(cfg),
    config: cfg,
    dataDir,
  };

  /* ---- IPC: main-frame senders from a currently-trusted origin only ---- */
  if (wireIpc && ipcMain) {
    const handle = (ch, fn) => {
      try { ipcMain.removeHandler(ch); } catch { /* not registered */ }
      ipcMain.handle(ch, (e, ...a) => { if (!senderOk(e)) throw new Error('untrusted sender'); return fn(e, ...a); });
    };
    try { ipcMain.removeAllListeners('localai:isTrusted'); } catch { /* none */ }
    ipcMain.on('localai:isTrusted', (e) => { e.returnValue = senderOk(e); }); // the preload asks synchronously
    handle('localai:capabilities', () => api.capabilities());
    handle('localai:start', (e, tier) => api.start(Number(tier), { sender: e.sender, origin: originOf(e.senderFrame.url) }));
    handle('localai:stop', () => api.stop());
    handle('localai:status', () => api.status());
    handle('localai:endpoint', () => api.endpoint());
    handle('localai:diagnostics', () => api.diagnostics());
    handle('localai:selftest', () => api.selfTest());
  }

  /* ---- lifetime: never let Electron exit while llama-server still holds VRAM ---- */
  if (app && typeof app.on === 'function') {
    let shuttingDown = false;
    let shutDown = false;
    app.on('before-quit', (e) => {
      if (shutDown) return;                      // the kill is done: let every other handler finish
      e.preventDefault();
      if (shuttingDown) return;                  // a quit is already in flight; its finally re-quits
      shuttingDown = true;
      api.stop().catch(() => {}).finally(() => { shutDown = true; app.quit(); });
    });
    process.on('exit', () => runtime.killSync()); // crash / forced exit backstop (synchronous)
  }

  return api;
}

module.exports = { createLocalAI, userFailure, detailFor, redact };
