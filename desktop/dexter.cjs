'use strict';
// DEXTER'S MODEL, ANSWERED BY THIS DEVICE.
//
// His conversation is one Agent Harness conversation on the e-server, shared by everyone there
// like every agent's. Only his model runs here, and it may answer any of them: this module keeps one
// socket open to each server it serves (`/api/dexter/device`), tells it whether the model is
// downloaded, and answers each `complete` request by running the local engine and streaming its
// `data:` payloads back. No transcript is kept on this device.
//
// A NODE DOES NOT DEPEND ON THE WINDOW. Owen, 2026-12-19: acting as a node must not be affected "by
// automatic pin locking or even if the e-app disconnects from that server". The first connection
// presents the window's PIN session; once this desktop is a node the server gives it a credential of
// its own, and with that it serves until the person signs out of e-app or removes the node.
//
// Protocol (the server's core/dexter_devices.py owns it):
//   device -> server  {type:'state', model:{state, progress?, images?}} | {type:'chunk', id, data}
//                     | {type:'done', id} | {type:'error', id, message}
//                     | {type:'unregister'}  (this desktop stops being a node there)
//   server -> device  {type:'complete', id, body, modelId, effort} | {type:'cancel', id}
//                     | {type:'expect', modelId}  (that model is wanted next: load it early)
//                     | {type:'credential', token}  (how this node signs in from now on)
const { serverRequest } = require('./security.cjs');
const { MODE, settings, arrange, measurements } = require('./dexter-hosting.cjs');

/** The longest reply: an eighth of the window, so a small model keeps room and a large one can work. */
const replyTokens = contextTokens => Math.max(1024, Math.min(8192, Math.floor(contextTokens / 8)));
/** How many tokens Dexter may think for at each effort the server can ask for. */
const EFFORT_TOKENS = { off: 0, low: 512, high: 2048 };

/** The thinking allowance for one turn: never more than a quarter of the model's context. */
const thinkingTokens = (effort, contextTokens) =>
  Math.min(effort === 'high' ? Math.max(EFFORT_TOKENS.high, replyTokens(contextTokens))
    : Object.hasOwn(EFFORT_TOKENS, effort) ? EFFORT_TOKENS[effort] : 0, Math.floor(contextTokens / 4));

/**
 * A token estimate that never undercounts English: about 3 bytes per token, where real text
 * runs closer to 4. (Bytes as tokens over-counted ~3x and cut Dexter's ~3 KB system prompt
 * in half on the smallest tier.)
 */
const tokens = text => Math.ceil(Buffer.byteLength(text) / 3);

/**
 * Fit the server's messages into the local context: the system message whole, then the
 * newest turns that fit. A turn is a person's message and everything after it up to the next
 * one, so a tool call is never parted from its result or from the question that led to it.
 * The latest turn is always kept: when it alone is too long, its oldest tool results go first.
 * Only a system message larger than the whole budget is shortened.
 */
function promptMessages(messages, contextTokens, tools, includeReasoning = false, share = 1) {
  const list = (Array.isArray(messages) ? messages : []).map(message => localMessage(message, includeReasoning)).filter(Boolean);
  const system = list[0]?.role === 'system' ? list.shift() : null;
  const turns = [];
  let previous = null;
  for (const message of list) {
    if (message.role === 'system') message.role = 'user';
    // The pictures a tool returned follow its result as a user message of their own.
    const returned = previous?.role === 'tool' && Array.isArray(message.content);
    previous = message;
    if ((message.role === 'user' && !returned) || !turns.length) turns.push([]);
    const turn = turns.at(-1);
    // A result whose call is gone would break the model's chat template.
    if (message.role === 'tool' && !turn.some(m => m.tool_calls?.some(call => call.id === message.tool_call_id))) continue;
    turn.push(message);
  }
  let budget = Math.max(0, Math.floor((contextTokens - replyTokens(contextTokens) - 512) * share) - (tools?.length ? tokens(JSON.stringify(tools)) : 0));
  const latest = turns.at(-1) || [];
  let head = null;
  if (system) {
    const room = Math.max(0, budget - weight(latest[0]?.content ?? ''));
    head = { role: 'system', content: tokens(system.content) <= room ? system.content : system.content.slice(0, room * 3) };
    budget -= tokens(head.content);
  }
  const results = latest.filter(message => message.role === 'tool');
  for (const result of results) {
    const over = size(latest) - budget;
    if (over <= 0) break;
    const left = Math.max(0, tokens(result.content) - over - CUT_TOKENS);
    result.content = cut(result.content, left * 3) + CUT_NOTE;
  }
  // Then the oldest pictures of the latest turn, when those are what does not fit.
  for (const message of latest) {
    if (typeof message.content === 'string') continue;
    message.content = message.content.map(part => {
      if (!isPicture(part) || size(latest) <= budget) return part;
      budget += IMAGE_TOKENS;
      return { type: 'text', text: '[An older picture was left out to make room.]' };
    });
  }
  const kept = [];
  for (const turn of turns.reverse()) {
    budget -= size(turn);
    if (budget < 0 && kept.length) break;
    kept.unshift(...turn);
  }
  return head ? [head, ...kept] : kept;
}

const CUT_NOTE = '\n[shortened]';
const CUT_TOKENS = tokens(CUT_NOTE);

/** The estimated tokens of some messages, their tool calls included. */
const size = messages => messages.reduce((sum, message) => sum + 8 + weight(message.content)
  + (message.reasoning_content ? tokens(message.reasoning_content) : 0)
  + (message.tool_calls ? tokens(JSON.stringify(message.tool_calls)) : 0), 0);

/** The shortest context that holds a whole request, with its reply and thinking, cutting nothing. */
function contextNeeded(messages, tools, effort, includeReasoning = false) {
  const asked = size((Array.isArray(messages) ? messages : []).map(message => localMessage(message, includeReasoning)).filter(Boolean))
    + (tools?.length ? tokens(JSON.stringify(tools)) : 0);
  let context = 8192;
  while (context < 262144 && context - thinkingTokens(effort, context) - replyTokens(context) - 512 < asked) context += 4096;
  return context;
}

