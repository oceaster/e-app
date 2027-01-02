import {quietWords,skeleton} from '/static/loading.mjs';
/** SHARE (Owen, 2026-12-23): in place of "Link to this item", a panel that sends the item into one of
 *  this instance's Messages conversations, the group or a person, as a link that opens it here.
 *  The link is this server's own Media address, so it opens the same item in a browser as well;
 *  Copy link keeps what the old link was for. Messages' own routes do the writing
 *  (api/messages_routes.py), so who may write where is theirs to decide. */
export function createShare({send,node}){
  const dialog=node('dialog');dialog.id='media-share-panel';dialog.className='media-share-panel';
  dialog.setAttribute('aria-labelledby','media-share-heading');document.body.append(dialog);
  let item=null,chosen=null,threads=[],busy=false;

  const heading=node('h2','Share');heading.id='media-share-heading';
  const preview=node('div');preview.className='media-share-item';
  const art=node('span');art.className='media-share-art';art.setAttribute('aria-hidden','true');
  const words=node('div'),title=node('strong'),detail=node('small');words.append(title,detail);preview.append(art,words);
  const find=node('input');find.type='search';find.placeholder='Search people';find.setAttribute('aria-label','Search people');
  const list=node('div');list.className='media-share-list';list.setAttribute('role','listbox');list.setAttribute('aria-label','Send to');
  const note=node('textarea');note.rows=2;note.maxLength=1000;note.placeholder='Add a message (optional)';note.setAttribute('aria-label','Message');
  const status=node('p');status.className='media-share-status';status.setAttribute('role','status');
  const copy=node('button','Copy link');copy.type='button';copy.className='media-share-copy';
  const go=node('button','Send');go.type='submit';go.className='media-share-send';
  const shut=node('button');shut.type='button';shut.className='media-share-close';shut.setAttribute('aria-label','Close');
  shut.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  const form=node('form');form.method='dialog';
  const top=node('header');top.append(heading,shut);
  const foot=node('footer');foot.append(copy,go);
  form.append(top,preview,find,list,note,status,foot);dialog.append(form);

  const initials=name=>name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'?';
  function paint(){
    const wanted=find.value.trim().toLocaleLowerCase();
    list.replaceChildren();list.removeAttribute('aria-busy');
    const shown=threads.filter(one=>!wanted||one.title.toLocaleLowerCase().includes(wanted));
    for(const one of shown){
      const row=node('button');row.type='button';row.className='media-share-thread';row.setAttribute('role','option');
      row.setAttribute('aria-selected',String(chosen===one.id));row.dataset.thread=one.id;
      const face=node('span',one.kind==='group'?'#':initials(one.title));face.className='media-share-face';face.setAttribute('aria-hidden','true');
      if(one.presence&&one.presence!=='offline')face.dataset.presence=one.presence;
      const who=node('span');who.className='media-share-who';
      who.append(node('strong',one.title),node('small',one.kind==='group'?'Everyone on this server':one.presence==='offline'||!one.presence?'Direct message':one.presence[0].toUpperCase()+one.presence.slice(1)));
      row.append(face,who);
      row.onclick=()=>{chosen=one.id;paint();go.disabled=busy;list.querySelector('[aria-selected=true]')?.focus();};
      list.append(row);
    }
    if(!shown.length)list.append(node('p',threads.length?'Nobody by that name.':'Nobody to share with yet.'));
    go.disabled=busy||!chosen;
  }
  async function loadThreads(){
    status.textContent='';
    // The thread list is empty until the read answers: skeleton rows stand in its space and
    // the words are the hidden copy of the status line (ticket 581abca8).
    quietWords(status,'Loading conversations…');skeleton(list,'row',4);
    try{
      const response=await send('/v1/browser/messages/threads',{credentials:'same-origin',headers:{accept:'application/json'}});
      if(!response.ok)throw Error(response.status===403?'Messages are for the members of this server.':'Conversations could not be loaded.');
      const data=await response.json();
      threads=[data.group,...(data.people||[])].filter(one=>one&&one.id).map(one=>({id:one.id,kind:one.kind,title:String(one.title||'Someone'),presence:one.presence}));
    }catch(e){threads=[];status.textContent=e.message||'Conversations could not be loaded.';}
    paint();
  }
  const address=()=>new URL(item.href,location.origin).href;
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(address());status.textContent='Link copied.';}
    catch{status.textContent=address();}
  };
  shut.onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  find.addEventListener('input',paint);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!chosen||busy)return;
    const thread=threads.find(one=>one.id===chosen);
    const body=[note.value.trim(),[item.title,item.detail].filter(Boolean).join(' · '),address()].filter(Boolean).join('\n');
    busy=true;go.disabled=true;status.textContent='Sending…';
    try{
      const response=await send('/v1/browser/messages/send',{method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({thread:chosen,body})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(data.detail||data.message||'It could not be sent.');
      status.textContent='Sent to '+(thread?.title||'the conversation')+'.';note.value='';
      setTimeout(()=>{if(dialog.open&&status.textContent.startsWith('Sent'))dialog.close();},1200);
    }catch(e){status.textContent=typeof e.message==='string'&&e.message?e.message:'It could not be sent.';}
    finally{busy=false;go.disabled=!chosen;}
  });

  return {
    /** item: {href, title, detail, art (image address, optional), kind ('music'|'film'|'picture'|'video')} */
    open(next){
      item=next;chosen=null;find.value='';note.value='';status.textContent='';
      title.textContent=item.title;detail.textContent=item.detail||'';detail.hidden=!item.detail;
      art.replaceChildren();art.dataset.kind=item.kind||'';
      if(item.art){const img=node('img');img.alt='';img.src=item.art;img.onerror=()=>img.remove();art.append(img);}
      if(!dialog.open)dialog.showModal();
      find.focus();void loadThreads();
    },
    get open_(){return dialog.open;},
  };
}
