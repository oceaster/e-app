/** Media > Downloads: one box for every kind of link, then what is arriving, waiting and done. */
const PLACES={photos:'Images & Videos',movies:'TV & Movies',music:'Music'};
// queued, running: from the link, and a torrent's files are converted and uploaded as they land.
// storing: its files are converted and uploaded, one by one.
// finishing: all of it is in Media, and the library is still converting what did not play as it came.
const UNFINISHED=['queued','running','storing','finishing'],STORED=['done','finishing'];
const BUSY=['converting','uploading'];
const shortName=item=>(item.name||item.path||item.key||'').split('/').pop();
const musicExtension=/\.(?:m4a|m4b|mp3|aac|flac|wav|ogg|oga|opus|wma|aiff?|alac|mka|webm)$/i;
const videoQuality=String.raw`(?:(?:full\s+)?hd|[248]k|\d{3,4}p)`;
const videoLabel=String.raw`(?:(?:official\s+(?:(?:music|lyric)\s+)?(?:video|audio|visuali[sz]er)|music\s+video|lyric\s+video|lyrics|visuali[sz]er|official)(?:\s+${videoQuality})?|${videoQuality})`;
const bracketedVideoLabel=new RegExp(String.raw`(?:\s+[-–—|]\s+)?(?:\(\s*${videoLabel}\s*\)|\[\s*${videoLabel}\s*\])`,'gi');
const musicSuffix=new RegExp(String.raw`\s+[-–—|]\s*${videoLabel}$`,'i');

export function musicTitle(name){
  const stem=name.trim().replace(musicExtension,'').replaceAll('_',' ').trim();
  let clean=stem.replace(bracketedVideoLabel,' ').replace(/\s+/g,' ').trim(),previous;
  do{previous=clean;clean=clean.replace(musicSuffix,'').trim();}while(clean!==previous);
  return clean||stem||'Untitled';
}
export const musicMatchKey=name=>musicTitle(name).normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const MUSIC_MATCH_NOTE='Possible duplicate: another track has a similar title. It may be a different recording.';
export function musicMatchIcon(node){
  const warning=node('span','⚠');
  warning.className='music-match';warning.title=MUSIC_MATCH_NOTE;
  warning.setAttribute('role','img');warning.setAttribute('aria-label',MUSIC_MATCH_NOTE);
  return warning;
}

const fileTitle=(item,library)=>library==='music'?musicTitle(shortName(item)):shortName(item);
const unfinished=job=>UNFINISHED.includes(job.state);
const ICONS={
  remove:'M6 6l12 12M18 6L6 18',
  retry:'M19 12a7 7 0 1 1-2.2-5.1M19 4v4.5h-4.5',
};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');
  path.setAttribute('d',ICONS[name]);svg.append(path);return svg;
}
const relative=new Intl.RelativeTimeFormat(undefined,{numeric:'auto'});
function ago(seconds){
  const past=seconds-Date.now()/1000;
  for(const [unit,size] of [['day',86400],['hour',3600],['minute',60]])
    if(Math.abs(past)>=size)return relative.format(Math.round(past/size),unit);
  return 'just now';
}
function remaining(seconds){
  if(seconds<60)return 'Less than a minute left';
  const minutes=Math.round(seconds/60),hours=Math.floor(minutes/60);
  if(hours)return hours+' hr '+(minutes%60?minutes%60+' min ':'')+'left';
  return minutes+' min left';
}

