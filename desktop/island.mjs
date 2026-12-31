// THE ISLAND ON THE APP'S OWN PAGES (Owen, 2026-12-31): what plays in Media, and what is being waited
// for, wherever somebody goes in the app. It looks and works as in an e-server's window (chrome-host.js
// paintMusic): the same markup and the same sheet, island.css.
const clock=seconds=>{const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60);return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(seconds%60).padStart(2,'0');};
export function createIsland({root,bar,view}){
 const get=name=>root.querySelector(name),pill=get('#shell-music'),player=get('#shell-music-player'),loading=get('#shell-loading');
 const open=get('.sf-music-open'),toggle=get('.sf-music-toggle'),menu=get('.sf-player-menu'),list=get('.sf-player-menu-list'),seek=get('.sf-player-seek');
 const narrow=matchMedia('(max-width: 899px), (max-height: 500px)');
 let now=null,page=null,send=()=>{},told='';
 const more=on=>{list.hidden=!on;menu.setAttribute('aria-expanded',String(on));if(on)list.querySelector('button').focus();};
 const grow=on=>{if(!on&&!list.hidden)more(false);player.hidden=!on;open.setAttribute('aria-expanded',String(on));pill.toggleAttribute('data-open',on);paint();};
 const picture=(img,src)=>{if(img.dataset.src!==src){img.dataset.src=src;img.hidden=!src;if(src)img.src=src;else img.removeAttribute('src');}img.onerror=()=>{img.hidden=true;};};
 /** Between the wordmark and the buttons: as near the middle of the window as they allow. */
 function seat(){
  const from=bar.querySelector('.wordmark').getBoundingClientRect().right+12,to=bar.querySelector('.site-header-tools').getBoundingClientRect().left-12;
  const room=Math.max(0,Math.min(420,to-from)),middle=Math.max(from+room/2,Math.min(innerWidth/2,to-room/2));
  root.style.setProperty('--island-bar',Math.round(bar.getBoundingClientRect().height)+'px');
  root.style.setProperty('--island-room',Math.round(room)+'px');root.style.setProperty('--island-at',Math.round(middle)+'px');
 }
 function paint(){
  const away=page==='media'&&now?.expanded;
  pill.hidden=!now||away;
  if(pill.hidden&&!player.hidden){grow(false);return;}
  document.body.classList.toggle('has-island',!pill.hidden||narrow.matches&&!loading.hidden);seat();
  if(pill.hidden)return;
  const about=now.about||{},title=about.title||now.title,by=open.querySelector('.sf-music-by'),kind=now.video?'video':'music';
  pill.toggleAttribute('data-paused',now.paused);
  open.setAttribute('aria-label',now.video?'Open video player':'Open Music player');open.title=title;
  toggle.setAttribute('aria-label',(now.paused?'Play ':'Pause ')+kind);toggle.title=(now.paused?'Play ':'Pause ')+kind;
  open.querySelector('span').textContent=title;by.textContent=about.title&&about.artist||'';by.hidden=!by.textContent;
  picture(open.querySelector('.sf-music-art'),about.art||'');
  open.querySelector('.sf-music-time').textContent=clock(now.elapsed)+(now.duration!==null?' / '+clock(now.duration):'');
  if(player.hidden)return;
  player.setAttribute('aria-label',now.video?'Video player':'Music player');player.toggleAttribute('data-paused',now.paused);
  player.querySelector('strong').textContent=title;get('.sf-player-by').textContent=[about.artist,about.album].filter(Boolean).join(' · ');
  picture(get('.sf-player-art'),about.art||'');
  get('.sf-player-toggle').setAttribute('aria-label',now.paused?'Play':'Pause');
  seek.disabled=now.duration===null;seek.max=String(now.duration||0);
  if(!seek.dataset.held){seek.value=String(Math.min(now.elapsed,now.duration||0));get('.sf-player-at').textContent=clock(now.elapsed);}
  seek.setAttribute('aria-valuetext',clock(now.elapsed)+(now.duration!==null?' of '+clock(now.duration):''));
  get('.sf-player-length').textContent=now.duration!==null?clock(now.duration):'';
  get('.sf-player-rates').hidden=Boolean(now.video);
  for(const one of player.querySelectorAll('[data-rate]')){one.disabled=!now.rateable;one.setAttribute('aria-pressed',String(now.rating===one.dataset.rate));}
 }
 /** The system's media controls read this window, not the page inside it. */
 function system(){
  const session=navigator.mediaSession,about=now?.about,key=about?JSON.stringify(about):'';
  if(!session||typeof MediaMetadata!=='function'||key===told)return;
  told=key;session.metadata=about?new MediaMetadata({title:about.title||now.title,artist:about.artist||'',album:about.album||''}):null;
 }
 if(navigator.mediaSession)for(const [action,control] of [['play','play'],['pause','pause'],['nexttrack','next'],['previoustrack','previous']])try{navigator.mediaSession.setActionHandler(action,()=>{if(now)send(control);});}catch{/* Not offered here. */}
 const press=(name,run)=>get(name).addEventListener('click',run);
 press('.sf-music-toggle',()=>send('toggle'));press('.sf-music-open',()=>grow(player.hidden));
 for(const control of ['toggle','previous','next'])press('.sf-player-'+control,()=>send(control));
 press('.sf-player-page',()=>{grow(false);view('media');send('open');});
 press('.sf-player-menu',()=>more(list.hidden));
 press('.sf-player-share',()=>{grow(false);view('media');send('share');});press('.sf-player-exit',()=>{grow(false);send('exit');});
 for(const one of player.querySelectorAll('[data-rate]'))one.addEventListener('click',()=>send('rate',one.dataset.rate));
 seek.addEventListener('input',()=>{seek.dataset.held='1';get('.sf-player-at').textContent=clock(Number(seek.value));});
 seek.addEventListener('change',()=>{delete seek.dataset.held;send('seek',Number(seek.value));});
 player.addEventListener('pointerdown',event=>{if(!list.hidden&&!event.target.closest('.sf-player-more'))more(false);});
 document.addEventListener('keydown',event=>{if(event.key!=='Escape'||player.hidden)return;if(!list.hidden){more(false);menu.focus();}else{grow(false);open.focus();}});
 const elsewhere=()=>{if(!narrow.matches&&!player.hidden)grow(false);};
 document.addEventListener('pointerdown',event=>{if(!event.target.closest('#island'))elsewhere();});window.addEventListener('blur',elsewhere);
 new ResizeObserver(seat).observe(bar);new ResizeObserver(seat).observe(bar.querySelector('.site-header-tools'));narrow.addEventListener('change',paint);
 return {
  /** What plays, as Media tells it (media.mjs syncMusicPlayer), or null. */
  music(value){const good=n=>Number.isFinite(n)&&n>=0;now=value&&typeof value.title==='string'&&good(value.elapsed)?{...value,duration:good(value.duration)?value.duration:null}:null;paint();system();},
  wait(words){get('#shell-loading-label').textContent=words||'';loading.hidden=!words;paint();},
  page(value){if(value!==page){page=value;paint();}},
  on(run){send=run;},
  /** Back puts the opened player away first. False: it was not open. */
  back(){if(player.hidden)return false;grow(false);return true;},
 };
}
