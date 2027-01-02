'use strict';
// THE INSTANCE MENU'S JOURNEY, IN THE REAL CLIENT WINDOW.
//
// Owen, 2026-11-09: the instance menu is the first screen after sign-in; every instance carries a
// display name and a domain; the owner renames and deletes (the plan cancels at the end of the paid
// period) and a member leaves; a new instance is created through a full page with a plan and
// Stripe. This drives that page with the same published state the main process publishes and
// asserts what the person can SEE and what the page ASKS the main process to do.
//
// The service itself is desktop/instances.cjs's own contract, proved by tests/instances.test.cjs
// against a transport double; this file proves the other half — the screen.
//
// Not part of `node --test`: it needs Electron and a display.
//   xvfb-run -a npx electron tests/instance-menu-journey.cjs
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const SHELL = process.env.INSTANCE_MENU_SHELL || path.join(ROOT, 'desktop', 'shell.html');
const PRELOAD = path.join(__dirname, 'fixtures', 'shell-bridge.cjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'instance-menu-home-'));
app.setPath('userData', home);

const ACCOUNT = { id: 7, username: 'oceaster', name: 'Owen Easter', roles: ['owner'], providers: ['microsoft'], picture: null };
const USAGE = { aiUsedNano: 371908187, aiTotalNano: 33870967741, storageUsed: 661311791104, storageTotal: 2000000000000 };
const INSTANCES = [
  {
    id: 'cy', displayName: 'Cy', domain: 'cy.instance.easter.company', origin: 'https://cy.instance.easter.company',
    role: 'owner', owned: true, ownerName: 'Owen Easter', rank: 'owner', usage: USAGE, state: 'active',
    plan: { key: 'family', name: 'Family', includedTokensBillions: 0 },
    billing: { status: 'active', cancelAtPeriodEnd: false, currentPeriodEnd: '2026-12-01T00:00:00Z' },
    deletion: { scheduledFor: null },
  },
  {
    id: 'studio', displayName: 'Studio', domain: 'studio.instance.easter.company',
    origin: 'https://studio.instance.easter.company', role: 'owner', owned: true, ownerName: 'Owen Easter', rank: 'owner', usage: USAGE, state: 'active',
    plan: { key: 'professional', name: 'Professional', includedTokensBillions: 10 },
    billing: { status: 'pending', cancelAtPeriodEnd: false, currentPeriodEnd: null },
    deletion: { scheduledFor: null },
  },
  {
    id: 'workshop', displayName: 'Workshop', domain: 'workshop.instance.easter.company',
    origin: 'https://workshop.instance.easter.company', role: 'member', owned: false, ownerName: 'Ada', rank: 'admin', usage: {}, state: 'active',
    plan: { key: 'personal', name: 'Personal', includedTokensBillions: 1 },
    billing: { status: 'active', cancelAtPeriodEnd: false, currentPeriodEnd: null },
    deletion: { scheduledFor: null },
  },
  // AN INSTANCE THAT PREDATES DOMAINS: the service publishes null rather than inventing one.
  {
    id: 'legacy', displayName: 'Legacy', domain: null, origin: null, role: 'member', owned: false,
    ownerName: 'Ada', rank: 'user', usage: {}, state: 'active', plan: null, billing: { status: 'none', cancelAtPeriodEnd: false, currentPeriodEnd: null },
    deletion: { scheduledFor: null },
  },
  {
    id: 'easter-server', displayName: 'Easter Local', domain: 'local.example', origin: 'https://local.example',
    role: 'owner', owned: true, ownerName: 'Owen Easter', rank: 'owner', development: true, badge: 'Internal Development Server', usage: USAGE, state: 'active',
    plan: { key: 'development', name: 'Easter Development' },
    billing: { status: 'pending', cancelAtPeriodEnd: false, currentPeriodEnd: null },
    deletion: { scheduledFor: null },
  },
  {
    id: 'invited', displayName: 'Guild', domain: '', origin: '', role: 'pending', owned: false,
    ownerName: 'Ada', rank: '', inviteId: 'invite-1', usage: {}, state: 'active', plan: null,
    billing: { status: 'none' }, deletion: { scheduledFor: null },
  },
];
const SERVERS = {
  state: 'ready', limit: 50, fallback: '',
  rows: [{ id: 'c1', label: 'legacy', origin: 'https://legacy.example:8443' }],
};
const PLANS = {
  loaded: true, configured: true, mode: 'test', error: '',
  usage: [
    { key: 'paidAi', name: 'Unlimited AI', description: 'Your plan includes AI every week. On, agents carry on when it runs out and the extra is charged at each model’s rate. Off, they pause until the week resets.', enabled: true, capCents: 1000, includedIn: [] },
    { key: 'paidStorage', name: 'Unlimited cloud storage', description: 'Photos, films and music in Media are kept in cloud storage: $0.035 per GB for the most you store in a month.', enabled: true, capCents: 500, includedIn: [] },
    { key: 'fullSpeed', name: 'Overclock CPU', description: 'Quick work always runs at full speed. On, long work does too, at $0.07 per active compute hour.', enabled: true, capCents: 100, includedIn: ['family'] },
  ],
  outside: { default: 'all', choices: [['disallow', 'Disallow All'], ['plugins', 'Plugins Only'], ['browsers', 'Browsers Only'], ['all-tailnet', 'Tailscale Network Only'], ['all', 'Allow All']].map(([key, name]) => ({ key, name, description: 'About ' + name + '.', available: key !== 'all-tailnet' })) },
  usageNote: 'Paying also authorises Easter Company to charge extra usage to the same card.',
  rows: [
    { key: 'family', name: 'Family', monthlyPence: 1299, currency: 'GBP', includedTokensBillions: 0, description: 'Metered usage', price: '£12.99 / month' },
    { key: 'personal', name: 'Personal', monthlyPence: 499, currency: 'GBP', includedTokensBillions: 1, description: 'One billion tokens', price: '£4.99 / month' },
  ],
};
const BASE = {
  phase: 'setup', account: ACCOUNT, accountReady: true, version: '0.0.0-test', theme: 'dark',
  title: 'My Servers.', view: 'servers', servers: SERVERS,
  instances: { state: 'ready', rows: INSTANCES, error: '', available: true },
  plans: { loaded: false, configured: false, mode: null, rows: [], error: '' },
};

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const watchdog = setTimeout(() => {
  console.error('Workspace journey exceeded 60 seconds.');
  app.exit(1);
}, 60_000);


async function main() {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 680, height: 900, show: true,
    webPreferences: { preload: PRELOAD, nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false },
  });
  win.setContentSize(680, 900);
  await win.loadFile(SHELL);

  const run = (code) => win.webContents.executeJavaScript(code, true);
  async function until(description, expression) {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (await run(expression)) return;
      await pause(25);
    }
    assert.fail('Timed out waiting for ' + description);
  }
  await until('initial shell state', "document.querySelector('#version').textContent === '0.0.0-test'");
  let publishId = 0;
  const push = async next => {
    const version = 'fixture-' + (++publishId);
    await run(`window.__barTest.push(${JSON.stringify({...next, version})})`);
    await until('published fixture state', `document.querySelector('#version').textContent === '${version}'`);
  };

  const calls = () => run('window.__barTest.calls()');
  const report = {};

  // ── AN UPDATE IS A SCREEN OF ITS OWN (Owen, 2026-12-25): never an empty sign-in page. ──────
  for (const step of [
    { phase: 'checking', percent: null, message: 'Checking e-server client updates…' },
    { phase: 'downloading', percent: 40, message: 'Updating e-server client…' },
    { phase: 'restarting', percent: 100, message: 'Restarting e-server client…' }]) {
    await push({ phase: step.phase, accountReady: false, account: null, title: 'Updating e-app', theme: 'dark',
      message: step.message, percent: step.percent });
    const seen = await run(`({ title: document.querySelector('#title').textContent,
      message: document.querySelector('#message').textContent,
      bar: !document.querySelector('#progress').hidden, value: document.querySelector('#progress').position,
      signIn: !document.querySelector('#account-root').hidden, note: !document.querySelector('#note').hidden })`);
    assert.deepEqual({ ...seen, value: undefined }, { title: 'Updating e-app', message: step.message, bar: true,
      value: undefined, signIn: false, note: false }, step.phase);
    if (step.percent === 40) assert.ok(Math.abs(seen.value - 0.4) < 0.01, 'the bar shows 40%, not full: ' + seen.value);
  }
  await push(BASE);

  // ── A SLEEPING SERVER SAYS IT IS WAKING, and cannot be pressed twice. Others stay usable. ────
  await push({ ...BASE, waking: INSTANCES[0].origin });
  const rowOf = id => `document.querySelector('.server-row[data-instance="${id}"] .server-connect')`;
  const cardOf = id => `document.querySelector('.server-row[data-instance="${id}"]')`;
  const waking = await run(`({ busy: ${rowOf('cy')}.getAttribute('aria-busy'), off: ${rowOf('cy')}.disabled,
    words: ${cardOf('cy')}.textContent, other: ${rowOf('workshop')}.disabled, wide: document.documentElement.scrollWidth <= innerWidth })`);
  assert.ok(waking.words.includes('Waking up…') && waking.words.includes('Sorry for the wait.'), waking.words);
  const barAt = () => run(`${cardOf('cy')}.querySelector('progress[aria-label="Waking up"]').value`);
  const first = await barAt(); await pause(900); assert.ok(await barAt() > first, 'the waking bar moves');
  assert.deepEqual([waking.busy, waking.off, waking.other, waking.wide], ['true', true, false, true]);
  if (process.env.WAKING_SHOT) {
    await run(`${rowOf('cy')}.scrollIntoView({ block: 'center' })`); await pause(300);
    fs.writeFileSync(process.env.WAKING_SHOT, (await win.webContents.capturePage()).toPNG());
  }
  await push({ ...BASE, waking: '' });
  assert.equal(await run(`${rowOf('cy')}.disabled`), false, 'and it can be opened again afterwards');

  // ── the sign-in page RESPONDS. The regression this fixes was a module that threw before it
  //    subscribed to state, so the form looked alive and nothing ever happened. The real page's
  //    own form is submitted here, and the call it makes is the proof the module is wired.
  const signedInCall = await run(`(() => {
    const form = document.querySelector('#account-root form');
    const identifier = form.querySelector('input[name="identifier"]');
    const password = form.querySelector('input[name="password"]');
    if (!form || !identifier || !password) return { ok: false, form: !!form };
    identifier.value = 'oceaster';
    password.value = 'correct horse battery staple';
    form.querySelector('button[type="submit"]').click();
    return { ok: true };
  })()`);
  assert.equal(signedInCall.ok, true, 'the sign-in page still carries its form, identifier and password fields');

  const login = (await calls()).find(call => call[0] === 'login');
  assert.deepEqual(login, ['login', 'oceaster', 'correct horse battery staple'], `submitting the form asks the main process to sign in, calls=${JSON.stringify(await calls())}`);

  await push(BASE);

  // ── the first screen: one row per instance, name and domain, and the actions each role has ──
  const menu = await run(`(() => {
    const rows = [...document.querySelectorAll('#server-list .server-row')].map(row => ({
      name: row.querySelector('.server-name')?.textContent || '',
      domain: row.querySelector('.server-origin')?.textContent || '',
      badges: [...row.querySelectorAll('.server-badges .server-role')].map(b => b.textContent),
      owner: row.querySelector('.server-owner')?.textContent || '',
      actions: [...row.querySelectorAll('.server-actions button')].map(b => b.textContent),
      connect: !!row.querySelector('button.server-connect'),
    }));
    return {
      rows,
      create: document.getElementById('instance-create')?.textContent || '',
      add: !!document.getElementById('server-add'),
      state: document.getElementById('client-servers')?.dataset.state,
      heading: document.getElementById('title')?.textContent || '',
    };
  })()`);
  report.menu = menu;
  assert.equal(menu.state, 'ready', 'the menu is a ready list');
  assert.equal(menu.heading, 'My Servers.', 'the first screen is the account’s e-servers');
  assert.deepEqual(menu.rows, [
    { name: 'Cy', domain: 'cy.instance.easter.company', badges: ['Family'], owner: 'Owner · Owen Easter (you)', actions: ['Plan', 'Payment method', 'Delete'], connect: true },
    { name: 'Studio', domain: 'studio.instance.easter.company', badges: ['Professional'], owner: 'Owner · Owen Easter (you)', actions: ['Plan', 'Payment method', 'Delete'], connect: true },
    { name: 'Workshop', domain: 'workshop.instance.easter.company', badges: ['Personal', 'Admin'], owner: 'Owner · Ada', actions: ['Leave'], connect: true },
    { name: 'Legacy', domain: 'No address yet', badges: ['Plan unavailable', 'User'], owner: 'Owner · Ada', actions: ['Leave'], connect: true },
    // THE DEVELOPMENT SERVER has its own badge and neither Plan nor Delete.
    { name: 'Easter Local', domain: 'local.example', badges: ['Internal Development Server'], owner: 'Owner · Owen Easter (you)', actions: [], connect: true },
    { name: 'Guild', domain: '', badges: ['Invitation pending'], owner: 'Owner · Ada', actions: ['Accept', 'Decline'], connect: false },
  ]);
  assert.equal(await run(`document.querySelectorAll('#server-list .server-row')[3].querySelector('.server-connect').disabled`), true, 'Connect is disabled when there is nowhere to go');
  // A NEW SERVER'S FIRST START: how far it is, what is happening, and nothing to press yet.
  const setting = setup => push({ ...BASE, instances: { ...BASE.instances, rows: [INSTANCES[0], { ...INSTANCES[1], setup }] } });
  const look = () => run(`(() => {
    const row = document.querySelector('.server-row[data-instance="studio"]'), connect = row.querySelector('.server-connect');
    return { text: row.querySelector('.server-info').innerText, connect: connect.textContent, off: connect.disabled,
      bar: row.querySelector('progress')?.value ?? null, buttons: [...row.querySelectorAll('.server-actions button')].map(b => b.disabled) };
  })()`);
  await setting({ stage: 'creating', percent: 20, step: 3, steps: 5, hint: 'Creating your e-server.' });
  let card = await look();
  assert.deepEqual([card.connect, card.off, card.buttons], ['Setting up…', true, [true, true, true]]);
  for (const words of ['Step 3 of 5', 'Creating your e-server.', 'You can leave. It carries on without you.']) assert.ok(card.text.includes(words), card.text);
  const from = card.bar;
  await setting({ stage: 'starting', percent: 60, step: 4, steps: 5, hint: 'Starting it.' });
  await pause(1200); card = await look();
  assert.ok(card.bar > from && card.bar < 60, 'the bar moves smoothly from where it was: ' + card.bar);
  if (process.env.SETUP_SHOT) fs.writeFileSync(process.env.SETUP_SHOT, (await win.webContents.capturePage()).toPNG());
  await setting({ stage: 'failed', percent: null, step: null, steps: 5, hint: 'Something went wrong.' });
  card = await look();
  assert.deepEqual([card.connect, card.off, card.buttons, card.bar], ['Not available', true, [true, true, false], null]);
  await push(BASE);
  assert.match(menu.create, /Buy/, 'Buy is in the bar');
  assert.equal(menu.add, false, 'joining is by invitation only');
  // A CARD IS A PHONE'S SIZE (Owen, 2026-12-31): its actions take two rows at most, Undo included, and
  // nothing runs out of it.
  for (const width of [1100, 1366, 1920]) {
    win.setContentSize(width, 900); await pause(200);
    const wrapped = await run(`(() => { const long = document.querySelector('.server-origin'), was = long.textContent;
      long.textContent = 'cloud-staging-server.instance.easter.company';
      const undo = document.createElement('button'); undo.textContent = 'Undo';
      const row = document.querySelector('.server-actions'); row.prepend(undo);
      const tops = [...row.children].map((b) => Math.round(b.getBoundingClientRect().top));
      const said = [new Set(tops).size <= 2, row.closest('.server-row').scrollWidth > row.closest('.server-row').clientWidth];
      // Connect is the row below them, as wide as the card allows.
      const card = row.closest('.server-row').getBoundingClientRect(), button = row.nextElementSibling.getBoundingClientRect();
      said.push(row.nextElementSibling.classList.contains('server-connect'), long.getBoundingClientRect().height < 26, button.top >= row.getBoundingClientRect().bottom, Math.round(card.width - button.width));
      undo.remove(); long.textContent = was; return said; })()`);
    assert.deepEqual(wrapped, [true, false, true, true, true, 42], `it fits at ${width}px`);
  }
  win.setContentSize(680, 900); await pause(200);
  if (process.env.INSTANCE_MENU_SHOT) {
    win.setContentSize(1100, 900); await pause(400);
    fs.writeFileSync(process.env.INSTANCE_MENU_SHOT, (await win.webContents.capturePage()).toPNG());
    win.setContentSize(680, 900);
  }
  await run(`document.querySelector('[data-instance=invited] .server-actions button').click()`);
  await until('joined sentence', "document.querySelector('#servers-status').textContent === 'Joined Guild.'");
  assert.deepEqual((await calls()).find(call => call[0] === 'invitation'), ['invitation', 'invited', 'invite-1', 'accept']);

  // ── the list error state's fallback still connects: the button that was silently dropped ──
  await push({ ...BASE, servers: { state: 'error', rows: [], error: 'Your e-servers did not load.', fallback: 'https://remembered.example' } });
  await run(`document.getElementById('servers-fallback').click()`);

  assert.deepEqual((await calls()).find(call => call[0] === 'connect'), ['connect', 'https://remembered.example'], 'the remembered-server button asks the main process to connect');

  await push(BASE);
  for (const width of [960, 390]) {
    win.setContentSize(width, 740);
    await until('viewport resize', 'innerWidth === ' + width); await pause(150);
    const layout = await run(`(() => {
      const main = document.querySelector('main');
      const panel = document.querySelector('#account-panel');
      const cards = [...document.querySelectorAll('.server-row')];
      return {
        usesWindow: panel.clientWidth === main.clientWidth,
        noOverflow: main.scrollWidth === main.clientWidth,
        // One card at a time on a phone, a row of three in a window (tests/carousel-journey.cjs).
        within: cards.filter(card => !card.inert).length,
        skip: document.querySelector('#shell-skip').hash,
      };
    })()`);
    assert.deepEqual(layout, { usesWindow: true, noOverflow: true, within: width === 390 ? 1 : 3, skip: '#client-servers' });
  }

  // ── no rename here: the name is the server's, changed in its own System > Settings ──────
  assert.equal(await run(`document.querySelector('#server-list .server-rename')`), null, 'the list offers no rename');

  await push(BASE);
  const deleteButton = "document.querySelector('[data-instance=cy] .server-delete')";
  await run(deleteButton + '.focus(); ' + deleteButton + '.click()');
  assert.equal(await run("document.querySelector('#delete-instance-view').hidden"), false);
  assert.match(await run("document.querySelector('#delete-instance-copy').textContent"), /Cy/);
  assert.match(await run("document.querySelector('#delete-instance-billing').textContent"), /period you paid for ends.*undo.*24 hours.*Media.*for good/);
  assert.equal((await calls()).filter(([method]) => method === 'deleteInstance').length, 0);
  await run("document.querySelector('#delete-instance-cancel').click()");
  assert.equal(await run("document.activeElement === " + deleteButton), true, 'Cancel restores focus to Delete');
  assert.equal((await calls()).filter(([method]) => method === 'deleteInstance').length, 0);
  await run(deleteButton + ".click(); document.querySelector('#delete-instance-confirm').click()");
  await until('scheduled deletion', "document.querySelector('#servers-status').textContent.includes('Deletion scheduled')");
  assert.deepEqual((await calls()).filter(([method]) => method === 'deleteInstance'), [['deleteInstance', 'cy']]);
  assert.match(await run("document.querySelector('#servers-status').textContent"), /Deletion scheduled for Cy on .+2026/, 'the sentence names the deadline');

  // ── undo: first while it still runs, then after it has switched off ────────────────────────
  const going = (billing, deletion) => push({ ...BASE, instances: { ...BASE.instances,
    rows: [{ ...INSTANCES[0], billing: { ...INSTANCES[0].billing, ...billing }, deletion }, ...INSTANCES.slice(1)] } });
  const goingRow = () => run(`(() => { const row = document.querySelector('[data-instance=cy]'); return {
    line: row.querySelector('.server-billing').textContent, connect: !row.querySelector('.server-connect').disabled,
    live: [...row.querySelectorAll('.server-actions button')].filter(b => !b.disabled).map(b => b.textContent),
    shown: [...row.querySelectorAll('.server-actions button')].map(b => b.textContent) }; })()`);
  await going({ status: 'canceling', cancelAtPeriodEnd: true }, { switchesOffAt: '2026-12-30T12:00:00Z', scheduledFor: '2026-12-31T12:00:00Z' });
  const leaving = await goingRow();
  assert.match(leaving.line, /^Switches off on .*30.* deleted a day later/);
  assert.equal(leaving.connect, true, 'it still runs');
  assert.deepEqual(leaving.live.slice(0, 3), ['Undo', 'Payment method', 'Delete'], 'Delete deletes it now');
  assert.deepEqual(leaving.shown.slice(0, 4), ['Undo', 'Plan', 'Payment method', 'Delete'], 'disabled, not hidden');
  await going({ status: 'none' }, { switchesOffAt: null, scheduledFor: '2026-12-31T12:00:00Z' });
  if (process.env.SHOT_UNDO) {
    await new Promise(resolve => setTimeout(resolve, 400));
    fs.writeFileSync(process.env.SHOT_UNDO, (await win.webContents.capturePage()).toPNG());
  }
  const off = await goingRow();
  assert.match(off.line, /^Switched off\. Everything on it is deleted for good on .*31.* at /);
  assert.equal(off.connect, false, 'a server that is off cannot be opened');
  assert.deepEqual(off.live.slice(0, 2), ['Undo', 'Delete']);
  // DELETE NOW (Owen, 2026-12-24): the same Delete, the same confirm screen, saying what is lost.
  await run("document.querySelector('[data-instance=cy] .server-delete').click()");
  assert.match(await run("document.querySelector('#delete-instance-billing').textContent"),
    /going to be deleted on .*Delete it now instead: its plan ends now and the rest of this month is not refunded, any open bills are paid/);
  await run("document.querySelector('#delete-instance-cancel').click()");
  await run("document.querySelector('[data-instance=cy] .server-undo').click()");
  await until('undo', "document.querySelector('#servers-status').textContent.includes('is paid for and is coming back')");
  assert.deepEqual((await calls()).filter(([method]) => method === 'undoDeleteInstance'), [['undoDeleteInstance', 'cy']]);

  // ── a payment failed: it says what happens and when, and the payment method is the way out ─────
  const unpaid = strike => push({ ...BASE, instances: { ...BASE.instances, rows: [{ ...INSTANCES[0],
    billing: { ...INSTANCES[0].billing, status: 'past_due' },
    payment: { strike, switchesOffAt: '2026-12-30T12:00:00Z', deletesAt: '2027-01-01T12:00:00Z' } }, ...INSTANCES.slice(1)] } });
  await unpaid(1);
  const failed = await goingRow();
  assert.match(failed.line, /^A payment failed\. It switches off on .*30.* at .* deleted for good on .* Update your payment method to keep it\.$/);
  assert.equal(failed.connect, true, 'it still runs for the first day');
  assert.ok(failed.live.includes('Payment method'));
  await unpaid(2);
  if (process.env.SHOT_UNPAID) {
    await new Promise(resolve => setTimeout(resolve, 400));
    fs.writeFileSync(process.env.SHOT_UNPAID, (await win.webContents.capturePage()).toPNG());
  }
  const shut = await goingRow();
  assert.match(shut.line, /^Switched off because a payment failed\. Everything on it is deleted for good on /);
  assert.equal(shut.connect, false);
  assert.ok(shut.live.includes('Payment method'), 'a server that is off can still be paid for');

  // ── leave: the member's one action ─────────────────────────────────────────────────────────
  await push(BASE);
  await run(`document.querySelectorAll('#server-list .server-row')[2].querySelector('.server-leave').click()`);

  const afterLeave = await calls();
  assert.deepEqual(afterLeave.find(call => call[0] === 'leaveInstance'), ['leaveInstance', 'workshop'], 'the page asked to leave that instance');

  // ── plan: an owner's row opens the change-plan page, with the service's plans ───────────────
  await push({ ...BASE, plans: PLANS });
  await run(`document.querySelectorAll('#server-list .server-row')[0].querySelector('.server-plan').click()`);

  const planOpen = await run(`(() => ({
    shown: !document.getElementById('change-plan-view').hidden,
    title: document.getElementById('change-plan-page-heading').textContent,
    plans: [...document.querySelectorAll('#change-plan-list .plan-option')].map(o => o.querySelector('.plan-name')?.textContent || ''),
    submitDisabled: document.getElementById('change-plan-submit').disabled,
    calls: window.__barTest.calls(),
  }))()`);
  report.plan = planOpen;
  assert.equal(planOpen.shown, true, 'Plan opens the change-plan page');
  assert.equal(planOpen.title, 'Change plan for Cy', 'the page names the instance');
  assert.deepEqual(planOpen.plans, ['Family', 'Personal'], 'the plans are the service’s');
  assert.equal(planOpen.submitDisabled, true, 'the current plan is not an action');
  assert.deepEqual(planOpen.calls.filter(call => call[0] === 'view').at(-1), ['view', 'change-plan'], 'the page asked for the change-plan view');

  await run(`window.__barTest.setPlanAnswer({ok:false,error:'Plan declined.'});
    document.querySelector('#change-plan-list input[value=personal]').click()`);
  assert.equal(await run("document.querySelector('#change-plan-submit').disabled"), false);
  await run("document.querySelector('#change-plan-submit').click()");
  await until('plan refusal', "document.querySelector('#change-plan-problem').textContent === 'Plan declined.'");
  assert.equal(await run("document.querySelector('#change-plan-view').hidden"), false);
  await run("window.__barTest.setPlanAnswer({ok:true}); document.querySelector('#change-plan-submit').click()");
  await until('successful plan change', "!document.querySelector('#servers').hidden");
  assert.deepEqual((await calls()).filter(([method]) => method === 'changePlan'),
    [['changePlan', 'cy', 'personal'], ['changePlan', 'cy', 'personal']]);
  if (process.env.SHOT) { await new Promise((done) => setTimeout(done, 400)); require('node:fs').writeFileSync(process.env.SHOT, (await win.webContents.capturePage()).toPNG()); }
  // ── the plan while the service has changes paused: the reason, and what the plan contains ─────
  const WHY = 'Plan changes are closed. Please check back soon.', [family, personal] = PLANS.rows;
  const PAUSED = { ...PLANS, changesPaused: WHY, rows: [{ ...family, ingredients: { inside: [{ name: 'Memory', amount: '8 GB' }, { name: 'Encrypted disk', amount: '50 GB' }], extra: [{ name: 'More AI', amount: 'each agent’s rate' }] } }, personal] };
  await push({ ...BASE, plans: PAUSED });
  await run(`document.querySelectorAll('#server-list .server-row')[0].querySelector('.server-plan').click()`);
  const paused = await run(`(() => { const seen = query => document.querySelector(query)?.getClientRects().length > 0; return {
    why: document.querySelector('#current-plan [role=alert]').textContent, text: document.querySelector('#current-plan .plan-sheet').textContent,
    choices: seen('#change-plan-fieldset'), submit: seen('#change-plan-submit'), back: seen('#change-plan-cancel'),
  }; })()`);
  assert.equal(paused.why, WHY);
  assert.match(paused.text, /Family.*Memory8 GB.*More AI/);
  assert.deepEqual([paused.choices, paused.submit, paused.back], [false, false, true], 'nothing can be chosen, only left');
  if (process.env.SHOT) { await new Promise((done) => setTimeout(done, 400)); require('node:fs').writeFileSync(process.env.SHOT + '.plan.png', (await win.webContents.capturePage()).toPNG()); }
  await run("document.querySelector('#change-plan-cancel').click()");
  await until('back to the servers', "!document.querySelector('#servers').hidden");
  // A lost card is replaced here, because a server switched off over it has no Billing page.
  await run("document.querySelector('[data-instance=cy] .server-card').click()");
  await until('the card page was asked for', "/Your new card now pays for/.test(document.querySelector('#servers-status').textContent)");
  assert.deepEqual((await calls()).filter(([method]) => method === 'paymentMethod'), [['paymentMethod', 'cy']]);

  // While a payment page is open the app keeps its own bar over it, with a way out.
  await push({ ...BASE, view: 'servers', paying: true });
  assert.deepEqual(await run(`(() => { const bar = document.querySelector('.payment-bar').getBoundingClientRect(); return [document.querySelector('#payment').hidden, bar.top, bar.height]; })()`), [false, 0, 56], 'the bar is as tall as desktop/payment.cjs leaves room for');
  await run("document.querySelector('#payment-close').click()");
  assert.equal((await calls()).filter(([method]) => method === 'closePayment').length, 1);
  await push({ ...BASE, view: 'servers', paying: false });
  assert.equal(await run("document.querySelector('#payment').hidden"), true);

  // It said so in a toast: floating, on screen, and gone by itself.
  await pause(500);
  if (process.env.TOAST_SHOT) fs.writeFileSync(process.env.TOAST_SHOT, (await win.webContents.capturePage()).toPNG());
  const toast = await run(`(() => { const t = document.querySelector('.toast'), box = t.getBoundingClientRect(), s = getComputedStyle(t); return [s.position, s.opacity, box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight]; })()`);
  assert.deepEqual(toast, ['fixed', '1', true]);
  await pause(6500);
  assert.equal(await run("getComputedStyle(document.querySelector('.toast')).opacity"), '0', 'the toast leaves by itself');
  // The list holding the focus draws no box around the page.
  assert.equal(await run("(() => { const list = document.querySelector('#client-servers'); list.focus({ focusVisible: true }); return [document.activeElement === list, getComputedStyle(list).outlineStyle].join(); })()"), 'true,none');

  // ── create: a full page, the service's plans, and one request that names all three fields ───
  await push({ ...BASE, view: 'servers', plans: PLANS });
  await run(`document.getElementById('instance-create').click()`);

  const createOpen = await run(`(() => ({
    shown: !document.getElementById('create-instance-view').hidden,
    title: document.querySelector('#server-shop h1').textContent,
    plans: [...document.querySelectorAll('#server-shop .stand')].map(o => [o.querySelector('h2').textContent, o.querySelector('.cost').textContent]),
    checkout: !document.getElementById('checkout').hidden,
    here: [...document.querySelectorAll('.bar-page[aria-current]')].map(b => b.textContent),
  }))()`);
  report.create = createOpen;
  assert.deepEqual(createOpen, { shown: true, title: 'Buy Your E-Server', plans: [['Family', '£13 a month'], ['Personal', '£5 a month']], checkout: false, here: ['Buy'] },
    'Buy opens the store, with the service’s plans and prices');
  if (process.env.EASTER_SHOTS) for (const width of [1200, 390]) { win.setContentSize(width, 1000); await pause(500); fs.writeFileSync(process.env.EASTER_SHOTS + '/store-' + width + '.png', (await win.webContents.capturePage()).toPNG()); }
  const buy = async key => {
    await run(`document.querySelector('#server-shop .stand[data-plan=${key}] .front .take').click()`);
    await until('the checkout', `!document.getElementById('checkout').hidden && document.querySelector('#checkout-card .card')?.dataset.plan === '${key}'`);
  };
  await buy('personal');
  assert.deepEqual(await run(`[document.getElementById('checkout-heading').textContent, document.getElementById('checkout-price').textContent, document.getElementById('create-submit').disabled, document.getElementById('server-shop').hidden]`),
    ['Checkout: Personal', '£5 a month', false, true]);
  await run(`(() => { const name = document.getElementById('create-name'); name.value = 'Studio'; name.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  // Extra usage: the service's words and defaults, and the buyer's own limits before they pay.
  // The timezone is asked for under the name, already answered, and not among the advanced options.
  assert.deepEqual(await run(`(() => { const zone = document.getElementById('create-zone'), name = document.getElementById('create-name'), more = document.getElementById('usage-options');
    return [zone.required, zone.value, more.contains(zone), !!(name.compareDocumentPosition(zone) & 4), !!(zone.compareDocumentPosition(more) & 4), zone.offsetHeight >= 40]; })()`),
    [true, Intl.DateTimeFormat().resolvedOptions().timeZone, false, true, true, true]);
  const usage = () => run(`(() => ({ open: document.getElementById('usage-options').open, said: document.getElementById('usage-said').textContent,
    note: document.getElementById('usage-note').textContent, wrong: document.getElementById('create-problem').textContent,
    rows: [...document.querySelectorAll('.usage-option[data-usage]')].map(r => { const [on, cap] = r.querySelectorAll('input'); return [r.dataset.usage, on.checked, on.disabled, cap.value, cap.disabled]; }) }))()`);
  const offered = await usage();
  assert.deepEqual(offered.rows, [['paidAi', true, false, '10.00', false], ['paidStorage', true, false, '5.00', false], ['fullSpeed', true, false, '1.00', false]]);
  assert.equal(offered.said, 'Extra usage up to $16.00 a month');
  assert.match(offered.note, /Paying also authorises/);
  await run(`document.getElementById('create-cancel').click()`);
  assert.equal(await run(`document.getElementById('checkout').hidden`), true, 'Choose another goes back to the store');
  await buy('family');
  assert.equal(await run(`document.getElementById('create-name').value`), 'Studio', 'a changed mind keeps what was typed');
  assert.deepEqual((await usage()).rows[2], ['fullSpeed', true, true, '1.00', true], 'a plan that is always at full speed has nothing to turn on');
  assert.equal((await usage()).said, 'Extra usage up to $15.00 a month');
  const change = (key, on, cap) => run(`(() => { const [box, limit] = document.querySelectorAll('[data-usage="${key}"] input'); if (box.checked !== ${on}) box.click(); limit.value = '${cap}'; limit.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await run(`document.getElementById('instance-create').click()`); await buy('personal');
  await change('paidAi', true, ''); await change('paidStorage', false, '5.00');
  await run(`document.getElementById('create-instance').requestSubmit()`);
  const refused = await usage();
  assert.match(refused.wrong, /Enter a monthly limit for Unlimited AI/); assert.equal(refused.open, true, 'and the box is on screen');
  assert.ok(!(await calls()).some(call => call[0] === 'createInstance'), 'nothing was ordered');
  await change('paidAi', true, '25');
  assert.equal((await usage()).said, 'Extra usage up to $26.00 a month');
  await change('fullSpeed', true, '0');
  assert.equal((await usage()).said, 'No spending limit on Overclock CPU');
  await push({ ...BASE, view: 'create', plans: PLANS });
  assert.equal((await usage()).rows[0][3], '25', 'a redraw keeps what was typed');
  // Who may connect besides the apps: everybody unless it is changed here (Owen, 2027-01-01).
  const outside = () => run(`(() => { const pick = document.getElementById('create-outside'); return [pick.value, [...pick.options].filter(o => o.disabled).map(o => o.text), pick.closest('section').querySelector('p').textContent, document.getElementById('usage-said').textContent]; })()`);
  assert.deepEqual(await outside(), ['all', ['Tailscale Network Only'], 'About Allow All. You can change it later.', 'No spending limit on Overclock CPU']);
  await run(`(() => { const pick = document.getElementById('create-outside'); pick.value = 'plugins'; pick.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await push({ ...BASE, view: 'create', plans: PLANS });
  assert.deepEqual((await outside()).slice(2), ['About Plugins Only. You can change it later.', 'No spending limit on Overclock CPU · Plugins Only'], 'and a redraw keeps it');
  // An optional discount code, below the advanced options: a wrong one stops the order, a right one shows both prices.
  const code = text => run(`(() => { const box = document.querySelector('#checkout-coupon input'); box.value = '${text}'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const price = () => run(`[document.getElementById('checkout-price').textContent, document.getElementById('checkout-then').textContent, document.querySelector('#checkout-coupon p').textContent]`);
  assert.equal(await run(`!!(document.getElementById('usage-options').compareDocumentPosition(document.getElementById('checkout-coupon')) & 4)`), true);
  await code('nope');
  await run(`document.getElementById('create-instance').requestSubmit()`);
  await until('the refusal', `document.querySelector('#checkout-coupon .wrong')`);
  assert.deepEqual([await price(), await run(`document.getElementById('create-submit').disabled`)], [['£5 a month', 'before tax and extra usage', 'That discount code is not valid.'], false]);
  assert.ok(!(await calls()).some(call => call[0] === 'createInstance'), 'nothing was ordered');
  await code('spring');
  await run(`document.querySelector('#checkout-coupon button').click()`);
  await until('the discount', `/first month/.test(document.getElementById('checkout-price').textContent)`);
  assert.deepEqual(await price(), ['£4 for the first month', 'then £5 a month, before tax and extra usage', '20% off the first month.']);
  await push({ ...BASE, view: 'create', plans: PLANS });
  assert.equal((await price())[0], '£4 for the first month', 'a redraw keeps the discount');
  if (process.env.EASTER_SHOTS) for (const width of [1100, 390]) { win.setContentSize(width, 1000); await new Promise(r => setTimeout(r, 500)); await run(`document.getElementById('usage-options').scrollIntoView()`); await new Promise(r => setTimeout(r, 300)); require('node:fs').writeFileSync(process.env.EASTER_SHOTS + '/usage' + width + '.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`document.getElementById('create-instance').requestSubmit()`);

  await until('successful create', "!document.querySelector('#servers').hidden");
  const afterCreate = await calls();
  assert.deepEqual(afterCreate.find(call => call[0] === 'createInstance'),
    ['createInstance', { displayName: 'Studio', plan: 'personal', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, coupon: 'SPRING', spending: {
      paidAi: { enabled: true, capCents: 2500 }, paidStorage: { enabled: false, capCents: 500 }, fullSpeed: { enabled: true, capCents: 0 } }, outsideAccess: 'plugins' }],
    `the create request carries the display name, the chosen plan and the choice of extra usage, calls=${JSON.stringify(afterCreate)}`);
  const afterCreateSentence = await run(`document.getElementById('servers-status').textContent`);
  assert.match(afterCreateSentence, /is paid for and is being created now/i, `the page says the payment is finished, measured "${afterCreateSentence}"`);
  assert.equal(await run(`document.getElementById('create-instance-view').hidden`), true, 'and returns to the menu');

  // ── MY SERVERS AS THE RACK: the same servers and the same actions, remembered, and still counted. ──
  await push(BASE);
  await until('the summary', `document.getElementById('servers-summary').textContent.startsWith('5 servers, 1 awake')`);
  assert.equal(await run(`document.getElementById('layout-switch').title`), 'Show as a list');

  {
  // ON STARTUP: one menu beside the count, instead of a switch on every server (Owen, 2026-12-31).
  const startup = () => run(`(() => { const s = document.getElementById('startup'); return { value: s.value, shown: s.selectedOptions[0].textContent, off: s.disabled, all: [...s.options].map(o => o.textContent) }; })()`);
  const choose = name => run(`(() => { const s = document.getElementById('startup'); s.value = [...s.options].find(o => o.textContent === ${JSON.stringify(name)}).value; s.dispatchEvent(new Event('change')); })()`);
  const offered = await startup();
  assert.equal(offered.shown, 'Show Menu');
  assert.equal(offered.off, false);
  assert.ok(offered.all.length > 2 && !offered.all.includes('Guild'), 'servers that can be opened, never an invitation: ' + offered.all);
  const wanted = offered.all[1];
  await choose(wanted);
  await until('the choice', `document.getElementById('servers-status').textContent.includes('will open when the app starts')`);
  const kept = (await calls()).filter(call => call[0] === 'setAutoJoin');
  assert.equal(kept.length, 1);
  assert.equal((await startup()).value, kept[0][1]);
  if (process.env.STARTUP_SHOT) for (const width of [1200, 390]) {
    win.setContentSize(width, 800); await pause(500);
    fs.writeFileSync(`${process.env.STARTUP_SHOT}-${width}.png`, (await win.webContents.capturePage()).toPNG());
    if (width === 390) { win.setContentSize(1200, 800); await pause(300); }
  }
  await push({ ...BASE, autoJoin: kept[0][1], refuseStartup: true });
  await choose('Show Menu');
  await until('the refusal', `document.getElementById('startup').selectedOptions[0].textContent === ${JSON.stringify(wanted)}`);
  await push({ ...BASE, autoJoin: 'https://gone.example' });
  assert.equal((await startup()).shown, 'Show Menu', 'a server no longer listed is not what will open');
  assert.equal(await run(`document.querySelectorAll('.server-auto-join').length`), 0);
  await push(BASE);
  }
  await run(`document.getElementById('layout-switch').click()`);
  await until('the rack', `document.querySelectorAll('#server-rack .unit').length === 5`);
  assert.deepEqual((await calls()).filter(call => call[0] === 'setLayout'), [['setLayout', 'list']]);
  await run(`for (const u of document.querySelectorAll('#server-rack .unit .pull')) if (u.getAttribute('aria-expanded') !== 'true') u.click()`);
  const units = await run(`(() => ({
    cards: [...document.querySelectorAll('#server-list .server-name')].map(n => n.textContent),
    connect: [...document.querySelectorAll('#server-rack .unit')].map(u => u.querySelector('.face .server-connect').disabled),
    actions: [...document.querySelectorAll('#server-rack .unit')].map(u => [...u.querySelectorAll('.server-plan,.server-card,.server-delete,.server-leave')].map(b => b.textContent)),
    title: document.getElementById('layout-switch').title }))()`);
  assert.deepEqual(units, { cards: ['Guild'], connect: [false, false, false, false, true],
    actions: [['Plan', 'Payment method', 'Delete'], ['Plan', 'Payment method', 'Delete'], [], ['Leave'], ['Leave']], title: 'Show as a grid' });
  for (const width of [390, 680, 960, 1200]) {
    win.setContentSize(width, 1000); await pause(300);
    assert.ok(await run(`document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth && document.documentElement.scrollWidth <= innerWidth`), 'nothing scrolls sideways at ' + width);
    if (process.env.EASTER_SHOTS) fs.writeFileSync(process.env.EASTER_SHOTS + '/list-' + width + '.png', (await win.webContents.capturePage()).toPNG());
  }
  await run(`document.querySelector('.unit[data-server=cy] .server-connect').click()`);
  assert.deepEqual((await calls()).filter(call => call[0] === 'connect').at(-1), ['connect', 'https://cy.instance.easter.company']);
  await push({ ...BASE, layout: 'list', waking: INSTANCES[0].origin });
  assert.match(await run(`document.querySelector('.unit[data-server=cy]').textContent`), /Waking up….*|Sorry for the wait/);
  await push({ ...BASE, layout: 'list', waking: '' });
  await run(`(() => { const b = document.querySelector('.unit[data-server=cy] .server-delete'); b.focus(); b.click(); })()`);
  await until('the delete page', `!document.getElementById('delete-instance-view').hidden`);
  await run(`document.getElementById('delete-instance-cancel').click()`);
  await until('the rack again', `document.querySelectorAll('#server-rack .unit').length === 5 && !document.getElementById('servers').hidden`);
  await run(`document.getElementById('servers-refresh').click()`);
  assert.ok((await calls()).some(call => call[0] === 'instances'), 'Refresh asks again');
  await run(`document.getElementById('layout-switch').click()`);
  await until('the cards again', `document.querySelectorAll('#server-list .server-row').length === 6 && !document.querySelector('#server-rack .unit')`);
  if (process.env.EASTER_SHOTS) for (const width of [390, 1200]) { win.setContentSize(width, 1000); await pause(300); fs.writeFileSync(process.env.EASTER_SHOTS + '/grid-' + width + '.png', (await win.webContents.capturePage()).toPNG()); }
  win.setContentSize(680, 900);

  // ── THIS DESKTOP AS A NODE: every server it serves, and stopping for one without opening it. ──
  await push(BASE);
  assert.deepEqual(await run(`[...document.querySelectorAll('#servers-actions button')].map(b => b.title)`), ['DexNet', 'Show as a list', 'Refresh']);
  await run(`document.getElementById('nodes-open').click()`);
  await until('the node page', `document.querySelectorAll('#nodes-list .server-row').length === 2`);
  const nodeCard = n => `document.querySelectorAll('#nodes-list .server-row')[${n}]`;
  assert.match(await run(nodeCard(0) + '.textContent'), /^Cycy\.instance.*Answering now.*3 hours ago.*Nano, Ultra Plus.*42.*5 minutes ago/);
  assert.match(await run(nodeCard(1) + '.textContent'), /Not reachable.*keeps trying.*None/);
  for (const width of [390, 680, 1200]) {
    win.setContentSize(width, 900); await pause(150);
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'nothing scrolls sideways at ' + width);
    if (process.env.NODES_SHOT) fs.writeFileSync(process.env.NODES_SHOT + '-' + width + '.png', (await win.webContents.capturePage()).toPNG());
  }
  win.setContentSize(680, 900);
  const pressIn = (n, text) => run(`[...${nodeCard(n)}.querySelectorAll('button')].find(b => b.textContent === '${text}').click()`);
  await pressIn(0, 'Stop being a node');
  await until('the question', `${nodeCard(0)}.textContent.includes('Stop running Dexter for Cy?')`);
  assert.ok(!(await calls()).some(call => call[0] === 'leaveNode'), 'one press asks, it does not act');
  if (process.env.NODES_SHOT) fs.writeFileSync(process.env.NODES_SHOT + '-ask.png', (await win.webContents.capturePage()).toPNG());
  await pressIn(0, 'Stop');
  await until('the server is gone from the list', `document.querySelectorAll('#nodes-list .server-row').length === 1`);
  assert.deepEqual((await calls()).filter(call => call[0] === 'leaveNode' || call[0] === 'connect').at(-1), ['leaveNode', 'https://cy.instance.easter.company']);
  await pressIn(0, 'Stop being a node');
  await until('the second question', `${nodeCard(0)}.textContent.includes('Stop running')`);
  await pressIn(0, 'Stop');
  await until('it has stopped before the server knows', `${nodeCard(0)}.textContent.includes('no longer works for this e-server')`);
  assert.equal(await run(`${nodeCard(0)}.querySelector('button').disabled`), true);
  if (process.env.EASTER_SHOTS) for (const width of [390, 1200]) { win.setContentSize(width, 800); await pause(300); fs.writeFileSync(process.env.EASTER_SHOTS + '/dexnet-' + width + '.png', (await win.webContents.capturePage()).toPNG()); }
  await run(`document.getElementById('nodes-back').click()`);
  await until('the list again', `!document.getElementById('servers').hidden`);

  // ── a service without the plane says so, and does not offer an action it cannot honour ──────
  await push({ ...BASE, instances: { state: 'empty', rows: [], error: '', available: false } });
  const unavailable = await run(`(() => ({
    note: !document.getElementById('instances-unavailable').hidden,
    create: document.getElementById('instance-create').disabled,
    rows: document.querySelectorAll('#server-list .server-row').length,
  }))()`);
  report.unavailable = unavailable;
  assert.equal(unavailable.note, true, 'the capability sentence is shown');
  assert.equal(unavailable.create, true, 'and the create action is disabled, not removed');
  assert.equal(unavailable.rows, 0, 'a saved address alone is not a membership');

  // ── the signed-out bar is glass ────────────────────────────────────────────────────────────
  await push({ phase: 'auth', account: null, accountReady: false, view: 'servers', servers: { state: 'idle', rows: [] }, instances: { state: 'idle', rows: [] } });
  // The parsing stays in Node: a regex inside a template literal is escaped by the literal, and
  // the page only has to answer what its computed style says.
  const glass = await run(`(() => {
    const bar = document.querySelector('#app-bar');
    const style = getComputedStyle(bar);
    return {
      state: document.body.dataset.accountState,
      background: style.backgroundColor,
      backdrop: style.backdropFilter || style.webkitBackdropFilter || '',
      pill: document.getElementById('account-pill').getBoundingClientRect().height,
    };
  })()`);
  const alphaOf = (value) => {
    const text = String(value || '');
    const rgba = /rgba?\(([^)]+)\)/.exec(text);
    if (rgba) { const parts = rgba[1].split(',').map(part => part.trim()); return parts.length === 4 ? Number(parts[3]) : 1; }
    const color = /color\([^)]*\/\s*([0-9.]+)\s*\)/.exec(text);
    return color ? Number(color[1]) : 1;
  };
  glass.alpha = alphaOf(glass.background);
  report.glass = glass;
  assert.equal(glass.state, 'signed-out', 'the document knows nobody is signed in');
  assert.ok(glass.alpha < 1, `the signed-out bar is translucent, measured ${glass.background}`);
  assert.match(glass.backdrop, /blur/, `and blurs what is behind it, measured "${glass.backdrop}"`);
  assert.equal(glass.pill, 0, 'the signed-out bar hides the redundant account control');

  console.log(JSON.stringify({ ok: true, ...report }, null, 1));
}

main().then(() => { clearTimeout(watchdog); app.exit(0); }).catch((error) => {
  console.error('JOURNEY FAILED:', error && error.message ? error.message : error);
  console.error(error && error.stack ? error.stack : '');
  if (error && error.actual !== undefined) console.error('actual', error.actual, '\nexpected', error.expected);
  app.exit(1);
});
