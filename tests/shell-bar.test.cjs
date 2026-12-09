'use strict';
// THE BAR ON THE CLIENT'S OWN SCREENS — the static half of the gate, and the byte-clean half.
//
// Owen, 2026-11-08: "the top nav bar should always be present while logged in via e-app, especially
// during the e-server instance selection screen and such things. Just only the user button is
// available when not connected to an e-server instance :)"
//
// The MEASURED half is tests/shell-bar-journey.cjs — the real document in a real Electron window,
// with the bar's height, the pill's box, the empty right-hand side and the same bar node asserted
// across every state. A browser cannot prove that and a regex cannot either, so this file does not
// pretend to: it holds the two things a screenshot cannot (Diana's sheet is BYTE FOR BYTE hers, and
// the markup is hers too) and points at the journey for the rest.
//
//   xvfb-run -a npx electron --no-sandbox tests/shell-bar-journey.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SHELL = path.join(ROOT, 'desktop', 'shell.html');
const ADAPTER = path.join(ROOT, 'desktop', 'shell-bar-adapter.css');
const BAR = path.join(ROOT, 'desktop', 'vendor', 'launcher', 'theme', 'shell-frame.css');
const MODULE = path.join(ROOT, 'desktop', 'shell.mjs');
const JOURNEY = path.join(ROOT, 'tests', 'shell-bar-journey.cjs');
//: Diana's handoff. The source this file is vendored from, and the check fails closed without it.
const STUDIO = process.env.DIANA_STUDIO || '/home/diana/Documents/handoff/surface-pass';

const read = (file) => fs.readFileSync(file, 'utf8');

const STUDIO_SHEET = path.join(STUDIO, 'shell-frame.css');
test('Diana’s bar sheet is the vendored copy, byte for byte', { skip: fs.existsSync(STUDIO_SHEET) ? false : `Diana's handoff is not at ${STUDIO_SHEET}; set DIANA_STUDIO to check the bytes` }, () => {
  const source = STUDIO_SHEET;
  assert.ok(fs.existsSync(BAR), 'the client vendors her bar sheet at desktop/vendor/launcher/theme/shell-frame.css');
  const hers = fs.readFileSync(source);
  const ours = fs.readFileSync(BAR);
  assert.equal(ours.equals(hers), true, `the vendored bar sheet has drifted from Diana's (${ours.length} vs ${hers.length} bytes)`);
  // THE MEASUREMENTS HER NOTES FIX, read out of the file rather than remembered: a hand edit here
  // would move the whole product's bar.
  const css = ours.toString('utf8');
  for (const token of ['--sf-bar:56px', '--sf-target:32px', '--sf-account:52px', '--sf-pad:12px', '--sf-gap:4px', '--sf-cluster-gap:12px']) {
    assert.ok(css.includes(token), `her sheet must still declare ${token}`);
  }
  assert.match(css, /body\.shell-frame\s*\{[^}]*grid-template-rows:var\(--sf-bar\) minmax\(var\(--sf-zero\),1fr\)/,
    'the document is her grid: the bar row, then the content row');
});

