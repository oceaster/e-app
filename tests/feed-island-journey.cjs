'use strict';
// "Someone is viewing your camera" is the lowest island: alone it is the island (the top bar's middle,
// or the bar along a small screen's bottom); under background work it is a red dot at that island's
// right end, and the dot opens it as a panel. Stop ends the viewing.
//   xvfb-run -a -s "-screen 0 1280x900x24" npx electron --no-sandbox tests/feed-island-journey.cjs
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
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'feed-island-')));
const deadline = setTimeout(() => { console.error('timed out'); app.exit(1); }, 90000);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  await app.whenReady();
  let activity = [], requests = [];
  const ended = [];
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    const json = value => { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value)); };
    if (pathname === '/api/activity') return json({ ok: true, activity, notice: null });
    if (pathname === '/v1/browser/messages/feed-requests/incoming') return json({ requests });
    const stop = /^\/v1\/browser\/messages\/feed-requests\/([^/]+)\/end$/.exec(pathname);
    if (stop) { ended.push(stop[1]); requests = requests.filter(row => row.id !== stop[1]); return json({ ok: true }); }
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
  const size = async (width, height) => { win.setContentSize(width, height); await wait(400); };
  const picture = async name => { if (process.env.SHOT) { await wait(250); fs.writeFileSync(`${process.env.SHOT}-${name}.png`, (await win.webContents.capturePage()).toPNG()); } };
  // Feed requests are polled every 3 s; activity on a visibility change.
  const look = async () => { await run("document.dispatchEvent(new Event('visibilitychange'))"); await wait(3500); };
  const state = () => run(`(()=>{const box=id=>{const n=document.getElementById(id);if(n.hidden)return null;const r=n.getBoundingClientRect();return r.width?{l:r.left,r:r.right,t:r.top,b:r.bottom}:null};
    const feed=document.getElementById('shell-feed');
    return {feed:box('shell-feed'),dot:box('shell-feed-dot'),work:box('shell-activity'),bar:box('shell-bar'),page:document.getElementById('shell-content').getBoundingClientRect().bottom,
      mode:feed.dataset.mode,text:feed.querySelector('p').textContent,expanded:document.getElementById('shell-feed-dot').getAttribute('aria-expanded'),
      width:innerWidth,height:innerHeight,old:!!document.getElementById('feed-viewed')}})()`);

  const origin = `http://127.0.0.1:${server.address().port}`;
  await win.loadURL(`${origin}/desktop/chrome/?route=agents&origin=${encodeURIComponent(origin)}`);
  await run("new Promise(done=>{const look=()=>{const f=document.getElementById('shell-frame');f&&!f.hidden&&f.contentDocument?.querySelector('h1')?done(0):setTimeout(look,50)};look()})");

  let at = await state();
  assert.deepEqual([at.feed, at.dot, at.old], [null, null, false], 'nothing while nobody is viewing; the old floating bar is gone');

  // Alone: the island in the middle of the top bar.
  requests = [{ id: 'r1', state: 'allowed', from: 'Phone' }];
  await look();
  at = await state();
  assert.equal(at.text, 'Phone is viewing your camera');
  assert.equal(at.dot, null);
  assert.ok(at.feed && at.feed.t >= at.bar.t && at.feed.b <= at.bar.b, 'inside the top bar: ' + JSON.stringify(at));
  assert.ok(Math.abs((at.feed.l + at.feed.r) / 2 - at.width / 2) <= 1, 'centred');
  await picture('wide-alone');

  // Under background work: work keeps the island; a red dot sits at its right end.
  activity = [{ id: 'a', title: 'Converting True Detective, season 1 episode 3', progress: 94 }];
  await look();
  at = await state();
  assert.equal(at.feed, null, 'the feed gives way');
  assert.ok(at.work && at.dot, JSON.stringify(at));
  assert.ok(at.dot.r <= at.work.r && at.dot.r >= at.work.r - 12 && at.dot.t >= at.work.t && at.dot.b <= at.work.b, 'dot at the right end: ' + JSON.stringify(at));
  await picture('wide-dot');
  await run("document.getElementById('shell-feed-dot').click()");
  await wait(300);
  at = await state();
  assert.equal(at.expanded, 'true');
  assert.equal(at.mode, 'panel');
  assert.ok(at.feed && at.feed.t >= at.work.b, 'the panel opens under the island: ' + JSON.stringify(at));
  await picture('wide-panel');
  // Opening background work's own list closes the panel; one list at a time.
  await run("document.getElementById('shell-activity').click()");
  await wait(300);
  at = await state();
  assert.deepEqual([at.feed, at.expanded], [null, 'false']);
  await run("document.getElementById('shell-activity').click();document.getElementById('shell-feed-dot').click()");
  await wait(300);
  await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await wait(200);
  assert.equal((await state()).feed, null, 'Escape closes it');

  // A small screen: the bar along the bottom; the dot at the bar's right end; the panel above it.
  await size(390, 760);
  at = await state();
  assert.ok(at.work && at.dot && at.dot.r <= at.width && at.dot.r >= at.width - 16, 'dot at the bar end: ' + JSON.stringify(at));
  await picture('phone-dot');
  await run("document.getElementById('shell-feed-dot').click()");
  await wait(300);
  at = await state();
  assert.ok(at.feed && Math.abs(at.feed.b - at.work.t) < 1 && Math.abs(at.page - at.feed.t) < 1, 'the panel sits on the bar and the page ends above it: ' + JSON.stringify(at));
  await picture('phone-panel');
  // Work finishing leaves the feed as the bar itself.
  activity = [];
  await look();
  at = await state();
  assert.deepEqual([at.dot, at.mode], [null, 'island']);
  assert.ok(at.feed && Math.abs(at.feed.b - at.height) < 1 && at.feed.l === 0 && at.feed.r === at.width, 'the bar: ' + JSON.stringify(at));
  await picture('phone-alone');

  // Stop ends the viewing at once.
  await run("document.querySelector('#shell-feed .sf-feed-stop').click()");
  await wait(300);
  assert.deepEqual(ended, ['r1']);
  at = await state();
  assert.deepEqual([at.feed, at.dot], [null, null]);
  assert.equal(at.page, at.height, 'the page has the whole screen again');
  console.log('FEED_ISLAND_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
