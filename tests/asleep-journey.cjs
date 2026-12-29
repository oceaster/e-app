'use strict';
// The sleeping screen in a real window, over a page with a framed text box: it says so, any key
// asks for the wake, no other window opens, and what was typed is still there afterwards.
//   xvfb-run -a npx electron --no-sandbox tests/asleep-journey.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os');
const {app,BrowserWindow}=require('electron');
const {asleepWatch}=require('../desktop/asleep.cjs');
const SCREEN=fs.readFileSync(path.join(__dirname,'../desktop/asleep-screen.js'),'utf8').trim();
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'asleep-')));
setTimeout(()=>{console.error('timed out');app.exit(1);},60000);
const pause=ms=>new Promise(done=>setTimeout(done,ms));
(async()=>{
 await app.whenReady();
 let sleeping=false,finish;
 const server=http.createServer((request,response)=>{
  response.writeHead(sleeping?421:200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'"});
  response.end(request.url==='/frame'?'<textarea></textarea>':'<!doctype html><title>e-server</title><h1>Messages</h1><p>The last thing you were reading</p><iframe src="/frame"></iframe>');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const origin='http://127.0.0.1:'+server.address().port;
 const win=new BrowserWindow({width:1100,height:760,show:true,webPreferences:{sandbox:true,contextIsolation:true}});
 const run=code=>win.webContents.executeJavaScript(code,true);
 const watch=asleepWatch({screen:state=>run(SCREEN+'('+JSON.stringify(state)+')'),wake:()=>new Promise(done=>{finish=done;})});
 win.webContents.session.webRequest.onCompleted(details=>{if(details.statusCode)watch.answered(details.statusCode);});
 await win.loadURL(origin+'/');
 const box="document.querySelector('iframe').contentDocument.querySelector('textarea')";
 await run(`${box}.focus();${box}.value='hello';0`);
 sleeping=true;await run("fetch('/check').then(()=>0)");await pause(200);
 const title=()=>run("document.querySelector('#easter-asleep h1')?.textContent||''");
 assert.equal(await title(),'This e-server is asleep');
 assert.match(await run("getComputedStyle(document.querySelector('#easter-asleep')).backgroundColor"),/0\.6\)$/,'the page stays in sight');
 const shot=async name=>{if(process.env.SHOT)fs.writeFileSync(process.env.SHOT+name+'.png',(await win.webContents.capturePage()).toPNG());};
 await shot('-asleep');
 win.setContentSize(390,760);await pause(150);assert.ok(await run('document.querySelector("#easter-asleep").scrollWidth<=innerWidth'));win.setContentSize(1100,760);
 win.focus();win.webContents.focus();
 for(const type of ['keyDown','char','keyUp'])win.webContents.sendInputEvent({type,keyCode:'a'});
 await pause(200);assert.equal(await title(),'Waking up…');const width=()=>run("document.querySelector('#easter-asleep [role=progressbar] div').getBoundingClientRect().width");
 const early=await width();await pause(1500);assert.ok(await width()>early+5,'the bar moves');await shot('-waking');
 assert.equal(BrowserWindow.getAllWindows().length,1,'nothing else opens');
 sleeping=false;finish(true);await pause(200);
 assert.equal(await title(),'');
 assert.equal(await run(box+'.value'),'hello','the unsent words are still there, and the waking key is not among them');
 assert.equal(await run("document.activeElement.tagName"),'IFRAME','and the cursor is back where it was');
 // The page had been told of an update: it says so, asks nobody, and comes back by itself.
 await run("document.documentElement.dataset.updating=String(Date.now());0");
 sleeping=true;finish=null;await run("fetch('/check').then(()=>0)");await pause(300);
 assert.equal(await title(),'Updating…');
 assert.match(await run("document.querySelector('#easter-asleep p').textContent"),/new version/);
 assert.equal(await run("[...document.querySelectorAll('#easter-asleep button')].filter(b=>b.offsetParent).map(b=>b.textContent).join()"),'Back to server list');
 assert.equal(typeof finish,'function','it is already waiting for the server');await shot('-updating');
 finish(false);await pause(200);assert.equal(await title(),'Still updating');
 sleeping=false;await run("delete document.documentElement.dataset.updating;fetch('/check').then(()=>0)");await pause(300);
 assert.equal(await title(),'');
 console.log('PASS: asleep, woken by a key in the same window, page and words kept');app.exit(0);
})().catch(error=>{console.error(error);app.exit(1);});
