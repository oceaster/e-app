/* THE HOME SCREEN: one tile for each part of the e-server. The e-app's chrome and the server's own
   `/` both load this file, so there is one home on every platform. A tile is a plain link; the
   chrome takes the press itself (chrome-host.js), and a browser follows it. */
(function(){
"use strict";
var nav=document.getElementById("shell-home-apps");
if(!nav)return;
/* Key, name, address, one line, and the tile's own drawing in a 120x120 box. `h` is the part of
   the drawing painted in the accent. */
/* Google Play's edition of the Android app sells nothing and names no billing (e-server core/app_edition.py). */
var SYSTEM_LINE=/ EasterStore\/play\b/.test(navigator.userAgent)?"Status, Settings and Permissions":"Status, Settings, Permissions and Billing";
var TILES=[
 ["agents","Agents","/agent/harness","Talk to your agents",
  '<path d="M60 8 112 104H8Z"/><path d="M60 34 90 90H30Z"/><g class="h"><path d="M60 8 112 104"/><circle cx="60" cy="72" r="9"/></g><path d="M60 8V-6M112 104l12 8M8 104l-12 8"/>'],
 ["messages","Messages","/agent/harness/people","Chat with people here",
  '<path d="M50 88h38l20 16V58a16 16 0 0 0-16-16h-4"/><path class="h" d="M26 14h46a16 16 0 0 1 16 16v26a16 16 0 0 1-16 16H30L10 88V30a16 16 0 0 1 16-16Z"/><path d="M30 34h38M30 50h24"/>'],
 ["storage","File Storage","/system/file-storage","Browse your files and drives",
  '<path d="M8 34a10 10 0 0 1 10-10h24l12 12h48a10 10 0 0 1 10 10v48a10 10 0 0 1-10 10H18A10 10 0 0 1 8 94Z"/><path d="M22 24V14h70v22"/><g class="h"><path d="M60 88V56M46 69l14-14 14 14"/></g>'],
 ["media","Media","/media","Images & Videos, TV & Movies, and Music",
  '<rect x="10" y="16" width="100" height="88" rx="12"/><circle cx="36" cy="40" r="8"/><path d="m16 88 26-28 18 16 20-30 24 42"/><path class="h" d="m52 42 24 16-24 16Z"/>'],
 ["pages","Pages","/pages","Web pages your agents build for this server",
  '<rect x="8" y="14" width="104" height="92" rx="12"/><path d="M8 34h104M20 24h.1M30 24h.1M40 24h.1"/><path d="M22 92V72M38 92V60"/><g class="h"><path d="M54 92V50M70 92V64M86 92V44"/><path d="M22 58 46 46l18 8 28-18"/></g>'],
 ["marketplace","Marketplace","/marketplace","Explore workflows and addons",
  '<path d="M13 42 23 13h74l10 29v62H13Z"/><path d="M13 42h94M38 42l6-29M82 42l-6-29M60 13v29"/><g class="h"><path d="M28 66h24v24H28ZM68 66h24v24H68Z"/><path d="M80 72v12M74 78h12"/></g>'],
 ["system","System","/system",SYSTEM_LINE,
  '<path d="M14 92a52 52 0 1 1 92 0"/><path d="M28 86a36 36 0 1 1 64 0"/><path class="h" d="M28 86a36 36 0 0 1 48-50M60 70l22-24"/><circle class="h" cx="60" cy="70" r="6"/>'],
 ["security","Security","/security/monitors","Real time security dashboard",
  '<path d="M8 32V18A10 10 0 0 1 18 8h14M88 8h14a10 10 0 0 1 10 10v14M112 88v14a10 10 0 0 1-10 10H88M32 112H18a10 10 0 0 1-10-10V88"/><circle cx="60" cy="60" r="32"/><g class="h"><circle cx="60" cy="60" r="16"/><path d="M60 52a8 8 0 0 1 8 8"/></g>'],
 ["events","Events","/system/events","Agent accessible Logs, Triggers, and Alarms",
  '<path d="M26 8v104M50 24h58M50 62h40M50 98h50"/><circle cx="26" cy="24" r="8"/><circle cx="26" cy="98" r="8"/><g class="h"><circle cx="26" cy="62" r="11"/><path d="M50 62h40"/></g>']
];
TILES.forEach(function(tile){
 var link=document.createElement("a");
 link.className="home-tile";
 link.href=tile[2];
 link.dataset.homeDestination=tile[0];
 var art=document.createElement("span");
 art.className="home-tile-art";
 art.setAttribute("aria-hidden","true");
 art.innerHTML='<svg viewBox="-8 -8 136 136" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+tile[4]+'</svg>';
 var words=document.createElement("span");
 words.className="home-tile-words";
 var name=document.createElement("strong");name.textContent=tile[1];
 var line=document.createElement("span");line.textContent=tile[3];
 words.append(name,line);
 link.append(art,words);
 link.setAttribute("aria-label",tile[1]);
 nav.append(link);
});
var menu=document.querySelector("#shell-menu nav");
if(menu)TILES.forEach(function(tile){
 var link=document.createElement("a");
 link.href=tile[2];
 link.dataset.menuDestination=tile[0];
 link.textContent=tile[1];
 menu.append(link);
});
/* What this person may not open is left out (Owen, 2026-12-29), on top of the server refusing it.
   The server's own `/` names it on the page; the chrome asks (chrome-host.js refreshNavigation). */
window.easterCloseNavigation=function(closed){
 nav.dataset.closed=closed.join(" ");
 document.querySelectorAll("[data-home-destination],[data-menu-destination]").forEach(function(link){
  link.hidden=closed.includes(link.dataset.homeDestination||link.dataset.menuDestination);
 });
 var system=nav.querySelector('[data-home-destination="system"] .home-tile-words span');
 system.textContent=closed.includes("system-settings")?"Status and hardware":SYSTEM_LINE;
};
if(nav.dataset.closed)window.easterCloseNavigation(nav.dataset.closed.split(" "));
})();
