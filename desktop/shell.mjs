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
import {SIGN_IN_TITLE,SIGN_IN_WAIT,createSignInOptions} from './vendor/launcher/signin-options.mjs';
const $=id=>document.getElementById(id),bridge=window.eServerSetup;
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
// ── THE BAR'S ACCOUNT PILL ─────────────────────────────────────────────────────────────────────
// Diana's pre-connection bar (shell-frame.html's second fragment) puts the account control at
// x=12 y=12 as a 52x32 pill: identity only, with the account's full name as the accessible name
// and the tooltip. The markup is HERS (desktop/shell.html copies the fragment, including her
// {{ACCOUNT_PILL_INNER}} slot); this fills it from the account the main process already publishes
// and gives it the one action an account control has before an instance is connected. It is not a
// new menu: the bar's real controls arrive with the connected shell (ticket f1bdcd46), and this
// screen has no instance whose state they could read.
//
// THE FACE IS THE LAUNCHER'S, copied as markup into her slot rather than nested as a control:
// `.web-account-face` holding `.web-account-initial` and `.web-account-picture` — the account's
// uploaded picture when the account document carries one (a data:image/png URI, which the vendored
// account client is the only thing allowed to hand this window), else the first letter of the name
// on the teal tile. Never a remote URL: the document's CSP allows `self` and `data:` and nothing
// else, and a portrait that cannot be painted must not become a request.
//
// THE ORDER IS: THE INSTANCE'S FACE, THEN THE ACCOUNT DOCUMENT'S, THEN THE LETTER (Owen,
// 2026-11-29). He uploaded a photo on his e-server instance and it shows in that instance's chat and
// People list while this pill showed no image at all, because the pill decided from the
// accounts-service document — which cannot know about an upload it never saw. The account document
// still cannot, so the instance is asked instead: desktop/instance-face.cjs builds `${origin}
// /profiles/avatar/<account_id>` from the id the instance bound this window to, and the MAIN process
// (which holds the connection's PIN session, and which this document cannot borrow) reads it and
// publishes the bytes as the `data:` URI `state.accountFace.picture`. So the two rules above still
// hold, exactly: a portrait is a `data:` image the app itself painted, this document requests
// nothing, and a face that cannot be painted falls back to the letter rather than to an empty box.
// The document's own picture is unchanged as the PRE-CONNECTION case, where there is no instance.
let unpaintable=null;
function drawAccountPill(account,accountFace){
 const pill=$('account-pill');if(!pill)return;
 const name=account&&typeof account.name==='string'?account.name.trim():'';
 const signedIn=!!account;
 // Identity, not a label: the full name (with no second line, no badge and no count) in both the
 // accessible name and the tooltip, exactly as Diana's NOTES require for the compact pill.
 const label=signedIn?name||'Account':'Account';
 pill.setAttribute('aria-label',label);pill.title=label;
 pill.dataset.state=signedIn?'signed-in':'signed-out';
 const face=pill.querySelector('.web-account-face');
 const initial=pill.querySelector('.web-account-initial');
 const picture=pill.querySelector('.web-account-picture');
 if(!face||!initial||!picture)return;
 initial.textContent=signedIn?(name||(account.username||'')).slice(0,1):'';
 // The instance's face first (the person the instance's own chat and People list show), then the
 // document's own picture. Both are `data:` images; nothing else is ever painted.
 const bound=signedIn&&accountFace&&typeof accountFace.picture==='string'&&/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/.test(accountFace.picture)?accountFace.picture:null;
 const own=signedIn&&typeof account.picture==='string'&&account.picture.startsWith('data:image/png;base64,')?account.picture:null;
 const portrait=(bound||own)===unpaintable?null:(bound||own);
 if(portrait){if(picture.getAttribute('src')!==portrait)picture.src=portrait;picture.hidden=false;face.classList.add('has-picture');}
 else{picture.removeAttribute('src');picture.hidden=true;face.classList.remove('has-picture');}
 // Signed out there is no face to draw: the tile carries the mark instead (the launcher's own
 // last resort, in desktop/shell-bar-adapter.css).
 face.classList.toggle('web-account-face-mark',!signedIn);
}
// A PORTRAIT THAT CANNOT BE PAINTED IS THE LETTER TILE, AND THE NAME STAYS. An image that fails to
// decode is remembered here so the next publish does not retry it frame after frame; the letter is
// already in `.web-account-initial` and `has-picture` is the only thing hiding it.
$('account-pill').querySelector('.web-account-picture')?.addEventListener('error',event=>{
 const picture=event.target;
 unpaintable=picture.getAttribute('src')||null;
 picture.removeAttribute('src');picture.hidden=true;
 picture.closest('.web-account-face')?.classList.remove('has-picture');
});
/** What pressing the pill does before an instance is connected: it takes the person to the
 *  account the window actually shows — the name and Sign out row when signed in, the sign-in
 *  options when not — and never opens a second account menu of its own. */
