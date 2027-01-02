/** THE SHOP: plans as products in a web store, each with its own advert for a picture (Owen, 2026-12-31). Buying one
    carries it to the checkout, where the server is named and paid for. The service owns names, prices and sizes; this
    file owns only the adverts. A plan with no advert here still gets a card, from what the service says about it. */

import {REGIONS,flag as drawFlag} from './badges.mjs';

// Flat scenes, 320 by 150, drawn on each card's own colour.
export const ART={
  nano:'<circle cx="238" cy="60" r="34" fill="#fff3c9"/><path d="M0 128q80-26 160-8t160-10v40H0z" fill="#d9941f"/><path d="M34 118q44 10 78-18t70-34" fill="none" stroke="#3a2a08" stroke-width="2.5" stroke-dasharray="3 8" stroke-linecap="round"/><path d="m176 76 78-44-26 74-22-22z" fill="#fff"/><path d="m206 84 48-52-60 47-2 25z" fill="#dfe5ee"/><path d="m206 84-14 20 4-26z" fill="#a9b4c4"/>',
  basic:'<rect x="70" y="10" width="180" height="92" rx="5" fill="#2b0d14"/><rect x="76" y="16" width="168" height="80" rx="2" fill="#ffe3b0"/><path d="M76 78q44-30 84-8t84-14v40H76z" fill="#e58a4e"/><circle cx="204" cy="42" r="12" fill="#fff8e6"/><path d="M26 150v-26q0-14 14-14h240q14 0 14 14v26z" fill="#6e1526"/><g fill="#2b0d14"><circle cx="104" cy="106" r="17"/><path d="M76 150q0-28 28-28t28 28z"/><circle cx="158" cy="116" r="12"/><path d="M138 150q0-22 20-22t20 22z"/><circle cx="212" cy="104" r="18"/><path d="M182 150q0-30 30-30t30 30z"/></g>',
  personal:'<rect x="188" y="16" width="92" height="78" rx="3" fill="#bfe6d6"/><path d="M188 76q26-22 48-6t44-10v34h-92z" fill="#6fb59c"/><path d="M234 16v78M188 54h92" stroke="#123c33" stroke-width="4"/><path d="M0 122h320v28H0z" fill="#123c33"/><rect x="82" y="64" width="84" height="54" rx="4" fill="#0c2a24"/><rect x="87" y="69" width="74" height="44" rx="2" fill="#f4efe0"/><path d="M95 80h36M95 90h50M95 100h26" stroke="#2f7d69" stroke-width="4" stroke-linecap="round"/><path d="M70 122h108l-8-6H78z" fill="#dfe9e4"/><path d="M40 122V72l22-26" fill="none" stroke="#f3c867" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="m50 40 24 20 8-20-18-14z" fill="#f3c867"/><path d="M28 122h26" stroke="#f3c867" stroke-width="6" stroke-linecap="round"/><path d="M204 104h24v12q0 6-6 6h-12q-6 0-6-6z" fill="#fff"/><path d="M228 107q10 0 8 6t-8 4" fill="none" stroke="#fff" stroke-width="3"/>',
  plus:'<g><rect x="42" y="38" width="96" height="76" rx="4" fill="#fff" transform="rotate(-10 90 76)"/><path d="m47 54 78-14 8 46-78 14z" fill="#8fd0e8"/><path d="m52 84 22-20 18 14 14-16 25 21 1 6-78 14z" fill="#2d8a7c"/></g><g><rect x="112" y="24" width="100" height="80" rx="4" fill="#fff" transform="rotate(5 162 64)"/><path d="m122 28 86 8-4 50-87-8z" fill="#ffb25e"/><circle cx="174" cy="56" r="13" fill="#fff0c2"/><path d="m119 66 40 4 18-8 28 10-1 14-87-8z" fill="#c74f6e"/></g><g><rect x="196" y="62" width="92" height="62" rx="9" fill="#170f38"/><path d="M222 62l7-11h26l7 11z" fill="#170f38"/><circle cx="242" cy="93" r="23" fill="#e9e3ff"/><circle cx="242" cy="93" r="15" fill="#39278a"/><circle cx="237" cy="88" r="5" fill="#fff"/><rect x="268" y="70" width="12" height="7" rx="2" fill="#ffb25e"/></g>',
  pro:'<path d="M0 126h320v24H0z" fill="#0e3258"/><rect x="58" y="50" width="204" height="78" fill="#f3efe4"/><rect x="72" y="76" width="106" height="40" rx="2" fill="#ffd98a"/><rect x="196" y="72" width="44" height="56" rx="2" fill="#0e3258"/><circle cx="232" cy="101" r="3" fill="#ffd98a"/><path d="M48 24h224l10 32H38z" fill="#fff"/><path d="M80 24h32l-4 32H72zM144 24h32v32h-32zM208 24h32l8 32h-36z" fill="#e2574c"/><path d="M38 56h34a17 13 0 0 1-34 0zM108 56h36a18 13 0 0 1-36 0zM176 56h36a18 13 0 0 1-36 0zM248 56h34a17 13 0 0 1-34 0z" fill="#fff"/><path d="M72 56h36a18 13 0 0 1-36 0zM144 56h32a16 13 0 0 1-32 0zM212 56h36a18 13 0 0 1-36 0z" fill="#e2574c"/><g fill="#0e3258"><circle cx="100" cy="92" r="8"/><path d="M86 116q0-14 14-14t14 14z"/><circle cx="126" cy="88" r="8"/><path d="M112 116q0-18 14-18t14 18z"/><circle cx="152" cy="92" r="8"/><path d="M138 116q0-14 14-14t14 14z"/></g>',
  ultimate:'<g fill="#fff"><circle cx="38" cy="30" r="1.8"/><circle cx="86" cy="64" r="1.4"/><circle cx="116" cy="22" r="2"/><circle cx="288" cy="34" r="2"/><circle cx="260" cy="86" r="1.4"/><circle cx="52" cy="98" r="1.6"/></g><circle cx="66" cy="46" r="17" fill="#d9ccff"/><path d="M0 150q30-26 66-16 22-22 54-6 24-14 46 0 30-18 58 2 40-18 96 20z" fill="#38406e"/><path d="M182 104q-10 22-2 46 6-10 10-4 4-14 10-4 8-14 4-38z" fill="#ffb347"/><path d="M186 104q-4 14 1 28 6-8 9-28z" fill="#fff1c4"/><path d="M168 82q-14 6-14 28l20-8zM212 82q14 6 14 28l-20-8z" fill="#e2574c"/><path d="M190 8q26 26 22 74l-10 24h-24l-10-24q-4-48 22-74z" fill="#f4f2ff"/><path d="M190 8q14 14 19 34h-38q5-20 19-34z" fill="#e2574c"/><circle cx="190" cy="62" r="10" fill="#38406e"/><circle cx="190" cy="62" r="6" fill="#8fd0e8"/>',
};
export const ADVERTS={
  nano:['For the curious','Start small. Try everything.','Students, tinkerers and first-timers get a private server to experiment on, AI agents included.'],
  basic:['For the family','Movie night lives here.','One home for the family’s films and music, and one private group chat that is only yours.'],
  personal:['For the one who runs everything','Hand something over.','Give agents the research, the planning and the paperwork, and keep an eye on home while they work.'],
  plus:['For creators','Room to make things.','Photos, video and web projects side by side, with space for all the work in progress.'],
  pro:['For small businesses','Bring the whole team.','Team chat, your own internal tools and AI agents in one workspace. Nobody is counted per seat.'],
  ultimate:['For heavy work','Flat out, all day.','Big builds, big data and busy teams. The processor always runs at full speed, and that is included.'],
};