test('the host difference is ONE adapter, and it holds no geometry of its own', () => {
  assert.ok(fs.existsSync(ADAPTER), 'the adapter is named: desktop/shell-bar-adapter.css');
  const css = read(ADAPTER);
  // THE RULE THAT KEEPS HER ARITHMETIC HERS: no `--sf-*` token is declared outside her sheet, so a
  // future edit cannot quietly move the bar, the pill or the padding from here.
  assert.equal(/--sf-[a-z-]+\s*:/.test(css.replace(/var\(--sf-[a-z-]+\)/g, '')), false,
    'the adapter may READ her tokens and must never declare one');
  // THE BAR IS A ROW, NOT A RE-WRAP (ticket d470ba67): the body is the site's account page, and the
  // adapter adds the row above it. Her sheet's own `body.shell-frame` grid is NOT applied, because
  // that class would also repaint the page's ground.
  // THE FIRST ROW IS `auto`, AND THAT IS THE CONTRACT CHANGE: it was `var(--sf-bar)`, Diana's fixed
  // 56px row, which was right while this document painted HER bar. The document paints the SITE's
  // header now, whose height is 84px at and below 700 and 56px above; with the old fixed row the
  // page's first 28px sat under the bar (measured: body rows resolved to `56px 681px 36px` against
  // an 84px header). `auto` is the row that cannot disagree with the row it holds.
  assert.match(css, /body\.account\s*\{[^}]*display:\s*grid;[^}]*grid-template-rows:\s*auto minmax\(var\(--sf-zero\),\s*1fr\) auto/,
    'the bar is the document\'s own first row and the page is the rows below it');
  assert.match(css, /body\.account > main\.account-main\s*\{[^}]*min-height:\s*var\(--sf-zero\);[^}]*overflow:\s*auto/,
    'the page owns the scrolling in its own row');
  assert.match(css, /\.sf-account \.web-account-face\s*\{/, 'the face inside her pill slot is painted here');
  // No colour is invented: the only literals are the launcher's own face tile values.
  const literals = (css.match(/#[0-9a-f]{3,8}\b/gi) || []).map((value) => value.toLowerCase());
  assert.deepEqual([...new Set(literals)].sort(), ['#536b66', '#eedbb2'],
    'the adapter adds no colour of its own — the teal tile and the cream letter are the launcher’s');
});

test('this window has the SITE’S header: the mark on the left, the site’s account control right', () => {
  // OWEN, 2026-12-07, verbatim: "the e-app top nav bar while not logged into an e-server does not
  // look anything like the user button or top nav found on https://easter.company". The first
  // version of this row was the app's own invention; this one is the site's header structure with
  // the site's own account-control sheet, and the test holds BOTH halves: the markup shape and the
  // vendored sheet being the site's bytes.
  const html = read(SHELL);
  // COMMENTS ARE NOT ELEMENTS. The document explains itself in HTML comments and one of them quotes
  // the site's own header; counting headers must count elements, or the explanation is the second bar.
  const elements = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(html, /<body class="account" data-account-state="signed-out">/, 'the local document is the site’s account page, and it starts in the signed-out glass mood');
  assert.equal(/shell-local/.test(html), false, 'no wrapper between the body and the card: the page paints itself');
  const body = elements.slice(elements.indexOf('>', elements.indexOf('<body')) + 1);
  const firstElement = body.match(/<(?!\/|!)([a-z0-9-]+)/i)[1].toLowerCase();
  assert.equal(firstElement, 'header', `the bar must be the first thing in the document, found <${firstElement}>`);
  assert.equal((elements.match(/<header\b/g) || []).length, 1, 'ONE bar, not two: a second header is the duplicate he reported');
  // THE SITE'S OWN STRUCTURE, element for element.
  assert.match(elements, /<header class="site-header" id="app-bar">/, 'the site’s header element');
  assert.match(elements, /<div class="site-header-top">/, 'the site’s top row');
  assert.match(elements, /<a class="wordmark" id="app-home" href="#home" aria-label="e-app home" title="e-app"><img class="wordmark-mark" src="vendor\/launcher\/site\/ec-logo\.svg"/,
    'the wordmark is the app’s home control, carrying the site’s own phoenix');
  assert.match(elements, /<nav class="site-header-tools" aria-label="Account">/, 'the site’s tools cluster holds the account control');
  assert.match(elements, /<button class="web-account-nav" id="account-button" type="button" aria-haspopup="menu"/,
    'and the control is the site’s own button');
  assert.match(elements, /<span class="web-account-face" aria-hidden="true"><span class="web-account-initial"><\/span><img class="web-account-picture" alt="" decoding="async" hidden><\/span><span class="web-account-name"><\/span>/,
    'with the site’s face slot and its name slot');
  assert.match(elements, /<div class="desktop-profile-menu" id="account-menu"[^>]*role="menu"[^>]*>.*?data-account-row="profile">My Profile<\/button>.*?<button id="signout"[^>]*role="menuitem">Sign out<\/button><\/div>/s,
    'and the account menu’s rows');
  assert.equal(/<button[^>]*>\s*<button/.test(elements), false, 'no control may be nested inside the account button');
  assert.ok(elements.indexOf('id="app-home"') < elements.indexOf('id="account-pill"'), 'the mark is left of the account control');
  // NOTHING OF THIS APP'S OLD INVENTED ROW SURVIVES.
  for (const forbidden of ['sf-bar', 'sf-left', 'sf-right', 'app-bar-home', 'sf-orb', 'sf-menu',
    'sf-agents', 'agent-pill', 'swarm-pill', 'processes-pill', 'sf-status']) {
    assert.equal(elements.includes(forbidden), false, `the client’s own bar must not contain ${forbidden}`);
  }
  // THE SHEETS, IN THE ORDER THAT LETS THE SITE WIN: the site's account control first, then the row.
  const order = ['vendor/launcher/site/account-control.css', 'app-bar.css',
    'vendor/launcher/account/account.css', 'shell.css', 'vendor/launcher/theme/shell-frame.css', 'shell-bar-adapter.css']
    .map((href) => html.indexOf(href));
  assert.deepEqual(order.every((at) => at > 0), true, 'every sheet must be linked');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'the site’s control sheet loads before the row, and the page’s sheets after it');
  // The page's own elements follow the bar directly, exactly as the site's document has them.
  assert.match(html, /<a class="account-skip" href="#account-root">Skip to account<\/a>\s*<main class="account-main">/, 'the page’s own skip link and main follow the bar');
  assert.match(html, /<footer class="account-footer">[\s\S]*<\/body>/, 'and the page footer closes the document');
});

