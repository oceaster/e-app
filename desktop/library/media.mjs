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

function begin(el,one,{chosen}){
 one.state='asking';
 void ensure(one.server,{chosen,timed:one.music}).then(ended=>{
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
 const server=serverOf(key),one={server,path:pathOf(url),music:isMusic(key),state:'',want:null,from:0,tried:false};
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
await import('/media/assets/media.mjs');
const shown=()=>parent.showing(document.querySelector('#media-libraries [data-library][aria-current]')?.dataset.library||new URLSearchParams(location.hash.slice(1)).get('library')||location.hash.slice(1));
new MutationObserver(shown).observe(document.getElementById('media-libraries'),{subtree:true,attributes:true,attributeFilter:['aria-current']});shown();
library.on(what=>{if(what==='content')document.dispatchEvent(new Event('easter:library'));});
// A narrow page of e-server's opens on its list of libraries, which here is above it.
const app=document.querySelector('.media-app'),inside=()=>{if(app.dataset.workspaceView==='list')app.dataset.workspaceView='detail';};
new MutationObserver(inside).observe(app,{attributes:true,attributeFilter:['data-workspace-view']});inside();
