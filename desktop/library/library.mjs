// MEDIA AND MESSAGES OF EVERY E-SERVER, in one page of the app (Owen, 2026-12-31). e-server's own two
// pages are framed here; what they ask is answered by core.mjs, which they reach as `parent.library`.
// This page draws what is around them: the servers, the PIN pad, and the music that plays on.
import {createLibrary} from './core.mjs';
const $=id=>document.getElementById(id);
const SKIP=30;

// ── the app around this page (desktop/shell.mjs) ──
let asked=0;const waiting=new Map();
function call(name,...args){
 return new Promise((done,fail)=>{const id=++asked;waiting.set(id,{done,fail});parent.postMessage({type:'library:ask',id,name,args},'*');});
}
window.addEventListener('message',event=>{
 if(event.source===$('media').contentWindow){if(event.data?.type==='shell:music-state')tellPlaying(event.data.music);return;}
 if(event.source!==parent)return;
 const data=event.data;
 if(data?.type==='library:reply'){const one=waiting.get(data.id);if(!one)return;waiting.delete(data.id);if(data.ok)one.done(data.value);else one.fail(Error(data.error||'It could not be done.'));}
 else if(data?.type==='library:show')show(data.page,data.theme);
 else if(data?.type==='library:behind')behind=data.on===true;
 else if(data?.type==='library:take')void takeUp(data.music);
 else if(data?.type==='library:music-command')command(data.control,data.at);
 else if(data?.type==='library:waking')wakes(data.server);
 else if(data?.type==='library:servers')void library.refresh();
 else if(data?.type==='library:back'&&!back())parent.postMessage({type:'library:page',page:'servers'},'*');
});

/** The phone's Back: what is open over the page goes first. False: nothing was. */
function back(){
 const pad=$('server-pin-ask');if(pad?.open){pad.querySelector('.pin-back').click();return true;}
 if(sourcesOpen()){openSources(false);return true;}
 const inside=$(current)?.contentDocument;if(!inside)return false;
 if(current==='messages')return $('messages').contentWindow.easterLibrary?.back?.()===true;
 const dialog=inside.querySelector('dialog[open]');if(dialog){dialog.close();return true;}
 const viewer=inside.getElementById('media-viewer');if(viewer&&!viewer.hidden){inside.getElementById('media-close').click();return true;}
 return false;
}
/** Whether a film or a song is playing: the app is in use, whatever window is in front. */
window.playingNow=on=>parent.postMessage({type:'library:playing',on},'*');

let noticeTimer;
/** What is being waited for, in the app's island. Anything said, or an empty notice, ends it. */
let waitingFor='';
function wait(words){if(words!==waitingFor)parent.postMessage({type:'library:wait',words:waitingFor=words},'*');}
function notice(words,ms=6000){wait('');$('notice').textContent=words;$('notice').hidden=!words;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{$('notice').hidden=true;},ms);}

// ── the PIN pad, which is e-server's own ──
$('pin-ask-template').innerHTML=await (await fetch('/pin.html')).text();
await new Promise((done,fail)=>{const script=document.createElement('script');script.src='/theme/assets/pin-entry.js';script.onload=done;script.onerror=fail;document.head.append(script);});
/** Ask for one server's PIN. Music does not wait for somebody who is not there: untouched for half a
 *  minute, the pad goes and the track is passed over. The first touch stops the clock. */
let behind=false;
async function askPin({name,timed,take}){
 // Behind an e-server's window nobody sees the pad: music passes over the track at once, a film comes to the front.
 if(behind||document.visibilityState==='hidden'){if(timed)return 'expired';parent.postMessage({type:'library:front'},'*');}
 const dialog=$('server-pin-ask');notice('');
 dialog.querySelector('.pin-server span').textContent=name;
 const clock=document.createElement('p');clock.className='pin-skips';
 let left=SKIP,timer=0,ended='cancelled';
 const touched=()=>{clearInterval(timer);clock.remove();};
 const kinds=['pointerdown','keydown','input'];
 if(timed){
  const say=()=>{clock.textContent='Skips in '+left+(left===1?' second':' seconds');};
  say();dialog.querySelector('.pin-card').before(clock);
  timer=setInterval(()=>{if(--left>0)return say();ended='expired';dialog.close();},1000);
  for(const kind of kinds)dialog.addEventListener(kind,touched,{once:true});
 }
 // The app shows this page while it asks, whatever page is open.
 parent.postMessage({type:'library:asking',on:true},'*');
 try{await window.easterAskPin('Server PIN',[{banner:'ENTER PIN',words:'Enter the PIN of this e-server.',take:async pin=>{await take(pin);ended='open';}}]);}finally{parent.postMessage({type:'library:asking',on:false},'*');}
 touched();for(const kind of kinds)dialog.removeEventListener(kind,touched);
 return ended;
}

