// THE APP'S OWN MEDIA AND MESSAGES (desktop/library): their page in a frame of its own origin, and the
// one way it reaches the app. It names an action and a server; the app around this window does the rest.
const ACTIONS=['servers','open','ask','gather','link','downloads'];
export function createLibraryFrame({root,bridge,island}){
 let asking=false,frame=null,taken=null,whose='',ready=false,shown=null,theme='',waking='',servers='';
 const origin=new URL(bridge.libraryPage||'https://none.invalid').origin;
 const tell=message=>{if(frame&&ready)frame.contentWindow.postMessage(message,origin==='null'?'*':origin);};
 window.addEventListener('message',async event=>{
  if(!frame||event.source!==frame.contentWindow)return;
  const data=event.data;
  if(data?.type==='library:ready'){ready=true;tell({type:'library:show',page:shown,theme});if(taken){tell({type:'library:take',music:taken});taken=null;}return;}
  if(data?.type==='library:page'){if(['media','messages','servers'].includes(data.page)&&data.page!==shown)void bridge.view(data.page);return;}
  if(data?.type==='library:music'){island?.music(data.music);bridge.libraryMusic?.(data.music&&{...data.music,about:data.music.about&&{...data.music.about,art:data.cover||''}});return;}
  // Something only a person can answer, while an e-server's window is in front.
  if(data?.type==='library:front'){void bridge.libraryFront?.();return;}
  if(data?.type==='library:wait'){island?.wait(data.words);return;}
  // A song that follows by itself may want a PIN while another page is open: the pad comes over it.
  if(data?.type==='library:asking'){asking=data.on===true;place();return;}
  if(data?.type==='library:playing'){bridge.libraryPlaying?.(data.on===true);return;}
  if(data?.type!=='library:ask')return;
  let answer;
  try{answer=ACTIONS.includes(data.name)?await bridge.library(data.name,...(data.args||[])):{ok:false,error:'Unknown action.'};}
  catch(error){answer={ok:false,error:String(error?.message||error)};}
  tell({type:'library:reply',id:data.id,ok:answer?.ok===true,value:answer?.value,error:answer?.error});
 });
 const bar=document.getElementById('app-bar');
 const seat=()=>{root.style.top=Math.round(bar.getBoundingClientRect().bottom)+'px';};
 new ResizeObserver(seat).observe(bar);
 const place=()=>{root.hidden=!shown&&!asking;document.body.classList.toggle('library-asking',asking);if(!root.hidden)seat();};
 function make(){
  if(frame)return;
  frame=document.createElement('iframe');frame.title='Media and Messages';frame.dataset.account=whose;
  frame.allow='autoplay; fullscreen; microphone; picture-in-picture; clipboard-write';frame.src=bridge.libraryPage;root.replaceChildren(frame);
 }
 const command=(control,at)=>{
  // What an e-server was playing when it was left goes on here (Owen, 2027-01-02).
  if(control==='take'){if(!at)return;if(ready){tell({type:'library:take',music:at});return;}taken=at;if(whose)make();return;}
  // On a phone the page does not know that an e-server's is in front of it.
  if(control==='behind'){tell({type:'library:behind',on:at===true});return;}
  tell({type:'library:music-command',control,at});
 };
 bridge.onLibraryCommand?.(command);
 island?.on((control,at)=>tell({type:'library:music-command',control,at}));
 return {
  /** @param page 'media', 'messages', or null while another page of the app is on screen. */
  show(page,state){
   // Signed out, or another account: everything the page holds goes with it.
   whose=state.accountReady?String(state.account?.id??state.account?.username??''):'';
   if(frame&&frame.dataset.account!==whose){taken=null;bridge.libraryMusic?.(null);frame.remove();frame=null;ready=asking=false;waking=servers='';island?.music(null);island?.wait('');}
   island?.page(page);if(taken&&whose)make();
   if(!page&&!frame){shown=null;place();return;}
   make();
   if(page!==shown||state.theme!==theme){shown=page;theme=state.theme||'';tell({type:'library:show',page,theme});}
   place();
   if((state.waking||'')!==waking){waking=state.waking||'';tell({type:'library:waking',server:waking});}
   const now=JSON.stringify([(state.instances?.rows||[]).map(row=>[row.origin,row.displayName]),(state.servers?.rows||[]).map(row=>row.origin)]);
   if(now!==servers){servers=now;tell({type:'library:servers'});}
  },
  /** The phone's Back button, while it is on screen. */
  back:()=>{if(!island?.back())tell({type:'library:back'});},
  /** An e-server's island steers it, or hands over what it played. */
  command,
 };
}
