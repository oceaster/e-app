'use strict';
// A ready update is drawn above everything, including a modal drawer opened before it and a
// dialog opened after it (Owen, 2026-12-22: the update window sat behind the account drawer).
//   xvfb-run -a -s "-screen 0 1280x900x24" npx electron --no-sandbox tests/update-over-drawer-journey.cjs
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const DESKTOP = path.join(__dirname, '..', 'desktop');
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'update-drawer-')));
const deadline = setTimeout(() => { console.error('timed out'); app.exit(1); }, 60000);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  await app.whenReady();
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    const asset = pathname.startsWith('/desktop/chrome/') ? pathname.slice(16) || 'chrome.html' : null;
    const file = asset && path.join(DESKTOP, asset);
    const found = file && fs.existsSync(file);
    response.writeHead(found ? 200 : 404, { 'Content-Type': found ? TYPES[path.extname(file)] || 'application/octet-stream' : 'text/html' });
    response.end(found ? fs.readFileSync(file) : '');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let state = {};
  ipcMain.on('theme:cached', event => { event.returnValue = 'dark'; });
  ipcMain.handle('client:state', () => state);
  ipcMain.handle('client:update-art', () => '');
  ipcMain.on('dexter:available', event => { event.returnValue = false; });
  const win = new BrowserWindow({ width: 1100, height: 760, webPreferences: {
    preload: path.join(DESKTOP, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const run = code => win.webContents.executeJavaScript(code, true);
  const origin = `http://127.0.0.1:${server.address().port}`;
  await win.loadURL(`${origin}/desktop/chrome/?route=agents&origin=${encodeURIComponent(origin)}`);
  await wait(500);
  // The account drawer as the chrome opens it: a modal dialog, in the top layer.
  await run(`(()=>{const d=document.createElement('dialog');d.id='drawer';d.style.cssText='margin:0;width:360px;height:100vh;max-height:none';d.textContent='Account';document.body.append(d);d.showModal();})()`);
  const top = () => run(`(()=>{const n=document.elementFromPoint(innerWidth/2,innerHeight/2);return n&&(n.localName==='e-app-update'?'update':n.id||n.localName)})()`);
  const left = () => run(`(()=>{const n=document.elementFromPoint(100,300);return n&&(n.localName==='e-app-update'?'update':n.id||n.localName)})()`);
  assert.equal(await left(), 'drawer');
  state = { update: 'ready', version: '9.9.9' };
  win.webContents.send('client:state', state);
  await wait(600);
  assert.deepEqual([await top(), await left()], ['update', 'update'], 'the update covers the drawer too');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, (await win.webContents.capturePage()).toPNG());
  // A dialog opened after it does not cover it either.
  await run(`(()=>{const d=document.createElement('dialog');d.id='later';d.textContent='later';document.body.append(d);d.inert=false;try{d.showModal()}catch(e){}})()`);
  await wait(200);
  assert.deepEqual([await top(), await left()], ['update', 'update'], 'a later dialog stays below');
  assert.equal(await run(`(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return !!document.querySelector('e-app-update')})()`), true, 'Escape does not close it');
  console.log('UPDATE_OVER_DRAWER_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
