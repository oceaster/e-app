// e-server's Media page, over every server. Its files are played from the server that holds them, and
// that server's PIN comes first when it wants one.
import {library} from './page.mjs';
await library.ready;
const {ensure,serverOf,address}=library;
const own=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src'),play=HTMLMediaElement.prototype.play;
const pathOf=url=>url.pathname+url.search;
/** The players that wait for their server, or came from one: {server, path, music, state, want}. */
const held=new WeakMap();
const isMusic=key=>/\/media\/music\//.test(key);
let passed=0;

// WHAT CAN PLAY AT ONCE (Owen, 2026-12-31): the whole library is here, and what is on a server that sleeps or is
// locked says so on its picture. Chosen all the same, it turns there until its server answers.
const ICONS={asleep:'<path d="M12.500 9.800A5.300 5.300 0 0 1 6.200 3.500a5.300 5.300 0 1 0 6.300 6.300z"/>',pin:'<path d="M4 7.500h8v5.500H4zM5.700 7.500V5.300a2.300 2.300 0 0 1 4.600 0v2.200"/>',other:'<path d="M3 3l10 10M5 11a4 4 0 0 1 0-6M11 5a4 4 0 0 1 .6 5"/>'};
const wanted=new Map();let pressed='',drawing=0;
document.addEventListener('click',event=>{pressed=event.target.closest?.('[data-key],[data-lead]')?.dataset?.key||event.target.closest?.('[data-lead]')?.dataset.lead||'';},true);
function mark(){
 drawing=0;
 // Every picture is measured before any is changed. In turn, each measure laid the whole page out again: seconds, on a phone.
 const due=[];
 for(const card of document.querySelectorAll('[data-key],[data-lead]')){
  const art=card.querySelector('.media-art');if(!art)continue;
  const key=card.dataset.key||card.dataset.lead,busy=wanted.has(key),off=library.awayOf(key),held=art.querySelector(':scope>.away');
  const now=busy?'busy':off?off.kind:'';
  if((card.dataset.away||'')===now&&(!off||held?.lastChild.textContent===off.words))continue;
  due.push({card,art,off,held,now,small:art.offsetWidth<90});
 }
 for(const {card,art,off,held,now,small} of due){
  held?.remove();
  if(!off){delete card.dataset.away;continue;}
  card.dataset.away=now;
  const chip=document.createElement('i'),icon=document.createElementNS('http://www.w3.org/2000/svg','svg'),words=document.createElement('b');
  chip.className=small?'away small':'away';if(!off.busy)chip.title=off.words;icon.setAttribute('viewBox','0 0 16 16');words.textContent=off.words;
  if(!off.busy)icon.innerHTML=ICONS[off.kind]||ICONS.other;else icon.setAttribute('class','turns');
  if(off.busy)icon.innerHTML='<circle cx="8" cy="8" r="5.500"/>';
  chip.append(icon,words);art.append(chip);
 }
 const viewer=document.getElementById('media-viewer'),on=[...wanted.values()].find(Boolean);
 let cover=viewer.querySelector('.library-wait');
 if(!on){cover?.remove();return;}
 if(!cover){cover=document.createElement('p');cover.className='library-wait';cover.setAttribute('role','status');cover.innerHTML='<i></i><span></span>';(viewer.dataset.kind==='audio'&&viewer.querySelector('.now-art')||viewer).append(cover);}
 const off=library.awayOf(on.key);cover.lastChild.textContent=(off?.words==='Waking…'?'Waking ':'Connecting to ')+library.nameOf(on.server)+'…';
}
const remark=()=>{drawing||=requestAnimationFrame(mark);};
library.on(remark);

