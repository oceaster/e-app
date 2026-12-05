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
  assert.match(main, /const who=await ask\('\/profiles\/me'\);/, 'the id is asked of the instance on the connection’s own session');
  assert.match(main, /const id=instanceFace\.boundAccountId\(who\);/, 'and read through this module, never off a name');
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
  // The read uses the main process's session (which holds the PIN cookie), never the renderer's.
  assert.match(main, /activeSession\.fetch\(address,\{credentials:'include'/, 'the face is read with this connection’s cookie jar');
  // Nothing is read until the attach proves a session, and a waiting window un-faces.
  assert.match(main, /if\(state==='waiting'\)unface\(\);/, 'no PIN session means no face');
  assert.match(main, /else void readAccountFace\(config\.server\);/, 'a proven session asks the instance');
  // A connection that ends or moves takes its face with it: a stale face on a new server would be
  // the same lie as no face at all.
  assert.match(main, /accountFace=null;accountFaceReading=null;/, 'the face dies with the connection');
  assert.match(main, /if\(origin!==config\.server\)return null;/, 'and a read that lands after a switch paints nothing');
  // It reaches the renderer in the same publish as the account card and the server list.
  assert.match(main, /accountFace:accountFace\|\|null/, 'the published state carries it');
  // Bounded, named, and never a poll: the definition and its TWO call sites (the attach that proves a
  // session, and the server list opened while a connection is still live) are the whole budget.
  assert.match(main, /const FACE_READ_BOUND_MS=8000;/, 'the bound has a name');
  assert.equal((main.match(/readAccountFace\(/g) || []).length, 3, 'one definition and two call sites: never a timer');
  assert.equal(/setInterval\([^)]*readAccountFace|readAccountFace[^\n]*setInterval/.test(main), false, 'the face is never polled');
});