export function createShop({el,button,price}){
  // A price tag in whole dollars: $24.99 reads $25, on the cards and in our checkout. Stripe says
  // the exact price before anybody pays (Owen, 2027-01-01).
  const tag=plan=>price({...plan,monthlyPence:plan.monthlyPence+(plan.monthlyPence%100===99?1:0)}).replace(/\.00$/,'');
  const said=plan=>ADVERTS[plan.key]||['e-server',plan.name,''];
  // The service's own numbers, in an advert's few words. The disk is the server's own: Media is kept elsewhere and
  // has no size, so "storage" here would read as its limit. Anything not in the known shape is shown as it came.
  function sizes(plan){
    const found=plan.description.match(/^(.+?), (\d+) GB storage\.(?: (\$[\d.]+) of hosted AI each month)?/);
    if(!found)return [plan.description];
    const [,machine,disk,ai]=found;
    return [machine+', '+(disk>=1000?disk/1000+' TB':disk+' GB')+' disk',...(ai?[ai+' of AI free every month']:[])];
  }
  /** The front sells it. */
  function front(plan){
    const [who,headline,text]=said(plan),face=el('div',null,'side front'),poster=el('div',null,'poster'),art=el('div',null,'art');
    art.setAttribute('aria-hidden','true');
    art.innerHTML='<svg viewBox="0 0 320 150" preserveAspectRatio="xMidYMax meet">'+(ART[plan.key]||'')+'</svg>';
    const ad=el('div',null,'ad'),info=el('div',null,'info'),head=el('div',null,'head'),cost=el('p',null,'cost'),facts=el('ul',null,'facts');
    ad.append(el('p',who,'who'),el('p',headline,'headline'));poster.append(ad,art);
    cost.append(el('strong',tag(plan)),' a month');
    head.append(el('h2',plan.name),cost);
    for(const line of sizes(plan))facts.append(el('li',line));
    info.append(head,el('p',text),facts);
    face.append(poster,info);
    return face;
  }
  /** The back says what is really in it. The service owns every word and number. */
  function back(plan,style='side back'){
    const face=el('div',null,style),band=el('div',null,'band'),cost=el('p',null,'cost'),label=el('div',null,'label');
    const part=(title,rows)=>{
      const list=el('dl'),block=el('section');
      for(const {name,amount} of rows){const row=el('div');row.append(el('dt',name),el('dd',amount));list.append(row);}
      block.append(el('h3',title),list);label.append(block);
    };
    cost.append(el('strong',tag(plan)),' a month');band.append(el('h2',plan.name),cost);
    part('In the price',plan.ingredients.inside);
    part('Only if you use it',plan.ingredients.extra);
    face.append(band,label);
    return face;
  }
  /** ONE SERVER'S PLAN, while plans cannot be changed (Owen, 2027-01-02): why not, and what the plan it has contains.
      `next` is said when a change was booked before. */
  function current(plan,why,next){
    const root=el('div',null,'current-plan'),warning=el('p',why,'caution');
    warning.setAttribute('role','alert');
    root.append(warning);
    if(next)root.append(el('p',next));
    if(plan?.ingredients){const sheet=back(plan,'plan-sheet');sheet.dataset.plan=plan.key;root.append(sheet);}
    return root;
  }
  /** One card. In the store a mouse over it turns it; a press on it, or its button, turns it and leaves it turned. */
  function fill(plan,take){
    const slot=el('div',null,'stand'),card=el('div',null,'card'),faces=[front(plan)];
    slot.dataset.plan=card.dataset.plan=plan.key;
    if(plan.ingredients)faces.push(back(plan));
    let turned=false,timer;
    function turn(to,follow){
      clearTimeout(timer);
      if(faces.length<2||turned===to)return;
      turned=to;slot.toggleAttribute('data-turned',to);
      faces[0].inert=to;faces[1].inert=!to;
      if(follow)faces[+to].querySelector('.turn').focus({preventScroll:true});
    }
    faces.forEach((face,index)=>{
      const actions=el('div',null,'card-actions');
      if(faces.length>1)actions.append(button(index?'Turn over':'What’s inside',event=>{event.stopPropagation();turn(!index,true);},'turn'));
      if(take){
        const go=button('Buy now',event=>{event.stopPropagation();take(plan,slot);},'take');
        go.setAttribute('aria-label','Buy now: '+plan.name+', '+tag(plan)+' a month');actions.append(go);
      }
      face.append(actions);card.append(face);
    });
    if(faces.length>1){
      faces[1].inert=true;
      if(take){
        // A short wait, so a mouse only passing over the page does not set them all turning.
        slot.onpointerenter=event=>{if(event.pointerType==='mouse')timer=setTimeout(()=>turn(true),160);};
        slot.onpointerleave=event=>{if(event.pointerType==='mouse'){clearTimeout(timer);if(!slot.contains(document.activeElement)||!document.activeElement.matches(':focus-visible'))turn(false);}};
      }
      card.onclick=()=>turn(!turned);
    }
    slot.append(card);
    return slot;
  }

  /** Off until servers can run anywhere but the USA (Owen, 2026-12-31). Turning it on is dropping `disabled`
      and sending the choice with the order. */
  // A built-in select cannot draw a flag beside each choice, so this is a button and a list of our own.
  function region(){
    const root=el('div',null,'region'),name=el('span','My Region:'),box=el('div'),open=el('button'),list=el('ul');
    const row=(key,words)=>{const flag=el('span',null,'flag');flag.innerHTML=drawFlag(key);flag.setAttribute('aria-hidden','true');return [flag,el('span',words)];};
    name.id='region-name';open.id='region-choice';open.type='button';
    open.setAttribute('aria-haspopup','listbox');open.setAttribute('aria-labelledby','region-name region-choice');
    list.setAttribute('role','listbox');list.setAttribute('aria-labelledby','region-name');list.hidden=true;
    const show=(on,refocus)=>{
      list.hidden=!on;open.setAttribute('aria-expanded',on);
      if(on)(list.querySelector('[aria-selected=true]')).focus();else if(refocus)open.focus();
    };
    const choose=item=>{
      if(item.getAttribute('aria-disabled')==='true')return;
      for(const one of list.children)one.setAttribute('aria-selected',one===item);
      open.replaceChildren(...row(item.dataset.flag,item.textContent));
      show(false,true);
    };
    for(const [key,words,offered] of REGIONS){
      const item=el('li');item.dataset.flag=key;item.tabIndex=-1;
      item.setAttribute('role','option');item.setAttribute('aria-selected','false');item.setAttribute('aria-disabled',!offered);
      item.append(...row(key,words));item.onclick=()=>choose(item);list.append(item);
    }
    const first=list.querySelector('[aria-disabled=false]');first.setAttribute('aria-selected','true');
    open.append(...row(first.dataset.flag,first.textContent));open.setAttribute('aria-expanded','false');
    // Safari takes focus away on a press, which would close the list just before the press opens it again.
    open.onmousedown=event=>event.preventDefault();
    open.onclick=()=>show(list.hidden);
    open.onkeydown=event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();show(true);}};
    list.onkeydown=event=>{
      const items=[...list.children],at=items.indexOf(document.activeElement);
      const to={ArrowDown:at+1,ArrowUp:at-1,Home:0,End:items.length-1}[event.key];
      if(to!==undefined)items[Math.max(0,Math.min(items.length-1,to))].focus();
      else if(event.key==='Enter'||event.key===' ')choose(items[at]);
      else if(event.key==='Escape')show(false,true);
      else return;
      event.preventDefault();
    };
    box.addEventListener('focusout',event=>{if(!box.contains(event.relatedTarget))show(false);});
    box.append(open,list);root.append(name,box);
    return root;
  }
  /** What this page is for. */
  function head(){
    const root=el('header',null,'shop-head');
    const top=el('div',null,'shop-top'),title=el('div');
    title.append(el('h1','Buy Your E-Server'),el('p','How big is your imagination?','subtitle'));
    top.append(title,region());
    root.append(top,
      el('p','Every server comes with the same apps and the same agents. What you do with yours is only limited by your imagination and the hardware it runs on. Each server is a personal choice.'),
      el('p','Try Nano if you’re just curious, or Ultimate if you’re about to build something really big.'));
    return root;
  }
  /** The three things every plan has in common, under the plans. */
  function promises(usage=[]){
    const cap=key=>usage.find(one=>one.key===key)?.capCents,money=cents=>'$'+cents/100;
    const root=el('footer',null,'shop-foot'),list=el('ul',null,'promises');
    for(const [title,text] of [
      ['No AI quotas','No hourly, daily or weekly limits. Every plan includes some AI use for free.'],
      ['No media storage limit','Keep every photo, film and song you have.'],
      ['No limit on people','Invite everyone. There are no seats to buy.']]){
      const item=el('li');item.append(el('strong',title),el('span',text));list.append(item);
    }
    const ai=cap('paidAi'),storage=cap('paidStorage');
    root.append(list,
      el('p','AI beyond the free amount, and media storage, are charged by use'+(ai&&storage?
        ', up to monthly limits you control. They start at '+money(ai)+' for AI and '+money(storage)+' for storage, and you can raise or remove them.':', up to monthly limits you control.'),'small-print'));
    return root;
  }

  function products(plans,take){
    const root=el('ul',null,'products');
    for(const plan of plans){const item=el('li');item.append(fill(plan,take));root.append(item);}
    return root;
  }

  /** The browser carries the chosen card across where it can; otherwise the page just changes. */
  function carry(change,card){
    if(!document.startViewTransition||matchMedia('(prefers-reduced-motion:reduce)').matches)return void change();
    if(card)card.style.viewTransitionName='taken-card';
    document.startViewTransition(change).finished.finally(()=>{if(card)card.style.viewTransitionName='';});
  }
  return {tag,sizes,current,head,promises,products,carry,card:plan=>fill(plan)};
}
