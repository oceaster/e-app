'use strict';
// The bottom-right pill in a real window: the page on screen can ask for "Loading…", a Dexter model
// download says "Downloading (n%)…" and outranks it, and a framed page cannot fake a download.
//   xvfb-run -a -s "-screen 0 1280x900x24" npx electron --no-sandbox tests/loading-pill-journey.cjs
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const DESKTOP = path.join(__dirname, '..', 'desktop');
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };
const PAGE = `<!doctype html><title>Agents</title><h1>Agents</h1><script>
 const p=new URLSearchParams(location.search);
 parent.postMessage({type:'shell:ready',navigationId:p.get('nav'),token:p.get('tok'),routeKey:p.get('route'),title:'Agents'},'*');
</script>`;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'loading-pill-')));
const deadline = setTimeout(() => { console.error('timed out'); app.exit(1); }, 90000);

async function main() {
  await app.whenReady();
  let activity = [], notice = null;
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (pathname === '/api/activity') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ ok: true, activity, notice }));
    }
    const asset = pathname.startsWith('/desktop/chrome/') ? pathname.slice(16) || 'chrome.html' : null;
    const file = asset && path.join(DESKTOP, asset);
    const found = file && fs.existsSync(file);
    response.writeHead(asset && !found ? 404 : 200, { 'Content-Type': found ? TYPES[path.extname(file)] || 'application/octet-stream' : 'text/html' });
    response.end(found ? fs.readFileSync(file) : asset ? '' : PAGE);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  ipcMain.on('theme:cached', event => { event.returnValue = 'dark'; });
  ipcMain.handle('client:state', () => ({}));
  ipcMain.on('dexter:available', event => { event.returnValue = false; });
  const win = new BrowserWindow({ width: 1100, height: 760, webPreferences: {
    preload: path.join(DESKTOP, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const run = code => win.webContents.executeJavaScript(code, true);
  const pill = () => run("(()=>{const p=document.getElementById('shell-loading');return p.hidden?null:p.textContent})()");
  const shows = async expected => {
    let seen;
    for (let i = 0; i < 60; i += 1) { seen = await pill(); if (seen === expected) return; await new Promise(r => setTimeout(r, 100)); }
    assert.equal(seen, expected);
  };
  const frame = message => run(`document.getElementById('shell-frame').contentWindow.eval(${JSON.stringify(`parent.postMessage(${JSON.stringify(message)},'*')`)});0`);
  const download = value => win.webContents.send('dexter:download-progress', value);

  const origin = `http://127.0.0.1:${server.address().port}`;
  await win.loadURL(`${origin}/desktop/chrome/?route=agents&origin=${encodeURIComponent(origin)}`);
  await run("new Promise(done=>{const look=()=>{const f=document.getElementById('shell-frame');f&&!f.hidden&&f.contentDocument?.querySelector('h1')?done(0):setTimeout(look,50)};look()})");
  await shows(null);
  await frame({ source: 'easter-harness', type: 'busy', busy: true });
  await shows('Loading…');
  download(0.42);
  await shows('Downloading (42%)…');
  await frame({ source: 'easter-harness', type: 'busy', busy: false });
  await shows('Downloading (42%)…');
  download(null);
  await shows(null);
  await frame({ type: 'e-app:download', progress: 0.9 });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await pill(), null, 'a framed page cannot claim a download');

  // Background work comes from the server, so it is there on every page and after leaving one.
  const work = () => run("(()=>{const p=document.getElementById('shell-activity');return p.hidden?null:p.textContent})()");
  const look = () => run("document.dispatchEvent(new Event('visibilitychange'));new Promise(r=>setTimeout(r,400))");
  assert.equal(await work(), null);
  activity = [{ id: 'a', title: 'Converting True Detective, season 1 episode 3', progress: 94 }, { id: 'convert', title: '5 more files waiting to be converted', progress: null }];
  await look();
  assert.equal(await work(), 'Converting True Detective, season 1 episode 394%');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-pill.png', (await win.webContents.capturePage()).toPNG());
  await run("document.getElementById('shell-activity').click()");
  assert.equal(await run("document.querySelectorAll('#shell-activity-list:not([hidden]) li').length"), 2);
  assert.equal(await work(), 'Background work', 'open, it heads its list');
  await run("new Promise(r=>setTimeout(r,300))");
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-list.png', (await win.webContents.capturePage()).toPNG());
  await frame({ source: 'easter-harness', type: 'busy', busy: true });
  await shows('Loading…');
  assert.notEqual(await work(), null, 'loading stands above background work and does not replace it');
  await run("document.getElementById('nav-home')?.click()");
  assert.notEqual(await work(), null, 'it stays when the page is left');
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));new Promise(r=>setTimeout(r,400))");
  assert.equal(await run("document.getElementById('shell-activity-list').hidden"), true);
  // In a large window it is an island in the middle of the top bar, clear of every control there.
  const island = () => run(`(()=>{const box=n=>n.getBoundingClientRect(),i=box(document.getElementById('shell-activity')),b=box(document.getElementById('shell-bar'));
    const hit=[...document.querySelectorAll('.sf-left,.sf-right')].map(box).some(r=>r.width&&r.right>i.left&&r.left<i.right);
    return {inside:i.top>=b.top&&i.bottom<=b.bottom,off:Math.abs((i.left+i.right)/2-innerWidth/2),hit}})()`);
  await run(`document.querySelector('.sf-left').style.width='330px'`); // a long name beside the three marks
  for (const width of [1100, 900]) {
    win.setContentSize(width, 760);
    await run("new Promise(r=>setTimeout(r,400))");
    const seen = await island();
    assert.ok(seen.inside && seen.off <= 1 && !seen.hit, `an island at ${width}: ${JSON.stringify(seen)}`);
  }

  // A small screen: one bar below the page, which stays, expands in place, and gives way to loading.
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const size = async (width, height) => { win.setContentSize(width, height); await wait(400); };
  const picture = async name => { if (process.env.SHOT) { await wait(200); fs.writeFileSync(`${process.env.SHOT}-${name}.png`, (await win.webContents.capturePage()).toPNG()); } };
  const bars = () => run(`(()=>{const seen=id=>{const r=document.getElementById(id).getBoundingClientRect();return r.height?[r.left,r.right,r.top,r.bottom]:null};
    return {page:seen('shell-content')[3],loading:seen('shell-loading'),work:seen('shell-activity'),list:seen('shell-activity-list'),width:innerWidth,height:innerHeight}})()`);
  const docked = (bar, at) => assert.deepEqual([bar[0], bar[1], bar[3], at.page], [0, at.width, at.height, (at.list || bar)[2]], 'a bar along the bottom, and the page ends above it');
  await run(`document.querySelector('[data-destination="agents"]').click()`);
  await run("new Promise(done=>{const look=()=>{const f=document.getElementById('shell-frame');f&&!f.hidden&&f.contentDocument?.querySelector('h1')?done(0):setTimeout(look,50)};look()})");
  await wait(500);
  await frame({ source: 'easter-harness', type: 'busy', busy: true });
  await shows('Loading…');
  await size(390, 760);
  let at = await bars();
  assert.equal(at.work, null, 'loading comes first, alone');
  docked(at.loading, at);
  await picture('phone-loading');
  await frame({ source: 'easter-harness', type: 'busy', busy: false });
  await shows(null);
  at = await bars();
  docked(at.work, at);
  const pageWas = at.page;
  assert.notEqual(await run("getComputedStyle(document.querySelector('.sf-activity-label')).display"), 'none', 'it keeps its words');
  await picture('phone-bar');
  await run("document.getElementById('shell-activity').click()");
  at = await bars();
  assert.equal(at.list[3], at.work[2], 'the list opens on top of the bar');
  docked(at.work, at);
  await run("document.getElementById('shell-home').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));window.dispatchEvent(new Event('blur'))");
  assert.ok((await bars()).list, 'the list stays while the page is used');
  await picture('phone-list');
  await run("document.getElementById('shell-activity').click()");
  at = await bars();
  assert.deepEqual([at.list, at.page], [null, pageWas]);
  activity = [];
  await look();
  at = await bars();
  assert.deepEqual([at.work, at.page], [null, at.height], 'with nothing to say the page has the whole screen');
  await frame({ source: 'easter-harness', type: 'busy', busy: true });
  await shows('Loading…');
  at = await bars();
  docked(at.loading, at);
  await frame({ source: 'easter-harness', type: 'busy', busy: false });
  await shows(null);
  activity = [{ id: 'a', title: 'Converting', progress: 94 }];
  await look();
  await size(1100, 760);
  const last = await island();
  assert.ok(last.inside && last.off <= 1, 'a large window has its island again');
  activity = [];
  await look();
  assert.equal(await work(), null, 'gone when the work is done');

  // What is going to happen to the server stands between the bar and the page, and covers neither.
  const told = () => run("(()=>{const n=document.getElementById('shell-notice');if(n.hidden)return null;const b=n.getBoundingClientRect(),p=document.getElementById('shell-content').getBoundingClientRect(),t=document.getElementById('shell-bar').getBoundingClientRect();return {text:n.querySelector('p').textContent,pay:!n.querySelector('[data-go]').hidden,go:n.querySelector('[data-go]').textContent,away:!n.querySelector('[data-dismiss]').hidden,stacked:Math.abs(t.bottom-b.top)<1&&Math.abs(b.bottom-p.top)<1&&Math.abs(p.bottom-innerHeight)<1,wide:document.documentElement.scrollWidth>innerWidth}})()");
  assert.equal(await told(), null);
  const payment = { strike: 1, switchesOffAt: '2026-12-17T09:00:00Z', deletesAt: '2026-12-19T09:00:00Z' };
  for (const [width, name] of [[1100, 'wide'], [390, 'phone']]) {
    notice = { payment, deletion: { scheduledFor: null, switchesOffAt: null }, owner: true };
    await size(width, 760); await look();
    let seen = await told();
    assert.match(seen.text, /^A payment failed\. This server switches off on .*17.* Everything on it is deleted for good on .*19.*unless you pay/);
    assert.deepEqual([seen.pay, seen.stacked, seen.wide], [true, true, false], JSON.stringify(seen));
    await picture('notice-' + name);
    notice = { payment: null, deletion: { scheduledFor: '2026-12-19T09:00:00Z', switchesOffAt: '2026-12-18T09:00:00Z' }, owner: false };
    await look(); seen = await told();
    assert.match(seen.text, /cancelled\. It switches off on .*18.*unless its owner undoes it/);
    assert.equal(seen.pay, false);
  }
  notice = { payment, owner: true };
  await look();
  await run("document.querySelector('#shell-notice [data-go]').click();new Promise(r=>setTimeout(r,800))");
  assert.match(await run("[...document.querySelectorAll('iframe')].map(f=>f.contentWindow.location.pathname).join(' ')"), /\/system\/billing/);
  notice = null;
  await look();
  assert.equal(await told(), null, 'gone when it is paid');

  // What the server is running out of: said in its own words, put away until it is over or worse.
  const storage = { kind: 'storage', text: 'This server\u2019s storage is nearly full: 0.8 GB left.', label: 'Open Storage', path: '/system/storage' };
  const stopped = { kind: 'stopped', text: 'This server ran out of memory and had to stop a program.', label: 'Open RAM', path: '/system/ram' };
  for (const [width, name] of [[1100, 'wide'], [390, 'phone']]) {
    notice = { health: storage, owner: false };
    await size(width, 760); await look();
    const seen = await told();
    assert.deepEqual([seen.text, seen.go, seen.pay, seen.away, seen.stacked, seen.wide], [storage.text, 'Open Storage', true, true, true, false]);
    await picture('health-' + name);
  }
  const away = () => run("document.querySelector('#shell-notice [data-dismiss]').click()");
  await away();
  await look();
  assert.equal(await told(), null, 'put away, it stays away');
  notice = { health: stopped, owner: false };
  await look();
  assert.equal((await told()).go, 'Open RAM', 'something else is said');
  notice = { health: stopped, payment, owner: true };
  await look();
  assert.deepEqual([(await told()).go, (await told()).away], ['Open Billing', false], 'a failed payment comes first and cannot be put away');
  notice = { health: null }; await look();
  notice = { health: storage, owner: false }; await look();
  assert.equal((await told()).text, storage.text, 'once it was over, it is said again');
  await run("document.querySelector('#shell-notice [data-go]').click();new Promise(r=>setTimeout(r,800))");
  assert.match(await run("[...document.querySelectorAll('iframe')].map(f=>f.contentWindow.location.pathname).join(' ')"), /\/system\/storage/);
  notice = null; await look();
  console.log('LOADING_PILL_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