/** What one picture takes of a conversation at most (local-ai config `imageTokens`, and its markers). */
const IMAGE_TOKENS = 1100;
const isPicture = part => part?.type === 'image_url' && /^data:image\//.test(part.image_url?.url ?? '');
const wordsOf = content => typeof content === 'string' ? content
  : content.filter(part => part.type === 'text').map(part => part.text).join('\n');
/** The estimated tokens of one message's words and pictures. */
const weight = content => typeof content === 'string' ? tokens(content)
  : tokens(wordsOf(content)) + IMAGE_TOKENS * content.filter(isPicture).length;

/** The start of a text in at most this many UTF-8 bytes, never half a character. */
const cut = (text, bytes) => Buffer.from(text).subarray(0, bytes).toString('utf8').replace(/�$/, '');

/** One of the server's messages as the local engine takes it, or null for one it cannot use. */
function localMessage(message, includeReasoning) {
  if (!message || typeof message !== 'object') return null;
  const content = typeof message.content === 'string' ? message.content : null;
  // The server sends pictures only to a desktop whose model said it can see them.
  if (message.role === 'user' && Array.isArray(message.content)) {
    const parts = message.content.filter(part => isPicture(part) || (part?.type === 'text' && typeof part.text === 'string'))
      .map(part => part.type === 'text' ? { type: 'text', text: part.text } : { type: 'image_url', image_url: { url: part.image_url.url } });
    return parts.length ? { role: 'user', content: parts } : null;
  }
  if (message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length)
    return { role: 'assistant', content: content ?? '', tool_calls: message.tool_calls,
      ...(includeReasoning && typeof message.reasoning_content === 'string' ? { reasoning_content: message.reasoning_content } : {}) };
  if (content === null) return null;
  if (message.role === 'tool') return { role: 'tool', tool_call_id: String(message.tool_call_id ?? ''), content };
  return { role: ['assistant', 'system'].includes(message.role) ? message.role : 'user', content };
}

/** Run one completion on the local engine, passing each SSE `data:` payload to `onData`. */
async function streamLocal(endpoint, messages, tools, { reply, thinking, modelId, effort }, signal, onData) {
  const deepseek = modelId?.startsWith('ultra-');
  const response = await fetch(endpoint.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + endpoint.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'dexter', messages, stream: true, max_tokens: reply + thinking,
      // A long conversation takes minutes to read: progress tells the server this desktop is still at work.
      return_progress: true,
      ...(tools.length ? { tools } : {}),
      chat_template_kwargs: { enable_thinking: thinking > 0 },
      ...(deepseek ? { reasoning_effort: thinking ? effort : 'none', temperature: 1, top_p: 1, top_k: 0, min_p: 0 } : {}),
      ...(thinking ? { thinking_budget_tokens: thinking } : {}),
    }),
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body) throw Object.assign(Error('Local inference returned HTTP ' + response.status), {
    tooLong: response.status === 400 && /exceed_context_size|exceeds the available context/i.test(await response.text().catch(() => '')) });
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      if (JSON.parse(data).error) throw Error('Local inference reported a streaming error.');
      onData(data);
    }
  }
  throw Error('Local inference ended before returning a complete reply.');
}

/** Whether one payload carries something a person would see, so the turn can no longer start over. */
function speaks(data) {
  const delta = JSON.parse(data).choices?.[0]?.delta;
  return !!(delta && (delta.content || delta.reasoning_content || delta.tool_calls?.length));
}

/** The server gives up on a desktop that says nothing for two minutes; loading and reading can take longer. */
const ALIVE_MS = 20_000;
const ALIVE = JSON.stringify({ object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: null }] });
/** An engine silent for this long while it answers is stuck. */
const STUCK_MS = 15 * 60_000;
/** How often one turn may start over before anything was shown. */
const TURN_ATTEMPTS = 4;

/** How long an idle model that failed to start is left alone before it is tried again. */
const WARM_RETRY_MS = 30 * 60_000;

/**
 * The link. `socket(url, {token} | {cookie})` opens an authenticated WebSocket; `server()` names the
 * e-server the window is on, or '' when there is none. `saveCredential(origin, token | null)` keeps
 * or forgets how this node signs in to one server.
 */
