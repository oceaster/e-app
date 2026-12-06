'use strict';
// THE CLIENT ATTACHES TO THE INSTANCE'S SHELL — the static half of the gate.
//
// ticket 2ce8df20, stage 2 of Owen's persistent top nav: once connected, the window shows
// `${instance}/desktop/chrome/` ONCE and every navigation after that happens inside
// `<iframe id="shell-frame">`.
// The MEASURED half is tests/shell-attach-journey.cjs (a real Electron window, a loopback instance
// serving the frozen contract, and a count of top-level navigations). This file holds what a journey
// cannot: that the client's wiring is the wiring that was proved, that the client adds no second
// source of truth for the bar, and that its hardening is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MAIN = path.join(ROOT, 'desktop', 'main.cjs');
const MODULE = path.join(ROOT, 'desktop', 'shell-attach.cjs');
const JOURNEY = path.join(ROOT, 'tests', 'shell-attach-journey.cjs');
const read = (file) => fs.readFileSync(file, 'utf8');
const attach = require(MODULE);

const ORIGIN = 'https://instance.example:8443';

/** A window-shaped stub: the module only ever asks a window for its webContents. */
function fakeWindow(url = 'about:blank') {
  const contents = { destroyed: false, isDestroyed: () => false, getURL: () => contents.url, url };
  return { destroyed: false, isDestroyed: () => false, webContents: contents };
}

test('the shell is `${origin}/desktop/chrome/`, and nothing else', () => {
  assert.equal(attach.SHELL_PATH, '/desktop/chrome/');
  assert.equal(attach.shellURL(ORIGIN), ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN),
    'the document is told which instance it is attached to');
  assert.equal(attach.shellURL('https://instance.example'), 'https://instance.example/desktop/chrome/?origin=https%3A%2F%2Finstance.example');
  assert.throws(() => attach.shellURL('not a url'), /not valid/);
  assert.throws(() => attach.shellURL('ftp://instance.example'), /must be https/);
  assert.equal(attach.isShell(ORIGIN + '/desktop/chrome/', ORIGIN), true);
  assert.equal(attach.isShell(ORIGIN + '/desktop/chrome/', ORIGIN), true);
  assert.equal(attach.isShell(ORIGIN + '/agents', ORIGIN), false);
  assert.equal(attach.isShell('https://elsewhere.example/desktop/chrome/', ORIGIN), false);
  assert.equal(attach.isShell('about:blank', ORIGIN), false);
});

test('the first document is the shell only when a PIN session exists', async () => {
  const window = fakeWindow();
  assert.equal(await attach.startURL({ origin: ORIGIN, cookie: async () => '', window }), ORIGIN + '/');
  assert.equal(await attach.startURL({ origin: ORIGIN, cookie: async () => 'session', window: fakeWindow() }), ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
});

test('attach is ONE-SHOT per window: no loop, and no second load after a redirect', async () => {
  const loads = [];
  const load = async (window, url) => { loads.push(url); window.webContents.url = url; };

  // no session yet: the server's own gate is in front of the person, nothing is loaded
  const gateWindow = fakeWindow();
  assert.equal(await attach.attach({ window: gateWindow, origin: ORIGIN, cookie: async () => '', load }), 'waiting');
  assert.deepEqual(loads, [], 'without a session nothing is loaded and nothing is attempted');

  // the PIN lands: exactly one shell load
  const win = fakeWindow();
  assert.equal(await attach.attach({ window: win, origin: ORIGIN, cookie: async () => 'session', load }), 'loading');
  assert.deepEqual(loads, [ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN)]);
  assert.equal(await attach.attach({ window: win, origin: ORIGIN, cookie: async () => 'session', load }), 'already');
  assert.deepEqual(loads, [ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN)], 'a second attach never loads again');

  // a window that was HANDED the shell by startURL counts as attached (the expired-session case)
  const handed = fakeWindow();
  const url = await attach.startURL({ origin: ORIGIN, cookie: async () => 'session', window: handed });
  assert.equal(url, ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
  assert.equal(await attach.attach({ window: handed, origin: ORIGIN, cookie: async () => 'session', load }), 'already');
  assert.equal(loads.length, 1, 'and it does not load the shell a second time');

  // already on the shell is attached, and it is RECORDED (this is what narrows the policy)
  const onShell = fakeWindow(ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
  assert.equal(await attach.attach({ window: onShell, origin: ORIGIN, cookie: async () => '', load }), 'already');
  assert.equal(attach.topLevelAllowed({ window: onShell, origin: ORIGIN, url: ORIGIN + '/messages' }), false);
});

test('the connected window keeps one document: same-origin navigation is refused AFTER the attach', async () => {
  const win = fakeWindow(ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
  // BEFORE the attach the server's own gate has to be able to hand over to its app.
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: ORIGIN + '/' }), true);
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: ORIGIN + '/account' }), true);
  // AFTER it, the shell is the only top-level document.
  await attach.attach({ window: win, origin: ORIGIN, cookie: async () => '', load: async () => {} });
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: ORIGIN + '/desktop/chrome/' }), true, 'the shell itself is allowed (a reload of it is still the shell)');
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: ORIGIN + '/agents' }), false);
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: ORIGIN + '/messages?x=1' }), false);
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: 'https://elsewhere.example/login' }), false,
    'an authentication-expiry redirect to another origin is never framed');
  assert.equal(attach.topLevelAllowed({ window: win, origin: ORIGIN, url: 'about:blank' }), true);
});

