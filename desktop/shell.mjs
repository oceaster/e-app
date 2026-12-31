// THE CLIENT'S SIGN-IN SCREEN IS THE HOUSEHOLD'S ACCOUNT PAGE, NOT A LOOK-ALIKE.
//
// desktop/shell.html carries site/account/index.html's markup (body.account, main.account-main,
// #account-panel with its overline, heading, wait line, one alert region and #account-root) and
// desktop/vendor/launcher/account/account.css is the site's own sheet, copied byte for byte. So
// the panel, the Microsoft row, the provider rows, the direct form, the busy state and the footer
// are painted by the page's rules and this file adds no paint at all (see desktop/shell.css).
//
// This module is the adapter, and its differences from site/account/account.mjs are the client's
// own and live only here: the account seam is window.eServerSetup inside Electron rather than
// webAccount in a browser (desktop/preload.cjs), the page's Microsoft button starts the browser
// flow from the main process, a success navigates nowhere because the window stays and becomes the
// app, and the client owns steps the page has never had - the username/password finish, the server
// address, and the update phases with their installer.
//
// ONE COLLISION, and it is here and not in the copy: the page shows nothing interactive while a
// sign-in is in flight, and a LAN client must keep "Cancel sign-in" reachable, so that one row
// lives outside .account-body and stays on screen under the busy sentence (desktop/shell.css).
//
// THE TWO VIEWS THIS CLIENT ADDED (2026-11-03, Owen): after sign-in the person lands on the list
// of e-servers their Easter Company account holds - `view: 'servers'` - and the second view,
// `view: 'add'`, is where a new address is entered. Both are client steps, drawn by
// desktop/connections.css, and neither holds a secret: an address goes to the main process,
// which normalizes it, proves an e-server answers there and stores the row on the account. The
// PIN is never asked here - the server asks, after a row is chosen.
import {createRack,layoutIcon,marks} from './vendor/servers/rack.mjs';
import {createLibraryFrame} from './library-frame.mjs';
import {createCarousel} from './carousel.mjs';
import {createIsland} from './island.mjs';
import {createCoupon} from './vendor/servers/coupon.mjs';
import {createShop} from './vendor/servers/shop.mjs';
import {SIGN_IN_TITLE,SIGN_IN_WAIT,createSignInOptions} from './vendor/account-ui/signin-options.mjs';
const $=id=>document.getElementById(id),bridge=window.eServerSetup;

