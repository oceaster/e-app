/** One server as a card, as the desktop app lists it (e-app desktop/shell.mjs rowNode, connections.css): the same
    facts in the same order, its actions, and the way in as the last row (Owen, 2026-12-31). */
export function card({el,setupBar,marks,server,warn,off,actions,app,hint}){
  const root=el('li',null,'server'),info=el('div',null,'server-info'),badges=el('div',null,'server-badges');
  const owned=server.role==='owner',tier=el('span',server.badge||server.plan?.name||'Plan unavailable','tier');
  if(server.badge)tier.dataset.internal='true';
  badges.append(tier);
  if(!owned)badges.append(el('span',server.rank==='admin'?'Admin':'User'));
  const top=el('div',null,'top');top.append(el('h2',server.displayName),marks);
  info.append(top,el('p',server.domain||'No address yet','quiet'),badges,
    el('p','Owner · '+(server.ownerName?server.ownerName+(owned?' (you)':''):owned?'You':'Unavailable'),'owner'));
  if(server.setup){const bar=el('div',null,'first-start');setupBar(bar,server);info.append(bar);}
  if(warn){
    const line=el('p',warn,'quiet');
    if(server.payment||server.deletion?.scheduledFor)line.dataset.going='';
    info.append(line);
  }
  root.append(info);
  if(actions.length){const row=el('div',null,'server-actions');row.append(...actions);root.append(row);}
  app.className='connect';
  app.textContent=server.setup?(server.setup.stage==='failed'?'Not available':'Setting up…'):off?'Switched off':!server.origin?'Address unavailable':'Open in App';
  if(app.disabled)app.removeAttribute('aria-label');
  root.append(app,hint);
  return root;
}