const library=createLibrary({call,askPin,notice,here:/Android/.test(navigator.userAgent)?'this phone':'this computer'});
// Said for as long as it is so. Awake, its address follows by a moment; then ensure() has the last word.
let wakingNow='';
function wakes(server){
 const was=wakingNow;wakingNow=server||'';library.waking(wakingNow);
 if(wakingNow&&wakingNow!==was)notice('Waking '+library.nameOf(wakingNow)+'…',4000);
 if(wakingNow)wait('Waking '+library.nameOf(wakingNow)+'…');
 else if(was)wait(library.opening(was)?'Connecting to '+library.nameOf(was)+'…':'');
}
window.library=library;
/** A link in a conversation: something in these libraries opens here, anything else in the browser. */
window.follow=url=>{
 const item=new URLSearchParams(url.hash.slice(1)).get('item');
 if(url.pathname==='/media'&&item&&library.serverOf(item)){
  parent.postMessage({type:'library:page',page:'media'},'*');
  current='media';place();const frame=$('media').contentWindow;
  if(frame.location.pathname==='/media.html')frame.location.hash=url.hash;else $('media').src='/media.html?shell=1&route=media&nav=library&tok=library'+url.hash;
 }else void call('link',url.href).catch(()=>{});
};

// ── the servers ──
function when(at){
 const minutes=Math.round((Date.now()-at)/60000);
 return minutes<2?'updated just now':minutes<60?'updated '+minutes+' minutes ago':minutes<2880?'updated '+Math.max(1,Math.round(minutes/60))+(Math.round(minutes/60)<2?' hour ago':' hours ago'):'updated '+new Date(at).toLocaleDateString([],{month:'short',day:'numeric'});
}
function paintServers(){
 const list=library.servers();
 $('servers').hidden=!list.length;
 const live=list.filter(one=>one.live).length,held=document.activeElement?.dataset?.server;
 $('sources-open').children[1].textContent=live+' of '+list.length;$('sources-open').setAttribute('aria-label','Servers, '+live+' of '+list.length+' up to date');
 $('sources-list').replaceChildren(...list.map(one=>{
  const item=document.createElement('li'),button=document.createElement('button'),name=document.createElement('strong'),state=document.createElement('span');
  button.type='button';button.dataset.server=one.server;button.toggleAttribute('data-live',one.live);button.disabled=one.live;
  name.textContent=one.name;state.textContent=one.live?'up to date':one.away?.busy?one.away.words:one.asleep?'asleep':one.at?when(one.at):'not connected yet';
  button.title=one.live?one.name+' is up to date':'Update from '+one.name;button.setAttribute('aria-label',one.name+', '+state.textContent);
  button.append(name,state);button.onclick=()=>{openSources(false);void library.ensure(one.server,{full:true});};item.append(button);return item;
 }));
 if(held)$('sources-list').querySelector('[data-server="'+CSS.escape(held)+'"]:not(:disabled)')?.focus();
 $('empty').hidden=some(current)||!loaded;
 $('empty').textContent=!list.length?'You do not have an e-server yet.':library.docs().length?'No conversations are kept on this device yet. Choose a server under Servers above, and its conversations appear here.':'Nothing is kept on this device yet. Choose one under Servers above, or connect to it from Servers, and what is on it appears here.';
}
/** The servers are behind one button at the end of the row (Owen, 2026-12-31). A press anywhere else closes them,
 *  also in the pages below, which take the focus from this one. */
function openSources(on){$('sources-list').hidden=!on;$('sources-open').setAttribute('aria-expanded',String(on));}
const sourcesOpen=()=>!$('sources-list').hidden;
$('sources-open').onclick=()=>openSources(!sourcesOpen());
document.addEventListener('pointerdown',event=>{if(sourcesOpen()&&!$('sources').contains(event.target))openSources(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&sourcesOpen()){openSources(false);$('sources-open').focus();}});
window.addEventListener('blur',()=>openSources(false));
let loaded=false,current=null;
/** Whether there is something to show on this page. A computer without a keyring keeps no conversations. */
function some(page){return library.docs().some(doc=>page!=='messages'||doc.messages)||page==='media'&&fetching&&library.servers().length>0;}
/** Downloads was asked for: that page is there before anything is kept. */
let fetching=false;
library.on(what=>{paintServers();if(what==='content')place();});
library.ready=library.start().catch(()=>notice('Your e-servers could not be read. Try again in a moment.')).finally(()=>{loaded=true;paintServers();place();});
setInterval(()=>{paintServers();if(current&&document.visibilityState==='visible')void library.look();},60000);

