'use strict';
// DOWNLOADS OF EVERY E-SERVER AND OF THIS COMPUTER, IN THE REAL APP (Owen, 2027-01-02).
//   xvfb-run -a -s "-screen 0 1280x1000x24" npm run test:downloads      (EASTER_SHOTS=dir keeps pictures)
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {app,BrowserWindow,dialog,nativeTheme}=require('electron');
const {TOKEN,household}=require('./library-servers.cjs');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'downloads-')),shots=process.env.EASTER_SHOTS,kept=path.join(home,'Downloads');
app.setPath('appData',home);app.setPath('userData',path.join(home,'profile'));app.setPath('downloads',kept);
const pause=ms=>new Promise(done=>setTimeout(done,ms));let shot=async()=>{};
const fail=async error=>{console.error(error);await shot('failed').catch(()=>{});app.exit(1);};
process.on('unhandledRejection',fail);setTimeout(()=>fail('timed out'),150000);
dialog.showMessageBox=async()=>({response:1});dialog.showErrorBox=(title,message)=>fail(title+': '+message);
(async()=>{
 const {home:house,cloud,open,all}=await household(),film=crypto.randomBytes(450000),now=Date.now()/1000;let slow=null;
 const source=http.createServer((request,response)=>{
  if(request.url.startsWith('/page'))return response.writeHead(200,{'Content-Type':'text/html'}).end('<p>');
  response.writeHead(200,{'Content-Type':'video/mp4','Content-Length':film.length,ETag:'"a"'});
  if(request.url.startsWith('/Slow')){response.write(film.subarray(0,200000));slow=()=>response.end(film.subarray(200000));}else response.end(film);
 });
 await new Promise(done=>source.listen(0,'127.0.0.1',done));const link=name=>'http://127.0.0.1:'+source.address().port+'/'+encodeURIComponent(name);
 cloud.downloads.push({id:'theirs',kind:'torrent',source:null,label:'Night Ferry, season 2',library:'movies',state:'running',phase:'Downloading.',progress:35,bytes:35e7,total:1e9,files:[],items:[],mine:false,by:'Mira',manage:true,resume:true,created:now-60,updated:now});
 open.others.push({id:'hers',path:'music/x/Long Way Round.mp3',size:9e6,partSize:1e6,partCount:9,parts:[1,2,3,4],created:now-30,updated:now,key:null,held:'',quiet:2,by:'Ash',manage:true});
 const rows=all.map(one=>({id:one.id,displayName:one.name,origin:one.origin,domain:'127.0.0.1',role:'owner',rank:'owner',state:'active'}));
 const accounts=http.createServer((request,response)=>{
  const {pathname}=new URL(request.url,'http://x');let body={},status=200;
  if(pathname.endsWith('/password/login'))body={account:{id:1,username:'tester',displayName:'Tester',passwordRequired:false},session:{token:TOKEN,expiresAt:new Date(Date.now()+864e5).toISOString()}};
  else if(pathname==='/v2/accounts/instances')body={instances:rows};else if(pathname==='/v2/accounts/connections')body={connections:[]};else status=404;
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(body));
 });
 await new Promise(done=>accounts.listen(0,'127.0.0.1',done));
 process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN='http://127.0.0.1:'+accounts.address().port;
 require('../desktop/main.cjs');
 const list=()=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().includes('shell.html'));
 const frame=name=>list()?.webContents.mainFrame.framesInSubtree.find(one=>one.url.startsWith('easter-library:')&&one.url.includes(name));
 const until=async(what,check)=>{let seen;for(let i=0;i<160;i++){try{seen=await check();if(seen)return seen;}catch(error){seen=error.message;}await pause(100);}await shot('stuck');throw Error(what+' did not happen: '+seen);};
 const shell=code=>list().webContents.executeJavaScript(code,true),media=code=>frame('media.html').executeJavaScript(code,true),pad=code=>frame('library/index').executeJavaScript(code,true);
 const padOpen=()=>pad("document.getElementById('server-pin-ask').open&&document.querySelector('#server-pin-ask .pin-server').textContent");
 const enter=async pin=>pad(`(async()=>{const d=document.getElementById('server-pin-ask');for(const n of '${pin}')[...d.querySelectorAll('.pin-keypad button')].find(b=>b.getAttribute('aria-label')===n).click();d.querySelector('#pin-submit').click();})()`);
 shot=async name=>{if(!shots)return;fs.mkdirSync(shots,{recursive:true});await pause(400);fs.writeFileSync(path.join(shots,name+'.png'),(await list().webContents.capturePage()).toPNG());};
 const row=name=>media(`[...document.querySelectorAll('#downloads .dl')].find(one=>one.innerText.includes(${JSON.stringify(name)}))?.innerText.replace(/\\s+/g,' ')||''`);
 const press=(name,button)=>media(`(()=>{const one=[...document.querySelectorAll('#downloads .dl')].find(one=>one.innerText.includes(${JSON.stringify(name)}));[...one.querySelectorAll('button')].find(b=>!b.hidden&&b.textContent.includes(${JSON.stringify(button)})).click();})()`);
 const choose=(on,to)=>media(`(()=>{const a=document.getElementById('library-with'),b=document.getElementById('library-to');a.value=${JSON.stringify(on)};a.dispatchEvent(new Event('change',{bubbles:true}));b.value=${JSON.stringify(to)};b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const add=url=>media(`(()=>{document.getElementById('downloads-link').value=${JSON.stringify(url)};document.getElementById('downloads-form').requestSubmit();})()`);
 await until('the list',()=>list()&&!list().webContents.isLoading());list().setSize(1240,900);
 list().webContents.on('console-message',(...args)=>{const one=args[0]?.message??args[2];if(/error|refused/i.test(String(one)))console.log('page:',String(one).slice(0,300));});
 await shell("eServerSetup.login('tester','not a real password').then(()=>0)");
 await until('the rows',()=>shell("eServerSetup.state().then(s=>s.instances.rows.length===3)"));
 // With nothing kept yet, Downloads is there all the same.
 for(const one of all)one.asleep=true;await shell("document.getElementById('media-open').click()");
 await until('the empty page',()=>pad("!document.getElementById('empty').hidden&&!document.getElementById('libraries').hidden"));
 await pad("document.querySelector('#libraries [data-library=downloads]').click()");await until('Downloads with nothing kept',()=>media("!document.getElementById('downloads').hidden"));
 await pad("document.querySelector('#libraries [data-library=music]').click()");await until('the empty page again',()=>pad("!document.getElementById('empty').hidden&&document.getElementById('media').hidden"));
 for(const one of all)one.asleep=false;await pad("library.look()");
 await until('the media page',()=>frame('media.html')&&media("!!document.getElementById('library-to')?.options.length&&!!document.querySelector('[data-panel=downloads]').onclick"));
 await pad("document.querySelector('#libraries [data-library=downloads]').click()");
 await until('Downloads',()=>media("!document.getElementById('downloads').hidden"));
 assert.equal(await pad("document.querySelector('#libraries [aria-current]').textContent"),'Downloads');
 assert.deepEqual(await media("[...document.getElementById('library-to').options].map(o=>o.textContent)"),['Home','Cloud','Studio','Nowhere, keep it on this computer']);
 assert.equal(await media("document.getElementById('library-with').value"),'here');
 await until('Studio’s upload',async()=>/Uploading to Music, added by Ash, on Studio/.test(await row('Long Way Round')));
 console.log('ok what is on its way on an open server is here at once');

 // A link for Home: its PIN is asked now, then the file is fetched here and added there, whole.
 await choose('here',house.origin);await add(link('The Quiet Harbour.mp4'));
 await until('the pad',async()=>(await padOpen())==='Home');await enter('1234');
 await until('it on Home',()=>house.uploads.some(one=>one.key));const [there]=house.uploads;
 assert.ok(Buffer.concat(Object.keys(there.bytes).sort((a,b)=>a-b).map(n=>there.bytes[n])).equals(film));assert.match(there.path,/^movies\/[\da-f-]+\/The Quiet Harbour\.mp4$/);
 await until('its row',async()=>/In TV & Movies, ready to play · on this computer, for Home/.test(await row('The Quiet Harbour')));
 await pause(2500);
 await until('it in the library',()=>pad("library.docs().some(doc=>doc.media.objects.some(one=>one.path.includes('The Quiet Harbour')))"));
 assert.equal(await media("[...document.querySelectorAll('#downloads .dl')].filter(one=>one.innerText.includes('The Quiet Harbour')).length"),1,'one row for it, not another for its upload');
 console.log('ok this computer downloads, and the file lands whole on the chosen server');

 // Kept here alone; a page is not a file; a torrent is a server's work.
 await choose('here','');await add(link('Only Here.mp4'));await until('it kept',()=>fs.existsSync(path.join(kept,'Only Here.mp4')));
 await until('where it is',async()=>/Saved in Downloads on this computer/.test(await row('Only Here')));
 await add(link('page'));await until('why not',async()=>/That link opens a page, not a file/.test(await row('page')));
 await add('magnet:?xt=urn:btih:'+'a'.repeat(40));await until('the refusal',()=>media("document.getElementById('downloads-error').textContent.startsWith('A server downloads torrents')"));
 console.log('ok a file may stay here, and what cannot be downloaded says why');

 // Paused and carried on; the count is on the button above.
 await choose('here',open.origin);await add(link('Slow Boat.mp4'));await until('it running',async()=>/Downloading, on this computer, for Studio/.test(await row('Slow Boat')));
 await until('the count',async()=>Number(await pad("document.querySelector('#libraries [data-library=downloads]').dataset.count"))>=2);
 nativeTheme.themeSource='light';await shot('downloads-light');nativeTheme.themeSource='dark';await shot('downloads-dark');
 await press('Slow Boat','Pause');await until('it paused',async()=>/Paused, on this computer/.test(await row('Slow Boat')));slow=null;
 await press('Slow Boat','Continue');await until('asked again',()=>slow);slow();await until('it on Studio',()=>open.uploads.some(one=>one.key));
 // Another server's own: what is pressed here happens there, and a new one may be the server's work.
 await press('Long Way Round','Pause');await until('the order',()=>open.orders.includes('POST uploads hers pause'));await until('who paused it',async()=>/Paused by Tester/.test(await row('Long Way Round')));
 await choose('server',open.origin);await add('https://example.com/a.mp4');await until('the server’s own',async()=>/Downloading, on Studio/.test(await row('From the server')));assert.equal(open.downloads.length,1);
 // One's own file, from this computer to a server.
 await media("(()=>{const data=new DataTransfer();data.items.add(new File(['0123456789'],'Home Video Night.mp4',{type:'video/mp4',lastModified:9}));const input=document.getElementById('downloads-files');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await until('the file on Studio',()=>open.uploads.some(one=>one.key&&one.path.endsWith('Home Video Night.mp4')));assert.equal(open.uploads.at(-1).bytes[1].toString(),'0123456789');
 await until('its row',async()=>/In TV & Movies, on Studio/.test(await row('Home Video Night')));
 assert.equal(await media("document.getElementById('downloads-settings').disabled"),true);
 console.log('ok pausing, a server’s own work, and a file from here all go where they belong');
 await until('Slow Boat there',async()=>/In TV & Movies, ready to play/.test(await row('Slow Boat')));
 list().setSize(380,820);await pause(600);await shot('downloads-narrow');
 assert.ok(await media('document.documentElement.scrollWidth<=innerWidth'));assert.ok(await pad('document.documentElement.scrollWidth<=innerWidth'));
 console.log('ALL OK');app.exit(0);
})().catch(fail);