test('the site’s account-control sheet and mark are the site’s own bytes', () => {
  // The pill is the site's pill only if the sheet painting it is the site's sheet. Both files are
  // copies of what https://easter.company serves, and the hashes below are the ones measured there
  // on 2026-12-07: an edit here is a fork of the site's control, and it must be a deliberate one.
  const crypto = require('node:crypto');
  const dir = path.join(ROOT, 'desktop', 'vendor', 'launcher', 'site');
  const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  assert.equal(digest(path.join(dir, 'account-control.css')), 'dcd71260c1f267cad23fd00c66e71ebbdb143baffc78e56dbf2aa845d7f8ea14',
    'desktop/vendor/launcher/site/account-control.css must stay the site’s sheet (one url() was repointed at the vendored mark)');
  assert.equal(digest(path.join(dir, 'ec-logo.svg')), 'da1a397b7576bd2e17d3b5ce112c601cdf2112aafb8d1d63743deb50de77bb2c',
    'desktop/vendor/launcher/site/ec-logo.svg must stay the site’s phoenix');
  // And the row itself reads the site's tokens, never a colour of its own.
  const css = read(path.join(ROOT, 'desktop', 'app-bar.css'));
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(css), false, 'app-bar.css declares no colour: the site’s tokens do the painting');
  // THE SITE'S TOKEN BRIDGE IS WHAT LETS ITS SHEET PAINT AT ALL. The vendored account-control sheet
  // names its colours `--accent`/`--gold`/…, this window's theme names them `--ec-*`; without the six
  // declarations easter.company/styles.css opens with (line 1, read 2026-12-08), `--accent` was
  // undefined here and the pill painted a transparent border with inherited ink — the measured
  // reason it did not look like the site's pill.
  for (const pair of ['--bg: var(--ec-bg)', '--line: var(--ec-line)', '--ink: var(--ec-ink)', '--muted: var(--ec-muted)', '--accent: var(--ec-accent)']) {
    assert.ok(css.includes(pair), `app-bar.css must bridge the site’s token ${pair}`);
  }
  // AN APP BAR IS THE WINDOW'S EDGE, NOT A PAGE'S COLUMN. The site's header is a page column
  // (`min(1120px, calc(100% - 96px))`, measured in a browser at 1200: x=48 w=1104) and pasting that
  // into a 680-wide window is what Owen called "extremely ugly and poor work" on 2026-12-07 — a
  // floating box with 48px of empty page either side of it, 84px tall. The row is full-bleed now,
  // at the app's own scale, and no page column width survives here.
  assert.match(css, /width:\s*100%/, 'the row spans the window');
  assert.match(css, /padding:\s*0 16px/, 'and takes the app’s own gutter');
  // Comments may quote the site's box (they explain why it is not used); a DECLARATION may not.
  const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/min\(1120px/.test(declarations), false, 'no page column width survives in a declaration');

  // THE SITE'S ACCOUNT SHEET IS SCOPED TO `.web-mode` (26 of its rules), and the live page carries it
  // on <html> — measured in a browser on 2026-12-08: `<html lang="en" data-easter-theme="light"
  // class="js web-mode">`. This document carried no such class, so every one of those rules was dead
  // here and the pill in the row was painted by nothing at all.
  const shell = read(SHELL);
  assert.match(shell, /<html lang="en" class="web-mode">/, 'the document carries the site’s own mode class');
  // THE PILL'S BORDER IS THE SITE'S 31% MIX IN LIGHT TOO: the launcher's own light adapter
  // (desktop/vendor/launcher/theme/launcher-light.css:247) turns it solid for its five-link bar, and
  // the site's measured border in light is `1px color(srgb 0.427 0.310 0.847 / 0.31)`.
  assert.match(css, /#account-pill \.web-account-nav\s*\{\s*border-color:\s*color-mix\(in srgb, var\(--accent\) 31%, transparent\)/,
    'the site’s own pill border is restored at id specificity, still as one token mix');
});


