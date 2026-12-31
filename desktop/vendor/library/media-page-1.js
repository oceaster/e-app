(function(){
 var KEY='easter.settings.theme',COOKIE='easter_theme',MIRROR=31536000;
 var root=document.documentElement,current='system';
 function known(value){return value==='light'||value==='dark'||value==='system';}
 /* THE SERVED ANSWER: what the server put on the root element because the request said so. */
 function served(){
  try{var value=root.getAttribute('data-theme-preference');return known(value)?value:null;}
  catch(error){return null;}
 }
 function mirrored(){
  try{var value=localStorage.getItem(KEY);return known(value)?value:null;}
  catch(error){return null;}
 }
 function mirror(value){
  if(!known(value))return;
  try{localStorage.setItem(KEY,value);}catch(error){}
  try{document.cookie=COOKIE+'='+value+'; path=/; max-age='+MIRROR+'; SameSite=Lax';}catch(error){}
 }
 /* TWO ATTRIBUTES, ONE ANSWER. `data-easter-theme` is the household theme's own contract
  (api/theme_assets/theme.css keys its light block on it, and so does every other product);
  `data-theme` is the name this host's older rules read. Both get the RESOLVED mode, never
  the word `system`: the theme has no media query of its own - the resolver decides, once,
  so a page cannot end up with a light ground and dark accents because two layers each
  resolved the OS for themselves. */
 function resolve(value){
  if(value==='light'||value==='dark')return value;
  try{return matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}
  catch(error){return 'dark';}
 }
 function set(value){
  var preference=known(value)?value:'system', mode=resolve(preference);
  var changed=preference!==current;
  current=preference;
  root.dataset.theme=mode;
  root.setAttribute('data-easter-theme',mode);
  /* What the PERSON chose, beside what it resolved to: `system` is a real answer that the two
  painting attributes can no longer carry, and a preference nobody can read back is a
  preference the panel has to guess at. */
  root.setAttribute('data-theme-preference',preference);
  root.style.colorScheme=mode;
  mirror(preference);
  // The other documents of this origin hear it from here, and only when it actually changed.
  if(changed&&typeof window.easterBroadcastTheme==='function')window.easterBroadcastTheme(preference);
  // AND THE FRAMES WE HOST ARE TOLD DIRECTLY. The chat is a document on another origin with no
  // storage or cookie event to hear (measured: it follows the account at LOAD, from the
  // host-scoped easter_theme cookie, and never again), so the host page forwards the resolved
  // mode to it. One event, one listener: infra/web-app/harness-host.js.
  try{
   document.dispatchEvent(new CustomEvent('easter:theme',{detail:{preference:preference,mode:mode}}));
  }catch(error){}
 }
 window.easterSetTheme=set;
 set(served()||mirrored()||'system');
 /* ONE INVARIANT, ENFORCED BECAUSE THERE IS A SECOND WRITER. The painting attributes MUST agree
  with the preference this document holds - what the first byte said, and what the person last
  chose - and a page that wanders away from them is the repaint Owen forbade.
  api/profile_assets/account-control.mjs is vendored byte for byte from the site
  (scripts/check_vendored_account.py), and its theme publisher (site/theme-publish.mjs) writes the
  OS resolution from ITS OWN `choice` on mount, on every account change and on every repaint -
  BEFORE that choice has caught up with a save. The difference cannot live in the owner's module,
  and the host adapter cannot undo it from inside a microtask race, so the fact is kept true here,
  by the writer that owns it. A MutationObserver callback is a microtask, so the restore lands
  before the browser paints.
  `system` USED TO BE EXEMPT, AND THAT WAS THE BUG Owen hit on 2026-11-04: "when I then select dark
  it works until I select save changes then it jumps back to system or light". With `system` as the
  saved preference a stale repaint wrote the OS resolution (light), the exemption let it stand, and
  the person's fresh `dark` was undone in the same breath. The invariant now covers all three words:
  the expected painting is what TODAY'S preference resolves to, and `system` resolves through the OS
  on every check, so a genuine OS flip still passes untouched - it writes exactly what
  resolve('system') answers. */
 try{
  new MutationObserver(function(){
   var preference=served()||current;
   if(preference!=='light'&&preference!=='dark'&&preference!=='system')return;
   var expected=resolve(preference);
   if(root.dataset.theme===expected&&root.getAttribute('data-easter-theme')===expected)return;
   set(preference);
  }).observe(root,{attributes:true,attributeFilter:['data-theme','data-easter-theme']});
 }catch(error){}
 /* EVERY OTHER PAGE OF OURS FOLLOWS, IMMEDIATELY. Owen, 2026-11-04: "if the front end theme is
  changed on any front end, all front ends should update immediately." A page that saves writes the
  mirror (above) and this document repaints; the OTHER pages and tabs of this deployment are
  listening here, so a save in settings is a repaint everywhere on the same origin, with no reload
  and no polling. `storage` fires in every other document of the origin; a BroadcastChannel carries
  the same value to documents that opened before this listener existed. Both call `set`, so the
  attributes, the mirror and the color-scheme are written by the one writer and cannot disagree. */
 var CHANNEL_NAME='easter.theme';
 try{
  var channel=('BroadcastChannel' in window)?new BroadcastChannel(CHANNEL_NAME):null;
  if(channel!==null)channel.onmessage=function(event){
   var value=event&&event.data&&event.data.preference;
   if(!known(value)||value===current)return;
   set(value);
  };
  window.easterBroadcastTheme=function(value){
   if(channel!==null){try{channel.postMessage({preference:value});}catch(error){}}
  };
 }catch(error){}
 try{
  window.addEventListener('storage',function(event){
   if(event.key!==KEY||!known(event.newValue)||event.newValue===current)return;
   set(event.newValue);
  });
 }catch(error){}
 /* `system` follows the machine live, the way the theme's own media query used to. An explicit
  choice is never overruled by the OS, which is why this reads the live preference rather than
  storage. */
 try{
  var query=matchMedia('(prefers-color-scheme: light)');
  var onChange=function(){
   if(current!=='system')return;
   var mode=resolve('system');
   root.dataset.theme=mode;root.setAttribute('data-easter-theme',mode);root.style.colorScheme=mode;
  };
  if(query.addEventListener)query.addEventListener('change',onChange);
  else if(query.addListener)query.addListener(onChange);
 }catch(error){}
})();