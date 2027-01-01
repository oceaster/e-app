'use strict';
// THE REAL APP AND A SERVER WITH TWO ADDRESSES (Owen, 2027-01-01): "when the client and instance are both on that same
// tailnet, they'll use the tailnet instead of the public domain", and "will silently attempt to reconnect via tailscale
// asap". One session, so no PIN is asked again, and the same place in the app.
//   xvfb-run -a -s "-screen 0 1280x1000x24" node_modules/.bin/electron --no-sandbox tests/road-journey.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
const roads=require('../desktop/road.cjs');roads.RoadWatch.every=400;roads.QUIET_MS=0;
const home=fs.mkdtempSync(path.join(os.tmpdir(),'road-'));
app.setPath('appData',home);app.setPath('userData',path.join(home,'profile'));
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const fail=error=>{console.error(error);app.exit(1);};
process.on('unhandledRejection',fail);setTimeout(()=>fail('timed out'),90000);
dialog.showMessageBox=async(...args)=>({response:args.at(-1).message.includes('keyring')?0:1});
dialog.showErrorBox=(title,message)=>fail(title+': '+message);
const listen=(handler,port=0)=>new Promise(done=>{const server=http.createServer(handler);server.listen(port,'127.0.0.1',()=>done({server,port:server.address().port,origin:'http://127.0.0.1:'+server.address().port}));});
// One server behind two addresses. Ports share cookies, so each address reads the cookie with its own name's suffix.
const pins=[],seen=[];let up=false;
const eServer=road=>(request,response)=>{
 const url=new URL(request.url,'http://x');
 if(road==='tailnet'&&!up)return request.socket.destroy();
 if(url.pathname==='/healthz')return response.end('ok');
 const held=/sec_session=([^;]+)/.exec(request.headers.cookie||'')?.[1];
 if(url.pathname==='/enter'){response.writeHead(303,{'Set-Cookie':'sec_session=S1; HttpOnly; Path=/; Max-Age=900','Location':'/desktop/chrome/?origin='+encodeURIComponent('http://'+request.headers.host)});return response.end();}
 response.setHeader('Content-Type','text/html');
 if(held!=='S1'){if(url.pathname==='/')pins.push(road);response.statusCode=401;return response.end('<title>PIN '+road+'</title><a id="in" href="/enter">in</a>');}
 if(url.pathname==='/desktop/chrome/'){seen.push(road+':'+(url.searchParams.get('route')||''));return response.end(`<title>Open ${road}</title><iframe hidden src="/frame?route=system"></iframe><iframe src="/frame?shell=1&route=media"></iframe>`);}
 response.end('<textarea></textarea>');
};
(async()=>{
 const publicly=await listen(eServer('public')),tail=await listen(eServer('tailnet'));
 const row={id:'cy',displayName:'Cy',origin:publicly.origin,tailnet:tail.origin,domain:'127.0.0.1',role:'owner',state:'active'};
 const accounts=await listen((request,response)=>{
  const {pathname}=new URL(request.url,'http://x');let body={},status=200;
  if(pathname.endsWith('/password/login'))body={account:{id:1,username:'tester',displayName:'Tester',passwordRequired:false},session:{token:'t'.repeat(43),expiresAt:new Date(Date.now()+864e5).toISOString()}};
  else if(pathname==='/v2/accounts/instances')body={instances:[row]};
  else if(pathname.endsWith('/wake'))body={state:'ready'};
  else if(pathname==='/v2/accounts/connections')body={connections:[]};
  else status=404;
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(body));
 });
 process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN=accounts.origin;
 require('../desktop/main.cjs');
 const list=()=>BrowserWindow.getAllWindows().find(one=>one.webContents.getURL().includes('shell.html'));
 const open=()=>BrowserWindow.getAllWindows().find(one=>one.webContents.getURL().startsWith('http')&&!one.webContents.getURL().includes('capture'));
 const until=async(what,check)=>{for(let i=0;i<150;i++){if(await check())return;await pause(100);}fail(what+' did not happen: '+open()?.webContents.getURL()+' '+open()?.getTitle());};
 const run=code=>list().webContents.executeJavaScript(code,true).catch(()=>{});
 const titled=title=>until(title,()=>open()?.getTitle()===title);
 await until('the list',()=>list()&&!list().webContents.isLoading());
 await run("eServerSetup.login('tester','not a real password').then(()=>0)");
 await until('the row',()=>run("eServerSetup.state().then(s=>s.instances.rows.length===1)"));
 const connect=()=>void run(`eServerSetup.connect(${JSON.stringify(publicly.origin)}).catch(()=>{});0`);

 // The camera question of a first visit is not what this is about.
 const permission=require('../desktop/media-permission.cjs');permission.decisionFor=()=>'denied';
 connect();await titled('PIN public');
 await open().webContents.executeJavaScript("document.getElementById('in').click()",true);await titled('Open public');
 console.log('ok off the tailnet it opens over the public address');
 const inner=code=>open().webContents.mainFrame.framesInSubtree.find(frame=>frame.url.includes('route=media')).executeJavaScript(code);
 await until('the frame',()=>open().webContents.mainFrame.framesInSubtree.some(frame=>frame.url.includes('route=media')));
 await inner("document.querySelector('textarea').value='half a message';0");
 up=true;const asked=pins.length;await pause(1800);
 assert.equal(open().getTitle(),'Open public','it moved under something half written');
 await inner("document.querySelector('textarea').value='';0");
 await titled('Open tailnet');
 assert.equal(pins.length,asked,'the PIN was asked again');assert.equal(seen.at(-1),'tailnet:media','it lost its place');
 assert.ok(!list()?.isVisible(),'the list came up');
 console.log('ok on the tailnet it moves by itself, with no PIN, to the same place');
 up=false;await titled('Open public');assert.equal(pins.length,asked);
 console.log('ok off it again it goes back');
 up=true;await titled('Open tailnet');
 open().webContents.sendInputEvent({type:'keyDown',keyCode:',',modifiers:['control']});await until('the list again',()=>list()?.isVisible());
 assert.equal(await run("eServerSetup.state().then(s=>s.server)"),publicly.origin,'it is called by its public address wherever it is reached');
 connect();await titled('PIN tailnet');
 console.log('ok chosen again it starts on the tailnet, at the PIN');
 fs.rmSync(home,{recursive:true,force:true});app.exit(0);
})().catch(fail);
