import {createZonePicker} from './zones.mjs';
import {flag,rank} from './badges.mjs';
import {card,owned} from './card.mjs';
import {createCarousel} from './carousel.mjs';

// THE SERVER RACK. Every server is one unit: its height follows its plan, its lamp its state, its drive
// bays the storage used and its light strip this week's AI. Pulled out, it shows what it is doing, its
// hours and software, and what it costs. Nothing here is decoration standing in for a number.
const SIZES={nano:[1,2],basic:[1,4],personal:[2,6],plus:[2,8],pro:[3,12],ultimate:[4,16],development:[2,8]};
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const EXTRAS=[['paidAi','Extra AI'],['paidStorage','Cloud storage'],['fullSpeed','Overclock CPU'],['alwaysOn','Always on']];

// TWO LAYOUTS (Owen, 2026-12-31): the grid of cards the app shows, first, and this rack for the detail. The browser
// remembers which one was left on.
const LAYOUT='e-server-layout';
const TAILNET='This e-server opens only on its owner’s tailnet. If nothing loads, connect this device to it.';
const ICONS={grid:'<path d="M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z"/>',
  list:'<path d="M4 4h16v4H4zM4 10h16v4H4zM4 16h16v4H4zM7 6h.01M7 12h.01M7 18h.01"/>'};
function savedLayout(){try{return localStorage.getItem(LAYOUT)==='list'?'list':'grid';}catch{return 'grid';}}

const dollars=cents=>'$'+(cents/100).toFixed(2);
const day=value=>new Date(value).toLocaleDateString(undefined,{dateStyle:'medium'});
const hour=value=>new Date(2000,0,1,value%24).toLocaleTimeString(undefined,{hour:'numeric'});
const many=(count,one,more)=>count+' '+(count===1?one:more);
const gigabytes=bytes=>(bytes/1e9).toLocaleString(undefined,{maximumFractionDigits:bytes<1e10?1:0});

/** [1,2,3,4,5] as "1 AM to 6 AM", and [23,0,1] across midnight as one stretch. */
export function hours(list){
  const set=new Set(list);
  if(set.size===24)return 'All day';
  return [...set].sort((a,b)=>a-b).filter(at=>!set.has((at+23)%24)).map(start=>{
    let end=start;while(set.has(end%24))end++;
    return hour(start)+' to '+hour(end);
  }).join(', ');
}
export const over=server=>(server.payment?.strike||0)>=2
  ||(!!server.deletion?.scheduledFor&&!server.deletion.switchesOffAt&&server.billing?.status==='none');

/** What the lamp says, in words and as a colour. `live` is the runtime answer, null when it failed. */
export function condition(server,live){
  if(server.setup)return server.setup.stage==='failed'?['fault','Could not be set up']:['busy','Setting up'];
  if(over(server))return ['fault','Switched off'];
  const [lamp,words]=live===undefined?['idle','Checking…']:live===null?['idle','Status unavailable']:{
    serving:['on','Awake'],starting:['busy','Waking up'],waking:['busy','Waking up'],
    stopping:['busy','Going to sleep'],sleeping:['asleep','Asleep'],
  }[live.derived?.status]||['idle','Not heard from yet'];
  return server.payment||server.billing?.status==='past_due'?['fault',words+', payment failed']:[lamp,words];
}
/** What is going to happen to it, or an empty string. */
export function notice(server){
  const {scheduledFor,switchesOffAt}=server.deletion||{},pay=server.payment;
  const moment=value=>day(value)+' at '+new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  if(server.development)return '';
  if(switchesOffAt)return 'Switches off on '+day(switchesOffAt)+' and is deleted a day later.';
  if(pay?.deletesAt){
    const way=owned(server)?' Update your payment method to keep it.':' Its owner can keep it by paying.',gone='deleted for good on '+moment(pay.deletesAt)+'.';
    return over(server)?'Switched off because a payment failed. Everything on it is '+gone+way
      :'A payment failed. It switches off on '+moment(pay.switchesOffAt)+' and is '+gone+way;
  }
  if(scheduledFor)return 'Switched off. Everything on it is deleted for good on '+moment(scheduledFor)+'.';
  if(server.pendingPlan?.effectiveAt){
    const {key='',name}=server.pendingPlan;
    return (name||key.charAt(0).toUpperCase()+key.slice(1)||'The new plan')+' starts on '+day(server.pendingPlan.effectiveAt)+'.';
  }
  if(server.billing?.cancelAtPeriodEnd&&server.billing.currentPeriodEnd)return 'Plan ends on '+day(server.billing.currentPeriodEnd)+'.';
  if(server.billing?.status==='past_due')return 'Payment failed. Update your payment method to keep this e-server.';
  return '';
}