// THE BAR'S LEFT CONTROL IS HOME, AND HOME IS THIS SCREEN. Owen asked for it by name on 2026-12-07
// ("[e-app home btn]"): from a create page or a change-plan page,
// pressing it comes back to the list the person actually starts from — the same view every "Back"
// control in this document already returns to. Signed out there is no list to come back to, so it
// reloads the account screen instead: the document a person sees on boot.
function installHome(){
 const home=$('app-home');
 if(!home||home.dataset.wired)return;
 home.dataset.wired='1';
 home.addEventListener('click',(event)=>{
  // The site's wordmark is an anchor; in a window there is no #home to jump to.
  event.preventDefault();
  if(document.body.dataset.accountState==='signed-in'){void bridge.view('servers');return;}
  location.reload();
 });
}
let providersLoaded=false,shownError=null;
// An IPC rejection arrives wrapped - "Error invoking remote method 'company:login': Error: ..." -
// and that wrapper is Electron's plumbing, not a sentence for a player. The main process already
// names what happened ("Sign-in cancelled."), so the wrapper is unwrapped and nothing else is
// rewritten: the client shows the meaning it was given, never the transport.
// Electron's wrapper has two shapes and both are plumbing, not sentences: "Error invoking remote
// method 'x': Error: ..." and, when the rejection is itself an Error, a leading "Error: " in front
// of that. Strip a leading "Error: " first, then the wrapper, so the person reads the meaning the
// main process gave them and never "Error invoking remote method".
const sentence=value=>String(value??'').replace(/^Error:\s*/,'').replace(/^Error invoking remote method '[^']+':\s*(?:Error|TypeError|RangeError|SyntaxError|URIError|ReferenceError|EvalError)?:?\s*/,'');
// One alert region, the page's (#account-error, above the options): one <p> per line, blank lines
// dropped, exactly as site/account/account.mjs draws it.
function problem(value){
 const shown=(Array.isArray(value)?value:[value&&value.message!==undefined?value.message:String(value??'')]).map(line=>typeof line==='string'?sentence(line):line).filter(line=>typeof line==='string'&&line.trim());
 $('account-error').replaceChildren(...shown.map(line=>{const text=document.createElement('p');text.textContent=line;return text;}));
 $('account-error').hidden=!shown.length;
}
async function action(work){try{await work();}catch(error){problem(error);}finally{options.clearPassword();}}
// The options panel is the site's module, vendored untouched: the same rows, the same order, the
// same words. The client supplies only what a press means on this surface.
const options=createSignInOptions({onSubmit:(id,password)=>{options.clearPassword();return action(()=>bridge.login(id,password));},onMicrosoft:()=>action(()=>bridge.provider('microsoft')),onProvider:provider=>action(()=>bridge.provider(provider)),onProblem:lines=>problem(lines)});
$('account-root').append(options.node);
let current={};
const library=createLibraryFrame({root:$('library'),bridge,island:createIsland({root:$('island'),bar:$('app-bar'),view:page=>void bridge.view(page)})});
bridge.onLibrary?.(library);
const {drawAccountPill}=await import('./setup-account.mjs');
function render(state){
 current=state;
 $('payment').hidden=!state.paying;
 // THE ACCOUNT'S THEME, in the same publish that carries the account card and the e-server list.
 // desktop/theme-shell.js owns the rule (light/dark absolute, `system` resolved through the OS on
 // every ask, plus the live OS listener) and the two attributes every surface publishes; this line
 // is only the wiring, so a sign-in, a re-read or a save in e-server's settings panel repaints this
 // window in the frame that learns it instead of leaving the OS answer standing.
 if(state.theme)window.easterShellTheme?.paint(state.theme);
 // The bar's pill is drawn from the same publish that carries the card and the list, so a
 // sign-in or a sign-out moves the face in the frame that learns it.
 drawAccountPill(state);
 const ready=state.accountReady===true,finish=!!state.account&&!ready,busy=state.accountBusy===true;
 const workspace=ready&&state.phase==='setup'&&!busy;
 document.body.classList.toggle('server-workspace',workspace);
 $('bar-pages').hidden=!workspace;
 const here={create:'instance-create',media:'media-open',messages:'messages-open'}[state.view]||'servers-open';
 for(const page of $('bar-pages').children)if(page.id===here)page.setAttribute('aria-current','page');else page.removeAttribute('aria-current');
 $('shell-skip').href=workspace?'#client-servers':'#account-root';
 $('shell-skip').textContent=workspace?'Skip to e-servers':'Skip to account';
 // THE UPDATE IS A SCREEN OF ITS OWN (Owen, 2026-12-25: the window "hangs on an unpopulated sign
 // in screen"). Its heading and its sentence are the step's own, and `restarting` is a step too:
 // without them a download, or the relaunch after it, read as a sign-in page with nothing on it.
 const updating=['checking','downloading','verifying','restarting'].includes(state.phase);
 $('version').textContent=state.version;
 // The page's heading is the dialog's heading, written in one file (site/signin-options.mjs), so a
 // plain sign-in reads exactly what the site reads. Every other phase is the client's own.
 $('title').textContent=ready?state.title||'Your e-servers.':finish?'Make it yours.':updating?state.title||'Updating e-app':SIGN_IN_TITLE;
 // One sentence, one author: the main process publishes the step's own words and the view shows
 // them once. `#message` belongs to the client's other steps (finish, update); the e-server views
 // carry their sentence in the view itself, so a plain sign-in and a list do not say two things.
 $('message').textContent=finish?'Choose your username and password to finish your global account.':updating?state.message||'':'';
 // The page's busy state: the panel drops its overline, heading and body by itself (account.css)
 // and shows one sentence, the dialog's own wait line - the client adds no words to it.
 $('account-panel').dataset.busy=String(busy);
 // The wait line is never hidden, exactly as the page's own markup is not: at rest it is an empty
 // paragraph that still carries the sheet's 14px bottom margin, and a hidden one would make this
 // card 14px shorter than the site's for no reason a person could name. The second child is the
 // page's own spinning mark - `.wait-feedback-mark`, painted by the vendored
 // site/account-control.css - created for the length of the flow and removed after it, which is
 // what site/account/account.mjs's busyMark()/end() do on the site.
 $('account-busy-line').textContent=busy?SIGN_IN_WAIT:'';
 const mark=$('account-wait').querySelector('.wait-feedback-mark');
 if(busy&&!mark){const ring=document.createElement('span');ring.className='wait-feedback-mark';ring.setAttribute('aria-hidden','true');$('account-wait').prepend(ring);}
 else if(!busy&&mark)mark.remove();
 // The shared options are the sign-in face of this window; a client step or an update replaces them.
 $('account-root').hidden=ready||finish||updating;
 // The two client steps keep their own hidden flag - the wrapper exists only to give the page's
 // .company-signin form rules something to match, exactly as the site's panel nests them.
 $('account-finish').hidden=!finish||updating;
 const inLibrary=workspace&&['media','messages'].includes(state.view);
 document.body.classList.toggle('library-open',inLibrary);
 library.show(inLibrary?state.view:null,state);
 drawServers(state,workspace&&!inLibrary);
 $('retry').hidden=!(ready&&['offline','update-error'].includes(state.phase));$('installer').hidden=state.phase!=='update-error';
 $('cancel-signin').hidden=!busy;
 // A plain sign-in is the page, entire: every client row is absent from it.
 $('client-steps').hidden=!(ready||finish||updating);
 $('note').hidden=workspace||!(ready||finish)||busy;
 // AN UPDATE THAT IS WAITING SAYS SO. Without this line a downloaded, verified update was invisible:
 // the client installs it at the next start, and a window people keep open never restarts.
 const updateReady=$('update-ready');if(updateReady)updateReady.hidden=state.update!=='ready';
 // Set, not added: this runs on every state, and one press must ask once.
 const apply=$('apply-update');if(apply)apply.onclick=()=>{void bridge.applyUpdate?.().catch(()=>{});};
 options.lock(busy);
 for(const item of $('account-finish').elements)item.disabled=busy;
 if(finish&&state.account.username){$('username').value=state.account.username;$('username').readOnly=true;}else $('username').readOnly=false;
 $('progress').hidden=!updating;
 if(Number.isFinite(state.percent))$('progress').value=state.percent;else $('progress').removeAttribute('value');
 // A refusal arrives in the one alert region, and a refusal the main process withdrew is withdrawn
 // here too: only a change of the state's own sentence redraws, so a locally drawn refusal stands.
 const error=state.accountError||state.error||'';
 if(error!==shownError){shownError=error;problem(error);}
 $('account-notice').textContent=state.accountNotice||'';$('account-notice').hidden=!state.accountNotice;
 if(!ready&&!finish&&!providersLoaded&&!busy){providersLoaded=true;bridge.providers().then(answer=>options.setProviders(answer.providers||[])).catch(()=>{providersLoaded=false;options.providersUnreadable();});}
}
$('username').addEventListener('input',event=>{event.target.value=event.target.value.toLowerCase();});
$('account-finish').onsubmit=event=>{
 event.preventDefault();
 if($('new-password').value!==$('confirm-password').value){problem('Passwords must match.');return;}
 const password=$('new-password').value;$('new-password').value='';$('confirm-password').value='';
 void action(()=>bridge.finish($('username').value,password));
};
// ── the e-server list ─────────────────────────────────────────────────────────────────────
// Every row is a real button, and the remove control says WHICH server it removes: a list of
// places is read by a person and by a screen reader, and "Remove" alone is a control with no
// object. `data-origin` on the row is how focus follows an add back to the row it made.
let drawn=null, workspaceView=null, returnControl=null, returnUnit='';
const workspaceSections={servers:'servers',create:'create-instance-view',delete:'delete-instance-view','change-plan':'change-plan-view',nodes:'nodes-view'};
// A LIST THAT NEVER ANSWERS IS A BROKEN SCREEN, NOT A WAIT.
// Measured 2026-11-04, Owen's report: after signing out (or reopening the app) and signing back
// in, the e-server selector is bare 60-70% of the time — no rows, no Add button, no sentence, and
// nothing that ever repairs it — because the list's only state was `loading`: `drawServers` hides
// both the rows and the Add control in that state, and `#servers-error` is shown only for `error`.
// A single publish is all this view is ever promised, so one lost or one stuck read is a
// permanently blank screen. `loading` is therefore BOUNDED here — but THE BOUND IS A LAST RESORT,
// NOT A STOPWATCH ON A SLOW READ. Measured on Owen's own window (1.0.15, 2026-11-04): the list sat
// bare for 10-15 s and then showed "Try again" for ONE FRAME before the rows arrived, because an
// 8 s bound fired a moment before the real answer — worse than either outcome alone. The main
// process bounds the read itself (SERVER_LIST_WATCHDOG_MS, 15 s) and publishes a real error when it
// gives up, so this reader-side bound only has to catch a state that was never published at all:
// it sits ABOVE that watchdog, so a slow but real answer always wins and a lost one still ends in a
// sentence with a way through.
// Set when a wait took the focus off a control it was about to hide, so the settlement can hand it
// to something real: the first Connect row, Add, or Retry — never stolen from anywhere else.
let parkedFocus=false;
const LOADING_PATIENCE_MS=25000,SLOW_MS=5000;
const LOADING_FAILED='The account service did not answer.';
let loadingAt=0, loadingTimer=null;
// Nothing known and no answer yet. `idle` is a wait too: the question is about to be asked.
function waiting(list){return ['idle','loading'].includes(list.state)&&!list.rows?.length;}
function boundedList(raw){
 if(!waiting(raw)){loadingAt=0;return raw;}
 if(!loadingAt)loadingAt=Date.now();
 if(Date.now()-loadingAt<LOADING_PATIENCE_MS)return raw;
 return {...raw,state:'error',error:LOADING_FAILED};
}
function listOf(state){return state.instances||{state:'idle',rows:[],available:true};}
function watchLoading(){
 if(!waiting(listOf(current))){
  loadingAt=0;
  if(loadingTimer){clearTimeout(loadingTimer);loadingTimer=null;}
  return;
 }
 if(loadingTimer)return;
 // Redrawn twice without a publish: when the wait has become slow, and at its bound.
 const past=Date.now()-loadingAt;
 if(past>=LOADING_PATIENCE_MS)return;
 loadingTimer=setTimeout(()=>{
  loadingTimer=null;
  if(waiting(listOf(current)))drawServers(current,current.accountReady===true&&current.phase==='setup');
 },Math.max(50,(past<SLOW_MS?SLOW_MS:LOADING_PATIENCE_MS)-past+20));
}
/** "2 hours ago", for a list that could not be checked. */
function since(at){
 const minutes=Math.round((Date.now()-at)/60000);
 if(!at||minutes<2)return 'a moment ago';
 const [count,word]=minutes<60?[minutes,'minute']:minutes<2880?[Math.round(minutes/60),'hour']:[Math.round(minutes/1440),'day'];
 return count+' '+word+(count===1?'':'s')+' ago';
}
function hostOf(origin){try{return new URL(origin).host}catch{return String(origin||'')}}
// What changed, said once, politely: the rows are rebuilt on a list change and a screen reader
// has no way to notice that on its own.
// A TOAST (Owen, 2026-12-28): what just happened, floating for a few seconds, then gone. Longer
// sentences stay longer, and it waits while the pointer is on it. Problems are not toasts: they stay.
let toastTimer=0;
function say(sentence){
 const toast=$('servers-status');clearTimeout(toastTimer);
 if(!sentence){delete toast.dataset.shown;return;}
 toast.textContent=sentence;toast.dataset.shown='true';
 const leave=()=>{clearTimeout(toastTimer);toastTimer=setTimeout(()=>{delete toast.dataset.shown;},3500+sentence.length*40);};
 toast.onpointerenter=()=>clearTimeout(toastTimer);toast.onpointerleave=leave;leave();
}
function hostnameOf(origin){try{return new URL(origin).hostname.toLowerCase()}catch{return String(origin||'').toLowerCase()}}
function mergeRows(state){
 return (state.instances?.rows||[]).map(instance=>({instance,origin:instance.origin||''}));
}
function detail(parent,style,text){
 const node=document.createElement('span');node.className=style;node.textContent=text;parent.append(node);return node;
}
// An estimate, as on the sleeping screen (asleep-screen.js): most of the way in a usual wake, then
// it only creeps. The list is redrawn while it waits, so the start is remembered here.
let wakeOrigin='',wakeFrom=0,wakeTimer=null;
function wakingBar(parent,origin){
 if(wakeOrigin!==origin){wakeOrigin=origin;wakeFrom=Date.now();}
 const bar=document.createElement('progress');bar.max=100;bar.setAttribute('aria-label','Waking up');parent.append(bar);
 const step=()=>{const t=(Date.now()-wakeFrom)/25000;bar.value=t<1?85*t:85+13*(1-Math.exp(1-t));if(!bar.isConnected&&Date.now()-wakeFrom>1000)clearInterval(wakeTimer);};
 clearInterval(wakeTimer);wakeTimer=setInterval(step,250);step();
}
function instanceDay(value){
 if(!value)return '';
 const at=new Date(value);if(!Number.isFinite(at.getTime()))return '';
 try{return at.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});}catch{return '';}
}
/** The quiet sentence under a row: what the plan is doing, if anything. */
function planNameOf(key){
 const row=(current.plans?.rows||[]).find(plan=>plan.key===key);
 return row?row.name:(key?key.charAt(0).toUpperCase()+key.slice(1):'Plan');
}
function instanceTime(value){return new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});}
/** Off because nobody paid: from the second strike on, until the owner does. */
function unpaidOff(inst){return (inst?.payment?.strike||0)>=2;}
/** It cannot be opened: its plan is over, until its owner undoes the deletion, or nobody paid. */
function switchedOff(inst){return unpaidOff(inst)||!!inst?.deletion?.scheduledFor&&!inst.deletion.switchesOffAt&&inst.billing?.status==='none';}
/** A NEW SERVER'S FIRST START (Owen, 2026-12-29): how far it is and what is happening, in the service's own
 *  words. The bar moves between two answers and never goes back, also when the row is drawn again. */
