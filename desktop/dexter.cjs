'use strict';

const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { serverRequest } = require('./security.cjs');
const scheme = 'e-app-dexter';
const pageUrl = scheme + '://chat/dexter.html';
const assets = new Map([
  ['/dexter.html', 'text/html'],
  ['/dexter.css', 'text/css'],
  ['/dexter.mjs', 'text/javascript'],
]);
const system = 'You are Dexter, the user’s private on-device assistant in e-app. Help directly and concisely. You can converse, but cannot access files, tools, or shared channels.';
const maxMessage = 8000;

async function readHistory(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function saveHistory(file, messages) {
  const temp = file + '.' + randomUUID();
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(temp, JSON.stringify(messages), { mode: 0o600, flag: 'wx' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function promptMessages(history, content, contextTokens) {
  const messages = [];
  let budget = Math.max(0, contextTokens - 1536)
    - Buffer.byteLength(content) - Buffer.byteLength(system);
  for (let i = history.length - 2; i >= 0; i -= 2) {
    const turn = history.slice(i, i + 2);
    budget -= Buffer.byteLength(turn[0].content) + Buffer.byteLength(turn[1].content) + 64;
    if (budget < 0) break;
    messages.unshift(...turn);
  }
  return [{ role: 'system', content: system }, ...messages, { role: 'user', content }];
}

async function streamReply(endpoint, messages, signal, onText) {
  const response = await fetch(endpoint.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + endpoint.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'dexter', messages, stream: true, max_tokens: 1024,
      chat_template_kwargs: { enable_thinking: false },
    }),
    redirect: 'error',
    signal,
  });
  if (!response.ok || !response.body) throw Error('Local inference returned HTTP ' + response.status);
  const decoder = new TextDecoder();
  let buffer = '';
  let reply = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        if (reply.trim()) return reply;
        throw Error('Local inference returned no reply.');
      }
      const value = JSON.parse(data);
      if (value.error) throw Error('Local inference reported a streaming error.');
      const content = value.choices?.[0]?.delta?.content;
      if (typeof content === 'string' && content) {
        reply += content;
        onText(content);
      }
    }
  }
  throw Error('Local inference ended before returning a complete reply.');
}

function registerDexterScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  }]);
}

function isHarnessFrame(contents, frame, serverOrigin, frameUrl = frame?.url) {
  const parent = frame?.parent;
  if (!parent || parent.origin !== serverOrigin || parent.parent !== contents.mainFrame ||
      !serverRequest(frameUrl, serverOrigin)) return false;
  const parentPath = new URL(parent.url).pathname;
  if (!/^\/agent\/harness(?:\/|$)/.test(parentPath) && parentPath !== '/system/file-storage') return false;
  const url = new URL(frameUrl);
  return url.origin === serverOrigin ? url.pathname.startsWith('/_agent-harness/') : url.pathname === '/';
}

