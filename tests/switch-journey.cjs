'use strict';
// THE REAL APP, STARTED THE WAY AN UPDATE IN THE TRAY STARTS IT, AND THEN USED (Owen, 2026-12-31): "connecting to the
// cloud staging server sometimes just re-directs to another server list view" and "connecting to a server sometimes
// minimises the application to the system tray making it appear as though the application crashed or just vanished".
// Whatever is chosen opens, in this run of the app, and something is on screen at every moment of it.
//   xvfb-run -a -s "-screen 0 1280x1000x24" npm run test:switch
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'switch-'));
app.setPath('appData',home);app.setPath('userData',path.join(home,'profile'));
process.argv.push('--hidden-to-tray');
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const fail=error=>{console.error(error);app.exit(1);};
process.on('unhandledRejection',fail);
setTimeout(()=>fail('timed out'),100000);
let relaunched=0,asked=[],answer=1;
app.relaunch=()=>{relaunched++;};
dialog.showMessageBox=async(...args)=>{const options=args.at(-1);if(options.message.includes('keyring'))return {response:0};asked.push(options.message);return {response:answer};};
dialog.showErrorBox=(title,message)=>fail(title+': '+message);
const listen=handler=>new Promise(done=>{const server=http.createServer(handler);server.listen(0,'127.0.0.1',()=>done({server,origin:'http://127.0.0.1:'+server.address().port}));});
const eServer=name=>listen((request,response)=>{
 const {pathname}=new URL(request.url,'http://x');
 if(pathname==='/healthz')return response.end('ok');
 setTimeout(()=>{response.writeHead(200,{'Content-Type':'text/html'});response.end(`<!doctype html><title>${name}</title><h1>${name}</h1>`);},1200);
});
(async()=>{
 const home1=await eServer('Home'),cloud=await eServer('Cloud'),gone=await eServer('Gone');
 await new Promise(done=>gone.server.close(done));
 let wakes=0,rows=[];
 const row=(id,server)=>({id,displayName:id,origin:server.origin,domain:'127.0.0.1',role:'owner',state:'active'});
 rows=[row('home',home1),row('cloud',cloud),row('gone',gone)];
 const accounts=await listen((request,response)=>{
  const {pathname}=new URL(request.url,'http://x');let body={},status=200;
  if(pathname.endsWith('/password/login'))body={account:{id:1,username:'tester',displayName:'Tester',passwordRequired:false},session:{token:'t'.repeat(43),expiresAt:new Date(Date.now()+864e5).toISOString()}};
  else if(pathname==='/v2/accounts/instances')body={instances:rows};
  else if(pathname.endsWith('/wake'))body={state:pathname.includes('/cloud/')&&++wakes<2?'starting':'ready'}; // asleep the first time
  else if(pathname==='/v2/accounts/connections')body={connections:[]};
  else status=404;
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(body));
 });
 process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN=accounts.origin;
 require('../desktop/main.cjs');
 const visible=()=>BrowserWindow.getAllWindows().filter(window=>!window.isDestroyed()&&window.isVisible());
 const titles=()=>visible().map(window=>window.webContents.getURL().startsWith('file:')?'List':window.getTitle());
 const until=async(what,check)=>{for(let i=0;i<150;i++){if(await check())return;await pause(100);}fail(what+' did not happen; on screen: '+JSON.stringify(titles()));};
 const list=()=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().includes('shell.html'));
 const run=code=>list().webContents.executeJavaScript(code,true).catch(()=>{});
 const choose=server=>void run(`eServerSetup.connect(${JSON.stringify(server.origin)}).catch(()=>{});0`);
 const current=()=>visible().find(window=>window.webContents.getURL().startsWith('http'));
 const press=()=>{const window=current();for(const type of ['keyDown','keyUp'])window.webContents.sendInputEvent({type,keyCode:',',modifiers:['control']});}; // Change server
 const on=name=>until(name+' on screen',()=>titles().join()===name);
 // Nothing may ever leave the screen empty once the person is in the app.
 let empty=0,worst=0,watching=false;
 setInterval(()=>{empty=watching&&!visible().length?empty+20:0;worst=Math.max(worst,empty);},20);

 await until('the list',()=>list()&&!list().webContents.isLoading()&&visible().length);
 watching=true;
 await run("eServerSetup.login('tester','not a real password').then(()=>0)");
 await until('the rows',()=>run("eServerSetup.state().then(s=>s.instances.rows.length===3)"));

 choose(home1);await on('Home');                    // started hidden, and still shown when it is chosen
 console.log('ok a server chosen after a hidden start is shown');
 press();await on('List');
 choose(cloud);await on('Cloud');assert.equal(wakes,2);
 console.log('ok a sleeping server opens once it is awake');

 // With a server open behind the list, another choice opens that one: no restart and no second list.
 press();await on('List');
 assert.equal(BrowserWindow.getAllWindows().filter(window=>window.webContents.getURL().startsWith('http')).length,1,'the open server waits behind the list');
 choose(home1);await on('Home');
 console.log('ok another server opens in the same run');

 press();await on('List');choose(home1);await on('Home');
 console.log('ok the same server opens again');

 press();await on('List');choose(gone);
 await until('the reason',()=>run("eServerSetup.state().then(s=>s.phase==='offline')"));
 await pause(1000);assert.deepEqual(titles(),['List'],'a server that does not answer leaves the list, with the reason');
 choose(cloud);await on('Cloud');
 console.log('ok a server that does not answer says so, and the next one opens');

 // Unsaved work is asked about, and Stay stays.
 await current().webContents.executeJavaScript("addEventListener('beforeunload',event=>{event.preventDefault();});0",true);
 press();await on('List');
 answer=0;asked=[];choose(home1);await until('the question',()=>asked.length);await pause(700);
 assert.deepEqual(asked,['Switch your e-server connection?']);assert.deepEqual(titles(),['List']);
 answer=1;choose(home1);await on('Home');
 console.log('ok unsaved work is asked about first');

 // Open in App, on the website: this account's own server opens at once, anybody else's is asked about.
 const link=server=>app.emit('open-url',{preventDefault(){}},'e-server://connect?server='+encodeURIComponent(server.origin));
 asked=[];link(cloud);await on('Cloud');assert.deepEqual(asked,[]);
 rows=rows.filter(item=>item.id!=='home');press();await on('List');
 await until('the shorter list',()=>run("eServerSetup.state().then(s=>s.instances.rows.length===2)"));
 answer=0;link(home1);await until('the question',()=>asked.length);await pause(500);
 assert.deepEqual(asked,['Connect e-server to this server?']);assert.deepEqual(titles(),['List']);
 console.log('ok a link opens an own server at once and asks about any other');

 assert.equal(relaunched,0,'the app never restarts to change server');
 assert.ok(worst<500,'the screen was empty for '+worst+' ms');
 console.log('ok something was on screen all the way (longest gap '+worst+' ms)');
 fs.rmSync(home,{recursive:true,force:true});app.exit(0);
})().catch(fail);