const setups=new Map();
let setupTimer=null;
function setupBar(info,inst){
 const {percent,step,steps,hint}=inst.setup,line=detail(info,'server-meter server-setup','');
 detail(line,'server-meter-label',step?'Step '+step+' of '+steps:'Not finished');
 if(percent!==null){
  const held=setups.get(inst.id)||{shown:percent};held.target=Math.max(held.target||0,percent);setups.set(inst.id,held);
  held.label=detail(line,'server-meter-value','');
  held.bar=document.createElement('progress');held.bar.max=100;held.bar.setAttribute('aria-label','Setting up '+inst.displayName);line.append(held.bar);
  const move=()=>{
   let any=false;
   for(const one of setups.values()){
    one.shown+=(one.target-one.shown)*.12;one.bar.value=one.shown;one.label.textContent=Math.round(one.shown)+'%';any||=one.bar.isConnected;
   }
   if(!any)clearInterval(setupTimer);
  };
  clearInterval(setupTimer);move();setupTimer=setInterval(move,250);
 }
 detail(info,'server-billing',hint);
 if(percent!==null)detail(info,'server-billing','You can leave. It carries on without you.');
}
function billingLine(inst){
 if(!inst)return '';
 const {scheduledFor,switchesOffAt}=inst.deletion||{};
 if(switchesOffAt)return 'Switches off on '+instanceDay(switchesOffAt)+' and is deleted a day later.';
 if(inst.payment&&inst.payment.deletesAt){
  const {switchesOffAt:off,deletesAt}=inst.payment;
  const pay=inst.owned?'Update your payment method to keep it.':'Its owner can keep it by paying.';
  const gone='deleted for good on '+instanceDay(deletesAt)+' at '+instanceTime(deletesAt);
  return unpaidOff(inst)?'Switched off because a payment failed. Everything on it is '+gone+'. '+pay
   :'A payment failed. It switches off on '+instanceDay(off)+' at '+instanceTime(off)+' and is '+gone+'. '+pay;
 }
 if(scheduledFor)return 'Switched off. Everything on it is deleted for good on '+instanceDay(scheduledFor)+' at '+instanceTime(scheduledFor)+'.';
 if(inst.pendingPlan?.effectiveAt)return planNameOf(inst.pendingPlan.key)+' starts on '+instanceDay(inst.pendingPlan.effectiveAt);
 if(inst.billing?.cancelAtPeriodEnd&&inst.billing.currentPeriodEnd)return 'Plan ends on '+instanceDay(inst.billing.currentPeriodEnd);
 if(inst.billing?.status==='past_due')return 'Payment failed. Update your payment method to keep this e-server.';
 return '';
}
// A server may be opened from the saved list. Changing one needs the service's own word first.
function confirmed(){const list=listOf(current);return list.state!=='error'&&!list.saved;}
function autoJoins(origin){return !!origin&&!!current.autoJoin&&hostnameOf(origin)===hostnameOf(current.autoJoin);}
function rowNode(entry){
 const inst=entry.instance,label=inst.displayName,pending=inst.role==='pending';
 const item=document.createElement('li');item.className='server-row';item.dataset.origin=entry.origin;
 item.dataset.instance=inst.id;
 const info=document.createElement('div');info.className='server-info';
 if(pending)detail(info,'server-name',label);
 else{const top=make('div',null,'server-top');top.append(make('span',label,'server-name'),marks(make,inst));info.append(top);}
 if(!pending)detail(info,'server-origin',inst.domain||'No domain yet');
 const badges=detail(info,'server-badges','');
 if(pending)detail(badges,'server-role','Invitation pending');
 else{
  // One of our own internal servers says so instead of naming a plan.
  const tier=detail(badges,'server-role server-tier',inst.badge||inst.plan?.name||'Plan unavailable');
  if(inst.badge)tier.dataset.internal='true';
  if(!inst.owned)detail(badges,'server-role',inst.rank==='admin'?'Admin':'User');
 }
 detail(info,'server-owner','Owner · '+(inst.ownerName?inst.ownerName+(inst.owned?' (you)':''):inst.owned?'You':'Unavailable'));
 const actions=document.createElement('div');actions.className='server-actions';
 if(pending){
  for(const decision of ['accept','decline']){
   const button=document.createElement('button');button.type='button';
   button.textContent=decision==='accept'?'Accept':'Decline';
   button.onclick=()=>action(async()=>{
    for(const control of actions.children)control.disabled=true;
    try{
     const result=await bridge.invitation(inst.id,inst.inviteId,decision);
     if(!result?.ok)throw Error(result?.error||'The invitation could not be updated.');
     say((decision==='accept'?'Joined ':'Declined invitation to ')+label+'.');
    }finally{for(const control of actions.children)control.disabled=false;}
   });
   button.disabled=!confirmed();
   actions.append(button);
  }
  item.append(info,actions);return item;
 }
 if(inst.setup)setupBar(info,inst);
 const billing=inst.development?'':billingLine(inst);
 if(billing){const line=detail(info,'server-billing',billing);if(inst.deletion?.scheduledFor||inst.payment)line.dataset.going='';}
 // CONNECT IS THE CARD'S LAST ROW, full width under the other actions (Owen, 2026-12-28).
 const connect=document.createElement('button');connect.type='button';connect.className='server-connect';
 connect.setAttribute('aria-label','Connect to '+label);
 connect.textContent=(inst.setup?(inst.setup.stage==='failed'?'Not available':'Setting up…'):switchedOff(inst)?'Switched off':!entry.origin?'Address unavailable':current.waking===entry.origin?'Waking up…':'Connect');
 if(entry.origin&&current.waking===entry.origin){
  connect.setAttribute('aria-busy','true');connect.removeAttribute('aria-label');
  detail(info,'server-billing','Sorry for the wait. This e-server was asleep to save energy. It usually takes less than a minute.');
  wakingBar(detail(info,'server-meter',''),entry.origin);
 }
 if(entry.origin&&!inst.setup&&!switchedOff(inst)&&current.waking!==entry.origin)connect.onclick=()=>action(()=>bridge.connect(entry.origin));
 else{connect.disabled=true;connect.removeAttribute('aria-label');}
 if(inst.owned){
  const plan=document.createElement('button');plan.type='button';plan.className='server-plan';
  plan.textContent='Plan';plan.setAttribute('aria-label','Change plan for '+label);
  plan.onclick=()=>{startPlanChange(inst);};
  const card=document.createElement('button');card.type='button';card.className='server-card';
  card.textContent='Payment method';card.setAttribute('aria-label','Update payment method for '+label);
  card.onclick=()=>action(async()=>{
   const answer=await bridge.paymentMethod(inst.id);
   if(answer&&answer.ok===false)throw Error(answer.error);
   say(answer?.payment==='done'?'Your new card now pays for '+label+'.':'The card for '+label+' was not changed.');
  });
  const remove=document.createElement('button');remove.type='button';remove.className='server-delete';
  remove.textContent='Delete';remove.setAttribute('aria-label','Delete '+label);
  remove.onclick=()=>startDelete(inst);
  if(inst.deletion?.scheduledFor)remove.setAttribute('aria-label','Delete '+label+' now');
  const undo=document.createElement('button');undo.type='button';undo.className='server-undo';
  undo.textContent='Undo';undo.setAttribute('aria-label','Keep '+label);
  undo.onclick=()=>action(async()=>{
   const answer=await bridge.undoDeleteInstance(inst.id);
   if(answer&&answer.ok===false)throw Error(answer.error);
   say(!answer?.payment?label+' is staying. Nothing was charged.':answer.payment==='done'?label+' is paid for and is coming back. It can take a few minutes.':label+' was not paid for, so nothing changed.');
  });
  // THE NAME IS THE SERVER'S (Owen, 2026-12-22): its owner changes it in that server's
  // System > Settings, where every list and its PIN screen read it, not from this list.
  if(inst.deletion?.scheduledFor&&!inst.development)actions.append(undo,plan,card,remove);
  else if(!inst.development)actions.append(plan,card,remove);
 }else if(inst){
  const leave=document.createElement('button');leave.type='button';leave.className='server-leave';
  leave.textContent='Leave';leave.setAttribute('aria-label','Leave '+label);
  leave.onclick=()=>action(async()=>{
   const answer=await bridge.leaveInstance(inst.id);
   if(answer&&answer.ok)say('You left '+label+'.');
  });
  actions.append(leave);
 }
 for(const button of actions.children){button.disabled=!confirmed();if(button.disabled)button.title='Available once your list is up to date.';}
 if(inst.owned&&inst.deletion?.scheduledFor)for(const button of actions.children){
  // Delete stays: on a server already going, it deletes it now (Owen, 2026-12-24).
  const off=switchedOff(inst)?['server-plan','server-card']:['server-plan'];
  if(off.includes(button.className)){button.disabled=true;button.title='This e-server is going to be deleted. Choose Undo to keep it.';}
 }
 // Nothing on it can be changed before it exists. One that failed can be deleted.
 if(inst.setup)for(const button of actions.children)if(inst.setup.stage!=='failed'||button.className!=='server-delete'){
  button.disabled=true;button.title='Available once your e-server is ready.';
 }
 // AUTO JOIN: one server per account and device. The main process skips this list for it, once, on
 // a launch that signed in by itself.
 if(actions.childElementCount&&entry.origin&&!inst?.setup){
  const on=autoJoins(entry.origin);
  const auto=document.createElement('button');auto.type='button';auto.className='server-auto-join';
  auto.dataset.on=String(on);auto.textContent=on?'Disable':'Auto Join';
  auto.setAttribute('aria-label',on?'Disable auto join for '+label:'Auto Join '+label);
  if(on)auto.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/></svg>');
  auto.onclick=()=>action(async()=>{
   const answer=await bridge.setAutoJoin(on?'':entry.origin);
   if(answer&&answer.ok===false)throw Error(answer.error);
   say(on?'Auto join is off.':label+' will open automatically when the app starts.');
   rowOf(entry.origin)?.querySelector('.server-auto-join')?.focus();
  });
  actions.append(auto);
 }
 item.append(info);if(actions.childElementCount)item.append(actions);item.append(connect);
 return item;
}
// MY SERVERS, THE SAME AS ON THE WEBSITE (Owen, 2026-12-31): this app's own cards, or the website's rack for the
// detail, with a button that switches and remembers. The rack and the shop are the website's own files (vendor/servers).
function make(tag,content,style){const node=document.createElement(tag);if(content!=null)node.textContent=content;if(style)node.className=style;return node;}
function press(label,act,style){const node=make('button',label,style);node.type='button';node.addEventListener('click',act);return node;}
const rowOf=origin=>[...document.querySelectorAll('#server-list .server-row,#server-rack .unit')].find(row=>row.dataset.origin===origin);
let rackStop=new AbortController(),rackAccount='',cards=new Map(),rackResting=false;
const rack=createRack({el:make,button:press,setupBar,
 request:async(path,signal,body)=>{
  const [,id,what]=path.match(/\/instances\/([^/]+)\/(\w+)$/),server=decodeURIComponent(id);
  const answer=await (body?bridge.instanceZone(server,body.zone):bridge.instanceRead(server,what));
  if(!answer?.ok)throw Object.assign(Error(answer?.error||'This could not be loaded.'),{status:answer?.status||0});
  return answer.value;
 },
 host:{costs:document.documentElement.dataset.edition!=='play',openBill:url=>void bridge.openBill(url),
  // Its buttons are the card's own, taken from one that is not shown.
  enter:server=>cards.get(server.id).querySelector('.server-connect'),
  below:server=>{
   if(!server.origin||current.waking!==server.origin)return null;
   const root=make('div','Sorry for the wait. This e-server was asleep to save energy. It usually takes less than a minute.','warn');
   wakingBar(root,server.origin);return root;
  }}});