test('the client’s hardening is untouched by a local bar', () => {
  const html = read(SHELL);
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(csp, 'the document keeps its CSP meta');
  assert.match(csp[1], /default-src 'none'/);
  assert.match(csp[1], /script-src 'self'/);
  assert.match(csp[1], /style-src 'self'/);
  assert.match(csp[1], /img-src 'self' data:/, 'a face is a data: URI or the app’s own icon — never a remote request');
  assert.match(csp[1], /connect-src 'none'/);
  // No script, no style and no remote asset is added by the bar.
  assert.equal(/<script src="https?:\/\//.test(html), false, 'the bar adds no remote script');
  assert.equal(/style=/.test(html), false, 'the bar adds no inline style, which the CSP would refuse anyway');
});

test('the pill is filled from the account the main process publishes, and never from a URL', () => {
  const source = read(MODULE);
  assert.match(source, /function drawAccountPill\(account\)/, 'one function owns the pill');
  assert.match(source, /drawAccountPill\(state\.account\);/, 'and the state publish is what calls it');
  assert.match(source, /button\.setAttribute\('aria-label',label\);button\.title=label;/, 'the accessible name and the tooltip are the account’s name');
  assert.match(source, /account\.picture\.startsWith\('data:image\/png;base64,'\)/,
    'the portrait must be the account document’s own data URI; anything else would be a request the CSP refuses');
  assert.match(source, /picture\.removeAttribute\('src'\)/, 'a signed-out window drops the source rather than leaving a stale face');
  assert.match(source, /id="account-pill"|'account-pill'/, 'the pill is the document’s own id');
  assert.match(source, /\$\('account-button'\)\.addEventListener\('click',showAccount\)/, 'the account button is a working control');
  // SIGNED OUT THE CONTROL IS THE SITE'S "Sign in" PILL, NOT NOTHING. Owen, 2026-12-07: the row must
  // look like easter.company's header, whose right-hand control is present in both moods. This test
  // used to pin `pill.hidden=true` — the contract Owen's complaint is about — so it changed with the
  // contract, and the reason is in the commit.
  assert.match(source, /nameSlot\.textContent='Sign in';/, 'signed out the name slot reads "Sign in", exactly as the site’s control does');
  assert.match(source, /button\.setAttribute\('aria-label','Sign in'\);button\.title='Sign in';/, 'and its accessible name and tooltip say the same');
  assert.match(source, /face\.hidden=true;/, 'signed out there is no face tile: a face would read as a signed-in person');
  assert.equal(/pill\.hidden=true;/.test(source), false, 'the pill is never hidden: an empty tools cluster is what did not look like the site');
});

test('the journey that measures all of this is committable and parses', () => {
  assert.ok(fs.existsSync(JOURNEY), 'tests/shell-bar-journey.cjs is the measured half');
  // A CLAIMED GATE IS NOT A RUN: the file that was never parsed is the file that ships broken.
  execFileSync(process.execPath, ['--check', JOURNEY], { stdio: 'pipe' });
  execFileSync(process.execPath, ['--check', path.join(__dirname, 'fixtures', 'shell-bridge.cjs')], { stdio: 'pipe' });
  const journey = read(JOURNEY);
  for (const claim of ["the bar is the site's header box", 'the signed-in pill is the site’s with-face pill', 'the account control is the right-hand control', 'the app’s own mark is the bar’s left control in every state',
    'the bar is the SAME DOM node', 'the document loaded once and stayed', "the pill carries the account name", "signed out the control is the site's Sign in pill"]) {
    assert.ok(journey.includes(claim), `the journey must still assert: ${claim}`);
  }
  // It runs Electron, so it must NOT be swept up by the app's plain node suite.
  assert.equal(fs.readdirSync(__dirname).includes('shell-bar-journey.test.cjs'), false, 'the journey is not a node --test file');
});
