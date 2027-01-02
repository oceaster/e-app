/**
 * The uploads in Media > Downloads & Uploads: files on their way from this device, and everybody else's.
 * It sends them and draws each one's row; the page that lists the rows is downloads.mjs.
 *
 * A file goes up in parts and the server keeps a record of those that arrived (api/media_uploads.py),
 * so it may be paused, lose its connection or outlive this page. A page cannot reopen a file by
 * itself: after a reload the same file is chosen again, and it carries on from the parts already there.
 */
import {icon,way} from './downloads.mjs';
import {pinLocked,unlocked} from '/theme/assets/session-lock.mjs';
const PLACES={photos:'Images & Videos',movies:'TV & Movies',music:'Music',files:'Media storage'};
const TOGETHER=3,QUIET=120;
const ACTIVE=['sending','finishing'],HELD=['paused','left','failed'];
const nameOf=path=>path.split('/').pop();
const pause=ms=>new Promise(done=>setTimeout(done,ms));

export function createUploads({api,bytes,node,away=()=>false,fragment,artwork,shelf,kind,saved,fail,changed}){
  const input=document.getElementById('downloads-files');
  const jobs=new Map(),rows=new Map();
  let shown=false,allowed=false,timer=null,reading=false,running=null,asking=null,local=0;
  const text=(element,value)=>{if(element.textContent!==value)element.textContent=value;element.hidden=!value;};

  // ── sending ──
  const partBytes=(job,number)=>number<job.partCount?job.partSize:job.size-job.partSize*(job.partCount-1);
  const arrived=job=>[...job.parts].reduce((sum,number)=>sum+partBytes(job,number),0);
  const sent=job=>Math.min(job.size,arrived(job)+[...job.moving.values()].reduce((sum,n)=>sum+n,0));
  function adopt(job,record){
    Object.assign(job,{server:record.id,partSize:record.partSize,partCount:record.partCount,parts:new Set(record.parts||[]),where:record.where||job.where});
  }
  /** One part. Rejects with `retry` when waiting may help, and `gone` when the server has let go of it. */
  function put(job,number){
    const from=(number-1)*job.partSize,body=job.file.slice(from,from+partBytes(job,number));
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest(),end=()=>{job.requests.delete(xhr);job.moving.delete(number);};
      job.requests.add(xhr);
      xhr.open('PUT','/api/media/uploads/'+encodeURIComponent(job.server)+'?partNumber='+number);
      xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.timeout=30*60000;
      xhr.upload.onprogress=event=>{job.moving.set(number,event.loaded);moved(job);};
      xhr.onload=()=>{
        end();
        if(xhr.status===200){job.parts.add(number);moved(job);resolve();return;}
        let answer;try{answer=JSON.parse(xhr.responseText);}catch{/* Not ours. */}
        if(pinLocked(xhr.status,answer)){
          unlocked().then(()=>{if(job.state!=='sending')throw Object.assign(Error('Stopped'),{stopped:true});return put(job,number);}).then(resolve,reject);
          return;
        }
        const detail=answer?.detail;
        if(detail?.code==='upload_held')job.held=job.held||'An admin';
        const error=Error(detail?.message||(typeof detail==='string'?detail:'')||'The server refused this file.');
        error.retry=xhr.status>=500||xhr.status===429||xhr.status===408;error.gone=xhr.status===404||xhr.status===410;reject(error);
      };
      xhr.onerror=xhr.ontimeout=()=>{end();reject(Object.assign(Error('The connection was lost.'),{retry:true}));};
      xhr.onabort=()=>{end();reject(Object.assign(Error('Stopped'),{stopped:true}));};
      xhr.send(body);
    });
  }
  async function send(job){
    if(!job.server)adopt(job,await api('/uploads',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({path:job.path,size:job.size,modified:job.file.lastModified>0?job.file.lastModified:undefined})}));
    const todo=[];
    for(let number=1;number<=job.partCount;number++)if(!job.parts.has(number))todo.push(number);
    let broken=null;
    const worker=async()=>{
      while(todo.length&&!broken&&job.state==='sending'){
        const number=todo.shift();
        try{await put(job,number);}catch(error){broken??=error;}
      }
    };
    await Promise.all(Array.from({length:TOGETHER},worker));
    if(job.state!=='sending')return;
    if(broken)throw broken;
    job.state='finishing';render();
    const answer=await api('/uploads/'+encodeURIComponent(job.server)+'/complete',{method:'POST'});
    Object.assign(job,{state:'done',key:answer.key,updated:Date.now()/1000,file:null});saved();
  }
  /** One file at a time, its parts side by side. Trouble with the line is waited out. */
  async function work(){
    if(running)return;
    const job=[...jobs.values()].find(one=>one.state==='waiting');
    if(!job){render();return;}
    running=job;job.state='sending';job.error='';job.rate=0;job.mark=null;render();
    for(let wait=2000;job.state==='sending';){
      const before=job.parts?.size||0;
      try{await send(job);}
      catch(error){
        if(job.state==='finishing')job.state='sending';
        if(job.state!=='sending')break;
        if(job.held){job.state='paused';break;}  // until the server says it may go on (refresh)
        if(error.gone&&!job.restarted){job.restarted=true;job.server=null;continue;}
        // A failed fetch carries no status: the line, not the file.
        if(!(error.retry||error instanceof TypeError||error.status>=500)){job.state='failed';job.error=error.message;break;}
        if((job.parts?.size||0)>before)wait=2000;
        job.offline=true;render();await Promise.race([pause(wait),new Promise(done=>{job.wake=done;})]);
        job.offline=false;wait=Math.min(30000,wait*2);
      }
    }
    running=null;render();void work();
  }
  function halt(job,state){job.state=state;for(const one of [...job.requests])one.abort();job.wake?.();render();void work();}
  function moved(job){
    const now=performance.now(),total=sent(job),last=job.mark;
    if(!last)job.mark={now,total};
    else if(now-last.now>1500){
      const rate=Math.max(0,total-last.total)/(now-last.now)*1000;
      job.rate=job.rate?job.rate*.6+rate*.4:rate;job.mark={now,total};
    }
    const row=rows.get(job.id);if(row&&shown)paint(row,job);
  }

  // ── what the person asks for ──
  // A phone may name no date for a file (1601, or nothing). Then two files of one name and size cannot be
  // told apart: only the person's own choice for that upload carries it on, never a guess.
  const fits=(job,file)=>job.state==='left'&&job.size===file.size&&nameOf(job.path)===file.name
    &&(!(job.modified>0)||!(file.lastModified>0)||job.modified===file.lastModified);
  const matches=(job,file)=>fits(job,file)&&job.modified>0&&file.lastModified>0;
  const rejoin=(job,file)=>{job.file=file;job.state='waiting';job.elsewhere=false;};
  /** Add files. One that was begun earlier carries on instead of starting again. */
  function add(files,library=null,any=false){
    fail('');const refused=[];
    for(const file of files){
      const left=[...jobs.values()].find(job=>matches(job,file));
      if(left){rejoin(left,file);continue;}
      // File Storage also keeps documents in Media. No library shows them; the server says which it takes.
      const place=library||kind(file.name)||(any?'files':null);
      if(!place||place!=='files'&&shelf({path:place+'/'+file.name})!==place||!file.size){refused.push(file.name);continue;}
      const id='new-'+(++local);
      jobs.set(id,{id,file,path:place+'/'+crypto.randomUUID()+'/'+file.name,library:place,size:file.size,parts:new Set(),
        moving:new Map(),requests:new Set(),state:'waiting',created:Date.now()/1000,updated:Date.now()/1000});
    }
    if(refused.length)fail(refused.join(', ')+(refused.length>1?' are':' is')+' not a kind of file '+(library?PLACES[library]:'Media')+' can hold.');
    render();void work();
  }
  async function drop(job){
    const done=job.state==='done';halt(job,'cancelled');
    if(!done)saved(false);
    try{if(job.server)await api('/uploads/'+encodeURIComponent(job.server),{method:'DELETE'});}
    catch(error){if(error.status!==404)fail(error.message);}
    jobs.delete(job.id);render();
  }
  function carryOn(job){
    if(job.file){job.state='waiting';job.error='';render();void work();}
    else{asking=job;input.accept='';input.multiple=false;input.click();}  // the page's own button; see chosen()
  }
  /** Files chosen with the page's own button. True: they were asked for here, for one that was interrupted. */
  function chosen(files){
    const job=asking;asking=null;
    if(!job)return false;
    if(!files.length)return true;
    if(!fits(job,files[0])){fail('That is a different file. Choose '+nameOf(job.path)+' to carry on.');return true;}
    fail('');rejoin(job,files[0]);render();void work();return true;
  }
  /** The owner or an admin, to somebody else's upload. */
  async function order(job,path,method='POST'){
    fail('');
    try{await api('/uploads/'+encodeURIComponent(job.server)+path,{method});if(method==='DELETE')jobs.delete(job.id);}
    catch(error){fail(error.message);}
    await refresh();
  }

  // ── drawing ──
  function build(job){
    const item=node('li'),art=node('span'),body=node('div'),name=node('strong'),note=node('p'),bar=node('div'),facts=node('div'),actions=node('div');
    item.className='dl';art.className='dl-art';art.setAttribute('aria-hidden','true');art.append(node('span'),way(node,'up'));artwork(art,{key:job.path});
    body.className='dl-body';note.className='dl-note';bar.className='dl-bar';facts.className='dl-facts';actions.className='dl-actions';
    bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.append(node('span'));
    const [percent,size,speed,left]=[0,0,0,0].map(()=>{const fact=node('span');facts.append(fact);return fact;});
    body.append(name,note,bar,facts);
    item.dataset.id=job.id;
    const open=node('a','Open'),hold=node('button','Pause'),go=node('button'),stop=node('button','Cancel'),remove=node('button');
    remove.append(icon('remove'));remove.className='dl-remove';
    for(const one of [hold,go,stop,remove])one.type='button';
    actions.append(open,hold,go,stop,remove);item.append(art,body,actions);
    hold.onclick=()=>job.other?void order(job,'/pause'):halt(job,'paused');
    go.onclick=()=>job.other?void order(job,'/resume'):carryOn(job);
    stop.onclick=remove.onclick=()=>void(job.other?order(job,'','DELETE'):drop(job));
    return {item,art,name,note,bar,percent,size,speed,left,open,hold,go,stop,remove};
  }
  function paint(row,job){
    const active=ACTIVE.includes(job.state),done=job.state==='done',got=job.partSize?sent(job):0,share=done?100:got/job.size*100;
    const at=done?shelf({path:job.path,key:job.key}):job.library,place=PLACES[at||job.library]||'Media';
    row.item.dataset.state=job.state;row.art.style.setProperty('--dl-risen',String(share/100));
    const label=nameOf(job.path);text(row.name,label);row.name.title=label;
    text(row.note,(job.state==='failed'?job.error:done?'In '+place
      :job.state==='finishing'?'Finishing'
      :job.state==='sending'?job.offline?'Waiting for the connection. It carries on by itself':'Uploading to '+place
      :job.held?'Paused by '+job.held
      :job.elsewhere?'Uploading in another window'
      :job.other&&job.state==='left'?'Interrupted'
      :job.state==='left'?'Interrupted. Choose the same file again and it carries on from here'
      :job.state==='paused'?'Paused':'To '+place)+(job.other&&job.by?', added by '+job.by:'')+(job.where?', '+job.where:''));
    row.bar.hidden=!active&&!(HELD.includes(job.state)&&got);
    row.bar.firstChild.style.transform='scaleX('+share/100+')';
    row.bar.setAttribute('aria-label',label+' progress');row.bar.setAttribute('aria-valuenow',String(Math.round(share)));
    text(row.percent,!done&&got?Math.floor(share)+'%':'');
    text(row.size,done||!got?bytes(job.size):bytes(got)+' of '+bytes(job.size));
    const moving=job.state==='sending'&&!job.offline&&job.rate>=1000;
    text(row.speed,moving?bytes(job.rate)+'/s':'');
    const minutes=moving?Math.ceil((job.size-got)/job.rate/60):0;
    text(row.left,!moving?'':minutes<2?'About a minute left':minutes<60?minutes+' min left':Math.floor(minutes/60)+' hr '+minutes%60+' min left');
    row.open.hidden=!done;if(done)row.open.href=at?fragment(at,job.key):'/api/media/download-stream?'+new URLSearchParams({key:job.key,save:1});
    const theirs=(job.by||'Someone else')+' added this. Only they or an admin can change it.',locked=job.other&&!job.manage;
    row.hold.hidden=!active;row.hold.disabled=locked||job.state==='finishing';
    row.go.hidden=!HELD.includes(job.state)||job.other&&!job.held;row.go.disabled=locked||Boolean(job.elsewhere||job.held&&!job.other);
    text(row.go,row.go.hidden?'':job.state==='left'&&!job.other?'Choose file':job.state==='failed'?'Try again':'Continue');
    row.stop.hidden=done;row.remove.hidden=!done;
    row.stop.disabled=locked||job.state==='finishing'||Boolean(job.elsewhere);row.remove.disabled=locked;
    for(const button of [row.hold,row.stop,row.remove,row.go])button.title=locked?theirs:'';
    if(job.held&&!job.other)row.go.title='Only an admin can let it carry on.';
    for(const [button,what] of [[row.hold,'Pause '],[row.go,(row.go.textContent||'Continue')+': '],[row.stop,'Cancel '],[row.remove,'Remove from the list: '],[row.open,'Open ']])button.setAttribute('aria-label',what+label);
  }
  const groupOf=job=>ACTIVE.includes(job.state)?'now':HELD.includes(job.state)?'held':job.state==='waiting'?'next':'past';
  /** Every upload as the page lists it. `item()` builds its row, or brings it up to date. */
  const entries=()=>[...jobs.values()].map(job=>({id:job.id,kind:'up',group:groupOf(job),mine:!job.other,created:job.created,updated:job.updated,
    clear:job.state==='done'&&(!job.other||job.manage)?()=>job.other?order(job,'','DELETE'):drop(job):null,
    item(){let row=rows.get(job.id);if(!row)rows.set(job.id,row=build(job));paint(row,job);return row.item;}}));
  function render(){
    for(const [id,row] of rows)if(!jobs.has(id)){row.item.remove();rows.delete(id);}
    changed();
  }

  // ── the server's record: what an earlier visit, or another window, has begun ──
  async function refresh(){
    if(reading)return;
    reading=true;
    try{
      const data=await api('/uploads'),own=new Map([...jobs.values()].filter(job=>job.server).map(job=>[job.server,job]));
      const there=new Set();
      for(const record of [...data.uploads||[],...data.done||[]]){
        there.add(record.id);
        let job=own.get(record.id);
        if(job){
          const freed=job.held&&!record.held;job.held=record.held||'';
          if(record.held&&running===job)halt(job,'paused');
          else if(freed&&job.file&&job.state==='paused'){job.state='waiting';void work();}
        }
        if(job&&(job.file||running===job))continue;  // this page knows better
        if(!job)jobs.set('kept-'+record.id,job={id:'kept-'+record.id,moving:new Map(),requests:new Set(),library:record.path.split('/')[0]});
        Object.assign(job,{path:record.path,size:record.size,created:record.created,updated:record.updated,modified:record.modified,key:record.key,held:record.held||'',
          state:record.key?'done':'left',elsewhere:!record.key&&record.quiet<QUIET&&record.parts.length>0&&!mine.has(record.id)});
        adopt(job,record);
      }
      for(const record of data.others||[]){
        there.add(record.id);
        let job=own.get(record.id);
        if(!job)jobs.set('kept-'+record.id,job={id:'kept-'+record.id,other:true,moving:new Map(),requests:new Set(),library:record.path.split('/')[0]});
        const before=job.parts?.size,rate=job.at&&record.updated>job.at?(record.parts.length-before)*record.partSize/(record.updated-job.at):0;
        Object.assign(job,{path:record.path,size:record.size,created:record.created,updated:record.updated,key:record.key,by:record.by,manage:record.manage,held:record.held||'',
          state:record.key?'done':record.held?'paused':record.quiet<QUIET?'sending':'left',rate:rate>0?rate:job.rate||0,at:record.updated});
        adopt(job,record);
      }
      for(const [id,job] of own)if(!there.has(id)&&!job.file&&running!==job)jobs.delete(job.id);
      render();
    }catch(error){if(shown)fail(error.message);}
    finally{
      reading=false;clearTimeout(timer);
      // Somebody else may add one at any moment, and this page is everybody's.
      if(shown&&!away())timer=setTimeout(()=>void refresh(),[...jobs.values()].some(job=>job.elsewhere||job.held||job.other&&!job.key)?4000:15000);
    }
  }
  // After a reload this window's own uploads are not "another window's".
  const MINE='easter.media.uploads';
  const mine=new Set((()=>{try{return JSON.parse(sessionStorage.getItem(MINE))||[];}catch{return [];}})());
  addEventListener('pagehide',()=>{try{sessionStorage.setItem(MINE,JSON.stringify([...jobs.values()].filter(job=>job.server&&!job.elsewhere&&job.state!=='done').map(job=>job.server)));}catch{/* Asked for again a little later. */}});

  addEventListener('online',()=>running?.wake?.());

  void refresh();
  return {
    add,refresh,render,entries,chosen,
    allowed:()=>allowed,
    allow(yes){allowed=yes;render();},
    show(){shown=true;void refresh();},
    hide(){shown=false;clearTimeout(timer);},
  };
}