function begin(el,one,{chosen}){
 one.state='asking';
 // The wait is shown only where there is one: a server that is here answers at once.
 const waits=chosen&&library.awayOf(one.key)?[...new Set([one.key,pressed||one.key])]:[];
 for(const key of waits)wanted.set(key,one);remark();
 void ensure(one.server,{chosen,timed:one.music}).then(ended=>{
  for(const key of waits)if(wanted.get(key)===one)wanted.delete(key);remark();
  if(held.get(el)!==one)return;  // something else was put in this player meanwhile
  if(ended==='open'){
   one.state='open';passed=0;own.set.call(el,address(one.server,one.path));
   if(one.from)el.addEventListener('loadedmetadata',()=>{el.currentTime=one.from;one.from=0;},{once:true});
   if(one.want)play.call(el).then(one.want.done,one.want.fail);
   one.want=null;return;
  }
  one.state='closed';
  one.want?.fail(new DOMException('The PIN was not given.','AbortError'));one.want=null;
  if(!el.isConnected)return;
  if(one.music){
   // Passed over, unless the person said no: then it stays where it is, and Play asks again.
   if(ended!=='cancelled'&&library.musicLeft()&&++passed<200)setTimeout(()=>{if(held.get(el)===one)el.dispatchEvent(new Event('ended'));},passed>1?20:0);
   else passed=0;
  }else document.getElementById('media-exit').click();
 });
}
function put(el,value){
 const url=new URL(value,location.href),key=url.searchParams.get('key');
 if(!/^\/api\/media\/(?:download-stream|audio)$/.test(url.pathname)||!key){held.delete(el);return own.set.call(el,value);}
 const server=serverOf(key),one={server,key,path:pathOf(url),music:isMusic(key),state:'',want:null,from:0,tried:false};
 held.set(el,one);
 // A track that follows by itself is nobody's choice: it wakes no server, and asks a refused one nothing.
 begin(el,one,{chosen:navigator.userActivation?.isActive!==false});
}
Object.defineProperty(HTMLMediaElement.prototype,'src',{configurable:true,enumerable:true,
 get(){const one=held.get(this);return one&&one.state!=='open'?new URL(one.path,location.href).href:own.get.call(this);},
 set(value){put(this,value);}});
