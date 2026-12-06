'use strict';
// THE ADDRESS OF A CONNECTION'S FACE, AND WHOSE FACE IT IS — the decisions, without a window.
//
// Owen, 2026-11-29: his uploaded photo is correct in the e-server instance's chat and People list and
// there is NO image on e-app's account pill, because the pill read the accounts-service document —
// which cannot know about an upload it never saw. The photo lives in the instance's own face store,
// served only at `/profiles/avatar/<account_id>` on that origin, and the id comes from the account
// the instance bound this window's PIN session to (`GET /profiles/me`), never from a username.
//
// A journey cannot run here (no display, no root: see the ticket), so the MEASURED half is a real
// Electron window elsewhere; this file holds what a screenshot cannot: one builder for the address,
// the id taken from the binding, and the rule that a face which cannot be painted becomes a letter
// rather than a request.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'desktop', 'instance-face.cjs');
const MAIN = path.join(ROOT, 'desktop', 'main.cjs');
const SHELL = path.join(ROOT, 'desktop', 'shell.html');
const face = require(MODULE);
const read = (file) => fs.readFileSync(file, 'utf8');

const ORIGIN = 'https://easter-server.example:8443';

test('the face address is `${origin}/profiles/avatar/<account_id>`, built in ONE place', () => {
  assert.equal(face.FACE_PATH, '/profiles/avatar/');
  assert.equal(face.faceURL(ORIGIN, '2'), 'https://easter-server.example:8443/profiles/avatar/2');
  // A trailing path on the origin is not a prefix for this route: the origin is what is used.
  assert.equal(face.faceURL('https://easter-server.example:8443/somewhere', 'alice_1'), 'https://easter-server.example:8443/profiles/avatar/alice_1');
  assert.throws(() => face.faceURL('not a url', '2'), /not valid/);
  assert.throws(() => face.faceURL('ftp://easter-server.example', '2'), /must be https/);
  // NO GUESS IS A FACE: a missing, empty or path-shaped id is refused rather than pasted in.
  for (const bad of [undefined, null, '', '   ', '../admin', 'a/b', 'x?y=1', 'x'.repeat(65)]) {
    assert.throws(() => face.faceURL(ORIGIN, bad), /bound no account id/, `refused: ${String(bad)}`);
  }
  // The client builds it nowhere else: main.cjs never spells the path in code (a comment may name
  // it; a statement may not, or there would be two builders).
  const main = read(MAIN);
  assert.match(main, /const instanceFace=require\('\.\/instance-face\.cjs'\);/, 'main uses this module');
  const code = main.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');
  assert.equal(code.includes('/profiles/avatar'), false, 'and never writes the address itself');
});

test('the account id is the one the INSTANCE bound this window to, read from its own answer', () => {
  // The shape `GET /profiles/me` answers (api/profile_routes.py: `{"profile": <view>}`, and the view's
  // `id` IS the Easter Company account id).
  assert.equal(face.boundAccountId({profile: {id: '2', name: 'Owen', avatar_url: '/profiles/avatar/2?v=7'}}), '2');
  assert.equal(face.boundAccountId({profile: {id: 'alice_1'}}), 'alice_1');
  // No binding, no profile, an unusable id: no face, and the pill paints the letter.
  for (const answer of [null, undefined, {}, {profile: null}, {profile: {}}, {profile: {id: ''}}, {profile: {id: '../x'}}, {profile: 'not-an-object'}, 'x']) {
    assert.equal(face.boundAccountId(answer), '', `no id in ${JSON.stringify(answer)}`);
  }
  // A USERNAME IS NOT AN ACCOUNT ID: the answer's own `username`/`name` are never the id.
  assert.equal(face.boundAccountId({profile: {name: 'owen', username: 'owen'}}), '');
  const main = read(MAIN);
  assert.match(main, /instanceFace\.readFace\(\{origin,jar,send\}\)/, 'the id is asked of the instance on the connection’s own session');
  assert.equal(main.includes('boundAccountId'), false, 'and read through this module, never off a name in main');
});

