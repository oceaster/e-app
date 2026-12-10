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
 * newest turns that fit. Only a system message larger than the whole budget is shortened,
 * and the latest message is always kept.
 */
function promptMessages(messages, contextTokens) {
  const list = Array.isArray(messages) ? messages.filter(m => m && typeof m.content === 'string') : [];
  const system = list[0]?.role === 'system' ? list[0] : null;
  const rest = system ? list.slice(1) : list;
  let budget = Math.max(0, contextTokens - RESERVE_TOKENS);
  const latest = rest.length ? tokens(rest[rest.length - 1].content) : 0;
  let head = null;
  if (system) {
    const room = Math.max(0, budget - latest);
    head = { role: 'system', content: tokens(system.content) <= room ? system.content : system.content.slice(0, room * 3) };
    budget -= tokens(head.content);
  }
  const kept = [];
  for (let i = rest.length - 1; i >= 0; i -= 1) {
    const message = { role: rest[i].role === 'assistant' ? 'assistant' : 'user', content: rest[i].content };
    budget -= tokens(message.content) + 8;
    if (budget < 0 && kept.length) break;
    kept.unshift(message);
  }
  return head ? [head, ...kept] : kept;
}

/** Run one completion on the local engine, passing each SSE `data:` payload to `onData`. */
async function streamLocal(endpoint, messages, signal, onData) {
  const response = await fetch(endpoint.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + endpoint.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'dexter', messages, stream: true, max_tokens: MAX_REPLY_TOKENS,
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
function createDexterLink({ engine, server, socket, log = console }) {
  let ws = null;
  let retry = null;
  let closed = true;
  let model = { state: 'missing' };
  let downloading = null;
  let key = '';
  const running = new Map();

  function send(value) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(value));
  }
  function report(next) {
    model = next;
    send({ type: 'state', model });
  }

  // TIERS, BEST FIRST. A tier the manifest can serve here is `offered`; one whose engine and model
  // are on disk is `installed`. A TURN ONLY EVER STARTS AN INSTALLED TIER: the GPU pack is hundreds
  // of MB, and a turn that began its download would outlive the relay's patience. The better pack
  // arrives in the background (upgrade) and the next turn switches to it. A tier that failed here
  // (a CUDA engine with no usable driver, say) is passed over for the rest of this launch.
  const failed = new Set();
  let upgrading = null;
  let preparing = Promise.resolve();

  async function tiers() {
    const { tiers: all } = await engine.capabilities();
    const offered = all.filter(plan => plan.available && plan.download.state === 'ready' && !failed.has(plan.tier))
      .sort((a, b) => b.tier - a.tier);
    const installed = offered.filter(plan => plan.download.engineBytes === 0 && plan.download.modelBytes === 0);
    return { offered, installed };
  }

  function passOver(tier, error) {
    failed.add(tier);
    engine.note?.(`dexter: tier ${tier} passed over for this launch: ${error.message}`);
    log.error('[Dexter] tier', tier, 'passed over:', error.name);
  }

  async function refresh() {
    if (downloading) return;
    try {
      const { offered } = await tiers();
      if (!offered.length) return report({ state: 'unsupported' });
      report({ state: (await engine.modelDownloadBytes('q3')) === 0 ? 'ready' : 'missing' });
      if (model.state === 'ready') void upgrade();
    } catch (error) {
      log.error('[Dexter] model check:', error.name);
      report({ state: 'missing' });
    }
  }

  /** Bring the best offered tier onto disk, in the background; turns keep using what is installed. */
  function upgrade() {
    if (upgrading || closed) return upgrading;
    upgrading = (async () => {
      const { offered, installed } = await tiers();
      for (const plan of offered) {
        if (installed.some(row => row.tier === plan.tier)) return;   // the best reachable tier is already here
        try {
          const done = await engine.install(plan.tier, { signal: AbortSignal.timeout(2 * 60 * 60_000) });
          engine.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement}); the next turn uses it`);
          return;
        } catch (error) {
          passOver(plan.tier, error);
        }
      }
    })().catch(error => log.error('[Dexter] upgrade:', error.name)).finally(() => { upgrading = null; });
    return upgrading;
  }

  /** The endpoint for a turn: the best INSTALLED tier, switching up between turns, falling back on failure. */
  function prepare(signal) {
    const next = preparing.then(async () => {
      const { installed } = await tiers();
      const current = engine.endpoint() ? engine.status().tier : null;
      if (current !== null && (!installed.length || installed[0].tier <= current)) return engine.endpoint();
      for (const plan of installed) {
        try {
          await engine.start(plan.tier, { signal });
          const status = engine.status();
          engine.note?.(`dexter: running tier ${status.tier} on ${status.placement || 'the CPU'}, ${status.contextTokens} tokens of context`);
          return engine.endpoint();
        } catch (error) {
          if (signal.aborted) throw error;
          passOver(plan.tier, error);
        }
      }
      if (engine.endpoint()) return engine.endpoint();
      throw Error('no installed tier could start');
    });
    preparing = next.catch(() => {});
    return next;
  }

  async function complete(id, body) {
    const abort = new AbortController();
    running.set(id, abort);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15 * 60_000)]);
    try {
      if (model.state !== 'ready') throw Object.assign(Error('not ready'), { sentence: 'Dexter’s model is not downloaded on this device yet.' });
      const endpoint = await prepare(signal);
      if (!endpoint) throw Error('engine did not start');
      const contextTokens = engine.status().contextTokens || 4096;
      await streamLocal(endpoint, promptMessages(body?.messages, contextTokens), signal, data => {
        if (!signal.aborted) send({ type: 'chunk', id, data });
      });
      send({ type: 'done', id });
    } catch (error) {
      if (abort.signal.aborted) return;
      log.error('[Dexter] local turn:', error.name, error.code || '');
      send({ type: 'error', id, message: error.sentence || 'Dexter could not finish the reply on this device.' });
    } finally {
      running.delete(id);
    }
  }

  function receive(raw) {
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message?.type === 'complete' && typeof message.id === 'string') void complete(message.id, message.body);
    else if (message?.type === 'cancel') running.get(String(message.id))?.abort();
  }

  function connect() {
    clearTimeout(retry);
    const origin = server();
    if (closed || !origin || !serverRequest(origin, origin)) return;
    const url = new URL('/api/dexter/device', origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    let opened;
    try { opened = socket(url.href, key); } catch (error) { log.error('[Dexter] link:', error.name); return schedule(); }
    ws = opened;
    opened.addEventListener('open', () => { send({ type: 'state', model }); void refresh(); });
    opened.addEventListener('message', event => receive(event.data));
    opened.addEventListener('close', () => {
      if (ws !== opened) return;
      ws = null;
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
      closed = false; key = cookie;
      const previous = ws; ws = null; previous?.close();
      connect();
    },
    /** Close the link, stop any running turn, and release the engine (and its VRAM). */
    stop() {
      closed = true;
      clearTimeout(retry);
      for (const abort of running.values()) abort.abort();
      const current = ws; ws = null; current?.close();
      if (!downloading) void engine.stop().catch(error => log.error('[Dexter] engine shutdown:', error.name));
    },
    /** Download the model (the locked page's button). Resolves when it is ready. */
    async download() {
      if (downloading) return downloading;
      downloading = (async () => {
        report({ state: 'downloading', progress: 0 });
        try {
          const { offered } = await tiers();
          let done = null;
          for (const plan of offered) {
            try { done = await engine.install(plan.tier, { signal: AbortSignal.timeout(2 * 60 * 60_000) }); break; } catch (error) { passOver(plan.tier, error); }
          }
          if (!done) throw Error('no tier could be installed on this computer');
          engine.note?.(`dexter: installed tier ${done.tier} (${done.backend}, ${done.placement})`);
        } finally {
          downloading = null;
          await refresh();
        }
      })();
      return downloading;
    },
    /** The engine's install progress. */
    progress({ kind, received, total }) {
      // The model's progress is the download a person waits for; an engine pack arriving in the
      // background behind a ready model is not, so it never turns a ready Dexter into a progress bar.
      if (kind === 'model' && downloading && total > 0) report({ state: 'downloading', progress: Math.min(1, received / total) });
    },
    state: () => model,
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
