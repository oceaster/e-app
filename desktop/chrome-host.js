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
var DESTINATIONS=[["agents", "Agents", "/agent/harness"], ["swarm", "Swarm", "/agent/harness/epsilons"], ["processes", "Processes", "/agent/harness/processes"], ["messages", "Messages", "/agent/harness/people"], ["storage", "File Storage", "/system/file-storage"], ["system", "System", "/system"], ["security", "Security", "/security/monitors"], ["billing", "Billing", "/system/billing"], ["events", "Events", "/system/events"], ["permissions", "Permissions", "/system/permissions"]],MENU_KEYS=["system", "security", "billing", "events", "permissions"];
var ASKED=String(new URLSearchParams(location.search).get("route")||"");

var bar=document.getElementById("shell-bar");
var frame=document.getElementById("shell-frame");
var status=document.getElementById("shell-status");
var statusHeading=document.getElementById("shell-status-heading");
var statusDetail=document.getElementById("shell-status-detail");
var retry=status.querySelector('[data-action="retry-content"]');
var content=document.getElementById("shell-content");
var menuButton=document.getElementById("shell-menu-button");
var menu=document.getElementById("shell-menu");
var live=document.createElement("p");
live.className="sf-live";live.setAttribute("role","status");live.setAttribute("aria-live","polite");
document.body.append(live);

function byKey(key){
 for(var i=0;i<DESTINATIONS.length;i++)if(DESTINATIONS[i][0]===key)return DESTINATIONS[i];
 return null;
}
function destinations(){return document.querySelectorAll("[data-destination]")}

/* Keep one Harness and one File Storage document per connected window.
   Other destinations get a fresh document, staged behind the visible one. */