let layoutHere='';
const layoutOf=state=>{
 if(bridge.setLayout)return state.layout==='list'?'list':'grid';
 if(!layoutHere)try{layoutHere=localStorage.getItem('e-server-layout')==='list'?'list':'grid';}catch{layoutHere='grid';}
 return layoutHere;
};
$('layout-switch').onclick=()=>{
 const next=layoutOf(current)==='grid'?'list':'grid';
 if(bridge.setLayout)return void bridge.setLayout(next);
 layoutHere=next;try{localStorage.setItem('e-server-layout',next);}catch{/* Only for this visit. */}
 drawServers(current,!$('client-servers').hidden);
};
$('servers-refresh').onclick=()=>action(async()=>{
 const button=$('servers-refresh');if(button.getAttribute('aria-busy')==='true')return;
 button.setAttribute('aria-busy','true');rack.stale();drawn=null;
 try{await bridge.instances();}finally{button.removeAttribute('aria-busy');}
});
const carousel=createCarousel({list:$('server-list'),bar:$('carousel-bar'),said:$('carousel-said')});
function drawList(rows,layout){
 const list=layout==='list',shown=rows.filter(row=>row.instance.role!=='pending'),servers=shown.map(row=>row.instance);
 if(list){carousel.rest();$('server-list').replaceChildren(...rows.filter(row=>row.instance.role==='pending').map(rowNode));}
 else{
  carousel.show(rows.map(rowNode));
  // A new invitation comes to the middle, once: beside it, on a phone, nobody would know of it.
  const asked=rows.filter(row=>row.instance.role==='pending').map(row=>String(row.instance.inviteId));
  if(asked.length)try{
   const known=(localStorage.getItem('e-server-invitations')||'').split(' '),fresh=asked.findIndex(id=>!known.includes(id));
   if(fresh>=0){localStorage.setItem('e-server-invitations',asked.join(' '));carousel.centre(rows.filter(row=>row.instance.role==='pending')[fresh].instance.id);}
  }catch{/* It is still in the list. */}
  const opening=current.waking&&rows.find(row=>row.origin===current.waking);if(opening)carousel.centre(opening.instance.id);
 }
 $('server-rack').replaceChildren();
 if(!list){rack.tally(servers,rackStop.signal,$('servers-summary'));}
 else if(servers.length){
  cards=new Map(shown.map(row=>[row.instance.id,rowNode(row)]));
  $('server-rack').append(rack.frame(servers,rackStop.signal,server=>[...cards.get(server.id).querySelectorAll('.server-actions button')],$('servers-summary')));
  for(const unit of $('server-rack').querySelectorAll('.unit'))unit.dataset.origin=servers.find(server=>server.id===unit.dataset.server)?.origin||'';
 }
 if(!servers.length){rack.rest();$('servers-summary').textContent='';}
}
function drawServers(state,shown){
 const servers=state.servers||{state:'idle',rows:[]};
 const instances=boundedList(listOf(state));
 $('client-servers').hidden=!shown;
 // Another person's servers are never left on the rack, nor asked about when nobody is looking at it.
 const whose=shown?String(state.account?.id||''):'';
 if(whose!==rackAccount){rackAccount=whose;rackStop.abort();rackStop=new AbortController();rack.clear();drawn=null;}
 if(!shown){workspaceView=null;watchNodes(false);return;}
 const layout=layoutOf(state),view=state.view||'servers';
 if(view!=='servers'){rack.rest();rackResting=true;}
 watchLoading();
 const rows=mergeRows({instances});
 // ONE LIST DECIDES, the one the rows come from. "You have none" is said only when the service
 // answered and there were none; every state that is not an answer is a wait or a failure.
 const unavailable=instances.available===false;
 const stateName=rows.length?'ready':instances.state==='error'?(unavailable?'unavailable':'error'):
  instances.state==='empty'||instances.state==='ready'?'empty':'loading';
 $('client-servers').dataset.state=stateName;
 // The rows are rebuilt only when the list they came from changed, so a keystroke in a form or a
 // publish from the updater cannot move the person's focus out of a row.
 if(!current.waking)wakeOrigin='';
 const key=JSON.stringify([rows,confirmed(),current.autoJoin,current.waking,layout]);
 if(view==='servers'){
  if(key!==drawn||(rackResting&&layout==='list'))drawList(rows,layout);
  // The cards stay as they are, so what was pressed keeps the focus. Only the asking starts again.
  else if(rackResting&&rows.length)rack.tally(rows.filter(row=>row.instance.role!=='pending').map(row=>row.instance),rackStop.signal,$('servers-summary'));
  drawn=key;rackResting=false;
 }
 const other=layout==='grid'?'list':'grid',swap=$('layout-switch');
 if(swap.dataset.to!==other){swap.dataset.to=other;swap.innerHTML=layoutIcon(other);swap.title=other==='list'?'Show as a list':'Show as a grid';swap.setAttribute('aria-label',swap.title);}
 swap.disabled=!rows.some(row=>row.instance.role!=='pending');
 for(const [name,id] of Object.entries(workspaceSections))$(id).hidden=view!==name;
 if(view!==workspaceView){
  const previous=workspaceView;
  workspaceView=view;
  $('account-panel').closest('main').scrollTop=0;
  if(previous==='servers'){
   returnControl=document.activeElement;
   const unit=returnControl?.closest('.unit'),kind=returnControl?.classList?.[0];
   returnUnit=unit&&kind?'.unit[data-server="'+CSS.escape(unit.dataset.server)+'"] .'+CSS.escape(kind):'';
  }else if(view==='servers'&&!returnControl?.isConnected&&returnUnit)returnControl=document.querySelector(returnUnit);
  if(previous){
   const target=view==='servers'&&returnControl?.isConnected&&!returnControl.closest('[hidden]')
    ?returnControl:$(workspaceSections[view]||'servers').querySelector('h1');
   target?.focus({preventScroll:true});
  }
 }
 $('servers-empty').hidden=stateName!=='empty';
 const failed=stateName==='error';
 $('servers-error').hidden=!failed;
 $('servers-error-text').textContent=failed?'Your e-servers could not be loaded. '+(instances.error||''):'';
 $('servers-retry').hidden=!failed;
 const fallback=failed||unavailable?servers.fallback||'':'';
 if(unavailable&&fallback&&!rows.length)$('servers-error').hidden=false;
 $('servers-fallback').hidden=!fallback;
 $('servers-fallback').textContent=fallback?'Connect to '+hostOf(fallback)+' instead':'';
 // THE INSTANCE PLANE'S OWN TWO ANSWERS. `available:false` is the service saying it has not
 // shipped it: a capability sentence, not an error, and the create button is disabled beside it.
 $('instances-unavailable').hidden=!unavailable;
 const instanceProblem=instances.state==='error';
 // Rows that could not be checked stay, and say how old they are.
 const aged=instanceProblem&&!unavailable&&rows.length>0;
 $('instances-error').hidden=!aged;
 $('instances-error-text').textContent=aged?'Your list could not be updated, so this is how it was '+since(instances.at)+'. '+(instances.error||''):'';
 $('servers-checking').hidden=!(rows.length&&instances.saved&&instances.state==='loading');
 // A control that cannot act is disabled, never removed (Owen, 2026-12-11).
 $('instance-create').disabled=unavailable||instanceProblem;
 $('instance-create').title=unavailable||instanceProblem?'Not available until the connection to your account is back.':'';
 // Only a desktop can be a node: a phone, which shares this screen, is never offered it (Owen, 2026-12-29).
 $('nodes-open').hidden=!bridge.nodes;
 // A WAIT IS VISIBLE, IN DIANA'S WORDS AND HER LAYOUT. Unchanged from the connections list: the
 // wait belongs to the read of this list, and it ends when that read does.
 const loading=stateName==='loading',line=$('servers-loading'),words=$('servers-loading-text');
 const sentence=!loading?'':instances.state==='idle'?'Loading…':Date.now()-loadingAt>=SLOW_MS?'Still fetching your e-servers. Your connection may be slow.':'Fetching your e-servers…';
 if(words.textContent!==sentence)words.textContent=sentence;
 if(loading&&line.hidden&&document.activeElement?.id==='servers-retry'){line.tabIndex=-1;parkedFocus=true;}
 line.hidden=!loading;
 if(parkedFocus&&loading)line.focus();
 if(view==='create')drawCreate(state);
 if(view==='delete')drawDelete();
 watchNodes(view==='nodes');
 if(view==='change-plan')drawPlanChange(state);
 if(parkedFocus&&!loading){
  parkedFocus=false;
  const target=failed?$('servers-retry'):(rows.length?$('servers').querySelector('.server-connect'):$('instance-create'));
  if(target&&!target.hidden)target.focus();
 }
}
function focusRow(origin){
 const row=origin&&rowOf(origin);
 if(row)row.querySelector('.server-connect').focus();
 else if(!$('instance-create').disabled)$('instance-create').focus();
 else $('instances-retry').focus();
}
// ── this desktop as a node ───────────────────────────────────────────────────────────────
// Every e-server this desktop runs Dexter for, read from the main process while the page is open,
// and a way to stop for one without connecting to it (Owen, 2026-12-28).
let nodesTimer=null,nodesDrawn='',stopping='';
function watchNodes(on){
 if(!on){clearInterval(nodesTimer);nodesTimer=null;stopping='';nodesDrawn='';return;}
 if(nodesTimer)return;
 void readNodes();nodesTimer=setInterval(readNodes,2000);
}
async function readNodes(){
 try{
  const answer=await bridge.nodes();
  if(answer?.ok===false)throw Error(answer.error);
  if(nodesTimer)drawNodes(answer);
 }catch(error){problem(error);}
}
const capital=word=>word.split('-').map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(' ');
function drawNodes({device,nodes}){
 // Redrawn only when something a person can read has changed, so focus stays where it is.
 const key=JSON.stringify([device,nodes,stopping,(current.instances?.rows||[]).map(row=>[row.origin,row.displayName]),Math.floor(Date.now()/60000)]);
 if(key===nodesDrawn)return;
 nodesDrawn=key;
 const held=document.activeElement?.closest('#nodes-list .server-row')?.dataset.origin;
 const count=nodes.filter(node=>node.state!=='leaving').length;
 $('nodes-summary').textContent=device+' · a node for '+count+(count===1?' e-server':' e-servers');
 $('nodes-empty').hidden=!!nodes.length;
 $('nodes-list').replaceChildren(...nodes.map(nodeRow));
 if(held){
  const row=[...$('nodes-list').children].find(item=>item.dataset.origin===held);
  (row?.querySelector('button:not(:disabled)')||$('nodes-back')).focus({preventScroll:true});
 }
}
function nodeRow(node){
 const label=(current.instances?.rows||[]).find(row=>row.origin===node.origin)?.displayName||hostOf(node.origin);
 const item=document.createElement('li');item.className='server-row';item.dataset.origin=node.origin;
 const info=document.createElement('div');info.className='server-info';
 detail(info,'server-name',label);detail(info,'server-origin',hostOf(node.origin));
 const badges=detail(info,'server-badges','');
 detail(badges,'server-role node-state',{connected:node.answering?'Answering now':'Connected',away:'Not reachable',leaving:'Stopped'}[node.state]).dataset.state=node.state;
 const facts=document.createElement('dl');facts.className='node-facts';
 const fact=(name,value)=>{const term=document.createElement('dt');term.textContent=name;const text=document.createElement('dd');text.textContent=value;facts.append(term,text);};
 if(node.state==='leaving')detail(info,'server-billing','This desktop no longer works for this e-server. It will be told the next time it can be reached.');
 else{
  fact('Connected',node.connectedAt?since(node.connectedAt):node.state==='away'?'Asleep or offline. This desktop keeps trying.':'—');
  fact('Models offered',node.models.map(capital).join(', ')||'None');
  fact('Replies since e-app started',String(node.answers));
  fact('Last reply',node.answeredAt?since(node.answeredAt):'None yet');
  info.append(facts);
 }
 item.append(info);
 const actions=document.createElement('div');actions.className='server-actions';
 const press=(text,name,work)=>{const button=document.createElement('button');button.type='button';button.textContent=text;button.className=name;button.onclick=work;actions.append(button);return button;};
 if(stopping===node.origin){
  detail(actions,'node-ask','Stop running Dexter for '+label+'?');
  press('Stop','server-leave',()=>action(async()=>{
   for(const control of actions.querySelectorAll('button'))control.disabled=true;
   try{
    const answer=await bridge.leaveNode(node.origin);
    if(answer?.ok===false)throw Error(answer.error);
    say(answer.told?'This desktop is no longer a node for '+label+'.':'This desktop has stopped working for '+label+'. That e-server will be told when it can be reached.');
   }finally{stopping='';nodesDrawn='';await readNodes();}
  }));
  press('Cancel','',()=>{stopping='';void readNodes();});
 }else press('Stop being a node','server-leave',()=>{stopping=node.origin;void readNodes();}).disabled=node.state==='leaving';
 item.append(actions);
 return item;
}
$('nodes-open').onclick=()=>{problem('');void bridge.view('nodes');};
$('nodes-back').onclick=()=>{void bridge.view('servers');};
// ── the create page ──────────────────────────────────────────────────────────────────────
// THE PLAN LIST IS THE SERVICE'S. This file never invents a plan, a price or a currency: it draws
// the rows the account service returned and sends back the key the person chose. When the service
// has no catalogue the page says so and the button cannot be pressed — the honest failure the
// whole transport is written for.
let chosenPlan='';
function moneyLabel(plan){return plan.price||(Number.isFinite(plan.monthlyPence)
 ?(plan.monthlyPence/100).toFixed(plan.monthlyPence%100?2:0)+' '+(plan.currency||''):'');}