test('the instance\'s own sign-in flow may hand off to itself, attached or not', async () => {
  // Measured 2026-12-06: the connected window lands on the instance's handoff page, that page asks
  // this app to bind the account, and then navigates ITSELF — to the chrome document on success and
  // to the account form when the app cannot answer. Both are same-origin and neither is the shell, so
  // without this rule the refused case dead-ends on "Signing you in…" exactly like the good one did.
  const handoff = fakeWindow(ORIGIN + '/desktop/auth/company?next=%2F');
  assert.equal(attach.topLevelAllowed({ window: handoff, origin: ORIGIN, url: ORIGIN + '/account?next=%2F' }), true,
    'the fallback form is reachable from the handoff page');
  assert.equal(attach.topLevelAllowed({ window: handoff, origin: ORIGIN, url: ORIGIN + '/desktop/chrome/' }), true,
    'so is the document this window exists to show');
  // It is scoped to the flow: the SAME targets asked from the chrome itself are still refused. The
  // window has to be ATTACHED for that to mean anything — before the attach every same-origin
  // navigation is allowed, because the server's own gate has to be able to hand over (see above).
  const onShell = fakeWindow(ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
  // A window already showing the shell answers 'already' — which is what records the attach.
  await attach.attach({ window: onShell, origin: ORIGIN, cookie: async () => 'session', load: async () => {} });
  assert.equal(attach.topLevelAllowed({ window: onShell, origin: ORIGIN, url: ORIGIN + '/account?next=%2F' }), false);
  assert.equal(attach.topLevelAllowed({ window: onShell, origin: ORIGIN, url: ORIGIN + '/desktop/auth/company' }), false);
  // And a foreign origin is never part of any flow.
  assert.equal(attach.topLevelAllowed({ window: handoff, origin: ORIGIN, url: 'https://elsewhere.example/desktop/auth/company' }), false);
});

test('the chrome waits for a BOUND session, because its frame cannot answer a handoff', async () => {
  // Measured 2026-12-06: the window opened the chrome the moment the PIN cookie landed; the chrome's
  // content frame asked for a page this host will not serve an unbound session, the host sent that
  // FRAME to the desktop handoff, and Electron injects preloads into the main frame only — so the
  // handoff page inside the frame had no bridge, fell back to the account form, and the app's own
  // content pane showed a sign-in page forever.
  const loads = [];
  const load = async (_window, url) => { loads.push(url); };
  const unbound = fakeWindow();
  assert.equal(await attach.attach({ window: unbound, origin: ORIGIN, cookie: async () => 'session',
    bound: async () => false, load }), 'waiting');
  assert.deepEqual(loads, [], 'no chrome is opened while the account is unbound');
  assert.equal(await attach.startURL({ origin: ORIGIN, cookie: async () => 'session',
    bound: async () => false, window: fakeWindow() }), ORIGIN + '/',
  'an unbound session starts on the server\'s own page, which CAN answer the handoff');
  // Once the handoff binds it, the same call opens the chrome.
  assert.equal(await attach.attach({ window: fakeWindow(), origin: ORIGIN, cookie: async () => 'session',
    bound: async () => true, load }), 'loading');
  assert.deepEqual(loads, [ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN)]);
  // A caller that does not pass `bound` (the older contract) is unchanged.
  assert.equal(await attach.startURL({ origin: ORIGIN, cookie: async () => 'session', window: fakeWindow() }),
    ORIGIN + '/desktop/chrome/?origin=' + encodeURIComponent(ORIGIN));
});