test('a face is a data: image the APP painted, or it is nothing at all', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
  const uri = face.faceDataURI('image/png', png);
  assert.equal(uri, 'data:image/png;base64,' + Buffer.from(png).toString('base64'));
  assert.equal(face.isDataImage(uri), true);
  // The route answers SVG for the letter tile and PNG for a picture: both are carried through, so the
  // instance's own choice of face is what the pill shows.
  assert.equal(face.faceDataURI('image/svg+xml; charset=utf-8', png).startsWith('data:image/svg+xml;base64,'), true);
  assert.equal(face.faceDataURI('image/webp', png).startsWith('data:image/webp;base64,'), true);
  // A 401 body, an HTML error page, an empty read and an oversized read are all NO FACE — never a
  // broken <img> and never a request to find out.
  for (const [type, bytes] of [['text/html', png], ['application/json', png], ['', png], ['image/png', new Uint8Array(0)], ['image/gif', png]]) {
    assert.equal(face.faceDataURI(type, bytes), '', `refused ${type} / ${bytes.length} bytes`);
  }
  assert.equal(face.faceDataURI('image/png', new Uint8Array(face.FACE_MAX_BYTES + 1)), '', 'over the instance’s own upload bound is refused');
  assert.equal(face.isDataImage('https://cdn.example/me.png'), false, 'a provider URL is never a face');
  assert.equal(face.isDataImage('javascript:alert(1)'), false);
  // NO RENDERER REQUEST: the pill's document keeps `img-src 'self' data:` exactly as it was.
  const html = read(SHELL);
  assert.match(html, /img-src 'self' data:/, 'the document’s CSP is unchanged');
  assert.equal(/img-src[^;]*https?:/.test(html), false, 'and no origin was added to it');
});