HTMLMediaElement.prototype.play=function(){
 const one=held.get(this);
 if(!one||one.state==='open')return play.call(this);
 return new Promise((done,fail)=>{one.want?.fail(new DOMException('Asked again.','AbortError'));one.want={done,fail};if(one.state==='closed')begin(this,one,{chosen:true});});
};
const pause=HTMLMediaElement.prototype.pause;
HTMLMediaElement.prototype.pause=function(){const one=held.get(this);if(one?.want){one.want.fail(new DOMException('Paused.','AbortError'));one.want=null;}return pause.call(this);};
// A server locks itself after a while. The file is asked for once more, with the PIN again if it wants it.
window.addEventListener('error',event=>{
 const el=event.target,one=el instanceof HTMLMediaElement&&held.get(el);
 if(!one||one.state!=='open'||one.tried)return;
 one.tried=true;event.stopImmediatePropagation();
 one.from=el.currentTime||0;one.want={done(){},fail(){}};library.forget(one.server);begin(el,one,{chosen:true});
},true);
window.addEventListener('playing',event=>{const one=held.get(event.target);if(one)setTimeout(()=>{one.tried=false;},10000);},true);
for(const kind of ['playing','pause','ended','emptied'])window.addEventListener(kind,()=>parent.playingNow([...document.querySelectorAll('audio,video')].some(one=>!one.paused&&!one.ended)),true);
// Subtitles come from the same server as their film.
const track=Object.getOwnPropertyDescriptor(HTMLTrackElement.prototype,'src');
const routed=value=>{const url=new URL(value,location.href),server=/^\/api\/media\/subtitles\//.test(url.pathname)&&serverOf(url.searchParams.get('key')||'');return server?address(server,pathOf(url)):value;};
Object.defineProperty(HTMLTrackElement.prototype,'src',{configurable:true,enumerable:true,get:track.get,set(value){track.set.call(this,routed(value));}});

// A file is saved in its own server. A shared link names that server too (library.linked).
const save=document.getElementById('media-download');
save.setAttribute('aria-disabled','true');save.title='Open the e-server it is on to download it.';
save.addEventListener('click',event=>event.preventDefault());
if(navigator.clipboard){const write=navigator.clipboard.writeText.bind(navigator.clipboard);navigator.clipboard.writeText=text=>write(library.linked(text));}
// DOWNLOADS & UPLOADS of every server, and of this device (Owen, 2027-01-02). The page is e-server's. What it
// lacks is which device fetches a link, and where the file goes: both are chosen under its box.
const form=document.getElementById('downloads-form'),remembered=JSON.parse(localStorage.getItem('library.downloads')||'{}');
const ways=document.createElement('div');ways.className='library-ways';
ways.innerHTML='<label>Download on <select id="library-with"></select></label><label>Then add to <select id="library-to"></select></label>';
form.after(ways);
document.querySelector('#downloads .downloads-head p').textContent='Everything on its way to your servers, and to '+library.here+'.';
const withOf=ways.querySelector('#library-with'),toOf=ways.querySelector('#library-to'),option=(value,text)=>new Option(text,value);
const capital=text=>text[0].toUpperCase()+text.slice(1);
function paintWays(){
 const servers=library.servers(),shape=JSON.stringify([servers.map(one=>[one.server,one.name]),library.canDownload]);
 if(ways.dataset.shape===shape)return;ways.dataset.shape=shape;
 withOf.replaceChildren(option('here',capital(library.here)),option('server','The server'));withOf.options[0].disabled=!library.canDownload;
 toOf.replaceChildren(...servers.map(one=>option(one.server,one.name)),option('','Nowhere, keep it on '+library.here));
 withOf.value=remembered.with==='server'||!library.canDownload?'server':'here';
 toOf.value=servers.some(one=>one.server===remembered.to)||remembered.to===''?remembered.to:servers[0]?.server??'';
 chooseWays();
}
function chooseWays(){
 // Only this device can keep a file to itself.
 toOf.options[toOf.options.length-1].disabled=withOf.value==='server';
 if(withOf.value==='server'&&!toOf.value&&toOf.options.length>1)toOf.selectedIndex=0;
 library.way={here:withOf.value==='here',to:toOf.value};
}
ways.onchange=()=>{chooseWays();Object.assign(remembered,{with:withOf.value,to:toOf.value});localStorage.setItem('library.downloads',JSON.stringify(remembered));};
await library.ready;paintWays();library.on(paintWays);
const settings=document.getElementById('downloads-settings');settings.disabled=true;settings.title='Each server has its own. Open the server to change them.';
// Parts of a file go the same way as everything else the page asks, which is by fetch.
window.XMLHttpRequest=class{
 upload={};status=0;responseText='';type='';
 open(method,url){this.method=method;this.url=url;}
 setRequestHeader(name,value){this.type=value;}
 abort(){this.gone=true;this.onabort?.();}
 async send(body){
  try{
   const answer=await fetch(this.url,{method:this.method,body,headers:{'content-type':this.type}}),text=await answer.text();
   if(this.gone)return;this.status=answer.status;this.responseText=text;this.upload.onprogress?.({loaded:body.size});this.onload?.();
  }catch{if(!this.gone)this.onerror?.();}
 }
};
await import('/media/assets/media.mjs');
new MutationObserver(remark).observe(document.querySelector('.media-app'),{subtree:true,childList:true});remark();
const list=document.querySelector('[data-panel=downloads]');
const shown=()=>parent.showing(list.hasAttribute('aria-current')?'downloads':document.querySelector('#media-libraries [data-library][aria-current]')?.dataset.library||new URLSearchParams(location.hash.slice(1)).get('library')||location.hash.slice(1),list.dataset.count||'');
new MutationObserver(shown).observe(document.getElementById('media-libraries'),{subtree:true,attributes:true,attributeFilter:['aria-current']});new MutationObserver(shown).observe(list,{attributes:true,attributeFilter:['aria-current','data-count']});shown();
library.on(what=>{if(what==='content')document.dispatchEvent(new Event('easter:library'));});
// A narrow page of e-server's opens on its list of libraries, which here is above it.
const app=document.querySelector('.media-app'),inside=()=>{if(app.dataset.workspaceView==='list')app.dataset.workspaceView='detail';};
new MutationObserver(inside).observe(app,{attributes:true,attributeFilter:['data-workspace-view']});inside();
