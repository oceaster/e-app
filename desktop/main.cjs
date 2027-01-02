'use strict';
const {app,BrowserWindow,Menu,Tray,ipcMain,shell,dialog,session,protocol,safeStorage,desktopCapturer,nativeTheme,nativeImage,powerMonitor,systemPreferences}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http'),https=require('node:https'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {HEADER,CLIENT,socketHeaders,serverRequest,serverOrigin,externalURL,connectionLink,trusted,localFrame,voiceFrame,updateLevel,relaunchOptions}=require('./security.cjs');
const updater=require('./updater.cjs');
const bridge=require('./bridge.cjs');
const {Connections}=require('./connections.cjs');
const {asleepWatch}=require('./asleep.cjs');
const {Instances,NO_LIST,beginList,answeredList,failedList,savedList}=require('./instances.cjs');
const {createInstancePoller}=require('./instances-poll.cjs');
const {openPayment,closePayment}=require('./payment.cjs');
const {attachContextMenu}=require('./context-menu.cjs');
const {loadServerPage,showingFile}=require('./navigation.cjs');
const shellAttach=require('./shell-attach.cjs');
const tailnet=require('./tailnet.cjs');
const {LiveFeed}=require('./live-feed.cjs');
const {BuildWatch}=require('./build-rev.cjs');
const mediaPermission=require('./media-permission.cjs');
const hasPlayingVideo=require('./video-playback.js');
const {MediaBridge}=require('./media-bridge.cjs');
const {createDexterLink,isHarnessFrame}=require('./dexter.cjs');
const {hydratePicture}=require('./vendor/account-ui/profile.cjs');
const {CompanyAccount}=require('./company.cjs'),{CompanyMicrosoft}=require('./company-microsoft.cjs');
const {AccountTheme,resolve:resolveTheme,readCache:readThemeCache,writeCache:writeThemeCache,THEME_CACHE_FILE}=require('./theme.cjs');
const vault=require('./vendor/launcher/vault.cjs'),{providerSignIn}=require('./vendor/launcher/providers.cjs');
// ── DEBUG IS ITS OWN SWITCH ─────────────────────────────────────────────────────────────────────
// Owen, 2026-11-07: "both e-server and e-app have 'debug mode' flags ... in production mode these
// things should never have exposing error messages". Resolved ONCE here, by `--debug` / `-no-debug`
// or E_APP_DEBUG, defaulting to production when packaged — and defaulting to DEBUG in a debug pack,
// whose `resources/debug-pack` marker is written only by `npm run pack:debug`. `development` above is
// a different fact (a fixture origin, a dev tree) and is NOT debug: a packaged build started with
// --debug is debug.
// What it changes is DETAIL only — which engine entry loads, whether diagnostics() answers, whether
// a failure carries its stack — never a permission, a secret or the shape of what a page receives.
const {resolveDebug,engineEntry}=require('./debug.cjs');
const DEBUG=resolveDebug({argv:process.argv,env:process.env,isPackaged:app.isPackaged,resourcesPath:process.resourcesPath});
const DEBUG_MODE=DEBUG.debug;
const ENGINE_ENTRY=engineEntry({debug:DEBUG_MODE,base:__dirname});
console.log(`[e-app] mode=${DEBUG_MODE?'debug':'production'} (${DEBUG.source}) engine=${ENGINE_ENTRY.where}`);
const {createLocalAI,userFailure,detailFor,redact}=require(ENGINE_ENTRY.require);
// THE LOCAL MODEL ENGINE (Dexter's foundation): measured, planned and run on THIS person's computer.
// It is created in start() because it needs `app` ready for its userData path; nothing it does is
// visible in the window yet — the tier control is a design ticket of its own.
// THE SHIPPED ARTIFACT, NOT THE READABLE SOURCES: desktop/local-ai/dist/local-ai.cjs is ONE minified
// file built from desktop/local-ai/src/ by scripts/build-local-ai.cjs, and package.json excludes the
// sources from the packaged app. `npm run build:local-ai -- --check` fails if the dist file is stale.
// In DEBUG the readable sources are loaded instead (see desktop/debug.cjs's `engineEntry`), which is
// the "non-obfuscated files for debugging" half of the owner's rule. Same API either way.
const VERSION=require('../package.json').version,RUNTIME=process.versions.electron;
// THE VERSION THIS CODE IS, EVERYWHERE IT IS REPORTED. An update is a bundle the original install
// loads (bootstrap.cjs), and Electron names the app in every request by the INSTALLED version: a
// machine running 1.6.x said `e-app/1.0.70` for ever (Owen, 2026-12-24). The bundle names itself.
app.setVersion(VERSION);
// The app's own Media and Messages have an origin of their own (desktop/library.cjs).
const {Library,SCHEME:LIBRARY_SCHEME,ORIGIN:LIBRARY_ORIGIN}=require('./library.cjs');
const {Downloads}=require('./downloads.cjs');
protocol.registerSchemesAsPrivileged([{scheme:LIBRARY_SCHEME,privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
app.userAgentFallback=app.userAgentFallback.replace(/\be-app\/[0-9][^ ]*/,'e-app/'+VERSION);
// THE GPU PROCESS CANNOT READ THE HOST'S DRI DRIVERS INSIDE CHROMIUM'S GPU SANDBOX on this
// Linux target (measured: MESA-LOADER failed to open /usr/lib/gbm/dri_gbm.so with permission
// denied, so every window fell back to software painting and the whole client felt slow).
// The renderer sandbox stays on; only the GPU helper's own sandbox is lifted so it can use the
// driver the OS installed.
if(process.platform==='linux')app.commandLine.appendSwitch('disable-gpu-sandbox');
const HOME=path.join(app.getPath('appData'),'Easter Company','e-server-client'),UPDATES=path.join(HOME,'updates');
app.setPath('userData',HOME);app.setAppUserModelId('ltd.easter.eserver');
// HEALTH AND DIAGNOSTICS (desktop/diagnostics.cjs): crashes and failures, scrubbed, kept in a file
// until the person is signed in, then sent to the Easter Company accounts service under the same
// session it already uses, while their "Send error reports" setting is on. Made this early so a
// failure during start-up is kept too; both calls wait for the account (desktop/company.cjs).
const diagnostics=new (require('./diagnostics.cjs').Diagnostics)({
 file:path.join(HOME,'diagnostics.json'),
 facts:{version:require('../package.json').version,os:`${process.platform} ${require('node:os').release()}`,arch:process.arch,gpu:''},
 allowed:async()=>company?company.errorReportsAllowed():null,
 send:async reports=>company?company.sendDiagnostics(reports):false,
});
// A monitor, not a handler: Electron's own answer to an uncaught exception is unchanged.
process.on('uncaughtExceptionMonitor',error=>diagnostics.captureError(error,'crash'));
app.on('render-process-gone',(_event,_contents,details)=>{if(details.reason!=='clean-exit')diagnostics.capture('crash','RendererGone',details.reason,[],{context:{exitCode:String(details.exitCode)}});});
app.on('child-process-gone',(_event,details)=>{if(details.reason!=='clean-exit')diagnostics.capture('crash',(details.type||'Child')+'ProcessGone',details.reason,[],{context:{exitCode:String(details.exitCode),service:String(details.serviceName||details.name||'')}});});
setInterval(()=>{void diagnostics.flush();},60_000).unref?.();
const development=!app.isPackaged,fixture=development?process.env.E_SERVER_CLIENT_TEST_ORIGIN:null;
const icon=path.join(__dirname,'icon.png'),trayIcon=path.join(__dirname,'tray.png'),shellFile=path.join(__dirname,'shell.html'),permissionFile=path.join(__dirname,'permission','permission.html');
// THE GROUND THE WINDOW WEARS BEFORE THE PAGE PAINTS. It is the account page's own colour in
// each theme - account.css's #0d2029 ground in dark, site/launcher-light.css's --bg #eef2f9 in
// light - because the window paints for the frames before the document does. The old literal
// was GitHub-dark #0d1117, which belongs to no surface of this product: it read as a colder,
// bluer near-black against the page's teal ground, and in light mode it flashed dark under a
// white card.
//
// IT IS THE ACCOUNT'S ANSWER NOW (ticket c28be1de), falled back to the OS: `themePreference` is
// the last theme the account document gave (read on this launch or cached from the last one), and
// `system` resolves through the platform exactly as the page resolves it. The OS alone was the
// whole of this window's theme logic, and it painted a light window at an account saved on `dark`.
// chrome paints this ground BEFORE any document exists, so it is the one layer the page cannot
// correct - a wrong palette here is the flash the person reports.
const ground=()=>resolveTheme(themePreference,nativeTheme.shouldUseDarkColors)==='dark'?'#0d2029':'#eef2f9';
const installer='https://github.com/oceaster/e-app/releases/latest';
let config={},win=null,setup=null,tray=null,quitting=false,ready=false,pollTimer=null,auth=null,externalAuth=false;
// ── THE LAUNCH TIMELINE (ticket 46c94745) ────────────────────────────────────────────────────
// Owen, 2026-11-09: "e-app sits on a blank grey screen for a long time every time when starting
// up." Nobody had measured it, so every guess about the cause was a guess. These stamps are the
// measurement: one line per launch, in the app's own log, so a journey can read them instead of
// reading a stopwatch. `t` is milliseconds since this process started — the number the person
// actually waits — and each line names the phase it marks. Nothing here changes behaviour: a
// stamp that changed the thing it measures would be the only lie in the file.
const bootAt=Date.now()-Math.round(process.uptime()*1000);
const boot=(phase,extra='')=>console.log('[e-app] boot t='+(Date.now()-bootAt)+' '+phase+(extra?' '+extra:''));
boot('process', 'pid='+process.pid);
app.once('ready', ()=>boot('ready'));

let resumeShow=null,resumeWorkspace=null,activity=Date.now(),downloads=0,requests=new Set(),failures=0,captureGranted=false,restartOnClosed=false,restartingHidden=false,switching=false;
// An update that was installed in the tray starts there again. That is for the first window only: a server somebody
// chooses is always shown (Owen, 2026-12-31: "making it appear as though the application crashed or just vanished").
let startHidden=process.argv.includes('--hidden-to-tray');
//: The PIN-cookie listener that attaches the connected window to the instance's shell (one per connection).
let shellCookieListener=null;
let state={phase:'auth',version:VERSION,server:'',accountBusy:true,view:'servers',servers:{state:'idle',rows:[],error:'',limit:0,fallback:''},
 // THE ACCOUNT'S INSTANCES, and the plans a new one may be bought on. The instance plane is the
 // account service's, so a service that has not shipped it yet is `available:false` — a
 // capability fact, not an error, and the list is still drawn from the account's connections.
 instances:NO_LIST,
 plans:{loaded:false,configured:false,mode:null,rows:[],error:''},
 tailnet:{state:'idle',rows:[]}};
// The account-scoped list of e-servers (desktop/connections.cjs). `accountsOrigin` is the one
// author of the API address - the vendored account client - and is read at initializeCompany.
let accountsOrigin='';
//: When the instance list was last re-read by the setup window regaining focus. A focus is a
//: hint, not a reason to ask the service a question it answered a moment ago.
let lastInstanceRefresh=0;
const INSTANCE_FOCUS_MIN_MS=10000;
let activeSession=null;
let buildWatch=null;
//: The account's theme preference ('light'|'dark'|'system'|null), read from the account document
//: and cached under the app's own config directory - see the theme block below and desktop/theme.cjs.
let themePreference=null,themeRefreshAt=0,themeReading=null;
const THEME_CACHE=path.join(HOME,THEME_CACHE_FILE);
//: How often a window that regains focus may re-read the account document. A save in e-server's
//: settings panel is made on another surface, so the shell asks again when it is looked at - but a
//: focus is not a reason to ask a service a question it answered a moment ago.
const THEME_REFRESH_MIN_MS=30000;
let company=null,windowAccount=null,pendingLink=null;
let dexter=null;
// ── THIS INSTALL'S OWN IDENTITY, AND ITS CAMERA'S PERMISSION ──────────────────────────────────
// Owen, 2026-11-06: "Each client connected to an e-server instance MUST access it's web camera and
// create a stream on the e-server security dashboard ... I can then also login on a secondary
// client in parallel with another camera". So the e-server's publish socket needs a device id that
// is STABLE for this installation and UNIQUE between one person's machines: generated once, kept
// under the app's own config directory, and never anything the account or the operating system
// hands out - a hostname is not an identity (two machines can share one) and an account name is
// not a device (one person has several). `device_name` is a LABEL the dashboard prints and the
// server never keys on, so the hostname is fine there.
const DEVICE_FILE=path.join(HOME,'device.json');
let deviceIdentity=null,deviceReading=null;
//: The answer the person gave to this app's own camera/microphone question, per channel, for the
//: CURRENT connection. `null` means "not asked yet" — never "denied" — because a permission nobody
//: requested must not be reported or remembered as a refusal.
let mediaGrant={camera:null,microphone:null},mediaAsking=null;
//: The app's own screen for this question (desktop/permission.html — Diana's file, byte for byte)
//: and the state the adapter paints on it.
let permissionState={state:'',blurred:false};
//: The one live publisher for this connection (desktop/live-feed.cjs). Its life is a SOCKET's life:
//: one per connected document, ended when that document goes away, so every reconnect is a new
//: epoch by construction. `feedGrabs` holds the frame requests waiting on the renderer, and
//: `feedAnswer` the one waiting on the permission answer.
let feed=null,feedWindow=null,feedAnswer=null,feedCookie='';
const feedGrabs=new Map();
//: What the publisher in the connected window last told this process (desktop/live-feed.cjs), kept
//: so the app's own log and a diagnostic can answer "is the feed up, and did the server refuse it".
let feedStatus={state:'idle',origin:'',epoch:'',frames:0,camera:'',microphone:'',error:null};
const inspect=(file,manifest)=>{const pkg=require(file+'/package.json');if(!updater.identifies(pkg,manifest))throw Error('Invalid e-server client update.');};
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',(_,argv)=>{const link=argv.find(v=>v.startsWith('e-server:'));if(link)void receiveLink(link);else show();});
 app.on('open-url',(event,url)=>{event.preventDefault();void receiveLink(url);});
 app.whenReady().then(start).catch(error=>{explain('e-app could not start',error);app.quit();});
}
// ONE BAR AT A TIME. The chooser is the launcher's own window and paints the launcher's bar; the
// connected window paints the chrome's. Both on screen at once is two identical bars with two
// different account buttons (reported 2026-12-07: "there's now 2 top nav bars visible within e-app,
// and when clicking the top one the bottom one disapears"), so whatever opens the chooser puts the
// connection away first and closing it without choosing brings it back.
let chooserHides=null;
function show(){
 if(!company?.authorized()){setupWindow();return;}
 // A VISIBLE CHOOSER WINS THE WAKE, AND IT TAKES THE CONNECTION WITH IT. Raising the connection
 // beside a visible chooser is the same double bar from the other direction.
 const chooser=setup&&!setup.isDestroyed()&&setup.isVisible()?setup:null;
 const raised=chooser||win||setup;
 startHidden=false;resumeShow=null;
 if(raised)showWindow(raised);else void openServers();
}
/** THE DEVICE-INSTANCE PERMISSION RELATIONSHIP IS PERSISTENT. Owen, 2026-11-06: "the
 *  device-instance permission relationship should be persistent and the user should not be
 *  prompted again". It is keyed by the e-server ORIGIN and stored with the rest of this install's
 *  settings (0600): this device's answer for THAT instance, for ever, across restarts and
 *  sign-ins. A second e-server is a different relationship and is asked once on its own. */
function mediaDecision(origin){return mediaPermission.decisionFor(config,origin);}
async function rememberMediaDecision(origin,decision){config=mediaPermission.remember(config,origin,decision);await save().catch(()=>{});}
function showingPermission(){return showingFile(win,permissionFile);}
// THE WINDOW IS TOLD WHEN AN UPDATE IS WAITING. Owen, 2026-12-09: "you should have made an update
// mechanism that actually works." The mechanism downloads and verifies an update and installs it at
// the next start (or when the window has been idle and unfocused for a minute), but nothing ever SAID
// so — a tray-resident client can therefore stay on an old build for days and look unchanged, which is
// exactly what he saw. `stagedUpdate` is the same verified question the apply step asks.
function stagedUpdate(){try{return updater.staged(UPDATES,{current:VERSION,runtime:RUNTIME})?'ready':'';}catch{return '';}}
function publish(next){state={...state,...next,...company?.view(),version:VERSION,theme:themePreference,update:stagedUpdate(),server:company?.authorized()?home():'',autoJoin:autoJoinOrigin(),layout:config.layout==='list'?'list':'grid'};if(setup&&!setup.isDestroyed())setup.webContents.send('client:state',state);if(win&&!win.isDestroyed()&&(showingPermission()||shellAttach.isShell(win.webContents.getURL(),config.server)))win.webContents.send('client:state',state);}
// AUTO JOIN (Owen, 2026-12-11): one server per account, on this device, chosen on the list.
function autoJoinOrigin(){return company?.authorized()?config.autoJoin?.[company.key()]||'':'';}
async function setAutoJoin(value){
 const origin=value?serverOrigin(value,{development}):'';
 const chosen={...config.autoJoin};
 if(origin)chosen[company.key()]=origin;else delete chosen[company.key()];
 config.autoJoin=chosen;await save();publish({});
 return {ok:true};
}
// The launch's one chance. The server must still be on the account's own lists; anything else
// answers false and the person gets the list.
async function autoJoin(){
 const wanted=autoJoinOrigin();
 if(!wanted)return false;
 const account=company.key();
 await Promise.all([refreshServers(),refreshInstances()]);
 if(!company?.authorized()||company.key()!==account||win||setup)return false;
 const host=origin=>{try{return new URL(origin).hostname;}catch{return '';}};
 const row=state.instances.rows.find(item=>item.role!=='pending'&&item.origin&&host(item.origin)===host(wanted));
 if(!row)return false;
 void readAccountTheme({force:true});
 try{return (await connectTo(row.origin)).ok===true;}catch(error){boot('auto-join-failed');return false;}
}
function accountChanged(){if(!company?.authorized()){dexter?.stop();
 // The lists belong to the account that just left; a failed read for the next one must not show them.
 state={...state,servers:{...state.servers,state:'idle',rows:[]},instances:NO_LIST};
 win?.hide();publish({phase:'auth',title:'Sign in to Easter Company.',error:''});setupWindow();}else publish({});}
function changeServer(){if(!company?.authorized()){setupWindow();return;}void openServers();}
// ONE SIGN-OUT, BOTH SCOPES (docs/COMPANY_LOGIN.md). The client's OWN half ends FIRST - the
// memory token cleared, the keyring entry removed and the app back at its own sign-in screen,
// exactly as this flow always did - and only then does the main process report it to the
// connected server, which ends the PIN session and revokes the binding behind it. The order
// is the contract: the server's answer may only say 'ended' about a global session that is
// already gone here (desktop/bridge.cjs). The tray menu and the server page's own sign-out
// both come through here, so a menu and a top-nav sign-out cannot drift apart. The page's
// bridge call adds no dialog: that question belongs to the tray, where a menu item is a
// destructive action.
function endCompanySession(){
 const leaving=company?.authorized()?String(company.key()):'';
 if(leaving){if(accountsOrigin)instancesClient().forget();void keepList(leaving,null);void keepNodes(leaving,null).catch(()=>{});}
 dexter?.stop();
 void library?.wipe();
 const origin=config.server,connected=activeSession;
 // THE CONNECTED WINDOW OUTLIVES A SIGN-OUT, but the shell attach does not: it is one-shot per
 // webContents so a server redirect can never reload the bar. Re-entering the same window after
 // signing back in must be allowed to load the shell again, so release that record with the
 // session that owned it.
 try{if(win&&!win.isDestroyed())shellAttach.reset(win);}catch(error){/* a closing window */}
 return bridge.endSession({origin,endOwn:()=>company.signOut(),send:(url,init)=>connected?connected.fetch(url,init):Promise.reject(Error('Connect to your e-server first.'))});
}
async function signOutCompany(){
 const choice=await dialog.showMessageBox(win||setup||undefined,{type:'question',buttons:['Cancel','Sign out'],defaultId:0,cancelId:0,message:'Sign out of Easter Company?',detail:'Save your work first. The client will lock until you sign in again.'});
 if(choice.response===1)return endCompanySession();
 return null;
}
// window.eServerClient.bindSession(next): the MAIN process proves the Easter Company session it
// already holds, so the server can bind this PIN session to that account instead of asking the
// person to sign in a second time. The token is read here and leaves the main process only as
// the Authorization header of that one POST - never into a renderer, a URL, a redirect, a log
// line or an update payload. Answers {ok:true,next} or {ok:false,error}; it never rejects into
// the page, because the page's fallback is its catch and a named code is the honest refusal.
// THE ONE DOOR to the Company session in this process (the rule desktop/company.cjs states):
// the handoff, owner PIN recovery and account-scoped e-server list prove the session and
// ask this function rather than reaching into the session themselves - so "what can read the
// session" is one name to audit instead of a grep across call sites.
function companyToken(){return company.credential();}
function bindCompanySession(next){
 let token='';
 try{token=companyToken();}catch{return Promise.resolve({ok:false,error:'company_sign_in_required',status:0,detail:''});}
 const connected=activeSession;
 return bridge.bindSession({origin:config.server,token,next,send:(url,init)=>connected?connected.fetch(url,init):Promise.reject(Error('Connect to your e-server first.'))});
}
// ── THE APP'S OWN MEDIA AND MESSAGES, over every e-server of this account (desktop/library.cjs) ──
let library=null;
/** The Electron session one server is used in, by its window and by the library: the same PIN session. */
function serverSession(origin){
 return session.fromPartition((persistent()?'persist:':'')+'server-'+crypto.createHash('sha256').update(roads.homeOf(state.instances.rows,origin===config.server?home():origin)+'\0'+company.key()).digest('hex').slice(0,24));
}
/** Every e-server of the account, by its name: its own list first, then those added by address. */
function libraryRows(){
 const rows=new Map();
 for(const row of state.instances.rows||[])if(row.origin&&row.role!=='pending')rows.set(row.origin,{origin:row.origin,name:row.displayName,manages:row.rank==='owner'||row.rank==='admin'});
 for(const row of state.servers.rows||[])if(!rows.has(row.origin))rows.set(row.origin,{origin:row.origin,name:row.label});
 if(win&&home()&&!rows.has(home()))rows.set(home(),{origin:home(),name:new URL(home()).hostname.split('.')[0]});
 return [...rows.values()];
}
function startLibrary(){
 library=new Library({home:HOME,account:()=>company.key(),rows:libraryRows,whole:()=>['ready','empty'].includes(state.instances.state),sessionFor:serverSession,token:companyToken,wake:wakeServer,
  bind:(origin,ses)=>bridge.bindSession({origin,token:companyToken(),next:'/',send:(url,init)=>ses.fetch(url,init)}),
  seal:persistent()?{seal:value=>safeStorage.encryptString(value),open:data=>safeStorage.decryptString(data)}:null});
 // Links are fetched with nobody's cookies: not a server's, and not this account's.
 library.downloads=new Downloads({home:HOME,account:()=>company.key(),library,folder:()=>app.getPath('downloads'),fetch:(url,init)=>session.fromPartition('downloads').fetch(url,{credentials:'omit',cache:'no-store',...init})});
 // What was begun before the app last closed carries on, whatever page is open.
 setInterval(()=>{if(company?.authorized())void library.downloads.load().catch(()=>{});},20000).unref();
 const own=session.fromPartition('setup');
 own.protocol.handle(LIBRARY_SCHEME,request=>library.handle(request));
 // A voice message is the only thing its pages may be allowed to record.
 const ours=url=>{try{return new URL(String(url)).protocol===LIBRARY_SCHEME+':';}catch{return false;}};
 let microphone=null;
 own.setPermissionCheckHandler((contents,permission,origin,details)=>!ours(origin)||permission==='fullscreen'||permission==='clipboard-sanitized-write'||permission==='media'&&details?.mediaType==='audio'&&microphone===true);
 own.setPermissionRequestHandler(async(contents,permission,answer,details)=>{
  if(!ours(details.requestingUrl))return answer(true);
  if(permission!=='media')return answer(permission==='fullscreen'||permission==='clipboard-sanitized-write');
  if(details.mediaTypes?.length!==1||details.mediaTypes[0]!=='audio')return answer(false);
  if(microphone===null){
   const choice=await dialog.showMessageBox(setup||undefined,{type:'question',buttons:['Allow','Deny'],defaultId:1,cancelId:1,title:'Voice messages',message:'Allow e-app to use your microphone for voice messages?'});
   microphone=choice.response===0;
  }
  answer(microphone);
 });
}
// ── the build this window is showing (desktop/build-rev.cjs) ─────────────────────────────
// A deploy replaces the server's client bundles. A window that is already open keeps the
// JavaScript it loaded, so a shipped fix keeps looking unshipped until the page is reloaded -
// Owen watched exactly that happen twice on 2026-11-03. The watch compares the rev the document
// in this window was composed from against the rev the server serves now, and offers a reload:
// never a restart, never a modal, and nothing at all when either side cannot be read.
function stopBuildWatch(){
 if(buildWatch)buildWatch.stop();
 buildWatch=null;
}
function startBuildWatch(current,ses,origin){
 stopBuildWatch();
 let host=origin;try{host=new URL(origin).host;}catch{}
 buildWatch=new BuildWatch({
  session:ses,origin,window:current,
  // What this window holds, read out of the document itself: the field the harness injects
  // before the shell boots. A document that states no build (the PIN gate, a 401, a blank
  // window) answers '' and the check stays silent.
  read:()=>current.webContents.executeJavaScript('((window.__AGENT_HARNESS_BOOT__&&window.__AGENT_HARNESS_BOOT__.rev)||"")'),
  // The current bundle, in place: the same window and the same PIN session, so there is nothing
  // to sign in to. BuildWatch's own reload bypasses the cache (desktop/build-rev.cjs).
  notify:value=>{if(win===current&&!current.isDestroyed())current.webContents.send('client:build',{...value,server:host});}
 });
 buildWatch.window=current;buildWatch.start();
 const watch=buildWatch;current.once('closed',()=>{if(buildWatch===watch)stopBuildWatch();});
 return buildWatch;
}
async function initializeCompany(){
 const {AccountClient,companySession,publicAccount,API_ORIGIN}=await import('./vendor/launcher/account-client.mjs');
 const testAPI=development?process.env.E_SERVER_ACCOUNTS_TEST_ORIGIN:null;
 // The e-server list lives on the same accounts service, so it speaks to the same origin the
 // sign-in does - including a development fixture's loopback origin.
 accountsOrigin=testAPI||API_ORIGIN;
 if(testAPI){const address=new URL(testAPI);if(address.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(address.hostname))throw Error('The test account service must be loopback HTTP.');}
 const accounts=new AccountClient({client:'e-server/'+VERSION,...(testAPI?{baseUrl:testAPI}:{} )});
 const microsoftAccount=new CompanyMicrosoft({accounts,openExternal:url=>shell.openExternal(externalURL(url)),log:{append(){}}});
 const options={safeStorage};
 company=new CompanyAccount({client:accounts,toSession:companySession,publicAccount,
  hydrateAccount:account=>hydratePicture(account,{request:fetch,nativeImage}),file:path.join(HOME,'company.enc'),
  vault:{writeEncrypted:(file,value)=>vault.writeEncrypted(file,value,options),readEncrypted:file=>vault.readEncrypted(file,options),remove:vault.remove},
  microsoft:signal=>microsoftAccount.signIn(()=>{},signal),provider:(provider,signal)=>providerSignIn(accounts,provider,{signal,openExternal:url=>shell.openExternal(externalURL(url))}),changed:accountChanged});
 return accounts;
}
// ── the account-scoped list of e-servers (Owen, 2026-11-03) ──────────────────────────────
// "when you login, before you connect to any e-server, there should be an intermediary view
// where users can select which e-server instance they want to connect to." So afterCompany no
// longer connects to the last server: it opens the list. `config.server` survives as THIS
// machine's memory of the last server, and that is all it is now - the list is the account's.
// It is still offered, quietly, in the list's error state: the client's job is to reach your
// server, and a read of the accounts service failing must not be a locked door.
function connectionsClient(){
 if(!accountsOrigin)throw Error('The Easter Company account service is not ready yet.');
 return new Connections({origin:accountsOrigin,development,credential:companyToken});
}
function serve(next){state={...state,servers:{...state.servers,...next}};publish({});}
// ── the account's INSTANCES (Owen, 2026-11-09) ───────────────────────────────────────────────
// The first screen after sign-in is the instance menu, and this is its half of the account
// service: the instances the account owns or belongs to, the plans a new one may be bought on,
// and the actions (create, delete, leave). The transport is desktop/instances.cjs;
// this process is where the Company token lives, so the renderer names an instance and never a
// credential. `available:false` is the service saying it has not shipped the plane yet; the list
// then falls back to the account's connections and the create button says why it cannot be used.
function instancesClient(){
 if(!accountsOrigin)throw Error('The Easter Company account service is not ready yet.');
 return new Instances({origin:accountsOrigin,development,credential:companyToken});
}
function serveInstances(next){state={...state,instances:{...state.instances,...next}};publish({});}
//: One poll for the whole window, started by a pending row and stopped when none is left.
const instancePoller=createInstancePoller({refresh:()=>{void refreshInstances();}});
function servePlans(next){state={...state,plans:{...state.plans,...next}};publish({});}
// THIS DEVICE'S COPY OF THE LIST, per account: it is on screen at once, and while the service cannot
// be reached. Private to this user, and removed when the person signs out.
const LIST_FILE=path.join(HOME,'e-servers.json');
async function savedLists(){try{return JSON.parse(await fs.readFile(LIST_FILE,'utf8'))||{};}catch{return {};}}
let listWrite=Promise.resolve();
function keepList(account,list){
 return listWrite=listWrite.then(async()=>{
  const all=await savedLists();
  if(list)all[account]={at:list.at,rows:list.rows};else if(all[account])delete all[account];else return;
  await fs.mkdir(HOME,{recursive:true,mode:0o700});
  const tmp=path.join(HOME,'e-servers-'+crypto.randomUUID()+'.tmp');
  await fs.writeFile(tmp,JSON.stringify(all),{mode:0o600});await fs.rename(tmp,LIST_FILE);
 }).catch(()=>{});
}
let listTurn=0;
async function refreshInstances(){
 if(!company?.authorized())return {ok:false,error:'Sign in first.'};
 const account=String(company.key()),turn=++listTurn;
 // Only the newest question may answer, and only for the person who is still signed in.
 const current=()=>turn===listTurn&&company?.authorized()&&String(company.key())===account;
 if(!(state.instances.account===account&&state.instances.at)){
  // The wait is on screen before the disk is read.
  if(state.instances.state!=='loading')serveInstances(beginList(state.instances,account,null));
  const saved=savedList(await savedLists(),account);
  if(!current())return {ok:false,error:'superseded'};
  serveInstances(beginList(state.instances,account,saved));
 }else serveInstances(beginList(state.instances,account,null));
 try{
  const answer=await bounded(instancesClient().list(),SERVER_LIST_WATCHDOG_MS,'Your instances');
  if(!current())return {ok:false,error:'superseded'};
  serveInstances(answeredList(account,answer.instances));
  void keepList(account,state.instances);
  // A JUST-PAID INSTANCE ACTIVATES ON THE SERVICE'S WORD, which arrives at the webhook, not at
  // the browser that paid. While any row is `pending`, keep reading on a bounded interval; the
  // poller stops itself the moment none is, and every observation comes from this same read.
  instancePoller.observe(state.instances.rows);
  return {ok:true};
 }catch(error){
  if(!current())return {ok:false,error:'superseded'};
  instancePoller.observe([]);
  serveInstances(failedList(state.instances,error));
  if(error.code==='instances_unavailable')return {ok:false,error:error.message,available:false};
  return {ok:false,error:error.message||'unreachable'};
 }
}
// THE PLANS ARE READ WHEN THE CREATE PAGE IS OPENED, not on every list paint: a price list is
// only useful to a person who is about to buy, and the catalogue is configuration that can be
// absent. `configured:false` is the honest answer, and the page states it instead of offering a
// plan it cannot sell.
async function refreshPlans(){
 servePlans({loaded:false,error:''});
 try{
  const answer=await bounded(instancesClient().plans(),SERVER_LIST_WATCHDOG_MS,'The instance plans');
  servePlans({loaded:true,configured:answer.configured,mode:answer.mode,error:'',
   usage:answer.usage||[],usageNote:answer.usageNote||'',changesPaused:answer.changesPaused||'',outside:answer.outside||null,
   rows:(answer.plans||[]).map(row=>({...row,price:priceLabel(row.monthlyPence,row.currency)}))});
  return {ok:true};
 }catch(error){
  servePlans({loaded:true,configured:false,mode:null,rows:[],error:error.message||'The plans could not be loaded.'});
  return {ok:false,error:error.message||'unreachable'};
 }
}
/** The plan's price as the create page prints it. The amount is the service's; this only
 *  formats it, and an amount it does not have is never invented. */
function priceLabel(amount,currency){
 if(!Number.isFinite(amount))return '';
 try{return new Intl.NumberFormat(undefined,{style:'currency',currency:currency||'GBP',
  minimumFractionDigits:amount%100?2:0}).format(amount/100)+' / month';}catch{return '';}
}
/** Show a payment page in this app and wait for the person to finish or close it. */
async function pay(address){
 const window=setupWindow();
 publish({paying:true});
 try{return await openPayment(window,address);}
 finally{publish({paying:false});await refreshInstances();}
}
async function createInstance({displayName,plan,spending,timezone,coupon,outsideAccess}={}){
 // NOTHING EXISTS UNTIL IT IS PAID (Owen, 2026-12-29). The payment creates the server, on the service:
 // from here on it is only watched, and leaving changes nothing.
 const answer=await instancesClient().create({displayName,plan,spending,timezone,coupon,outsideAccess});
 const payment=answer.checkout?await pay(answer.checkout):'';
 if(payment==='done'){instancesClient().bought(answer.instance);await refreshInstances();}
 // Closed by hand, perhaps just after paying: look again shortly.
 else for(const wait of [8000,30000])setTimeout(()=>{void refreshInstances();},wait).unref();
 return {ok:true,instance:answer.instance,payment,warning:answer.warning||null};
}
async function changePlanInstance(id,planKey){
 const row=await instancesClient().changePlan(id,planKey);
 await refreshInstances();
 return {ok:true,instance:row};
}
/** The card is typed on Stripe's own page (desktop/payment.cjs), which this app cannot read. */
async function paymentMethodInstance(id){
 return {ok:true,payment:await pay(await instancesClient().paymentMethod(id))};
}
/** Keep a server that is going to be deleted. One already switched off needs its plan paid again. */
async function undoDeleteInstance(id){
 const page=await instancesClient().undo(id);
 const payment=page?await pay(page):'';
 await refreshInstances();
 return {ok:true,payment};
}
async function deleteInstance(id){
 const row=(state.instances.rows||[]).find(item=>item.id===id);
 const name=row?row.displayName:'this instance';
 // ALREADY GOING TO BE DELETED: Delete now deletes it at once (Owen, 2026-12-24).
 if(row&&row.deletion&&row.deletion.scheduledFor){
  const now=await dialog.showMessageBox(setup||win||undefined,{type:'warning',buttons:['Cancel','Delete now'],
   defaultId:0,cancelId:0,message:'Delete '+name+' now?',
   detail:'Its plan ends now, and the rest of this month is not refunded. Any open bills are paid with its card. '+
    'Everything on it, including its Media, is deleted for good. No backup is kept.'});
  if(now.response!==1)return {ok:false,cancelled:true};
  await instancesClient().removeNow(id);
  await removeConnectionRow(row.origin).catch(()=>{});
  await refreshInstances();
  return {ok:true,deleted:true,deletion:{scheduledFor:null},instance:null};
 }
 const ends=row&&row.billing&&row.billing.currentPeriodEnd?new Date(row.billing.currentPeriodEnd):null;
 const choice=await dialog.showMessageBox(setup||win||undefined,{type:'warning',buttons:['Cancel','Delete e-server'],
  defaultId:0,cancelId:0,message:'Delete '+name+'?',
  detail:(ends&&Number.isFinite(ends.getTime())
   ?'It keeps running until the period you paid for ends on '+ends.toLocaleDateString()+', then switches off.'
   :'If a paid period remains, it keeps running until that ends, then switches off. Without one it is deleted straight away.')+
   ' You can undo this until 24 hours after it switches off. Then everything on it, including its Media, is deleted for good.'});
 if(choice.response!==1)return {ok:false,cancelled:true};
 const answer=await instancesClient().remove(id);
 // A deleted instance is no longer a place to connect to either: drop the local row too.
 if(answer.deleted&&row)await removeConnectionRow(row.origin).catch(()=>{});
 await refreshInstances();
 return {ok:true,deleted:answer.deleted,deletion:answer.deletion,instance:answer.instance};
}
async function leaveInstance(id){
 const row=(state.instances.rows||[]).find(item=>item.id===id);
 const name=row?row.displayName:'this instance';
 const choice=await dialog.showMessageBox(setup||win||undefined,{type:'warning',buttons:['Cancel','Leave'],
  defaultId:0,cancelId:0,message:'Leave '+name+'?',
  detail:'Your files on it are deleted for good. Your messages, and anything you added to Media, stay.'});
 if(choice.response!==1)return {ok:false,cancelled:true};
 await instancesClient().leave(id);
 if(row)await removeConnectionRow(row.origin).catch(()=>{});
 await refreshInstances();
 return {ok:true};
}
/** Remove the account's connection row for an origin, if it has one. Best effort: the instance
 *  action already succeeded, and a stale local row must not turn it into an error sentence. */
async function removeConnectionRow(origin){
 const row=(state.servers.rows||[]).find(item=>item.origin===origin);
 if(!row)return;
 await connectionsClient().remove(row.id);
 await refreshServers();
}
// ── the account's theme, and this window's first paint (ticket c28be1de) ─────────────────────
// Owen, 2026-11-05: "user settings should be global and the same rules apply across all
// interfaces". The account's own settings document is the store, every interface reads it, and the
// client's own window is an interface: `GET /v2/accounts/settings` on the accounts service the
// sign-in already uses, read HERE because the Company session lives here and `companyToken()` is
// the one door to it (desktop/company.cjs states the rule) - so the token never reaches a
// renderer and the renderer never names an address. It is never read from a connected e-server: that service translates the same
// document for its own pages, and a second store is the defect, not the fix.
//
// THE ANSWER IS PUBLISHED, so the open window repaints in the frame that learns it, and CACHED, so
// the NEXT launch's first painted frame already carries it (desktop/theme.cjs, and the synchronous
// read in desktop/preload.cjs that desktop/theme-shell.js takes at parse time).
//
// A READ THAT FAILS CHANGES NOTHING ON SCREEN. The last known answer stands - the cache, or the OS
// before the account has ever answered - because a theme is not worth an error sentence over a
// person's account card, and a wrong palette is the one outcome this whole block exists to avoid.
function themeClient(){
 if(!accountsOrigin)throw Error('The Easter Company account service is not ready yet.');
 return new AccountTheme({origin:accountsOrigin,credential:companyToken});
}
function readAccountTheme({force=false}={}){
 if(!company?.authorized()||!accountsOrigin)return Promise.resolve(themePreference);
 if(themeReading)return themeReading;
 // The bound is the FOCUS path's, not the account's: a sign-in always asks (there is nothing
 // more certainly new than the document of the person who just signed in), and a window that
 // comes back into the light asks at most once per THEME_REFRESH_MIN_MS.
 if(!force&&Date.now()-themeRefreshAt<THEME_REFRESH_MIN_MS)return Promise.resolve(themePreference);
 if(!force)themeRefreshAt=Date.now();
 themeReading=(async()=>{
  try{
   const answer=await bounded(themeClient().read(),SERVER_LIST_WATCHDOG_MS,'The account theme');
   if(answer.preference!==themePreference){
    themePreference=answer.preference;
    await writeThemeCache(THEME_CACHE,themePreference);
    publish({});
   }
  }catch{/* the last known answer stands; see above */}
  finally{themeReading=null;}
  return themePreference;
 })();
 return themeReading;
}
// A READ THAT NEVER ANSWERS MUST NOT HOLD THE SCREEN IN `loading`.
// Owen, 2026-11-04: the e-server list is bare 60-70% of the time after signing out and back in —
// no rows, no Add control, no sentence. The client's request carries its own timeout, but this
// function awaits more than a fetch: a session read, one retry and whatever the transport does all
// end here, and any of them failing to settle leaves the published state at `loading` for ever.
// So the wait is bounded once more and answered in the service's own vocabulary — a timeout the
// view draws as an error with Retry, never silence and never a success.
const SERVER_LIST_WATCHDOG_MS=15000;
function bounded(promise,ms,what){
 let timer=null;
 return Promise.race([
  promise.then(value=>({value})),
  new Promise(resolve=>{timer=setTimeout(()=>resolve({timedOut:true}),ms);}),
 ]).then(result=>{
  if(timer!==null)clearTimeout(timer);
  if(result.timedOut)throw Object.assign(Error(what+' did not answer in time.'),{code:'timeout'});
  return result.value;
 });
}
async function refreshServers(){
 const fallback=home();
 serve({state:'loading',error:'',fallback});
 try{
  let answer=await bounded(connectionsClient().list(),SERVER_LIST_WATCHDOG_MS,'The e-servers list');
  // ONE migration, once, for a client that already knew a server: without it an upgrade would
  // land an existing person on an empty list and lose the only address they had.
  if(!answer.connections.length&&fallback&&!config.connectionMigrated){
   config.connectionMigrated=true;
   try{await connectionsClient().add({origin:fallback});answer=await connectionsClient().list();}catch{}
   await save();
  }
  serve({state:answer.connections.length?'ready':'empty',rows:answer.connections,limit:answer.limit||0,error:'',fallback});
  return {ok:true};
 }catch(error){
  // A failed read keeps the last list on screen: an unstable connection must not empty it.
  serve({state:'error',error:error.message||'Your e-servers could not be loaded.',fallback});
  return {ok:false,error:error.message||'unreachable'};
 }
}
async function refreshTailnet(){
 state={...state,tailnet:{state:'loading',rows:state.tailnet?.rows||[]}};publish({});
 try{
  const answer=await tailnet.discover();
  state={...state,tailnet:{state:answer.state,rows:answer.rows}};
 }catch{
  state={...state,tailnet:{state:'empty',rows:[]}};
 }
 publish({});
}
async function openServers(){
 dexter?.leave();
 if(!company?.authorized()){accountChanged();return;}
 handOver();
 // The account's theme is read on the way in, so the list and the card are never painted in the
 // wrong palette while the person looks at them.
 void readAccountTheme();
 publish({phase:'setup',view:'servers',title:'Your e-servers.',message:'Choose an e-server to connect to. Or create your own.',error:''});
 // THE CONNECTION STEPS ASIDE FOR THE CHOOSER (setupWindow() enforces it for every caller).
 deliverPlayer();
 setupWindow();await Promise.all([refreshServers(),refreshInstances(),refreshTailnet()]);
}
/**
 * Is there an e-server at this address? The service's own liveness answer (`/healthz`, the path
 * scripts/deploy.sh polls) is the check, bounded, and it names nothing about the person: a wrong
 * address gets one sentence rather than a spinner. `/healthz` answers `ok`.
 *
 * NOT `probe`: that name is already the UPDATER's (it asks GitHub for the latest client version),
 * and a second declaration of one name in this module silently replaced the first - which is how
 * `addServer` came to compare a server's health against "1.0.10". tests/main-shape.test.cjs now
 * fails on any duplicated top-level name.
 */
function probeServer(origin,timeout=8000){
 return new Promise(resolve=>{
  let url;try{url=new URL('/healthz',origin);}catch{return resolve(null);}
  const lib=url.protocol==='http:'?http:https;
  const request=lib.get(url,{timeout,headers:{[HEADER]:CLIENT}},response=>{
   let body='';response.setEncoding('utf8');
   response.on('data',chunk=>{if(body.length<64)body+=chunk;});
   response.on('end',()=>resolve({status:response.statusCode,body:body.trim()}));
  });
  request.on('error',()=>resolve(null));
  request.on('timeout',()=>{request.destroy();resolve(null);});
 });
}
const roads=require('./road.cjs');
/** The open server's public address, which is what it is called everywhere; `config.server` is the road to it. */
function home(){return config.home||config.server||'';}
/** Whether an e-server answers there in time. The timeout of a request does not cover a name that never resolves. */
async function answers(origin,ms){
 let url;try{url=serverOrigin(origin,{development});}catch{return false;}
 let timer;const late=new Promise(done=>{timer=setTimeout(()=>done(null),ms);});
 const answer=await Promise.race([probeServer(url,ms),late]);clearTimeout(timer);
 return answer?.status===200&&/^ok/i.test(answer.body);
}
/** Nothing in the open page would be lost by loading it again: no work, no sound, nothing typed and not sent. */
async function safeToReload(){
 const current=win;
 if(!current||current.isDestroyed()||current.webContents.isLoading()||!current.webContents.getURL().startsWith(config.server+'/')||current.webContents.isCurrentlyAudible()||await unfinished(current))return false;
 const typed="[...document.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=search],input[type=password],[contenteditable=true],[contenteditable=\"\"]')].some(e=>(e.isContentEditable?e.textContent:(e.value!==e.defaultValue||e===document.activeElement)&&e.value).trim?.())||[...document.querySelectorAll('video,audio')].some(e=>!e.paused)";
 const asked=current.webContents.mainFrame.framesInSubtree.map(frame=>frame.executeJavaScript(typed).catch(()=>false));
 return !(await Promise.race([Promise.all(asked),new Promise(done=>setTimeout(()=>done([true]),2000))])).includes(true);
}
/** The open window goes on over the other address: the same session, so no PIN, and the same place in the app. */
async function takeRoad(to){
 const current=win,from=config.server,session=activeSession;
 if(!current||current.isDestroyed()||!session||to===from)return;
 const [held]=await session.cookies.get({name:'sec_session',url:from}).catch(()=>[]);
 if(held)await session.cookies.set({url:to,name:'sec_session',value:held.value,httpOnly:true,secure:to.startsWith('https:'),sameSite:'lax',
  ...(held.expirationDate?{expirationDate:held.expirationDate}:{})});
 const inShell=shellAttach.isShell(current.webContents.getURL(),from);
 const inside=inShell?await current.webContents.executeJavaScript("new URL([...document.querySelectorAll('iframe')].find(e=>!e.hidden&&e.getClientRects().length)?.src||'about:blank').searchParams.get('route')||''").catch(()=>''):'';
 if(win!==current||current.isDestroyed()||config.server!==from)return;
 config.server=to;
 startBuildWatch(current,session,to);
 const address=held&&inShell?shellAttach.shellURL(to)+(/^[a-z][a-z-]{0,40}$/.test(inside)?'&route='+inside:''):to+'/';
 await loadServerPage(current,address).catch(()=>{}); // did-fail-load says why
}
const roadWatch=new roads.RoadWatch({rows:()=>state.instances.rows,home:()=>win&&company?.authorized()?home():'',road:()=>config.server,answers,
 quiet:()=>!!win&&!win.isDestroyed()&&(!win.isFocused()||Date.now()-activity>roads.QUIET_MS),safe:safeToReload,take:takeRoad});
async function addServer({origin,label}={}){
 const normalized=serverOrigin(origin,{development});
 const answer=await probeServer(normalized);
 if(!answer||answer.status!==200||!/^ok/i.test(answer.body))throw Error('No e-server answered at that address.');
 const row=await connectionsClient().add({origin:normalized,label});
 await refreshServers();
 return {ok:true,row};
}
async function removeServer(id,label){
 const name=label||'this e-server';
 const choice=await dialog.showMessageBox(setup||win||undefined,{type:'warning',buttons:['Cancel','Remove'],defaultId:0,cancelId:0,message:'Remove '+name+' from your list?',detail:'The server itself is not changed. You can add it again with its address.'});
 if(choice.response!==1)return {ok:false,cancelled:true};
 try{await connectionsClient().remove(id);}catch(error){serve({state:'ready',error:error.message});return {ok:false,error:error.message};}
 await refreshServers();
 return {ok:true};
}
/**
 * Connect to one e-server origin. The list's rows, a connection link and the tray all arrive
 * here, so the confirmation, the restart-on-switch and the record of "this was the server you
 * used" live in one place. The PIN is the SERVER's question, asked by the server's own gate the
 * moment this window loads it - the app never holds, asks for or forwards a PIN.
 */
let wakeTurn=0;
/** Wake the server behind an origin, if it is one of ours and asleep. False: the person moved on. */
async function wakeServer(origin){
 const turn=++wakeTurn,account=company.key();
 const row=(state.instances.rows||[]).find(item=>item.origin===origin);
 if(!row)return true;
 try{
  return await instancesClient().awake(row.id,{
   onWaking:()=>publish({waking:origin}),
   current:()=>turn===wakeTurn&&!!company?.authorized()&&company.key()===account});
 }finally{if(turn===wakeTurn)publish({waking:''});}
}
/** The server behind the open window went to sleep and the person is back (desktop/asleep.cjs).
 *  Everything happens in that window: it is woken, and true means it answers. */
async function wakeOpenServer(){
 const origin=home();
 if(!(state.instances.rows||[]).some(row=>row.origin===origin))await refreshInstances();
 if(!await wakeServer(origin))return false;
 for(let i=0;i<20;i++){ // the address follows the server by a moment
  if((await probeServer(origin))?.status===200){if(config.server!==origin&&!await answers(config.server,4000))await takeRoad(origin);return true;}
  await new Promise(done=>setTimeout(done,1500));
 }
 return false;
}
const asleepScreen=require('node:fs').readFileSync(path.join(__dirname,'asleep-screen.js'),'utf8').trim();
/** A page that was itself answered "asleep" has nothing under the screen: it is loaded again. */
function reloadAsleepFrames(window,lost){
 if(lost.has('main'))return void window.loadURL(config.server.replace(/\/+$/,'')+'/').catch(()=>{});
 for(const frame of window.webContents.mainFrame.framesInSubtree)if(lost.has(frame.url))frame.reload();
}
/** The window somebody is looking at, for a question to belong to. */
function onScreen(){return [setup,win].find(window=>window&&!window.isDestroyed()&&window.isVisible());}
/** Whether leaving the open server would lose something: a transfer, a shared screen, or a page that says so. */
async function unfinished(window){
 if(downloads||captureGranted)return true;
 const code="(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})()";
 const asked=window.webContents.mainFrame.framesInSubtree.map(frame=>frame.executeJavaScript(code).catch(()=>false));
 return (await Promise.race([Promise.all(asked),new Promise(done=>setTimeout(()=>done([]),2000))])).includes(true);
}
/** End the open server's connection and window. The app goes on: the list, or the next server, is shown after it. */
function leaveServer(){
 roadWatch.stop();
 dexter?.leave();
 const current=win;
 library?.stop();
 if(current){stopFeed('left this e-server');if(!current.isDestroyed())current.destroy();}
 win=null;windowAccount=null;activeSession=null;chooserHides=null;serverPlays=null;requests.clear();captureGranted=false;
}
/** The open server again, from its own front door. The list stays until the page is there, so that something is always
 *  on screen; a page that takes over from this one while it loads is no failure. */
async function reenter(){
 const current=win;
 await forgetPin();
 config.server=await roads.choose(state.instances.rows,home(),answers);
 if(win!==current||current.isDestroyed())return false;
 try{await loadServerPage(current,config.server.replace(/\/+$/,'')+'/?entry='+Date.now());}
 catch{return false;} // did-fail-load has said why, on the list
 if(win===current)showWindow(current);
 return true;
}
async function connectTo(value,{chosen=false}={}){
 const origin=serverOrigin(value,{development});
 if(chosen){startHidden=false;resumeShow=null;resumeWorkspace=null;}
 if(!await wakeServer(origin))return {ok:false,cancelled:true};
 const row=(state.servers.rows||[]).find(item=>item.origin===origin),own=(state.instances.rows||[]).find(item=>item.origin===origin);
 if(own)void instancesClient().opened(own.id);
 // CHOOSING A SERVER IS A NEW ENTRY, NOT A WINDOW TO UNHIDE. A remembered PIN session used to
 // make this branch show the cached dashboard: measured 2026-11-12, the window had a valid
 // session and no PIN was asked. Forget it and reload through the server's gate.
 if(win&&origin===home()){dexter?.leave();return {ok:await reenter(),same:true,reentered:true};}
 // ANOTHER SERVER OPENS IN THIS RUN OF THE APP. It used to restart the app, which then opened the list again and left
 // the person to choose a second time (Owen, 2026-12-31).
 if(win&&await unfinished(win)){
  const choice=await dialog.showMessageBox(onScreen(),{type:'warning',buttons:['Stay','Switch server'],defaultId:0,cancelId:0,message:'Switch your e-server connection?',detail:'The open e-server has unsaved work or an active transfer.'});
  if(choice.response!==1)return {ok:false,cancelled:true};
 }
 switching=true;
 try{
  if(win)leaveServer();
  config.home=config.server=origin;await save();
  if(row)void connectionsClient().touch(row.id).catch(()=>{});
  await connect();
 }finally{switching=false;}
 return {ok:true};
}
async function afterCompany(){
 if(!company.authorized())return;
 resumeNodes();
 // A sign-in is the one moment the account's document is certainly this person's and certainly
 // new: read it before the window is built, so the cached answer is in place for the next launch
 // and the published one arrives with the first state this window receives.
 void readAccountTheme({force:true});
 if(pendingLink){const target=pendingLink;pendingLink=null;publish({phase:'setup',view:'servers',title:'Your e-servers.',error:''});setupWindow();await receiveLink(target,true);return;}
 await openServers();
}
async function save(){await fs.mkdir(HOME,{recursive:true,mode:0o700});const tmp=path.join(HOME,'settings-'+crypto.randomUUID()+'.tmp');await fs.writeFile(tmp,JSON.stringify(config),{mode:0o600});await fs.rename(tmp,path.join(HOME,'settings.json'));}
// ── this install's device identity (see DEVICE_FILE above) ─────────────────────────────────────
// GENERATED ONCE, KEPT FOREVER, and handed to the publisher in the connected window: a reconnect, a
// restart and a release all keep the same id, so the dashboard groups this machine under its
// person and never mistakes it for a different client. A file that cannot be written still yields
// an identity for this run (an unwritable HOME must not mean "no feed"), it is just not stable.
// ── THE LIVE USER FEED: one socket per connected document ────────────────────────────────────
// Owen, 2026-11-06. The socket lives HERE because this process owns the connection and holds the
// session: the server resolves the account from the `sec_session` cookie on the upgrade itself, and
// this is the one place that cookie is already in hand (the app's own cookie jar, for the server
// this window is on). The DEVICE stays in the renderer — it is the only process with a camera —
// and the two halves talk through four messages: state, grab, frame, gone.
//
// A DOCUMENT IS AN EPOCH. The feed starts when the connected window finishes loading a document and
// stops when that document navigates away or the window closes, so a reload (the PIN gate handing
// over to the real page) is a new socket and therefore a new epoch, and no report from the old one
// can be applied to the new one.
const MEDIA_ANSWER_TIMEOUT_MS=120000;   // a person may look at the question for a while
const FRAME_TIMEOUT_MS=5000;            // one tick's answer: a slow renderer drops a frame

/** EVERY `[live-feed]` LINE, ON DISK. Started from the desktop launcher the app's console is
 * invisible, so a socket that dropped every seven seconds on 2026-11-06 left nothing to read and
 * the only account of it was the server's. One file per install, trimmed once per run when it has
 * grown past a megabyte, and never a throw: logging must not be able to stop a feed. */
const FEED_LOG_MAX_BYTES = 1024 * 1024;
let feedLogTrimmed = false;
function feedLogPath(){ try { return path.join(app.getPath('userData'), 'live-feed.log'); } catch { return ''; } }
function feedLog(line){
 const file = feedLogPath();
 if(!file) return;
 const text = new Date().toISOString() + ' ' + String(line) + '\n';
 const append = () => { fs.appendFile(file, text).catch(() => {}); };
 if(feedLogTrimmed){ append(); return; }
 feedLogTrimmed = true;
 fs.stat(file).then(info => (info.size > FEED_LOG_MAX_BYTES ? fs.writeFile(file, '') : null)).catch(() => {}).finally(append);
}

/** THE CAMERA'S OWN WINDOW. A media stream belongs to a document, and the e-server UI is
 * server-rendered — so a camera opened by the page a person is reading dies every time they click
 * a link (Owen, 2026-11-06: "every time I switch page my web cam turns off and comes back on").
 * The device therefore lives in this hidden window, which loads desktop/capture.html once and is
 * never navigated, and the visible window is free to reload as often as it likes.
 *
 * Measured before it was built: a hidden BrowserWindow with `show:false` and
 * `backgroundThrottling:false` held getUserMedia and produced a real 640x480 JPEG on every grab
 * for nine seconds (2026-11-06, /tmp/captest: `hidden=true visible=false`, frames 6554-9142 bytes).
 * It is created on the first feed, never shown, and destroyed with the app.
 */
const captureFile=path.join(__dirname,'capture.html');
let captureWindow=null,captureReady=null;
async function feedCaptureWindow(){
 if(!activeSession)return null;                 // no connection, so no feed to publish
 if(captureWindow&&!captureWindow.isDestroyed()&&captureReady){await captureReady;return captureWindow;}
 if(captureWindow&&!captureWindow.isDestroyed()){await captureReady;return captureWindow;}
 captureWindow=new BrowserWindow({show:false,width:320,height:240,focusable:false,skipTaskbar:true,
  title:'e-app camera',
  webPreferences:{session:activeSession,preload:path.join(__dirname,'capture-preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,backgroundThrottling:false}});
 captureWindow.setMenu(null);captureWindow.setMenuBarVisibility(false);
 captureWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 captureWindow.on('closed',()=>{captureWindow=null;captureReady=null;});
 captureReady=new Promise(resolve=>{
  const done=()=>resolve();
  captureWindow.webContents.once('did-finish-load',done);
  setTimeout(done,5000);                            // a load that fails must not hang the feed
  captureWindow.loadFile(captureFile).catch(()=>{});
 });
 await captureReady;
 return captureWindow;
}
/** The capture document's own door, the same shape as `remote()`: this window, this file. */
function captureRequest(event){
 if(!captureWindow||captureWindow.isDestroyed()||event.sender!==captureWindow.webContents)throw Error('This request did not come from the camera window.');
 if(event.senderFrame&&event.senderFrame.url!==pathToFileURL(captureFile).href)throw Error('This request did not come from the camera document.');
}
/** The feed's channels answer the camera window, and still answer the server page if it ever asks. */
function feedSender(event){
 if(captureWindow&&!captureWindow.isDestroyed()&&event.sender===captureWindow.webContents){captureRequest(event);return;}
 remote(event);
}

/** Opens a socket to an e-server with a node's own token or the connection's PIN session cookie. */
function serverSocket(url,signIn){
 // Electron 44's WebSocket (undici) takes the handshake's headers as its second argument, which is
 // what lets the socket present a cookie that belongs to the app's jar rather than the page's.
 return new WebSocket(url,{headers:socketHeaders(signIn)});
}
// ── THE SERVERS THIS DESKTOP IS A DEXNET NODE OF ────────────────────────────────────────────────
// One credential per account and server, encrypted by the OS keyring, so the node serves from the
// moment the account is restored: before a PIN, behind a locked window, or on another server's page.
// Without a keyring they are kept for this run only.
// A server this desktop has left is {token,leaving} here until it has been told.
let nodeCredentials={};
async function keepNodes(account,origin,token){
 const rows={...nodeCredentials[account]};
 if(origin===null)for(const key of Object.keys(rows))delete rows[key];
 else if(token)rows[origin]=token;else delete rows[origin];
 nodeCredentials={...nodeCredentials,[account]:rows};
 const saved={...config.dexNodes};
 if(Object.keys(rows).length&&persistent())saved[account]=safeStorage.encryptString(JSON.stringify(rows)).toString('base64');else delete saved[account];
 config.dexNodes=saved;await save();
}
function resumeNodes(){
 if(!dexter||!company?.authorized())return;
 const account=company.key(),saved=config.dexNodes?.[account];
 if(!nodeCredentials[account]&&saved&&persistent()){
  try{nodeCredentials={...nodeCredentials,[account]:JSON.parse(safeStorage.decryptString(Buffer.from(saved,'base64')))};}
  catch(error){console.error('[Dexter] node credentials:',error.name);}
 }
 dexter.resume(nodeCredentials[account]||{});
}
async function sessionCookie(){
 try{
  if(!activeSession||!config.server)return '';
  const rows=await activeSession.cookies.get({name:'sec_session',url:config.server});
  return rows&&rows[0]?String(rows[0].value||''):'';
 }catch{return '';}
}
// ── ONE DOCUMENT LOAD PER CONNECTION (ticket 2ce8df20) ──────────────────────────────────────────
// The connected window shows the instance's own `/shell` — the server's document, with its bar in
// `#shell-bar` and its content in `<iframe id="shell-frame">` — and every navigation after that
// happens inside that frame. The decision lives in desktop/shell-attach.cjs; this is only the wiring:
// the FIRST load of a connection, the moment the PIN cookie arrives (the server's gate handing over),
// and nothing else. There is no poll here and no copy of the bar's state: the bar inside the shell is
// the server document's own.
const attachedTo=new WeakSet();
async function attachShell(current){
 if(!current||current.isDestroyed()||win!==current||!config.server)return;
 try{
  const state=await shellAttach.attach({window:current,origin:config.server,cookie:sessionCookie,load:loadServerPage});
  if(state==='loading')attachedTo.add(current);
 }catch(error){explain('Could not open your e-server dashboard',error);}
}
/** The document a connection opens with: the shell when this window already holds the PIN session,
 *  the server's own gate when it does not (the PIN is the SERVER's question). */
const startURL=async current=>{
 const url=await shellAttach.startURL({origin:config.server,cookie:sessionCookie,window:current});
 // A FRESH DOCUMENT, NOT A RESTORED ONE. Chromium can bring back the previous page's DOM and
 // form state for the same URL (measured 2026-11-12: a hung "Unlocking..." screen survived an
 // app restart while the cookie had already been forgotten). The entry token makes the gate a
 // new navigation every time, so the PIN screen is the server's current document.
 const base=String(config.server||'').replace(/\/+$/,'')+'/';
 return url===base?base+'?entry='+Date.now():url;
};
function tellFeed(window,channel,...args){try{if(window&&!window.isDestroyed())window.send(channel,...args);}catch{}}
/** Resolve the one pending camera question with an answer (or with nothing, when it is dropped). */
function answerStates(states){
 const pending=feedAnswer;
 feedAnswer=null;
 if(!pending)return;
 clearTimeout(pending.timer);
 pending.resolve(states&&typeof states==='object'?states:{});
}
/** The renderer's answer to the camera question; no answer leaves both channels where they are. */
function rendererStates(window){
 return new Promise(resolve=>{
  if(!window||window.isDestroyed())return resolve({});
  const pending={resolve,timer:null};
  pending.timer=setTimeout(()=>{
   if(feedAnswer===pending)feedAnswer=null;
   resolve({});
  },MEDIA_ANSWER_TIMEOUT_MS);
  if(pending.timer.unref)pending.timer.unref();
  feedAnswer=pending;
  tellFeed(window,'client:feed-begin');
 });
}
/** One frame from the renderer, or null: the request answers once and every wait is bounded. */
function rendererFrame(window){
 return new Promise(resolve=>{
  if(!window||window.isDestroyed())return resolve(null);
  const id=crypto.randomUUID();
  const timer=setTimeout(()=>{feedGrabs.delete(id);resolve(null);},FRAME_TIMEOUT_MS);
  if(timer.unref)timer.unref();
  feedGrabs.set(id,frame=>{clearTimeout(timer);resolve(frame);});
  tellFeed(window,'client:feed-grab',id);
 });
}
/** The device is opened from the permission screen, BEFORE the person is let in, so an operating
 *  system dialog that appears while it opens has the screen behind it — blurred, per Owen,
 *  2026-11-06: "if there is an os pop-up active waiting for the allow/deny permissions
 *  confirmation then the screen should blur out until the dialogue is interacted with and
 *  complete". */
async function openDeviceFromScreen(){
 const host=await feedCaptureWindow();
 if(!host)return {};
 try{return await rendererStates(host);}catch{return {};}
}
/** Answering the screen: remember it, open the device while the screen stays up, then let them in. */
async function finishPermission(value){
 const current=win;
 // THE WINDOW'S OWN PHASES (ticket 46c94745). They belong HERE, not beside the constructor: a
 // listener hung on `current` before its declaration throws a temporal-dead-zone ReferenceError
 // inside the client's own `client:connect` handler — measured 2026-11-09, the app then never
 // connected and tests/editor_electron_browser.mjs timed out waiting for its inbox row. A stamp
 // that breaks the thing it measures is worse than no stamp.
 current.webContents.on('did-start-loading',()=>boot('did-start-loading'));
 current.webContents.on('dom-ready',()=>boot('dom-ready'));
 current.webContents.on('did-finish-load',()=>boot('did-finish-load'));
 if(!current||current.isDestroyed()||!config.server)return;
 const allow=value==='allow';
 mediaGrant={camera:allow,microphone:allow};
 let states={};
 if(allow){
  permissionState={state:'os-pending',blurred:true};
  publish({permission:permissionState});
  states=await openDeviceFromScreen();
 }
 // WHAT THE DEVICE ACTUALLY SAID, not what was clicked: an Allow answered by an operating system
 // refusal is a refusal, and it is that answer the relationship remembers.
 const answered=allow&&states&&states.camera==='granted';
 await rememberMediaDecision(home(),answered?'granted':'denied');
 if(!answered)mediaGrant={camera:false,microphone:false};
 permissionState={state:answered?'allowed':'denied',blurred:false};
 publish({permission:permissionState});
 if(!current.isDestroyed())await loadServerPage(current,await startURL(current)).catch(()=>{});
}
/** True when this document must give way to the permission screen (and it has been shown). */
async function permissionScreenNeeded(current){
 if(!config.server||mediaDecision(home()))return false;
 // ALREADY ASKING IS THE ANSWER, NOT ANOTHER LOAD. `loadFile` below finishes with
 // `did-finish-load`, whose handler calls this function again; without this line the screen
 // reloaded itself as fast as it could load (measured 2026-11-06 20:54: ~125 loads a second,
 // resetting the page before a person could click Allow).
 if(showingFile(current,permissionFile))return true;
 if(!(await sessionCookie()))return false;           // the PIN gate is still up: nothing to ask yet
 const present=await fs.stat(permissionFile).then(()=>true).catch(()=>false);
 if(!present)return false;                           // no screen shipped: today's dialog stands
 permissionState={state:'asking',blurred:false};
 publish({permission:permissionState});
 await current.loadFile(permissionFile).catch(()=>{});
 return true;
}
/** True while this window is still showing the connected server's page, not the PIN gate, the
 *  permission screen or about:blank. `startFeed` awaits the device and the capture window; the
 *  document can move in that time, and a feed created afterwards would belong to no page at all. */
function connectedDocument(window){
 try{
  if(!window||window.isDestroyed())return false;
  const at=new URL(window.webContents.getURL());
  // THE CONNECTED DOCUMENT IS THE e-app's OWN CHROME now (ticket a3f30715): a local file carrying
  // the bar and one frame for the instance. It is still "the connected window" - the frame inside
  // it is what the feed's socket and the camera answers belong to.
  if(shellAttach.isShell(at.href,config.server))return true;
  return at.origin===config.server;
 }catch{return false;}
}
async function startFeed(window){
 if(!window||window.isDestroyed()||win!==window)return;
 if(!config.server)return;
 if(!connectedDocument(window))return;              // about:blank, the PIN gate, the permission screen
 const cookie=await sessionCookie();
 // A PAGE LOAD IS NOT A NEW CONNECTION. The socket belongs to this server and this window; only the
 // capture belongs to a document. Replacing the feed on every load minted a new epoch each time and
 // left the dashboard a row per reload (measured 2026-11-06 19:19-19:21: thirteen of them in two
 // minutes, epochs :6 to :13, the webcam released and reopened with each). So a reload of the same
 // origin re-binds the capture and keeps the socket, the epoch and the recording.
 //
 // THE SOCKET'S COOKIE IS PART OF THAT IDENTITY. The first document can finish loading before the
 // PIN gate has set `sec_session`; keeping that socket through the next load leaves the publisher
 // unauthenticated for the whole connection, and the server closes its upgrade with 1006 (measured
 // 2026-11-06 in scripts/live-feeds-e2e.cjs). Re-bind only while the session is the same; when it
 // has arrived or changed, the socket is replaced rather than inherited.
 if(feed&&!feed.stopped&&feed.origin===config.server&&cookie===feedCookie){
  const host=await feedCaptureWindow();
  if(!host||!connectedDocument(window))return;    // the document keeps publishing; nothing to re-bind to
  feedWindow=host;
  const line='the document reloaded; re-binding the feed (epoch '+(feed.epoch||'pending')+')';
  console.log('[live-feed] '+line);feedLog('[live-feed] '+line);
  try{feed.retarget();}catch{}
  return;
 }
 stopFeed(feed&&!feed.stopped&&feed.origin===config.server
  ?'the session changed after the socket was opened'
  :'a new document is publishing');
 const identity=await device();
 if(!String(identity.id||'').trim()){console.log('[live-feed] no device identity for this install; not publishing');return;}
 if(!cookie)console.log('[live-feed] this window has no signed-in session on '+config.server+' yet; the server will refuse the socket until it does');
 // The camera's window, never the page's: the page reloads, the device does not.
 const host=await feedCaptureWindow();
 if(!host){console.log('[live-feed] no camera window for this connection; not publishing');return;}
 // The permission screen can replace the page while the device is being opened. That load's
 // handler already stopped the feed; do not resurrect it for a document that is no longer there.
 if(!connectedDocument(window))return;
 feedWindow=host;
 feed=new LiveFeed({
  origin:config.server,
  device:{id:String(identity.id||''),name:String(identity.name||'')},
  capture:{
   // `feedWindow`, not the constructor's `window`: a retarget after a reload moves this to the
   // document that is now live, without touching the socket.
   begin:()=>rendererStates(feedWindow),
   // The person's answer only: no device is opened until the e-server asks for the camera.
   permissions:async()=>{const granted=await askMedia();
    return {camera:granted.camera?'granted':'denied',microphone:granted.microphone?'granted':'denied'};},
   grab:()=>rendererFrame(feedWindow),
   end:()=>{answerStates({});tellFeed(feedWindow,'client:feed-stop');},
  },
  WebSocketImpl:function(url){return serverSocket(url,{cookie});},
  // The app's own log, one prefix for every line the publisher writes: a refusal, a reconnect and
  // a dropped frame are all findable beside the app's other lines, and none of them is chrome.
  log:line=>{const text=String(line).startsWith('[live-feed]')?String(line):'[live-feed] '+String(line);console.log(text);feedLog(text);},
  status:value=>{feedStatus={...feedStatus,...value};},
 });
 feedCookie=cookie;
 feed.start();
}
function stopFeed(reason){
 console.log('[live-feed] stopping: '+(reason||'unnamed'));feedLog('[live-feed] stopping: '+(reason||'unnamed'));
 const current=feed;
 feed=null;feedWindow=null;feedCookie='';
 answerStates({});
 for(const [,answer] of feedGrabs){try{answer(null);}catch{}}
 feedGrabs.clear();
 if(!current)return;
 try{current.stop(reason||'the connection ended');}catch{}
}
async function device(){
 if(deviceIdentity)return deviceIdentity;
 if(!deviceReading){
  deviceReading=(async()=>{
   try{
    const stored=JSON.parse(await fs.readFile(DEVICE_FILE,'utf8'));
    if(stored&&typeof stored.id==='string'&&stored.id.trim()){
     return {id:stored.id.trim().slice(0,120),name:String(stored.name||'').slice(0,120)||label()};
    }
   }catch{/* no identity yet: this is the first launch, or the file was removed */}
   const name=label();
   const record={id:crypto.randomUUID(),name};
   try{
    await fs.mkdir(HOME,{recursive:true,mode:0o700});
    const tmp=path.join(HOME,'device-'+crypto.randomUUID()+'.tmp');
    await fs.writeFile(tmp,JSON.stringify(record),{mode:0o600});
    await fs.rename(tmp,DEVICE_FILE);
   }catch(error){console.log('[live-feed] this install\'s device id could not be stored: '+sentence(error));}
   return record;
  })().then(record=>{deviceIdentity=record;return record;},()=>({id:crypto.randomUUID(),name:label()}));
  deviceReading.finally(()=>{deviceReading=null;});
 }
 return deviceReading;
}
/** The label the dashboard prints for this machine. A label is never a key (server side: device_id is). */
function label(){const name=String(os.hostname()||'').trim().slice(0,120);return name||'Desktop client';}
// ── THE QUESTION THIS APP ASKS ITS OWN PERSON ─────────────────────────────────────────────────
// PERMISSION IS ASKED, NEVER ASSUMED, and it is asked by the APPLICATION rather than by the page:
// the publisher in the connected window (desktop/preload.cjs) asks through this door, and the answer
// is what the session's media permission checks are then answered from — so one question stands for
// one connection instead of one question per getUserMedia call. `null` means "not asked", which is
// not "denied": a channel nobody answered is reported to the e-server as `pending`, never denied.
function askMedia(){
 if(mediaGrant.camera!==null&&mediaGrant.microphone!==null)return Promise.resolve({...mediaGrant});
 if(!mediaAsking){
  mediaAsking=(async()=>{
   const choice=await dialog.showMessageBox(win||setup||undefined,{type:'question',buttons:['Allow','Deny'],defaultId:1,cancelId:1,title:'e-server camera and microphone',
    message:'Allow e-server to use your camera and microphone?',
    detail:'Your camera becomes a live user feed on '+config.server+'. It switches on only while someone on that server, or one of its agents, looks at your feed.'});
   const granted=choice.response===0;
   mediaGrant={camera:granted,microphone:granted};
   console.log('[live-feed] camera and microphone: '+(granted?'allowed':'denied')+' by the person');
   return {...mediaGrant};
  })().catch(()=>({camera:false,microphone:false})).finally(()=>{mediaAsking=null;});
 }
 return mediaAsking;
}
/** The meaning of a thrown thing, without Electron's "Error invoking remote method" wrapper. */
const sentence=value=>String(value&&value.message!==undefined?value.message:value??'').replace(/^Error invoking remote method '[^']+':\s*(?:Error|TypeError|RangeError|SyntaxError|URIError|ReferenceError|EvalError)?:?\s*/,'');
/**
 * ONE SENTENCE AND A NEXT STEP, WITH THE DETAIL IN THE LOG.
 * The owner's rule: production must not print a stack, an argv, a path or an upstream body at a
 * person. `userFailure` maps the failure's code to a sentence and a next step; `detailFor` writes the
 * whole thing to this process's own log, and only in debug does it reach the dialog.
 */
function explain(title,error,next){
 const plain=userFailure(error,next?{next}:undefined);
 const detail=redact(detailFor(error,DEBUG_MODE));
 console.log(`[e-app] ${title}: ${plain.code} ${detail}`);
 try{dialog.showErrorBox(title,DEBUG_MODE?`${plain.message}\n\n${detail}`:`${plain.message}\n\n${plain.next}`);}catch{}
 return plain;
}
/** The permission screen's own door: this window, this file, nothing else. */
function permissionFrame(event){
 if(!win||event.sender!==win.webContents)throw Error('This request did not come from this window.');
 if(!event.senderFrame||event.senderFrame.url!==pathToFileURL(permissionFile).href)throw Error('This request did not come from the permission screen.');
}
function local(event){if(!localFrame(event)||event.senderFrame.url!==pathToFileURL(shellFile).href)throw Error('This action is only available in e-server setup.');}
/** The server chrome is now an instance document, not a file, so the setup-only `localFrame`
 *  helper cannot answer for it. It is still this window's main frame and the shell for this
 *  server — and it carries no secret: the state view names the account, not a token. */
function chromeFrame(event){
 if(!win||event.sender!==win.webContents||!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return false;
 return shellAttach.isShell(event.senderFrame.url,config.server);
}
const videoProbe=`(${hasPlayingVideo.toString()})(document, false)`;
const videoFrameChecks=new WeakMap();
async function hasPlayingEmbeddedVideo(event){
 if(!chromeFrame(event))return false;
 const frames=event.senderFrame.framesInSubtree.filter(frame=>frame!==event.senderFrame);
 if(!frames.length)return false;
 const checks=frames.map(frame=>{
  let check=videoFrameChecks.get(frame);
  if(!check){
   check=Promise.resolve().then(()=>frame.executeJavaScript(videoProbe)).finally(()=>videoFrameChecks.delete(frame));
   videoFrameChecks.set(frame,check);
  }
  return check.then(playing=>{if(playing===true)return true;throw Error('No playing video');});
 });
 let timeout;
 try{
  return await Promise.race([Promise.any(checks).catch(()=>false),new Promise(resolve=>{
   timeout=setTimeout(()=>resolve(false),1000);
  })]);
 }finally{clearTimeout(timeout);}
}
function remote(event){company?.require();if(!config.server||!win||event.sender!==win.webContents||!trusted(event,config.server))throw Error('This request did not come from your e-server.');}
/** THE CONNECTED SERVER'S PAGE, framed or not. The Company handoff and sign-out are the two page
 *  actions that MUST work from the shell's frame now that the chrome is ours; `remote` deliberately
 *  stays main-frame-only for device/media/build controls. This gate is the server's own origin in
 *  this window and nothing else. */
function serverFrame(event){
 company?.require();
 if(!config.server||!win||event.sender!==win.webContents)throw Error('This request did not come from your e-server.');
 let from='';try{from=new URL(String(event.senderFrame&&event.senderFrame.url)).origin;}catch{from='';}
 if(from!==config.server)throw Error('This request did not come from your e-server.');
}
function dexterInbox(contents,frame,frameUrl){
 return !!(win&&!win.isDestroyed()&&contents===win.webContents&&shellAttach.isShell(contents.getURL(),config.server)
  &&isHarnessFrame(contents,frame,config.server,frameUrl));
}
// THE PRELOAD MUST RUN IN THE FRAMED SERVER PAGES, not only in the chrome document. The Company
// handoff is the page's own script calling `window.eServerClient.bindSession`; with Electron's
// default the preload runs only in the main frame, so every framed page fell back to the sign-in
// form (measured 2026-11-09: `bridge: undefined` inside /account). Subframe preloads are isolated
// and sandboxed, and every bridge handler still checks the frame's origin in the main process.
// `plugins` is Chromium's built-in PDF viewer, so a PDF in Messenger opens in the app instead of downloading.
const preferences=(ses)=>({session:ses,preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,nodeIntegrationInSubFrames:true,allowRunningInsecureContent:false,plugins:true});
// THE CHOOSER HAS NO STATE TO KEEP, so raising the connection closes it rather than hiding it — and
// a window that is already gone must not make that throw inside an IPC handler.
// Except what it plays: then it is kept behind the connection (THE APP'S PLAYER, below).
let letChooserGo=false;
function closeChooser(always=false){
 if(setup&&!setup.isDestroyed()){if(libraryPlayer&&!always)setup.hide();else{letChooserGo=true;setup.close();}}
 chooserHides=null;
}
// ── THE APP'S PLAYER GOES ON IN AN E-SERVER'S WINDOW, AND BACK (Owen, 2027-01-02) ──
// What the app's Media plays lives in the chooser's window. While there is a player, opening an e-server hides that
// window instead of closing it, and the e-server's island shows and steers the player (chrome-host.js) until something
// is played there. Left for the list, what the e-server played goes on in the app's Media, at the same place.
/** What the app's Media plays; the window that shows it; what the open e-server plays; and that, on its way to Media. */
let libraryPlayer=null,playerShownIn=null,serverPlays=null,handing=null,libraryReady=false,playerGone=null;
function tellPlayer(){if(win&&!win.isDestroyed()&&playerShownIn===win.webContents)win.webContents.send('client:app-music',libraryPlayer);}
function playerChanged(music){
 libraryPlayer=music&&typeof music.title==='string'?music:null;tellPlayer();clearTimeout(playerGone);
 // Ended while it was behind: that window has nothing left to keep.
 if(!libraryPlayer)playerGone=setTimeout(()=>{if(!libraryPlayer&&win&&setup&&!setup.isDestroyed()&&!setup.isVisible())closeChooser(true);},5000);
}
/** An e-server whose window cannot show the player would leave it playing with nothing to stop it. */
function playerNeedsIsland(current){
 if(libraryPlayer)setTimeout(()=>{if(win===current&&!current.isDestroyed()&&playerShownIn!==current.webContents&&setup&&!setup.isDestroyed()&&!setup.isVisible())closeChooser(true);},8000);
}
function commandLibrary(control,at){if(setup&&!setup.isDestroyed())setup.webContents.send('client:library-command',control,at);}
/** Before the open e-server is left for the list. */
function handOver(){if(serverPlays&&win&&home())handing={...serverPlays,server:home()};serverPlays=null;}
function deliverPlayer(){if(handing&&libraryReady&&setup&&!setup.isDestroyed()){commandLibrary('take',handing);handing=null;}}
/** The app's own Media, over whatever is open. */
function showMedia(){publish({phase:'setup',view:'media',title:'Media.',message:'TV & Movies and Music of all your e-servers.',error:''});setupWindow();}
// ONE BAR-BEARING WINDOW, ENFORCED BY THE RUNNING APP.
//
// Owen reported the same thing three releases running: "there are still 2 nav bars in view when I
// connected to an e-server instance" (2026-12-07). No document in this tree carries two bars — the
// chooser's (desktop/shell.html) and the connection's (/desktop/chrome/) each carry exactly one, and
// e-server's pages carry none (`api/page_utils.py` renders an empty topbar on purpose) — so two bars
// on screen can only be two WINDOWS. Two releases of path-by-path fixes did not hold, so the
// invariant is enforced where a window becomes visible instead: whichever window is shown hides every
// other bar-bearing window, whatever code path did the showing. The permission and capture windows
// are not bar-bearing and are left alone.
function barBearing(window){return window===setup||window===win;}
function onlyOneVisible(window){
 if(!window||window.isDestroyed()||!barBearing(window))return;
 for(const other of BrowserWindow.getAllWindows()){
  if(other===window||other.isDestroyed()||!other.isVisible()||!barBearing(other))continue;
  if(other===win&&window===setup){chooserHides=win;win.hide();continue;}
  if(other===setup)closeChooser();else other.hide();
 }
}
// I3 OPENS A WINDOW ON THE WORKSPACE IN VIEW. After an update the window goes back to the one it
// was on, so it does not land in front of the person. Elsewhere, or without i3, these do nothing.
function windowId(window){try{const handle=window.getNativeWindowHandle();return handle.length>=4?handle.readUInt32LE(0):0;}catch{return 0;}}
function i3(args){return new Promise(resolve=>{if(process.platform!=='linux'||!process.env.DISPLAY)return resolve(null);
 require('node:child_process').execFile('i3-msg',args,{timeout:3000,maxBuffer:32*1024*1024},(error,out)=>resolve(error?null:out));});}
async function i3Workspace(window){
 const id=windowId(window),out=id&&await i3(['-t','get_tree']);if(!out)return null;
 const find=(node,workspace)=>{if(node.type==='workspace')workspace=node.name;if(node.window===id)return workspace;
  for(const child of [...(node.nodes||[]),...(node.floating_nodes||[])]){const found=find(child,workspace);if(found)return found;}return null;};
 try{const name=find(JSON.parse(out),null);return typeof name==='string'&&!name.startsWith('__')?name:null;}catch{return null;}
}
async function i3Move(window,workspace){
 const id=windowId(window);if(!id||!/^[^"\\\n]{1,64}$/.test(workspace))return;
 await i3(['[id="'+id+'"] move container to workspace "'+workspace+'"']);
}
//: The one line that is allowed to show a bar-bearing window.
function showWindow(window){if(!window||window.isDestroyed())return;onlyOneVisible(window);window.show();window.focus();}
function setupWindow(){
 // ONE BAR AT A TIME, AT THE ONLY DOOR THERE IS. Both this window and the connection draw a top bar
 // (desktop/shell.html's and /desktop/chrome/'s), and leaving the connection visible behind the
 // chooser is two identical bars with two different account buttons — reported twice, 2026-12-07:
 // "I still see 1 working top nav bar (below) and above it the old broken one. If i interact with
 // the old broken one above it then the new working one disapears." openServers() hid the
 // connection on ONE path; the chooser is opened from others (a failed connection, a retry, the
 // second-instance wake, the update pane), so the rule lives here where every one of them arrives.
 if(setup&&!setup.isDestroyed()){showWindow(setup);return setup;}
 setup=new BrowserWindow({width:680,height:860,minWidth:360,minHeight:500,autoHideMenuBar:true,backgroundColor:ground(),icon,webPreferences:preferences(session.fromPartition('setup'))});
 boot('setup-window-created');
 setup.setMenu(null);setup.setMenuBarVisibility(false);
 // The chooser has a server address to type, so it gets the same right-click menu as the window.
 attachContextMenu(setup.webContents,{Menu,window:setup});
 // A show from anywhere else - a tray press, an OS restore, a path added later - obeys the same rule.
 setup.on('show',()=>onlyOneVisible(setup));
 onlyOneVisible(setup); // it is born visible, and says 'show' to nobody
 libraryReady=false;setup.loadFile(shellFile);setup.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 // EVERY DOCUMENT GETS THE CURRENT STATE ONCE IT HAS LOADED.
 // `publish()` is a broadcast into a window that may not be listening yet, and this window is
 // created AFTER the first publish: `openServers()` publishes the setup phase, then builds the
 // window, then awaits `refreshServers()`. When the accounts service answers quickly - a warm
 // Lambda, which is the usual case right after signing in - the one send that carried the rows
 // reaches a document that has not subscribed, and the renderer's own `client:state` was
 // answered while the state still said `loading`. Both the rows and the Add control are hidden
 // in `loading`, so the person sees an EMPTY list with no options and no error, and nothing ever
 // repairs it. That is the reported 60-70% "the e-server selector is empty after signing out and
 // back in": not a service answer, a last event lost between two processes. Re-publishing on
 // every finished load makes the state object authoritative for each document, including a
 // reload, so the order of the window and the read no longer decides the screen.
 setup.webContents.on('did-finish-load',()=>publish({}));
 setup.webContents.on('will-navigate',(event,url)=>{if(url!==pathToFileURL(shellFile).href)event.preventDefault();});
 setup.webContents.on('will-frame-navigate',event=>{if(!event.isMainFrame&&!event.url.startsWith(LIBRARY_ORIGIN+'/'))event.preventDefault();});
 // COMING BACK FROM STRIPE REFRESHES THE MENU. The payment page is the person's own browser,
 // so the app is unfocused while they pay; a focus that finds the setup window is the one moment
 // the list is certainly worth re-reading. Bounded, so alt-tabbing is not a request stream.
 setup.on('focus',()=>{
  if(!company?.authorized())return;
  void refreshTailnet();
  const now=Date.now();
  if(now-lastInstanceRefresh<INSTANCE_FOCUS_MIN_MS)return;
  lastInstanceRefresh=now;
  void refreshInstances();
 });
 // Closed by hand over an open e-server: what it plays goes on in that one.
 setup.on('close',event=>{if(!letChooserGo&&!quitting&&libraryPlayer&&chooserHides&&!chooserHides.isDestroyed()&&chooserHides===win){event.preventDefault();showWindow(win);}});
 setup.on('closed',()=>{
  setup=null;
  // A chooser that closed without a new connection leaves the old one exactly as it was.
  const back=chooserHides;chooserHides=null;letChooserGo=libraryReady=false;playerChanged(null);
  if(back&&!back.isDestroyed()&&back===win&&!quitting){showWindow(back);return;}
  // A NODE SERVES WITHOUT A WINDOW: closing the list then leaves the app in the tray.
  if(!win&&!quitting&&!(tray&&dexter?.serving()))app.quit();
 });return setup;
}
function persistent(){return safeStorage.isEncryptionAvailable()&&(!safeStorage.getSelectedStorageBackend||safeStorage.getSelectedStorageBackend()!=='basic_text');}
/** A PIN given over the tailnet address opens the public one too, which is the one the library asks: one server, one session. */
async function lendPin(){
 if(config.server===home()||!activeSession)return;
 try{
  const [held]=await activeSession.cookies.get({name:'sec_session',url:config.server});
  if(held)await activeSession.cookies.set({url:home(),name:'sec_session',value:held.value,httpOnly:true,secure:home().startsWith('https:'),sameSite:'lax',...(held.expirationDate?{expirationDate:held.expirationDate}:{})});
 }catch{/* The library asks for the PIN itself. */}
}
/** Drop this install's remembered PIN session for the current server. The next load is the gate. */
async function forgetPin(){
 if(libraryPlayer&&library&&activeSession&&home())try{
  const [held]=await activeSession.cookies.get({name:'sec_session',url:home()});
  if(held){const own=session.fromPartition('carried-'+crypto.randomUUID());await own.cookies.set({url:home(),name:'sec_session',value:held.value,httpOnly:true,secure:home().startsWith('https:'),sameSite:'lax'});library.carry(home(),own);}
 }catch{/* It asks for the PIN again. */}
 for(const origin of new Set([config.server,home()]))try{if(activeSession&&origin)await activeSession.cookies.remove(origin,'sec_session');}catch{}
 library?.left(home());
}
async function connect(){
 // A server switch ends the old connection's engine before anything else happens: a llama-server
 // started under the previous origin is no longer this window's, and its VRAM is not ours to hold.
 if(!company?.authorized()){accountChanged();return;}
 if(win){if(windowAccount===company.key()){await reenter();return;}const previous=win;win=null;previous.destroy();}
 if(!config.server){publish({phase:'setup',title:'Your e-server.',error:''});setupWindow();return;}
 const remembered=persistent();
 config.server=await roads.choose(state.instances.rows,home(),answers);
 activeSession=serverSession(config.server);
 // A REMEMBERED ANSWER IS NOT A QUESTION. If this device has already answered for this instance
 // the person is never asked again; the camera simply stays as they chose. Only an instance this
 // device has no relationship with yet starts from "not asked".
 const decided=mediaDecision(home());
 mediaGrant=decided?{camera:decided==='granted',microphone:decided==='granted'}:{camera:null,microphone:null};
 permissionState={state:'',blurred:false};
 // A PIN session is not a login that survives the client. Every launch and every server
 // selection starts at the server's gate; the session cookie is minted by that gate and lives
 // only for this connection.
 await forgetPin();
 const oldVersion=config.serverVersions?.[home()];
 if(oldVersion&&updateLevel(oldVersion,VERSION)!=='patch')await activeSession.clearCache();
 if(oldVersion&&updateLevel(oldVersion,VERSION)==='major')await activeSession.clearStorageData();
 config.serverVersions={...config.serverVersions,[home()]:VERSION};await save();
 // This session is one server's, by either address, and the library goes on asking it after another was opened.
 const addresses=[config.server,home()];
 const ownRequest=url=>serverRequest(url,config.server)||addresses.some(address=>address&&serverRequest(url,address));
 activeSession.webRequest.onBeforeSendHeaders((details,callback)=>{
  const headers={...details.requestHeaders};delete headers[HEADER];delete headers[HEADER.toLowerCase()];
  // The harness uses another TLS port on the same server. This UI hint carries no credentials.
  if(ownRequest(details.url))headers[HEADER]=CLIENT;
  if(!['GET','HEAD','OPTIONS'].includes(details.method)&&serverRequest(details.url,config.server))requests.add(details.id);
  callback({requestHeaders:headers});
 });
 const lost=new Set();
 const asleep=asleepWatch({
  screen:async state=>current&&!current.isDestroyed()?current.webContents.executeJavaScript(asleepScreen+'('+JSON.stringify(state)+')',true):'',
  wake:wakeOpenServer,back:changeServer,
  woken:()=>{if(win!==current||current.isDestroyed())return;reloadAsleepFrames(current,lost);lost.clear();void startFeed(current);}});
 const complete=details=>{
  requests.delete(details.id);
  if(!details.statusCode||!serverRequest(details.url,config.server))return;
  if(details.statusCode===421&&/Frame$/.test(details.resourceType))lost.add(details.resourceType==='mainFrame'?'main':details.url);
  asleep.answered(details.statusCode);
 };
 activeSession.webRequest.onCompleted(complete);activeSession.webRequest.onErrorOccurred(complete);
 let voicePermission;
 let voiceGranted = false;
 const isVoiceFrame = origin => voiceFrame(origin, config.server, Boolean(process.env.E_SERVER_CLIENT_TEST_ORIGIN));
 activeSession.setPermissionCheckHandler((contents,permission,origin,details)=>{
  // `origin` arrives as a URL (Electron states it as the requesting origin, with a trailing
  // slash), so it is normalised before it is compared with the server this window is on: a raw
  // string comparison refused every check on the connected server, which is why a page's own
  // getUserMedia could only ever fail.
  let from='';try{from=new URL(String(origin)).origin;}catch{from='';}
  if (permission === 'media' && isVoiceFrame(from)) {
   return details?.mediaType === 'audio' && voiceGranted;
  }
  // A video in a conversation fills the screen from the same frame that records voice messages.
  if (permission === 'fullscreen' && isVoiceFrame(from)) return true;
  // THE CAMERA DOCUMENT IS THIS APP'S OWN FILE, not the server's origin: the device lives in
  // desktop/capture.html so that a page load cannot take it away (see `feedCaptureWindow`). It is
  // named here by its exact path, so no other local page can borrow the permission.
  const captureDocument=pathToFileURL(captureFile).href;
  const requesting=String(contents&&typeof contents.getURL==='function'?contents.getURL():'');
  if(from!==config.server&&requesting!==captureDocument)return false;
  if(permission==='media'){
   // ONLY AN ANSWER THE PERSON GAVE. `null` is "not asked", so a check that arrives before the
   // question is refused - the publisher's own flow asks first, then calls getUserMedia.
   const kind=details&&details.mediaType;
   if(kind==='video')return mediaGrant.camera===true;
   if(kind==='audio')return mediaGrant.microphone===true;
   return mediaGrant.camera===true&&mediaGrant.microphone===true;
  }
  return permission==='fullscreen'||permission==='clipboard-sanitized-write';
 });
 activeSession.setPermissionRequestHandler(async(contents,permission,answer,details)=>{
  const requested=String(details.requestingUrl||contents.getURL()||'');
  let origin;try{origin=new URL(requested).origin;}catch{return answer(false);}
  if (permission === 'media' && isVoiceFrame(origin)) {
   const kinds = details.mediaTypes;
   if (!Array.isArray(kinds) || kinds.length !== 1 || kinds[0] !== 'audio') return answer(false);
   voicePermission ??= dialog.showMessageBox(win, {
    type: 'question', buttons: ['Allow', 'Deny'], defaultId: 1, cancelId: 1,
    title: 'Voice messages', message: 'Allow e-app to use your microphone for voice messages?',
    detail: config.server,
   }).then(result => { voiceGranted = result.response === 0; return voiceGranted; }).catch(() => false);
   return answer(await voicePermission);
  }
  if (permission === 'fullscreen' && isVoiceFrame(origin)) return answer(true);
  const fromCapture=requested===pathToFileURL(captureFile).href;
  if((origin!==config.server&&!fromCapture)||!['media','notifications','display-capture','clipboard-sanitized-write','fullscreen'].includes(permission))return answer(false);
  if(['fullscreen','clipboard-sanitized-write'].includes(permission))return answer(true);
  if(permission==='media'){
   // The publisher's question has already been asked (and answered) in this app's own words, so a
   // media request from the same origin is answered from that answer rather than asking twice.
   if(mediaGrant.camera!==null||mediaGrant.microphone!==null){
    const kinds=Array.isArray(details.mediaTypes)?details.mediaTypes:[];
    const allowed=kinds.length?kinds.every(kind=>kind==='video'?mediaGrant.camera===true:kind==='audio'?mediaGrant.microphone===true:false):mediaGrant.camera===true;
    return answer(allowed);
   }
   return answer((await askMedia()).camera===true);
  }
  const choice=await dialog.showMessageBox(win,{type:'question',buttons:['Allow','Deny'],defaultId:1,cancelId:1,title:'e-app permission',message:`Allow your e-server to use ${permission==='display-capture'?'screen sharing':'notifications'}?`,detail:config.server});
  if(choice.response===0&&['display-capture'].includes(permission))captureGranted=true;
  answer(choice.response===0);
 });
 activeSession.setDisplayMediaRequestHandler(async(request,answer)=>{
  try{
   if(new URL(request.securityOrigin).origin!==config.server)return answer({});
   const sources=await desktopCapturer.getSources({types:['window','screen'],thumbnailSize:{width:0,height:0}});
   if(!sources.length)return answer({});
   const result=await dialog.showMessageBox(win,{type:'question',title:'Share a screen or window',message:'Choose what your e-server can capture.',buttons:[...sources.map(s=>s.name),'Cancel'],cancelId:sources.length,defaultId:sources.length});
   answer(result.response<sources.length?{video:sources[result.response]}:{});
  }catch{answer({});}
 },{useSystemPicker:true});
 activeSession.removeAllListeners('will-download'); // the same server can be opened again in this run
 activeSession.on('will-download',(event,item)=>{
  downloads++;item.once('done',()=>{downloads=Math.max(0,downloads-1);});
  item.setSaveDialogOptions({title:'Save from Media',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()))});
 });
 const bounds=config.bounds&&[config.bounds.width,config.bounds.height].every(n=>Number.isFinite(n)&&n>=360)?config.bounds:{width:1280,height:900};
 win=new BrowserWindow({...bounds,minWidth:360,minHeight:500,autoHideMenuBar:true,backgroundColor:ground(),icon,title:'e-app',show:false,webPreferences:preferences(activeSession)});
 for(const left of ['minimize','hide','blur'])win.on(left,applyWhenLeft);
 boot('window-created');
 win.setMenu(null);win.setMenuBarVisibility(false);windowAccount=company.key();
 win.on('show',()=>onlyOneVisible(win));
 // The chat box, and every other field inside the server's page, has a right-click menu again.
 attachContextMenu(win.webContents,{Menu,window:win});
 const current=win;
 startBuildWatch(current,activeSession,config.server);
 roadWatch.start();
 current.webContents.setWindowOpenHandler(({url})=>{void openExternal(url);return {action:'deny'};});
 current.webContents.on('will-attach-webview',event=>event.preventDefault());
 // The connected shell keeps navigation inside its frame. A 401 at the shell URL is the
 // server's full-page PIN form, which submits to /auth in the main frame.
 let pinGateURL='';
 current.webContents.on('will-navigate',(event)=>{
  const {url}=event;
  if(shellAttach.topLevelAllowed({window:current,origin:config.server,url,pinGateURL}))return;
  try{ if(new URL(String(url)).origin===config.server){
   console.log('[navigate] refused a same-origin top-level navigation while this window hosts the shell: '+String(url));
   event.preventDefault();return;
  } }catch{}
  event.preventDefault();void openExternal(url);
 });
 // A SERVER WITHOUT THE SHELL IS NOT A BROKEN CLIENT. `/shell` arrives with ticket f1bdcd46, and a
 // client release can reach an instance that has not deployed it yet: a 404 there is answered by the
 // server's own root, which is what this window showed before the shell existed. One fallback per
 // window, so a 404 loop is impossible - and the shell path stays the normal one.
 const shellFallbackTried=new WeakSet();
 current.webContents.on('did-navigate',(event,url,httpResponseCode)=>{
  pinGateURL=httpResponseCode===401&&shellAttach.isShell(url,config.server)?url:'';
  if(httpResponseCode!==404||win!==current||current.isDestroyed())return;
  if(!shellAttach.isShell(url,config.server))return;
  if(shellFallbackTried.has(current))return;
  shellFallbackTried.add(current);
  void loadServerPage(current,config.server+'/').catch(()=>{});
 });
 current.webContents.on('did-fail-load',(_,code,message,url,mainFrame)=>{if(mainFrame&&code!==-3){if(config.server!==home()){void takeRoad(home());return;}publish({phase:'offline',...connectionFailure(code,config.server),error:message});setupWindow();current.hide();}});
 current.webContents.on('render-process-gone',()=>{if(win===current)dexter?.leave();stopFeed('the renderer went away');publish({phase:'offline',title:'Your e-server view stopped',message:'Reconnect to restore the server view.',error:''});setupWindow();current.hide();});
 current.once('closed',()=>{if(win===current)dexter?.leave();});
 current.once('ready-to-show',()=>{boot('ready-to-show');if(!company.authorized()||win!==current)return;
  const shown=resumeShow;resumeShow=null;
  const hidden=startHidden;startHidden=false;
  if(hidden||shown==='hidden')return;
  if(shown==='minimized'||shown==='behind'){onlyOneVisible(current);current.showInactive();if(shown==='minimized')current.minimize();
   if(resumeWorkspace)void i3Move(current,resumeWorkspace);resumeWorkspace=null;return;}
  showWindow(current);});
 function reportActivity(){
  const now=Date.now();
  if(win!==current||now-activity<300)return;
  activity=now;
  if(shellAttach.isShell(current.webContents.getURL(),config.server)){
   void current.webContents.executeJavaScript("window.dispatchEvent(new Event('easter:session-activity'))").catch(()=>{});
  }
 }
 current.webContents.on('before-input-event',(event,input)=>{
  if(input.type==='keyDown'){
   reportActivity();
   if((input.control||input.meta)&&input.key===','){event.preventDefault();changeServer();}
  }
 });
 current.webContents.on('before-mouse-event',(_event,mouse)=>{
  if(mouse.type==='mouseDown'||mouse.type==='mouseWheel')reportActivity();
 });
 current.on('close',event=>{if(!quitting&&tray){event.preventDefault();current.hide();}});
 // EVERY DOCUMENT OF THE CONNECTED WINDOW IS ONE PUBLISHING SESSION: started when it finishes
 // loading, ended before the next one starts, so a reload is a new socket and a new epoch.
 // THE PIN ARRIVING IS THE HANDOVER. The server's own gate sets `sec_session` when the person
 // answers it, and that cookie is the one fact this client needs to know it may open the shell. One
 // listener per connection, removed with the window.
 let connectedPin='';
 shellCookieListener=(_event,cookie,_cause,removed)=>{
  if(removed||!cookie||cookie.name!=='sec_session'||!cookie.value)return;
  // Activity and idle unlock renew the same session. Keep the connected document in place.
  if(cookie.value===connectedPin)return;
  connectedPin=cookie.value;
  if(activeSession){
   // THE PIN CAN LAND WHILE AN EARLIER SHELL LOAD IS IN FLIGHT. That load may have reached
   // the server before the cookie committed and been answered with the gate; the one-shot
   // record would then suppress the retry for ever (measured 2026-11-14: the window URL was
   // /desktop/chrome/ but the document was still the PIN form). A cookie arrival is the
   // handover, so allow exactly one fresh shell load for it.
   shellAttach.reset(current);
   // LOAD THE SHELL ITSELF, not `attachShell`: the gate may currently be served AT the
   // shell's own URL, so `attach` would see the address and call it already attached.
   if(config.server)void loadServerPage(current,shellAttach.shellURL(config.server)).catch(()=>{});
  }
 };
 activeSession.cookies.on('changed',shellCookieListener);
 current.once('closed',()=>{if(shellCookieListener&&activeSession)activeSession.cookies.removeListener('changed',shellCookieListener);shellCookieListener=null;});
 current.webContents.on('did-finish-load',async()=>{
  if(win!==current)return;
  asleep.loaded();
  // THE PERMISSION SCREEN COMES BEFORE THE INSTANCE (Owen, 2026-11-06), and only the first time
  // this device meets this e-server.
  if(await permissionScreenNeeded(current))return;
  // AND THE SHELL IS THE INSTANCE: a document that is not it, with a session in hand, is the
  // server's gate having let this person through.
  await attachShell(current);
  // Dexter's link answers his model calls for this account; it needs the server session.
  const dexterCookie=await sessionCookie();
  if(win===current&&dexterCookie&&company?.authorized()&&company.key()===windowAccount){dexter?.start(dexterCookie);await lendPin();library?.visited(home());if(shellAttach.isShell(current.webContents.getURL(),config.server))playerNeedsIsland(current);}
  await startFeed(current);
 });
 current.webContents.on('did-start-navigation',(event,navigationURL,isInPlace,isMainFrame)=>{
  if(win!==current)return;
  const line='navigation: '+String(navigationURL||'')+' (main='+isMainFrame+' inPlace='+isInPlace+')';
  console.log('[live-feed] '+line);feedLog('[live-feed] '+line);
  if(!isMainFrame||isInPlace)return;
  let navigationOrigin='';try{navigationOrigin=new URL(String(navigationURL||'')).origin;}catch{navigationOrigin='';}
  if(navigationOrigin&&navigationOrigin===config.server)return;   // our own page reloading: the feed survives
  stopFeed('the window navigated to '+(String(navigationURL||'something else')));
 });
 // The app's player does not outlive the last window somebody can see.
 current.on('closed',()=>{if(win===current&&!switching&&!quitting&&!restartOnClosed&&setup&&!setup.isDestroyed()&&!setup.isVisible())closeChooser(true);});
 current.on('closed',()=>{if(win===current)stopFeed('the window closed');if(win===current)win=null;if(restartOnClosed){void (async()=>{await save();restart();})().catch(error=>explain('Could not restart e-server',error));}});
 current.on('resize',()=>{if(!current.isMaximized()&&!current.isMinimized()){config.bounds=current.getBounds();void save();}});
 current.webContents.on('will-prevent-unload',async event=>{
  const result=await dialog.showMessageBox(current,{type:'warning',buttons:['Stay','Leave'],defaultId:0,cancelId:0,message:'This page has unsaved work or an active transfer. Leave anyway?'});
  if(result.response===1)event.preventDefault();else{quitting=false;restartOnClosed=false;}
 });
 if(!remembered&&!fixture)current.webContents.once('did-finish-load',()=>dialog.showMessageBox(current,{message:'A secure keyring is unavailable.',detail:'Your sign-in will last for this app session only. Enable your operating system keyring to remember it.',buttons:['OK']}));
 // FIRST DOCUMENT: the shell when this window already holds the PIN session, the server's gate when
 // it does not. Either way ONE top-level load, and every navigation after it is in the shell's frame.
 await loadServerPage(current,await startURL(current));
}
async function openExternal(value){try{const url=externalURL(value);await shell.openExternal(url);return true;}catch{return false;}}
async function ask(route,{method='GET',body}={}){
 if(!activeSession)throw Error('Connect to your e-server first.');
 const response=await activeSession.fetch(config.server+route,{method,credentials:'include',headers:{[HEADER]:CLIENT,'Content-Type':'application/json','X-Easter-Desktop-Request':'1'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 let data;try{data=await response.json();}catch{throw Error('Your server did not return a valid response.');}
 if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Your server refused this request.');return data;
}
async function microsoft(){
 if(auth)return {ok:false,error:'A sign-in is already in progress.'};
 const controller=new AbortController();auth=controller;
 try{
  const started=await ask('/desktop/auth/microsoft',{method:'POST',body:{}});
  if(new URL(started.url).origin!==config.server)throw Error('The server returned an invalid sign-in address.');
  await shell.openExternal(started.url);
  const deadline=Date.now()+Math.min(600,started.expires_in||600)*1000;
  while(Date.now()<deadline&&!controller.signal.aborted){
   await new Promise(resolve=>setTimeout(resolve,1500));
   const result=await ask('/desktop/auth/'+started.id+'/status');
   if(result.state==='complete')return {ok:true};
   if(result.state==='failed')throw Error(result.error||'Microsoft did not complete sign-in.');
  }
  throw Error(controller.signal.aborted?'Sign-in cancelled.':'This sign-in expired. Try again.');
 }catch(error){return {ok:false,error:error.message};}finally{auth=null;}
}
async function cancelSignIn(){auth?.abort();externalAuth=false;await ask('/desktop/auth/cancel',{method:'POST',body:{}}).catch(()=>{});await ask('/profiles/providers/cancel',{method:'POST',body:{}}).catch(()=>{});if(win)win.loadURL(config.server+'/account');}
function probe(){return new Promise((resolve,reject)=>{const request=https.get(installer,{timeout:15000},response=>{response.resume();const prefix='https://github.com/oceaster/e-app/releases/tag/client-v';if(response.statusCode!==302||!response.headers.location?.startsWith(prefix))return reject(Error('Update service did not return a release.'));const version=response.headers.location.slice(prefix.length);try{updater.version(version);resolve(version);}catch(error){reject(error);}});request.on('error',reject);request.on('timeout',()=>request.destroy(Error('Update check timed out.')));});}
async function mayRestart(){
 if(!win||dexter?.answering()||setup?.isVisible()||win.isFocused()||win.webContents.isCurrentlyAudible()||libraryPlayer&&!libraryPlayer.paused||captureGranted||Date.now()-activity<60000||auth||externalAuth||company?.busy||downloads||library?.downloads?.busy()||requests.size)return false;
 try{return await win.webContents.executeJavaScript("(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return !e.defaultPrevented;})()");}catch{return false;}
}
async function applyStaged(manual=false,forced=false){
 if(!updater.staged(UPDATES,{current:VERSION,runtime:RUNTIME}))return false;
 if(!manual&&!forced&&!await mayRestart())return false;
 if(manual&&!forced&&win){const result=await dialog.showMessageBox(win,{buttons:['Restart','Cancel'],defaultId:1,cancelId:1,message:'Restart e-server to install the verified update?',detail:'Finish active transfers and save your work first.'});if(result.response!==0)return false;}
 const record=await updater.activateStaged({root:UPDATES,current:VERSION,runtime:RUNTIME,inspect});if(!record)return false;
 quitting=true;restartOnClosed=true;restartingHidden=!!win&&!win.isVisible();
 // AN UPDATE PUTS E-APP BACK AS IT WAS (Owen, 2026-12-21: updates install in place, without the
 // window popping up focused): the same server, and the window hidden, minimised or behind others.
 if(!manual&&win&&company?.authorized()&&config.server)
  config.resumeAfterUpdate={account:company.key(),server:home(),at:Date.now(),
   shown:!win.isVisible()?'hidden':win.isMinimized()?'minimized':'behind',workspace:await i3Workspace(win)};
 else delete config.resumeAfterUpdate;
 await save();
 if(win)win.close();else restart();return true;
}
function restart(){
 app.relaunch(relaunchOptions({packaged:app.isPackaged,appPath:app.getAppPath(),hidden:restartingHidden}));app.quit();
}
async function checkUpdate(startup=false,manual=false){
 if(fixture||!app.isPackaged)return;
 try{
  const latest=await probe();
  if(updater.compare(latest,VERSION)>0){
   if(startup){setupWindow();publish({phase:'checking',title:'Updating e-app',message:'Checking the latest desktop client.',error:''});}
   await updater.update({current:VERSION,root:UPDATES,runtime:RUNTIME,inspect,apply:false,notify:startup?value=>publish({...value,title:'Updating e-app'}):()=>{}});
   failures=0;
   if(startup){await updater.activateStaged({root:UPDATES,current:VERSION,runtime:RUNTIME,inspect});quitting=true;restart();return true;}
   publish({});   // the window learns an update is ready: it raises the update window (preload)
   await applyStaged(manual);
  }else if(manual){
   await dialog.showMessageBox(win||setup||undefined,{type:'info',message:'e-server is up to date.',detail:'Installed client: '+VERSION,buttons:['OK']});
  }
  failures=0;
 }catch(error){failures=Math.min(3,failures+1);if(startup){setupWindow();publish({phase:'update-error',title:'Update unavailable',message:'The installed client will keep working. Use the app menu to check again.',error:DEBUG_MODE?redact(detailFor(error,true)):''});}else if(manual){const choice=await dialog.showMessageBox(win||setup||undefined,{type:'warning',message:'The update could not be installed.',detail:(DEBUG_MODE?redact(detailFor(error,true)):'The update could not be installed.')+'\nYour installed client will keep working. A new desktop runtime may require the full installer.',buttons:['Download installer','Close'],defaultId:1,cancelId:1});if(choice.response===0)await shell.openExternal(installer);}}
 return false;
}
// UPDATE AS SOON AS A RELEASE EXISTS. Owen, 2026-12-11: e-app is "just user sessions and a web frame
// and some fluff ... the real session and data is on the server", so it should update "as soon as
// possible whenever a new update is released, and quite aggressively", and most people only minimise
// it. So it looks every five minutes (backing off to thirty on failures), and again whenever the
// machine wakes or unlocks; a staged update applies a minute after the window is minimised, hidden
// or left. mayRestart() still refuses while the window is in use, a call or capture is live, a
// transfer or sign-in is under way, or the page refuses to unload.
// WHAT WENT WRONG, IN WORDS, when the e-server page cannot load. Owen, 2026-12-11: with Tailscale off,
// a server on a tailnet showed only a generic line. The codes are Chromium's net errors; a server on
// a tailnet (*.ts.net or 100.64.0.0/10) adds why that matters. e-app-android's ConnectionError.java
// says the same things.
function onTailnet(origin){try{const host=new URL(origin).hostname.toLowerCase();if(host.endsWith('.ts.net'))return true;const m=host.match(/^100\.(\d+)\.\d+\.\d+$/);return !!m&&+m[1]>=64&&+m[1]<=127;}catch{return false;}}
function connectionFailure(code,origin){
 const offline=code===-106;
 let title='Can\u2019t reach your e-server',message='Your e-server could not be reached. It may be offline, or this computer can\u2019t see it right now.';
 if(offline){title='You\u2019re offline';message='This computer isn\u2019t connected to the internet, so it can\u2019t reach your e-server.';}
 else if(code===-105||code===-137){title='e-server not found';message='The e-server\u2019s address could not be found.';}
 else if(code===-118||code===-7){title='e-server isn\u2019t answering';message='Your e-server didn\u2019t answer in time. It may be offline or busy.';}
 else if(code<=-200&&code>-300){title='Secure connection failed';message='Your e-server\u2019s secure connection could not be verified.';}
 if(!offline&&onTailnet(origin))message+=' This e-server is on a Tailscale network (tailnet). This computer can only reach it while Tailscale is on and connected to the same tailnet. Turn on Tailscale, then try again.';
 return {title,message};
}
function schedule(){clearTimeout(pollTimer);pollTimer=setTimeout(async()=>{await checkUpdate();await applyStaged(false);schedule();},Math.min(30,5*2**failures)*60000+Math.random()*30000);pollTimer.unref();}
let soonTimer=null;
function updateSoon(delay=0){clearTimeout(soonTimer);soonTimer=setTimeout(async()=>{try{await checkUpdate();await applyStaged(false);}catch{}},delay);soonTimer.unref?.();}
let leftTimer=null;
function applyWhenLeft(){clearTimeout(leftTimer);leftTimer=setTimeout(()=>void applyStaged(false).catch(()=>{}),61000);leftTimer.unref?.();}
/** A link to a server, from a page or from the sign-in it waited for. True when that server is open. */
async function receiveLink(value,originOnly=false){
 try{
  const origin=originOnly?serverOrigin(value,{development}):connectionLink(value,{development});
  await app.whenReady();
  if(!company?.authorized()){pendingLink=origin;setupWindow();return false;}
  const own=()=>(state.instances.rows||[]).some(row=>row.origin===origin);
  if(!own())await refreshInstances();
  if(!own()){
   // ANY PAGE CAN SEND A LINK, so a server that is not this account's own is only opened when the person says so.
   const choice=await dialog.showMessageBox(onScreen(),{buttons:['Cancel','Connect'],defaultId:0,cancelId:0,message:'Connect e-server to this server?',detail:origin});
   if(choice.response!==1)return false;
   // It becomes a row: the account's list stays the one place this app knows e-servers from. Best effort.
   if(!(state.servers.rows||[]).some(row=>row.origin===origin))await connectionsClient().add({origin}).catch(()=>{});
  }
  // The list is on screen while the server wakes and loads; its window takes over when it is there.
  publish({phase:'setup',view:'servers',title:'Your e-servers.',message:'Choose an e-server to connect to. Or create your own.',error:''});setupWindow();
  return (await connectTo(origin,{chosen:true})).ok===true;
 }catch(error){dialog.showErrorBox('Could not open that e-server',error.message);return false;}
}
// THE TRAY MENU IS FOUR ITEMS, BY THE OWNER'S OWN LIST. Owen, 2026-11-07:
//   "e-app system tray icon right click drop down menu options should only be: Open / Change
//    server / --- / Sign out / Quit"
// Everything that used to live here is gone: "Cancel sign-in" (the sign-in window has its own
// cancel), "Check for updates" and "Restart to apply update" (a staged update still applies on
// the next launch, which is what `activateVersion` was built for). A later edit that wants a
// fifth item has to change this function AND tests/tray-menu.test.cjs, which is the point: the
// menu is a product decision, not a place to put a button.
function trayTemplate(){
	return [
		{label:'Open',click:show},
		{label:'Change server',click:changeServer},
		{type:'separator'},
		{label:'Sign out',click:()=>void signOutCompany()},
		{label:'Quit',click:()=>{quitting=true;app.quit();}},
	];
}

async function start(){
 await fs.mkdir(HOME,{recursive:true,mode:0o700});
 if(process.platform!=='win32')await fs.chmod(HOME,0o700);
 try{config=JSON.parse(await fs.readFile(path.join(HOME,'settings.json'),'utf8'));if(config.server)config.home=config.server=serverOrigin(config.home||config.server,{development});}catch{config={};}
 if(fixture)config.home=config.server=serverOrigin(fixture,{development:true});
 // The page's one filesystem capability, installed after `config` exists because every handler
 // checks the configured e-server origin. Tokens live in userData and survive a reboot.
 startLibrary();
 new MediaBridge({app,dialog,getWindow:()=>win,getOrigin:()=>config.server,serverFrame}).install(ipcMain);
 // THE LAST ANSWER THE ACCOUNT GAVE, before any window exists: `ground()` reads it for the frame
 // colour Electron paints ahead of the document, and the shell's own blocking script reads it
 // through the preload seam below. A machine with no cache and no session has none of this and
 // keeps the OS answer, which is all anybody can know then.
 themePreference=readThemeCache(THEME_CACHE);
 if(app.isPackaged)app.setAsDefaultProtocolClient('e-server');
 Menu.setApplicationMenu(null);
 try{tray=new Tray(trayIcon);tray.setToolTip('e-app');tray.setContextMenu(Menu.buildFromTemplate(trayTemplate()));tray.on('click',show);}catch{}
 // THE APP'S OWN FRAMES ASK THIS: the setup shell and the connected chrome (both file://, main
 // frame). It carries the account view and the server origin, never a token.
 ipcMain.handle('client:state',event=>{if(!localFrame(event)&&!chromeFrame(event))throw Error('This action is only available in e-server.');return state;});
 // DEXTER'S DOWNLOAD, asked by his locked page in the Harness frame. The frame learns only
 // that the download exists and when it finishes; his conversation lives on the e-server.
 const dexterFrame=(event,preloadUrl)=>{
  const frame=event.senderFrame;
  const frameUrl=frame?.url||(typeof preloadUrl==='string'?preloadUrl:'');
  return !!(dexter&&company?.authorized()&&company.key()===windowAccount&&dexterInbox(event.sender,frame,frameUrl));
 };
 ipcMain.on('dexter:available',(event,preloadUrl)=>{event.returnValue=dexterFrame(event,preloadUrl);});
 ipcMain.handle('dexter:download',async (event,required,modelId)=>{
  if(!dexterFrame(event))throw Error('Open Dexter from your inbox.');
  try{await dexter.register({required:required===true,modelId});}catch(error){console.error('[Dexter] setup:',error.name);throw Error('Dexter could not be set up on this desktop.');}
 });
 ipcMain.handle('dexter:remove',async (event,modelId)=>{
  if(!dexterFrame(event))throw Error('Open Dexter from your inbox.');
  try{await dexter.remove(modelId);}catch(error){console.error('[Dexter] removal:',error.name,error.code||'');throw Error('The model could not be deleted from this desktop.');}
 });
 ipcMain.handle('dexter:models',event=>{
  if(!dexterFrame(event))throw Error('Open Dexter from your inbox.');
  return dexter.localModels();
 });
 ipcMain.handle('dexter:device-id',async event=>{
  if(!dexterFrame(event))throw Error('Open Dexter from your inbox.');
  return (await device()).id;
 });
 ipcMain.handle('dexter:hosting',async (event,value)=>{
  if(!dexterFrame(event))throw Error('Open Dexter from your inbox.');
  if(value!==undefined)await dexter.setHosting(value);
  return dexter.hostingStatus();
 });

 // Choosing an e-server, from the list or from anywhere else. One path, so the switch
 // confirmation, the PIN session partition and the restart-on-switch cannot drift apart.
 ipcMain.handle('client:connect',(event,value)=>{local(event);company.require();return connectTo(value,{chosen:true});});
// THE PIN GATE'S WAY BACK. The server's own unlock screen is the only view with no navigation
// control; without this a person who does not know the PIN is trapped. The request is accepted
// from the server's frame only (serverFrame), closes that window's connection, and reopens the
// account's e-server list. The PIN session is not remembered, so re-entering the same server
// asks for the PIN again exactly as before.
ipcMain.handle('client:back-to-servers',async event=>{
 serverFrame(event);
 switching=true;
 try{handOver();leaveServer();await openServers();}finally{switching=false;}
 return {ok:true};
});
 ipcMain.handle('client:view',(event,value)=>{
  local(event);if(!['servers','add','create','delete','change-plan','nodes','media','messages'].includes(value))throw Error('Unknown view.');
  // The heading is the view's, and it is published from here so a second renderer (or a resume)
  // cannot show one view's title over another view's content.
  // Every sentence is here, so returning to the list never leaves another view's instruction
  // standing over the rows (measured: it did, in the same window).
  const copy={
   servers:['My Servers.','Choose an e-server to connect to. Or buy your own.'],
   add:['Add an e-server.','Type the HTTPS address of an e-server you can reach.'],
   create:['Buy Your E-Server.','Choose a plan. It is paid through Stripe.'],
   delete:['Delete your e-server.','Review what happens before confirming.'],
   media:['Media.','TV & Movies and Music of all your e-servers.'],
   messages:['Messages.','The conversations of all your e-servers.'],
   nodes:['This desktop.','The e-servers this desktop runs Dexter for.'],
   'change-plan':['Change plan.','Choose the plan this instance should use.']}[value];
  publish({view:value,title:copy[0],message:copy[1]});
  // THE PLANS ARE READ WHEN THE PAGE NEEDS THEM, not on every list paint: a price list only
  // matters to a person about to buy, and the catalogue may legitimately be absent.
  if(value==='create'||value==='change-plan')void refreshPlans();
  return state;
 });
 // The list's four calls answer, they never reject into the page. `local(event)` still throws for
 // any other renderer - that is the door, not a sentence - but everything AFTER the door is a
 // refusal the view can print: "sign in again" is a sentence, and an IPC rejection arrives wrapped
 // in Electron's plumbing ("Error invoking remote method ..."), which is not.
 const answered=work=>async(event,...args)=>{local(event);try{company.require();return await work(...args);}catch(error){return {ok:false,error:sentence(error)};}};
 ipcMain.handle('client:servers-refresh',answered(()=>refreshServers()));
 ipcMain.handle('client:tailnet-refresh',answered(()=>refreshTailnet()));
 ipcMain.handle('client:servers-add',answered(payload=>addServer(payload||{})));
 ipcMain.handle('client:servers-remove',answered((id,label)=>removeServer(String(id||''),String(label||''))));
 ipcMain.handle('client:servers-use',answered(async id=>{await connectionsClient().touch(String(id||'')).catch(()=>{});return {ok:true};}));
 // THE INSTANCE MENU'S OWN CALLS. Same door, same answer shape: a refusal is a sentence the view
 // prints, never an IPC rejection wrapped in Electron's plumbing.
 ipcMain.handle('client:auto-join',answered(origin=>setAutoJoin(String(origin||''))));
 ipcMain.handle('client:instances-refresh',answered(()=>refreshInstances()));
 ipcMain.handle('client:instance-plans',answered(()=>refreshPlans()));
 ipcMain.handle('client:instance-coupon',answered(async code=>({ok:true,coupon:await instancesClient().coupon(String(code||''))})));
 ipcMain.handle('client:instance-create',answered(payload=>createInstance(payload||{})));
 ipcMain.handle('client:payment-close',answered(()=>{closePayment();return {ok:true};}));
 ipcMain.handle('client:instance-payment-method',answered(id=>paymentMethodInstance(String(id||''))));
 ipcMain.handle('client:instance-plan',answered((id,plan)=>changePlanInstance(String(id||''),String(plan||''))));
 // Shared account dialogs use a bounded set of operations; the Company session stays here.
 ipcMain.handle('client:account-request',answered(async(method,...args)=>{
  const {AccountClient}=await import('./vendor/account-ui/account-client.mjs');
  const client=new AccountClient({baseUrl:accountsOrigin,client:'e-server/'+VERSION});
  return require('./account-actions.cjs').accountAction({company,client,
   refreshTheme:()=>readAccountTheme({force:true}),
   link:(provider,token,signal)=>provider==='microsoft'
    ? new CompanyMicrosoft({accounts:client,credential:()=>token,openExternal:url=>shell.openExternal(externalURL(url)),log:{append(){}}}).signIn(()=>{},signal)
    : providerSignIn(client,provider,{token,signal,openExternal:url=>shell.openExternal(externalURL(url))})
  },method,...args);
 }));
 // The rack's own questions. A refusal keeps its status, which is what the rack has words for.
 const rackAnswer=work=>async(...args)=>{try{return {ok:true,value:await work(...args)};}catch(error){return {ok:false,status:error?.status||0,error:sentence(error)};}};
 ipcMain.handle('client:instance-read',answered(rackAnswer((id,what)=>instancesClient().read(String(id||''),String(what||'')))));
 ipcMain.handle('client:instance-zone',answered(rackAnswer((id,zone)=>instancesClient().setZone(String(id||''),zone))));
 // The app's player, in the two documents that show it (closeChooser, above).
 ipcMain.on('client:library-music',(event,music)=>{try{local(event);}catch{return;}playerChanged(music);});
 ipcMain.on('client:library-ready',event=>{try{local(event);}catch{return;}libraryReady=true;deliverPlayer();});
 ipcMain.handle('client:library-front',answered(async()=>{showMedia();return {ok:true};}));
 ipcMain.on('client:app-music-shown',event=>{if(chromeFrame(event)){playerShownIn=event.sender;tellPlayer();}});
 ipcMain.on('client:app-music-command',(event,control,at)=>{
  if(!chromeFrame(event)||!['toggle','locked-toggle','play','pause','next','previous','seek','rate','duck','exit','open','share'].includes(control))return;
  if(control==='open'||control==='share')showMedia();
  commandLibrary(control,at);
 });
 ipcMain.on('client:server-music',(event,music)=>{
  if(!chromeFrame(event))return;
  // What follows a track is sent when it changes, and holds until it does.
  serverPlays=music&&!music.queue&&serverPlays?.key===music.key?{...serverPlays,...music}:music||null;
 });
 ipcMain.handle('client:library',answered(rackAnswer(async(name,...args)=>name==='link'?openExternal(String(args[0]||'')):library.call(String(name),args))));
 ipcMain.handle('client:bill',answered(async value=>{
  const url=new URL(String(value||''));if(url.protocol!=='https:'||url.hostname!=='invoice.stripe.com')throw Error('This is not a bill.');
  return {ok:await openExternal(url.href)};
 }));
 // My Servers as cards or as the rack, kept on this computer.
 ipcMain.handle('client:layout',answered(async value=>{config.layout=value==='list'?'list':'grid';await save();publish({});return {ok:true};}));
 ipcMain.handle('client:instance-undo',answered(id=>undoDeleteInstance(String(id||''))));
 ipcMain.handle('client:instance-delete',answered(id=>deleteInstance(String(id||''))));
 ipcMain.handle('client:instance-leave',answered(id=>leaveInstance(String(id||''))));
 ipcMain.handle('client:invitation',answered(async(id,inviteId,action)=>{
  try{return await instancesClient().invitation(id,inviteId,action);}
  finally{await refreshInstances();}
 }));
 // THE PERMISSION SCREEN'S TWO CALLS (desktop/preload.cjs wires them, so Diana's document carries
 // no script of ours): its answer, and the state to paint. Both are guarded to that one file.
 ipcMain.handle('client:nodes',answered(()=>({ok:true,device:label(),nodes:dexter?.nodes()??[]})));
 ipcMain.handle('client:node-leave',answered(async origin=>{
  if(!dexter)throw Error('Dexter is not available on this desktop.');
  return {ok:true,told:await dexter.leaveNode(String(origin||''))};
 }));
 ipcMain.handle('client:permission-state',event=>{permissionFrame(event);return {...state,permission:permissionState};});
 ipcMain.on('client:permission-answer',(event,value)=>{try{permissionFrame(event);}catch{return;}void finishPermission(String(value||'deny'));});
 // OWEN, 2026-12-09: "you should have made an update mechanism that actually works." The download
 // and the verification were fine; what was missing was a way to APPLY one. This is that way: the setup
 // window's own door (`local`), the same verified `applyStaged` the poller uses, and the same dialog
 // that asks before a restart.
 ipcMain.handle('client:apply-update',async event=>{local(event);return applyStaged(true);});
 // THE UPDATE WINDOW'S BUTTON (Owen, 2026-12-22: "same as e-app-android"): the press is the
 // consent, so no second dialog. Answered by the window's own main frame, setup or chrome.
 ipcMain.handle('client:install-update',async event=>{if(!localFrame(event)&&!chromeFrame(event))throw Error('This action is only available in e-server.');return applyStaged(true,true);});
 ipcMain.handle('client:update-art',event=>{if(!localFrame(event)&&!chromeFrame(event))return '';try{return nativeImage.createFromPath(path.join(__dirname,'icon.png')).resize({width:136,height:136}).toDataURL();}catch{return '';}});
 ipcMain.handle('client:retry',async event=>{local(event);company.require();if(state.phase==='update-error')await checkUpdate(true);else if(win){win.reload();closeChooser();showWindow(win);}else await connect();});
 // The two things a person may do about a stale build. `remote(event)` is the existing
 // main-frame-only guard, so the page itself cannot press these: only this preload's buttons
 // send them, and a frame that is not the connected server's main frame gets a refusal.
 ipcMain.on('client:build-action',(event,action)=>{try{remote(event);}catch{return;}if(!buildWatch)return;if(action==='reload')void buildWatch.refresh();else if(action==='dismiss')buildWatch.dismiss();});
 // THE THEME SEAM, in the two directions it is needed (ticket c28be1de).
 // `theme:cached` is SYNCHRONOUS on purpose: desktop/preload.cjs reads it while the shell document
 // is still parsing, because a blocking classic script is the only shape that finishes before the
 // first frame (desktop/theme-shell.js). It answers a preference already in memory - no file read,
 // no service call, no token - and only to THIS window's own preload: any other sender gets ''.
 ipcMain.on('theme:cached',event=>{
  event.returnValue='';
  // THE PERMISSION SCREEN ASKS THIS BEFORE ITS FIRST PAINT (desktop/preload.cjs): it is the app's
  // own document, and a palette is not a secret. Anything else still gets ''.
  const permissionDocument=win&&!win.isDestroyed()&&event.sender===win.webContents
   &&showingFile(win,permissionFile);
  const chromeDocument=win&&!win.isDestroyed()&&event.sender===win.webContents
   &&shellAttach.isShell(win.webContents.getURL(),config.server);
  if(!permissionDocument&&!chromeDocument&&(!setup||setup.isDestroyed()||event.sender!==setup.webContents))return;
  event.returnValue=themePreference||'';
 });
 // A window that has the person's attention again asks whether the account document changed (a
 // save in e-server's settings panel). Read-only and bounded by THEME_REFRESH_MIN_MS; it answers
 // the preference the window is already wearing and repaints through `client:state`.
 //
 // IT REPUBLISHES AS IT ANSWERS, which is not redundant: a publish is a broadcast, and a window
 // that is still loading can miss the one that carried the theme (the trap setupWindow's own
 // did-finish-load handler documents). A window that has just asked is listening by definition,
 // so this closes the window where a theme read landing during load painted the OS answer for
 // ever. The read's own publish still covers an answer that arrives later.
 ipcMain.handle('client:theme-refresh',event=>{local(event);void readAccountTheme();publish({});return {ok:true,theme:themePreference||''};});
 ipcMain.handle('client:installer',event=>{local(event);return shell.openExternal(installer);});
 ipcMain.handle('client:external',(event,value)=>{remote(event);return openExternal(value);});
 ipcMain.handle('client:embedded-video-playing',hasPlayingEmbeddedVideo);
 // This computer's own name (its hostname), for Media's list of the person's devices playing.
 // One record for this client whatever server it is on, in settings.json: a server's own storage is
 // cleared by a major update, and is not kept at all where this computer has no keyring.
 ipcMain.handle('client:last-app',async(event,route)=>{
  if(!chromeFrame(event))throw Error('This action is only available in e-server.');
  if(/^[a-z]{1,24}$/.test(String(route||''))&&route!==config.lastApp){config.lastApp=route;await save();}
  return config.lastApp||'';
 });
 ipcMain.handle('client:device-name',event=>{if(!chromeFrame(event))throw Error('This action is only available in e-server.');return {name:label(),type:'computer'};});
 // CALL HELP (Owen, 2026-12-22: "assume users are dumb and need simple beautiful prompts"). When a
 // call cannot open the camera or microphone the call window asks why, opens the one Settings page
 // that fixes it, and asks again. The Settings addresses are a fixed list: nothing from the page
 // becomes a URL. A saved "denied" for this server is forgotten only when the person presses
 // "Try again" in that window, and they are asked again in this app's own words.
 ipcMain.handle('client:call-device',async event=>{
  if(!chromeFrame(event))throw Error('Open e-server first.');
  return (await device()).id;
 });
 ipcMain.handle('client:media-help',event=>{
  if(!chromeFrame(event))throw Error('This action is only available in e-server.');
  const os=kind=>{try{return systemPreferences.getMediaAccessStatus?systemPreferences.getMediaAccessStatus(kind):'unknown';}catch{return 'unknown';}};
  return {platform:process.platform,microphone:os('microphone'),camera:os('camera'),saved:mediaDecision(home())||''};
 });
 ipcMain.handle('client:media-settings',(event,kind)=>{
  if(!chromeFrame(event))throw Error('This action is only available in e-server.');
  const camera=kind==='camera';
  const page={win32:camera?'ms-settings:privacy-webcam':'ms-settings:privacy-microphone',
   darwin:'x-apple.systempreferences:com.apple.preference.security?'+(camera?'Privacy_Camera':'Privacy_Microphone')}[process.platform];
  if(!page)return false;
  return shell.openExternal(page).then(()=>true,()=>false);
 });
 ipcMain.handle('client:media-retry',async event=>{
  if(!chromeFrame(event))throw Error('This action is only available in e-server.');
  if(process.platform==='darwin'){for(const kind of ['microphone','camera'])await systemPreferences.askForMediaAccess(kind).catch(()=>false);}
  if(mediaDecision(home())!=='granted'||mediaGrant.microphone!==true){
   mediaGrant={camera:null,microphone:null};
   const answer=await askMedia();
   await rememberMediaDecision(home(),answer.camera?'granted':'denied');
  }
  return {...mediaGrant};
 });
 ipcMain.handle('client:provider',(event,value)=>{remote(event);externalAuth=true;return openExternal(value);});
 ipcMain.handle('client:microsoft',event=>{remote(event);return microsoft();});
 ipcMain.handle('client:cancel-signin',event=>{remote(event);return cancelSignIn();});
 // The server page's two bridge actions. `remote(event)` is the existing main-frame-only guard
 // (this exact window, this exact origin): any other renderer gets a refusal, not an answer, and
 // nothing here can be reached from the setup window or from a frame the app did not load.
 ipcMain.handle('client:handoff',(event,next)=>{serverFrame(event);return bindCompanySession(next);});
 ipcMain.handle('client:pin-recovery',async event=>{
  serverFrame(event);
  const origin=config.server,session=activeSession,token=companyToken();
  if(!session||!token||!origin.startsWith('https://'))return '';
  const response=await session.fetch(origin+'/auth/pin-reset',{
   method:'POST',credentials:'include',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',[HEADER]:CLIENT,Origin:origin},
   body:JSON.stringify({step:'begin'})
  });
  if(!response.ok||session!==activeSession||origin!==config.server)return '';
  const value=await response.json();
  return typeof value.challenge==='string'?value.challenge:'';
 });
 ipcMain.handle('client:signout',event=>{serverFrame(event);return endCompanySession();});
 // ── the live user feed's three doors (desktop/live-feed.cjs, desktop/preload.cjs) ────────────
 // All three are `remote(event)`: only the connected server's own main frame, in this window, may
 // ask for this install's identity, put the permission question, or report what the feed is doing.
 // None of them takes an argument from the page that names a server, a device or a permission —
 // the main process already holds all three.
 ipcMain.handle('client:device',event=>{remote(event);return device();});
 ipcMain.handle('client:media-ask',event=>{feedSender(event);return askMedia();});
 // The renderer's answers to the feed's own two questions, and the last thing a dying document says.
 // All of them are `remote(event)`: only the connected server's main frame, in this window, may
 // answer for the camera that window opened.
 ipcMain.on('client:feed-state',(event,states)=>{try{feedSender(event);}catch{return;}answerStates(states);});
 ipcMain.on('client:feed-frame',(event,id,frame)=>{
  try{feedSender(event);}catch{return;}
  const answer=feedGrabs.get(String(id||''));
  if(!answer)return;
  feedGrabs.delete(String(id||''));
  answer(frame?Buffer.from(frame):null);
 });
 ipcMain.on('client:feed-gone',event=>{try{feedSender(event);}catch{return;}stopFeed('the camera document went away');});
 // The feed's own status, so a refusal (a `stale_epoch`, a server without the route) is visible in
 // this app rather than only in a closed socket. `[live-feed]` lines on this process's own console
 // are the other half; both are the app's log, and neither is chrome in the window.
 ipcMain.handle('client:feed-status',event=>{remote(event);return feedStatus;});
 ipcMain.on('client:signin-finished',event=>{try{remote(event);externalAuth=false;}catch{}});
 boot('company-init-start');
 const accounts=await initializeCompany();
 boot('company-init-done');
 ipcMain.handle('company:username-available',(event,username)=>{local(event);return company.client.usernameAvailable(username);});
 ipcMain.handle('company:login',async(event,identifier,password)=>{local(event);await company.login(identifier,password);await afterCompany();return company.view();});
 ipcMain.handle('company:provider',async(event,provider)=>{local(event);if(!['microsoft','google','steam','discord'].includes(provider))throw Error('Choose a sign-in provider.');await company.signIn(provider);await afterCompany();return company.view();});
 ipcMain.handle('company:providers',event=>{local(event);return accounts.providers();});
 ipcMain.handle('company:finish',async(event,username,password)=>{local(event);await company.finish(username,password);await afterCompany();return company.view();});
 ipcMain.handle('company:cancel',event=>{local(event);company.cancel();});
 // SIGN OUT IS THE SAME ACTION IN BOTH DOCUMENTS. The setup shell and the connected chrome are
 // both the app; the chrome's account menu calls this from a file:// main frame, which `local`
 // (shell.html only) refused. Allow the app's own chrome, and nothing else.
 ipcMain.handle('company:signout',event=>{
  let setupFrame=false;
  try{setupFrame=localFrame(event)&&event.senderFrame.url===pathToFileURL(shellFile).href;}catch{}
  let chromeFrame=false;
  try{chromeFrame=!!(win&&!win.isDestroyed()&&event.sender===win.webContents&&event.senderFrame===event.sender.mainFrame&&shellAttach.isShell(win.webContents.getURL(),config.server));}catch{}
  if(!setupFrame&&!chromeFrame)throw Error('This action is only available in e-server.');
  return signOutCompany();
 });
 await company.restore();
 boot('company-restored');
 // THE ENGINE'S TRUST LIST IS A FUNCTION, NOT A SNAPSHOT: `config.server` is the server this person
 // connected to, and it changes when they switch servers. Every bridge call re-reads it, and the
 // engine stops on navigation away from that origin, on window destroy and on quit.
 // The default manifest and executable come from the installed desktop build.
 let dexterPack;
 const customPack=development&&process.env.E_APP_DEXTER_MANIFEST;
 const bundledRoot=customPack?undefined:path.join(__dirname,'local-ai','dist','runtime');
 try{dexterPack=JSON.parse(await fs.readFile(customPack||path.join(bundledRoot,'manifest.json'),'utf8'));}
 catch(error){if(error.code!=='ENOENT'||customPack)console.error('[Dexter] manifest:',error.name,error.code||'');}
 const dexterModel=dexterPack?.models?.['m1-q3'];
 const localAI=createLocalAI({
  app,manifest:dexterModel?{engine:dexterPack.engine,models:{'m1-q3':dexterModel}}:undefined,
  bundledRoot,wireIpc:false,debug:DEBUG_MODE,onProgress:progress=>dexter?.progress(progress,'nano'),
  config:{
   quant:{cpu:['q3'],t1:['q3'],t2:['q3'],t3:['q3']},loops:{0:2,1:2,2:2,3:2},
   candidates:{default:[{cache:'per_loop',kvq:'f16'}]},
   // Measured 2026-12-18 on this checkpoint at two loops: 56 layers hold a conversation, 14 of them in
   // full. Counting 40 planned a window the card could not hold, and the engine died reading a prompt.
   arch:{recurrentLayers:28,fullEvery:4},
   // The whole conversation stays on the card: in system RAM it is longer, and slower to read and write.
   memory:{cpuT1:{threadFraction:0.5},spillFraction:0},
   tier1:{cpuBoost:{cores:12,bytes:24*1024**3,loops:2}},
   // Off, its work memory grows with the window: 3.2 GB at 95,232 tokens, against 0.15 GB.
   server:{parallel:1,flashAttention:'on',modelName:'dexter'},
  },
 });
 const qwenEngines={};
 for(const [modelId,modelKey,paramsB,attentionLayers,kvHeads,ramFloor,family] of [
  ['lite','m2',9,8,4,16,'qwen35'],['plus','m3',27,16,4,32,'qwen35'],
  ['pro','m4',35,10,2,48,'qwen4exp'],
 ]){
  const quant=modelKey+'-q4';
  const checkpoint=dexterPack?.models?.[quant];
  if(!checkpoint)continue;
  // What a conversation may hold on each rung: the CPU reads too slowly to fill a long one.
  const context={min:{0:8192,1:8192,2:32768,3:32768},target:{0:8192,1:16384,2:131072,3:262144}};
  const experts=modelKey==='m4';
  qwenEngines[modelId]=createLocalAI({
   app,manifest:{engine:{...(dexterPack.modelEngines?.[quant]??dexterPack.engine),family,overrides:null},models:{[quant]:checkpoint}},
   bundledRoot,wireIpc:false,debug:DEBUG_MODE,runtimeId:modelKey,
   onProgress:progress=>dexter?.progress(progress,modelId),
   config:{
    ids:{model:modelKey},model:{paramsB},
    quant:{cpu:['q4'],t1:['q4'],t2:['q4'],t3:['q4']},
    arch:{recurrentLayers:attentionLayers,fullEvery:1,kvHeads,headDim:256,stateBytes:256*1024**2,
     extraTokenBytes:experts?6144:0},
    loops:{0:1,1:1,2:1,3:1},ctx:{max:262144,...context},
    expertSplit:experts?[{batch:4096,deviceBytes:4.1*1024**3},{batch:512,deviceBytes:2.4*1024**3}]:null,
    partialOffload:experts?null:{maxContext:65536},
    speculativeMtp:{reserveGiB:1.5,expertSplit:experts},
    minimums:{cpu:{logicalCores:8,ramBytes:ramFloor*1024**3}},
    memory:{cpuT1:{threadFraction:0.5},spillFraction:0},
    server:{parallel:1,minContext:8192,modelName:'dexter'},
   },
  });
 }
 for(const [modelId,spec] of Object.entries(dexterPack?.deepseekTiers??{})){
  const checkpoint=dexterPack.models?.[spec.key];
  const enginePack=dexterPack.modelEngines?.[spec.key];
  if(!checkpoint||!enginePack)continue;
  qwenEngines[modelId]=createLocalAI({
   app,manifest:{engine:enginePack,models:{[spec.key]:checkpoint}},
   bundledRoot,wireIpc:false,debug:DEBUG_MODE,runtimeId:spec.id,
   onProgress:progress=>dexter?.progress(progress,modelId),
   config:{
    ids:{model:spec.id},diskBacked:{minimumBytes:spec.minimumBytes},
    loops:{0:1,1:1,2:1,3:1},ctx:{min:{0:8192,1:8192,2:8192,3:8192},target:{0:8192,1:16384,2:32768,3:65536}},
    server:{parallel:1,minContext:8192,modelName:'dexter',flashAttention:'auto'},
   },
  });
 }
 const tierKeys={nano:'m1-q3',lite:'m2-q4',plus:'m3-q4',pro:'m4-q4',
  ...Object.fromEntries(Object.entries(dexterPack?.deepseekTiers??{}).map(([id,spec])=>[id,spec.key]))};
 const artifacts=Object.fromEntries(Object.entries(tierKeys).flatMap(([id,key])=>{
  const model=dexterPack?.models?.[key];
  return model?[[id,crypto.createHash('sha256').update([model,...(model.companions??[]),...(model.vision?[model.vision]:[])].map(file=>file.sha256).join('\n')).digest('hex')]]:[];
 }));
 if(dexterModel) dexter=createDexterLink({
  // Dexter's failures are reported as the engine's: its error lines name a stage and an
  // error's NAME only (desktop/dexter.cjs), never a prompt or an answer.
  log:{...console,error:(...parts)=>{console.error(...parts);diagnostics.capture('failure','DexterEngine',parts.map(String).join(' '),[],{surface:'dexter-engine'});}},
  engine:localAI,models:qwenEngines,artifacts,server:home,
  onCatalogMismatch:()=>updateSoon(),
  deviceId:(await device()).id,
  deviceName:label(),
  socket:serverSocket,
  saveCredential:(origin,token)=>keepNodes(company.key(),origin,token),
  onDownload:progress=>{if(win&&!win.isDestroyed())win.webContents.send('dexter:download-progress',progress);},
  // WHAT THIS COMPUTER HOSTS IS THE COMPUTER'S CHOICE, NOT THE ACCOUNT'S (Owen, 2026-12-22: signing
  // in to another account on the same machine started downloading every default model, because the
  // choice was kept per account and the other account had none). One choice per machine, under
  // `machine`; an install that only has per-account choices adopts the signed-in account's, else
  // the first one saved, so nobody's selection is lost.
  readHosting:()=>{
   const all=config.dexterHosting||{};
   const saved=all.machine||all[company.key()]||Object.values(all).find(value=>value&&typeof value==='object');
   if(!saved||saved.catalogVersion===2)return saved;
   const oldModels={lite:'nano',pro:'lite',ultra:'plus','ultra-max':'pro'};
   return {...saved,selected:Array.isArray(saved.selected)?saved.selected.map(id=>oldModels[id]).filter(Boolean):null};
  },
  saveHosting:async value=>{
   const previous=config.dexterHosting;
   const updated={...previous,machine:{...value,catalogVersion:2}};
   config.dexterHosting=updated;
   try{await save();}
   catch(error){if(config.dexterHosting===updated)config.dexterHosting=previous;throw error;}
  },
 });

 // A previous run may have died holding VRAM: adopt its engine if it is still healthy, kill it if not.
 await localAI.recover().catch(()=>{});
 // Release alternative engines after a crash. The signed-in account's mode decides what to warm.
 await Promise.all(Object.values(qwenEngines).map(async runtime=>{
  await runtime.recover();
  await runtime.stop();
 })).catch(()=>{});
 boot('local-ai-recovered');
 resumeNodes();
 ready=true;const link=process.argv.find(v=>v.startsWith('e-server:'));
 const resume=config.resumeAfterUpdate;
 if(resume){delete config.resumeAfterUpdate;await save();}
 const wakes=()=>{for(const wake of ['resume','unlock-screen'])powerMonitor.on(wake,()=>updateSoon(15000));};
 // OPENED BY A LINK: that server is the first screen, not the list over it.
 if(link&&await receiveLink(link)){boot('opened-by-link');schedule();wakes();return;}
 const resuming=!link&&!!resume&&Date.now()-resume.at<10*60000&&company?.authorized()&&company.key()===resume.account;
 if(resuming){
  // Just updated: no update window and no server list. Back to the server, as the window was.
  boot('resume-after-update');resumeShow=resume.shown;resumeWorkspace=typeof resume.workspace==='string'?resume.workspace:null;
  await Promise.all([refreshServers(),refreshInstances()]).catch(()=>{});
  const back=await connectTo(resume.server).catch(()=>({ok:false}));
  if(back.ok){schedule();wakes();return;}
  resumeShow=null;
 }
 boot('update-check-start');
 if(await checkUpdate(true))return;
 boot('update-check-done');
 // THE INSTANCE MENU IS ALWAYS THE FIRST SCREEN OF A SIGNED-IN LAUNCH. Owen, 2026-11-09:
 // "e-server instance selection menu should always be the first screen a signed in user sees
 // once the app has booted or the user just signed in." So the remembered server is a memory the
 // list offers, never a place the app opens on its own. `openOnStart` is retired here, and an
 // older settings file that still carries it is cleaned on the way in.
 if(config.openOnStart){delete config.openOnStart;await save();}
 // AUTO JOIN IS THE ONE EXCEPTION, and it is the person's own switch (Owen, 2026-12-11). Only this
 // launch path asks: a sign-in, Server List and Change server all still open the list.
 const skipAutoJoin=!!link||!!pendingLink;
 if(skipAutoJoin||!await autoJoin()){
  if(company?.authorized())await afterCompany();else await connect();
 }
 boot('first-window-requested');
 schedule();wakes();
}
app.on('before-quit',()=>{quitting=true;library?.downloads?.stop();clearTimeout(pollTimer);instancePoller.stop();auth?.abort();company?.cancel();
 // the camera window is `show:false` and would otherwise keep the app's window count above zero
 try{if(captureWindow&&!captureWindow.isDestroyed())captureWindow.destroy();}catch{}
 captureWindow=null;captureReady=null;stopFeed('the app is quitting');});
app.on('window-all-closed',()=>{if(!restartOnClosed&&!switching&&(!tray||quitting))app.quit();});
