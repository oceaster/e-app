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

test('the chooser raises itself through the one door, which puts a live connection away', () => {
  const setup = body('setupWindow');
  assert.match(setup, /if\(setup&&!setup\.isDestroyed\(\)\)\{showWindow\(setup\);return setup;\}/,
    'an existing chooser is raised through showWindow()');
  const only = body('onlyOneVisible');
  assert.match(only, /chooserHides=win;win\.hide\(\)/, 'and that door hides the connection, remembering it');
  assert.match(only, /!other\.isVisible\(\)/, 'a window that is already hidden is left alone');
  assert.ok(!/win\.hide\(\)/.test(body('openServers')), 'no phase keeps its own copy of the rule');
});

test('a chooser that closes without connecting brings the connection back', () => {
  const match = /setup\.on\('closed',\(\)=>\{([\s\S]*?)\}\);\s*return setup;/.exec(MAIN);
  assert.ok(match, "the chooser's closed handler is wired");
  const handler = match[1];
  assert.match(handler, /const back=chooserHides;chooserHides=null;/, 'the remembered window is taken once');
  assert.match(handler, /back===win/, 'only the window that is still the connection is restored');
  assert.match(handler, /showWindow\(back\)/, 'the connection comes back through the same door');
  assert.match(handler, /if\(!win&&!quitting&&!\(tray&&dexter\?\.serving\(\)\)\)app\.quit\(\);/, 'with no connection the app quits with its last window, unless this desktop is serving DexNet');
});

test('the chooser wins over a connection for focus, and the door puts the other away', () => {
  const show = body('show');
  assert.match(show, /setup\.isVisible\(\)\?setup:null/, 'a visible chooser is the window to raise');
  assert.match(show, /const raised=chooser\|\|win\|\|setup;\s*startHidden=false;resumeShow=null;\s*if\(raised\)showWindow\(raised\);else void openServers\(\);/, 'the chooser is preferred, then the connection; a node left in the tray gets the list');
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
  const server = process.env.EASTER_E_SERVER;
  if (!server) return t.skip('Set EASTER_E_SERVER to compare against a specific server checkout.');
  const archive = path.join(server, 'api', 'profile_assets', 'desktop_chrome.zip');
  assert.ok(fs.existsSync(archive), `Missing server chrome archive: ${archive}`);
  const unzip = require('node:child_process').execFileSync('python3', [
    '-c',
    'import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({n:z.read(n).hex() for n in z.namelist()}))',
    archive,
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const files = JSON.parse(unzip);
  assert.ok(Object.keys(files).length > 10, 'the archive carries the chrome and its vendored theme');
  // These styles belong to the launcher snapshot and have their own integrity checks.
  const launcherStyles = new Set(['launcher-bindings.css', 'launcher-light.css',
    'launcher-light-adapter.css', 'account-control.css'].map(name => 'vendor/launcher/theme/' + name));
  for (const [name, hex] of Object.entries(files)) {
    // Account seeding is the app's adapter: it resolves the avatar before mounting.
    if (name === 'account-mount.js' || launcherStyles.has(name)) continue;
    const local = path.join(ROOT, 'desktop', name);
    assert.ok(fs.existsSync(local), `desktop/${name} is missing from the bundle`);
    assert.ok(fs.readFileSync(local).equals(Buffer.from(hex, 'hex')), `desktop/${name} has drifted from the server's archive`);
  }
});

test('each window document carries exactly one bar, and the two are different documents', () => {
  // The connected window and the client's own window each own ONE bar. Two bars can only ever be
  // two documents or two windows — which is why the artifact gate (scripts/smoke.cjs) counts
  // headers in the PACKED first screen and main.cjs lets only one bar-bearing window be visible.
  const strip = (html) => html.replace(/<!--[\s\S]*?-->/g, '');  // a comment is not an element
  const shell = strip(fs.readFileSync(path.join(ROOT, 'desktop', 'shell.html'), 'utf8'));
  const chrome = strip(fs.readFileSync(path.join(ROOT, 'desktop', 'chrome.html'), 'utf8'));
  assert.equal((shell.match(/<header\b/g) || []).length, 1, 'the client’s own window has one bar');
  assert.equal((chrome.match(/<header\b/g) || []).length, 1, 'the connected window has one bar');
  assert.match(shell, /id="app-bar"/, 'the client’s own bar is the app’s row');
  assert.match(chrome, /id="shell-bar"/, 'the connected bar is the chrome’s row');
  assert.ok(!/id="shell-bar"/.test(shell), 'and the client’s own window never paints the instance’s row');
  assert.ok(!/id="app-bar"/.test(chrome), 'nor the instance’s window the client’s');
});

test('the running app hides every other bar-bearing window, whatever path showed one', () => {
  // Three releases of path-by-path fixes did not hold, so the invariant is enforced by the app:
  // whichever bar-bearing window is shown hides the other, and both windows re-check when they
  // become visible from anywhere else (a tray press, an OS restore, a path added later).
  const only = body('onlyOneVisible');
  assert.match(only, /BrowserWindow\.getAllWindows\(\)/, 'it walks the live window list, not a remembered pair');
  assert.match(only, /if\(other===win&&window===setup\)\{chooserHides=win;win\.hide\(\);continue;\}/, 'showing the chooser hides the connection and remembers it');
  assert.match(only, /if\(other===setup\)closeChooser\(\);else other\.hide\(\)/, 'showing the connection closes the chooser');
  const show = body('showWindow');
  assert.match(show, /onlyOneVisible\(window\);window\.show\(\)/, 'there is one line that shows a bar-bearing window');
  for (const hook of [/setup\.on\('show',\(\)=>onlyOneVisible\(setup\)\)/, /win\.on\('show',\(\)=>onlyOneVisible\(win\)\)/]) {
    assert.match(MAIN, hook, 'each bar-bearing window re-checks when it is shown from elsewhere');
  }
  const raises = MAIN.match(/\b(?:win|setup|current)\.show\(\)/g) || [];
  assert.deepEqual(raises, [], `no window may be raised except through showWindow(), found ${JSON.stringify(raises)}`);
});