test('main.cjs wires the module that was proved, in the three places that exist', () => {
  const source = read(MAIN);
  assert.match(source, /const shellAttach=require\('\.\/shell-attach\.cjs'\);/, 'the module is required');
  // the first document of a connection
  assert.match(source, /const startURL=current=>shellAttach\.startURL\(\{origin:config\.server,cookie:sessionCookie,bound:sessionBound,window:current\}\)/,
    'the first document of a connection asks whether the session is BOUND, not merely present');
  assert.match(source, /await loadServerPage\(current,await startURL\(current\)\);/, 'connect() opens the shell (or the gate) as its FIRST document');
  // the handover when the PIN cookie lands, and the did-finish-load fallback
  assert.match(source, /shellCookieListener=\(_event,cookie,_cause,removed\)=>\{[\s\S]*?cookie\.name!=='sec_session'[\s\S]*?void attachShell\(current\);/);
  assert.match(source, /activeSession\.cookies\.on\('changed',shellCookieListener\);/);
  assert.match(source, /await attachShell\(current\);\n  await startFeed\(current\);/, 'did-finish-load attaches before it starts the feed');
  // and the policy
  assert.match(source, /if\(shellAttach\.topLevelAllowed\(\{window:current,origin:config\.server,url\}\)\)return;/);
  assert.match(source, /current\.webContents\.on\('will-attach-webview',event=>event\.preventDefault\(\)\);/,
    'the webview denial is untouched: the shell is an iframe, not a webview');
  // a server without the shell is answered by its own root, ONCE
  assert.match(source, /if\(httpResponseCode!==404\|\|win!==current\|\|current\.isDestroyed\(\)\)return;/);
  assert.match(source, /if\(!shellAttach\.isShell\(url,config\.server\)\)return;/);
  assert.ok(source.includes("void loadServerPage(current,config.server+'/').catch(()=>{});"), 'the fallback loads the server’s own root');
  // the listener is removed with the window, so a switch of server starts clean
  assert.match(source, /current\.once\('closed',\(\)=>\{if\(shellCookieListener&&activeSession\)activeSession\.cookies\.removeListener\('changed',shellCookieListener\);shellCookieListener=null;\}\);/);
});

test('BOTH re-entry doors reload, so a signed-out document is never shown as connected', () => {
  // Measured 2026-12-06, twice: after sign-out and sign-in the window still showed the chrome with the
  // PIN gate inside its frame — 60 s of waiting for `#pin` in a document whose session was gone. The
  // first fix covered `connect()` and missed `connectTo()`, which is the door the person actually uses
  // ("Connect to …" on the servers list). One helper, two call sites, and this test is why.
  const source = read(MAIN);
  assert.match(source, /async function reopenConnectedWindow\(\)\{[\s\S]*?shellAttach\.reset\(win\)[\s\S]*?loadServerPage\(win,await startURL\(win\)\)/,
    'the helper releases the one-shot attach record and loads the server again');
  assert.match(source, /if\(win&&origin===config\.server\)\{await reopenConnectedWindow\(\);return \{ok:true,same:true\};\}/,
    'choosing the server you are already on re-enters through the helper');
  assert.match(source, /if\(windowAccount===company\.key\(\)\)\{await reopenConnectedWindow\(\);return;\}/,
    'relinking to the same account re-enters through the helper too');
  assert.match(source, /function accountChanged\(\)\{[\s\S]*?shellAttach\.reset\(win\)/,
    'and a sign-out drops the record with the session it proved');
});

test('the client invents no second source of truth and no bar of its own', () => {
  const module = read(MODULE);
  for (const forbidden of ['setInterval', 'setTimeout', 'fetch(', 'requestAnimationFrame']) {
    assert.equal(module.includes(forbidden), false, `shell-attach.cjs must not poll or fetch (found ${forbidden})`);
  }
  // ONE timer in the whole connected path, and it is the idle lock that already existed.
  const timers = (read(MAIN).match(/setInterval\(/g) || []).length;
  assert.equal(timers, 1, `main.cjs must keep its one interval (the idle lock), found ${timers}`);
  // The connected bar is the SERVER's document: the client has no markup for it.
  const html = read(path.join(ROOT, 'desktop', 'shell.html'));
  for (const serverSide of ['id="shell-bar"', 'id="shell-frame"', 'sf-right', 'sf-orb']) {
    assert.equal(html.includes(serverSide), false, `the client's own document must not build the connected bar (found ${serverSide})`);
  }
  const shell = read(path.join(ROOT, 'desktop', 'shell.mjs'))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/getElementById\(['"](shell-bar|shell-frame)['"]\)|sf-(bar|left|right|orb)\b/.test(shell), false,
    'and its script must not touch the connected shell (comments may name it)');
});

test('the client’s hardening is unchanged, and the shell is same-origin', () => {
  const source = read(MAIN);
  assert.match(source, /const preferences=\(ses\)=>\(\{session:ses,preload:path\.join\(__dirname,'preload\.cjs'\),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,allowRunningInsecureContent:false\}\);/);
  assert.match(source, /current\.webContents\.setWindowOpenHandler\(\(\{url\}\)=>\{void openExternal\(url\);return \{action:'deny'\};\}\);/);
  // The shell is fetched from the SAME origin the window is already on, so no new origin, permission
  // or preload surface is created for it: the permission handlers still name `config.server`.
  assert.match(source, /if\(from!==config\.server&&requesting!==captureDocument\)return false;/);
  const html = read(path.join(ROOT, 'desktop', 'shell.html'));
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'/);
});

test('the journey that measures all of this is committable and parses', () => {
  assert.ok(fs.existsSync(JOURNEY));
  // A CLAIMED GATE IS NOT A RUN.
  execFileSync(process.execPath, ['--check', JOURNEY], { stdio: 'pipe' });
  const journey = read(JOURNEY);
  for (const claim of ['exactly one top-level load', 'the shell loaded once', 'must be the SAME node',
    'a same-origin top-level navigation must be refused after the attach', 'never loaded again']) {
    assert.ok(journey.includes(claim), `the journey must still assert: ${claim}`);
  }
  assert.equal(fs.readdirSync(__dirname).includes('shell-attach-journey.test.cjs'), false, 'it runs under Electron, not node --test');
});
