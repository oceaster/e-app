/** One server as a card, on the website and in the apps (e-app scripts/sync-servers.cjs copies this): the same facts
    in the same order, its actions, and the way in as the last row (Owen, 2026-12-31). `more(info)` adds what this page
    knows besides: a first start, a payment that failed, or that it is being woken. */
/** The server's own picture in a circle, or its first letter, as an agent's is on its Info tab (Owen, 2027-01-01).
    The name below says whose it is. */
export function face(el,server){
  const root=el('div',null,'server-face');root.setAttribute('aria-hidden','true');
  if(/^data:image\/png;base64,/.test(server.picture||'')){const image=el('img');image.alt='';image.draggable=false;image.src=server.picture;root.append(image);}
  else root.textContent=([...(server.displayName||'').trim()][0]||'?').toUpperCase();
  return root;
}
export const owned=server=>server.owned??server.role==='owner';
export function card({el,marks,server,more=()=>{},actions=[],connect=null,web=null,hint=null}){
  const root=el('li',null,'server-row'),info=el('div',null,'server-info'),badges=el('div',null,'server-badges');
  const pending=server.role==='pending',mine=owned(server);
  root.dataset.instance=server.id;root.dataset.origin=server.origin||'';
  info.append(face(el,server));
  if(pending){info.append(el('h2',server.displayName,'server-name'));badges.append(el('span','Invitation pending','server-role'));}
  else{
    const top=el('div',null,'server-top'),address=el('p',server.domain||'No address yet','server-origin');
    top.append(el('h2',server.displayName,'server-name'),marks(el,server));
    if(server.domain)address.title=server.domain;
    // One of our own internal servers says so instead of naming a plan.
    const tier=el('span',server.badge||server.plan?.name||'Plan unavailable','server-role server-tier');
    if(server.badge)tier.dataset.internal='true';
    badges.append(tier);
    if(!mine)badges.append(el('span',server.rank==='admin'?'Admin':'User','server-role'));
    info.append(top,address);
  }
  info.append(badges,el('p','Owner · '+(server.ownerName?server.ownerName+(mine?' (you)':''):mine?'You':'Unavailable'),'server-owner'));
  if(!pending)more(info);
  root.append(info);
  if(actions.length){const row=el('div',null,'server-actions');row.append(...actions);root.append(row);}
  if(connect){connect.classList.add('server-connect');root.append(connect);}
  if(web){web.classList.add('server-connect','server-web');root.append(web);}
  if(hint)root.append(hint);
  return root;
}

/** What can be done to one server from its card, by name: [key, words, what it is for]. What cannot be done right now
    is there and says why, never missing. `does` has one function for each key; `ready` is false while the list on
    screen is an old one. */
export function cardActions({button,server,does,off=false,ready=true}){
  const name=server.displayName,going=!!server.deletion?.scheduledFor;
  const list=server.role==='pending'?[['accept','Accept','Accept the invitation to '+name],['decline','Decline','Decline the invitation to '+name]]
    :!owned(server)?[['leave','Leave','Leave '+name]]
    :server.development?[]
    :[...(going?[['undo','Undo','Keep '+name]]:[]),['plan','Plan','Change plan for '+name],['card','Payment method','Update payment method for '+name],
      ['delete','Delete','Delete '+name+(going?' now':'')]];
  return list.map(([key,words,label])=>{
    const one=button(words,()=>does[key](server,one),'server-'+key);
    one.setAttribute('aria-label',label);
    const why=!ready?'Available once your list is up to date.'
      // Nothing on it can be changed before it exists. One that failed can be deleted.
      :server.setup&&!(server.setup.stage==='failed'&&key==='delete')?'Available once your e-server is ready.'
      // Delete stays: on a server already going, it deletes it now (Owen, 2026-12-24).
      :going&&(key==='plan'||off&&key==='card')?'This e-server is going to be deleted. Choose Undo to keep it.':'';
    if(why){one.disabled=true;one.title=why;}
    return one;
  });
}

/** What deleting it means, before it is done. */
export function deletionWords(server){
  const day=value=>value?new Date(value).toLocaleDateString(undefined,{dateStyle:'medium'}):'';
  const scheduled=day(server.deletion?.scheduledFor),end=day(server.billing?.currentPeriodEnd);
  return scheduled
    ?'It is going to be deleted on '+scheduled+'. Delete it now instead: its plan ends now and the rest of this month is not refunded, any open bills are paid with its card, and everything on it, including its Media, is deleted for good. No backup is kept.'
    :(end?'It keeps running until the period you paid for ends on '+end+', then switches off.'
      :'If a paid period remains, it keeps running until that ends, then switches off. Without one it is deleted straight away.')
      +' You can undo this until 24 hours after it switches off. Then the server and everything on it, including its Media, is deleted for good. No backup is kept.';
}
