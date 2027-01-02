'use strict';
// WHAT PLAYS GOES ALONG, FROM THE APP INTO AN E-SERVER AND BACK (Owen, 2027-01-02), in the real app, with the
// window an e-server serves (desktop/chrome.html) and e-server's own Media page inside it.
//   xvfb-run -a -s "-screen 0 1280x1000x24" npm run test:carried      (EASTER_SHOTS=dir keeps pictures)
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {app,BrowserWindow,dialog}=require('electron');
const {TOKEN,eServer}=require('./library-servers.cjs');
const SERVER=process.env.E_SERVER_ROOT||'/root/e-server',PYTHON=process.env.EASTER_PYTHON||'/root/e-server/.venv/bin/python';
const home=fs.mkdtempSync(path.join(os.tmpdir(),'carried-')),shots=process.env.EASTER_SHOTS;
app.setPath('appData',home);app.setPath('userData',path.join(home,'profile'));
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');app.commandLine.appendSwitch('mute-audio');
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const visible=()=>BrowserWindow.getAllWindows().filter(window=>!window.isDestroyed()&&window.isVisible());
const shot=async name=>{if(!shots)return;fs.mkdirSync(shots,{recursive:true});await pause(400);const one=visible()[0];if(one)fs.writeFileSync(path.join(shots,name+'.png'),(await one.webContents.capturePage()).toPNG());};
const fail=async error=>{console.error(error);await shot('failed').catch(()=>{});app.exit(1);};
process.on('unhandledRejection',fail);setTimeout(()=>fail('timed out'),170000);
dialog.showMessageBox=async()=>({response:1});dialog.showErrorBox=(title,message)=>fail(title+': '+message);