/** The two marks a server wears: where it runs, and its plan as a rank. Every server we host is in the USA; the
    development server is at home. */
export function marks(el,server){
  const root=el('div',null,'marks'),place=el('span',null,'flag'),badge=el('span',null,'rank');
  place.innerHTML=flag(server.development?'home':'us');
  place.setAttribute('role','img');place.setAttribute('aria-label',server.development?'Runs at home':'Runs in the USA');
  place.title=place.getAttribute('aria-label');
  badge.innerHTML=rank(server.development?'development':server.plan?.key);
  badge.setAttribute('aria-hidden','true');
  root.append(place,badge);
  return root;
}
/** The icon of the layout a switch leads to, 'grid' or 'list'. */
export const layoutIcon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+ICONS[name]+'</svg>';

/** THE APPS SHOW THIS RACK TOO (e-app scripts/sync-servers.cjs copies it). `host` is what differs there:
    `enter(server)` the button that connects, on the front of the unit; `below(server)` more about it, or null;
    `costs: false` where nothing about money is shown; `openBill(url)` where a page cannot open one itself. */
export function createRack({el,button,request,setupBar,host={}}){
  const open=new Set(),live=new Map(),asked=new Map(),detail=new Map(),hints=new Map(),waking=new Set();
  let units=[],timer=0,rounds=0,signal=null,pick=true,summary=null,asking=null,layout=savedLayout();
  const runs=server=>!server.setup&&!over(server);
  const manages=server=>!server.setup&&!server.development&&(server.role==='owner'||server.rank==='admin');
  const path=(server,what,root='/v2/accounts/instances/')=>root+encodeURIComponent(server.id)+'/'+what;

  function clear(){clearTimeout(timer);asking?.close();units=[];open.clear();live.clear();asked.clear();detail.clear();hints.clear();waking.clear();pick=true;}
  /** Ask again for what it costs and its hours: something was changed, or the person asked. */
  function stale(){detail.clear();asked.clear();}

  // -- the front of one unit ------------------------------------------------
  function bays(server,count){
    const root=el('div',null,'bays'),{storageUsed:used,storageTotal:total}=server.usage||{};
    const share=total>0?Math.min(1,(used||0)/total):0,row=el('span',null,'bay-row');
    row.setAttribute('aria-hidden','true');
    for(let at=0;at<count;at++){
      const bay=el('i');bay.style.setProperty('--fill',Math.max(0,Math.min(1,share*count-at))*100+'%');row.append(bay);
    }
    root.append(row,el('small',total>0?gigabytes(used||0)+' of '+gigabytes(total)+' GB used':'Storage not reported'));
    return root;
  }
  function strip(server){
    const root=el('div',null,'strip'),{aiUsedNano:used,aiTotalNano:total}=server.usage||{},bar=el('i');
    const share=total>0?Math.min(1,(used||0)/total):0;
    bar.setAttribute('aria-hidden','true');bar.style.setProperty('--fill',share*100+'%');
    root.append(bar,el('small',total>0?Math.round((used||0)/total*100)+'% of this week’s AI used':'No AI use this week'));
    return root;
  }
  /** The way into a server, on its unit and on its card. */
  function openable(one){
    const {server}=one;
    one.app=button('Open in App',()=>openApp(one),'primary');
    // Kept when the list is drawn again, which happens every few seconds while a new server is set up.
    one.hint=hints.get(server.id)||el('p',null,'hint');hints.set(server.id,one.hint);
    one.hint.setAttribute('role','status');
    one.app.setAttribute('aria-label','Open '+server.displayName+' in the app');
    one.app.disabled=!server.origin||!!server.setup||over(server);
    one.web=button('Open in Browser',()=>openWeb(one));
    one.web.setAttribute('aria-label','Open '+server.displayName+' in the browser');
    browsable(one);
    return one;
  }
  /** Its owner decides who may open it in a browser, in its System > Settings, and the server says so: nobody, only
      devices on their tailnet, or anyone who may sign in to it (Owen, 2026-12-31). */
  function browsable({server,web}){
    const state=live.get(server.id),from=state?.runtime?.browsers;
    const why=!runs(server)||!server.origin?'Not available right now.':state===undefined?'Checking…'
      :!from?'Could not be checked. Refresh to try again.'
      :from==='none'?'Web browsers are not allowed on this e-server. '+(owned(server)?'You':'Its owner')+' can allow them in its System > Settings.':'';
    web.disabled=!!why||waking.has(server.id);
    web.title=why||(from==='tailnet'?TAILNET:'');
  }
  function unit(server,actions){
    const [size,count]=SIZES[server.plan?.key]||[1,4],root=el('article',null,'unit'),face=el('div',null,'face');
    const name=el('h4'),toggle=button(server.displayName,()=>slide(one,!open.has(server.id)),'pull');
    const lamp=el('span',null,'lamp'),said=el('span',null,'said'),plate=el('div',null,'plate');
    const drawer=el('div',null,'drawer'),inside=el('div',null,'inside');
    root.style.setProperty('--units',size);drawer.id='unit-'+server.id;
    toggle.setAttribute('aria-controls',drawer.id);
    lamp.setAttribute('aria-hidden','true');
    name.append(toggle);
    plate.append(name,el('p',server.badge||server.plan?.name||'No plan'),said);
    face.append(marks(el,server),lamp,plate);
    const enter=host.enter?.(server),below=host.below?.(server);
    enter?.classList.add('enter');
    if(server.setup){const bar=el('div',null,'first-start');setupBar(bar,server);face.append(bar);if(enter)face.append(enter);}
    else{
      const handle=el('span',null,'handle');handle.setAttribute('aria-hidden','true');
      face.append(bays(server,count),strip(server),...(enter?[enter]:[]),handle);
    }
    root.dataset.server=server.id;
    root.append(face);
    const warn=notice(server);
    if(warn)root.append(el('p',warn,'warn'));
    if(below)root.append(below);
    drawer.append(inside);root.append(drawer);
    const one={server,root,toggle,said,drawer,inside,actions};
    if(!enter){
      openable(one);
    }
    if(manages(server)){
      one.zone=button('Change Timezone',()=>changeZone(one));
      one.zone.setAttribute('aria-label','Change Timezone for '+server.displayName);
    }
    return one;
  }
  function slide(one,out){
    if(out){open.add(one.server.id);load(one);}else open.delete(one.server.id);
    paint(one);
  }

  // -- pulled out -----------------------------------------------------------
  function facts(title,rows){
    const root=el('section'),list=el('dl');
    root.append(el('h5',title),list);
    for(const [key,value] of rows){
      if(value==null||value==='')continue;
      const cell=el('dd');cell.append(value);
      list.append(el('dt',key),cell);
    }
    return root;
  }
  const answer=(value,read)=>value===undefined?'Loading…':value===null?'Could not be loaded':read(value);
  /** An address is one line, however long; the whole of it is in its title. */
  function oneLine(name){
    if(!name)return null;
    const root=el('span',name,'address');root.title=name;
    return root;
  }
  function now(one){
    const {server}=one,state=live.get(server.id),row=state?.runtime||{},awake=state?.derived?.status==='serving';
    return facts('Right now',[
      ['Status',condition(server,state)[1]],
      ['People connected',awake?String(row.client_connections??0):null],
      ['Agents working',awake?String(row.active_turns??0):null],
      ['Last heard from',!awake&&row.runtime_at?new Date(row.runtime_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):null],
      ['Owner',server.role==='owner'?null:server.ownerName],
      ['Address',oneLine(server.domain)],
    ]);
  }
  function upkeep(one){
    const {schedule}=detail.get(one.server.id)||{},version=live.get(one.server.id)?.runtime?.version;
    if(!manages(one.server))return facts('Software',[['e-server',version||'Not reported']]);
    if(!schedule)return facts('Hours and software',[['Hours',answer(schedule,()=>'')],['e-server',version]]);
    const work=schedule.work,zone=String(schedule.zone||'').split('/').pop().replaceAll('_',' ');
    return facts('Hours and software',[
      ['Sleeps',schedule.alwaysOn?'Never, Always on is on':hours(schedule.sleep||[])],
      ['Kept awake',work&&!schedule.alwaysOn?hours(Array.from({length:work.hours},(_,at)=>(work.start+at)%24))+', '+work.days.map(at=>DAYS[at]).join(' '):null],
      ['Timezone',zone],
      ['e-server',schedule.version||version],
      ['Update',schedule.updating?'Installing '+schedule.update:schedule.update?schedule.update+' is ready':'Up to date'],
      ['Updates itself',schedule.autoUpdate?'Yes':'No'],
    ]);
  }
  function costs(one){
    const {bill}=detail.get(one.server.id)||{};
    if(!bill)return facts('Costs',[['Bill',answer(bill,()=>'')]]);
    const next=bill.history?.upcoming,card=bill.card;
    const spent={fullSpeed:bill.processor?.nanoUsd,alwaysOn:bill.alwaysOn?.nanoUsd};
    const root=facts('Costs',[
      ['Next bill',bill.history?next?dollars(next.totalCents)+(next.dueAt?' on '+day(next.dueAt):''):'None':'Could not be loaded'],
      ['Paid with',card?.last4?card.brand.replace(/^./,first=>first.toUpperCase())+' ending '+card.last4:null],
      ...EXTRAS.map(([key,name])=>{
        const kind=bill.spending?.[key];
        if(!kind||(key==='alwaysOn'&&!kind.enabled))return [name,null];
        const limit=kind.capCents>0?'up to '+dollars(kind.capCents)+' a month':'no limit';
        return [name,!kind.enabled?'Off':spent[key]!=null?dollars(spent[key]/1e7)+' so far, '+limit:'On, '+limit];
      }),
    ]);
    const paid=(bill.history?.invoices||[]).slice(0,3);
    if(paid.length){
      const list=el('ul',null,'bills');
      for(const invoice of paid){
        const item=el('li'),words=day(invoice.at)+', '+dollars(invoice.totalCents)+(invoice.status==='paid'?'':', '+invoice.status);
        let link=null;
        try{const target=new URL(invoice.url);if(target.protocol==='https:'&&target.hostname==='invoice.stripe.com')link=target.href;}catch{}
        if(link){const anchor=el('a',words);anchor.href=link;anchor.target='_blank';anchor.rel='noopener';
          if(host.openBill)anchor.onclick=event=>{event.preventDefault();host.openBill(link);};
          item.append(anchor);}
        else item.textContent=words;
        list.append(item);
      }
      root.append(el('h6','Latest bills'),list);
    }
    return root;
  }
  function controls(one){
    // NO WAKE BUTTON (Owen, 2026-12-31: "too much potential for abuse"). Opening a server in an app wakes it.
    const root=el('div',null,'actions');
    if(one.app)root.append(one.app,one.web);
    root.append(...one.actions);
    if(one.zone){
      const {schedule}=detail.get(one.server.id)||{};
      one.zone.disabled=!schedule||schedule.alwaysOn;
      one.zone.title=schedule?.alwaysOn?'Always on is on. Turn it off in the server’s settings to change this.':'';
      root.append(one.zone);
    }
    if(one.hint)root.append(one.hint);
    return root;
  }

  /** Both apps answer this link and ask before connecting. A page is never told whether an app took it, so when the
      person is still looking at this one a moment later, it says how to get the app. */
  /** Opening one is remembered, so the homepage shows the server this person opened last. Nothing waits for it. */
  const opened=server=>{Promise.resolve(request(path(server,'').slice(0,-1),undefined,{opened:true},'PATCH')).catch(()=>{});};
  function openApp(one){
    opened(one.server);
    const link='e-server://connect?server='+encodeURIComponent(one.server.origin);
    let gone=false;const away=()=>{gone=true;};
    addEventListener('blur',away,{once:true});document.addEventListener('visibilitychange',away,{once:true});
    one.hint.textContent='Opening the app…';
    setTimeout(()=>{
      removeEventListener('blur',away);document.removeEventListener('visibilitychange',away);
      one.hint.textContent=gone?'':'Nothing opened? Get e-app from Download at the top of this page, sign in, then try again.';
    },2500);
    // Firefox on a computer would leave this page for an error when there is no app; in a frame it does not.
    if(/Firefox/.test(navigator.userAgent)&&!/Android/.test(navigator.userAgent)){
      const frame=el('iframe');frame.hidden=true;frame.src=link;document.body.append(frame);setTimeout(()=>frame.remove(),4000);
    }else location.href=link;
  }

  /** Where this browser may open it. Through the internet it needs a pass, which the accounts service gives to somebody
      on the server; without one the address shows the page every address shows (Owen, 2027-01-01). */
  async function address(server,mine){
    if(live.get(server.id)?.runtime?.browsers!=='internet'){opened(server);return server.tailnet||server.origin;}
    const {url}=await request(path(server,'browser','/v2/instances/'),mine,{});
    if(!String(url).startsWith(server.origin+'/'))throw Error();
    return url;
  }
  /** Somebody came from a server's own address (portal.mjs). It opens in this tab when it may; `tell` says why not. */
  async function arrive(name,tell){
    const mine=signal,one=units.find(({server})=>{try{return new URL(server.origin).hostname.split('.')[0]===name;}catch{return false;}});
    for(const until=Date.now()+15000;one&&!live.has(one.server.id)&&Date.now()<until&&!mine.aborted;)await new Promise(done=>setTimeout(done,200));
    if(mine.aborted)return;
    if(!one||!one.web||one.web.disabled){tell(one?'“'+one.server.displayName+'” cannot be opened here. '+(one.web?.title||''):'None of your servers can be opened at that address.');return;}
    tell('Opening “'+one.server.displayName+'”…');openWeb(shown(one),true);
  }
  /** Awake, it opens in a new tab. Asleep, it is woken first, as in the apps, and then opens in this one: by then a
      browser no longer allows a new tab. */
  async function openWeb(one,here=false){
    const {server,hint}=one,mine=signal,state=live.get(server.id),said=state?.runtime?.browsers==='tailnet'?TAILNET:'';
    if(state?.derived?.status==='serving'){
      hint.textContent=said;
      if(state.runtime.browsers!=='internet'&&!here){opened(server);window.open(server.tailnet||server.origin,'_blank','noopener');return;}
      // The tab is opened while the press still counts, and learns its address a moment later.
      const tab=here?null:window.open('','_blank');if(tab)tab.opener=null;
      try{const to=await address(server,mine);if(mine.aborted){tab?.close();return;}if(tab)tab.location.replace(to);else location.assign(to);}
      catch(failure){tab?.close();if(!mine.aborted)hint.textContent=failure.status===409?'Web browsers are not allowed on this e-server.':'It did not open. Try again in a moment.';}
      return;
    }
    const tell=words=>{if(!mine.aborted)hint.textContent=words;};
    waking.add(server.id);browsable(one);tell('Waking it up. It opens here when it is ready, usually in under a minute.');
    try{
      for(const until=Date.now()+3e5;;){
        let answer;
        // 409: not one of ours to start, so there is nothing to wait for.
        try{answer=await request(path(server,'wake','/v2/instances/'),mine,{});}
        catch(failure){if(failure.status!==409)throw failure;answer={state:'ready'};}
        if(mine.aborted)return;
        if(answer.state==='ready')break;
        if(Date.now()>until)throw Error();
        await new Promise(done=>setTimeout(done,3000));
        if(mine.aborted)return;
      }
      const to=await address(server,mine);if(mine.aborted)return;tell(said);location.assign(to);
    }catch{tell('It did not wake up. Try again in a moment.');}
    finally{waking.delete(server.id);browsable(shown(one));}
  }

  /** The time zone its sleep and work hours are kept in. The hours themselves stay as they read. */
  function changeZone(one){
    const {server}=one,mine=signal,held=detail.get(server.id),was=held.schedule.zone;
    const box=el('dialog',null,'zone'),title=el('h2','Change Timezone'),form=el('form'),{label,choice,clock}=createZonePicker({el,value:was});
    const problem=el('p',null,'problem'),row=el('div',null,'actions'),save=el('button','Save','primary'),cancel=button('Cancel',()=>box.close());
    title.id='zone-title';box.setAttribute('aria-labelledby',title.id);problem.setAttribute('role','alert');
    const draw=()=>{save.disabled=choice.value===was;};
    choice.onchange=()=>{problem.textContent='';draw();};draw();
    label.append(choice);row.append(cancel,save);form.append(label,clock,problem,row);
    box.append(title,el('p','“'+server.displayName+'” keeps its sleep and work hours in this timezone. The hours stay the same, at the new local time.'),form);
    form.onsubmit=async event=>{
      event.preventDefault();
      const zone=choice.value;
      choice.disabled=save.disabled=true;save.textContent='Saving…';problem.textContent='';
      try{
        const saved=await request(path(server,'schedule'),mine,{zone},'PUT');
        if(mine.aborted)return;
        (detail.get(server.id)||held).schedule=saved;paint(one);box.close();
      }catch(failure){
        if(mine.aborted)return;
        choice.disabled=false;save.textContent='Save';draw();
        problem.textContent={401:'Your session expired. Sign in again.',403:'Only the owner and admins of this e-server can change this.',
          422:'This could not be saved. If Always on was just turned on, turn it off first.',429:'Too many tries. Wait a few minutes, then try again.'}[failure.status]
          ||'Could not be saved. Try again.';
      }
    };
    box.onclose=()=>{box.remove();asking=null;shown(one).zone?.focus();};
    asking=box;
    shown(one).root.closest('.rack').parentElement.append(box);box.showModal();choice.focus();
  }

  // The list is drawn again while a new server is set up, so an answer goes to the unit shown now.
  const shown=one=>units.find(each=>each.server.id===one.server.id)||one;
  function paint(asked){
    const one=shown(asked);
    const {server,root,toggle,said,drawer,inside}=one,out=open.has(server.id)&&!server.setup;
    const [lamp,words]=condition(server,live.get(server.id));
    root.dataset.lamp=lamp;
    if(one.web)browsable(one);
    if(!drawer){if(said)said.textContent=words;return;} // a card
    said.textContent=words;
    toggle.disabled=!!server.setup;
    toggle.setAttribute('aria-expanded',String(out));
    root.dataset.out=String(out);drawer.inert=!out;
    if(!out)return;
    // The person may be on one of these controls: they keep their place when the numbers change.
    const held=[...inside.querySelectorAll('button,a')].indexOf(document.activeElement);
    const parts=[now(one),upkeep(one)];
    if(manages(server)&&host.costs!==false)parts.push(costs(one));
    const grid=el('div',null,'readings'),row=controls(one);
    grid.append(...parts);inside.replaceChildren(grid);
    if(row.childElementCount)inside.append(row);
    if(held>=0)[...inside.querySelectorAll('button,a')][held]?.focus({preventScroll:true});
  }
  function count(){
    if(!units.length){if(summary)summary.textContent='';return;}
    const lamps=units.map(one=>one.root.dataset.lamp),say=(lamp,words)=>{const found=lamps.filter(each=>each===lamp).length;return found?found+' '+words:null;};
    if(summary)summary.textContent=[many(units.length,'server','servers'),say('on','awake'),say('asleep','asleep'),say('busy','starting'),say('fault','needing attention')].filter(Boolean).join(', ');
  }

  // -- asking ---------------------------------------------------------------
  async function load(one){
    const {server}=one,mine=signal;
    if(!manages(server)||detail.has(server.id))return;
    const held={};detail.set(server.id,held);
    await Promise.all([...(host.costs===false?[]:[['bill','billing']]),['schedule','schedule']].map(async([key,what])=>{
      try{held[key]=await request(path(server,what),mine);}
      catch{held[key]=null;}
      if(!mine.aborted&&detail.get(server.id)===held)paint(one);
    }));
    if(mine.aborted&&detail.get(server.id)===held)detail.delete(server.id);
  }
  async function look(one){
    const mine=signal,{id}=one.server;
    let found=null;
    try{found=await request(path(one.server,'runtime','/v2/instances/'),mine);}catch{}
    if(mine.aborted)return;
    live.set(id,found);
  }
  /** Every server's state, again and again while the page is in front of somebody. The service allows a
      session 120 of these in ten minutes, so a long rack is asked less often. */
  async function round(){
    clearTimeout(timer);
    const mine=signal,turn=++rounds,running=units.filter(one=>runs(one.server)),gap=Math.max(30,running.length*6)*1000;
    if(!document.hidden){
      // Drawn again every few seconds while a new server is set up: what was just asked is not asked again.
      const due=running.filter(one=>Date.now()-(asked.get(one.server.id)||0)>gap-1000);
      for(const one of due)asked.set(one.server.id,Date.now());
      await Promise.all(due.map(async one=>{await look(one);if(!mine.aborted)paint(one);}));
      if(mine.aborted)return;
      count();
      if(turn!==rounds)return;
    }
    timer=setTimeout(round,gap);
  }

  // The website's own page (`show`). Its row of cards is kept between two drawings, so it stays where it was swiped to.
  let shelf=null;
  function row(){
    if(shelf)return shelf;
    const list=el('ul',null,'server-list'),bar=el('div',null,'carousel-bar'),said=el('p',null,'carousel-said'),root=el('div');
    const arrow=(label,path)=>{const one=button('',()=>{});one.setAttribute('aria-label',label);one.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';return one;};
    const dots=el('span');dots.setAttribute('aria-hidden','true');list.setAttribute('aria-label','My Servers');said.setAttribute('role','status');bar.hidden=true;
    bar.append(arrow('Previous server','m15 5-7 7 7 7'),dots,arrow('Next server','m9 5 7 7-7 7'));root.append(list,bar,said);
    return shelf={root,list,carousel:createCarousel({list,bar,said})};
  }
  function cardOf(server,actions){
    if(server.role==='pending')return card({el,marks,server,actions:actions(server)});
    const one=openable({server,actions:actions(server)});
    one.app.className='';
    one.app.textContent=server.setup?(server.setup.stage==='failed'?'Not available':'Setting up…'):over(server)?'Switched off':!server.origin?'Address unavailable':'Open in App';
    if(one.app.disabled)one.app.removeAttribute('aria-label');
    one.root=card({el,marks,server,actions:one.actions,connect:one.app,web:one.web,hint:one.hint,more:info=>{
      if(server.setup)setupBar(info,server);
      const words=notice(server);
      if(words){const line=el('p',words,'server-billing');if(server.payment||server.deletion?.scheduledFor)line.dataset.going='';info.append(line);}
    }});
    units.push(one);
    return one.root;
  }
  /** The servers, as cards or as the rack. `actions` gives one server's own buttons. */
  function show(all,mine,actions,refresh){
    signal=mine;clearTimeout(timer);
    const servers=all.filter(server=>server.role!=='pending'),invited=all.filter(server=>server.role==='pending');
    const grid=layout==='grid',root=el('div'),head=el('div',null,'servers-intro'),words=el('div'),line=el('div',null,'servers-line');
    const again=button('',refresh,'refresh');
    again.title='Refresh';again.setAttribute('aria-label','Refresh');
    again.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/></svg>';
    const other=grid?'list':'grid',swap=button('',()=>{
      layout=other;try{localStorage.setItem(LAYOUT,layout);}catch{/* Only for this visit. */}
      root.replaceWith(show(all,mine,actions,refresh));document.querySelector('#server-account .layout').focus({preventScroll:true});
    },'layout'),tools=el('div',null,'servers-tools');
    swap.title=grid?'Show as a list':'Show as a grid';swap.setAttribute('aria-label',swap.title);
    swap.innerHTML=layoutIcon(other);swap.disabled=!servers.length;
    tools.append(swap,again);
    summary=el('p');line.append(summary);
    words.append(el('h1','My Servers'),line);head.append(words,tools);root.append(head);
    units=[];
    if(!all.length){
      const none=el('div',null,'servers-none'),said=el('p'),buy=el('a','Buy one');buy.href='#buy';
      said.append(buy,', or ask an owner or admin to invite you. Invitations appear here.');
      none.append(el('h2','You don’t have an e-server yet'),said);root.append(none);
    }else if(grid){
      const {root:place,carousel}=row();
      root.append(place);carousel.show(all.map(server=>cardOf(server,actions)));
    }else{
      if(invited.length){const list=el('ul',null,'server-list');list.append(...invited.map(server=>cardOf(server,actions)));root.append(list);}
      if(servers.length)root.append(rackOf(servers,actions));
    }
    begin(grid);
    return root;
  }
  /** The rack itself. Its last place is for one more, where servers are for sale. */
  function rackOf(servers,actions){
    const root=el('div',null,'rack');
    fill(root,servers,actions);
    if(host.costs!==false){
      const slot=host.buy?button('',host.buy,'slot'):el('a',null,'slot');if(!host.buy)slot.href='#buy';
      slot.append(el('strong','Empty slot'),el('span','Add a server'));root.append(slot);
    }
    root.append(el('div',null,'bare'));
    return root;
  }
  function fill(root,servers,actions){
    const groups=[['owner','Yours'],['member','Shared with you']].map(([role,title])=>[title,servers.filter(server=>server.role===role)]).filter(([,rows])=>rows.length);
    for(const [title,rows] of groups){
      if(groups.length>1)root.append(el('h3',title));
      for(const server of rows){const one=unit(server,actions(server));units.push(one);root.append(one.root);}
    }
  }
  function begin(grid){
    // One server on its own is what the person came to see.
    if(pick&&units.length===1&&!units[0].server.setup)open.add(units[0].server.id);
    if(units.length)pick=false;
    for(const one of units){if(!grid&&open.has(one.server.id))load(one);paint(one);}
    count();
    round();
  }
  /** Only the units in their frame, for an app whose own page has the heading and the layout switch. `words` is
      where the page says how many there are and what they are doing. */
  function frame(servers,mine,actions,words){
    signal=mine;clearTimeout(timer);units=[];summary=words;
    const root=rackOf(servers,actions);begin(false);
    return root;
  }
  /** Only that sentence, for an app that is showing its own cards. */
  function tally(servers,mine,words){
    signal=mine;clearTimeout(timer);summary=words;
    units=servers.map(server=>({server,root:el('i')}));begin(true);
  }
  /** One server by itself, for the website's homepage: the buttons that open it, and what it is doing. */
  function single(server,mine){
    signal=mine;clearTimeout(timer);hints.delete(server.id);
    const one=openable({server,root:el('p',null,'home-server-state'),said:el('span')});
    units=[one];begin(true);
    return one;
  }
  /** Stop asking: the rack is not on screen. What was open stays open. */
  function rest(){clearTimeout(timer);rounds++;units=[];summary=null;}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signal&&!signal.aborted&&units.length)round();});
  return {show,single,frame,tally,rest,clear,stale,arrive};
}
