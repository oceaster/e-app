'use strict';
// ONE BAR AT A TIME — the gate for the defect Owen reported on 1.0.70, verbatim: "there's now 2 top
// nav bars visible within e-app, and when clicking the top one the bottom one disapears, both nav
// bars are the same but have different user buttons."
//
// Both halves of the client draw a bar now: `desktop/shell.html` is the launcher's OWN window (the
// e-server chooser) and paints the launcher's account pill, while the connected window paints the
// chrome's `#shell-bar` from `/desktop/chrome/`. `openServers()` used to show the chooser without
// touching the connection, so an authorised person who opened "Change e-server" from a live
// connection had two identical bars on screen at once, each with a different account button — and
// the chooser closing (or a new server being picked) took the other one away.
//
// These are static assertions because desktop/main.cjs only runs inside Electron; the same reason
// tests/main-shape.test.cjs reads it instead of loading it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAIN = fs.readFileSync(path.join(ROOT, 'desktop', 'main.cjs'), 'utf8');
const CHROME = path.join(ROOT, 'desktop', 'chrome.html');

/** The body of one top-level function, from its declaration to the next one. */
function body(name) {
  const start = MAIN.indexOf(`\nasync function ${name}(`);
  const alt = MAIN.indexOf(`\nfunction ${name}(`);
  const from = start === -1 ? alt : start;
  assert.ok(from !== -1, `${name} is declared in desktop/main.cjs`);
  const rest = MAIN.slice(from + 1);
  const end = rest.search(/\n(?:async )?function |\nconst |\nlet /);
  return end === -1 ? rest : rest.slice(0, end);
}

test('the chooser puts a live connection away, at its one door', () => {
  // 1.0.71 hid the connection inside openServers() only, and the report came back unchanged: the
  // chooser is opened from other paths (a failed connection, a retry, the second-instance wake,
  // the update pane), and every one of them ends up in setupWindow().
  const setup = body('setupWindow');
  const hide = setup.indexOf('win.hide()');
  const show = setup.indexOf('setup.show()');
  assert.ok(hide !== -1, 'showing the chooser must hide a live connection');
  assert.ok(hide < show, 'the connection is hidden BEFORE the chooser is raised');
  assert.match(setup, /chooserHides=win/, 'the hidden window is remembered so it can come back');
  assert.match(setup, /win\.isVisible\(\)/, 'a hidden connection is left alone');
  const open = body('openServers');
  assert.ok(!/win\.hide\(\)/.test(open), 'and there is exactly one place that does it');
});

test('a chooser that closes without connecting brings the connection back', () => {
  const match = /setup\.on\('closed',\(\)=>\{([\s\S]*?)\}\);\s*return setup;/.exec(MAIN);
  assert.ok(match, "the chooser's closed handler is wired");
  const handler = match[1];
  assert.match(handler, /const back=chooserHides;chooserHides=null;/, 'the remembered window is taken once');
  assert.match(handler, /back===win/, 'only the window that is still the connection is restored');
  assert.match(handler, /back\.show\(\)/, 'the connection is shown again');
  assert.match(handler, /if\(!win&&!quitting\)app\.quit\(\);/, 'with no connection at all the app still quits with its last window');
});

test('the chooser wins over a connection for focus, and raising either puts the other away', () => {
  const show = body('show');
  assert.match(show, /setup\.isVisible\(\)\?setup:null/, 'a visible chooser is the window to raise');
  assert.match(show, /chooser\|\|win\|\|setup/, 'the chooser is preferred, then the connection');
  assert.match(show, /if\(target===win\)closeChooser\(\)/, 'raising the connection closes the chooser');
  assert.match(show, /if\(target===setup&&win/, 'raising the chooser takes the connection with it');
  assert.match(show, /\{chooserHides=win;win\.hide\(\);\}/, 'the connection is remembered and hidden');
});

test('only the chooser loads the launcher document: the connected window is the chrome', () => {
  const loads = MAIN.split('loadFile(shellFile)').length - 1;
  assert.equal(loads, 1, 'desktop/shell.html is one window\'s document, not two');
  assert.match(body('setupWindow'), /setup\.loadFile\(shellFile\)/, 'and that window is the chooser');
});

test('the connected window opens the chrome document, not the launcher document', () => {
  const attach = fs.readFileSync(path.join(ROOT, 'desktop', 'shell-attach.cjs'), 'utf8');
  assert.match(attach, /\/desktop\/chrome\//, 'the connected window opens /desktop/chrome/');
});

test('the chrome in this bundle is the server\'s own copy, byte for byte', (t) => {
  // The connected window runs the chrome the SERVER serves (api/profile_assets/desktop_chrome.zip);
  // desktop/chrome.html and its siblings in the asar are the vendored copy of that archive, and a
  // client whose copy drifted paints one bar's markup and asks the other's scripts what a press
  // means. Fails closed when a checkout is named; says so, loudly, when there is none here.
  const server = process.env.EASTER_E_SERVER || '/root/e-server';
  const archive = path.join(server, 'api', 'profile_assets', 'desktop_chrome.zip');
  if (!fs.existsSync(archive)) {
    t.diagnostic(`no e-server checkout at ${server}: the vendored chrome is unchecked on this machine`);
    return;
  }
  const unzip = require('node:child_process').execFileSync('python3', [
    '-c',
    'import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:z.read(n).hex() for n in z.namelist()}))',
    archive,
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = JSON.parse(unzip);
  assert.ok(Object.keys(files).length > 10, 'the archive carries the chrome and its vendored theme');
  for (const [name, hex] of Object.entries(files)) {
    const local = path.join(ROOT, 'desktop', name);
    assert.ok(fs.existsSync(local), `desktop/${name} is missing from the bundle`);
    assert.equal(fs.readFileSync(local).toString('hex'), hex, `desktop/${name} has drifted from the server's archive`);
  }
});

test('each window document carries exactly one bar, and the two are different documents', () => {
  // The connected window and the client's own window each own ONE bar. Two bars can only ever be
  // two documents or two windows — which is why the artifact gate (scripts/smoke.cjs) counts
  // headers in the PACKED first screen and main.cjs lets only one bar-bearing window be visible.
  const shell = fs.readFileSync(path.join(ROOT, 'desktop', 'shell.html'), 'utf8');
  const chrome = fs.readFileSync(path.join(ROOT, 'desktop', 'chrome.html'), 'utf8');
  assert.equal((shell.match(/<header\b/g) || []).length, 1, 'the client’s own window has one bar');
  assert.equal((chrome.match(/<header\b/g) || []).length, 1, 'the connected window has one bar');
  assert.match(shell, /id="app-bar"/, 'the client’s own bar is the app’s row');
  assert.match(chrome, /id="shell-bar"/, 'the connected bar is the chrome’s row');
  assert.ok(!/id="shell-bar"/.test(shell), 'and the client’s own window never paints the instance’s row');
  assert.ok(!/id="app-bar"/.test(chrome), 'nor the instance’s window the client’s');
});
