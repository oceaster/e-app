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
 if(event.source===$('media').contentWindow){if(event.data?.type==='shell:music-state')paintPlaying(event.data.music);return;}
 if(event.source!==parent)return;
 const data=event.data;
 if(data?.type==='library:reply'){const one=waiting.get(data.id);if(!one)return;waiting.delete(data.id);if(data.ok)one.done(data.value);else one.fail(Error(data.error||'It could not be done.'));}
 else if(data?.type==='library:show')show(data.page,data.theme);
 else if(data?.type==='library:pause'){const heard=$('media').contentDocument;for(const one of heard?.querySelectorAll('audio,video')||[])one.pause();}
 else if(data?.type==='library:waking')wakes(data.server);
 else if(data?.type==='library:servers')void library.refresh();
 else if(data?.type==='library:back'&&!back())parent.postMessage({type:'library:page',page:'servers'},'*');
});

/** The phone's Back: what is open over the page goes first. False: nothing was. */
function back(){
 const pad=$('server-pin-ask');if(pad?.open){pad.querySelector('.pin-back').click();return true;}
 const inside=$(current)?.contentDocument;if(!inside)return false;
 if(current==='messages')return $('messages').contentWindow.easterLibrary?.back?.()===true;
 const dialog=inside.querySelector('dialog[open]');if(dialog){dialog.close();return true;}
 const viewer=inside.getElementById('media-viewer');if(viewer&&!viewer.hidden){inside.getElementById('media-close').click();return true;}
 return false;
}
/** Whether a film or a song is playing: the app is in use, whatever window is in front. */
window.playingNow=on=>parent.postMessage({type:'library:playing',on},'*');

let noticeTimer;
function notice(words,ms=6000){$('notice').textContent=words;$('notice').hidden=!words;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{$('notice').hidden=true;},ms);}

// ── the PIN pad, which is e-server's own ──
$('pin-ask-template').innerHTML=await (await fetch('/pin.html')).text();
await new Promise((done,fail)=>{const script=document.createElement('script');script.src='/theme/assets/pin-entry.js';script.onload=done;script.onerror=fail;document.head.append(script);});
/** Ask for one server's PIN. Music does not wait for somebody who is not there: untouched for half a
 *  minute, the pad goes and the track is passed over. The first touch stops the clock. */
async function askPin({name,timed,take}){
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
 await window.easterAskPin('Server PIN',[{banner:'ENTER PIN',words:'Enter the PIN of this e-server.',take:async pin=>{await take(pin);ended='open';}}]);
 touched();for(const kind of kinds)dialog.removeEventListener(kind,touched);
 return ended;
}

const library=createLibrary({call,askPin,notice});
// Said for as long as it is so. Awake, its address follows by a moment; then ensure() has the last word.
let wakingNow='';
function wakes(server){
 const was=wakingNow;wakingNow=server||'';
 if(wakingNow)notice('Waking '+library.nameOf(wakingNow)+'…',600000);
 else if(was)notice(library.opening(was)?'Connecting to '+library.nameOf(was)+'…':'',60000);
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
 $('servers').querySelector('ul').replaceChildren(...list.map(one=>{
  const item=document.createElement('li'),button=document.createElement('button'),name=document.createElement('strong'),state=document.createElement('span');
  button.type='button';button.dataset.server=one.server;button.toggleAttribute('data-live',one.live);button.disabled=one.live;
  name.textContent=one.name;state.textContent=one.live?'up to date':one.at?when(one.at):one.asleep?'asleep':'not connected yet';
  button.title=one.live?one.name+' is up to date':'Update from '+one.name;button.setAttribute('aria-label',one.name+', '+state.textContent);
  button.append(name,state);button.onclick=()=>void library.ensure(one.server,{full:true});item.append(button);return item;
 }));
 const bare=list.length&&!library.docs().length;
 $('empty').hidden=Boolean(library.docs().length)||!loaded;
 $('empty').textContent=bare?'Nothing is kept on this device yet. Choose an e-server above, or connect to it from Servers, and what is on it appears here.':'You do not have an e-server yet.';
}
let loaded=false,current=null;
library.on(what=>{paintServers();if(what==='content')place();});
library.ready=library.start().catch(()=>notice('Your e-servers could not be read. Try again in a moment.')).finally(()=>{loaded=true;paintServers();place();});
setInterval(paintServers,60000);

// ── the two pages ──
function place(){
 const some=library.docs().length>0;
 for(const page of ['media','messages']){
  const frame=$(page),here=current===page&&some;
  if(here&&!frame.src)frame.src=page==='media'?'/media.html?shell=1&route=media&nav=library&tok=library#movies':'/library/messages.html';
  if(page==='media')$('libraries').hidden=!here;
  if(frame.hidden===here){frame.hidden=!here;if(here)frame.contentDocument?.dispatchEvent(new Event('easter:shown'));}
 }
}
function show(page,theme){
 if(theme){try{localStorage.setItem('easter.settings.theme',theme);}catch{/* The device's own. */}paintTheme(theme);}
 const first=current===null&&page;current=page;place();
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
window.showing=library=>{for(const button of $('libraries').children)if(button.dataset.library===library)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');};
$('libraries').addEventListener('click',event=>{const button=event.target.closest('button');if(button)$('media').contentDocument?.querySelector('#media-libraries [data-library='+button.dataset.library+']')?.click();});

// ── what plays, while its own player is not on screen ──
const command=(control,at)=>$('media').contentWindow?.postMessage({type:'shell:music-command',navigationId:'library',token:'library',control,at},location.origin);
function paintPlaying(music){
 const bar=$('playing');bar.hidden=!music||music.expanded&&current==='media';
 if(!music)return;
 bar.toggleAttribute('data-paused',music.paused);
 bar.querySelector('[data-control=toggle]').setAttribute('aria-label',music.paused?'Play':'Pause');
 bar.querySelector('strong').textContent=music.about?.title||music.title;
 bar.querySelector('small').textContent=[music.about?.artist,music.about?.album].filter(Boolean).join(' · ');
 const art=bar.querySelector('img'),src=music.about?.art||'';
 if(art.getAttribute('src')!==src){art.hidden=!src;if(src)art.src=src;else art.removeAttribute('src');art.onerror=()=>{art.hidden=true;};}
}
$('playing').addEventListener('click',event=>{
 const button=event.target.closest('button');if(!button)return;
 if(button.id==='playing-open'){parent.postMessage({type:'library:page',page:'media'},'*');command('open');}
 else command(button.dataset.control);
});

// SOMEBODY IS HERE: a server that was given its PIN stays open while its library is used, as it does
// in its own window. Nothing is said when nobody touches anything.
let spoke=0;
window.present=()=>{if(Date.now()-spoke<120000)return;spoke=Date.now();for(const server of library.live())void call('ask',server,'/auth/session',{method:'POST'}).catch(()=>{});};
for(const kind of ['pointerdown','keydown'])window.addEventListener(kind,window.present,true);
parent.postMessage({type:'library:ready'},'*');
