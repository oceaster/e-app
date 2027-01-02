'use strict';
// THE APP'S OWN MEDIA AND MESSAGES, IN THE REAL APP, OVER THREE E-SERVERS (Owen, 2026-12-31).
//   xvfb-run -a -s "-screen 0 1280x1000x24" npm run test:library      (EASTER_SHOTS=dir keeps pictures)
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {app,BrowserWindow,dialog,nativeTheme}=require('electron');
const {TOKEN,household}=require('./library-servers.cjs');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'library-')),shots=process.env.EASTER_SHOTS;
app.setPath('appData',home);app.setPath('userData',path.join(home,'profile'));
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');app.commandLine.appendSwitch('mute-audio');
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const fail=async error=>{console.error(error);if(shots)await shot('failed').catch(()=>{});app.exit(1);};
process.on('unhandledRejection',fail);setTimeout(()=>fail('timed out'),170000);
dialog.showMessageBox=async()=>({response:1});dialog.showErrorBox=(title,message)=>fail(title+': '+message);
let shot=async()=>{};
(async()=>{
 const {home:house,cloud,open,all}=await household();
 const rows=all.map(one=>({id:one.id,displayName:one.name,origin:one.origin,domain:'127.0.0.1',role:'owner',rank:'owner',state:'active'}));
 let wakes=0;
 const accounts=http.createServer((request,response)=>{
  const {pathname}=new URL(request.url,'http://x');let body={},status=200;
  if(pathname.endsWith('/password/login'))body={account:{id:1,username:'tester',displayName:'Tester',passwordRequired:false},session:{token:TOKEN,expiresAt:new Date(Date.now()+864e5).toISOString()}};
  else if(pathname==='/v2/accounts/instances')body={instances:rows};
  else if(pathname.endsWith('/wake')){for(const one of all)if(pathname.includes('/'+one.id+'/')&&++wakes>1)one.asleep=false;body={state:wakes>1?'ready':'starting'};}
  else if(pathname==='/v2/accounts/connections')body={connections:[]};else status=404;
  response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(body));
 });
 await new Promise(done=>accounts.listen(0,'127.0.0.1',done));
 process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN='http://127.0.0.1:'+accounts.address().port;
 require('../desktop/main.cjs');
 const list=()=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().includes('shell.html'));
 const frame=name=>list()?.webContents.mainFrame.framesInSubtree.find(one=>one.url.startsWith('easter-library:')&&one.url.includes(name));
 const until=async(what,check)=>{let seen;for(let i=0;i<120;i++){try{seen=await check();if(seen)return seen;}catch(error){seen=error.message;}await pause(100);}await shot('stuck');throw Error(what+' did not happen: '+seen);};
 const shell=code=>list().webContents.executeJavaScript(code,true);
 const within=(name,code)=>frame(name).executeJavaScript(code,true);
 const pad=code=>within('library/index',code);
 const enter=async pin=>pad(`(async()=>{const d=document.getElementById('server-pin-ask');for(const n of '${pin}')[...d.querySelectorAll('.pin-keypad button')].find(b=>b.getAttribute('aria-label')===n).click();d.querySelector('#pin-submit').click();})()`);
 const padOpen=()=>pad("document.getElementById('server-pin-ask').open&&document.querySelector('#server-pin-ask .pin-server').textContent");
 shot=async name=>{if(!shots)return;fs.mkdirSync(shots,{recursive:true});await pause(500);fs.writeFileSync(path.join(shots,name+'.png'),(await list().webContents.capturePage()).toPNG());};
 await until('the list',()=>list()&&!list().webContents.isLoading());
 list().setSize(1240,900);
 list().webContents.on('console-message',(...args)=>{const one=args[0]?.message??args[2];if(/error|refused/i.test(String(one)))console.log('page:',String(one).slice(0,300));});
 await shell("eServerSetup.login('tester','not a real password').then(()=>0)");
 await until('the rows',()=>shell("eServerSetup.state().then(s=>s.instances.rows.length===3)"));
 await shell("document.getElementById('media-open').click()");
 await until('the media page',()=>frame('media.html'));
 // Only the server without a PIN has answered: the others wait to be connected.
 await until('the open server’s song',()=>within('media.html',"document.querySelector('[data-library=music]').click(),document.body.innerText.includes('Open Door')"));
 assert.equal(await within('media.html',"document.body.innerText.includes('Harbour Lights')"),false);
 assert.equal(await within('media.html',"document.querySelector('[data-library=photos]').offsetParent"),null);
 console.log('ok a server without a PIN is here at once, and the others are not');

 // Choosing a server above asks for its PIN; a wrong one is refused in place.
 await pad(`document.querySelector('#sources-open').click()`);await shot('servers');await pad(`document.querySelector('[data-server="${house.origin}"]').click()`);
 await until('the pad',async()=>(await padOpen())==='Home');await shot('pad');
 await enter('0000');await until('the refusal',()=>pad("document.querySelector('#pin-feedback').textContent.includes('Wrong PIN')"));
 await enter('1234');await until('Home’s song',()=>within('media.html',"document.body.innerText.includes('Harbour Lights')"));
 await pad(`document.querySelector('#sources-open').click()`);await pad(`document.querySelector('[data-server="${cloud.origin}"]').click()`);await until('the second pad',async()=>(await padOpen())==='Cloud');
 await enter('9999');await until('Cloud’s song',()=>within('media.html',"document.body.innerText.includes('Paper Boats')"));
 assert.equal(await within('media.html',"document.body.innerText.includes('Secret holiday')"),false);
 await shot('music');
 await within('media.html',"document.querySelector('[data-library=movies]').click()");
 await until('one show of two servers',()=>within('media.html',"document.body.innerText.includes('The Quiet Coast')&&document.body.innerText.includes('Night Ferry')"));
 await shot('movies');
 console.log('ok three servers are one library, without their pictures');

 // Messages: a person met on two servers is one conversation, and a message goes back where it belongs.
 await shell("document.getElementById('messages-open').click()");
 await until('the conversations',()=>within('messages.html',"document.querySelectorAll('[data-testid^=ui-people-row-]').length===4"));
 const names=await within('messages.html',"[...document.querySelectorAll('[data-testid^=ui-people-open-]')].map(b=>b.textContent)");
 assert.equal(names.filter(name=>name.includes('Mira')).length,1);assert.ok(names.some(name=>name.includes('Studio')));
 await within('messages.html',"document.querySelector('[data-testid=\"ui-people-open-person:2\"]').click()");
 await until('both halves',()=>within('messages.html',"document.body.innerText.includes('Hello from Home')&&document.body.innerText.includes('Hello from Cloud')"));
 await within('messages.html',"(async()=>{const box=document.querySelector('[data-testid=ui-people-composer] textarea');box.focus();document.execCommand('insertText',false,'On my way');await new Promise(r=>setTimeout(r,200));box.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,bubbles:true,cancelable:true}));})()");
 await until('the message on Cloud',()=>cloud.sent.some(one=>one.body==='On my way'&&one.thread==='dm:1:2'));
 assert.equal(house.sent.some(one=>one.body),false);
 await until('the message on screen',()=>within('messages.html',"document.body.innerText.includes('On my way')"));await shot('messages');
 console.log('ok conversations are merged by person, and a reply goes to the server of the last message');

 // One server's own chat: its owner chooses how long messages stay, there alone, and keeps a picture.
 await within('messages.html',"fetch('/v1/browser/messages/file?name=boat.png&thread='+encodeURIComponent('chat:"+cloud.origin+"'),{method:'POST',body:new Blob(['x'],{type:'image/png'})}).then(()=>0)");
 await within('messages.html',"[...document.querySelectorAll('[data-testid^=ui-people-open-]')].find(b=>b.textContent.includes('Cloud')).click()");
 await until('Save on the picture',()=>within('messages.html',"!!document.querySelector('[data-testid^=ui-people-save-]')"));
 await within('messages.html',"document.querySelector('[data-testid^=ui-people-save-]').click()");
 await until('Saved',()=>within('messages.html',"document.querySelector('[data-testid^=ui-people-save-]').dataset.saved==='true'"));
 await within('messages.html',"document.querySelector('.app-messages-chat header button:last-child').click()");
 await until('the setting',()=>within('messages.html',"document.querySelector('[data-testid=ui-people-expiry] select')?.disabled===false"));
 await within('messages.html',"(()=>{const s=document.querySelector('[data-testid=ui-people-expiry] select');s.value='1w';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await until('its question',()=>within('messages.html',"!!document.querySelector('[data-testid=ui-people-expiry-confirm]')"));await shot('expiry');
 await within('messages.html',"document.querySelector('[data-testid=ui-people-expiry-confirm]').click()");
 await until('Cloud’s setting',()=>cloud.expiry==='1w');assert.equal(house.expiry,'3m');
 await until('it on the page',()=>within('messages.html',"document.querySelector('[data-testid=ui-people-expiry] select').value==='1w'"));await shot('details');
 // Every word is readable in both themes, whichever the device asks for (Owen, 2026-12-31).
 const faint=()=>within('messages.html',`(()=>{
  const paint=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const rgb=color=>{paint.clearRect(0,0,1,1);paint.fillStyle='#000';paint.fillStyle=color;paint.fillRect(0,0,1,1);const [r,g,b,a]=paint.getImageData(0,0,1,1).data;return {r,g,b,a};};
  const light=({r,g,b})=>{const [x,y,z]=[r,g,b].map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*x+.7152*y+.0722*z;};
  const under=el=>{for(;el;el=el.parentElement){const c=rgb(getComputedStyle(el).backgroundColor);if(c.a>250)return c;}return rgb(getComputedStyle(document.body).backgroundColor);};
  return [...document.querySelectorAll('.app-messages *')].filter(el=>el.offsetParent&&!el.closest('[aria-disabled=true],:disabled')&&[...el.childNodes].some(n=>n.nodeType===3&&n.data.trim())).map(el=>{const a=light(rgb(getComputedStyle(el).color)),b=light(under(el));return [el.textContent.trim().slice(0,30),Math.round((Math.max(a,b)+.05)/(Math.min(a,b)+.05)*10)/10];}).filter(one=>one[1]<3);})()`);
 for(const theme of ['dark','light']){
  nativeTheme.themeSource=theme;await until(theme,()=>pad("document.documentElement.dataset.theme==='"+theme+"'"));await pause(400);
  assert.deepEqual(await faint(),[],'words too faint in '+theme);await shot('details-'+theme);
 }
 nativeTheme.themeSource='system';
 await within('messages.html',"document.querySelector('.app-messages-chat header button:last-child').click()");
 await within('messages.html',"document.querySelector('[data-testid=\"ui-people-open-person:2\"]').click()");
 console.log('ok a chat’s own setting and Save go to its server alone');

 // Locked again: Cloud plays without its PIN, as its owner allows; Home asks, and gives up on music.
 for(const one of all)one.lock();
 await shell("document.getElementById('media-open').click()");
 await pad("for(const one of library.live())library.forget(one)");
 const start=title=>within('media.html',`(()=>{document.querySelector('[data-library=music]').click();const row=[...document.querySelectorAll('#media-items button,#media-items [role=button],#media-items article')].find(one=>one.innerText.includes(${JSON.stringify(title)}));if(!row)throw Error('no '+${JSON.stringify(title)});row.click();return row.outerHTML.slice(0,200);})()`);
 await until('the song’s row',()=>within('media.html',"document.querySelector('[data-library=music]').click(),document.body.innerText.includes('Paper Boats')"));
 await start('Paper Boats');
 await until('Cloud’s song playing',()=>within('media.html',"[...document.querySelectorAll('audio')].some(a=>a.currentTime>0)"));
 assert.equal(Boolean(await padOpen()),false);
 await shot('music-playing');
 console.log('ok a server that allows it plays music without the PIN');
 await start('Harbour Lights');
 await until('the music pad',async()=>(await padOpen())==='Home');
 await until('the clock',()=>pad("/Skips in \\d+ seconds/.test(document.querySelector('.pin-skips')?.textContent)"));await shot('music-pad');
 await until('the pad going away',async()=>{for(let i=0;i<340&&await padOpen();i++)await pause(100);return !await padOpen();});
 await until('the next song',()=>within('media.html',"[...document.querySelectorAll('audio')].some(a=>a.src.includes('Paper')||a.src.includes('Open'))"));
 console.log('ok music does not wait for a PIN nobody enters');
 // A touch stops the clock.
 await start('Harbour Lights');await until('the pad again',async()=>(await padOpen())==='Home');
 await pad("document.querySelector('#server-pin-ask .pin-card').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
 await until('no clock',()=>pad("!document.querySelector('.pin-skips')"));
 await enter('1234');await until('Home’s song playing',()=>within('media.html',"[...document.querySelectorAll('audio')].some(a=>a.src.includes('Harbour')&&a.currentTime>0)"));
 await shell("document.getElementById('messages-open').click()");const island=()=>shell("(()=>{const one=document.getElementById('shell-music');return one.hidden?'':one.innerText;})()");
 await until('the island',async()=>(await island()).includes('Harbour Lights'));await shot('playing');
 // It is on every page of the app, clear of what is beside it, and it grows the player.
 for(const [name,press] of [['servers','servers-open'],['buy','instance-create']]){
  await shell(`document.getElementById('${press}').click()`);await pause(500);
  assert.ok((await island()).includes('Harbour Lights'),'the island on '+name);
  assert.ok(await shell("(()=>{const at=q=>document.querySelector(q).getBoundingClientRect(),i=at('#shell-music');return i.width>150&&i.left>=at('.wordmark').right&&i.right<=at('.site-header-tools').left;})()"),'it covers nothing on '+name);await shot('island-'+name);
 }
 await shell("document.querySelector('.sf-music-open').click()");await until('the cover',()=>shell("document.querySelector('.sf-player-length').textContent==='1:00'||document.querySelector('.sf-player-length').textContent.includes(':')"));await shot('island-open');
 await shell("document.querySelector('.sf-player-toggle').click()");await until('paused',()=>within('media.html',"[...document.querySelectorAll('audio')].every(a=>a.paused)"));
 await shell("document.querySelector('.sf-player-toggle').click()");await until('playing again',()=>within('media.html',"[...document.querySelectorAll('audio')].some(a=>!a.paused)"));
 await shell("document.querySelector('.sf-player-page').click()");await until('Media again',()=>shell("document.body.classList.contains('library-open')"));
 // A PIN wanted while another page is open comes over that page, and goes with its answer.
 await shell("document.getElementById('servers-open').click()");house.lock();await pad(`library.forget('${house.origin}')`);
 void pad(`library.ensure('${house.origin}',{chosen:true}).then(()=>0)`);
 await until('the pad over Servers',async()=>(await padOpen())==='Home'&&await shell("getComputedStyle(document.getElementById('library')).display==='block'"));
 await enter('1234');await until('Servers again',()=>shell("getComputedStyle(document.getElementById('library')).display==='none'"));
 console.log('ok a touch stops the clock, and the music plays on under Messages');

 // A film asks too, but waits: Cancel puts its player away, and the PIN plays it.
 house.lock();await pad(`library.forget('${house.origin}')`);
 await shell("document.getElementById('media-open').click()");
 const film=()=>within('media.html',"document.querySelector('[data-library=movies]').click();[...document.querySelectorAll('button')].find(b=>/^\\W*Play$/.test(b.textContent.trim())&&b.offsetParent).click()");
 await until('the film',()=>within('media.html',"document.querySelector('[data-library=movies]').click(),document.body.innerText.includes('The Quiet Coast')"));
 await film();await until('the film’s pad',async()=>(await padOpen())==='Home');
 assert.equal(await pad("Boolean(document.querySelector('.pin-skips'))"),false);
 await pad("document.querySelector('#server-pin-ask .pin-back').click()");
 await until('the player away',()=>within('media.html',"!document.querySelector('video')"));
 await film();await until('the film’s pad again',async()=>(await padOpen())==='Home');await enter('1234');
 await until('the film playing',()=>within('media.html',"[...document.querySelectorAll('video')].some(v=>v.currentTime>0)"));await shot('film');
 // Out of full screen it has the whole page: the list it would lie beside is not in the app.
 await within('media.html',"document.fullscreenElement&&document.exitFullscreen().then(()=>0)");await until('no full screen',()=>within('media.html','!document.fullscreenElement'));await pause(500);await shot('film-window');
 assert.deepEqual(await within('media.html',"(()=>{const {left,top,width,height}=document.querySelector('#media-viewer video').getBoundingClientRect();return [left,top,width===innerWidth,height===innerHeight];})()"),[0,0,true,true]);
 await until('its place kept on its server',()=>house.log.includes('PUT /api/media/now-playing'));
 await within('media.html',"document.getElementById('media-exit').click()");
 console.log('ok a film waits for the PIN, and Cancel puts it away');

 // Asleep: everything of it is still here and says so (Owen, 2026-12-31), without waking it.
 const chip=title=>within('media.html',`[...document.querySelectorAll('[data-key]')].find(c=>c.innerText.includes(${JSON.stringify(title)}))?.querySelector('.away')?.innerText||''`);
 cloud.asleep=true;open.asleep=true;wakes=0;await pad("library.look()");
 await within('media.html',"document.querySelector('[data-library=music]').click()");
 await until('Paper Boats asleep',async()=>(await chip('Paper Boats'))==='Server sleeping');await shot('asleep-music');
 await within('media.html',"document.querySelector('[data-library=movies]').click()");await pause(300);await shot('asleep-movies');
 await shell("document.getElementById('messages-open').click()");
 const rowOf=thread=>within('messages.html',`(()=>{const row=document.querySelector('[data-testid="ui-people-row-${thread}"]');return [row.dataset.away||'',row.querySelector('[data-testid^=ui-people-state-]').textContent];})()`);
 await until('Studio’s chat asleep',async()=>(await rowOf('chat:'+open.origin))[1]==='Server sleeping');
 // Mira is also on Home, which is awake: she can be reached.
 assert.equal((await rowOf('person:2'))[0],'');assert.equal(wakes,0,'looking wakes nothing');await shot('asleep-messages');
 // Chosen, it is woken: said once, turning, with what is kept here to read meanwhile.
 await within('messages.html',`document.querySelector('[data-testid="ui-people-open-chat:${open.origin}"]').click()`);
 await until('the chat’s wait',()=>within('messages.html',"document.querySelector('.app-messages-wait[data-busy]')?.textContent.startsWith('Waking Studio…')"));
 assert.deepEqual(await pad("[document.getElementById('notice').hidden,document.getElementById('notice').textContent]"),[false,'Waking Studio…']);
 assert.equal((await rowOf('chat:'+open.origin))[0],'busy');assert.ok(await within('messages.html',"document.body.innerText.includes('Mix is ready')"));await shot('waking-messages');
 await until('the chat, awake',async()=>(await rowOf('chat:'+open.origin))[0]===''&&await within('messages.html',"!document.querySelector('.app-messages-wait')"));
 await within('messages.html',"document.querySelector('[data-testid=\"ui-people-open-person:2\"]').click()");
 console.log('ok conversations of a sleeping server are listed, and choosing one wakes it');
 // The account's stand-in wakes only the server it was asked for.
 cloud.asleep=true;wakes=0;for(const one of all)one.lock();await pad("for(const one of library.servers())library.forget(one.server)");await pad("library.look()");
 await shell("document.getElementById('media-open').click()");
 await start('Paper Boats');
 const said=()=>shell("document.getElementById('shell-loading').hidden?'':document.getElementById('shell-loading').textContent");
 await until('the wait in words',async()=>(await said())==='Waking Cloud…');
 await until('its picture turning',async()=>(await chip('Paper Boats'))==='Waking…'&&await within('media.html',"!!document.querySelector('.away .turns')&&document.querySelector('.library-wait').textContent==='Waking Cloud…'"));await shot('waking-music');
 await until('the sleeping server woken',()=>!cloud.asleep);
 await until('its song playing',()=>within('media.html',"[...document.querySelectorAll('audio')].some(a=>a.src.includes('Paper')&&a.currentTime>0)"));
 // The words go with the wait, not a minute later (Owen, 2026-12-31).
 assert.equal(await said(),'');await until('nothing turning',()=>within('media.html',"!document.querySelector('.library-wait,.turns')"));
 console.log('ok a sleeping server is woken for something chosen');

 // Narrow, as a phone or a small window has it.
 for(const page of ['media','messages']){
  list().setSize(380,760);await shell(`document.getElementById('${page}-open').click()`);await pause(700);await shot(page+'-narrow');
  assert.ok(await shell("document.querySelector('.wordmark-mark').getBoundingClientRect().width>=20"),'the logo stays');
  assert.ok(await shell('document.documentElement.scrollWidth<=innerWidth'),'the bar fits');
  assert.ok(await within(page==='media'?'media.html':'messages.html','document.documentElement.scrollWidth<=innerWidth'),page+' fits');
  if(page==='messages')assert.ok(await within('messages.html',"document.body.innerText.includes('On my way')"),'what was written stays');
 }
 // Kept on this computer, and gone after signing out.
 const kept=()=>fs.readdirSync(path.join(home,'Easter Company','e-server-client'),{recursive:true}).filter(name=>name.startsWith('library'+path.sep));
 assert.ok(kept().length>3);
 console.log('ok it fits a narrow window and is kept on this computer');
 fs.rmSync(home,{recursive:true,force:true});app.exit(0);
})().catch(fail);
