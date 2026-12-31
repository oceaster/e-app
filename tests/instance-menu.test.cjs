'use strict';
// THE INSTANCE MENU'S STATIC GATE — the wiring no browser is needed to prove.
//
// The measured half is tests/instance-menu-journey.cjs (the real document in a real Electron
// window: rows, role actions, the create and rename pages, the glass bar). This file holds the
// things a screenshot cannot: the document carries every view the code addresses, the preload
// exposes exactly the six calls the page names, the main process registers them behind the one
// door, and the boot no longer has a path that skips the menu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const CHROME = read('desktop/shell.html');
const SHELL = read('desktop/shell.mjs');
const CARD = read('desktop/vendor/servers/card.mjs'); // the website's own, one card for both
const PRELOAD = read('desktop/preload.cjs');
const MAIN = read('desktop/main.cjs');

test('the document carries the menu and the create page, and no rename page', () => {
  for (const id of ['client-servers', 'servers', 'server-list', 'instance-create', 'create-instance-view',
    'create-instance', 'create-name', 'server-shop', 'checkout', 'create-submit', 'server-rack', 'servers-summary', 'layout-switch', 'servers-refresh', 'servers-open',
    'instances-unavailable',
    'instances-error', 'instances-retry']) {
    assert.ok(CHROME.includes(`id="${id}"`), `the document must carry #${id}`);
  }
  // THE ROW ACTIONS ARE BUILT IN THE RENDERER, from the service's own `role`; the document must
  // not ship a hard-coded owner or member action that could disagree with it.
  assert.equal(/server-rename"|server-delete"|server-leave"/.test(CHROME), false, 'row actions are not frozen into the markup');
  // THE NAME IS THE SERVER'S (Owen, 2026-12-22): renamed by its owner in that server's System > Settings.
  assert.equal(/rename-instance|server-rename|renameInstance/.test(CHROME + SHELL), false, 'the list offers no rename');
});

test('the renderer names the seven calls and draws every part of a row', () => {
  for (const call of ['bridge.instances()', 'bridge.plans()', 'bridge.coupon(', 'bridge.createInstance(',
    'bridge.changePlan(', 'bridge.paymentMethod(', 'bridge.deleteInstance(', 'bridge.undoDeleteInstance(', 'bridge.leaveInstance(']) {
    assert.ok(SHELL.includes(call), `shell.mjs must call ${call}`);
  }
  // One row carries the requirement's two identifiers and the role: display name, domain, role.
  for (const part of ["'server-name'", "'server-origin'", "'server-role'", "'server-owner'",
    "'server-actions'"]) {
    assert.ok(CARD.includes(part), `a row must include ${part}`);
  }
  // OWNER AND MEMBER ARE THE SERVICE'S `role`, never a guess from who is signed in.
  assert.match(CARD, /server\.rank==='admin'\?'Admin':'User'/, 'the rank comes from the service');
  assert.match(CARD, /:server\.development\?\[\]/, 'the development server offers no Plan or Delete');
  assert.match(SHELL, /bridge\.invitation\(inst\.id,inst\.inviteId,decision\)/, 'an invitation is answered from its card');
  assert.equal(/add-server|server-add|addServer/.test(SHELL + CHROME), false, 'joining is by invitation only');
  // The plan list is the service's and the page never invents a price.
  assert.match(SHELL, /create-submit'\)\.disabled=!\(plan&&plans\.configured\)/, 'the create action needs a configured catalogue');
  // The signed-out mood is one body attribute, set from the account the main process publishes.
  assert.match(read('desktop/setup-account.mjs'), /document\.body\.dataset\.accountState=next\.account\?'signed-in':'signed-out'/, 'the bar mood is the account state');
  // THE ERROR STATE'S WAY THROUGH. This handler was dropped once in a rewrite and the
  // button kept its label while doing nothing; a static gate is cheap and the journey clicks it.
  assert.match(SHELL, /\$\('servers-fallback'\)\.onclick=/, 'the remembered-server fallback is wired');
  // THE PLAN ACTION OPENS THE CHANGE-PLAN PAGE. It used to throw a ReferenceError on a
  // module-level `state` name that does not exist, so the button kept its label and did
  // nothing; the journey clicks it, and this asserts the shape the journey depends on.
  assert.match(SHELL, /const DOES=\{[^\n]*plan:startPlanChange/, 'the Plan button opens the change-plan page');
  assert.match(SHELL, /function startPlanChange[\s\S]*?current\.plans\?\.rows[\s\S]*?bridge\.view\('change-plan'\)/, 'the plan page reads the last published state and switches the view');
});

test('the preload exposes the instance calls and nothing secret', () => {
  const setup = PRELOAD.slice(PRELOAD.indexOf("exposeInMainWorld('eServerSetup'"), PRELOAD.indexOf("exposeInMainWorld('eServerChrome'"));
  assert.match(setup, /instances:\(\)=>ipcRenderer\.invoke\('client:instances-refresh'\)/);
  assert.match(setup, /plans:\(\)=>ipcRenderer\.invoke\('client:instance-plans'\)/);
  assert.match(setup, /createInstance:payload=>ipcRenderer\.invoke\('client:instance-create',payload\)/);
  assert.doesNotMatch(setup, /renameInstance|instance-rename/);
  assert.match(setup, /changePlan:\(id,plan\)=>ipcRenderer\.invoke\('client:instance-plan',id,plan\)/);
  assert.match(setup, /deleteInstance:id=>ipcRenderer\.invoke\('client:instance-delete',id\)/);
  assert.match(setup, /leaveInstance:id=>ipcRenderer\.invoke\('client:instance-leave',id\)/);
  assert.doesNotMatch(setup, /token|bearer|authorization|credential/i, 'no credential crosses this bridge');
});

test('the main process registers all seven behind the setup window door', () => {
  for (const channel of ['client:instances-refresh', 'client:instance-plans', 'client:instance-create',
    'client:instance-plan', 'client:instance-payment-method', 'client:instance-delete', 'client:instance-leave']) {
    assert.ok(MAIN.includes(`ipcMain.handle('${channel}'`), `main.cjs must handle ${channel}`);
  }
  // EVERY handler is wrapped in `answered`, which is `local(event)` + a sentence-shaped refusal.
  const block = MAIN.slice(MAIN.indexOf("ipcMain.handle('client:instances-refresh'"), MAIN.indexOf("ipcMain.handle('client:instance-leave'") + 200);
  for (const line of block.split('\n').filter((text) => text.includes('ipcMain.handle'))) {
    assert.ok(line.includes('answered('), `every instance handler goes through the answered door: ${line.trim()}`);
  }
  // The owner's delete confirmation names the paid period, because the instance is NOT gone yet.
  assert.match(MAIN, /keeps running until the period you paid for ends/, 'the delete confirmation says what actually happens');
});

test('auto join is the one exception to the menu, and only the launch path can take it', () => {
  // Owen, 2026-12-11: an instance flagged Auto Join opens by itself on a launch that signed itself in.
  // Since 2026-12-31 it is chosen under On Startup, beside the server count.
  assert.equal((MAIN.match(/await autoJoin\(\)/g) || []).length, 1, 'one caller: the launch');
  assert.match(MAIN, /if\(skipAutoJoin\|\|!await autoJoin\(\)\)\{/, 'a link skips it, and a refusal falls back to the menu');
  assert.match(MAIN, /ipcMain\.handle\('client:auto-join',answered\(/, 'the switch goes through the setup window door');
});

test('without an auto join the instance menu is the first screen of a signed-in boot', () => {
  // THE RETIRED BEHAVIOUR: a stored `openOnStart` used to send the app straight to the last
  // server. Owen, 2026-11-09: the menu is always the first screen after boot or sign-in.
  assert.equal(/config\.openOnStart\s*=/.test(MAIN), false, 'nothing sets openOnStart any more');
  assert.equal(/openOnStart\s*&&/.test(MAIN), false, 'nothing branches on openOnStart any more');
  assert.match(MAIN, /if\(company\?\.authorized\(\)\)await afterCompany\(\);else await connect\(\);/, 'a signed-in boot opens the account screens');
  assert.match(MAIN, /setupWindow\(\);await Promise\.all\(\[refreshServers\(\),refreshInstances\(\),refreshTailnet\(\)\]\)/, 'the menu reads both sources when it opens');
});

test('the transport keeps the account token out of every answer', () => {
  const source = read('desktop/instances.cjs');
  assert.match(source, /Authorization:'Bearer '\+bearer/, 'one bearer header');
  assert.equal((source.match(/this\.credential\(\)/g) || []).length, 1, 'one door to the Company token');
  assert.doesNotMatch(source, /console\.log|console\.error/, 'no request or answer is logged');
});

test('My Servers and the shop are the website’s own files, unchanged since they were copied', () => {
  const crypto = require('node:crypto'), folder = 'desktop/vendor/servers/';
  const sums = read(folder + 'SHA256SUMS').trim().split('\n').map(line => line.split('  '));
  assert.deepEqual(sums.map(([, name]) => name), ['badges.mjs', 'card.mjs', 'carousel.mjs', 'coupon.mjs', 'rack.mjs', 'servers.css', 'shop.mjs', 'zones.mjs']);
  for (const [sum, name] of sums) assert.equal(crypto.createHash('sha256').update(read(folder + name)).digest('hex'), sum, name + ' is changed on the website, then synchronized');
});

test('the rack asks the main process, and a bill opens only on the payment service', () => {
  for (const channel of ['client:instance-read', 'client:instance-zone', 'client:bill', 'client:layout']) {
    assert.ok(MAIN.includes(`ipcMain.handle('${channel}',answered(`), channel);
  }
  assert.match(MAIN, /url\.protocol!=='https:'\|\|url\.hostname!=='invoice\.stripe\.com'/);
});
