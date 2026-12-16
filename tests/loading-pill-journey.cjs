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
const deadline = setTimeout(() => { console.error('timed out'); app.exit(1); }, 60000);

async function main() {
  await app.whenReady();
  let activity = [];
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (pathname === '/api/activity') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ ok: true, activity }));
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
  await run("new Promise(r=>setTimeout(r,300))");
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-list.png', (await win.webContents.capturePage()).toPNG());
  await frame({ source: 'easter-harness', type: 'busy', busy: true });
  await shows('Loading…');
  assert.notEqual(await work(), null, 'loading stands above background work and does not replace it');
  await run("document.getElementById('nav-home')?.click()");
  assert.notEqual(await work(), null, 'it stays when the page is left');
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));new Promise(r=>setTimeout(r,8500))");
  await run("document.activeElement.blur()");
  assert.equal(await run("getComputedStyle(document.querySelector('.sf-activity-label')).display"), 'none', 'small once read');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-small.png', (await win.webContents.capturePage()).toPNG());

  // A small screen: read once, then out of the way, until there is something new to say.
  const shown = () => run("new Promise(r=>setTimeout(()=>{const s=getComputedStyle(document.getElementById('shell-activity'));r(s.visibility==='visible'&&s.opacity==='1')},600))");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const size = async (width, height) => { win.setContentSize(width, height); await wait(400); };
  assert.equal(await shown(), true, 'a large window keeps its percentage');
  await size(390, 760);
  assert.equal(await shown(), false, 'a small screen does not keep it');
  activity = [{ id: 'convert/b', title: 'Converting the next one', progress: 1 }, { id: 'convert', title: '4 more', progress: null }];
  await look();
  assert.equal(await shown(), false, 'the next file of the same batch is not news');
  activity = [{ id: 'download/1', title: 'Downloading Black Bird', progress: 5 }, ...activity];
  await look();
  assert.equal(await shown(), true, 'new work is');
  const edges = () => run("(()=>{const r=id=>document.getElementById(id).getBoundingClientRect(),b=r('shell-activity'),c=r('shell-content');return {page:c.bottom,top:b.top,bottom:b.bottom,left:b.left,right:b.right,height:innerHeight,width:innerWidth}})()");
  let at = await edges();
  assert.deepEqual([at.page, at.bottom, at.left, at.right], [at.top, at.height, 0, at.width], 'a bar along the bottom, with the page ending where it starts');
  assert.ok(at.bottom - at.top >= 36);
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-phone-bar.png', (await win.webContents.capturePage()).toPNG());
  await run("document.getElementById('shell-activity').focus();document.getElementById('shell-activity').click()");
  await wait(6500);
  assert.equal(await shown(), true, 'it waits while its list is being read');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-phone.png', (await win.webContents.capturePage()).toPNG());
  await run("document.getElementById('shell-activity').click()");
  await wait(5500);
  assert.equal(await shown(), false, 'then goes, even though it was the last thing pressed');
  at = await edges();
  assert.equal(at.page, at.height, 'and the page has the whole screen again');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT + '-phone-gone.png', (await win.webContents.capturePage()).toPNG());
  await run(`document.querySelector('[data-destination="media"],[data-home-destination="media"]').click()`);
  assert.equal(await shown(), true, 'opening Media brings it back');
  await wait(5500);
  assert.equal(await shown(), false);
  await size(1100, 760);
  assert.equal(await shown(), true, 'a window made large has it again');
  activity = [];
  await look();
  assert.equal(await work(), null, 'gone when the work is done');
  console.log('LOADING_PILL_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