function createDexterLink({ engine, models = {}, artifacts = {}, server, socket, deviceId, deviceName, readHosting, saveHosting, saveCredential, onDownload, onCatalogMismatch, log = console }) {
  const engines = new Map(Object.entries({ nano: engine, ...models }));
  const states = new Map([...engines.keys()].map(id => [id, { state: 'missing' }]));
  // What each model's best installed placement can hold, in tokens.
  const windows = new Map();
  // Which models hold the part that reads pictures.
  const vision = new Map();
  const modelState = id => states.get(id) || { state: 'unsupported' };
  // One connection per server, by origin: the window's, and every server this desktop is a node of.
  const peers = new Map();
  const here = () => peers.get(server());
  const live = peer => peer?.ws?.readyState === 1;
  const connected = () => [...peers.values()].some(live);
  let closed = true;
  let downloading = null;
  let downloadingModel = null;
  let downloadAbort = null;
  let refreshing = null;
  let refreshTimer = null;
  let hosting = settings(null, engines);
  let lifecycle = new AbortController();
  let placement = Promise.resolve();
  let reconciling = null;
  let reconcilePending = false;
  // When a model that would not start beside another may try that again. Until then it runs alone.
  const shareAfter = new Map();
  // Models loaded with a shorter conversation than they hold alone, and how long that one is. The
  // server is told the full length: a conversation that outgrows the loaded one reloads it.
  const trimmed = new Map();
  // Counts model starts. While one runs, its memory reads as taken by a stranger, so what a check
  // then says about the room on this desktop is wrong.
  let starting = 0;
  let starts = 0;
  async function startEngine(local, tier, options) {
    starting += 1;
    starts += 1;
    try { return await local.start(tier, options); }
    finally { starting -= 1; }
  }
  const lastNeed = new Map();
  // Free system memory when nothing was loaded. Mapped weights do not show up in a later reading.
  let ramBudget = null;
  let savingHosting = false;
  let session = 0;
  let lastCatalogMismatch = '';
  const accepts = (peer, id) => !peer?.expected || peer.expected[id] === artifacts[id];
  /** Whether any server still wants the version of this model that this e-app has. */
  const currentArtifact = id => !peers.size || [...peers.values()].some(peer => accepts(peer, id));
  const running = new Set();
  const modelTurns = new Map();
  const leases = new Set();
  const lastUsed = new Map();
  const waiters = new Set();
  const enabled = id => hosting.selected === null || hosting.selected.includes(id);
  // Every card in this desktop, for the settings page. Placement only ever sees the permitted ones.
  let cards = [];
  async function hardware(reclaim) {
    const { gpus } = hosting;
    const hw = await measurements(engines, engine.probeHostingHardware, { reclaim });
    if (!hw) return hw;
    cards = await Promise.all(hw.gpus.map(async gpu => ({
      id: gpu.id, name: gpu.name, totalBytes: gpu.totalBytes, display: !!gpu.display,
      supported: (await Promise.all([...engines.values()].map(local => local.supportsGpu?.(gpu) ?? true))).includes(true),
    })));
    return gpus === null ? hw : { ...hw, gpus: hw.gpus.filter(gpu => gpus.includes(gpu.id)) };
  }
  function applyGpus() {
    for (const local of engines.values()) local.allowGpus?.(hosting.gpus);
  }

  function allocate(work) {
    const result = placement.then(work);
    placement = result.catch(() => {});
    return result;
  }

  function wake() {
    for (const resolve of waiters) resolve();
  }

  function waitForRelease(signal) {
    signal.throwIfAborted();
    return new Promise(resolve => {
      const finish = () => {
        waiters.delete(finish);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      waiters.add(finish);
      signal.addEventListener('abort', finish, { once: true });
    });
  }

  function send(peer, value) {
    if (live(peer)) peer.ws.send(JSON.stringify(value));
  }
  /** A ready model as the server sees it: whether it is loaded and how long a conversation it holds. */
  function offer(id, state) {
    if (state.state !== 'ready') return state;
    const local = engines.get(id);
    const loaded = !!local.endpoint();
    const contextTokens = (loaded && (trimmed.get(id) || local.status().contextTokens)) || windows.get(id);
    const images = loaded ? !!local.sees?.() : vision.get(id) === true;
    return { ...state, ...(loaded ? { loaded } : {}), ...(images ? { images } : {}), ...(contextTokens ? { contextTokens } : {}) };
  }
  function report() {
    for (const peer of peers.values()) reportTo(peer);
  }
  function reportTo(peer) {
    if (!peer.dexNet) return;
    const offered = Object.fromEntries([...states].map(([id, state]) => [
      id, enabled(id) && accepts(peer, id) ? offer(id, state) : { state: 'missing' },
    ]));
    send(peer, { type: 'state', catalogVersion: 2, artifacts, model: offered.nano, models: offered, efforts: Object.keys(EFFORT_TOKENS) });
  }

  // TIERS, BEST FIRST. A tier the manifest can serve here is `offered`; one whose engine and model
  // are on disk is `installed`. A TURN ONLY EVER STARTS AN INSTALLED TIER: the GPU pack is hundreds
  // of MB, and a turn that began its download would outlive the relay's patience. The better pack
  // arrives in the background (upgrade) and the next turn switches to it. Only when nothing installed
  // will start does a turn fetch an engine itself. A tier that failed here is passed over for a while:
  // a missing driver stays missing, but a game that held the card does not.
  const failed = new Map();
  const passedOver = (modelId, tier) => Date.now() < (failed.get(modelId + ':' + tier) || 0);
  const upgrading = new Map();
  const upgradeAborts = new Map();
  const downloadRetryAfter = new Map();
  const downloadFailures = new Map();
  const removing = new Set();
  const quant = modelId => modelId === 'nano' ? 'q3' : 'q4';

  async function tiers(modelId, hardware) {
    const { tiers: all } = await engines.get(modelId).capabilities({ hardware });
    const offered = all.filter(plan => plan.available && plan.download.state === 'ready' && !passedOver(modelId, plan.tier))
      .sort((a, b) => b.tier - a.tier);
    const installed = offered.filter(plan => plan.download.engineBytes === 0 && plan.download.modelBytes === 0);
    return { offered, installed };
  }

  function passOver(modelId, tier, error) {
    failed.set(modelId + ':' + tier, Date.now() + WARM_RETRY_MS);
    engines.get(modelId).stepDown?.(0);
    engines.get(modelId).note?.(`dexter: tier ${tier} passed over for now: ${error.message}`);
    log.error('[Dexter] tier', modelId, tier, 'passed over:', error.name);
  }

  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const before = starts;
      const disturbed = starting > 0;
      const snapshot = await hardware(true) ?? await engine.planningHardware?.();
      for (const [modelId, local] of engines) {
        if (modelId === downloadingModel) continue;
        try {
          const { offered, installed } = await tiers(modelId, snapshot);
          if (modelId === downloadingModel) continue;
          const bytes = await local.modelDownloadBytes(quant(modelId));
          const disk = await local.modelDownloadInfo?.(quant(modelId));
          if (modelId === downloadingModel) continue;
          // It is loading, or could run before another began to: that has not changed.
          if ((disturbed || starts !== before) && bytes === 0 && modelState(modelId).state === 'ready') continue;
          windows.set(modelId, installed[0]?.contextTokens);
          states.set(modelId, {
            state: local.endpoint() || (installed.length && bytes === 0) ? 'ready'
              : offered.length && disk?.fits !== false ? 'missing' : 'unsupported',
            ...(bytes > 0 ? { downloadBytes: disk?.remaining ?? bytes } : {}),
            ...(disk?.fits === false ? { reason: `Free up another ${Math.ceil((disk.remaining - disk.available - (disk.reclaimable || 0)) / 1e9)} GB of disk space.` }
              : !offered.length && bytes > 0 ? { reason: 'This desktop does not have enough available resources for this model.' } : {}),
          });
          const wanted = currentArtifact(modelId) && enabled(modelId) && (hosting.selected !== null || await local.modelWasDownloaded?.());
          if (offered.length && bytes === 0) void upgrade(modelId, snapshot);
          else if (offered.length && disk?.fits !== false && wanted && !downloading && !upgrading.size && Date.now() >= (downloadRetryAfter.get(modelId) || 0)) {
            downloadRetryAfter.set(modelId, Date.now() + 60000);
            void link.download(modelId, { automatic: true }).then(() => {
              downloadFailures.delete(modelId);
              downloadRetryAfter.delete(modelId);
            }).catch(error => {
              const failures = (downloadFailures.get(modelId) || 0) + 1;
              downloadFailures.set(modelId, failures);
              downloadRetryAfter.set(modelId, Date.now() + Math.min(WARM_RETRY_MS, 60000 * 2 ** Math.min(failures - 1, 5)));
              log.error('[Dexter] automatic model update:', modelId, error.name);
            });
          }
          if (installed.length && bytes === 0) await see(modelId);
        } catch (error) {
          log.error('[Dexter] model check:', modelId, error.name);
          if (modelId !== downloadingModel) states.set(modelId, { state: 'missing' });
        }
      }
      report();
      reconcileIdleModels();
    })().catch(error => log.error('[Dexter] hardware check:', error.name)).finally(() => { refreshing = null; });
    return refreshing;
  }

  /**
   * A model that can read pictures needs one more file. It arrives in the background, one model at
   * a time, and an idle engine that started without it makes way so the next turn can see.
   */
  let seeing = null;
  const seeAfter = new Map();
  async function see(modelId) {
    const local = engines.get(modelId);
    const missing = await local.visionMissing?.(quant(modelId)) ?? null;
    vision.set(modelId, missing === 0);
    if (missing === 0) {
      if (local.endpoint() && !local.sees() && !running.size && !leases.has(modelId)) {
        void allocate(async () => {
          if (!leases.has(modelId) && local.endpoint() && !local.sees()) await stopIdle(modelId);
        }).catch(error => log.error('[Dexter] vision restart:', modelId, error.name));
      }
      return;
    }
    if (!missing || !enabled(modelId) || seeing || downloading || removing.has(modelId) || Date.now() < (seeAfter.get(modelId) || 0)) return;
    const abort = new AbortController();
    seeing = { modelId, abort, done: local.installVision(quant(modelId), {
      signal: AbortSignal.any([abort.signal, lifecycle.signal, AbortSignal.timeout(2 * 60 * 60_000)]) }).then(() => {
      local.note?.('dexter: ' + modelId + ' can read pictures from its next start');
    }).catch(error => {
      if (abort.signal.aborted || lifecycle.signal.aborted) return;
      seeAfter.set(modelId, Date.now() + WARM_RETRY_MS);
      log.error('[Dexter] vision download:', modelId, error.name);
    }).finally(() => { seeing = null; if (!closed) void refresh(); }) };
  }

  /** Bring the best offered tier onto disk, in the background; turns keep using what is installed. */
  function upgrade(modelId, hardware) {
    if (upgrading.has(modelId) || removing.has(modelId) || closed || !enabled(modelId) || !currentArtifact(modelId)) return;
    const abort = new AbortController();
    upgradeAborts.set(modelId, abort);
    const local = engines.get(modelId);
    const work = (async () => {
      const { offered, installed } = await tiers(modelId, hardware);
      for (const plan of offered) {
        if (abort.signal.aborted) return;
        if (installed.some(row => row.tier === plan.tier)) return;   // the best reachable tier is already here
        try {
          const done = await local.install(plan.tier, { hardware,
            signal: AbortSignal.any([abort.signal, lifecycle.signal, AbortSignal.timeout(24 * 60 * 60_000)]) });
          local.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement}); the next turn uses it`);
          return;
        } catch (error) {
          if (abort.signal.aborted) return;
          passOver(modelId, plan.tier, error);
        }
      }
    })().catch(error => log.error('[Dexter] upgrade:', error.name)).finally(() => {
      upgrading.delete(modelId);
      upgradeAborts.delete(modelId);
    });
    upgrading.set(modelId, work);
  }

  /** The endpoint for a turn: the best INSTALLED tier, switching up between turns, falling back on failure. */
  async function prepare(modelId, signal) {
    signal.throwIfAborted();
    const local = engines.get(modelId);
    const { offered, installed } = await tiers(modelId);
    const current = local.endpoint() ? local.status().tier : null;
    if (current !== null && (!installed.length || installed[0].tier <= current)) return local.endpoint();
    // The weights are here and only an engine is missing: fetch it now rather than fail this turn.
    const fetchable = offered.filter(plan => !installed.includes(plan) && plan.download.modelBytes === 0);
    for (const plan of [...installed, ...fetchable]) {
      try {
        if (fetchable.includes(plan)) await local.install(plan.tier, { signal });
        await startEngine(local, plan.tier, { signal, installedOnly: true });
        signal.throwIfAborted();
        const status = local.status();
        local.note?.(`dexter: running tier ${status.tier} on ${status.placement || 'the CPU'}, ${status.contextTokens} tokens of context`);
        report();
        return local.endpoint();
      } catch (error) {
        if (signal.aborted) throw error;
        passOver(modelId, plan.tier, error);
      }
    }
    throw Object.assign(Error('model cannot start'), { sentence: 'This desktop no longer has enough resources to run the selected Dexter model.' });
  }

  async function stopIdle(id) {
    await engines.get(id).stop();
    lastUsed.delete(id);
    trimmed.delete(id);
    report();
  }

  /** Give back cards that are no longer permitted. A model in the middle of a reply finishes first. */
  async function releaseGpus() {
    for (const id of idleModels()) if (engines.get(id).usesDisallowedGpu?.()) await stopIdle(id);
  }

  function idleModels(except) {
    return [...engines].filter(([id, local]) => id !== except && !leases.has(id) && local.endpoint())
      .map(([id]) => id).sort((a, b) => (lastUsed.get(a) || 0) - (lastUsed.get(b) || 0));
  }

  /** Free memory as if none of our models were loaded. */
  async function wholeDesktop() {
    const whole = await hardware(true);
    if (whole && ![...engines.values()].some(local => local.endpoint())) ramBudget = whole.ramFree;
    return whole && { ...whole, ramFree: Math.min(whole.ramFree, ramBudget ?? Infinity) };
  }

  /** Start a model beside the loaded ones, long enough for `need` tokens. null when it cannot. */
  async function share(id, signal, need) {
    const local = engines.get(id);
    const whole = await wholeDesktop();
    if (!whole || !local.hostingPlans || Date.now() < (shareAfter.get(id) || 0)) return null;
    const best = (await tiers(id, whole)).installed[0];
    if (!best) return null;
    const loaded = [...engines].filter(([other, peer]) => other !== id && peer.endpoint())
      .sort(([a], [b]) => (lastUsed.get(b) || 0) - (lastUsed.get(a) || 0));
    const peers = await Promise.all(loaded.map(async ([other, peer]) =>
      ({ id: other, local: peer, cost: await peer.hostingAllocation(), busy: leases.has(other),
        tier: peer.status().tier, need: lastNeed.get(other) })));
    const found = await arrange(local, { tier: best.tier, need }, whole, peers);
    if (!found) return null;
    signal.throwIfAborted();
    for (const other of found.evict) await stopIdle(other);
    for (const hostingPlan of found.plans) {
      signal.throwIfAborted();
      try {
        await startEngine(local, hostingPlan.plan.tier, { signal, installedOnly: true, hostingPlan, hostingHardware: () => hardware(false) });
        signal.throwIfAborted();
        if (local.endpoint()) {
          // An engine that had to start even shorter than planned would only do so again.
          const { plan, alone } = hostingPlan;
          if (plan.ctx < alone && local.status().contextTokens >= plan.ctx) trimmed.set(id, alone);
          report();
          return local.endpoint();
        }
      } catch (error) {
        if (signal.aborted) throw error;
        log.error('[Dexter] cohosting:', id, error.name);
      }
    }
    shareAfter.set(id, Date.now() + WARM_RETRY_MS);
    return null;
  }

  // The allocator owns starts, stops and lease creation. Streaming runs outside it, so a second
  // model can answer concurrently. Only an idle engine may be evicted to make room.
  async function acquire(id, signal, need = 0, peer = null) {
    for (;;) {
      const result = await allocate(async () => {
        signal.throwIfAborted();
        if (!enabled(id) || !accepts(peer, id)) {
          throw Object.assign(Error('not ready'), { sentence: 'This desktop is not offering the selected Dexter model.' });
        }
        if (modelState(id).state !== 'ready') {
          throw Object.assign(Error('not ready'), { sentence: 'Dexter’s model is not downloaded on this device yet.' });
        }
        await releaseGpus();
        const others = [...engines].some(([other, local]) => other !== id && local.endpoint());
        if (trimmed.has(id) && engines.get(id).endpoint() && need > engines.get(id).status().contextTokens) await stopIdle(id);
        // A trimmed model with the desktop to itself stays as it is until a conversation outgrows it.
        let endpoint = others || trimmed.has(id) ? engines.get(id).endpoint() : null;
        if (!endpoint) trimmed.delete(id);
        if (!endpoint && others) endpoint = await share(id, signal, need);
        if (!endpoint) {
          // It needs the desktop to itself. A model in the middle of a reply finishes first.
          if (leases.size) return { waiting: waitForRelease(signal) };
          for (const other of idleModels(id)) await stopIdle(other);
          if (!engines.get(id).endpoint()) await wholeDesktop();
          endpoint = await prepare(id, signal);
        }
        if (!endpoint) throw Error('engine did not start');
        leases.add(id);
        lastUsed.set(id, Date.now());
        return { endpoint };
      });
      if (result.endpoint) return result.endpoint;
      await result.waiting;
    }
  }

  /** Unload idle models this desktop no longer offers, or that hold a card it may no longer use. */
  function reconcileIdleModels() {
    if (closed || !connected()) return;
    if (reconciling) { reconcilePending = true; return; }
    const signal = lifecycle.signal;
    reconciling = allocate(async () => {
      if (signal.aborted) return;
      for (const id of idleModels()) if (!enabled(id)) await stopIdle(id);
      await releaseGpus();
    }).catch(error => {
      if (!signal.aborted) log.error('[Dexter] idle models:', error.name);
    }).finally(() => {
      reconciling = null;
      if (reconcilePending) {
        reconcilePending = false;
        reconcileIdleModels();
      }
    });
  }

  /** Whether the engine that was answering is gone; if so its next start is smaller, or another tier's. */
  async function crashed(modelId, endpoint, tier) {
    const local = engines.get(modelId);
    // The connection drops a moment before the process is seen to have ended.
    for (let wait = 0; wait < 20 && local.endpoint()?.baseUrl === endpoint.baseUrl; wait += 1) await new Promise(r => setTimeout(r, 100));
    if (local.endpoint()?.baseUrl === endpoint.baseUrl) return false;
    if (!local.stepDown?.(Date.now() + WARM_RETRY_MS) && tier != null) passOver(modelId, tier, Error('it stopped while answering'));
    local.note?.('dexter: the engine stopped while answering; it starts smaller next');
    return true;
  }

  function complete(peer, id, body, modelId = 'nano', effort = 'off') {
    if (peer.turns.has(id)) return;
    const requester = peer.ws;
    const respond = message => { if (requester === peer.ws) send(peer, message); };
    const abort = new AbortController();
    peer.turns.set(id, abort);
    running.add(abort);
    const stuck = new AbortController();
    const signal = AbortSignal.any([abort.signal, stuck.signal, AbortSignal.timeout(60 * 60_000)]);
    // Each engine has one slot. Different engines can run independent turns.
    let leased = false;
    let heard = 0;
    let said = Date.now();
    const say = data => { said = Date.now(); respond({ type: 'chunk', id, data }); };
    const alive = setInterval(() => {
      if (heard && Date.now() - heard > STUCK_MS) stuck.abort(Error('engine stuck'));
      else if (Date.now() - said >= ALIVE_MS && !signal.aborted) say(ALIVE);
    }, ALIVE_MS / 4);
    alive.unref?.();
    const turn = (modelTurns.get(modelId) || Promise.resolve()).then(async () => {
      signal.throwIfAborted();
      const tools = Array.isArray(body?.tools) ? body.tools : [];
      let shown = false;
      let share = 1;
      let least = 0;
      for (let attempt = 1; ; attempt += 1) {
        const need = contextNeeded(body?.messages, tools, effort, modelId.startsWith('ultra-'));
        lastNeed.set(modelId, need);
        const endpoint = await acquire(modelId, signal, Math.max(need, least), peer);
        leased = true;
        const status = engines.get(modelId).status();
        const contextTokens = status.contextTokens || 4096;
        const thinking = thinkingTokens(effort, contextTokens);
        heard = Date.now();
        try {
          await streamLocal(endpoint, promptMessages(body?.messages, contextTokens - thinking, tools, modelId.startsWith('ultra-'), share), tools,
            { reply: replyTokens(contextTokens), thinking, modelId, effort }, signal, data => {
            heard = Date.now();
            shown ||= speaks(data);
            if (!signal.aborted) say(data);
          });
          break;
        } catch (error) {
          if (signal.aborted) throw error;
          // The next start must not repeat the one that died, whoever asks for it.
          const died = !error.tooLong && await crashed(modelId, endpoint, status.tier);
          if (shown || attempt === TURN_ATTEMPTS || !(died || error.tooLong)) throw error;
          // A shortened model gets its full length back before anything is cut.
          if (error.tooLong && trimmed.has(modelId)) least = trimmed.get(modelId);
          else if (error.tooLong) share *= 0.7;
          log.error('[Dexter] starting the turn over:', modelId, died ? 'engine stopped' : 'too long');
          leases.delete(modelId);
          leased = false;
        } finally { heard = 0; }
      }
      if (!signal.aborted) {
        respond({ type: 'done', id });
        peer.answers += 1;
        peer.answeredAt = Date.now();
      }
    }).catch(error => {
      if (abort.signal.aborted) return;
      log.error('[Dexter] local turn:', error.name, error.code || '');
      respond({ type: 'error', id, message: error.sentence || 'Dexter could not finish the reply on this device.' });
    }).finally(async () => {
      clearInterval(alive);
      if (stuck.signal.aborted) await stopIdle(modelId).catch(() => {});
      if (leased) leases.delete(modelId);
      if (modelTurns.get(modelId) === turn) modelTurns.delete(modelId);
      running.delete(abort);
      if (peer.turns.get(id) === abort) peer.turns.delete(id);
      wake();
      if (!running.size) reconcileIdleModels();
    });
    modelTurns.set(modelId, turn);
  }

  /** The server expects turns on this model next: load it now. A turn in progress is never cut off. */
  function expect(modelId) {
    if (running.size || !enabled(modelId) || modelState(modelId).state !== 'ready' || engines.get(modelId).endpoint()) return;
    const signal = lifecycle.signal;
    void acquire(modelId, signal, lastNeed.get(modelId)).then(() => { leases.delete(modelId); wake(); })
      .catch(error => { if (!signal.aborted) log.error('[Dexter] early load:', modelId, error.name); });
  }

  // STOPPING IS THE DESKTOP'S OWN DECISION (Owen, 2026-12-28). It serves nothing from that moment,
  // reachable or not, and the credential is kept only until the server has been told.
  const LEAVING_DAYS = 7;
  function farewell(peer) {
    send(peer, { type: 'unregister' });
    clearTimeout(peer.farewell);
    // A server from before this message never answers it.
    peer.farewell = setTimeout(() => released(peer), 10000);
    peer.farewell.unref?.();
  }
  function released(peer) {
    if (peers.get(peer.origin) !== peer) return;
    peer.leaving = 0;
    peer.token = '';
    keep(peer.origin, null);
    if (!peer.cookie) return forget(peer);
    drop(peer)?.close();
    connect(peer);
  }

  function receive(peer, raw) {
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message?.type === 'credential' && typeof message.token === 'string' && message.token) {
      peer.token = message.token;
      keep(peer.origin, peer.leaving ? { token: message.token, leaving: peer.leaving } : message.token);
      return;
    }
    if (peer.leaving) {
      if (message?.type === 'dexnet') farewell(peer);
      else if (message?.type === 'unregistered') released(peer);
      return;
    }
    if (message?.type === 'dexnet') {
      peer.dexNet = message.catalogVersion === 2;
      peer.expected = message.artifacts ?? null;
      const mismatch = peer.expected && Object.entries(peer.expected).filter(([id, artifact]) => artifacts[id] !== artifact);
      if (mismatch?.length) {
        const key = JSON.stringify(mismatch);
        if (key !== lastCatalogMismatch) { lastCatalogMismatch = key; onCatalogMismatch?.(); }
      }
      reportTo(peer);
      return;
    }
    if (!peer.dexNet) return;
    if (message?.type === 'expect' && engines.has(message.modelId)) expect(message.modelId);
    else if (message?.type === 'complete' && typeof message.id === 'string') complete(peer, message.id, message.body, message.modelId, message.effort);
    else if (message?.type === 'cancel') peer.turns.get(String(message.id))?.abort();
    else if (message?.type === 'registered') peer.registration?.(message.ok === true);
  }

  function keep(origin, token) {
    (async () => saveCredential?.(origin, token))().catch(error => log.error('[Dexter] node credential:', error.name));
  }

  function connect(peer) {
    clearTimeout(peer.retry);
    if (closed || peers.get(peer.origin) !== peer || !serverRequest(peer.origin, peer.origin)) return;
    const url = new URL('/api/dexter/device', peer.origin);
    if (deviceId) url.searchParams.set('device', deviceId);
    if (deviceId && deviceName) url.searchParams.set('name', deviceName);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const { token, cookie } = peer;
    let opened;
    try { opened = socket(url.href, token ? { token } : { cookie }); }
    catch (error) { log.error('[Dexter] link:', error.name); return schedule(peer); }
    peer.ws = opened;
    peer.dexNet = false;
    peer.expected = null;
    opened.addEventListener('open', () => {
      if (peer.ws !== opened) return;
      peer.failures = 0;
      peer.connectedAt = Date.now();
      if (lifecycle.signal.aborted) lifecycle = new AbortController();
      report();
      void refresh();
      clearInterval(refreshTimer);
      refreshTimer = setInterval(() => { if (!running.size) void refresh(); }, 15000);
      refreshTimer.unref?.();
    });
    opened.addEventListener('message', event => { if (peer.ws === opened) receive(peer, event.data); });
    opened.addEventListener('close', event => {
      if (peer.ws !== opened) return;
      drop(peer);
      if (event?.code === 4401 && token) {
        // The node was removed. An unlocked window may still connect, and can be added again.
        peer.token = '';
        peer.leaving = 0;
        keep(peer.origin, null);
        if (peer.cookie) connect(peer);
        else forget(peer);
        return;
      }
      schedule(peer);
    });
    opened.addEventListener('error', () => {});
  }
  function schedule(peer) {
    if (closed || peers.get(peer.origin) !== peer) return;
    // A server that has been away for a minute is asked once a minute.
    peer.failures += 1;
    peer.retry = setTimeout(() => connect(peer), peer.failures > 12 ? 60000 : 5000);
    peer.retry.unref?.();
  }
  /** End what one connection was doing. What it shared with the others goes on while one is open. */
  function drop(peer) {
    const current = peer.ws;
    peer.ws = null;
    clearTimeout(peer.farewell);
    peer.registration?.(false);
    for (const abort of peer.turns.values()) abort.abort();
    if (!connected()) {
      lifecycle.abort();
      clearInterval(refreshTimer);
    }
    return current;
  }
  function forget(peer) {
    clearTimeout(peer.retry);
    peers.delete(peer.origin);
    session++;
    drop(peer)?.close();
    if (!peers.size) void link.stop();
  }
  function add(origin, signIn) {
    if (closed) {
      closed = false;
      session++;
      lifecycle.abort();
      lifecycle = new AbortController();
      hosting = settings(readHosting?.(), engines);
      applyGpus();
    }
    const peer = { origin, token: '', cookie: '', ws: null, retry: null, failures: 0, dexNet: false,
      expected: null, registration: null, turns: new Map(),
      leaving: 0, farewell: null, connectedAt: 0, answers: 0, answeredAt: 0, ...signIn };
    peers.set(origin, peer);
    connect(peer);
  }

  const link = {
    /**
     * The window is unlocked on `server()`. A node already signed in there, and a page that reloads
     * on the same session, keep their open socket.
     */
    start(cookie) {
      const origin = server();
      if (!origin) return;
      const peer = peers.get(origin);
      if (!peer) return add(origin, { cookie });
      const same = peer.cookie === cookie;
      peer.cookie = cookie;
      if (peer.ws && (peer.token || same)) return;
      session++;
      drop(peer)?.close();
      connect(peer);
    },
    /** Serve the servers this desktop is a node of, whatever the window shows: `{origin: token}`. */
    resume(nodes) {
      for (const [origin, saved] of Object.entries(nodes)) {
        if (!saved || peers.has(origin)) continue;
        const { token, leaving = 0 } = typeof saved === 'string' ? { token: saved } : saved;
        // A server that has not answered in a week is not coming back for this.
        if (leaving && Date.now() - leaving > LEAVING_DAYS * 86400_000) keep(origin, null);
        else if (token) add(origin, { token, leaving });
      }
    },
    /** Every server this desktop is a node of, for its owner to read. */
    nodes: () => [...peers.values()].filter(peer => peer.token).map(peer => ({
      origin: peer.origin,
      state: peer.leaving ? 'leaving' : live(peer) ? 'connected' : 'away',
      connectedAt: live(peer) ? peer.connectedAt : 0,
      answering: peer.turns.size, answers: peer.answers, answeredAt: peer.answeredAt,
      models: [...states].filter(([id, state]) => state.state === 'ready' && enabled(id) && accepts(peer, id)).map(([id]) => id),
    })),
    /**
     * Stop being a node of one server without opening it. True once that server has been told;
     * false when it could not be reached yet, and it is then told the next time it can be.
     */
    async leaveNode(origin) {
      const peer = peers.get(origin);
      if (!peer?.token) throw Error('This desktop is not a node of that e-server.');
      if (!peer.leaving) {
        peer.leaving = Date.now();
        peer.dexNet = false;
        keep(origin, { token: peer.token, leaving: peer.leaving });
        for (const abort of peer.turns.values()) abort.abort();
        if (live(peer)) farewell(peer);
        else if (!peer.ws) { peer.failures = 0; connect(peer); }
      }
      for (let waited = 0; peer.leaving && waited < 6000; waited += 100) await new Promise(done => setTimeout(done, 100));
      return !peer.leaving;
    },
    /** The window has left its server. Servers this desktop is a node of are still served. */
    leave() {
      for (const peer of [...peers.values()]) {
        peer.cookie = '';
        if (!peer.token) forget(peer);
      }
    },
    /** Whether this desktop is a node of any server. */
    serving: () => [...peers.values()].some(peer => !!peer.token && !peer.leaving),
    /** Whether a reply is being written here now. */
    answering: () => running.size > 0,
    /** Close every connection, stop any running turn, and release the engine (and its VRAM). */
    stop() {
      closed = true;
      lifecycle.abort();
      downloadAbort?.abort();
      session++;
      clearInterval(refreshTimer);
      const open = [...peers.values()];
      peers.clear();
      for (const peer of open) {
        clearTimeout(peer.retry);
        drop(peer)?.close();
      }
      return allocate(() => Promise.all([...engines.values()].map(local => local.stop())))
        .catch(error => log.error('[Dexter] engine shutdown:', error.name));
    },
    /** Download the model (the locked page's button). Resolves when it is ready. */
    async download(modelId = 'nano', { automatic = false } = {}) {
      if (!automatic && !accepts(here(), modelId)) throw Error('Update e-app to install this model version.');
      const local = engines.get(modelId);
      if (!local) throw Error('This model is unavailable on this desktop');
      if (downloading) {
        if (downloadingModel === modelId) return downloading;
        throw Error('Another model is downloading on this desktop');
      }
      if (removing.has(modelId)) throw Error('This model is being deleted from this desktop');
      if (deviceId && modelState(modelId).state === 'ready') return;
      downloadingModel = modelId;
      downloadAbort = new AbortController();
      const signal = AbortSignal.any([downloadAbort.signal, AbortSignal.timeout(24 * 60 * 60_000)]);
      downloading = (async () => {
        states.set(modelId, { state: 'downloading', progress: 0 });
        onDownload?.(0);
        report();
        try {
          const snapshot = await hardware(true) ?? undefined;
          const { offered } = await tiers(modelId, snapshot);
          let done = null;
          for (const plan of offered) {
            signal.throwIfAborted();
            try { done = await local.install(plan.tier, { hardware: snapshot, signal }); break; }
            catch (error) {
              if (automatic) log.error('[Dexter] model update:', modelId, error.name);
              else log.error('[Dexter] model download:', modelId, error.name);
            }
          }
          if (!done) throw Error('no tier could be installed on this computer');
          local.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement})`);
        } finally {
          await refreshing;
          downloading = null;
          downloadingModel = null;
          downloadAbort = null;
          onDownload?.(null);
          await refresh();
        }
      })();
      return downloading;
    },
    /** Delete a downloaded model. Refused while it is answering or downloading. */
    async remove(modelId) {
      const local = engines.get(modelId);
      if (!local) throw Error('This model is unavailable on this desktop');
      if (removing.has(modelId) || downloadingModel === modelId || modelTurns.has(modelId) || savingHosting) {
        throw Error('This model is in use on this desktop');
      }
      removing.add(modelId);
      try {
        // A background engine upgrade would download the model again after it is deleted.
        upgradeAborts.get(modelId)?.abort();
        if (seeing?.modelId === modelId) { seeing.abort.abort(); await seeing.done; }
        await upgrading.get(modelId);
        await allocate(async () => {
          // A turn can arrive while this waits for the allocator.
          if (leases.has(modelId)) throw Error('This model is in use on this desktop');
          states.set(modelId, { state: 'missing' });
          report();
          await local.removeModel(quant(modelId));
          vision.delete(modelId);
          shareAfter.delete(modelId);
          trimmed.delete(modelId);
          lastNeed.delete(modelId);
          lastUsed.delete(modelId);
        });
        if (hosting.selected?.includes(modelId)) {
          const next = { ...hosting, selected: hosting.selected.filter(id => id !== modelId) };
          hosting = next;
          await saveHosting?.(next);
        }
      } finally {
        // A check that began before the deletion may still hold the old answer.
        await refreshing;
        removing.delete(modelId);
        await refresh();
      }
    },
    async register({ required = true, modelId = 'nano' } = {}) {
      const peer = here();
      await this.download(modelId);
      if (closed || !peer || here() !== peer) throw Error('The e-server connection changed');
      if (!peer.dexNet && !required) return;
      if (!deviceId || !peer.dexNet || !live(peer) || peer.registration) throw Error('DexNet is unavailable');
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => peer.registration?.(false), 10000);
        peer.registration = ok => {
          clearTimeout(timeout);
          peer.registration = null;
          if (ok) resolve();
          else reject(Error('DexNet registration failed'));
        };
        send(peer, { type: 'register' });
      });
    },
    /** The engine's install progress. */
    progress({ kind, received, total }, modelId = 'nano') {
      // The model's progress is the download a person waits for; an engine pack arriving in the
      // background behind a ready model is not, so it never turns a ready Dexter into a progress bar.
      if (kind === 'model' && downloadingModel === modelId && total > 0) {
        const progress = Math.min(1, received / total);
        states.set(modelId, { state: 'downloading', progress });
        onDownload?.(progress);
        report();
      }
    },
    state: () => modelState('nano'),
    localModels: () => Object.fromEntries([...states].map(([id, state]) => [id,
      accepts(here(), id) ? state : { state: 'update-required', reason: 'Update e-app to install this model version.' }])),
    hostingStatus: () => ({ ...hosting, mode: MODE, available: MODE, effective: MODE,
      cards: cards.map(card => ({ ...card, allowed: hosting.gpus === null || hosting.gpus.includes(card.id) })) }),
    async setHosting(value) {
      if (closed || !live(here())) throw Error('Connect to your e-server first');
      if (savingHosting) throw Error('Hosting settings are already being saved on this desktop');
      if (!value || (value.selected !== null && (!Array.isArray(value.selected)
            || value.selected.length > engines.size || value.selected.some(id => !engines.has(id))))
          || (value.gpus != null && (!Array.isArray(value.gpus) || value.gpus.length > 64
            || value.gpus.some(id => typeof id !== 'string' || id.length > 200)))) {
        throw Error('Invalid DexNet hosting settings');
      }
      savingHosting = true;
      try {
        // A page from before this setting does not send it: keep what is saved.
        const next = settings({ ...value, gpus: value.gpus === undefined ? hosting.gpus : value.gpus }, engines);
        const expectedSession = session;
        await saveHosting?.(next);
        if (session !== expectedSession) throw Error('The e-server connection changed');
        if (String(next.gpus) !== String(hosting.gpus)) failed.clear();
        const wasEnabled = downloadingModel && enabled(downloadingModel);
        hosting = next;
        if (wasEnabled && downloadingModel && !enabled(downloadingModel)) downloadAbort?.abort();
        applyGpus();
        shareAfter.clear();
        report();
        wake();
        reconcileIdleModels();
        void refresh();
      } finally {
        savingHosting = false;
      }
    },
  };
  return link;
}

/** Whether a frame is the Harness client inside the e-server's own shell. */
function isHarnessFrame(contents, frame, serverOrigin, frameUrl = frame?.url) {
  const parent = frame?.parent;
  if (!parent || parent.origin !== serverOrigin || parent.parent !== contents.mainFrame ||
      !serverRequest(frameUrl, serverOrigin)) return false;
  const parentPath = new URL(parent.url).pathname;
  if (!/^\/agent\/harness(?:\/|$)/.test(parentPath) && parentPath !== '/system/file-storage') return false;
  const url = new URL(frameUrl);
  return url.origin === serverOrigin ? url.pathname.startsWith('/_agent-harness/') : url.pathname === '/';
}

module.exports = { createDexterLink, promptMessages, isHarnessFrame };