var harnessRoutes={agents:"inbox",swarm:"epsilons",processes:"processes",messages:"people"};
var resident=new Map();
var scrollPositions=new Map();
var active=null,pending=null,sequence=0,lastRoute=null;
var loadingIndicator=document.getElementById("shell-loading");
var PARENT_HINT=/^[a-z][a-z0-9+.-]*:\/\/[^\/?#\s]+$/i.test(location.origin)?location.origin:"null";
var phone=window.matchMedia("(max-width: 599px)");
var home=document.getElementById("shell-home");
var toolbar=document.getElementById("shell-view-toolbar");
var backHome=document.getElementById("shell-back-home");
var viewTitle=document.getElementById("shell-view-title");
var inboxButton=document.getElementById("shell-open-inbox");
var railButton=document.getElementById("shell-open-rail");
var mobileView=null;

/* Each app's two drawers, named and drawn for what they hold. Icons are 24x24 stroke paths. */
var DRAWER_ICONS={
 inbox:'<path d="M4 13 6.5 5h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM4 13h4.5l1.5 3h4l1.5-3H20"/>',
 swarm:'<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.8 7.2 6.3 15.8M13.2 7.2l4.5 8.6M7.5 18h9"/>',
 processes:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3M13 15h4"/>',
 chats:'<path d="M21 10.5a4 4 0 0 1 1 2.7v7.3l-3.5-2.3h-4M6.5 3.5h7A4.5 4.5 0 0 1 18 8v2.5a4.5 4.5 0 0 1-4.5 4.5H6l-4 2.7V8a4.5 4.5 0 0 1 4.5-4.5Z"/>',
 tools:'<path d="M14.5 6.5a4.5 4.5 0 0 1 5.6-3.4l-2.9 2.9.8 2.2 2.2.8 2.7-2.7a4.5 4.5 0 0 1-6 5.4L8.4 20.2a2.4 2.4 0 0 1-3.4-3.4l8.5-8.5a4.5 4.5 0 0 1 1-1.8Z" transform="translate(-1 0)"/>',
 files:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'
};
var DRAWERS={
 agents:{inbox:["Inbox","inbox"],rail:["Agent tools","tools"]},
 swarm:{inbox:["Swarm agents","swarm"],rail:["Agent tools","tools"]},
 processes:{inbox:["Process list","processes"],rail:["Agent tools","tools"]},
 messages:{inbox:["Conversations","chats"],rail:["Shared files","files"]}
};
function paintDrawerButton(button,drawer){
 button.setAttribute("aria-label",drawer[0]);button.title=drawer[0];
 if(button.dataset.icon===drawer[1])return;
 button.dataset.icon=drawer[1];
 button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+DRAWER_ICONS[drawer[1]]+'</svg>';
}

function paintMobileView(){
 var opened=phone.matches&&mobileView!==null;
 bar.toggleAttribute("data-mobile-app",opened);
 toolbar.hidden=!opened;
 if(!opened)return;
 var chat=Object.prototype.hasOwnProperty.call(harnessRoutes,mobileView.route);
 var state=active&&active.route===mobileView.route?active.mobile:null;
 toolbar.setAttribute("aria-label",mobileView.label+" toolbar");
 viewTitle.textContent=chat&&state?.title||mobileView.label;
 inboxButton.hidden=railButton.hidden=!chat;
 if(chat){
  paintDrawerButton(inboxButton,DRAWERS[mobileView.route].inbox);
  paintDrawerButton(railButton,DRAWERS[mobileView.route].rail);
 }
 inboxButton.disabled=!state;
 railButton.disabled=!state?.railAvailable;
 inboxButton.setAttribute("aria-expanded",String(Boolean(state?.inboxOpen)));
 railButton.setAttribute("aria-expanded",String(Boolean(state?.railOpen)));
}
function mobileCommand(entry,control){
 if(!entry||!entry.node.contentWindow||!harnessRoutes[entry.route])return;
 entry.node.contentWindow.postMessage({
  type:"shell:mobile-command",navigationId:String(entry.id),token:entry.token,
  enabled:phone.matches,control:control
 },SERVER_ORIGIN);
}
function setMobileView(route,label){
 home.hidden=true;
 mobileView={route:route,label:label};
 paintMobileView();
}
function showHome(){
 stopPending();
 mobileCommand(active,"close");
 if(active){active.node.hidden=true;active.node.inert=true;}
 status.hidden=true;
 setLoading(false);
 currentMark("home");
 mobileView=null;
 home.hidden=false;
 document.title="Home — e-server";
 paintMobileView();
 document.getElementById("shell-home-title").focus();
}
backHome.addEventListener("click",showHome);
var homeLink=document.getElementById("nav-home");
homeLink.addEventListener("click",function(event){
 if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 showHome();
});
inboxButton.addEventListener("click",function(){mobileCommand(active,"inbox");});
railButton.addEventListener("click",function(){mobileCommand(active,"rail");});
toolbar.addEventListener("keydown",function(event){if(event.key==="Escape")mobileCommand(active,"close");});
window.eServerMobileBack=function(){
 if(!phone.matches)return null;
 if(menu.open)closeMenu(true);
 else if(!home.hidden)return "chooser";
 else if(active?.mobile?.inboxOpen||active?.mobile?.railOpen)mobileCommand(active,"close");
 else showHome();
 return "handled";
};
phone.addEventListener("change",function(){
 paintMobileView();
 mobileCommand(active,"sync");
});

function setLoading(on){
 if(loadingIndicator)loadingIndicator.hidden=!on;
 if(on)content.setAttribute("aria-busy","true");
 else content.removeAttribute("aria-busy");
}
function say(text){live.textContent=text;}

function currentMark(routeKey){
 var links=destinations();
 for(var i=0;i<links.length;i++){
  if(links[i].getAttribute("data-destination")===routeKey)links[i].setAttribute("aria-current","page");
  else links[i].removeAttribute("aria-current");
 }
 if(routeKey==="home")homeLink.setAttribute("aria-current","page");
 else homeLink.removeAttribute("aria-current");
 var label=MENU_KEYS.indexOf(routeKey)!==-1?"Menu — "+byKey(routeKey)[1]:"Menu";
 menuButton.setAttribute("aria-label",label);
 menuButton.setAttribute("title",label);
}

function cacheKey(route){
 return harnessRoutes[route]?"harness":route==="storage"?"storage":null;
}
function stopPending(){
 if(!pending)return;
 clearTimeout(pending.timer);
 if(pending.entry!==active&&pending.kind==="load")pending.entry.node.remove();
 if(pending.kind==="switch")pending.entry.route=null;
 pending=null;
}
function show(entry,route,source,title){
 var previous=active;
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
 frame.id="shell-frame";
 frame.classList.remove("sf-staging");
 frame.hidden=false;
 frame.inert=false;
 status.hidden=true;
 setLoading(false);
 currentMark(route);
 var label=title||(byKey(route)||[])[1]||entry.label;
 setMobileView(route,label);
 mobileCommand(entry,"sync");
 document.title=label.endsWith(" — e-server")?label:label+" — e-server";
 if(!entry.key&&scrollPositions.has(route)){
  try{frame.contentWindow.scrollTo(0,scrollPositions.get(route));}
  catch(error){/* The new document owns its scroll position. */}
 }
 if(source==="content"){
  try{
   var heading=frame.contentDocument.querySelector("h1");
   if(heading){heading.setAttribute("tabindex","-1");heading.focus();}
  }catch(error){/* The page may own its focus. */}
 }
 say(label+" opened.");
}

function fail(route,statusCode,timedOut){
 stopPending();
 setLoading(false);
 lastRoute=route;
 if(statusCode===401){
  for(var entry of resident.values())entry.node.remove();
  resident.clear();
  scrollPositions.clear();
  if(active)active.node.remove();
  active=null;
 }else if(active){active.node.hidden=true;active.node.inert=true;}
 currentMark(null);
 var key=timedOut?"timeout":statusCode===403?"403":statusCode===404?"404":statusCode===401?"signin":
  statusCode===502?"502":"network";
 var copy=COPY[key];
 statusHeading.textContent=copy[0];
 statusDetail.textContent=copy[1];
 status.hidden=false;
 retry.hidden=key==="403"||key==="404";
 retry.textContent=key==="signin"?SIGNIN_LABEL:RETRY_LABEL;
 retry.onclick=key==="signin"?openAccount:function(){
  var destination=byKey(lastRoute);
  if(destination)navigate(lastRoute,{source:"retry",fresh:true});
  else for(var surface of Object.values(ROW_SURFACES)){
   if(surface.route===lastRoute){openSurface(surface);break;}
  }
 };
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
 entry.node.contentDocument.addEventListener("click",function(event){
  if(entry!==active||event.defaultPrevented||event.button!==0||
    event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  var link=event.target.closest?.("a[href]");
  if(!link||link.getAttribute("href").startsWith("#")||link.download||(link.target&&link.target!=="_self"))return;
  var address=new URL(link.href);
  /* Home is this document's own screen, so a page's link to it never opens in the frame. */
  if(address.origin===SERVER_ORIGIN&&address.pathname==="/"){event.preventDefault();showHome();return;}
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
function loadDestination(route,label,href,source){
 setMobileView(route,label);
 var node=document.createElement("iframe");
 node.className="sf-staging";
 node.inert=true;
 node.title=label;
 node.referrerPolicy="same-origin";
 var key=cacheKey(route);
 var entry={node:node,id:++sequence,token:randomToken(),route:route,key:key,label:label,switchable:false};
 var request={kind:"load",entry:entry,route:route,source:source};
 pending=request;
 node.addEventListener("load",function(){bindMobileFrameLinks(entry);});
 node.src=frameAddress(entry,href).href;
 request.timer=setTimeout(function(){if(pending===request)fail(route,0,true);},TIMEOUT_MS);
 content.append(node);
}
function navigate(route,options){
 options=options||{};
 var destination=byKey(route);
 if(!destination)return;
 stopPending();
 var source=options.source||"chrome";
 var cached=resident.get(cacheKey(route));
 if(options.fresh&&cached){
  resident.delete(cached.key);
  if(cached!==active)cached.node.remove();
  cached=null;
 }
 if(!options.fresh&&active&&active.route===route&&status.hidden&&!active.node.hidden){
  setLoading(false);
 }else if(cached&&cached.route===route){
  show(cached,route,source);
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
  loadDestination(route,destination[1],destination[2],source);
 }
 if(options.focusTarget)options.focusTarget.focus();
}

window.addEventListener("message",function(event){
 if(event.origin!==SERVER_ORIGIN)return;
 var data=event.data;
 if(!data||typeof data!=="object")return;
 var candidates=[pending&&pending.entry,active].concat(Array.from(resident.values()));
 var entry=candidates.find(function(candidate){
  return candidate&&event.source===candidate.node.contentWindow&&
   String(data.navigationId||"")===String(candidate.id)&&data.token===candidate.token;
 });
 if(!entry)return;
 if(data.type==="shell:surface-capability"&&entry.key==="harness"){
  entry.switchable=true;
  return;
 }
 if(data.type==="shell:mobile-state"&&entry.key==="harness"){
  entry.mobile={
   title:typeof data.title==="string"?data.title.slice(0,200):"",
   inboxOpen:data.inboxOpen===true,railOpen:data.railOpen===true,railAvailable:data.railAvailable===true
  };
  if(entry===active)paintMobileView();
  return;
 }
 if(pending&&entry===pending.entry){
  var request=pending;
  var destination=data.routeKey===request.route||data.routeKey==="billing";
  var loaded=request.kind==="load"&&data.type==="shell:ready"&&destination;
  var switched=request.kind==="switch"&&data.type==="shell:surface-ready"&&
   String(data.requestId)===String(request.id)&&data.surface===harnessRoutes[request.route];
  if(loaded||switched){
   clearTimeout(request.timer);
   pending=null;
   var route=loaded?data.routeKey:request.route;
   if(route==="billing")entry.key=null;
   if(entry.key){
    var older=resident.get(entry.key);
    if(older&&older!==active&&older!==entry)older.node.remove();
    resident.set(entry.key,entry);
   }
   show(entry,route,request.source,loaded&&entry.key!=="harness"?String(data.title||""):"");
   return;
  }
  if(request.kind==="load"&&data.type==="shell:error"){
   fail(request.route,parseInt(data.status,10)||0,false);
   return;
  }
 }
 if(entry!==active)return;
 if(data.type==="shell:ready"&&phone.matches&&home.hidden&&entry.key!=="harness"&&typeof data.title==="string"){
  setMobileView(entry.route,data.title.slice(0,200)||entry.label);
 }else if(data.type==="shell:error")fail(entry.route,parseInt(data.status,10)||0,false);
 else if(data.type==="shell:navigate"&&byKey(data.destination))navigate(data.destination,{source:"content"});
 else if(data.type==="shell:open"){
  if(data.control==="account")openAccount();
  else if(data.control==="menu")openMenu();
 }
});

function openMenu(){
 if(menu.open)return;
 menu.showModal();
 menuButton.setAttribute("aria-expanded","true");
}
function closeMenu(refocus){
 menu.close();
 menuButton.setAttribute("aria-expanded","false");
 if(refocus)menuButton.focus();
}
menuButton.addEventListener("click",openMenu);
menu.querySelector(".sf-drawer-close").addEventListener("click",function(){closeMenu(true);});
menu.addEventListener("cancel",function(event){
 event.preventDefault();
 closeMenu(true);
});
menu.addEventListener("click",function(event){
 if(event.button===0&&event.target===menu&&event.clientX<menu.getBoundingClientRect().left)closeMenu(true);
});

/* ── chrome-initiated navigation ──────────────────────────────────────────────────────── */
function linkRoute(node){
 var key=node.getAttribute("data-destination")||node.getAttribute("data-home-destination");
 if(!key)return null;
 return byKey(key);
}
document.addEventListener("click",function(event){
 var link=event.target.closest?event.target.closest("a[data-destination], a[data-home-destination]"):null;
 if(!link)return;
 /* Deliberate browser behaviour is preserved: a modified click is the person's, not ours. */
 if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||
    event.altKey)return;
 var destination=linkRoute(link);
 if(!destination)return;
 event.preventDefault();
 var insideMenu=menu.contains(link);
 var returnFocus=insideMenu?menuButton:link;
 if(insideMenu)closeMenu(false);
 navigate(destination[0],{source:"chrome",focusTarget:phone.matches?backHome:returnFocus});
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
   if(!exit){say("Exit Server is unavailable right now.");return;}
   Promise.resolve().then(function(){return exit();}).catch(function(){say("Could not exit the server. Try again.");});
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
 footer.append(accountRow("Exit Server","exitServer"),accountRow("Sign out","signOut"));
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
function paintMarkName(node,label){
 var state=node.getAttribute("data-state")||"unknown";
 var known=state==="running"||state==="idle"||state==="queued";
 var text=known?label:label+" — status unavailable";
 if(node.getAttribute("aria-label")!==text){
  node.setAttribute("aria-label",text);
  node.setAttribute("title",text);
 }
}
(function watchMarks(){
 for(var i=0;i<MARKS.length;i++){
  var node=document.querySelector(".sf-bar ."+MARKS[i][0]);
  if(!node)continue;
  paintMarkName(node,MARKS[i][1]);
  new MutationObserver(function(){paintMarkName(node,MARKS[(function(){
   for(var j=0;j<MARKS.length;j++)if(document.querySelector(".sf-bar ."+MARKS[j][0])===node)return j;
   return 0;})()][1]);}).observe(node,{attributes:true,attributeFilter:["data-state"]});
 }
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
function firstDestination(){
 if(byKey(ASKED))navigate(ASKED,{source:"chrome"});
 else showHome();
}
if(document.readyState==="complete"){setTimeout(firstDestination,0);}
else{window.addEventListener("load",firstDestination,{once:true});}
})();
