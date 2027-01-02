// THE BAR'S CONTROLLER, PORTED FROM e-server AND OWNED BY THE e-app FROM HERE ON.
//
// Owen, 2026-11-09: "simply remove the top nav bar from e-server, and make sure all it's code and
// functionality is moved to e-app." This is that move: it is `/root/e-server/api/shell.py`'s
// `HOST_SCRIPT` (port 2026-11-09), with the substitutions that only make sense in the client —
// every one of them named at the line it happens, and nothing else reworded.
//
// Each document keeps its own navigation ID and token, including while it is hidden.
(function(){
"use strict";
/* ── her copy, verbatim; the tests read it out of api/shell.py's COPY ───────────────────── */
var COPY={"opening_heading": "Opening {destination}…", "opening_detail": "Waiting for the page.", "502": ["Page unavailable", "The e-server could not load this page. Try again in a moment."], "403": ["Access denied", "This account does not have permission to open this page."], "404": ["Page not found", "This page is not available at this address."], "timeout": ["Page did not open", "The page has not reported that it is ready. Try again or choose another destination."], "network": ["Page unavailable", "The page could not be loaded. Check your connection and try again."], "signin": ["Sign-in required", "Open Account to sign in again."]};
var RETRY_LABEL="Try again",SIGNIN_LABEL="Open Account",TIMEOUT_MS=15000;
var DESTINATIONS=[["agents", "Agents", "/agent/harness"], ["swarm", "Swarm", "/agent/harness/epsilons"], ["processes", "Processes", "/agent/harness/processes"], ["messages", "Messages", "/agent/harness/people"], ["storage", "File Storage", "/system/file-storage"], ["media", "Media", "/media"], ["pages", "Pages", "/pages"], ["marketplace", "Marketplace", "/marketplace"], ["system", "System", "/system"], ["security", "Security", "/security/monitors"], ["events", "Events", "/system/events"]];
var ASKED=String(new URLSearchParams(location.search).get("route")||"");

var bar=document.getElementById("shell-bar");
var frame=document.getElementById("shell-frame");
var status=document.getElementById("shell-status");
var statusHeading=document.getElementById("shell-status-heading");
var statusDetail=document.getElementById("shell-status-detail");
var retry=status.querySelector('[data-action="retry-content"]');
var content=document.getElementById("shell-content");
var live=document.createElement("p");
live.className="sf-live";live.setAttribute("role","status");live.setAttribute("aria-live","polite");
document.body.append(live);

function byKey(key){
 for(var i=0;i<DESTINATIONS.length;i++)if(DESTINATIONS[i][0]===key)return DESTINATIONS[i];
 return null;
}
function destinations(){return document.querySelectorAll("[data-destination], [data-home-destination]")}

/* Keep one Harness, File Storage and Media document per connected window.
   Other destinations get a fresh document, staged behind the visible one. */
var harnessRoutes={agents:"inbox",swarm:"epsilons",processes:"processes",messages:"people"};
var workspaceRoutes=new Set(["storage","media","pages","marketplace","system","security","events","settings"]);
var resident=new Map();
var scrollPositions=new Map();
var active=null,pending=null,sequence=0,lastRoute=null;
var loadingIndicator=document.getElementById("shell-loading");
var musicIsland=document.getElementById("shell-music");
var musicToggle=musicIsland?.querySelector(".sf-music-toggle");
var musicOpen=musicIsland?.querySelector(".sf-music-open");
var lockedMusicTrack=musicIsland?.querySelector(".sf-music-locked-track");
var musicHome=musicIsland?.parentElement;
var PARENT_HINT=/^[a-z][a-z0-9+.-]*:\/\/[^\/?#\s]+$/i.test(location.origin)?location.origin:"null";
var phone=window.matchMedia("(max-width: 599px)");
var home=document.getElementById("shell-home");
var homeLink=document.getElementById("nav-home");
var navigationMenu=document.getElementById("shell-menu");
var navigationStyle="grid",navigationRead=0,navigationChoices={};
/* A phone or a tablet by what it is, not by the window's width: one turned sideways is still
   mobile, and a narrow window on a computer is still a desktop. */
var touchDevice=window.matchMedia("(hover: none) and (pointer: coarse)");
function navigationChoice(settings){
 var mobile=touchDevice.matches||/EasterAndroid\//.test(navigator.userAgent);
 return mobile&&settings.mobileNavigationStyle||settings.navigationStyle;
}
var toolbar=document.getElementById("shell-view-toolbar");
var backHome=document.getElementById("shell-back-home");
var viewTitle=document.getElementById("shell-view-title");
var viewAvatar=document.getElementById("shell-view-avatar");
var avatarGlyph=viewAvatar.querySelector("span");
var avatarImage=viewAvatar.querySelector("img");
var viewPresence=document.getElementById("shell-view-presence");
/* A person's status on their picture, as Messages shows it (Owen, 2026-12-22). */
var PRESENCE_WORDS={online:"Online",away:"Away",mobile:"Offline · reachable on mobile",offline:"Offline"};
avatarImage.addEventListener("load",function(){avatarImage.hidden=false;});
avatarImage.addEventListener("error",function(){avatarImage.hidden=true;});
var railButton=document.getElementById("shell-open-rail");
/* AUDIO CALL from a private chat's top bar (Owen, 2026-12-22): just left of the drawer toggle.
   Messages names the other person; the call itself is call.js's, in this same window. */
var callButton=document.getElementById("shell-call");
var mobileView=null;
var reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
var surfaceAnimation=null,openingTile=null;

function cancelSurfaceAnimation(){
 surfaceAnimation?.cancel();
 surfaceAnimation=null;
}
function animateSurface(node,transform,origin="center"){
 cancelSurfaceAnimation();
 if(reducedMotion.matches||typeof node.animate!=="function")return;
 surfaceAnimation=node.animate([
  {opacity:.65,transform:transform,transformOrigin:origin},
  {opacity:1,transform:"none",transformOrigin:origin}
 ],{duration:220,easing:"cubic-bezier(.2,.75,.25,1)"});
}
reducedMotion.addEventListener("change",function(){
 if(reducedMotion.matches)cancelSurfaceAnimation();
});

/* THE TILE PRESSED IS WHAT LOADS (Owen, 2026-12-23): it becomes the loading animation, and the
   floating "Loading…" is kept for openings no tile started. */
function markOpeningTile(tile){
 if(openingTile){openingTile.removeAttribute("data-opening");openingTile.removeAttribute("aria-busy");}
 openingTile=tile;
 if(openingTile){openingTile.setAttribute("data-opening","");openingTile.setAttribute("aria-busy","true");}
 paintLoading();
}
function tileOrigin(){
 if(!openingTile||reducedMotion.matches)return "center";
 var tile=openingTile.getBoundingClientRect(),viewport=content.getBoundingClientRect();
 return (tile.left-viewport.left+tile.width/2)+"px "+(tile.top-viewport.top+tile.height/2)+"px";
}

var VIEW_ICONS={
 swarm:'<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.8 7.2 6.3 15.8M13.2 7.2l4.5 8.6M7.5 18h9"/>',
 processes:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3M13 15h4"/>',
 tools:'<path d="M14.5 6.5a4.5 4.5 0 0 1 5.6-3.4l-2.9 2.9.8 2.2 2.2.8 2.7-2.7a4.5 4.5 0 0 1-6 5.4L8.4 20.2a2.4 2.4 0 0 1-3.4-3.4l8.5-8.5a4.5 4.5 0 0 1 1-1.8Z" transform="translate(-1 0)"/>',
 storage:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 13h18M7 16h.01M11 16h.01"/>',
 files:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'
};
var RAILS={
 agents:["Agent tools","tools"],
 swarm:["Ticket details","files"],
 processes:["Process details","processes"],
 messages:["Shared files","files"],
 storage:["File controls","tools"],
 marketplace:["Release details","tools"]
};
function viewIcon(icon){
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+VIEW_ICONS[icon]+'</svg>';
}
function paintDrawerButton(button,drawer){
 button.setAttribute("aria-label",drawer[0]);button.title=drawer[0];
 if(button.dataset.icon===drawer[1])return;
 button.dataset.icon=drawer[1];
 button.innerHTML=viewIcon(drawer[1]);
}
// The letters the inbox shows for the same name (e-server's PeoplePanel `initials`): one word
// gives its first letter, more give the first letters of the first and last ("Family Chat" -> FC).
function initialsOf(title){
 const words=title.trim().split(/\s+/).filter(Boolean);
 if(!words.length)return "";
 const first=Array.from(words[0])[0]||"";
 const last=words.length>1?Array.from(words[words.length-1])[0]||"":"";
 return (first+last).toLocaleUpperCase();
}
var PERSON_ROUTES=new Set(["agents","messages"]);
function paintViewAvatar(route,title,avatar,presence){
 var word=PRESENCE_WORDS[presence]||"";
 viewPresence.hidden=!word;
 if(word){viewPresence.dataset.presence=presence;viewPresence.setAttribute("aria-label",word);viewPresence.title=word;}
 avatarGlyph.textContent=initialsOf(title);
 if(avatar===(avatarImage.getAttribute("src")||""))return;
 avatarImage.hidden=true;
 if(avatar)avatarImage.src=avatar;
 else avatarImage.removeAttribute("src");
}
function usesMobileList(route){
 return Object.prototype.hasOwnProperty.call(harnessRoutes,route)||workspaceRoutes.has(route);
}
function mobileListView(){
 return phone.matches&&home.hidden&&mobileView&&usesMobileList(mobileView.route);
}

function paintMobileView(){
 var opened=phone.matches&&mobileView!==null;
 bar.toggleAttribute("data-mobile-app",opened);
 toolbar.hidden=!opened;
 if(!opened)return;
 var state=active&&active.route===mobileView.route?active.mobile:null;
 var detail=mobileListView()&&state?.view==="detail";
 var rail=detail&&RAILS[mobileView.route];
 toolbar.setAttribute("aria-label",mobileView.label+" toolbar");
 viewTitle.textContent=(detail&&state.title)||mobileView.label;
 /* A picture belongs to a person or an agent: a conversation in Agents or Messages. A page like
    Events > System Log is not somebody, so it gets no picture and no letters (Owen, 2026-12-22). */
 var person=detail&&PERSON_ROUTES.has(mobileView.route);
 viewAvatar.hidden=!person;
 railButton.hidden=!rail;
 if(person){
  paintViewAvatar(mobileView.route,state.title,state.avatar,state.presence);
 }
 if(rail){
  paintDrawerButton(railButton,rail);
  if(!state.railAvailable)railButton.title="Details unavailable";
 }
 railButton.disabled=!state?.railAvailable;
 var calling=Boolean(detail&&mobileView.route==="messages"&&state.call);
 callButton.hidden=!calling;
 callButton.title=calling?"Audio call "+(state.call.name||""):"Audio call";
 callButton.setAttribute("aria-label",callButton.title);
 /* Disabled, never hidden, with the reason, exactly as the drawer's own call button. */
 callButton.disabled=calling&&!state.call.callable;
 if(callButton.disabled&&state.call.why)callButton.title=state.call.why;
 railButton.setAttribute("aria-expanded",String(Boolean(detail&&state.railOpen)));
 paintInstanceLabels();
}
function mobileCommand(entry,control,storageFragment){
 if(!entry||!entry.node.contentWindow||!usesMobileList(entry.route))return;
 entry.node.contentWindow.postMessage({
  type:"shell:mobile-command",navigationId:String(entry.id),token:entry.token,
  enabled:phone.matches,control:control,storageFragment:storageFragment
 },SERVER_ORIGIN);
}
function setMobileView(route,label){
 home.hidden=true;
 leftView=null;
 mobileView={route:route,label:label};
 paintMobileView();
}
/* HOME IS OVER THE VIEW, NOT INSTEAD OF IT (Owen, 2026-12-29): with the grid, its button pressed again
   on the home screen returns to the view that was there, exactly as it was. */
var leftView=null;
function showHome(){
 var returning=home.hidden&&Boolean(active&&!active.node.hidden);
 if(home.hidden&&mobileView)leftView={
  entry:returning?active:null,route:returning?active.route:null,mobileView:mobileView,title:document.title,
  status:!status.hidden,request:pending&&{route:pending.route,source:pending.source,storageFragment:pending.storageFragment}
 };
 stopPending();
 cancelSurfaceAnimation();
 if(active){
  if(returning)active.node.classList.add("sf-resting");
  active.node.hidden=true;active.node.inert=true;
 }
 status.hidden=true;
 setLoading(false);
 currentMark("home");
 mobileView=null;
 home.hidden=false;
 if(returning)animateSurface(home,"translateY(6px) scale(.99)");
 document.title="Home — e-server";
 paintMobileView();
 document.getElementById("shell-home-title").focus();
 warmSoon();
}
function closeHome(){
 var view=leftView,entry=view?.entry;
 if(!view||entry&&(entry!==active||!entry.node.isConnected))return;
 cancelSurfaceAnimation();
 leftView=null;
 home.hidden=true;
 if(entry){
  entry.node.classList.remove("sf-resting");
  entry.node.hidden=false;
  entry.node.inert=false;
  shownAgain(entry);
 }
 status.hidden=!view.status;
 mobileView=view.mobileView;
 currentMark(view.route);
 paintMobileView();
 document.title=view.title;
 if(entry)animateSurface(entry.node,"translateY(6px) scale(.99)");
 if(view.status)statusHeading.focus();
 else if(entry)entry.node.contentWindow.focus();
 say(mobileView.label+" opened.");
 /* It was still opening when the home screen was: it goes on opening. */
 if(view.request)navigate(view.request.route,{source:view.request.source,storageFragment:view.request.storageFragment});
}
/* A kept page may have been out of sight for hours: it looks again now. */
function shownAgain(entry){
 if(entry.key&&entry.key!=="harness"&&entry.node.contentDocument)entry.node.contentDocument.dispatchEvent(new Event("easter:shown"));
}
function openNavigation(){
 if(navigationStyle==="list"){
  if(!navigationMenu.open)navigationMenu.showModal();
  homeLink.setAttribute("aria-expanded","true");
 }else showHome();
}
/* WITH THE LIST THERE IS NO HOME SCREEN (Owen, 2026-12-28): the window opens on the sub-app this
   client last had open, or Agents when there is no record. The record is the client's own, one for
   every server, kept in the app's settings (desktop/main.cjs, MainActivity.java) so it outlives
   exits, restarts and updates. A browser, or an app from before it, keeps it in the page's storage. */
var LAST_APP="easter.last-app",STYLE="easter.navigation-style",remembered=null,menuFromBack=false,openedByStart=false;
function kept(key,value){
 try{if(value===undefined)return localStorage.getItem(key);localStorage.setItem(key,value);}
 catch(error){/* No storage here: the app's own record is the one that counts. */}
 return null;
}
async function clientRecord(route){
 try{
  if(/EasterAndroid\//.test(navigator.userAgent))return window.prompt("easter-android",JSON.stringify({action:"lastApp",save:route||""}));
  if(window.eServerChrome?.lastApp)return await window.eServerChrome.lastApp(route||"");
 }catch(error){/* an older app */}
 return null;
}
function rememberApp(route){
 if(route===remembered||!byKey(route))return;
 remembered=route;
 kept(LAST_APP,route);
 void clientRecord(route);
}
async function openLastApp(){
 var route=await clientRecord();
 if(!byKey(route))route=kept(LAST_APP);
 /* Something was opened while the app was answering. */
 if(pending||active&&!active.node.hidden)return;
 navigate(byKey(route)&&!closedApps.includes(route)?route:"agents",{source:"last"});
}
function setNavigationStyle(value){
 navigationStyle=value==="list"?"list":"grid";
 kept(STYLE,navigationStyle);
 var list=navigationStyle==="list";
 document.body.dataset.navigationStyle=navigationStyle;
 if(list){
  homeLink.setAttribute("aria-haspopup","dialog");
  homeLink.setAttribute("aria-controls",navigationMenu.id);
  homeLink.setAttribute("aria-expanded",String(navigationMenu.open));
  homeLink.removeAttribute("aria-current");
 }else{
  if(navigationMenu.open)navigationMenu.close();
  ["aria-haspopup","aria-controls","aria-expanded"].forEach(function(attribute){homeLink.removeAttribute(attribute);});
  if(!home.hidden)homeLink.setAttribute("aria-current","page");
 }
 paintInstanceLabels();
 if(list&&!home.hidden&&!pending)void openLastApp();
}
/* The sub-apps this person may not open, from the server's own rule. The last answer is kept, so
   nothing appears and then goes away; a server from before the question leaves everything listed. */
var CLOSED="easter.closed-navigation",closedApps=(kept(CLOSED)||"").split(" ").filter(Boolean);
window.easterCloseNavigation(closedApps);
async function refreshNavigation(){
 try{
  var response=await fetch("/api/me/navigation",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(2500)});
  if(!response.ok)return;
  var answer=await response.json();
  if(!Array.isArray(answer.closed))return;
  closedApps=answer.closed.map(String);
  kept(CLOSED,closedApps.join(" "));
  window.easterCloseNavigation(closedApps);
 }catch(error){/* Asked again when the window is next looked at. */}
}
async function refreshNavigationStyle(){
 var request=++navigationRead;
 try{
  var response=await fetch("/api/me/settings",{cache:"no-store",signal:AbortSignal.timeout(2500)});
  if(!response.ok)return;
  var settings=await response.json();
  if(request===navigationRead)setNavigationStyle(navigationChoice(navigationChoices=settings));
 }catch(error){/* Keep the current selection until the account can be reached. */}
}
function navigationSaved(event){
 var saved=event.detail?.document||{},value=navigationChoice(saved);
 if(value!=="grid"&&value!=="list")return;
 navigationRead++;
 navigationChoices=saved;
 setNavigationStyle(value);
}
touchDevice.addEventListener("change",function(){setNavigationStyle(navigationChoice(navigationChoices));});
document.addEventListener("easter:settings-saved",navigationSaved);
window.addEventListener("focus",refreshNavigationStyle);
window.addEventListener("focus",refreshNavigation);
function backFromListApp(){
 if(active?.mobile?.view==="detail")mobileCommand(active,"back");
 else openNavigation();
}
backHome.addEventListener("click",function(){
 if(mobileListView())backFromListApp();
 else openNavigation();
});
homeLink.addEventListener("click",function(){
 /* A tile still opening is only cancelled: the home screen stays. */
 if(navigationStyle==="grid"&&!home.hidden&&!pending)closeHome();
 else openNavigation();
});
navigationMenu.querySelector("button").addEventListener("click",function(){navigationMenu.close();});
navigationMenu.addEventListener("click",function(event){
 if(event.target===navigationMenu&&event.clientX<navigationMenu.getBoundingClientRect().left)navigationMenu.close();
});
navigationMenu.addEventListener("close",function(){
 menuFromBack=false;
 if(navigationStyle==="list")homeLink.setAttribute("aria-expanded","false");
});
railButton.addEventListener("click",function(){mobileCommand(active,"rail");});
callButton.addEventListener("click",function(){
 var state=active&&active.mobile;
 if(state&&state.call&&state.call.callable)window.postMessage({type:"easter:call",to:state.call.to,name:state.call.name,kind:"audio"},location.origin);
});
toolbar.addEventListener("keydown",function(event){if(event.key==="Escape")mobileCommand(active,"close");});
window.eServerMobileBack=function(){
 if(!phone.matches)return null;
 /* Back out of an app opens the menu, and Back again leaves for the server list. A menu the person
    opened themselves only closes. */
 if(navigationMenu.open){
  var leaving=menuFromBack;
  navigationMenu.close();
  return leaving?"chooser":"handled";
 }
 if(navigationStyle==="list"){
  if(mobileListView())backFromListApp();
  else openNavigation();
  menuFromBack=navigationMenu.open;
  return "handled";
 }
 if(!home.hidden&&!pending)return "chooser";
 else if(!home.hidden)showHome();
 else if(mobileListView())backFromListApp();
 else showHome();
 return "handled";
};
phone.addEventListener("change",function(){
 paintMobileView();
 mobileCommand(active,"sync");
});

/* The pill covers three waits: a Dexter model downloading to this desktop, the window opening a
   page, and the page on screen saying it is busy. A download names itself, with its percentage. */
var opening=false;
var downloadProgress=null;
function paintLoading(){
 if(!loadingIndicator)return;
 var downloading=downloadProgress!==null;
 /* Every percent would otherwise be read aloud. */
 loadingIndicator.setAttribute("aria-live",downloading?"off":"polite");
 loadingIndicator.querySelector("#shell-loading-label").textContent=
  downloading?"Downloading ("+Math.round(downloadProgress*100)+"%)…":"Loading…";
 var tileShows=Boolean(openingTile&&openingTile.isConnected&&openingTile.getClientRects().length);
 loadingIndicator.hidden=!(downloading||opening&&!tileShows||Boolean(active&&active.busy&&!active.node.hidden));
 paintMusic();
}
var deviceKnown=null;
function deviceInfo(){
 if(!deviceKnown)deviceKnown=(async function(){
  var clean=function(info){
   var name=typeof info?.name==="string"?info.name.trim().slice(0,80):"";
   var type=["phone","tablet","computer"].includes(info?.type)?info.type:null;
   return name&&type?{name:name,type:type}:null;
  };
  try{
   if(/EasterAndroid\//.test(navigator.userAgent))return clean(JSON.parse(window.prompt("easter-android",JSON.stringify({action:"deviceName"}))||"null"));
   if(window.eServerChrome?.deviceName)return clean(await window.eServerChrome.deviceName());
  }catch(error){/* an older app: the page names the device by its kind */}
  return null;
 })();
 return deviceKnown;
}
/* The Media page at one item (its own address fragment, as Media writes it): once it is loaded. */
var mediaWanted=null;
function openMediaAt(fragment){
 mediaWanted=fragment;
 var entry=resident.get("media");
 try{if(entry?.node.contentWindow&&entry.node.contentDocument?.readyState==="complete"&&entry.node.contentDocument.getElementById("media-search")){
  entry.node.contentWindow.location.hash=fragment;mediaWanted=null;
 }}catch(error){/* not loaded yet: shell:ready applies it */}
}
/* THE APP'S OWN PLAYER (Owen, 2027-01-02): what its Media plays, from any e-server, goes on when a server is
   opened, and this island shows and steers it until something is played here. Whichever began last is
   shown, and it pauses the other. */
var appEntry={app:true,music:null,node:{hidden:true}};
function ownMusicEntry(){
 var entry=resident.get("media");
 return entry?.node.isConnected?entry:null;
}
function musicEntry(){
 var own=ownMusicEntry(),app=appEntry.music;
 return app&&(!own?.music||!app.paused&&own.music.paused)?appEntry:own;
}
function appMusicNow(music){
 var began=music&&!music.paused&&(!appEntry.music||appEntry.music.paused),own=ownMusicEntry();
 appEntry.music=musicShown(music,function(art){return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(art);});
 if(began&&own?.music&&!own.music.paused)musicCommand(own,"pause");
 if(!appEntry.music)appEntry.toldQuiet=false;else tellQuiet();
 paintMusic();systemMedia();tellApp();
}
/* A player's state as it may be shown: plain text, whole seconds, and a picture address `mayShow` allows. */
function musicShown(music,mayShow){
 var validTime=function(value){return Number.isSafeInteger(value)&&value>=0;};
 return music&&typeof music.title==="string"&&validTime(music.elapsed)?{
  title:music.title.slice(0,200),paused:music.paused===true,expanded:music.expanded===true,video:music.video===true,
  elapsed:music.elapsed,duration:validTime(music.duration)?music.duration:null,about:mediaAbout(music.about,mayShow),
  rateable:music.rateable===true,rating:["dislike","like","love"].includes(music.rating)?music.rating:null
 }:null;
}
/* What plays here is told to the app, which goes on with it when this server is left. Null while the app's
   own player is the one shown. */
var toldApp="null",toldBehind="";
function tellApp(){
 var bridge=window.eServerChrome;if(!bridge?.serverMusic)return;
 var own=ownMusicEntry(),session=own?.music&&own.session&&musicEntry()===own?own.session:null;
 var now=session?{key:session.key,position:own.music.elapsed,paused:own.music.paused}:null;
 var told=JSON.stringify(now),behind=JSON.stringify(session);if(told===toldApp&&behind===toldBehind)return;
 /* What follows it is long, and is sent when it changes. */
 if(now&&behind!==toldBehind)now=Object.assign({},session,now);
 toldApp=told;toldBehind=behind;bridge.serverMusic(now);
}
/* A call, a clip or a voice message on this server turns the app's music down too. */
var focusHeld=new Map(),focusTimer=null;
function tellQuiet(){
 var now=Date.now();focusHeld.forEach(function(until,id){if(until<now)focusHeld.delete(id);});
 var quiet=callSound||focusHeld.size>0;
 if(appEntry.music&&Boolean(appEntry.toldQuiet)!==quiet){appEntry.toldQuiet=quiet;musicCommand(appEntry,"duck",quiet);}
 if(focusHeld.size&&!focusTimer)focusTimer=setTimeout(function(){focusTimer=null;tellQuiet();},2000);
}
try{
 new BroadcastChannel("easter-audio-focus").onmessage=function(event){
  var data=event.data;if(!data||typeof data.id!=="string")return;
  if(data.playing===true)focusHeld.set(data.id,Date.now()+8000);else focusHeld.delete(data.id);
  tellQuiet();
 };
}catch(error){/* no channel: only calls turn it down */}
function musicTime(seconds){
 var hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
 return (hours?hours+":"+String(minutes).padStart(2,"0"):minutes)+":"+String(seconds%60).padStart(2,"0");
}
function paintMusic(){
 if(!musicIsland)return;
 var entry=musicEntry(),music=entry?.music;
 var locked=musicIsland.parentElement!==musicHome;
 musicIsland.hidden=!music||(locked?music.video:Boolean(entry===active&&!entry.node.hidden&&music.expanded));
 if((musicIsland.hidden||locked)&&musicPlayer&&!musicPlayer.hidden)musicPlayerOpen(false);
 if(musicIsland.hidden)return;
 musicOpen.hidden=locked;
 lockedMusicTrack.hidden=!locked;
 musicIsland.toggleAttribute("data-paused",music.paused);
 /* A film left behind is in the same island; it is not called music. */
 var toggle=(music.paused?"Play ":"Pause ")+(music.video?"video":"music");
 musicOpen.setAttribute("aria-label",music.video?"Open video player":"Open Music player");
 musicToggle.setAttribute("aria-label",toggle);musicToggle.title=toggle;
 musicOpen.title=music.title;
 var track=locked?lockedMusicTrack:musicOpen;
 /* The song, its artist and its cover when the Media page knows them; the page's own title otherwise. */
 var about=music.about,by=track.querySelector(".sf-music-by"),art=track.querySelector(".sf-music-art");
 track.querySelector("span").textContent=about&&about.title?about.title:music.title;
 if(by){by.textContent=about&&about.title&&about.artist?about.artist:"";by.hidden=!by.textContent;}
 if(art){
  var src=about&&about.art?new URL(about.art,SERVER_ORIGIN).href:"";
  if(art.dataset.src!==src){art.dataset.src=src;if(src)art.src=src;else art.removeAttribute("src");}
  art.hidden=!src;art.onerror=function(){art.hidden=true;};
 }
 track.querySelector(".sf-music-time").textContent=musicTime(music.elapsed)+(music.duration!==null?" / "+musicTime(music.duration):"");
 paintMusicPlayer(music);
}
/* The title, artist and poster the Media page reports, kept to plain text and its own picture address. */
function mediaAbout(about,mayShow){
 var text=function(value){return typeof value==="string"?value.slice(0,200):"";};
 if(!about||typeof about!=="object")return null;
 var art=typeof about.art==="string"&&(/^\/api\/media\/art\/w342\/[^?#\/]+$/.test(about.art)
  ||/^\/api\/media\/covers\/(?:250|500)\/[0-9a-f-]{36}$/.test(about.art)||mayShow?.(about.art))?about.art:null;
 return {title:text(about.title),artist:text(about.artist),album:text(about.album),art:art};
}
/* The system's media controls read this window, not the Media page inside it, so it is told here. */
var systemMediaShown="";
function systemMedia(){
 var session=navigator.mediaSession;
 if(!session||typeof MediaMetadata!=="function")return;
 var entry=musicEntry(),music=entry?.music,about=music?.about;
 var shown=about?JSON.stringify(about):"";
 if(shown===systemMediaShown)return;
 systemMediaShown=shown;
 session.metadata=about?new MediaMetadata({title:about.title||music.title,artist:about.artist,album:about.album,
  artwork:about.art?[{src:new URL(about.art,SERVER_ORIGIN).href,type:"image/jpeg",
   sizes:about.art.indexOf("/covers/")>0?"500x500":"342x513"}]:[]}):null;
}
if(navigator.mediaSession){
 [["play","play"],["pause","pause"],["nexttrack","next"],["previoustrack","previous"]].forEach(function(pair){
  try{navigator.mediaSession.setActionHandler(pair[0],function(){
   var entry=musicEntry(),locked=musicIsland&&musicIsland.parentElement!==musicHome;
   /* A locked e-server leaves music playing but lets nobody steer a film. */
   if(entry?.music&&!(locked&&entry.music.video))musicCommand(entry,pair[1]);
  });}catch(error){/* not offered here */}
 });
}
function musicCommand(entry,control,at){
 if(entry.app){window.eServerChrome?.appMusicCommand?.(control,at);return;}
 entry.node.contentWindow?.postMessage({type:"shell:music-command",navigationId:String(entry.id),
  token:entry.token,control:control,at:at},SERVER_ORIGIN);
}
musicToggle?.addEventListener("click",function(){
 var entry=musicEntry(),locked=musicIsland.parentElement!==musicHome;
 if(entry?.music&&(!locked||!entry.music.video))musicCommand(entry,locked?"locked-toggle":"toggle");
});
/* PRESSED, THE ISLAND GROWS A PLAYER (Owen, 2026-12-23), the way Background work grows its list;
   the Music page is one press further, inside it. */
var musicPlayer=document.getElementById("shell-music-player");
function musicPlayerOpen(on){
 if(!musicPlayer)return;
 if(!on){var list=musicPlayer.querySelector(".sf-player-menu-list");if(list&&!list.hidden){list.hidden=true;musicPlayer.querySelector(".sf-player-menu").setAttribute("aria-expanded","false");}}
 musicPlayer.hidden=!on;musicOpen?.setAttribute("aria-expanded",String(on));
 musicIsland?.toggleAttribute("data-open",on);if(on)paintMusic();
}
musicOpen?.addEventListener("click",function(){
 var entry=musicEntry();if(!entry?.music||musicIsland.parentElement!==musicHome)return;
 musicPlayerOpen(musicPlayer.hidden);
});
if(musicPlayer){
 var playerCommand=function(control,at){var entry=musicEntry();if(entry?.music)musicCommand(entry,control,at);};
 musicPlayer.querySelector(".sf-player-toggle").addEventListener("click",function(){playerCommand("toggle");});
 musicPlayer.querySelector(".sf-player-previous").addEventListener("click",function(){playerCommand("previous");});
 musicPlayer.querySelector(".sf-player-next").addEventListener("click",function(){playerCommand("next");});
 var seek=musicPlayer.querySelector(".sf-player-seek");
 seek.addEventListener("input",function(){seek.dataset.held="1";musicPlayer.querySelector(".sf-player-at").textContent=musicTime(Number(seek.value));});
 seek.addEventListener("change",function(){delete seek.dataset.held;playerCommand("seek",Number(seek.value));});
 musicPlayer.querySelector(".sf-player-page").addEventListener("click",function(){
  var entry=musicEntry();musicPlayerOpen(false);if(!entry?.music)return;if(!entry.app)navigate("media");musicCommand(entry,"open");
 });
 /* ⋯ (Owen, 2026-12-23): Share sends what plays into a Messages conversation, from the Media
    page's Share panel; Exit Player ends that player, music or film. The big player's ✕ only
    puts it away into this island. */
 var menuButton=musicPlayer.querySelector(".sf-player-menu"),menuList=musicPlayer.querySelector(".sf-player-menu-list");
 var menuOpen=function(on){menuList.hidden=!on;menuButton.setAttribute("aria-expanded",String(on));if(on)menuList.querySelector("button").focus();};
 menuButton.addEventListener("click",function(){menuOpen(menuList.hidden);});
 musicPlayer.addEventListener("pointerdown",function(event){if(!menuList.hidden&&!event.target.closest(".sf-player-more"))menuOpen(false);});
 musicPlayer.querySelector(".sf-player-share").addEventListener("click",function(){
  var entry=musicEntry();menuOpen(false);musicPlayerOpen(false);if(!entry?.music)return;if(!entry.app)navigate("media");musicCommand(entry,"share");
 });
 musicPlayer.querySelector(".sf-player-exit").addEventListener("click",function(){
  var entry=musicEntry();menuOpen(false);musicPlayerOpen(false);if(entry?.music)musicCommand(entry,"exit");
 });
 musicPlayer.querySelectorAll(".sf-player-rates button").forEach(function(button){
  button.addEventListener("click",function(){playerCommand("rate",button.dataset.rate);});
 });
 document.addEventListener("keydown",function(event){
  if(event.key!=="Escape"||musicPlayer.hidden)return;
  if(!menuList.hidden){menuOpen(false);menuButton.focus();return;}
  musicPlayerOpen(false);musicOpen.focus();
 });
 var playerNarrow=window.matchMedia("(max-width: 899px), (max-height: 500px)");
 document.addEventListener("pointerdown",function(event){if(!playerNarrow.matches&&!musicPlayer.hidden&&!event.target.closest(".sf-corner"))musicPlayerOpen(false);});
 window.addEventListener("blur",function(){if(!playerNarrow.matches&&!musicPlayer.hidden)musicPlayerOpen(false);});
}
function paintMusicPlayer(music){
 if(!musicPlayer||musicPlayer.hidden)return;
 var about=music.about||{};
 musicPlayer.querySelector("strong").textContent=about.title||music.title;
 musicPlayer.querySelector(".sf-player-by").textContent=[about.artist,about.album].filter(Boolean).join(" · ");
 var art=musicPlayer.querySelector(".sf-player-art"),src=about.art?new URL(about.art,SERVER_ORIGIN).href:"";
 if(art.dataset.src!==src){art.dataset.src=src;if(src)art.src=src;else art.removeAttribute("src");}
 art.hidden=!src;art.onerror=function(){art.hidden=true;};
 musicPlayer.toggleAttribute("data-paused",music.paused);
 var toggle=musicPlayer.querySelector(".sf-player-toggle");toggle.setAttribute("aria-label",music.paused?"Play":"Pause");
 var seek=musicPlayer.querySelector(".sf-player-seek");
 seek.disabled=music.duration===null;seek.max=String(music.duration||0);
 if(!seek.dataset.held){seek.value=String(Math.min(music.elapsed,music.duration||0));musicPlayer.querySelector(".sf-player-at").textContent=musicTime(music.elapsed);}
 seek.setAttribute("aria-valuetext",musicTime(music.elapsed)+(music.duration!==null?" of "+musicTime(music.duration):""));
 musicPlayer.querySelector(".sf-player-length").textContent=music.duration!==null?musicTime(music.duration):"";
 /* Rating is a track's: a film has none, so the buttons are not there for one. */
 var rates=musicPlayer.querySelector(".sf-player-rates");rates.hidden=Boolean(music.video);
 rates.querySelectorAll("button").forEach(function(button){
  button.disabled=!music.rateable;button.setAttribute("aria-pressed",String(music.rating===button.dataset.rate));
 });
}
/* A ringing or live call (call.js) turns the music down, as a voice message does. */
var callSound=false;
window.addEventListener("easter:call-sound",function(event){
 callSound=event.detail?.on===true;tellQuiet();
 var entry=ownMusicEntry();if(entry){entry.toldCall=callSound;musicCommand(entry,"duck",callSound);}
});
/* The app begins to tell what it plays, and learns that this window can show it. */
window.eServerChrome?.appMusic?.(appMusicNow);
window.addEventListener("easter:pin-locked",function(){
 var slot=document.querySelector("#server-pin-lock[open] #pin-music-controls");
 if(slot&&musicIsland){slot.append(musicIsland);paintMusic();}
});
window.addEventListener("easter:pin-unlocked",function(){
 if(musicIsland){musicHome.insertBefore(musicIsland,loadingIndicator.nextSibling);paintMusic();}
 /* A page that asked while the server was locked was refused, and nobody is signed out: go back to it. */
 if(refusedWhileLocked&&!status.hidden)openAgain();
});
function setLoading(on){
 opening=on;
 paintLoading();
 if(on)content.setAttribute("aria-busy","true");
 else{
  content.removeAttribute("aria-busy");
  markOpeningTile(null);
 }
}
function say(text){live.textContent=text;}

function paintInstanceLabels(){
 var term=document.body.dataset.instanceLabel||"Server";
 var menuName=term+" Menu";
 document.getElementById("shell-menu-title").textContent=menuName;
 var homeName=navigationStyle==="list"?menuName:"Home";
 homeLink.setAttribute("aria-label",homeName);
 homeLink.title=homeName;
 var list=mobileListView();
 var backLabel=list&&active?.mobile?.view==="detail"?"Back to "+mobileView.label+" list":
  navigationStyle==="list"?"Open "+menuName:term==="Server"?"Back to e-server home":"Back to "+term+" home";
 backHome.setAttribute("aria-label",backLabel);
 backHome.toggleAttribute("data-opens-menu",navigationStyle==="list"&&!(list&&active?.mobile?.view==="detail"));
}

var terminologyRead=0;
async function refreshInstanceLabel(){
 var request=++terminologyRead;
 try{
  var response=await fetch("/api/instance/terminology",{credentials:"same-origin",cache:"no-store"});
  if(!response.ok)return;
  var value=await response.json();
  if(request!==terminologyRead||typeof value.label!=="string"||!value.label||value.label===document.body.dataset.instanceLabel)return;
  document.body.dataset.instanceLabel=value.label;
  paintInstanceLabels();
 }catch(error){/* Keep the label already displayed. */}
}

function currentMark(routeKey){
 var links=Array.from(destinations());
 var current=links.find(function(link){return (link.dataset.destination||link.dataset.homeDestination)===routeKey;});
 for(var i=0;i<links.length;i++){
  if(links[i]===current)links[i].setAttribute("aria-current","page");
  else links[i].removeAttribute("aria-current");
 }
 navigationMenu.querySelectorAll("[data-menu-destination]").forEach(function(link){
  if(link.dataset.menuDestination===routeKey)link.setAttribute("aria-current","page");
  else link.removeAttribute("aria-current");
 });
 if(routeKey==="home"&&navigationStyle==="grid")homeLink.setAttribute("aria-current","page");
 else homeLink.removeAttribute("aria-current");
 paintInstanceLabels();
}

function cacheKey(route){
 return harnessRoutes[route]?"harness":route==="storage"?"storage":route==="media"?"media":null;
}
function stopPending(){
 if(!pending)return;
 clearTimeout(pending.timer);
 if(pending.entry!==active&&pending.kind==="load")pending.entry.node.remove();
 if(pending.kind==="switch")pending.entry.route=null;
 pending=null;
}
function show(entry,route,source,title,storageFragment){
 var fromHome=source==="home"&&!home.hidden;
 var origin=fromHome?tileOrigin():"center";
 var previous=active;
 /* Chosen again from the home screen, an app starts afresh: only its button returns to it as it was. */
 if(previous===entry&&!home.hidden)mobileCommand(entry,"close");
 if(previous)previous.node.classList.remove("sf-resting");
 if(previous&&previous!==entry){
  mobileCommand(previous,"close");
  if(!previous.key){
   try{scrollPositions.set(previous.route,previous.node.contentWindow.scrollY);}
   catch(error){/* A document on another origin cannot share its scroll position. */}
  }
  previous.node.removeAttribute("id");
  previous.node.inert=true;
  if(resident.get(previous.key)===previous)previous.node.hidden=true;
  else previous.node.remove();
 }
 if(frame!==entry.node&&frame.isConnected&&(!active||frame!==active.node))frame.remove();
 active=entry;
 frame=entry.node;
 entry.route=route;
 entry.mobile=null;
 rememberApp(route);
 frame.id="shell-frame";
 frame.classList.remove("sf-staging");
 frame.hidden=false;
 frame.inert=false;
 status.hidden=true;
 setLoading(false);
 currentMark(route);
 var label=(usesMobileList(route)?(byKey(route)||[])[1]:title)||(byKey(route)||[])[1]||entry.label;
 setMobileView(route,label);
 if(fromHome)animateSurface(frame,"scale(.975)",origin);
 mobileCommand(entry,storageFragment?"open":"start",storageFragment);
 shownAgain(entry);
 warmSoon();
 document.title=label.endsWith(" — e-server")?label:label+" — e-server";
 if(!entry.key&&scrollPositions.has(route)){
  try{frame.contentWindow.scrollTo(0,scrollPositions.get(route));}
  catch(error){/* The new document owns its scroll position. */}
 }
 if(fromHome&&phone.matches)backHome.focus();
 else if(source==="content"||fromHome){
  if(fromHome)content.focus({preventScroll:true});
  try{
   var heading=frame.contentDocument.querySelector("h1");
   if(heading){heading.setAttribute("tabindex","-1");heading.focus({preventScroll:fromHome});}
  }catch(error){/* The page may own its focus. */}
 }
 say(label+" opened.");
}

var refusedWhileLocked=false;
function openAgain(storageFragment){
 var destination=byKey(lastRoute);
 if(destination)navigate(lastRoute,{source:"retry",fresh:true,storageFragment:storageFragment});
 else for(var surface of Object.values(ROW_SURFACES)){
  if(surface.route===lastRoute){openSurface(surface);break;}
 }
}
function fail(route,statusCode,timedOut){
 var storageFragment=pending?.storageFragment,source=pending?.source;
 stopPending();
 setLoading(false);
 /* The last app is no longer this person's to open: start on Agents, not on a refusal. */
 if(source==="last"&&route!=="agents"&&(statusCode===403||statusCode===404)){navigate("agents");return;}
 lastRoute=route;
 if(statusCode===401){
  for(var entry of resident.values())entry.node.remove();
  resident.clear();
  stopWarming();
  scrollPositions.clear();
  if(active)active.node.remove();
  active=null;
 }else if(active){active.node.classList.remove("sf-resting");active.node.hidden=true;active.node.inert=true;}
 paintMusic();
 currentMark(null);
 var key=timedOut?"timeout":statusCode===403?"403":statusCode===404?"404":statusCode===401?"signin":
  statusCode===502?"502":"network";
 var copy=COPY[key];
 if(!home.hidden)setMobileView(route,byKey(route)[1]);
 statusHeading.textContent=copy[0];
 statusDetail.textContent=copy[1];
 status.hidden=false;
 retry.hidden=key==="403"||key==="404";
 retry.textContent=key==="signin"?SIGNIN_LABEL:RETRY_LABEL;
 retry.onclick=key==="signin"?openAccount:function(){openAgain(storageFragment);};
 refusedWhileLocked=key==="signin";
 statusHeading.focus();
 say(copy[0]+".");
}

function randomToken(){
 var bytes=new Uint8Array(24);
 window.crypto.getRandomValues(bytes);
 return Array.from(bytes,byte=>byte.toString(36).padStart(2,"0")).join("");
}
function frameAddress(entry,href){
 var address=new URL(href,SERVER_ORIGIN);
 address.searchParams.set("shell","1");
 address.searchParams.set("nav",String(entry.id));
 address.searchParams.set("tok",entry.token);
 address.searchParams.set("route",entry.route);
 address.searchParams.set("parent",PARENT_HINT);
 return address;
}
function bindMobileFrameLinks(entry){
 if(entry.key==="harness"||!entry.node.contentDocument)return;
 if(entry.route==="system")entry.node.contentDocument.addEventListener("easter:settings-saved",function(event){
  if(entry===active)navigationSaved(event);
 });
 entry.node.contentDocument.addEventListener("click",function(event){
  if(entry!==active||event.defaultPrevented||event.button!==0||
    event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  var link=event.target.closest?.("a[href]");
  if(!link||link.getAttribute("href").startsWith("#")||link.download||(link.target&&link.target!=="_self"))return;
  var address=new URL(link.href);
  /* Home is this document's own screen, so a page's link to it never opens in the frame. */
  if(address.origin===SERVER_ORIGIN&&address.pathname==="/"){event.preventDefault();openNavigation();return;}
  if(!phone.matches)return;
  if(address.origin!==SERVER_ORIGIN||!/^\/(system|security|agent|account)(\/|$)/.test(address.pathname))return;
  event.preventDefault();
  var destination=DESTINATIONS.find(function(item){return item[2]===address.pathname;});
  if(destination&&!address.search&&!address.hash&&destination[0]!==entry.route){
   navigate(destination[0],{source:"content"});
  }else{
   entry.node.src=frameAddress(entry,address.href).href;
  }
 });
}
function makeEntry(route,label,className){
 var node=document.createElement("iframe");
 node.className=className;
 node.inert=true;
 node.title=label;
 node.referrerPolicy="same-origin";
 var entry={node:node,id:++sequence,token:randomToken(),route:route,key:cacheKey(route),label:label,switchable:false};
 node.addEventListener("load",function(){entry.busy=false;paintLoading();bindMobileFrameLinks(entry);});
 return entry;
}
/* ── READY BEFORE IT IS ASKED FOR ───────────────────────────────────────────────────────
   Owen, 2026-12-15: "when someone connects to the e-server before they even open the apps we want
   both their client and the server to make sure things are warm and ready ahead of time". The three
   apps this window keeps once opened are loaded as soon as it is idle, one at a time, so opening
   one only shows it. They load beside the window, at its real size, where a page counts as not on
   screen: nothing in it is marked read. One that fails is dropped without a word; opening it then
   loads it as before. The server's half is e-server's api/media_warm.py. */
var WARM=["media","agents","storage"],warming=null,warmTimer=null;
function warmSoon(){
 clearTimeout(warmTimer);
 if(warming||!WARM.length||navigator.connection&&navigator.connection.saveData)return;
 warmTimer=setTimeout(warmNext,1000);
}
function warmNext(){
 /* What the person asked for goes first; show() comes back here when it is on screen. */
 if(warming||pending||document.hidden)return;
 var route=WARM.shift();
 while(route&&resident.has(cacheKey(route)))route=WARM.shift();
 if(!route)return;
 var destination=byKey(route),entry=makeEntry(route,destination[1],"sf-warming");
 warming={entry:entry,timer:setTimeout(stopWarming,TIMEOUT_MS*2)};
 entry.node.src=frameAddress(entry,destination[2]).href;
 content.append(entry.node);
}
function stopWarming(){
 if(!warming)return;
 clearTimeout(warming.timer);
 warming.entry.node.remove();
 warming=null;
 warmSoon();
}
function warmed(){
 var entry=warming.entry;
 clearTimeout(warming.timer);
 warming=null;
 resident.set(entry.key,entry);
 entry.node.hidden=true;
 entry.node.className="";
 warmSoon();
}
/* Opened while it was still on its way: the same page goes on loading, now as the one waited for. */
function adoptWarming(route){
 if(!warming||warming.entry.key!==cacheKey(route))return null;
 if(warming.entry.route!==route){stopWarming();return null;}
 var entry=warming.entry;
 clearTimeout(warming.timer);
 warming=null;
 entry.node.className="sf-staging";
 return entry;
}
document.addEventListener("visibilitychange",function(){if(!document.hidden)warmSoon();});
function loadDestination(route,label,href,source,storageFragment){
 if(source!=="home")setMobileView(route,label);
 var adopted=adoptWarming(route);
 var entry=adopted||makeEntry(route,label,"sf-staging"),node=entry.node;
 var request={kind:"load",entry:entry,route:route,source:source,storageFragment:storageFragment};
 pending=request;
 if(!adopted)node.src=frameAddress(entry,href).href;
 request.timer=setTimeout(function(){if(pending===request)fail(route,0,true);},TIMEOUT_MS);
 if(!adopted)content.append(node);
}
function navigate(route,options){
 options=options||{};
 var destination=byKey(route);
 if(!destination)return;
 stopPending();
 cancelSurfaceAnimation();
 var source=options.source||"chrome";
 openedByStart=source==="last";
 var storageFragment=options.storageFragment;
 markOpeningTile(options.tile||null);
 var cached=resident.get(cacheKey(route));
 if(options.fresh&&cached){
  resident.delete(cached.key);
  if(cached!==active)cached.node.remove();
  cached=null;
 }
 if(!options.fresh&&!storageFragment&&active&&active.route===route&&status.hidden&&!active.node.hidden){
  setLoading(false);
 }else if(cached&&cached.route===route){
  show(cached,route,source,"",storageFragment);
 }else if(cached&&cached.switchable&&harnessRoutes[route]){
  var request={kind:"switch",entry:cached,route:route,source:source,id:++sequence};
  pending=request;
  setLoading(true);
  cached.node.contentWindow.postMessage({
   type:"shell:surface",navigationId:String(cached.id),token:cached.token,
   requestId:String(request.id),surface:harnessRoutes[route]
  },SERVER_ORIGIN);
  request.timer=setTimeout(function(){
   if(pending!==request)return;
   pending=null;
   resident.delete(cached.key);
   if(cached!==active)cached.node.remove();
   loadDestination(route,destination[1],destination[2],source);
  },1200);
 }else{
  setLoading(true);
  loadDestination(route,destination[1],destination[2],source,storageFragment);
 }
 if(options.focusTarget)options.focusTarget.focus();
}

window.addEventListener("message",function(event){
 if(event.origin!==SERVER_ORIGIN)return;
 var data=event.data;
 if(!data||typeof data!=="object")return;
 if(data.source==="easter-harness"&&data.type==="busy"){
  var sender=[active,warming&&warming.entry].concat(Array.from(resident.values())).find(function(candidate){
   return candidate&&event.source===candidate.node.contentWindow;
  });
  if(sender){sender.busy=data.busy===true;paintLoading();}
  return;
 }
 var candidates=[pending&&pending.entry,warming&&warming.entry,active].concat(Array.from(resident.values()));
 var entry=candidates.find(function(candidate){
  /* File Storage's browser is a frame inside its app's frame, and says so for itself. */
  return candidate&&(event.source===candidate.node.contentWindow||
    data.type==="shell:open"&&event.source?.parent===candidate.node.contentWindow)&&
   String(data.navigationId||"")===String(candidate.id)&&data.token===candidate.token;
 });
 if(!entry)return;
 /* THIS DEVICE'S OWN NAME, for Media's list of the person's devices playing (Owen, 2026-12-23):
    the computer's hostname from e-app, or the name the person gave their phone on Android. */
 if(data.type==="shell:device-ask"&&entry.key==="media"){
  void deviceInfo().then(function(info){
   if(info)entry.node.contentWindow?.postMessage({type:"shell:device",navigationId:String(entry.id),token:entry.token,
    name:info.name,deviceType:info.type},SERVER_ORIGIN);
  });
  return;
 }
 if(data.type==="shell:music-state"&&entry.key==="media"&&entry.route==="media"){
  var playedBefore=entry.music&&!entry.music.paused;
  entry.music=musicShown(data.music);
  if(entry.music&&!entry.music.paused&&!playedBefore&&appEntry.music&&!appEntry.music.paused)musicCommand(appEntry,"pause");
  if(callSound&&!entry.toldCall){entry.toldCall=true;musicCommand(entry,"duck",true);}
  paintMusic();systemMedia();tellApp();
  return;
 }
 if(data.type==="shell:music-session"&&entry.key==="media"&&entry.route==="media"){
  var held=data.session,mine=function(key){return typeof key==="string"&&key.length<1200&&/^instances\/[^\/]+\/media\/(?:movies|music)\//.test(key);};
  entry.session=held&&mine(held.key)?{key:held.key,kind:held.kind==="music"?"music":"film",
   queue:Array.isArray(held.queue)?held.queue.filter(mine).slice(0,400):[],mixed:held.mixed===true}:null;
  tellApp();
  return;
 }
 if(data.type==="shell:surface-capability"&&entry.key==="harness"){
  entry.switchable=true;
  return;
 }
 if(data.type==="shell:mobile-state"&&usesMobileList(entry.route)){
  entry.mobile={
   title:typeof data.title==="string"?data.title.slice(0,200):"",
   avatar:typeof data.avatar==="string"&&/^\/(?:v1\/browser\/inbox\/avatars|profiles\/avatar)\/[A-Za-z0-9_-]+$/.test(data.avatar)?data.avatar:"",
   view:data.view==="detail"?"detail":"list",railOpen:data.railOpen===true,railAvailable:data.railAvailable===true,
   presence:Object.prototype.hasOwnProperty.call(PRESENCE_WORDS,data.presence)?data.presence:"",
   call:data.call&&typeof data.call.to==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(data.call.to)
    ?{to:data.call.to,name:typeof data.call.name==="string"?data.call.name.slice(0,200):"",
      callable:data.call.callable!==false,why:typeof data.call.why==="string"?data.call.why.slice(0,200):""}:null
  };
  if(entry===active)paintMobileView();
  return;
 }
 if(warming&&entry===warming.entry){
  if(data.type==="shell:ready"&&data.routeKey===entry.route)warmed();
  else if(data.type==="shell:error")stopWarming();
  return;
 }
 if(pending&&entry===pending.entry){
  var request=pending;
  var billing=data.routeKey==="system"&&data.path==="/system/billing";
  var destination=data.routeKey===request.route||billing;
  var loaded=request.kind==="load"&&data.type==="shell:ready"&&destination;
  var switched=request.kind==="switch"&&data.type==="shell:surface-ready"&&
   String(data.requestId)===String(request.id)&&data.surface===harnessRoutes[request.route];
  if(loaded||switched){
   clearTimeout(request.timer);
   pending=null;
   var route=loaded?data.routeKey:request.route;
   if(billing)entry.key=null;
   if(entry.key){
    var older=resident.get(entry.key);
    if(older&&older!==active&&older!==entry)older.node.remove();
    resident.set(entry.key,entry);
   }
   show(entry,route,request.source,loaded&&entry.key!=="harness"?String(data.title||""):"",
    request.storageFragment);
   return;
  }
  if(request.kind==="load"&&data.type==="shell:error"){
   fail(request.route,parseInt(data.status,10)||0,false);
   return;
  }
 }
 if(entry!==active)return;
 /* File Storage hands what was chosen for Media to the Media app, and asks for it to be shown. */
 if(data.type==="shell:open"){if(data.route==="media")navigate("media");return;}
 if(data.type==="shell:ready"&&entry.route==="system")void refreshInstanceLabel();
 if(data.type==="shell:ready"&&entry.route==="media"&&mediaWanted){var wanted=mediaWanted;mediaWanted=null;try{entry.node.contentWindow.location.hash=wanted;}catch(error){/* gone */}}
 if(data.type==="shell:ready"&&workspaceRoutes.has(entry.route)){
  mobileCommand(entry,"sync");
 }else if(data.type==="shell:ready"&&phone.matches&&home.hidden&&entry.key!=="harness"&&typeof data.title==="string"){
  setMobileView(entry.route,data.title.slice(0,200)||entry.label);
 }else if(data.type==="shell:error")fail(entry.route,parseInt(data.status,10)||0,false);
 else if(data.type==="shell:navigate"&&byKey(data.destination)){
  var fragment=data.destination==="storage"&&typeof data.storageFragment==="string"
   &&data.storageFragment.startsWith("#")?data.storageFragment:undefined;
  navigate(data.destination,{source:"content",storageFragment:fragment});
  /* A Media item from a link in a message (surface-host.js openLink): the Media page goes to it. */
  if(data.destination==="media"&&typeof data.mediaFragment==="string"&&data.mediaFragment.startsWith("#"))openMediaAt(data.mediaFragment);
 }
 else if(data.type==="shell:open"&&data.control==="account")openAccount();
});

/* ── chrome-initiated navigation ──────────────────────────────────────────────────────── */
function linkRoute(node){
 var key=node.dataset.destination||node.dataset.homeDestination||node.dataset.menuDestination;
 if(!key)return null;
 return byKey(key);
}
document.addEventListener("click",function(event){
 var link=event.target.closest?event.target.closest("a[data-destination], a[data-home-destination], a[data-menu-destination]"):null;
 if(!link)return;
 /* Deliberate browser behaviour is preserved: a modified click is the person's, not ours. */
 if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||
    event.altKey)return;
 var destination=linkRoute(link);
 if(!destination)return;
 event.preventDefault();
 var tile=home.contains(link);
 var fromMenu=navigationMenu.contains(link);
 if(fromMenu)navigationMenu.close();
 navigate(destination[0],tile?{source:"home",tile:link}:
  {source:"chrome",focusTarget:phone.matches?backHome:fromMenu?homeLink:link});
});

/* Skip to content moves focus to the child's heading, never to the frame element. */
var skip=document.querySelector('[data-action="focus-content"]');
if(skip)skip.addEventListener("click",function(event){
 event.preventDefault();
 if(!frame.hidden){
  try{
   var heading=frame.contentWindow.document.querySelector("h1");
   if(heading){heading.setAttribute("tabindex","-1");heading.focus();return;}
  }catch(error){/* fall through to the status heading */}
 }
 statusHeading.focus();
});

/* ── the account menu: the four rows, in the site's own menu rules ─────────────────────── */
/* Owen's menu (2026-10-22): display name, then My Profile / Linked Accounts / Settings /
   Sign out. The markup and every style here are the site's own
   (`desktop/vendor/launcher/theme/account-control.css`, vendored; the module itself is vendored
   beside it as `desktop/vendor/launcher/account-control.mjs`), so the panel is the approved one.
   What each row DOES belongs to the e-app: it calls a hook the window's preload provides
   (`window.eServerChrome.<action>`); a row whose hook is absent says so in the live region rather
   than dying silently — a visible refusal, never a dead click. */
var accountMenu=null;
function accountName(account){
 var slot=document.querySelector(".sf-bar .sf-account");
 if(!slot)return;
 var person=account&&typeof account==="object"?account:null;
 var value=String(person?(person.name||person.username||""):(account||"")).trim();
 // NO PERSON, NO PILL. The bar is painted before the app answers; an empty control with the
 // app's icon read as a pretend signed-in user. It appears only with a real account.
 slot.hidden=!value;
 if(!value){
  var empty=slot.querySelector(".web-account-name");if(empty)empty.textContent="";
  slot.removeAttribute("data-account-name");
  slot.setAttribute("aria-label","Account");
  slot.setAttribute("title","Account");
  return;
 }
 slot.setAttribute("data-account-name",value);
 var name=slot.querySelector(".web-account-name");
 if(name)name.textContent=value;
 var face=slot.querySelector(".web-account-face");
 var initial=slot.querySelector(".web-account-initial");
 var picture=slot.querySelector(".web-account-picture");
 if(initial)initial.textContent=value.slice(0,1);
 if(picture){
  var portrait=person&&typeof person.picture==="string"&&person.picture.startsWith("data:image/png;base64,")?person.picture:null;
  if(portrait&&face){
   picture.src=portrait;picture.hidden=false;face.classList.add("has-picture");
  }else{
   picture.removeAttribute("src");picture.hidden=true;
   if(face)face.classList.remove("has-picture");
  }
 }
 slot.setAttribute("aria-label",value);
 slot.setAttribute("title",value);
}
window.addEventListener("e-app:account",function(event){accountName(event.detail||null);});
if(window.__eappAccount)accountName(window.__eappAccount);
function accountRow(label,action){
 var row=document.createElement("button");
 row.type="button";row.textContent=label;row.setAttribute("data-account-action",action);
 row.onclick=function(){
  closeAccountMenu();
  // SIGN OUT IS THE APP'S OWN ACTION, not a missing hook: the chrome is the connected document,
  // and the preload that owns it exposes the app's sign-out there (desktop/preload.cjs).
  if(action==="signOut"){
   if(window.eServerSetup&&typeof window.eServerSetup.signOut==="function"){
    try{return window.eServerSetup.signOut();}catch(error){}
   }
   say("Sign out is unavailable right now.");
   return;
  }
  if(action==="exitServer"){
   var exit=null;
   if(window.eServerSetup&&typeof window.eServerSetup.backToServers==="function")exit=window.eServerSetup.backToServers;
   else if(window.eServerChrome&&typeof window.eServerChrome.servers==="function")exit=window.eServerChrome.servers;
   if(!exit){say("Your server list is unavailable right now.");return;}
   Promise.resolve().then(function(){return exit();}).catch(function(){say("Could not open your server list. Try again.");});
   return;
  }
  var surface=ROW_SURFACES[action];
  if(surface&&typeof openSurface==="function"){openSurface(surface);return;}
  var hook=window.eServerChrome&&window.eServerChrome[action];
  if(typeof hook==="function"){try{hook()}catch(error){say(label+" is unavailable right now.")}return;}
  say(label+" is not available in this window yet.");
 };
 return row;
}
function buildAccountMenu(){
 var menu=document.createElement("dialog");
 menu.className="desktop-profile-menu";menu.id="chrome-account-menu";
 menu.dataset.accountDrawer="left";
 menu.setAttribute("aria-label","Account options");
 var heading=document.createElement("header");heading.className="web-account-drawer-heading";
 var title=document.createElement("h2");title.textContent="Account";
 var dismiss=document.createElement("button");dismiss.type="button";dismiss.className="web-account-drawer-close";
 dismiss.setAttribute("aria-label","Close account drawer");dismiss.textContent="×";
 dismiss.onclick=function(){closeAccountMenu();accountSlot?.focus();};
 heading.append(title,dismiss);menu.append(heading);
 var slot=document.querySelector(".sf-bar .sf-account");
 var who=slot?slot.getAttribute("data-account-name")||"":"";
 var identity=document.createElement("div");identity.className="web-account-identity";
 var name=document.createElement("span");name.className="web-account-identity-name";
 name.textContent=who||"Easter Company account";
 identity.appendChild(name);
 var username=document.createElement("span");username.className="web-account-identity-username";
 var user=slot?slot.getAttribute("data-account-username")||"":"";
 username.textContent=user&&user!==who?user:"";
 username.hidden=!username.textContent;
 identity.appendChild(username);
 var rule=document.createElement("hr");rule.className="web-account-menu-rule";
 menu.appendChild(identity);menu.appendChild(rule);
 menu.appendChild(accountRow("My Profile","profile"));
 menu.appendChild(accountRow("Linked Accounts","accounts"));
 menu.appendChild(accountRow("Settings","settings"));
 var footer=document.createElement("div");footer.className="web-account-drawer-footer";
 footer.append(accountRow("Server List","exitServer"),accountRow("Sign out","signOut"));
 menu.appendChild(footer);
 menu.addEventListener("click",function(event){
  if(event.target===menu&&event.clientX>menu.getBoundingClientRect().right)closeAccountMenu();
 });
 document.body.appendChild(menu);
 return menu;
}
function closeAccountMenu(){if(accountMenu?.open)accountMenu.close();}
function openAccount(){
 var slot=document.querySelector(".sf-bar .sf-account");
 if(!slot)return;
 // THE SERVER'S ACCOUNT CONTROL IS THE ONE CONTROL. When it has mounted, its own pill and its
 // own four-row menu are the profile rules; the local menu below is only the fallback for a
 // chrome whose instance did not serve the module.
 var real=slot.querySelector(".web-account-nav");
 if(real){real.focus();if(typeof real.click==="function")real.click();return;}
 if(!accountMenu)accountMenu=buildAccountMenu();
 if(accountMenu.open)return;
 accountMenu.showModal();
 accountMenu.querySelector(".web-account-drawer-close")?.focus();
}

var accountSlot=document.querySelector(".sf-bar .sf-account");
if(accountSlot)accountSlot.addEventListener("click",function(event){event.preventDefault();openAccount();});

/* ── the pill's NAME, which the clipping above hides from the accessibility tree ───────── */
/* Her NOTES: "Account is a 52x32px compact pill (identity/avatar only; full account name in
   accessible name and tooltip)". The space her design spends on the text is spent on the face
   here, so the name the module's own pill would carry as text is written where a screen reader
   and a tooltip read it. The vendored module swaps the server's seed for its own pill in the
   same task, so this runs again whenever the slot's children change. */
function nameAccountPill(){
 var slot=document.querySelector(".sf-bar .sf-account");
 if(!slot)return;
 var who=slot.getAttribute("data-account-name")||"";
 if(!who){
  var holder=slot.closest("[data-account-name]")||document.querySelector(".sf-bar [data-account-name]");
  who=(holder&&holder.getAttribute("data-account-name"))||"";
 }
 if(!who)return;
 var pills=slot.querySelectorAll(".web-account-nav");
 for(var i=0;i<pills.length;i++){
  if(pills[i].getAttribute("aria-label")!==who){
   pills[i].setAttribute("aria-label",who);
   pills[i].setAttribute("title",who);
  }
 }
}
(function watchAccount(){
 nameAccountPill();
 var slot=document.querySelector(".sf-bar .sf-account");
 if(!slot||typeof MutationObserver!=="function")return;
 // childList only: writing the name above is an ATTRIBUTE change, so this cannot feed itself.
 new MutationObserver(nameAccountPill).observe(slot,{childList:true,subtree:true});
})();

/* ── the marks' accessible names follow the state the shipped poll paints ────────────── */
/* HER WORDS AND NOT ONE MORE: the quiet sentence is her own ("{destination} — status
   unavailable"), and a mark whose state IS known is named by its destination alone. Nothing is
   announced (no aria-live here): the name is read when a person reaches the control. */
var MARKS=[["agent-pill","Agents"],["swarm-pill","Swarm"]];
/* WHAT EACH STATE IS CALLED, read with the destination when a person reaches the control. */
var STATE_WORDS={asking:"checking…",running:"working now",queued:"waiting to start",idle:"nothing working",closed:"nothing open"};
var ATTENTION_WORDS={unread:"unread reply",error:"something failed"};
function paintMarkName(node,label){
 var state=node.getAttribute("data-state")||"asking";
 var attention=node.getAttribute("data-attention")||"";
 var text=STATE_WORDS[state]?label+" — "+STATE_WORDS[state]:label+" — status unavailable";
 if(ATTENTION_WORDS[attention])text+=", "+ATTENTION_WORDS[attention];
 if(node.getAttribute("aria-label")!==text){
  node.setAttribute("aria-label",text);
  node.setAttribute("title",text);
 }
}
(function watchMarks(){
 MARKS.forEach(function(mark){
  var node=document.querySelector(".sf-bar ."+mark[0]);
  if(!node)return;
  paintMarkName(node,mark[1]);
  new MutationObserver(function(){paintMarkName(node,mark[1]);})
   .observe(node,{attributes:true,attributeFilter:["data-state","data-attention"]});
 });
})();

/* ── THE MARKS' STATES: one poll paints Agents, Swarm and Processes ─────────────────────
   Owen, 2026-12-11: the Agents mark should say, while it is neither open nor hovered, that an
   agent is working or that a reply is unread, "and so forth", and Swarm and Processes the same.
   The bar moved here from e-server on 2026-11-09 without the poll that painted it, so until now
   these marks showed no state at all. The rules are e-server's own:
   - AGENTS (/v1/browser/inbox, each row's `running`): `data-state` is running when any root agent
     is working, idle when a conversation is open, closed when none is. `data-attention` is
     separate, because a reply can wait while another agent works: error when a turn failed,
     else unread when a finished reply has not been opened. One row holds one presence, and a
     working agent is not also reported unread, so that agent's dot returns when it stops.
   - SWARM (the same answer, every row's `subagents`): running, else queued, else idle (open
     but asleep), else closed. This is api/worker_nav.py's paintDeltaWorkers rule, summed over
     every agent that delegates.
   - PROCESSES (/api/processes): api/worker_nav.py PROCESS_SCRIPT's rule, running while any row
     is running or stopping, idle otherwise, quiet when it cannot be read. The route is for
     administrators: a 401 or 403 leaves the mark quiet and stops asking.
   A failed or stale read is unknown (quiet), never a reassuring idle. No fetch while hidden. */
(function paintMarks(){
 var agents=document.querySelector(".sf-bar .agent-pill"),swarm=document.querySelector(".sf-bar .swarm-pill"),
  zeta=document.querySelector(".sf-bar .processes-pill");
 if(!agents&&!swarm&&!zeta)return;
 var SLOW=5000,FAST=2000,STALE=20000,LIVE=["running","stopping"],TERMINAL=["completed","killed","failed"];
 var ZETA_TITLES={running:"Processes — live processes",idle:"Processes — no live processes",quiet:"Processes — status unavailable"};
 var timer=null,pending=false,lastOk=0,processesAllowed=true;
 function set(node,name,value){if(!node)return;if(value)node.setAttribute(name,value);else node.removeAttribute(name);}
 function paintZeta(state){
  if(!zeta)return;
  zeta.setAttribute("data-process-state",state);
  zeta.setAttribute("aria-label",ZETA_TITLES[state]);zeta.setAttribute("title",ZETA_TITLES[state]);
 }
 if(zeta){zeta.setAttribute("aria-label","Processes — checking…");zeta.setAttribute("title","Processes — checking…");}
 function unknown(){set(agents,"data-state","unknown");set(agents,"data-attention","");set(swarm,"data-state","unknown");}
 function count(v){return Number.isInteger(v)&&v>=0?v:0;}
 function paintInbox(data){
  var rows=data&&Array.isArray(data.agents)?data.agents:null;
  if(!rows)throw new Error("inbox unreadable");
  var working=false,open=false,unread=false,failed=false,sub={running:0,queued:0,open:0};
  rows.forEach(function(row){
   if(!row||row.enabled!==true)return;
   if(row.running===true)working=true;
   if(row.presence==="error")failed=true;
   else if(row.presence==="unread")unread=true;
   if(row.hasConversation)open=true;
   var s=row.subagents||{};
   sub.running+=count(s.running);sub.queued+=count(s.queued);sub.open+=count(s.open);
  });
  set(agents,"data-state",working?"running":open?"idle":"closed");
  set(agents,"data-attention",failed?"error":unread?"unread":"");
  set(swarm,"data-state",sub.running?"running":sub.queued?"queued":sub.open?"idle":"closed");
  return working||sub.running>0||sub.queued>0;
 }
 function classify(rows){
  if(!Array.isArray(rows))return null;
  var running=false;
  for(var i=0;i<rows.length;i++){
   var status=rows[i]&&rows[i].status;
   if(LIVE.indexOf(status)>=0)running=true;
   else if(TERMINAL.indexOf(status)<0)return null;
  }
  return running?"running":"idle";
 }
 async function read(path){
  var controller=new AbortController(),stop=setTimeout(function(){controller.abort();},8000);
  try{return await fetch(path,{headers:{Accept:"application/json"},credentials:"same-origin",cache:"no-store",signal:controller.signal});}
  finally{clearTimeout(stop);}
 }
 function schedule(delay){clearTimeout(timer);if(!document.hidden)timer=setTimeout(ask,delay);}
 async function ask(){
  if(pending||document.hidden)return;
  pending=true;
  var busy=false,inboxOk=false;
  try{
   if(agents||swarm){
    try{var r=await read("/v1/browser/inbox");if(!r.ok)throw new Error("inbox "+r.status);busy=paintInbox(await r.json());inboxOk=true;}
    catch(e){unknown();}
   }
   if(zeta&&processesAllowed){
    try{
     var p=await read("/api/processes");
     if(p.status===403){processesAllowed=false;paintZeta("quiet");}
     else{if(!p.ok)throw new Error("processes "+p.status);var d=await p.json();var state=classify(d&&d.processes);
      if(!state)throw new Error("unrecognised process status");paintZeta(state);if(state==="running")busy=true;}
    }catch(e){paintZeta("quiet");}
   }
   if(inboxOk)lastOk=Date.now();
  }finally{pending=false;schedule(busy?FAST:SLOW);}
 }
 /* A claim nobody has confirmed lately is withdrawn, even if no poll has finished to notice. */
 setInterval(function(){if(lastOk&&Date.now()-lastOk>STALE)unknown();},SLOW);
 document.addEventListener("visibilitychange",function(){if(!document.hidden)void ask();});
 window.addEventListener("focus",function(){void ask();});
 /* Opening an agent's view is when a reply is read: ask again soon after, so the dot clears. */
 document.querySelectorAll(".sf-bar a[data-destination]").forEach(function(a){a.addEventListener("click",function(){setTimeout(ask,1500);});});
 void ask();
})();

/* ── BACKGROUND WORK: what the server is doing, over every app ──────────────────────────
   Owen, 2026-12-15: conversions and downloads are still there after leaving Media. The window asks
   the server itself, so no page has to stay open. In a large window this is an island in the middle
   of the top bar; pressing it lists everything. Nobody is asked while hidden.
   On a small screen it is a bar below the page that stays while there is work and expands in place;
   "Loading…" takes the same row while it lasts (chrome-adapter.css). */
/* What is going to happen to this server, above every app, until it no longer is: an unpaid charge
   (it is switched off, then deleted) or a plan that was cancelled. The server sends the times and who
   is asking; they are written here, in this device's own clock and language.
   With none of those, what the server is running out of (e-server core/server_health.py), in its own words.
   That one can be put away, and stays away until it is over or something else is wrong. */
var noticeGoes=null,noticeKind=null,noticePutAway=null;
/* Google Play's edition of the Android app has no Billing to open, and says nothing about paying. */
var NO_BILLING=/ EasterStore\/play\b/.test(navigator.userAgent);
function paintNotice(notice){
 /* Kept on the page for the screen that covers it once the server is away (asleep-screen.js): updating is not asleep. */
 var mark=document.documentElement.dataset;
 if(notice&&notice.health&&notice.health.kind==="updating")mark.updating=String(Date.now());else delete mark.updating;
 var box=document.getElementById("shell-notice");
 if(!box)return;
 var text=noticeText(notice),line=box.querySelector("p"),go=box.querySelector("[data-go]"),dismiss=box.querySelector("[data-dismiss]");
 var health=!text&&notice&&notice.health&&typeof notice.health.text==="string"?notice.health:null;
 noticeKind=health?health.kind:null;
 if(!noticeKind)noticePutAway=null;
 if(health&&health.kind===noticePutAway)health=null;
 noticeGoes=null;
 if(text&&notice.owner===true&&!NO_BILLING)noticeGoes=["Billing","/system/billing","Open Billing"];
 else if(health&&health.label&&/^\/system\/[a-z]+$/.test(health.path||""))noticeGoes=[health.label.replace(/^Open /,""),health.path,health.label];
 if(health)text=health.text;
 if(line.textContent!==text)line.textContent=text;
 go.hidden=!noticeGoes;
 if(noticeGoes&&go.textContent!==noticeGoes[2])go.textContent=noticeGoes[2];
 dismiss.hidden=!health;
 box.classList.toggle("is-calm",!!health&&health.kind!=="full"&&health.kind!=="stopped");
 box.hidden=!text;
}
function noticeText(notice){
 var payment=notice&&notice.payment,deletion=notice&&notice.deletion;
 function at(value){
  var when=new Date(value);
  return value&&Number.isFinite(when.getTime())?when.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"})+" at "+when.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}):"";
 }
 if(payment&&at(payment.deletesAt)){
  var off=payment.strike<2?" This server switches off on "+at(payment.switchesOffAt)+".":" This server is switching off.";
  return (NO_BILLING?"This server needs its owner.":"A payment failed.")+off+" Everything on it is deleted for good on "+at(payment.deletesAt)+
   (NO_BILLING?". Its owner can stop this from their account.":notice.owner===true?", unless you pay or change your payment method.":", unless its owner pays.");
 }
 if(deletion&&at(deletion.scheduledFor))
  return "This server's plan was cancelled."+(at(deletion.switchesOffAt)?" It switches off on "+at(deletion.switchesOffAt)+".":"")+
   " Everything on it is deleted for good on "+at(deletion.scheduledFor)+
   (notice.owner===true?". Choose Undo in your server list to keep it.":", unless its owner undoes it.");
 return "";
}
document.querySelector("#shell-notice [data-go]")?.addEventListener("click",function(){
 if(!noticeGoes)return;
 stopPending();setLoading(true);
 loadDestination("system",noticeGoes[0],noticeGoes[1],"chrome");
});
document.querySelector("#shell-notice [data-dismiss]")?.addEventListener("click",function(){
 noticePutAway=noticeKind;
 document.getElementById("shell-notice").hidden=true;
});
(function watchActivity(){
 var pill=document.getElementById("shell-activity"),list=document.getElementById("shell-activity-list");
 if(!pill||!list)return;
 var label=pill.querySelector(".sf-activity-label"),share=pill.querySelector(".sf-activity-progress");
 var rows=list.querySelector("ul"),timer=null,pending=false,misses=0;
 function percent(one){return typeof one.progress==="number"?Math.round(one.progress)+"%":"";}
 var narrow=window.matchMedia("(max-width: 899px), (max-height: 500px)");
 var first=null;
 /* Open, the island is the heading of its list, whose first row already says the rest. */
 function name(){
  var heading=!narrow.matches&&!list.hidden;
  label.textContent=heading?"Background work":first?first.title:"";
  share.textContent=heading||!first?"":percent(first);
 }
 function open(on){list.hidden=!on;pill.setAttribute("aria-expanded",String(on));name();}
 narrow.addEventListener("change",name);
 function paint(work){
  if(!work.length){pill.hidden=true;open(false);return;}
  first=work[0];name();
  pill.setAttribute("aria-label","Background work: "+first.title+(percent(first)?", "+percent(first):""));
  pill.hidden=false;
  rows.replaceChildren.apply(rows,work.map(function(one){
   var row=document.createElement("li"),name=document.createElement("span");
   name.textContent=one.title;row.append(name);
   if(percent(one)){
    var value=document.createElement("span"),bar=document.createElement("progress");
    value.textContent=percent(one);bar.max=100;bar.value=one.progress;bar.setAttribute("aria-label",one.title);
    row.append(value,bar);
   }else row.className="is-waiting";
   return row;
  }));
 }
 async function ask(){
  clearTimeout(timer);
  if(pending||document.hidden)return;
  pending=true;
  var delay=15000;
  try{
   var response=await fetch("/api/activity",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(8000)});
   if(response.status===401||response.status===403||response.status===404){paint([]);delay=60000;}
   else{
    if(!response.ok)throw new Error("activity "+response.status);
    var value=await response.json();
    var work=(Array.isArray(value&&value.activity)?value.activity:[]).filter(function(one){return one&&typeof one.title==="string";});
    misses=0;paint(work);paintNotice(value&&value.notice);if(work.length)delay=5000;
   }
  }catch(error){if(++misses>=3)paint([]);delay=5000;} /* A restart is short; a claim nobody confirms is withdrawn. */
  finally{pending=false;clearTimeout(timer);if(!document.hidden)timer=setTimeout(ask,delay);}
 }
 pill.addEventListener("click",function(){open(list.hidden);});
 document.addEventListener("keydown",function(event){if(event.key==="Escape"&&!list.hidden){open(false);pill.focus();}});
 document.addEventListener("pointerdown",function(event){if(!narrow.matches&&!event.target.closest(".sf-corner"))open(false);});
 /* A press inside the framed page. The small screen's list covers nothing, so it stays until pressed. */
 window.addEventListener("blur",function(){if(!narrow.matches)open(false);});
 document.addEventListener("visibilitychange",function(){if(!document.hidden)void ask();});
 void ask();
})();

(function watchMessages(){
 var link=document.getElementById("nav-messages");
 var badge=link.querySelector(".sf-message-badge");
 var pending=false;
 function paint(unread){
  link.dataset.unreadState=unread===null?"unknown":unread>0?"unread":"read";
  badge.hidden=!(unread>0);
  badge.textContent=unread>99?"99+":String(unread??0);
  var label=unread>0?"Messages — "+unread+(unread===1?" unread message":" unread messages"):"Messages";
  link.setAttribute("aria-label",label);
  link.title=label;
 }
 async function refresh(){
  if(pending||document.hidden)return;
  pending=true;
  try{
   var response=await fetch("/v1/browser/messages/unread",{credentials:"same-origin",
    cache:"no-store",signal:AbortSignal.timeout(8000)});
   var value=response.ok?await response.json():null;
   paint(Number.isSafeInteger(value?.unread)&&value.unread>=0?value.unread:null);
  }catch(error){paint(null);}
  finally{pending=false;}
 }
 setInterval(refresh,5000);
 document.addEventListener("visibilitychange",refresh);
 window.addEventListener("focus",refresh);
 void refresh();
})();

/* ── the orb: the shipped status read, painted into her quiet fallback ────────────────── */
var orb=document.querySelector(".sf-orb");
function paintOrb(state,text){
 if(!orb)return;
 orb.setAttribute("data-orb-state",state);
 orb.setAttribute("aria-label",text);
 orb.setAttribute("title",text);
}
(function quietOrb(){paintOrb("quiet","Instance status unavailable")})();

/* ── THE ACCOUNT ROWS' SURFACES, and every one of them already exists ────────────────────
   The pill's menu is hers; what a row opens is the app's. These are the INSTANCE's own account
   and settings documents — the same `site/account/index.html` the client's sign-in screen mounts,
   served by the instance — loaded in the frame this chrome owns, with the same marker, the same
   token and the same validation as any destination. Nothing new is drawn, and the top document
   never navigates: a row is a frame navigation like every other. */
var ROW_SURFACES={
 profile:{href:"/account",label:"My Profile",route:"account"},
 accounts:{href:"/account",label:"Linked Accounts",route:"account-linked"},
 settings:{href:"/system",label:"Settings",route:"settings"}
};
window.addEventListener("message",function(event){
 /* Only this window's own preload speaks for the desktop; a framed page cannot. */
 if(event.source!==window||!event.data||event.data.type!=="e-app:download")return;
 var value=event.data.progress;
 downloadProgress=typeof value==="number"&&value>=0&&value<=1?value:null;
 paintLoading();
});
window.addEventListener("message",function(event){
 var data=event.data;
 if(!data||typeof data!=="object"||data.type!=="e-app:chrome-row")return;
 var surface=ROW_SURFACES[String(data.surface||"")];
 if(!surface)return;
 openSurface(surface);
});
function openSurface(surface){
 stopPending();
 setLoading(true);
 loadDestination(surface.route,surface.label,surface.href,"chrome");
}

/* ── first paint: her wait pane, already in the served markup, then the destination the URL
   asked for (or her default, when it asked for none) ────────────────────────────────────── */
/* THE BAR PAINTS BEFORE THE INSTANCE IS ASKED FOR. The first frame starts on the DOCUMENT'S
   OWN load event, not before it. A destination such as /system carries live media, and an
   iframe started before the parent's load event holds the parent open with it: measured
   2026-11-09, the chrome document never reached "complete" while that stream was pending, so
   the window's own load was tied to a media stream and automation could not resolve its
   frames. The wait pane is already in the markup; the frame is asked for a tick later, and
   from then on the page's load state is the instance page's own. */
async function firstDestination(){
 /* Known from last time, so a list opens its app at once instead of after the account answers. */
 if(kept(STYLE)==="list")setNavigationStyle("list");
 var preference=Promise.all([refreshNavigationStyle(),refreshNavigation()]);
 if(byKey(ASKED)){navigate(ASKED,{source:"chrome"});return;}
 if(navigationStyle!=="list")await preference;
 if(navigationStyle==="list"){
  await openLastApp();
  await preference;
  /* Changed to the grid on another device since: home after all, unless something was opened. */
  if(navigationStyle==="list"||!openedByStart)return;
 }
 showHome();
}
if(document.readyState==="complete"){setTimeout(firstDestination,0);}
else{window.addEventListener("load",firstDestination,{once:true});}
})();

/* ── Request Feed: answer someone asking to see your cameras, and stop a viewing ────────────────
   e-server core/feed_requests.py. Asked while the window is hidden too, so a request is waiting
   when the person comes back; one not answered within a minute lapses on the server. */
(function watchFeedRequests(){
 var BASE="/v1/browser/messages/feed-requests";
 var dialog=document.getElementById("feed-ask"),bar=document.getElementById("shell-feed"),dot=document.getElementById("shell-feed-dot");
 if(!dialog||!bar||!dot)return;
 var title=document.getElementById("feed-ask-title"),said=bar.querySelector("p"),shown=null,pending=false,watched=false;
 function post(id,action,body){
  return fetch(BASE+"/"+encodeURIComponent(id)+"/"+action,{method:"POST",credentials:"same-origin",
   cache:"no-store",headers:{"X-Call-Connection":window.easterCallConnection||"","Content-Type":"application/json"},body:JSON.stringify(body||{})}).catch(function(){});
 }
 function answer(allow){
  var id=shown;shown=null;
  if(dialog.open)dialog.close();
  if(id)void post(id,"answer",{allow:allow}).then(refresh);
 }
 function paint(rows){
  var ask=rows.find(function(row){return row.state==="pending";});
  var watching=rows.filter(function(row){return row.state==="allowed";});
  if(ask&&shown!==ask.id){
   shown=ask.id;
   title.textContent=(ask.from||"Someone")+" wants to see your camera";
   if(!dialog.open)dialog.showModal();
  }else if(!ask&&dialog.open){shown=null;dialog.close();}
  watched=watching.length>0;
  if(!watched)expanded=false;
  island();
  if(watched){
   var names=watching.map(function(row){return row.from||"Someone";});
   said.textContent=names.join(", ")+(names.length===1?" is":" are")+" viewing your camera";
   dot.setAttribute("aria-label",said.textContent+". Show");dot.title=said.textContent;
   bar.dataset.ids=watching.map(function(row){return row.id;}).join(" ");
  }
 }
 async function refresh(){
  if(pending)return;
  pending=true;
  try{
   var response=await fetch(BASE+"/incoming",{headers:{"X-Call-Connection":window.easterCallConnection||""},credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(8000)});
   var value=response.ok?await response.json():null;
   paint(Array.isArray(value&&value.requests)?value.requests:[]);
  }catch(error){/* a restart is short: keep what is shown until the server answers */}
  finally{pending=false;}
 }
 dialog.addEventListener("click",function(event){
  var button=event.target.closest("button[value]");
  if(button)answer(button.value==="allow");
 });
 /* Escape is a no, never a silent close that leaves the request open. */
 dialog.addEventListener("cancel",function(event){event.preventDefault();answer(false);});
 bar.querySelector("button").addEventListener("click",function(){
  var ids=(bar.dataset.ids||"").split(" ").filter(Boolean);
  watched=false;expanded=false;island();
  void Promise.all(ids.map(function(id){return post(id,"end");})).then(refresh);
 });

 /* THE LOWEST ISLAND (Owen, 2026-12-22). Loading (on a phone, where it is the bar), music and
    background work all outrank it. Under one of them it is a red dot at that island's right end;
    the dot opens it as a panel under that island (above the bar on a phone). Alone it is the island. */
 var corner=bar.parentElement,expanded=false,host=null;
 var narrow=window.matchMedia("(max-width: 899px), (max-height: 500px)");
 var rivals=["shell-loading","shell-music","shell-activity"].map(function(id){return document.getElementById(id);}).filter(Boolean);
 function seen(node){
  if(node.hidden||node.parentElement!==corner)return false;            /* music lent to the PIN screen is not here */
  if(node.id==="shell-loading"&&!narrow.matches)return false;          /* a large window's "Loading…" keeps the corner */
  return node.checkVisibility?node.checkVisibility():node.getClientRects().length>0;
 }
 function set(node,name,value){if(node.getAttribute(name)!==value){if(value===null)node.removeAttribute(name);else node.setAttribute(name,value);}}
 function place(){
  if(!host||dot.hidden)return;
  var box=host.getBoundingClientRect(),inset=narrow.matches?32:26;
  dot.style.left=Math.round(box.right-inset)+"px";
  dot.style.top=Math.round(box.top+Math.min(box.height,narrow.matches?40:32)/2-11)+"px";
 }
 function island(){
  var over=watched?rivals.find(seen)||null:null;
  rivals.forEach(function(node){set(node,"data-feed-dot",node===over?"":null);});
  host=over;
  if(!over)expanded=false;
  if(bar.hidden!==!(watched&&(!over||expanded)))bar.hidden=!(watched&&(!over||expanded));
  set(bar,"data-mode",over?"panel":"island");
  if(dot.hidden!==!over)dot.hidden=!over;
  set(dot,"aria-expanded",String(Boolean(over&&expanded)));
  place();
 }
 function open(on){
  expanded=on;
  var work=document.getElementById("shell-activity");
  if(on&&work&&work.getAttribute("aria-expanded")==="true")work.click();   /* one panel under the islands at a time */
  island();
 }
 dot.addEventListener("click",function(){open(!expanded);});
 new MutationObserver(function(records){
  if(expanded&&records.some(function(r){return r.attributeName==="aria-expanded"&&r.target.id==="shell-activity"&&r.target.getAttribute("aria-expanded")==="true";}))expanded=false;
  island();
 }).observe(corner,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-expanded"]});
 if(window.ResizeObserver){var sizes=new ResizeObserver(place);rivals.forEach(function(node){sizes.observe(node);});}
 window.addEventListener("resize",place);
 narrow.addEventListener("change",island);
 document.addEventListener("keydown",function(event){if(event.key==="Escape"&&expanded){open(false);dot.focus();}});
 document.addEventListener("pointerdown",function(event){if(expanded&&!narrow.matches&&!event.target.closest(".sf-corner"))open(false);});
 window.addEventListener("easter:pin-locked",island);
 setInterval(refresh,3000);
 document.addEventListener("visibilitychange",refresh);
 void refresh();
})();

/* THE SERVER'S FLOOR FOR THIS APP (Owen, 2026-12-22). The e-server says which e-app versions it
 * accepts (/api/instance/client-policy); an app older than that is held behind a window it cannot
 * close. This is the fallback that does not rely on the app's own updater: the top bar is served by
 * the e-server, so it reaches an app that predates any new update window or mechanism. An app new
 * enough to raise its own update window (1.6.7 on) is left to it while an update is ready. */
(function(){
 var bridge=window.eServerSetup;
 if(!bridge||typeof bridge.state!=="function")return;
 function parts(value){var m=/^(\d+)\.(\d+)\.(\d+)/.exec(String(value||""));return m?[+m[1],+m[2],+m[3]]:null;}
 function older(a,b){var x=parts(a),y=parts(b);if(!x||!y)return false;for(var i=0;i<3;i++)if(x[i]!==y[i])return x[i]<y[i];return false;}
 var shown=null;
 function element(tag,className,text){var node=document.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;}
 function show(policy,state){
  var ready=state.update==="ready";
  if(ready&&!older(state.version,"1.6.7"))return;  /* its own window handles it */
  if(shown)shown.remove();
  var scrim=element("div","app-floor");scrim.setAttribute("role","alertdialog");scrim.setAttribute("aria-modal","true");
  var card=element("div","app-floor-card");
  card.append(element("h1","",ready?"Restart e-app to finish updating":"Update e-app to keep going"));
  card.append(element("p","",policy.message||(ready
   ?"The new version is downloaded and checked. Quit e-app from its icon in the system tray, then open it again."
   :"This e-server needs e-app "+policy.minimum+" or newer. Download the latest version and install it.")));
  card.append(element("p","app-floor-version","Installed: "+(state.version||"unknown")+" \u00b7 Needed: "+policy.minimum));
  /* An app this old refuses a restart asked from the top bar, so it is told how, not given a dead button. */
  if(!ready){
   var get=element("a","app-floor-action","Download e-app");get.href="https://github.com/oceaster/e-app/releases/latest";get.target="_blank";get.rel="noopener";
   card.append(get);
  }
  scrim.append(card);
  document.body.append(scrim);
  for(var child of document.body.children)if(child!==scrim)child.inert=true;
  shown=scrim;
 }
 async function check(){
  try{
   var response=await fetch("/api/instance/client-policy",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(8000)});
   if(!response.ok)return;
   var policy=await response.json();
   if(!policy||!policy.minimum)return;
   var state=await bridge.state();
   if(state&&older(state.version,policy.minimum))show(policy,state);
  }catch(error){/* asked again on the next round */}
 }
 if(typeof bridge.onState==="function")bridge.onState(function(){void check();});
 setInterval(check,5*60*1000);
 void check();
})();