// ── an e-server's window ──
// The window is the one that server serves (api/profile_assets/desktop_chrome.zip), not this checkout's copy.
const served=path.join(home,'chrome');fs.mkdirSync(served);
execFileSync(PYTHON,['-c','import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])',path.join(SERVER,'api/profile_assets/desktop_chrome.zip'),served]);
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'};
const media=execFileSync(PYTHON,['-c','import runpy,sys;runpy.run_path("tests/conftest.py");from api import media_app;from api.shell import bootstrap;d=media_app.document();sys.stdout.write("\\0"+(d if "shell:ready" in d else d.replace("</body>",bootstrap()+"</body>")))'],{cwd:SERVER,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']}).split('\0').pop();
const places=[['/media/assets/','api/media_assets/'],['/theme/assets/','api/theme_assets/'],['/dialog/assets/','api/dialog_assets/'],['/static/','infra/web-app/static/'],['/player/assets/','harness/packages/client/ui-primitives/lib/types/']];
function pages(where,inside,session){
 const file=(root,name)=>{const at=path.join(root,name);return fs.existsSync(at)&&fs.statSync(at).isFile()?{type:TYPES[path.extname(at)]||'application/octet-stream',body:fs.readFileSync(at)}:null;};
 for(const [url,dir] of places)if(where.startsWith(url))return file(path.join(SERVER,dir),where.slice(url.length));
 if(where==='/'||where==='/desktop/chrome/'&&!inside)return {type:TYPES['.html'],body:'<!doctype html><title>PIN</title><h1>PIN</h1>'};
 if(where==='/desktop/chrome/'){session.account=1;return file(served,'chrome.html');}
 if(where.startsWith('/desktop/chrome/'))return file(served,where.slice(16));
 return where==='/media'&&inside?{type:TYPES['.html'],body:media}:null;
}
const song=(title,artist)=>({title,artist,album:'Tides',albumId:null,year:2019});
(async()=>{
 const house=await eServer({id:'home0001',name:'Home',pin:'1234',seconds:60,pages,files:['music/Harbour Lights.mp3','music/Low Water.mp3'],
  tracks:{'music/Harbour Lights.mp3':song('Harbour Lights','North Pier'),'music/Low Water.mp3':{...song('Low Water','North Pier'),albumId:'0b9f6f3c-1111-4222-8333-444455556666'}}});
 house.origin=house.origin.replace('127.0.0.1','localhost'); // e-servers have names of their own, which is how the app tells them apart
 const studio=await eServer({id:'studio01',name:'Studio',pin:'5678',seconds:60,pages,files:['music/Open Door.mp3','music/Second Take.mp3','movies/The Quiet Coast (2021).mp4'],
  tracks:{'music/Open Door.mp3':song('Open Door','Studio Band'),'music/Second Take.mp3':song('Second Take','Studio Band')},
  titles:{'movies/The Quiet Coast (2021).mp4':{film:{id:1,title:'The Quiet Coast',year:2021,released:'2021-05-01',overview:'A keeper returns.',poster:'coast.jpg',backdrop:null,genres:[],cast:[],crew:[],minutes:102}}}});
 const rows=[house,studio].map(one=>({id:one.id,displayName:one.name,origin:one.origin,domain:'127.0.0.1',role:'owner',rank:'owner',state:'active'}));
 const accounts=http.createServer((request,response)=>{
  const {pathname}=new URL(request.url,'http://x');let body={},status=200;
  if(pathname.endsWith('/password/login'))body={account:{id:1,username:'tester',displayName:'Tester',passwordRequired:false},session:{token:TOKEN,expiresAt:new Date(Date.now()+864e5).toISOString()}};
  else if(pathname==='/v2/accounts/instances')body={instances:rows};else if(pathname.endsWith('/wake'))body={state:'ready'};
  else if(pathname==='/v2/accounts/connections')body={connections:[]};else status=404;
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(body));
 });
 await new Promise(done=>accounts.listen(0,'127.0.0.1',done));
 process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN='http://127.0.0.1:'+accounts.address().port;
 require('../desktop/main.cjs');
 const list=()=>BrowserWindow.getAllWindows().find(window=>!window.isDestroyed()&&window.webContents.getURL().includes('shell.html'));
 const server=()=>BrowserWindow.getAllWindows().find(window=>!window.isDestroyed()&&window.webContents.getURL().startsWith('http'));
 const until=async(what,check)=>{let seen;for(let i=0;i<150;i++){try{seen=await check();if(seen)return seen;}catch(error){seen=error.message;}await pause(100);}await shot('stuck');console.log('app’s Media:',await library("JSON.stringify([location.hash,document.querySelector('#media-items')?.innerText.slice(0,300),[...document.querySelectorAll('audio')].map(a=>[a.src,a.currentTime,a.error?.message])])").catch(String),'library:',await inFrame(list(),'library/index',"document.body.innerText").catch(String));throw Error(what+' did not happen: '+JSON.stringify(seen));};
 const shell=code=>list().webContents.executeJavaScript(code,true),chrome=code=>server().webContents.executeJavaScript(code,true);
 const inFrame=(window,name,code)=>window.webContents.mainFrame.framesInSubtree.find(one=>one.url.includes(name)).executeJavaScript(code,true);
 const library=code=>inFrame(list(),'easter-library://app/media.html',code),theirs=code=>inFrame(server(),'/media?',code);
 const SOUND="(()=>{const one=[...document.querySelectorAll('audio,video')].find(e=>!e.paused)||document.querySelector('audio,video');return one?{playing:!one.paused,at:one.currentTime,volume:one.volume}:{playing:false,at:-1};})()";
 const island=where=>where("(()=>{const one=document.getElementById('shell-music');return one.hidden?'':one.querySelector('.sf-music-open span').textContent+(one.hasAttribute('data-paused')?' paused':'');})()");
 const press=(where,what)=>where(`document.querySelector('${what}').click()`);
 const listSong=(where,title)=>where(`(()=>{document.querySelector('[data-library=music]').click();const row=[...document.querySelectorAll('#media-items button')].find(one=>one.innerText.includes(${JSON.stringify(title)}));if(!row)return false;row.click();return true;})()`);
 const open=async(one,pin)=>{
  void shell(`eServerSetup.connect(${JSON.stringify(one.origin)}).catch(()=>{});0`);
  await until(one.name+'’s gate',()=>server()?.isVisible()&&server().webContents.getURL().startsWith(one.origin)&&server().getTitle()==='PIN');
  await pause(500);
  return async()=>{await chrome(`fetch('/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:'${pin}'})}).then(()=>0)`);await until('its window',()=>answered.has(one.name)&&chrome("!!document.getElementById('shell-music')"));answered.add(one.name);};
 };
 // The app's own question about the camera and microphone comes first, once for each e-server.
 const answered=new Set();
 setInterval(()=>{const asks=BrowserWindow.getAllWindows().find(window=>!window.isDestroyed()&&window.webContents.getURL().includes('permission.html'));
  if(asks)asks.webContents.executeJavaScript("(()=>{const one=document.getElementById('permission-deny');if(one&&!one.disabled)one.click();return Boolean(one);})()",true).then(done=>{if(done)answered.add('Studio');},()=>{});},200);
 const back=()=>chrome("eServerSetup.backToServers().catch(()=>{});0").catch(()=>{});

 await until('the list',()=>list()&&!list().webContents.isLoading());list().setSize(1240,900);
 list().webContents.on('console-message',(...args)=>{const one=String(args[0]?.message??args[2]);if(/error|refused/i.test(one))console.log('page:',one.slice(0,400));});
 await shell("eServerSetup.login('tester','not a real password').then(()=>0)");
 await until('the rows',()=>shell("eServerSetup.state().then(s=>s.instances.rows.length===2)"));
 await shell("document.getElementById('media-open').click()");
 const pad=code=>inFrame(list(),'library/index',code);
 await until('the servers',()=>pad("document.querySelectorAll('#sources-list button').length===2"));
 await pad(`document.querySelector('#sources-open').click();document.querySelector('[data-server="${house.origin}"]').click()`);
 await until('the pad',()=>pad("document.getElementById('server-pin-ask').open"));
 await pad("(()=>{const d=document.getElementById('server-pin-ask');for(const n of '1234')[...d.querySelectorAll('.pin-keypad button')].find(b=>b.getAttribute('aria-label')===n).click();d.querySelector('#pin-submit').click();})()");
 await until('Home’s song',()=>listSong(library,'Harbour Lights'));
 await until('it playing',async()=>(await library(SOUND)).at>1);

 // ── the app's music, in another server's window ──
 let inside=await open(studio,'5678');
 const gate=await library(SOUND);assert.ok(gate.playing,'it plays on while the PIN is asked');
 await inside();
 await until('the app’s song in the island',async()=>(await island(chrome))==='Harbour Lights');
 assert.ok((await library(SOUND)).at>gate.at);assert.equal(visible().length,1,'one window on screen');

 server().setSize(1240,900);await shot('app-song-in-server');
 await press(chrome,'.sf-music-toggle');await until('a pause',async()=>!(await library(SOUND)).playing&&(await island(chrome))==='Harbour Lights paused');
 await press(chrome,'.sf-music-toggle');await until('it playing again',async()=>(await library(SOUND)).playing);
 await press(chrome,'.sf-music-open');await press(chrome,'.sf-player-next');
 await until('the next one',async()=>(await island(chrome)).startsWith('Low Water'));await until('its picture',()=>chrome("[...document.querySelectorAll('#shell-music img')].some(one=>one.src.startsWith('data:image/jpeg')&&one.naturalWidth>0)"));await shot('app-player-in-server');
 console.log('ok what the app plays goes on in an e-server’s window, and its island steers it');

 // ── a call there turns it down ──
 const loud=(await library(SOUND)).volume;
 await chrome("window.dispatchEvent(new CustomEvent('easter:call-sound',{detail:{on:true}}))");await until('it quieter',async()=>(await library(SOUND)).volume<loud/2);
 await chrome("window.dispatchEvent(new CustomEvent('easter:call-sound',{detail:{on:false}}))");await until('it back',async()=>(await library(SOUND)).volume===loud);
 console.log('ok a call on the e-server turns it down');

 // ── something played there takes over ──
 await chrome("(document.querySelector('[data-destination=media]')||document.querySelector('[data-home-destination=media]')).click()");
 await until('its own Media',()=>theirs("!!document.querySelector('#media-items .media-card, #media-items button')"));
 await until('its song',()=>listSong(theirs,'Open Door'));
 await until('its song alone',async()=>(await theirs(SOUND)).playing&&!(await library(SOUND)).playing);
 await theirs("document.getElementById('media-close').click()");
 await until('its song in the island',async()=>(await island(chrome)).startsWith('Open Door'));
 await theirs("document.querySelector('audio').currentTime=20");await until('it further on',async()=>(await theirs(SOUND)).at>21);
 console.log('ok what is played on the e-server takes over');

 // ── and goes on in the app ──
 await pause(1200);await back();
 await until('the list',()=>list()?.isVisible()&&!server());
 await until('its song in the app',async()=>{const now=await library(SOUND);return now.playing&&now.at>20&&now.at<35;});
 await until('the app’s island',async()=>(await island(shell)).startsWith('Open Door'));await shot('server-song-in-app');
 await press(shell,'.sf-music-open');await press(shell,'.sf-player-next');
 await until('what followed it there',async()=>/^(Second Take|Harbour Lights|Low Water)/.test(await island(shell)));
 await listSong(library,'Open Door');await until('it again',async()=>(await library(SOUND)).playing);
 console.log('ok left for the list, it goes on in the app at the same place');

 // ── the same e-server opened again asks for its PIN, and does not stop its own song ──
 inside=await open(studio,'5678');
 const held=(await library(SOUND)).at;await pause(2500);
 const later=await library(SOUND);assert.ok(later.playing&&later.at>held+1.5,'its own song plays while its PIN is asked: '+JSON.stringify([held,later]));
 // A part of the file that was not read yet has to be asked for, without the window's PIN.
 await library("document.querySelector('audio').currentTime=50");await until('the rest of it',async()=>(await library(SOUND)).at>51);
 await inside();await until('it in the island',async()=>(await island(chrome)).startsWith('Open Door'));
 console.log('ok the e-server a song comes from can be opened while it plays');

 // ── Exit Player ends it, and the hidden window goes ──
 await press(chrome,'.sf-music-open');await chrome("document.querySelector('.sf-player-menu').click();document.querySelector('.sf-player-exit').click()");
 await until('nothing in the island',async()=>(await island(chrome))==='');
 await until('the window behind closed',()=>!list());assert.ok(server().isVisible());
 console.log('ok Exit Player ends it');

 // ── a page with no Media of the app's yet takes it too ──
 await chrome("(document.querySelector('[data-destination=media]')||document.querySelector('[data-home-destination=media]')).click()");
 await until('its song',()=>listSong(theirs,'Second Take'));await until('it playing',async()=>(await theirs(SOUND)).at>1);
 await pause(1200);await back();
 await until('it in the app',async()=>(await library(SOUND)).playing&&(await island(shell)).startsWith('Second Take'));
 await shell("document.getElementById('media-open').click()");await shot('server-song-in-media');
 console.log('ok it goes on also where the app’s Media was never opened');
 // ── and while another e-server is opened, the one it comes from is still asked for the rest of it ──
 await open(house,'1234');await library("document.querySelector('audio').currentTime=50");
 await until('the rest of it beside another',async()=>{const now=await library(SOUND);return now.playing&&now.at>51;});
 await library("fetch('/api/media').then(one=>one.text())");
 assert.deepEqual(studio.unmarked,[],'each e-server is asked as the app, whichever window is open');assert.deepEqual(house.unmarked,[]);
 console.log('ok it goes on while another e-server is opened');
 app.exit(0);
})().catch(fail);