// ── the two pages ──
const MEDIA='/media.html?shell=1&route=media&nav=library&tok=library#';
function place(){
 for(const page of ['media','messages']){
  const frame=$(page),here=current===page&&some(page);
  if(here&&!frame.src)frame.src=page==='media'?MEDIA+(fetching?'downloads':'movies'):'/library/messages.html';
  if(page==='media')$('libraries').hidden=current!==page||!library.servers().length;
  if(frame.hidden===here){frame.hidden=!here;if(here)frame.contentDocument?.dispatchEvent(new Event('easter:shown'));}
 }
}
function show(page,theme){
 if(theme){try{localStorage.setItem('easter.settings.theme',theme);}catch{/* The device's own. */}paintTheme(theme);}
 const first=current===null&&page;current=page;place();paintServers();
 if(page&&!first&&loaded)void library.refresh();
}
function paintTheme(preference){
 const mode=preference==='light'||preference==='dark'?preference:matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
 for(const root of [document.documentElement,$('messages').contentDocument?.documentElement]){if(!root)continue;root.setAttribute('data-easter-theme',mode);root.dataset.theme=mode;root.style.colorScheme=mode;}
 // The Harness's own colours, which Messages is made of, look for this mark on the page and its body.
 const inside=$('messages').contentDocument;for(const one of [inside?.documentElement,inside?.body])one?.toggleAttribute('data-ds-dark-theme',mode==='dark');
}
const preferred=()=>{try{return localStorage.getItem('easter.settings.theme')||'system';}catch{return 'system';}};
$('messages').addEventListener('load',()=>paintTheme(preferred()));
matchMedia('(prefers-color-scheme: light)').addEventListener('change',()=>paintTheme(preferred()));
paintTheme(preferred());

// Its two libraries are chosen up here; the page says which it is showing.
window.showing=(library,count='')=>{for(const button of $('libraries').children){if(button.dataset.library==='downloads')button.dataset.count=count;if(button.dataset.library===library)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}};
$('libraries').addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;
 fetching=button.dataset.library==='downloads';place();paintServers();if(!library.docs().length)window.showing(button.dataset.library);
 $('media').contentDocument?.querySelector(button.dataset.library==='downloads'?'[data-panel=downloads]':'#media-libraries [data-library='+button.dataset.library+']')?.click();});

// ── what plays: told to the app, whose island has it on every page (desktop/island.mjs) ──
const say=message=>parent.postMessage(message,'*');
const command=(control,at)=>$('media').contentWindow?.postMessage({type:'shell:music-command',navigationId:'library',token:'library',control,at},location.origin);
let told=null,cover={of:'',small:''};
function tellPlaying(music){
 const about=music?.about,art=about?.art?new URL(about.art,location.href).href:'';
 told=music&&{...music,about:about&&{...about,art}};
 if(art!==cover.of){cover={of:art,small:''};if(art)void small(art).then(data=>{if(cover.of===art){cover.small=data;send();}},()=>{});}
 send();
}
const send=()=>say({type:'library:music',music:told,cover:cover.small});
/** Its picture, small enough to hand to an e-server's window, which cannot ask this app for it. */
async function small(art){
 const image=await createImageBitmap(await (await fetch(art)).blob()),size=Math.min(1,200/Math.max(image.width,image.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*size));canvas.height=Math.max(1,Math.round(image.height*size));
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.8);
}
/** WHAT AN E-SERVER WAS PLAYING GOES ON HERE once its window is left (Owen, 2027-01-02): the same file, what
 *  follows it, and the place in it. */
let taking=0;
async function takeUp(music){
 const turn=++taking;
 await library.ready;
 // Its window was open just now, so it lets this page in without asking.
 await library.look();
 if(!library.serverOf(music.key))await library.gather(music.server);
 if(!library.serverOf(music.key)||turn!==taking)return;
 const frame=$('media');
 if(!frame.src){frame.src=MEDIA+(music.kind==='music'?'music':'movies');}
 for(let i=0;i<150&&turn===taking;i++){
  // The page listens once it has drawn its list.
  if(frame.contentDocument?.querySelector('#media-items > *,#media-empty:not([hidden])')&&frame.contentDocument.readyState==='complete'){command('take',music);return;}
  await new Promise(done=>setTimeout(done,100));
 }
}

// SOMEBODY IS HERE: a server that was given its PIN stays open while its library is used, as it does
// in its own window. Nothing is said when nobody touches anything.
let spoke=0;
window.present=()=>{if(Date.now()-spoke<120000)return;spoke=Date.now();for(const server of library.live())void call('ask',server,'/auth/session',{method:'POST'}).catch(()=>{});};
for(const kind of ['pointerdown','keydown'])window.addEventListener(kind,window.present,true);
parent.postMessage({type:'library:ready'},'*');