export function createDownloads({api,bytes,node,away=()=>false,fragment,artwork,stream,link,saved,possibleTrackDuplicate=()=>false}){
  const $=id=>document.getElementById('downloads-'+id);
  const panel=document.getElementById('downloads'),form=$('form'),field=$('link');
  const lists={now:$('now'),next:$('next'),past:$('past')};
  const rows=new Map(),rates=new Map();
  let jobs=[],timer=null,reading=false,shown=false,known=null;

  const fail=message=>{$('error').textContent=message||'';$('error').hidden=!message;};
  const text=(element,value)=>{if(element.textContent!==value)element.textContent=value;element.hidden=!value;};

  // ── one row, built once and then updated in place, so focus and motion survive a refresh ──
  function build(job){
    const item=node('li');item.className='dl';item.dataset.id=job.id;
    const art=node('span'),sky=node('span'),body=node('div'),name=node('strong'),note=node('p');
    art.className='dl-art';art.setAttribute('aria-hidden','true');art.append(sky);artwork(art,{key:job.id});
    body.className='dl-body';note.className='dl-note';
    const bar=node('div');bar.className='dl-bar';bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.append(node('span'));
    const facts=node('div');facts.className='dl-facts';
    const [percent,size,speed,left]=[0,0,0,0].map(()=>{const fact=node('span');facts.append(fact);return fact;});
    const files=node('details');files.className='dl-files';files.append(node('summary'),node('ul'));
    const steps=node('ol');steps.className='dl-steps';
    body.append(name,note,steps,bar,facts);
    const actions=node('div');actions.className='dl-actions';
    const open=node('a','Open'),retry=node('button'),stop=node('button','Cancel'),remove=node('button');
    for(const button of [retry,stop,remove])button.type='button';
    retry.append(icon('retry'),'Try again');remove.append(icon('remove'));remove.className='dl-remove';
    actions.append(open,retry,stop,remove);item.append(art,body,actions,files);
    const row={item,art,name,note,steps,bar,percent,size,speed,left,files,open,retry,stop,remove,job};
    stop.onclick=()=>void act(stop,'/'+encodeURIComponent(row.job.id)+'/cancel','POST');
    remove.onclick=()=>void act(remove,'/'+encodeURIComponent(row.job.id),'DELETE');
    retry.onclick=()=>void again(row);
    return row;
  }

  function pace(job){
    const now=Date.now()/1000,last=rates.get(job.id);
    if(!['running','storing'].includes(job.state)){rates.delete(job.id);return 0;}
    if(last?.state!==job.state){rates.set(job.id,{at:now,bytes:job.bytes,rate:0,state:job.state});return 0;}
    if(now-last.at>=1.5&&job.bytes>=last.bytes){
      const current=(job.bytes-last.bytes)/(now-last.at);
      last.rate=last.rate?last.rate*.6+current*.4:current;last.at=now;last.bytes=job.bytes;
    }
    return last.rate;
  }

  /** What a torrent still arriving is already doing with the files that have landed. */
  const ours=items=>items.filter(item=>item.state!=='duplicate');
  function landed(all,library){
    const items=ours(all);
    const ready=items.filter(item=>item.state==='ready').length,at=items.find(item=>BUSY.includes(item.state));
    return [at?at.state+' '+fileTitle(at,library):'',ready?ready+' of '+items.length+' files ready':''].filter(Boolean).join(', ');
  }
  /** What is being done to its files now, in a sentence. */
  function working(job,all,place){
    const items=ours(all);
    if(job.state==='storing'&&job.phase==='Waiting for the connection.')return 'Waiting for the connection. It carries on by itself';
    const at=items.find(item=>BUSY.includes(item.state)),ready=items.filter(item=>item.state==='ready').length;
    const doing=at?.state==='converting'?'Converting to play in any browser'
      :at?.state==='uploading'?'Uploading to '+place
      :job.state==='storing'?/^Converting/.test(job.phase||'')?job.phase.replace(/\.$/,''):'Uploading to '+place:'Waiting to be converted';
    return items.length>1?doing+'. '+ready+' of '+items.length+' files ready':doing;
  }
  /** The whole way from link to playable, and where this one is on it. */
  function paintSteps(row,job,items){
    const file=job.kind==='file',convert=file||(job.library||'movies')==='movies'&&(!items.length||items.some(item=>item.converts!==false));
    const steps=[...(file?[]:['Download']),...(convert?['Convert']:[]),'Upload','Ready'];
    const busy=items.find(item=>BUSY.includes(item.state))?.state;
    // While a torrent still arrives, the files that have landed are already on their way.
    const also=job.state==='running'?busy==='converting'?'Convert':busy==='uploading'?'Upload':'':'';
    const now=job.state==='running'?'Download':busy==='uploading'||!convert?'Upload':busy||job.state==='finishing'?'Convert':/^Converting/.test(job.phase||'')?'Convert':'Upload';
    row.steps.hidden=!unfinished(job)||job.state==='queued';
    if(row.steps.hidden||row.steps.dataset.at===steps.join()+now+also)return;
    row.steps.dataset.at=steps.join()+now+also;
    row.steps.replaceChildren(...steps.map((name,index)=>{
      const step=node('li',name);
      if(name===now)step.setAttribute('aria-current','step');
      else if(name===also)step.className='also';
      else if(index<steps.indexOf(now))step.className='past';
      return step;
    }));
  }
  const stage=(item,library)=>library==='movies'&&item.state==='duplicate'?'Already in '+PLACES.movies+', skipped':item.state==='downloading'?'Downloading'+(item.progress?', '+Math.round(item.progress)+'%':''):item.state==='converting'?'Converting, '+Math.round(item.progress)+'%':item.state==='uploading'?'Uploading, '+Math.round(item.progress)+'%'
    :item.state==='waiting'?'Waiting':item.state==='skipped'?'Track unavailable':item.state==='duplicate'?'Duplicate skipped':item.state==='failed'?'Could not be converted. '+(item.note||''):'';
  /** What is here already is skipped; this asks for it all the same, as a download of its own. */
  function anyway(row,places,words,name){
    const button=node('button',words);button.type='button';button.className='dl-anyway';
    if(name)button.setAttribute('aria-label',words+': '+name);
    button.disabled=!row.job.manage;
    button.title=row.job.manage?'':(row.job.by||'Someone else')+' started this. Only they or an admin can change it.';
    button.onclick=async()=>{
      button.disabled=true;fail('');
      try{await wanted(row.job.id,places);}catch(failure){fail(failure.message);button.disabled=false;}
    };
    return button;
  }
  /** Each file with its own state. Only words change while it works, so focus stays where it is. */
  function paintFiles(row,job,items,files){
    const list=items.length?items:files,going=unfinished(job);
    const possible=item=>job.library==='music'&&item.state!=='duplicate'
      &&(possibleTrackDuplicate(shortName(item),item.key)||list.some(other=>other!==item&&other.state!=='duplicate'
        &&musicMatchKey(shortName(other))===musicMatchKey(shortName(item))));
    const flags=list.map(possible);
    row.files.hidden=list.length<2&&!flags[0]&&list[0]?.state!=='duplicate';
    if(row.files.hidden)return;
    const own=ours(list),ready=own.filter(item=>!item.state||item.state==='ready').length;
    text(row.files.firstChild,going?own.length?'Files, '+ready+' of '+own.length+' ready':'Files':'Show files');
    const label=item=>fileTitle(item,item.library||job.library);
    const shape=JSON.stringify(list.map((item,index)=>[label(item),item.key,item.duplicateOf,item.state,flags[index]].map(one=>BUSY.includes(one)||['waiting','downloading'].includes(one)?'':one)).concat(job.manage));
    if(row.files.dataset.shape!==shape){
      if(!row.files.dataset.shape)row.files.open=going;
      row.files.dataset.shape=shape;
      row.files.lastChild.replaceChildren(...list.map((item,index)=>{
        const entry=node('li'),held=files.find(file=>file.key===item.key),key=held?.key||item.duplicateOf;
        const target=node(key?'a':'span',label(item));
        if(key)target.href=fragment(held?.library||job.library||'music',key);
        if(flags[index])target.prepend(musicMatchIcon(node));
        entry.append(target,node('small'));
        if(job.library==='movies'&&item.state==='duplicate'&&item.at)entry.append(anyway(row,[item.at],'Download anyway',label(item)));
        return entry;
      }));
      const skipped=job.library==='movies'?list.filter(item=>item.state==='duplicate'&&item.at):[];
      if(skipped.length>1){
        const all=node('li');all.append(anyway(row,skipped.map(item=>item.at),'Download all '+skipped.length+' anyway'));
        row.files.lastChild.append(all);
      }
    }
    list.forEach((item,index)=>{
      const entry=row.files.lastChild.children[index];entry.dataset.state=item.state||'ready';
      text(entry.querySelector('small'),stage(item,job.library)||(going?'Ready':''));
    });
  }

  function paint(row,job){
    const items=job.items||[],library=job.kind==='file';
    row.job=job;
    const going=unfinished(job),waiting=job.state==='queued',running=going&&!waiting;
    const files=job.files||[],percent=Number(job.progress)||0;
    row.item.dataset.state=job.state;
    row.art.style.setProperty('--dl-risen',String(['storing','finishing','done'].includes(job.state)?1:running?percent/100:0));
    const label=job.library==='music'&&items.length<2&&job.label?musicTitle(job.label):job.label;
    text(row.name,label||'Download');row.name.title=label||'';
    const places=new Set(files.map(file=>file.library));
    const place=places.size>1?'Media':PLACES[job.library||files[0]?.library]||'Media';
    const duplicates=items.filter(item=>item.state==='duplicate').length;
    const unavailable=items.filter(item=>item.state==='skipped').length;
    const done=files.length?((files.length>1?files.length+' files in ':'In ')+place
      +(items.some(item=>item.state==='failed')?'. Some may not play in every browser.':place===PLACES.photos?'':', ready to play'))
      :(duplicates?'Already in '+place:'Saved to '+place);
    const outcome=[done,duplicates&&(duplicates===1?'1 duplicate skipped':duplicates+' duplicates skipped'),
      unavailable&&(unavailable===1?'1 track unavailable':unavailable+' tracks unavailable')].filter(Boolean).join(' · ');
    text(row.note,job.state==='failed'?job.error||'This download failed.'
      :job.state==='cancelled'?'Cancelled'
      :job.state==='done'?outcome
      :waiting?library?'In '+place+', waiting to be converted':(job.mine||!job.by?'':'Added by '+job.by)
      :['storing','finishing'].includes(job.state)?working(job,items,place)
      :[(job.phase||'').replace(/\.$/,''),landed(items,job.library),job.mine||!job.by?'':'added by '+job.by].filter(Boolean).join(', '));
    row.bar.hidden=!running;
    if(running){
      const measured=percent>0||job.total||job.state==='finishing';
      row.bar.classList.toggle('waiting',!measured);
      row.bar.firstChild.style.transform='scaleX('+percent/100+')';
      row.bar.setAttribute('aria-label',(job.label||'Download')+' progress');
      if(measured)row.bar.setAttribute('aria-valuenow',String(Math.round(percent)));
      else row.bar.removeAttribute('aria-valuenow');
    }
    const rate=pace(job),got=Number(job.bytes)||0;
    text(row.percent,running&&percent?Math.round(percent)+'%':'');
    text(row.size,running&&got?job.total?bytes(Math.min(got,job.total))+' of '+bytes(job.total):bytes(got)
      :job.state==='done'?ago(job.updated):'');
    text(row.speed,rate>=1000?bytes(rate)+'/s':'');
    text(row.left,rate>=1000&&job.total>got?remaining((job.total-got)/rate):'');

    const first=files.find(file=>file.library&&file.key);
    row.open.hidden=job.state!=='done'||!first;
    if(first){row.open.href=fragment(first.library,first.key);row.open.setAttribute('aria-label','Open '+job.label);}
    if(job.state==='done'&&first?.library==='photos'&&/\.(avif|gif|jpe?g|png|webp)$/i.test(first.path)&&!row.art.querySelector('img')){
      const picture=node('img');picture.alt='';picture.loading='lazy';picture.src=stream(first);row.art.append(picture);
    }
    paintSteps(row,job,items);paintFiles(row,job,items,files);
    row.stop.hidden=!going;row.remove.hidden=going;
    const linked=Boolean(job.only&&job.manage)||/^(https?:|magnet:)/i.test(job.source||'');
    row.retry.hidden=!['failed','cancelled'].includes(job.state);
    row.retry.disabled=library?!job.manage:!linked;
    row.retry.title=library?job.manage?'':'Only the owner can try this again.':linked?'':job.manage?'Add the torrent file again to retry this.':(job.by||'Someone else')+' started this. Only they or an admin can retry it.';
    row.remove.setAttribute('aria-label','Remove '+(job.label||'download')+' from the list');
    for(const button of [row.stop,row.remove]){
      button.disabled=!job.manage;
      button.title=job.manage?'':(job.by||'Someone else')+' started this. Only they or an admin can change it.';
    }
    if(library||job.state==='finishing'){
      row.stop.disabled=true;row.stop.title='It is already in '+place+'. It plays everywhere once this is done.';
    }
    if(library){row.remove.disabled=true;row.remove.title='This file is in '+place+', not a download.';}
  }

  function arrange(section,wanted){
    const list=section.querySelector('ul');section.hidden=!wanted.length;
    wanted.forEach((job,index)=>{
      let row=rows.get(job.id);if(!row)rows.set(job.id,row=build(job));
      paint(row,job);
      if(list.children[index]!==row.item)list.insertBefore(row.item,list.children[index]||null);
    });
  }

  function render(){
    for(const [id,row] of rows)if(!jobs.some(job=>job.id===id)){row.item.remove();rows.delete(id);rates.delete(id);}
    const byAge=(a,b)=>a.created-b.created;
    arrange(lists.now,jobs.filter(job=>['running','storing','finishing'].includes(job.state)));
    arrange(lists.next,jobs.filter(job=>job.state==='queued').sort(byAge));
    arrange(lists.past,jobs.filter(job=>!unfinished(job)).sort((a,b)=>b.updated-a.updated));
    $('empty').hidden=Boolean(jobs.length)||known===null;
    $('clear').disabled=!jobs.some(job=>!unfinished(job)&&job.manage&&job.kind!=='file');
    const count=jobs.filter(unfinished).length;
    // An attribute, not text: the apps read this link's text as the page's name.
    if(count)link.dataset.count=String(count);else delete link.dataset.count;
    link.setAttribute('aria-label',count?'Downloads, '+count+' in progress':'Downloads');
  }

  function plan(){
    clearTimeout(timer);timer=null;
    if(jobs.some(unfinished)&&!away())timer=setTimeout(()=>void refresh(),shown?2000:10000);
  }
  async function refresh(){
    if(reading)return;
    reading=true;
    try{
      jobs=(await api('/downloads')).downloads||[];
      const done=new Set(jobs.flatMap(job=>[
        ...(STORED.includes(job.state)?[job.id+job.state]:[]),
        ...(job.files||[]).filter(file=>file.library==='music').map(file=>file.key),
      ]));
      if(known&&[...done].some(id=>!known.has(id)))saved();
      known=done;render();
    }catch(failure){if(shown)fail(failure.message);}
    finally{reading=false;plan();}
  }

  async function act(button,path,method){
    button.disabled=true;fail('');
    try{await api('/downloads'+path,{method});}catch(failure){fail(failure.message);}
    await refresh();
  }
  function added(data){
    if(data.download)jobs=[{mine:true,...data.download},...jobs.filter(job=>job.id!==data.download.id)];
    known??=new Set();render();plan();
  }
  const start=url=>api('/downloads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})}).then(added);
  const wanted=(id,files)=>api('/downloads/'+encodeURIComponent(id)+'/anyway',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({files})}).then(added);
  async function again(row){
    row.retry.disabled=true;fail('');
    if(row.job.kind==='file'){
      try{await api('/conversions/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:row.job.key})});}
      catch(failure){fail(failure.message);}
      await refresh();return;
    }
    try{await(row.job.only?wanted(row.job.id,row.job.only):start(row.job.source));await api('/downloads/'+encodeURIComponent(row.job.id),{method:'DELETE'});}
    catch(failure){fail(failure.message);}
    row.retry.disabled=false;await refresh();
  }
  async function send(files){
    fail('');
    for(const file of files){
      if(!/\.torrent$/i.test(file.name)){fail(file.name+' is not a torrent file. To add your own files, use Upload in a library.');continue;}
      const body=new FormData();body.append('file',file);
      try{added(await api('/downloads/torrent',{method:'POST',body}));}catch(failure){fail(failure.message);}
    }
  }

  form.onsubmit=async event=>{
    event.preventDefault();
    const url=field.value.trim(),button=$('start');
    if(!url){field.focus();return;}
    if(button.disabled)return;
    button.disabled=true;fail('');
    try{await start(url);field.value='';}catch(failure){fail(failure.message);}
    finally{button.disabled=false;field.focus();}
  };
  $('file').onclick=()=>$('files').click();
  $('files').onchange=async event=>{const files=[...event.target.files];event.target.value='';await send(files);};
  $('clear').onclick=async()=>{
    $('clear').disabled=true;fail('');
    for(const job of jobs.filter(job=>!unfinished(job)&&job.manage&&job.kind!=='file'))
      try{await api('/downloads/'+encodeURIComponent(job.id),{method:'DELETE'});}catch(failure){fail(failure.message);break;}
    await refresh();
  };

  // A link or a torrent file may be dropped anywhere on the page, and a link pasted anywhere.
  let over=0;
  const carries=event=>shown&&[...event.dataTransfer?.types||[]].some(type=>['Files','text/uri-list','text/plain'].includes(type));
  const settle=()=>{over=0;panel.classList.remove('dropping');};
  document.addEventListener('dragenter',event=>{if(carries(event)){over++;panel.classList.add('dropping');}});
  document.addEventListener('dragleave',event=>{if(carries(event)&&--over<=0)settle();});
  document.addEventListener('dragover',event=>{if(carries(event))event.preventDefault();});
  document.addEventListener('drop',event=>{
    if(!carries(event))return;
    event.preventDefault();settle();
    const files=[...event.dataTransfer.files];
    if(files.length){void send(files);return;}
    field.value=(event.dataTransfer.getData('text/uri-list')||event.dataTransfer.getData('text/plain')).split('\n')[0].trim();
    form.requestSubmit();
  });
  document.addEventListener('paste',event=>{
    if(!shown||event.target.closest?.('input,textarea'))return;
    field.value=event.clipboardData.getData('text').trim();field.focus();
  });

  void refresh();
  return {
    refresh,
    show(){shown=true;panel.hidden=false;render();void refresh();},
    hide(){shown=false;panel.hidden=true;settle();fail('');},
  };
}