// THE STORE, THEN THE CHECKOUT, as on the website: the same cards, then the chosen one beside what is asked.
const shopPrice=plan=>new Intl.NumberFormat('en-GB',{style:'currency',currency:plan.currency,currencyDisplay:'narrowSymbol'}).format(plan.monthlyPence/100);
const shop=createShop({el:make,button:press,price:shopPrice});
let storeDrawn='';
// An optional discount code, the website's own field. The service answers for it.
const coupon=createCoupon({el:make,button:press,ask:async code=>{
 const answer=await bridge.coupon(code);if(!answer?.ok)throw Error(answer?.error||'The code could not be checked. Try again.');return answer.coupon;
},changed:()=>drawPrice((current?.plans?.rows||[]).find(row=>row.key===chosenPlan))});
$('checkout-coupon').append(coupon.root);
/** What it costs: with a code, now and afterwards. */
function drawPrice(plan){
 const after=plan?shopPrice(plan)+' a month':'',[now,until]=plan&&coupon.price(plan.monthlyPence)||[];
 $('checkout-price').textContent=until?shopPrice({...plan,monthlyPence:now})+' '+until:after;
 $('checkout-then').textContent=(until&&until!=='a month'?'then '+after+', ':'')+'before tax and extra usage';
}
/** Take a plan to the checkout, or put it back. */
function take(key){
 if($('create-instance').dataset.busy==='true')return;
 chosenPlan=key;$('create-problem').textContent='';drawCreate(current);
 $('account-panel').closest('main').scrollTop=0;
 if(key)$('checkout-heading').focus({preventScroll:true});
}
function drawCreate(state){
 const plans=state.plans||{loaded:false,configured:false,rows:[]},rows=plans.rows||[];
 const key=JSON.stringify([rows,plans.usage]);
 if(rows.length&&storeDrawn!==key){
  storeDrawn=key;
  $('server-shop').replaceChildren(shop.head(),shop.products(rows,(plan,card)=>shop.carry(()=>take(plan.key),card)),shop.promises(plans.usage));
  $('server-shop').querySelector('h1').tabIndex=-1;
 }
 const plan=rows.find(row=>row.key===chosenPlan),empty=$('plan-empty');
 empty.textContent=rows.length?plans.error||'':!plans.loaded?'Loading plans…':plans.error||(plans.configured?'No plans are offered right now.':'Plans are currently unavailable.');
 empty.hidden=!empty.textContent;
 $('plan-retry').hidden=!(plans.loaded&&plans.error);
 $('server-shop').hidden=!rows.length||!!plan;$('checkout').hidden=!plan;
 $('create-submit').disabled=!(plan&&plans.configured)||$('create-instance').dataset.busy==='true';
 if(plan&&$('checkout-card').dataset.key!==JSON.stringify(plan)){
  $('checkout-card').dataset.key=JSON.stringify(plan);$('checkout-card').replaceChildren(shop.card(plan));
 }
 $('checkout-heading').textContent=plan?'Checkout: '+plan.name:'';
 drawPrice(plan);
 buildUsage(plans);
}
// EXTRA USAGE, CHOSEN BEFORE PAYING: AI beyond the plan, cloud storage and Overclock CPU. The service
// sends the words, the prices and the defaults (e-cloud api/purchase_usage.py) and saves the choice on
// the new server, where its settings page has the same switches.
let usageRows=[];
// Its timezone is needed, and already answered (Owen, 2026-12-31): this device's own, or UTC when it has none.
const ownZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const hereZone=ownZone&&ownZone!=='Etc/Unknown'?ownZone:'UTC';
function buildZones(){
 const names=new Set([...Intl.supportedValuesOf('timeZone'),'UTC']);names.delete(hereZone);
 for(const [words,list] of [['This computer',[hereZone]],['All timezones',[...names].sort()]]){
  const group=document.createElement('optgroup');group.label=words;
  group.append(...list.map(name=>new Option(name.replaceAll('_',' '),name)));$('create-zone').append(group);
 }
 $('create-zone').onchange=drawZone;
}
function drawZone(){
 $('create-zone-now').textContent='It is '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit',timeZone:$('create-zone').value})+' there now.';
}
buildZones();
function buildUsage(plans){
 const options=plans.usage||[],key=JSON.stringify(options);
 $('usage-options').hidden=!options.length;
 $('usage-note').hidden=!plans.usageNote;$('usage-note').textContent=plans.usageNote||'';
 if($('usage-list').dataset.key===key)return drawUsage();
 $('usage-list').dataset.key=key;
 usageRows=options.map(option=>{
  const row=document.createElement('section'),head=document.createElement('label'),on=document.createElement('input');
  const name=document.createElement('strong'),words=document.createElement('p'),limit=document.createElement('label');
  const cap=document.createElement('input'),said=document.createElement('small');
  row.className='usage-option';row.dataset.usage=option.key;head.className='usage-head';limit.className='usage-cap';
  on.type='checkbox';on.checked=option.enabled;name.textContent=option.name;head.append(on,name);
  words.textContent=option.description;
  cap.type='number';cap.min='0';cap.max='10000';cap.step='0.01';cap.inputMode='decimal';cap.value=(option.capCents/100).toFixed(2);
  limit.append('Most to spend each month, in dollars',cap);said.textContent='0 means no limit.';
  row.append(head,words,limit,said);
  on.onchange=cap.oninput=()=>{$('create-problem').textContent='';drawUsage();};
  return {option,row,on,cap,said};
 });
 $('usage-list').replaceChildren(...usageRows.map(one=>one.row));
 drawUsage();
}
function drawUsage(){
 drawZone();
 let cents=0;const unlimited=[],on=[];
 for(const one of usageRows){
  const included=one.option.includedIn.includes(chosenPlan);
  one.on.disabled=included;one.cap.disabled=included||!one.on.checked;
  one.said.textContent=included?'Your plan always runs at full speed, so this is never charged.':'0 means no limit.';
  if(included||!one.on.checked)continue;
  on.push(one);
  if(Number(one.cap.value)>0)cents+=Math.round(Number(one.cap.value)*100);else unlimited.push(one.option.name);
 }
 $('usage-said').textContent=!on.length?'Extra usage is off'
  :unlimited.length?'No spending limit on '+unlimited.join(' and '):'Extra usage up to $'+(cents/100).toFixed(2)+' a month';
}
/** The choice as the service takes it, or the first box that needs an answer. */
function usageChoice(){
 const spending={};
 for(const {option,on,cap} of usageRows){
  if(!cap.disabled&&(cap.value.trim()===''||!cap.checkValidity()))return {wrong:cap,name:option.name};
  spending[option.key]={enabled:on.checked,capCents:Math.max(0,Math.round(Number(cap.checkValidity()?cap.value:0)*100))||0};
 }
 return usageRows.length?{spending}:{};
}
// ── the change-plan page ─────────────────────────────────────────────────────────────────
let planChanging=null, chosenChangePlan='';
function startPlanChange(inst){
 planChanging={id:inst.id,name:inst.displayName,current:inst.plan?.key||''};
 chosenChangePlan=planChanging.current;
 const problem=$('change-plan-problem');if(problem)problem.textContent='';
 // `current` is the last published state; there is no module-level `state` name. The old
 // reference threw a ReferenceError before `bridge.view`, so the Plan button looked inert.
 if(!(current.plans?.rows||[]).length&&typeof bridge.plans==='function')void bridge.plans();
 bridge.view('change-plan');
}
function drawPlanChange(state){
 if(!planChanging)return;
 $('change-plan-page-heading').textContent='Change plan for '+planChanging.name;
 const pending=$('change-plan-pending');
 const instance=state.instances?.rows?.find(item=>item.id===planChanging.id);
 if(instance?.pendingPlan?.effectiveAt){
  pending.hidden=false;
  pending.textContent=planNameOf(instance.pendingPlan.key)+' is scheduled to start on '+instanceDay(instance.pendingPlan.effectiveAt)+'. The current plan stays active until then.';
 }else pending.hidden=true;
 const plans=state.plans||{loaded:false,configured:false,rows:[]};
 const list=$('change-plan-list');
 const key=JSON.stringify((plans.rows||[]).map(plan=>[plan.key,plan.name,plan.price,plan.monthlyPence,plan.currency]));
 if(list.dataset.key!==key||!list.childElementCount){
  list.dataset.key=key;
  list.replaceChildren(...(plans.rows||[]).map(plan=>{
   const option=document.createElement('label');option.className='plan-option';
   const input=document.createElement('input');input.type='radio';input.name='change-plan';input.value=plan.key;
   input.checked=plan.key===chosenChangePlan;
   input.onchange=()=>{chosenChangePlan=plan.key;drawPlanChange(current);};
   const copy=document.createElement('span');
   const name=document.createElement('span');name.className='plan-name';name.textContent=plan.name;
   copy.append(name);
   if(plan.description){const detail=document.createElement('span');detail.className='plan-copy';detail.textContent=plan.description;copy.append(detail);}
   const price=document.createElement('span');price.className='plan-price';price.textContent=moneyLabel(plan);
   option.append(input,copy,price);return option;
  }));
 }
 const empty=$('change-plan-empty');
 empty.hidden=!!(plans.rows||[]).length;
 empty.textContent=!plans.loaded?'Fetching plans…':(plans.error||'No plans are offered right now.');
 for(const input of list.querySelectorAll('input'))input.checked=input.value===chosenChangePlan;
 const ready=(plans.rows||[]).some(plan=>plan.key===chosenChangePlan)&&chosenChangePlan!==planChanging.current;
 $('change-plan-submit').disabled=!ready||$('change-plan').dataset.busy==='true';
 $('change-plan-submit').textContent=ready?'Change to '+((plans.rows||[]).find(p=>p.key===chosenChangePlan)?.name||''):'Change plan';
}
$('change-plan-cancel')?.addEventListener('click',()=>{planChanging=null;bridge.view('servers');});
$('change-plan').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget;
 if(!planChanging||$('change-plan-submit').disabled)return;
 const selection=planChanging, key=chosenChangePlan;
 const errorSlot=$('change-plan-problem');
 errorSlot.textContent='';
 form.dataset.busy='true';
 drawPlanChange(current);
 try{
  const answer=await bridge.changePlan(selection.id,key);
  if(!answer?.ok)throw Error(answer?.error||'The plan could not be changed.');
  say('Plan changed to '+planNameOf(key)+'.');
  if(planChanging===selection&&current.view==='change-plan'){
   planChanging=null;
   await bridge.view('servers');
  }
 }catch(error){
  if(planChanging===selection)errorSlot.textContent=sentence(error);
 }finally{
  form.dataset.busy='false';
  if(current.view==='change-plan')drawPlanChange(current);
 }
});

