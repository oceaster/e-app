// What an open page says while its server is asleep, drawn over the page so that nothing under it is
// lost (Owen, 2026-12-28: "a second window opened (this shouldn't happen ever)"). Both apps run this
// in the page they already show: (state) => Promise of what the person chose, 'wake' or 'back'.
// A page that was told its server is about to update (chrome-host.js paintNotice) says that instead, and
// comes back by itself: nobody is asked to wake a server that is only being updated.
//   'asleep' waits for them · 'waking' · 'failed' offers it again · '' clears the screen
(state=>{
 const ID='easter-asleep';let box=document.getElementById(ID);
 clearInterval(box?.easter.timer);
 if(!state){const held=box?.easter.held;box?.close();box?.remove();try{held?.ownerDocument.defaultView.focus();held?.focus({preventScroll:true});}catch{/* It went away. */}return Promise.resolve('');}
 const updating=Date.now()-Number(document.documentElement.dataset.updating||0)<15*60*1000;
 if(!box){
  // Where the cursor was, inside the page's own frames too.
  let held=document.activeElement;
  try{while(held?.contentDocument?.activeElement)held=held.contentDocument.activeElement;}catch{/* Another site's frame. */}
  const styles=getComputedStyle(document.documentElement);
  const color=(names,fallback)=>names.map(name=>styles.getPropertyValue(name).trim()).find(Boolean)||fallback;
  const make=(tag,css,parent)=>{const node=document.createElement(tag);node.style.cssText=css;parent?.append(node);return node;};
  box=make('dialog','position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:24px;border:0;box-sizing:border-box;overflow:auto;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;outline:none');
  box.id=ID;box.tabIndex=-1;box.setAttribute('aria-labelledby',ID+'-title');
  // The person's own page stays in sight under it, dimmed: it is all still there (Owen, 2026-12-28).
  const ground=color(['--ec-bg','--sf-ground','--bg'],'#0d1f28');
  box.style.background=ground; // what a browser without color-mix keeps
  box.style.background='color-mix(in srgb,'+ground+' 60%,transparent)';box.style.color=color(['--ec-ink','--sf-ink','--text'],'#eef4f2');
  const inside=make('div','box-sizing:border-box;width:min(100%,400px);padding:32px 28px;border:1px solid rgba(127,127,127,.35);border-radius:16px;box-shadow:0 18px 60px rgba(0,0,0,.35);text-align:center',box);
  inside.style.background=ground;
  const title=make('h1','font:400 32px/1.15 Georgia,serif;margin:0 0 12px',inside);title.id=ID+'-title';
  const words=make('p','margin:0 0 24px',inside);words.setAttribute('role','status');
  // Nobody can say how far a waking server is. Most take about WAKE seconds, so the bar gets most of
  // the way in that time, then only creeps: it never stands full while the person still waits.
  const track=make('div','height:6px;margin:0 auto 24px;max-width:260px;border-radius:3px;overflow:hidden;background:rgba(127,127,127,.3)',inside);
  track.setAttribute('role','progressbar');track.setAttribute('aria-label','Waking up');
  const bar=make('div','height:100%;width:0;border-radius:3px;transition:width .5s linear',track);
  bar.style.background=color(['--ec-accent-action','--sf-accent','--accent'],'#dfb563');
  const row=make('div','display:flex;flex-wrap:wrap;gap:10px;justify-content:center',inside);
  const button=(text,name)=>{const one=make('button','min-height:44px;padding:10px 18px;border:1px solid currentColor;border-radius:10px;background:transparent;color:inherit;font:inherit;font-weight:650;cursor:pointer',row);one.type='button';one.textContent=text;one.name=name;return one;};
  const wake=button('Wake it up','wake'),back=button('Back to server list','back');
  box.easter={held,track,bar,title,words,wake,back,choose:()=>{}};
  const asked=event=>{if(event.isTrusted&&!wake.disabled&&!back.contains(event.target))box.easter.choose('wake');};
  // Anywhere on the screen, and any key: somebody typing is back, wherever their hands are.
  box.addEventListener('click',asked);
  box.addEventListener('keydown',event=>{if(!['Tab','Shift','Control','Alt','Meta','Escape'].includes(event.key))asked(event);});
  box.addEventListener('cancel',event=>event.preventDefault());
  back.addEventListener('click',()=>box.easter.choose('back'));
  document.body.append(box);box.showModal();box.focus();
 }
 const {title,words,wake,back,track,bar}=box.easter,waking=state==='waking';
 title.textContent=updating&&state!=='failed'?'Updating…':waking?'Waking up…':'This e-server is asleep';
 if(updating&&state==='failed')title.textContent='Still updating';
 words.textContent={asleep:'Nobody was using it, so it went to sleep to save energy. Click or press a key to wake it. Your page is still here.',
  waking:'Sorry for the wait. It usually takes less than a minute.',failed:'It did not wake up. Try again in a moment.'}[state];
 if(updating)words.textContent=state==='failed'?'This is taking longer than usual. Try again in a moment.':
  'This e-server is getting its new version. It usually takes two or three minutes, and this page comes back by itself.';
 track.setAttribute('aria-label',updating?'Updating':'Waking up');
 track.style.display=waking?'':'none';
 if(waking){
  const WAKE=updating?120:25,from=Date.now();bar.style.width='0';
  box.easter.timer=setInterval(()=>{const t=(Date.now()-from)/1000/WAKE;bar.style.width=(t<1?85*t:85+13*(1-Math.exp(1-t)))+'%';},250);
 }
 wake.style.display=updating&&state!=='failed'?'none':'';
 wake.disabled=waking;wake.style.opacity=waking?'.5':'';wake.textContent=state==='failed'?'Try again':'Wake it up';
 if(updating&&state==='asleep')return Promise.resolve('wake');
 return new Promise(done=>{box.easter.choose=done;});
})
