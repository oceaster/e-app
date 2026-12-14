'use strict';
// The bottom-right pill in a real window: the page on screen can ask for "Loading…", a Dexter model
// download says "Downloading (n%)…" and outranks it, and a framed page cannot fake a download.
//   xvfb-run -a npx electron --no-sandbox tests/loading-pill-journey.cjs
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
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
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
  console.log('LOADING_PILL_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
