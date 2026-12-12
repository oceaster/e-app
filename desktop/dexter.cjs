'use strict';
// DEXTER'S MODEL, ANSWERED BY THIS DEVICE.
//
// His conversation is an ordinary Agent Harness conversation stored on the e-server, one per
// person, shown by the same view as every agent. Only his model runs here: this module keeps one
// socket open to the server (`/api/dexter/device`, authenticated by the app's own session cookie),
// tells it whether the model is downloaded, and answers each `complete` request by running the
// local engine and streaming its `data:` payloads back. No transcript is kept on this device.
//
// Protocol (the server's core/dexter_devices.py owns it):
//   device -> server  {type:'state', model:{state, progress?}} | {type:'chunk', id, data}
//                     | {type:'done', id} | {type:'error', id, message}
//   server -> device  {type:'complete', id, body} | {type:'cancel', id}
const { serverRequest } = require('./security.cjs');

const RESERVE_TOKENS = 1536;
const MAX_REPLY_TOKENS = 1024;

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
function promptMessages(messages, contextTokens, tools) {
  const list = (Array.isArray(messages) ? messages : []).map(localMessage).filter(Boolean);
  const system = list[0]?.role === 'system' ? list.shift() : null;
  const turns = [];
  for (const message of list) {
    if (message.role === 'system') message.role = 'user';
    if (message.role === 'user' || !turns.length) turns.push([]);
    const turn = turns.at(-1);
    // A result whose call is gone would break the model's chat template.
    if (message.role === 'tool' && !turn.some(m => m.tool_calls?.some(call => call.id === message.tool_call_id))) continue;
    turn.push(message);
  }
  let budget = Math.max(0, contextTokens - RESERVE_TOKENS - (tools?.length ? tokens(JSON.stringify(tools)) : 0));
  const latest = turns.at(-1) || [];
  let head = null;
  if (system) {
    const room = Math.max(0, budget - tokens(latest[0]?.content ?? ''));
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
const size = messages => messages.reduce((sum, message) => sum + 8 + tokens(message.content)
  + (message.tool_calls ? tokens(JSON.stringify(message.tool_calls)) : 0), 0);

/** The start of a text in at most this many UTF-8 bytes, never half a character. */
const cut = (text, bytes) => Buffer.from(text).subarray(0, bytes).toString('utf8').replace(/�$/, '');

/** One of the server's messages as the local engine takes it, or null for one it cannot use. */
function localMessage(message) {
  if (!message || typeof message !== 'object') return null;
  const content = typeof message.content === 'string' ? message.content : null;
  if (message.role === 'assistant' && Array.isArray(message.tool_calls) && message.tool_calls.length)
    return { role: 'assistant', content: content ?? '', tool_calls: message.tool_calls };
  if (content === null) return null;
  if (message.role === 'tool') return { role: 'tool', tool_call_id: String(message.tool_call_id ?? ''), content };
  return { role: ['assistant', 'system'].includes(message.role) ? message.role : 'user', content };
}

/** Run one completion on the local engine, passing each SSE `data:` payload to `onData`. */
async function streamLocal(endpoint, messages, tools, signal, onData) {
  const response = await fetch(endpoint.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + endpoint.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'dexter', messages, stream: true, max_tokens: MAX_REPLY_TOKENS,
      ...(tools.length ? { tools } : {}),
      chat_template_kwargs: { enable_thinking: false },
    }),
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body) throw Error('Local inference returned HTTP ' + response.status);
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

/**
 * The link. `socket(url, cookie)` opens an authenticated WebSocket (main.cjs's feedSocket); `server()`
 * names the connected e-server or '' when there is none.
 */
function createDexterLink({ engine, models = {}, server, socket, deviceId, log = console }) {
  const engines = new Map(Object.entries({ lite: engine, ...models }));
  const states = new Map([...engines.keys()].map(id => [id, { state: 'missing' }]));
  const modelState = id => states.get(id) || { state: 'unsupported' };
  let ws = null;
  let retry = null;
  let closed = true;
  let downloading = null;
  let downloadingModel = null;
  let refreshing = null;
  let refreshTimer = null;
  let residentModel = 'lite';
  let serving = Promise.resolve();
  let key = '';
  let registration = null;
  let session = 0;
  let dexNet = false;
  const running = new Map();

  function send(value) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(value));
  }
  function report() {
    const offered = Object.fromEntries([...states].map(([id, state]) => [
      id, state.state === 'ready' && engines.get(id).endpoint() ? { ...state, loaded: true } : state,
    ]));
    send({ type: 'state', model: modelState('lite'), models: offered });
  }

  // TIERS, BEST FIRST. A tier the manifest can serve here is `offered`; one whose engine and model
  // are on disk is `installed`. A TURN ONLY EVER STARTS AN INSTALLED TIER: the GPU pack is hundreds
  // of MB, and a turn that began its download would outlive the relay's patience. The better pack
  // arrives in the background (upgrade) and the next turn switches to it. A tier that failed here
  // (a CUDA engine with no usable driver, say) is passed over for the rest of this launch.
  const failed = new Set();
  const upgrading = new Map();

  async function tiers(modelId, hardware) {
    const { tiers: all } = await engines.get(modelId).capabilities({ hardware });
    const offered = all.filter(plan => plan.available && plan.download.state === 'ready' && !failed.has(modelId + ':' + plan.tier))
      .sort((a, b) => b.tier - a.tier);
    const installed = offered.filter(plan => plan.download.engineBytes === 0 && plan.download.modelBytes === 0);
    return { offered, installed };
  }

  function passOver(modelId, tier, error) {
    failed.add(modelId + ':' + tier);
    engines.get(modelId).note?.(`dexter: tier ${tier} passed over for this launch: ${error.message}`);
    log.error('[Dexter] tier', modelId, tier, 'passed over:', error.name);
  }

  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const hardware = await engines.get(residentModel)?.planningHardware?.();
      for (const [modelId, local] of engines) {
        if (modelId === downloadingModel) continue;
        try {
          const { offered, installed } = await tiers(modelId, hardware);
          if (modelId === downloadingModel) continue;
          const bytes = await local.modelDownloadBytes(modelId === 'lite' ? 'q3' : 'q4');
          if (modelId === downloadingModel) continue;
          states.set(modelId, {
            state: local.endpoint() || (installed.length && bytes === 0) ? 'ready'
              : offered.length ? 'missing' : 'unsupported',
          });
          if (offered.length && bytes === 0) void upgrade(modelId, hardware);
        } catch (error) {
          log.error('[Dexter] model check:', modelId, error.name);
          if (modelId !== downloadingModel) states.set(modelId, { state: 'missing' });
        }
      }
      report();
    })().catch(error => log.error('[Dexter] hardware check:', error.name)).finally(() => { refreshing = null; });
    return refreshing;
  }

  /** Bring the best offered tier onto disk, in the background; turns keep using what is installed. */
  function upgrade(modelId, hardware) {
    if (upgrading.has(modelId) || closed) return;
    const local = engines.get(modelId);
    const work = (async () => {
      const { offered, installed } = await tiers(modelId, hardware);
      for (const plan of offered) {
        if (installed.some(row => row.tier === plan.tier)) return;   // the best reachable tier is already here
        try {
          const done = await local.install(plan.tier, { signal: AbortSignal.timeout(2 * 60 * 60_000) });
          local.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement}); the next turn uses it`);
          return;
        } catch (error) {
          passOver(modelId, plan.tier, error);
        }
      }
    })().catch(error => log.error('[Dexter] upgrade:', error.name)).finally(() => upgrading.delete(modelId));
    upgrading.set(modelId, work);
  }

  /** The endpoint for a turn: the best INSTALLED tier, switching up between turns, falling back on failure. */
  async function prepare(modelId, signal) {
    signal.throwIfAborted();
    const local = engines.get(modelId);
    if (residentModel !== modelId) {
      await engines.get(residentModel)?.stop();
      residentModel = modelId;
      report();
    }
    const { installed } = await tiers(modelId);
    const current = local.endpoint() ? local.status().tier : null;
    if (current !== null && (!installed.length || installed[0].tier <= current)) return local.endpoint();
    for (const plan of installed) {
      try {
        await local.start(plan.tier, { signal, installedOnly: true });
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

  function complete(id, body, modelId = 'lite') {
    if (running.has(id)) return;
    const requester = ws;
    const respond = message => { if (requester === ws) send(message); };
    const abort = new AbortController();
    running.set(id, abort);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15 * 60_000)]);
    // Hold the model until streaming has settled. A different queued request may then swap it.
    serving = serving.then(async () => {
      signal.throwIfAborted();
      if (modelState(modelId).state !== 'ready') {
        throw Object.assign(Error('not ready'), { sentence: 'Dexter’s model is not downloaded on this device yet.' });
      }
      const endpoint = await prepare(modelId, signal);
      if (!endpoint) throw Error('engine did not start');
      const contextTokens = engines.get(modelId).status().contextTokens || 4096;
      const tools = Array.isArray(body?.tools) ? body.tools : [];
      await streamLocal(endpoint, promptMessages(body?.messages, contextTokens, tools), tools, signal, data => {
        if (!signal.aborted) respond({ type: 'chunk', id, data });
      });
      if (!signal.aborted) respond({ type: 'done', id });
    }).catch(error => {
      if (abort.signal.aborted) return;
      log.error('[Dexter] local turn:', error.name, error.code || '');
      respond({ type: 'error', id, message: error.sentence || 'Dexter could not finish the reply on this device.' });
    }).finally(() => running.delete(id));
  }

  function receive(raw) {
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message?.type === 'complete' && typeof message.id === 'string') complete(message.id, message.body, message.modelId);
    else if (message?.type === 'cancel') running.get(String(message.id))?.abort();
    else if (message?.type === 'dexnet') dexNet = true;
    else if (message?.type === 'registered') registration?.(message.ok === true);
  }

  function connect() {
    clearTimeout(retry);
    const origin = server();
    if (closed || !origin || !serverRequest(origin, origin)) return;
    const url = new URL('/api/dexter/device', origin);
    if (deviceId) url.searchParams.set('device', deviceId);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    let opened;
    try { opened = socket(url.href, key); } catch (error) { log.error('[Dexter] link:', error.name); return schedule(); }
    ws = opened;
    dexNet = false;
    opened.addEventListener('open', () => {
      if (ws === opened) {
        report();
        void refresh();
        clearInterval(refreshTimer);
        refreshTimer = setInterval(() => { if (!running.size) void refresh(); }, 15000);
        refreshTimer.unref?.();
      }
    });
    opened.addEventListener('message', event => { if (ws === opened) receive(event.data); });
    opened.addEventListener('close', () => {
      if (ws !== opened) return;
      ws = null;
      clearInterval(refreshTimer);
      registration?.(false);
      for (const abort of running.values()) abort.abort();
      schedule();
    });
    opened.addEventListener('error', () => {});
  }
  function schedule() {
    if (!closed) retry = setTimeout(connect, 5000);
  }

  return {
    /**
     * Open the link for this session cookie. The same cookie keeps the open socket (a page
     * reload is not a new connection); a new one replaces it.
     */
    start(cookie) {
      if (!closed && cookie === key && ws) return;
      if (closed || cookie !== key) {
        session++;
        for (const abort of running.values()) abort.abort();
      }
      closed = false; key = cookie;
      const previous = ws; ws = null; previous?.close();
      connect();
    },
    /** Close the link, stop any running turn, and release the engine (and its VRAM). */
    stop() {
      closed = true;
      session++;
      registration?.(false);
      clearTimeout(retry);
      clearInterval(refreshTimer);
      for (const abort of running.values()) abort.abort();
      const current = ws; ws = null; current?.close();
      void Promise.all([...engines.values()].map(local => local.stop()))
        .catch(error => log.error('[Dexter] engine shutdown:', error.name));
    },
    /** Download the model (the locked page's button). Resolves when it is ready. */
    async download(modelId = 'lite') {
      const local = engines.get(modelId);
      if (!local) throw Error('This model is unavailable on this desktop');
      if (downloading) {
        if (downloadingModel === modelId) return downloading;
        throw Error('Another model is downloading on this desktop');
      }
      if (deviceId && modelState(modelId).state === 'ready') return;
      downloadingModel = modelId;
      downloading = (async () => {
        states.set(modelId, { state: 'downloading', progress: 0 });
        report();
        try {
          const { offered } = await tiers(modelId);
          let done = null;
          for (const plan of offered) {
            try { done = await local.install(plan.tier, { signal: AbortSignal.timeout(2 * 60 * 60_000) }); break; }
            catch (error) { passOver(modelId, plan.tier, error); }
          }
          if (!done) throw Error('no tier could be installed on this computer');
          local.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement})`);
        } finally {
          await refreshing;
          downloading = null;
          downloadingModel = null;
          await refresh();
        }
      })();
      return downloading;
    },
    async register({ required = true, modelId = 'lite' } = {}) {
      const originalSession = session;
      const origin = server();
      await this.download(modelId);
      if (closed || session !== originalSession || server() !== origin) throw Error('The e-server connection changed');
      if (!dexNet && !required) return;
      if (!deviceId || !dexNet ||
          ws?.readyState !== 1 || registration) throw Error('DexNet is unavailable');
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => registration?.(false), 10000);
        registration = ok => {
          clearTimeout(timeout);
          registration = null;
          if (ok) resolve();
          else reject(Error('DexNet registration failed'));
        };
        send({ type: 'register' });
      });
    },
    /** The engine's install progress. */
    progress({ kind, received, total }, modelId = 'lite') {
      // The model's progress is the download a person waits for; an engine pack arriving in the
      // background behind a ready model is not, so it never turns a ready Dexter into a progress bar.
      if (kind === 'model' && downloadingModel === modelId && total > 0) {
        states.set(modelId, { state: 'downloading', progress: Math.min(1, received / total) });
        report();
      }
    },
    state: () => modelState('lite'),
    localModels: () => Object.fromEntries(states),
  };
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