function createDexter({ app, ipcMain, engine, account, theme, activity, fromInbox, channelRequest }) {
  let current;
  let pending;

  function close() {
    if (!current) return;
    const entry = current;
    current = undefined;
    clearInterval(entry.watchFrame);
    if (pending?.entry === entry) pending.abort.abort();
    void engine.stop().catch(error => console.error('[Dexter] engine shutdown:', error.name));
  }

  function install(session, serverOrigin) {
    if (session.protocol.isProtocolHandled(scheme)) return;
    session.protocol.handle(scheme, async request => {
      const url = new URL(request.url);
      const type = assets.get(url.pathname);
      if (url.host !== 'chat' || !type || request.method !== 'GET') return new Response(null, { status: 404 });
      const harness = type === 'text/html' ? url.searchParams.get('harness') : null;
      if (type === 'text/html' && (!harness || !serverRequest(harness, serverOrigin) || harness !== new URL(harness).origin)) {
        return new Response(null, { status: 403 });
      }
      const body = await fs.readFile(path.join(__dirname, url.pathname.slice(1)));
      return new Response(body, {
        headers: {
          'Content-Type': type + '; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors " +
            (harness ? serverOrigin + ' ' + new URL(harness).origin : "'none'"),
        },
      });
    });
  }

  function authorized(event) {
    const frame = event.senderFrame;
    const owner = account();
    const url = frame?.url && new URL(frame.url);
    if (!owner || !url || url.protocol !== scheme + ':' || url.host !== 'chat' || url.pathname !== '/dexter.html' ||
        !fromInbox(event.sender, frame.parent) || url.searchParams.get('harness') !== frame.parent.origin) {
      throw Error('Open Dexter from your inbox.');
    }
    if (current?.frame !== frame || current.owner !== owner) {
      close();
      const identity = createHash('sha256').update(String(owner)).digest('hex');
      current = { owner, frame, file: path.join(app.getPath('userData'), 'dexter', identity + '.json') };
    }
    activity();
    return current;
  }

  function begin(entry) {
    const abort = new AbortController();
    pending = { entry, abort };
    // A removed frame can lose its final pagehide IPC during teardown.
    entry.watchFrame ??= setInterval(() => {
      if (entry.frame.isDestroyed() || entry.frame.detached || account() !== entry.owner) {
        if (current === entry) close();
      }
    }, 500);
    return abort;
  }

  function emit(entry, channel, value) {
    if (current === entry && account() === entry.owner && !entry.frame.isDestroyed() && !entry.frame.detached) {
      entry.frame.send(channel, value);
    }
  }

  async function prepareEngine(signal) {
    if (engine.endpoint()) return true;
    const { tiers } = await engine.capabilities();
    signal.throwIfAborted();
    const tier = [3, 2, 1, 0].find(id => tiers.some(plan => plan.tier === id && plan.available && plan.download.state === 'ready'));
    if (tier === undefined) return false;
    await engine.start(tier, { signal });
    signal.throwIfAborted();
    return !!engine.endpoint();
  }

  ipcMain.on('dexter:detach', event => {
    if (event.senderFrame && event.senderFrame === current?.frame) close();
  });
  ipcMain.on('dexter:activity', event => {
    try { authorized(event); } catch { /* The chat has closed. */ }
  });
  ipcMain.handle('dexter:history', event => readHistory(authorized(event).file));
  ipcMain.handle('dexter:setup', async event => {
    authorized(event);
    try {
      return { bytes: await engine.modelDownloadBytes('q3') };
    } catch (error) {
      console.error('[Dexter] setup:', error.name);
      return { error: 'Dexter could not check the local model.' };
    }
  });
  ipcMain.handle('dexter:prepare', async event => {
    const entry = authorized(event);
    if (pending) return { error: 'Dexter is still finishing the previous request.' };
    const abort = begin(entry);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(30 * 60_000)]);
    try {
      if (await prepareEngine(signal)) return { ready: true };
      return { error: 'Dexter has no available model build for this computer.' };
    } catch (error) {
      console.error('[Dexter] model preparation:', error.name, error.code || '');
      return abort.signal.aborted ? { cancelled: true } : { error: 'Dexter could not prepare the local model.' };
    } finally {
      pending = undefined;
    }
  });
  ipcMain.handle('dexter:channels', async event => {
    authorized(event);
    try {
      const response = await channelRequest();
      if (!response.ok) return { error: 'Dexter could not load channels from this e-server.' };
      const { channels } = await response.json();
      return { channels: channels.filter(row => typeof row.id === 'string' && typeof row.name === 'string') };
    } catch (error) {
      console.error('[Dexter] channel list:', error.name);
      return { error: 'Dexter could not load channels from this e-server.' };
    }
  });
  ipcMain.handle('dexter:share', async (event, data) => {
    authorized(event);
    const { channel, content, requestId } = data || {};
    if (typeof channel !== 'string' || typeof content !== 'string' || typeof requestId !== 'string' ||
        !content.trim() || content.length > maxMessage) return { error: 'Choose a channel and enter a message of up to 8,000 characters.' };
    try {
      const response = await channelRequest({ channel, content, request_id: requestId });
      if (response.ok) return { shared: true };
      if (response.status === 403) return { error: 'Your account cannot post to this channel.' };
      console.error('[Dexter] share response:', response.status);
    } catch (error) {
      console.error('[Dexter] share:', error.name);
    }
    return { error: 'Dexter could not confirm that the message was posted.' };
  });
  ipcMain.handle('dexter:stop', event => {
    if (pending?.entry === authorized(event)) pending.abort.abort();
  });
  ipcMain.handle('dexter:send', async (event, text) => {
    const entry = authorized(event);
    const content = typeof text === 'string' ? text.trim() : '';
    if (!content || content.length > maxMessage) return { error: 'Enter a message of up to 8,000 characters.' };
    if (pending) return { error: 'Dexter is still finishing the previous request.' };
    const abort = begin(entry);
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15 * 60_000)]);
    let failure = 'Dexter could not prepare the local model.';
    try {
      const history = await readHistory(entry.file);
      if (await engine.modelDownloadBytes('q3')) return { error: 'Download Dexter’s model before sending a message.' };
      await prepareEngine(signal);
      signal.throwIfAborted();
      const endpoint = engine.endpoint();
      if (!endpoint) return { error: failure };
      const contextTokens = engine.status().contextTokens || 4096;
      if (Buffer.byteLength(content) + Buffer.byteLength(system) > contextTokens - 1536) {
        return { error: 'Shorten this message to fit Dexter’s local context.' };
      }
      failure = 'Dexter could not finish the reply on this device.';
      const reply = await streamReply(endpoint, promptMessages(history, content, contextTokens), signal, chunk => {
        if (!signal.aborted) emit(entry, 'dexter:chunk', chunk);
      });
      signal.throwIfAborted();
      if (current !== entry || account() !== entry.owner) return { cancelled: true };
      failure = 'Dexter could not save the conversation on this device.';
      await saveHistory(entry.file, [...history, { role: 'user', content }, { role: 'assistant', content: reply }]);
      return { reply };
    } catch (error) {
      if (abort.signal.aborted) return { cancelled: true };
      console.error('[Dexter] local turn:', error.name, error.code || '');
      return { error: failure };
    } finally {
      pending = undefined;
    }
  });

  return {
    install, close, url: origin => pageUrl + '?harness=' + encodeURIComponent(origin) + '#' + theme(),
    progress: ({ kind, received, total }) => {
      if (kind === 'model' && pending) emit(pending.entry, 'dexter:progress', { received, total });
    },
  };
}

module.exports = { createDexter, registerDexterScheme, isHarnessFrame };