function showAccount(){
 const row=$('account-status');
 if(row&&!row.hidden){
  row.tabIndex=-1;row.focus({preventScroll:false});
  if(row.scrollIntoView)row.scrollIntoView({block:'nearest'});
  return;
 }
 const first=$('account-root').querySelector('button:not([hidden]),input:not([hidden])');
 if(first)first.focus();
}
$('account-pill').addEventListener('click',showAccount);
function render(state){
 current=state;
 // THE ACCOUNT'S THEME, in the same publish that carries the account card and the e-server list.
 // desktop/theme-shell.js owns the rule (light/dark absolute, `system` resolved through the OS on
 // every ask, plus the live OS listener) and the two attributes every surface publishes; this line
 // is only the wiring, so a sign-in, a re-read or a save in e-server's settings panel repaints this
 // window in the frame that learns it instead of leaving the OS answer standing.
 if(state.theme)window.easterShellTheme?.paint(state.theme);
 // The bar's pill is drawn from the same publish that carries the card and the list, so a
 // sign-in or a sign-out moves the face in the frame that learns it — and so does the instance's
 // own face arriving (`state.accountFace`), which the main process reads once per connection.
 drawAccountPill(state.account,state.accountFace);
 const ready=state.accountReady===true,finish=!!state.account&&!ready,busy=state.accountBusy===true;
 const updating=['checking','downloading','verifying'].includes(state.phase);
 $('version').textContent=state.version;
 // The page's heading is the dialog's heading, written in one file (site/signin-options.mjs), so a
 // plain sign-in reads exactly what the site reads. Every other phase is the client's own.
 $('title').textContent=ready?state.title||'Your e-servers.':finish?'Make it yours.':SIGN_IN_TITLE;
 // One sentence, one author: the main process publishes the step's own words and the view shows
 // them once. `#message` belongs to the client's other steps (finish, update); the e-server views
 // carry their sentence in the view itself, so a plain sign-in and a list do not say two things.
 $('message').textContent=finish?'Choose your username and password to finish your global account.':'';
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
 drawServers(state,ready&&state.phase==='setup'&&!updating);
 $('account-status').hidden=!state.account||updating;
 $('account-name').textContent=state.account?.name||'';
 $('retry').hidden=!(ready&&['offline','update-error'].includes(state.phase));$('installer').hidden=state.phase!=='update-error';
 $('cancel-signin').hidden=!busy;
 // A plain sign-in is the page, entire: every client row is absent from it.
 $('client-steps').hidden=!(ready||finish||updating);
 $('note').hidden=!(ready||finish||updating)||busy;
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
let drawn=null;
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
const LOADING_PATIENCE_MS=20000;
const LOADING_FAILED='Your e-servers did not load. Try again.';
let loadingAt=0, loadingTimer=null;
function boundedList(raw){
 if(raw.state!=='loading'){loadingAt=0;return raw;}
 if(!loadingAt)loadingAt=Date.now();
 if(Date.now()-loadingAt<LOADING_PATIENCE_MS)return raw;
 return {...raw,state:'error',error:LOADING_FAILED};
}
function watchLoading(){
 if((current.servers||{}).state!=='loading'){
  loadingAt=0;
  if(loadingTimer){clearTimeout(loadingTimer);loadingTimer=null;}
  return;
 }
 if(loadingTimer)return;
 // One redraw per loading window: the bound must be observed even when no further publish comes.
 loadingTimer=setTimeout(()=>{
  loadingTimer=null;
  if((current.servers||{}).state==='loading')drawServers(current,current.accountReady===true&&current.phase==='setup');
 },LOADING_PATIENCE_MS);
}
function hostOf(origin){try{return new URL(origin).host}catch{return String(origin||'')}}
// What changed, said once, politely: the rows are rebuilt on a list change and a screen reader
// has no way to notice that on its own.
function say(sentence){$('servers-status').textContent=sentence||'';}
function rowNode(row){
 const item=document.createElement('li');item.className='server-row';item.dataset.origin=row.origin;
 const choose=document.createElement('button');choose.type='button';choose.className='server-connect';
 const name=document.createElement('span');name.className='server-name';name.textContent=row.label||hostOf(row.origin);
 // The address is the quiet second line - unless it is already the row's name, in which case
 // printing it twice says nothing and looks like a mistake (measured on a row whose label the
 // service derived from its host).
 choose.append(name);
 if(name.textContent!==hostOf(row.origin)){const where=document.createElement('span');where.className='server-origin';where.textContent=hostOf(row.origin);choose.append(where);}
 choose.onclick=()=>action(()=>bridge.connect(row.origin));
 const remove=document.createElement('button');remove.type='button';remove.className='server-remove';
 remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+(row.label||hostOf(row.origin)));
 remove.onclick=()=>action(async()=>{await bridge.removeServer(row.id,row.label);say('Removed '+(row.label||hostOf(row.origin))+' from your e-servers.');});
 item.append(choose,remove);return item;
}
function drawServers(state,shown){
 const list=boundedList(state.servers||{state:'idle',rows:[]});
 $('client-servers').hidden=!shown;
 if(!shown)return;
 watchLoading();
 $('client-servers').dataset.state=list.state||'idle';
 const adding=state.view==='add';
 $('servers').hidden=adding;$('add-server-view').hidden=!adding;
 // The rows are rebuilt only when the list they came from changed, so a keystroke in the add
 // form or a publish from the updater cannot move the person's focus out of a row.
 const key=JSON.stringify((list.rows||[]).map(row=>[row.id,row.label,row.origin]));
 if(key!==drawn){
  drawn=key;
  $('server-list').replaceChildren(...(list.rows||[]).map(rowNode));
  const previous=$('server-list').getAttribute('aria-busy');void previous;
 }
 $('servers-empty').hidden=list.state!=='empty';
 $('servers-empty').textContent='No e-servers yet. Add the address of one you can reach.';
 $('servers-error').hidden=list.state!=='error';
 $('servers-error-text').textContent=list.state==='error'?(list.error||'Your e-servers could not be loaded.'):'';
 $('servers-retry').hidden=list.state!=='error';
 const fallback=list.state==='error'?list.fallback||'':'';
 $('servers-fallback').hidden=!fallback;
 $('servers-fallback').textContent=fallback?'Connect to '+hostOf(fallback)+' instead':'';
 $('server-add').hidden=list.state==='loading'||list.state==='error';
 // A WAIT IS VISIBLE, IN DIANA'S WORDS AND HER LAYOUT (/home/diana/Desktop/servers-loading.css,
 // NOTES.md: "Loading your e-servers…", one form immediately, no spinner, no second sentence, no
 // timer of its own). The region exists so a person never sees a bare pane; the CSS owns how it
 // paints, this only says which state it is in and writes the sentence ONCE on entry, because a
 // rewritten live region announces itself again on every unrelated publication.
 const loading=list.state==='loading';
 // NULL-SAFE ON PURPOSE: measure-checked, a shell document without this node used to throw here
 // and take the whole list down with it (a partial update, or a page older than this script). A
 // missing wait line must cost the words, never the list.
 const line=$('servers-loading');
 if(line){
  if(loading&&line.hidden){
   line.textContent='Loading your e-servers…';
   // Focus never stays on a control that is being hidden: Retry and the rows are gone in this
   // state, so a keyboard user who pressed Retry parks on the wait itself (Diana's NOTES.md).
   if(document.activeElement?.id==='servers-retry'){line.tabIndex=-1;line.focus();parkedFocus=true;}
  }
  if(!loading&&!line.hidden){line.textContent='';}
  line.hidden=!loading;
 }
 $('servers-copy').hidden=list.state==='error'||loading;
 $('servers-copy').textContent=state.message||'Choose an e-server to connect to. It will ask for its own PIN.';
 if(adding&&!document.activeElement?.closest('#add-server'))setTimeout(()=>$('add-origin').focus(),0);
 // THE PARKED FOCUS LANDS SOMEWHERE REAL when the wait has settled: the first row to connect to,
 // Add for an empty account, or Retry for a refusal. Nothing else takes it.
 if(parkedFocus&&!loading){
  parkedFocus=false;
  const target=list.state==='error'?$('servers-retry'):(list.state==='empty'?$('server-add'):$('server-list').querySelector('.server-connect'));
  if(target&&!target.hidden)target.focus();
 }
}
function focusRow(origin){
 const row=origin&&[...$('server-list').children].find(item=>item.dataset.origin===origin);
 if(row)row.querySelector('.server-connect').focus();else $('server-add').focus();
}
$('server-add').onclick=()=>{problem('');$('add-problem').textContent='';void bridge.view('add');};
$('add-cancel').onclick=()=>{void bridge.view('servers');};
$('servers-retry').onclick=()=>action(()=>bridge.refresh());
$('servers-fallback').onclick=()=>action(()=>bridge.connect(current.servers?.fallback||''));
$('add-server').onsubmit=event=>{
 event.preventDefault();
 const origin=$('add-origin').value.trim(),label=$('add-name').value.trim();
 $('add-problem').textContent='';
 if(!origin){$('add-problem').textContent='Enter your e-server HTTPS address.';$('add-origin').focus();return;}
 $('add-server').dataset.busy='true';
 // A probe of a name that may not answer takes seconds: the button says what is happening rather
 // than dimming and leaving the person to guess.
 const submit=$('add-submit');if(submit)submit.textContent='Checking…';
 const settle=()=>{$('add-server').dataset.busy='false';if(submit)submit.textContent='Add e-server';};
 bridge.addServer({origin,label}).then(answer=>{
  settle();
  if(answer&&answer.ok){
   $('add-origin').value='';$('add-name').value='';
   void bridge.view('servers');
   say('Added '+(answer.row&&answer.row.label?answer.row.label:origin)+' to your e-servers.');
   // The new row is the one to land on: the person just made it, and the list is where it lives.
   void bridge.state().then(next=>{current=next;drawServers(next,true);focusRow(answer.row&&answer.row.origin);});
   return;
  }
  $('add-problem').textContent=(answer&&answer.error)||'That e-server could not be added.';
  $('add-origin').focus();
 }).catch(error=>{settle();$('add-problem').textContent=sentence(error);});
};
$('signout').onclick=()=>action(()=>bridge.signOut());
$('cancel-signin').onclick=()=>bridge.cancelAccount();
$('retry').onclick=()=>bridge.retry();$('installer').onclick=()=>bridge.download();bridge.onState(render);bridge.state().then(render);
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