let deleting=null;
function startDelete(instance){
 deleting=instance;
 $('delete-instance-problem').textContent='';
 void bridge.view('delete');
}
function drawDelete(){
 if(!deleting){void bridge.view('servers');return;}
 $('delete-instance-copy').textContent='Delete “'+deleting.displayName+'”?';
 const scheduled=instanceDay(deleting.deletion?.scheduledFor);
 const periodEnd=instanceDay(deleting.billing?.currentPeriodEnd);
 $('delete-instance-billing').textContent=scheduled
  ?'It is going to be deleted on '+scheduled+'. Delete it now instead: its plan ends now and the rest of this month is not refunded, any open bills are paid with its card, and everything on it, including its Media, is deleted for good. No backup is kept.'
  :(periodEnd?'It keeps running until the period you paid for ends on '+periodEnd+', then switches off.'
   :'If a paid period remains, it keeps running until that ends, then switches off. Without one it is deleted straight away.')
   +' You can undo this until 24 hours after it switches off. Then the server and everything on it, including its Media, is deleted for good. No backup is kept.';
}
$('delete-instance-cancel').onclick=()=>{deleting=null;void bridge.view('servers');};
$('delete-instance-confirm').onclick=async event=>{
 if(!deleting)return;
 const {id,displayName}=deleting;
 const button=event.currentTarget;
 button.disabled=true;
 $('delete-instance-problem').textContent='';
 try{
  const answer=await bridge.deleteInstance(id);
  if(answer?.cancelled)return;
  if(!answer?.ok)throw Error(answer?.error||'The server could not be deleted.');
  deleting=null;
  await bridge.view('servers');
  const scheduled=instanceDay(answer.deletion?.scheduledFor);
  say(answer.deleted?'Deleted '+displayName+'.':'Deletion scheduled for '+displayName+(scheduled?' on '+scheduled:'')+'.');
 }catch(error){
  $('delete-instance-problem').textContent=sentence(error);
 }finally{
  button.disabled=false;
 }
};
$('servers-retry').onclick=()=>action(()=>{loadingAt=0;return bridge.instances();});
// THE REMEMBERED SERVER IS THE ERROR STATE'S WAY THROUGH. This handler was dropped once
// during the instance-menu rewrite; the button kept its label and did nothing, and only a
// real client journey (tests/editor_electron_browser.mjs) noticed.
$('servers-fallback').onclick=()=>action(()=>bridge.connect(current.servers?.fallback||''));
$('instances-retry').onclick=()=>action(async()=>{await bridge.instances();say('');});
$('plan-retry').onclick=()=>action(async()=>{await bridge.plans();});
for(const [id,view] of [['media-open','media'],['messages-open','messages']])$(id).onclick=()=>{problem('');void bridge.view(view);};
$('servers-open').onclick=()=>{problem('');void bridge.view('servers');};
$('instance-create').onclick=()=>{
 // Pressed at the checkout, it is the way back to the store. A purchase being made is left alone.
 if($('create-instance').dataset.busy==='true')return;
 problem('');$('create-problem').textContent='';$('create-wait').hidden=true;chosenPlan='';void bridge.view('create');
};
$('create-cancel').onclick=()=>{const from=chosenPlan;take('');$('server-shop').querySelector('[data-plan="'+CSS.escape(from)+'"] .side:not([inert]) .take')?.focus();};
// THE CREATE PAGE'S ONE WRITE. The fields are checked here so a typo costs no round trip, the
// service checks them again (it is the authority), and a refusal is printed under the form. A
// answer comes once the payment page (desktop/payment.cjs) is finished or closed. Paid, they come back to
// the list, where the new server shows how far its setup is; not paid, to this page as they left it.
$('create-instance').onsubmit=async event=>{
 event.preventDefault();
 const displayName=$('create-name').value.trim();
 $('create-problem').textContent='';
 if(!displayName){$('create-problem').textContent='Give your e-server a name.';$('create-name').focus();return;}
 if(!chosenPlan||$('create-instance').dataset.busy==='true')return;
 const usage=usageChoice();
 if(usage.wrong){
  $('create-problem').textContent='Enter a monthly limit for '+usage.name+', from 0 to 10,000 dollars. 0 means no limit.';
  $('usage-options').open=true;usage.wrong.focus();return;
 }
 const form=$('create-instance'),submit=$('create-submit');
 form.dataset.busy='true';submit.disabled=true;$('create-wait').hidden=false;
 const code=await coupon.settle();
 if(code===null){form.dataset.busy='false';submit.disabled=false;$('create-wait').hidden=true;return;}
 bridge.createInstance({displayName,plan:chosenPlan,timezone:$('create-zone').value,...(code?{coupon:code}:{}),...usage}).then(answer=>{
  form.dataset.busy='false';submit.disabled=false;$('create-wait').hidden=true;
  if(answer&&answer.ok&&answer.payment==='done'){
   $('create-name').value='';$('create-zone').value=hereZone;coupon.clear();chosenPlan='';
   void Promise.resolve(bridge.view('servers')).then(()=>setTimeout(()=>
    document.querySelector(':is(.server-row[data-instance="'+CSS.escape(answer.instance.id)+'"],.unit[data-server="'+CSS.escape(answer.instance.id)+'"])')?.scrollIntoView({block:'center'}),100));
   say(answer.instance.displayName+' is paid for and is being created now.'+(answer.warning?' '+answer.warning:''));
   return;
  }
  if(answer&&answer.ok){
   $('create-problem').textContent=answer.payment==='cancelled'?'The payment was not made, so nothing was created or charged.'
    :'The payment page was closed. If you had already paid, your e-server appears in your list by itself. Otherwise nothing was created or charged.';
   return;
  }
  $('create-problem').textContent=(answer&&answer.error)||'The instance could not be created.';
  submit.disabled=false;
 }).catch(error=>{
  form.dataset.busy='false';submit.disabled=false;$('create-wait').hidden=true;
  $('create-problem').textContent=sentence(error);
 });
};
$('payment-close').onclick=()=>bridge.closePayment();
$('cancel-signin').onclick=()=>bridge.cancelAccount();
$('retry').onclick=()=>bridge.retry();$('installer').onclick=()=>bridge.download();installHome();
bridge.onState(render);bridge.state().then(render);
// THE ACCOUNT DOCUMENT CHANGES WHILE THIS WINDOW IS NOT LOOKING: a save in e-server's settings
// panel is made on another surface, so the window asks again the next time it has the person's
// attention. The main process bounds how often it will ask (THEME_REFRESH_MIN_MS), and the answer
// arrives on the usual `client:state` channel, so nothing here knows what the answer will be.
window.addEventListener('focus',()=>{void bridge.themeRefresh?.().catch(()=>{});});
// AND ONCE WHEN THIS DOCUMENT HAS RENDERED ITS FIRST STATE, for the same reason: `bridge.state()`
// can be answered a moment before the account's theme has been read, and the publish that then
// carries it can land before this window is listening. Asking again republishes the state to a
// window that is listening by definition, so the correction is never lost between the two.
bridge.state().then(()=>{void bridge.themeRefresh?.().catch(()=>{});}).catch(()=>{});
