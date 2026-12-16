'use strict';
// The apps the window keeps are loaded before they are opened, in a real window at phone size.
//   xvfb-run -a -s "-screen 0 1280x900x24" npx electron --no-sandbox tests/warm-start-journey.cjs
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const DESKTOP = path.join(__dirname, '..', 'desktop');
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };
const page = name => `<!doctype html><title>${name}</title><h1>${name}</h1><script>
 const p=new URLSearchParams(location.search);window.shownTimes=0;window.onScreen=[];
 document.addEventListener('easter:shown',()=>{window.shownTimes+=1;});
 new IntersectionObserver(all=>window.onScreen.push(all.at(-1).isIntersecting)).observe(document.documentElement);
 const ready=()=>parent.postMessage({type:'shell:ready',navigationId:p.get('nav'),token:p.get('tok'),routeKey:p.get('route'),title:'${name}'},'*');
 requestAnimationFrame(ready);
</script>`;
const NAMES = { '/media': 'Media', '/agent/harness': 'Agents', '/system/file-storage': 'Files', '/system': 'System' };
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'warm-start-')));
const deadline = setTimeout(() => { console.error('timed out'); app.exit(1); }, 60000);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  await app.whenReady();
  let asked = [], held = {}, refused = {};
  const server = http.createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    const asset = pathname.startsWith('/desktop/chrome/') ? pathname.slice(16) || 'chrome.html' : null;
    if (asset) {
      const file = path.join(DESKTOP, asset), found = fs.existsSync(file);
      response.writeHead(found ? 200 : 404, { 'Content-Type': found ? TYPES[path.extname(file)] || 'application/octet-stream' : 'text/html' });
      return response.end(found ? fs.readFileSync(file) : '');
    }
    if (!NAMES[pathname]) { response.writeHead(404); return response.end(); }
    asked.push(pathname);
    if (held[pathname]) await held[pathname];
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(refused[pathname] ? page(NAMES[pathname]).replace('shell:ready', 'shell:error') : page(NAMES[pathname]));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  ipcMain.on('theme:cached', event => { event.returnValue = 'dark'; });
  ipcMain.handle('client:state', () => ({}));
  ipcMain.on('dexter:available', event => { event.returnValue = false; });
  const win = new BrowserWindow({ width: 390, height: 760, webPreferences: {
    preload: path.join(DESKTOP, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const run = code => win.webContents.executeJavaScript(code, true);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const open = async (query = '') => { asked = []; await win.loadURL(`${origin}/desktop/chrome/?origin=${encodeURIComponent(origin)}${query}`); };
  const until = async (code, what) => { for (let i = 0; i < 100; i += 1) { if (await run(code)) return; await wait(50); } assert.fail(what); };
  const press = route => run(`document.querySelector('[data-home-destination="${route}"],[data-destination="${route}"]').click()`);
  const visible = name => `(()=>{const f=document.getElementById('shell-frame');return !f.hidden&&f.contentDocument?.querySelector('h1')?.textContent==='${name}'&&f.getBoundingClientRect().left>=0})()`;
  const all = `document.querySelectorAll('.sf-content iframe[title="Media"],.sf-content iframe[title="Agents"],.sf-content iframe[title="File Storage"]').length===3&&!document.querySelector('.sf-warming')`;

  await open();
  await until(all, 'every kept app is loaded from Home without being opened');
  assert.deepEqual(asked, ['/media', '/agent/harness', '/system/file-storage'], 'once each, one at a time');
  assert.equal(await run("document.getElementById('shell-home').hidden"), false, 'and Home is still what is shown');
  assert.equal(await run("document.getElementById('shell-loading').hidden"), true, 'without saying it is loading');
  assert.equal(await run("[...document.querySelectorAll('.sf-content iframe')].filter(f=>f.title!=='Page content').every(f=>f.hidden&&f.inert&&f.contentWindow.onScreen.every(on=>!on))"), true,
    'no page ahead of time believes it is being looked at');
  await run(`window.said=[];new MutationObserver(()=>said.push(document.getElementById('shell-loading').hidden)).observe(document.getElementById('shell-loading'),{attributes:true})`);
  await press('media');
  assert.equal(await run(visible('Media')), true, 'opening it only shows it');
  assert.equal(await run('said.includes(false)'), false, 'with no Loading…');
  assert.equal(await run("document.getElementById('shell-frame').contentWindow.shownTimes"), 1, 'and it is told, so it can look again');
  assert.equal(asked.length, 3, 'nothing was asked for twice');

  // Opened while it is still on its way: the same load is the one waited for.
  let release; held['/media'] = new Promise(resolve => { release = resolve; });
  await open();
  await until(`Boolean(document.querySelector('.sf-warming'))`, 'it begins');
  await press('media');
  assert.equal(await run("document.getElementById('shell-loading').hidden"), false, 'a person waiting is told');
  release(); held = {};
  await until(visible('Media'), 'it opens when it arrives');
  assert.equal(asked.filter(one => one === '/media').length, 1, 'and was asked for once');
  await until(all, 'the others follow');

  // What was asked for comes first, and one that is refused troubles nobody.
  refused['/media'] = true;
  await open('&route=system');
  await until(visible('System'), 'the page that was asked for');
  await until(`document.querySelectorAll('.sf-content iframe[hidden]').length>=2&&!document.querySelector('.sf-warming')`, 'the others still load');
  await wait(1300);
  assert.equal(asked[0], '/system');
  assert.equal(asked.filter(one => one === '/media').length, 1, 'a refused page is not asked for again');
  assert.equal(await run(visible('System')), true);
  assert.equal(await run("document.getElementById('shell-status').hidden"), true, 'and shows no error');
  console.log('WARM_START_PASS');
}
main().then(() => { clearTimeout(deadline); app.exit(0); }, error => { console.error(error); app.exit(1); });