test('the face is read once per connection, on the connection’s own session, and dropped with it', () => {
  const main = read(MAIN);
  // The read goes through the connection's own jar (which holds the PIN cookie), never the renderer's,
  // and the address/id decisions live in this module.
  assert.match(main, /instanceFace\.readFace\(\{origin,jar,send\}\)/, 'one read, through the module that owns the address');
  assert.match(main, /const send=\(url,init=\{\}\)=>jar\.fetch\(/, 'the transport is the jar’s own fetch');
  // Nothing is read until the attach proves a session, and a waiting window un-faces.
  assert.match(main, /if\(state==='waiting'\)unface\(\);/, 'no PIN session means no face');
  assert.match(main, /else void readAccountFace\(config\.server\);/, 'a proven session asks the instance');
  // A connection that ends or moves takes its face with it: a stale face on a new server would be
  // the same lie as no face at all.
  assert.match(main, /accountFace=null;accountFaceReading=null;/, 'the face dies with the connection');
  assert.match(main, /if\(origin!==config\.server\)return null;/, 'and a read that lands after a switch paints nothing');
  // It reaches the renderer in the same publish as the account card and the server list.
  assert.match(main, /accountFace:accountFace\|\|null/, 'the published state carries it');
  // Bounded by the module's ONE named number, and never a poll.
  assert.match(main, /instanceFace\.FACE_TIMEOUT_MS\*2/, 'the bound is the module’s named one, not a bare number');
  assert.equal(main.includes('FACE_READ_BOUND_MS'), false, 'the second, local bound is gone');
  assert.equal(/setInterval\([^)]*readAccountFace|readAccountFace[^\n]*setInterval/.test(main), false, 'the face is never polled');
});

// ── THE APP'S OWN SCREENS AT COLD START (the owner's own state) ────────────────────────────────
// A launch lands on the account/servers window with a remembered server whose PIN cookie is still
// live in that connection's PERSISTENT partition, and there is no window: `activeSession` does not
// exist. Before this, nothing asked the instance and the pill painted the letter.
//
// These two cases are behavioural: `readFace` is handed the remembered connection's jar and a
// transport, exactly as main.cjs hands it the real one. No in-memory connection, no window, no
// Electron — the decision under test is the one the owner's screen depends on.

/** A stand-in for an Electron session: its cookie jar, and a fetch that answers from a script. */
function fakeJar({ cookie = '', answers = {} } = {}) {
  const asked = [];
  const jar = {
    asked,
    cookies: {
      get: async ({ name, url }) => {
        asked.push({ cookie: name, url });
        return cookie ? [{ name, value: cookie }] : [];
      },
    },
    fetch: async (url) => {
      asked.push({ fetch: url });
      const answer = answers[url];
      if (!answer) return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
      return {
        ok: answer.ok !== false,
        status: answer.ok === false ? 401 : 200,
        headers: { get: (key) => (String(key).toLowerCase() === 'content-type' ? answer.type || 'application/json' : null) },
        json: async () => answer.json,
        arrayBuffer: async () => {
          const bytes = answer.bytes || new Uint8Array(0);
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  };
  return jar;
}

const MB = 'https://easter-server.example:8443';
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
const HANDS = (jar) => (url, init) => jar.fetch(url, init);

test('a remembered connection WITH its PIN cookie resolves the face, and no window is needed', async () => {
  // `{"profile": {"id": "2", ...}}` is the instance's own answer; `?v=` is e-server's cache-buster
  // and is deliberately not part of the address this app builds.
  const jar = fakeJar({
    cookie: 'pin-session-value',
    answers: {
      [MB + '/profiles/me']: { json: { profile: { id: '2', name: 'Owen', avatar_url: '/profiles/avatar/2?v=7' } } },
      [MB + '/profiles/avatar/2']: { type: 'image/png', bytes: PNG },
    },
  });
  const resolved = await face.readFace({ origin: MB, jar, send: HANDS(jar) });
  assert.ok(resolved, 'a bound account on a remembered connection has a face');
  assert.equal(resolved.accountId, '2', 'the id is the one the instance bound this window to');
  assert.equal(resolved.address, MB + '/profiles/avatar/2', 'the address is built here, without the cache-buster');
  assert.equal(resolved.picture, 'data:image/png;base64,' + Buffer.from(PNG).toString('base64'),
    'the bytes come back as a data: URI, so the renderer makes no request');
  assert.equal(face.isDataImage(resolved.picture), true);
  // The cookie was asked first, and only then was the instance asked: the binding read is the first
  // request, and the face is the second — no third, and nothing else.
  assert.deepEqual(jar.asked.filter((entry) => entry.fetch).map((entry) => entry.fetch), [MB + '/profiles/me', MB + '/profiles/avatar/2'],
    'two requests, in that order, through the remembered connection’s own jar');
  assert.equal(jar.asked.find((entry) => entry.cookie)?.cookie, face.SESSION_COOKIE, 'the gate is the instance’s own PIN cookie');
});

test('a remembered connection WITHOUT its PIN cookie makes NO request, and the letter stands', async () => {
  const jar = fakeJar({ cookie: '', answers: {} });
  const resolved = await face.readFace({ origin: MB, jar, send: HANDS(jar) });
  assert.equal(resolved, null, 'no binding, no face: the letter tile is painted instead');
  assert.deepEqual(jar.asked.filter((entry) => entry.fetch), [],
    'not one request: a 401 round trip is not how this app learns it is signed out');
  assert.equal(jar.asked.length, 1, 'only the cookie-jar question was asked');
  // And the same jar that is signed in but has no binding paints nothing either, without an image read.
  const boundless = fakeJar({ cookie: 'pin', answers: { [MB + '/profiles/me']: { json: { profile: null } } } });
  assert.equal(await face.readFace({ origin: MB, jar: boundless, send: HANDS(boundless) }), null);
  assert.deepEqual(boundless.asked.filter((entry) => entry.fetch).map((entry) => entry.fetch), [MB + '/profiles/me'],
    'a session with no bound account costs one read and no picture');
});

test('that cold-start path is the wiring main.cjs runs, not a second design', () => {
  const main = read(MAIN);
  // The remembered connection's session is the SAME partition connect() builds — one author.
  assert.match(main, /function connectionPartition\(origin\)\{/, 'one author for the partition name');
  assert.match(main, /const partition=connectionPartition\(config\.server\);/, 'connect() uses it');
  assert.match(main, /return session\.fromPartition\(connectionPartition\(origin\)\);/, 'and the cold-start path resolves the same jar');
  assert.equal(/persist:'\)\+'server-'\+crypto/.test(main), false, 'the name is computed in exactly one place');
  // The app's own screen asks, and only through the gate: no cookie means no read.
  assert.match(main, /async function openServers\(\)\{[\s\S]{0,900}?void readRememberedFace\(\);/, 'the servers screen kicks the read');
  assert.match(main, /const jar=activeSession\|\|rememberedSession\(origin\);/, 'the live jar if there is one, else the remembered one');
  assert.match(main, /if\(!\(await cookieIn\(jar,origin\)\)\)return null;/, 'and the PIN cookie is the gate, asked before anything else');
  assert.match(main, /return readAccountFace\(origin,\{session:jar\}\);/, 'the one read runs through this module');
});

test('the bound question is the instance\'s own answer, never a guess', async () => {
  // The shell attach may only open the chrome document for a session the instance has BOUND to an
  // account. This is the question it asks, and every "no" is one of the states the instance itself
  // publishes: no PIN cookie, no profile, or a refusal.
  const jarWith = (cookie) => ({ cookies: { get: async () => (cookie ? [{ value: cookie }] : []) } });
  const answering = (answer) => async () => ({ ok: true, json: async () => answer });
  const bound = { profile: { id: '2', name: 'Member' } };
  const unbound = { profile: null };

  assert.equal(await face.sessionBound({ origin: ORIGIN, jar: jarWith(''), send: answering(bound) }),
    false, 'no PIN cookie: nothing to ask about, and no request is made');
  assert.equal(await face.sessionBound({ origin: ORIGIN, jar: jarWith('s'), send: answering(unbound) }),
    false, 'a session the instance has bound to nobody is not bound');
  assert.equal(await face.sessionBound({ origin: ORIGIN, jar: jarWith('s'), send: answering(bound) }),
    true, 'the instance named an account for this session');
  assert.equal(await face.sessionBound({ origin: ORIGIN, jar: jarWith('s'), send: async () => ({ ok: false }) }),
    false, 'a refusal is not a binding');
  assert.equal(await face.sessionBound({ origin: ORIGIN, jar: jarWith('s'),
    send: async () => { throw Error('offline'); } }), false, 'a transport failure is not a binding');
  assert.equal(await face.sessionBound({}), false, 'nothing to ask with');
});
