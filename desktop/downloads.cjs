'use strict';
// DOWNLOADING ON THIS COMPUTER (Owen, 2027-01-02). Some sources refuse a server and answer a person's own
// computer. So the app fetches the link itself, then adds the file to the chosen e-server, or keeps it here.
//
// A job is a record on disk and a folder of its own, so it outlives the app: what was fetched is not fetched
// again, and parts a server already has are not sent again. The records look like a server's own
// (e-server, api/media_downloads.py), because the same page draws both.
const fs=require('node:fs/promises'),{createWriteStream}=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process'),{pipeline}=require('node:stream/promises'),{Readable,Transform}=require('node:stream');
const {createGunzip}=require('node:zlib');

const AT_ONCE=3,PARTS=3,PART_TIMEOUT=30*60000,KEPT=50,TRACKS=500;
const SIZE_LIMIT=100*1024**3;
const KINDS={movies:/\.(mp4|m4v|mkv|avi|mov|webm|flv|wmv|mpg|mpeg|ts|m2ts|3gp|ogv)$/i,music:/\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma|aiff|alac|mka)$/i,
 photos:/\.(jpg|jpeg|png|gif|webp|bmp|tiff|tif|heic|avif)$/i};
const ENDINGS={'video/mp4':'.mp4','video/webm':'.webm','video/x-matroska':'.mkv','video/quicktime':'.mov','audio/mpeg':'.mp3','audio/mp4':'.m4a','audio/flac':'.flac','audio/ogg':'.ogg',
 'audio/wav':'.wav','audio/x-wav':'.wav','image/jpeg':'.jpg','image/png':'.png','image/gif':'.gif','image/webp':'.webp','image/avif':'.avif'};
const VIDEO=new Set(['youtube.com','www.youtube.com','m.youtube.com','youtu.be','www.youtu.be','music.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com']);
const PUBLIC=['id','kind','source','label','library','state','phase','progress','bytes','total','files','items','error','note','sends','server','ups','created','updated'];
const OPEN=['queued','running','storing','paused'];

/** What fetches video links, and what joins their picture and sound. Each is fetched once, when first needed, and
 *  used only if it is exactly this file. Newer ones: node scripts/pin-downloader.cjs */
const TOOLS=require('./downloads-tools.json');

const libraryOf=name=>Object.keys(KINDS).find(kind=>KINDS[kind].test(name))||null;
const stopped=()=>Object.assign(Error('stopped'),{stopped:true});
const refused=message=>Object.assign(Error(message),{said:true});
const pause=(ms,signal)=>new Promise((done,fail)=>{const timer=setTimeout(done,ms);signal?.addEventListener('abort',()=>{clearTimeout(timer);fail(stopped());},{once:true});});
/** A name any computer takes. */
function clean(name){
 const text=String(name||'').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g,' ').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,'');
 const end=path.extname(text).slice(0,12),stem=text.slice(0,text.length-path.extname(text).length);
 return ([...stem].slice(0,160).join('')||'Download')+end;
}
function nameFrom(response,source){
 const said=response.headers.get('content-disposition')||'',type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 let name=/filename\*\s*=\s*utf-8''([^;]+)/i.exec(said)?.[1];
 if(name)try{name=decodeURIComponent(name);}catch{name='';}
 name=name||/filename\s*=\s*"?([^";]+)"?/i.exec(said)?.[1]||'';
 if(!name)for(const one of [response.url,source])try{const last=decodeURIComponent(new URL(one).pathname.split('/').pop());if(last){name=last;if(libraryOf(last))break;}}catch{/* The next one. */}
 name=clean(name);
 return libraryOf(name)||!ENDINGS[type]?name:name+ENDINGS[type];
}
function kindOf(source){
 let url;try{url=new URL(String(source||'').trim());}catch{throw refused('That is not a link.');}
 if(url.protocol==='magnet:'||/\.torrent$/i.test(url.pathname))throw refused('A server downloads torrents. Choose one under Download on.');
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw refused('Only web links can be downloaded here.');
 return VIDEO.has(url.hostname)?'video':'http';
}
const isMusic=source=>{const url=new URL(source);return url.hostname==='music.youtube.com';};
const isList=source=>isMusic(source)&&new URL(source).searchParams.has('list');

/** The pinned programs. `get(name, progress)` answers a path that may be run. */
class Tools{
 constructor({home,fetch,platform=process.platform+'-'+process.arch,pins=TOOLS}){Object.assign(this,{home,fetch,pins:pins[platform]||null});this.coming=new Map();}
 get able(){return Boolean(this.pins);}
 get(name,told=()=>{},signal){
  if(!this.pins)return Promise.reject(refused('Video links cannot be downloaded on this computer yet. Choose a server under Download on.'));
  const pin=this.pins[name],file=path.join(this.home,name+'-'+pin.sha256.slice(0,16)+(process.platform==='win32'?'.exe':''));
  if(!this.coming.has(name))this.coming.set(name,this.bring(name,pin,file,told,signal).finally(()=>this.coming.delete(name)));
  return this.coming.get(name);
 }
 async bring(name,pin,file,told,signal){
  if(await fs.access(file).then(()=>true,()=>false))return file;
  await fs.mkdir(this.home,{recursive:true,mode:0o700});
  const next=path.join(this.home,'.'+crypto.randomUUID()),sum=crypto.createHash('sha256');
  try{
   const answer=await this.fetch(pin.url,{signal});
   if(!answer.ok||!answer.body)throw Error('status '+answer.status);
   let got=0;
   const count=new Transform({transform(chunk,_,done){sum.update(chunk);got+=chunk.length;told(got);done(null,chunk);}});
   await pipeline([Readable.fromWeb(answer.body),count,...(pin.gzip?[createGunzip()]:[]),createWriteStream(next,{mode:0o700})]);
   if(sum.digest('hex')!==pin.sha256)throw Error('not the expected file');
   await fs.chmod(next,0o700);await fs.rename(next,file);
  }catch(error){
   await fs.rm(next,{force:true});
   if(signal?.aborted)throw stopped();
   throw refused('What downloads video links could not be fetched. Try again in a moment.');
  }
  // An older one is not used again.
  for(const one of await fs.readdir(this.home))if(one.startsWith(name+'-')&&one!==path.basename(file))await fs.rm(path.join(this.home,one),{force:true}).catch(()=>{});
  return file;
 }
}

class Downloads{
 /** @param library {open(server,pin,how), send(server,path,init), gather(server), nameOf(server)}   @param fetch this computer's own, with no one's cookies
  *  @param folder () => where a file that stays on this computer goes */
 constructor({home,account,library,fetch,folder,tools,node=process.execPath,wait=ms=>ms}){
  Object.assign(this,{home:path.join(home,'downloads'),account,library,fetch,folder,node,wait,tools:tools||new Tools({home:path.join(home,'tools'),fetch})});
  this.jobs=new Map();this.running=new Map();this.whose=null;this.writing=Promise.resolve();
 }
 get root(){return path.join(this.home,crypto.createHash('sha256').update(String(this.account())).digest('hex').slice(0,24));}
 dir(job){return path.join(this.root,job.id);}
 busy(){return this.running.size>0;}

 // ── the records ──
 async load(){
  if(this.whose===this.account())return;
  this.stop();this.whose=this.account();this.jobs.clear();
  let held=[];try{held=JSON.parse(await fs.readFile(path.join(this.root,'jobs.json'),'utf8'));}catch{/* None yet. */}
  for(const job of Array.isArray(held)?held:[]){if(['running','storing'].includes(job.state))job.state='queued';this.jobs.set(job.id,job);}
  const names=new Set([...this.jobs.keys(),'jobs.json']);
  for(const name of await fs.readdir(this.root).catch(()=>[]))if(!names.has(name))await fs.rm(path.join(this.root,name),{recursive:true,force:true}).catch(()=>{});
  this.pump();
 }
 save(){
  const root=this.root;
  return this.writing=this.writing.catch(()=>{}).then(async()=>{
   if(this.whose!==this.account())return;
   await fs.mkdir(root,{recursive:true,mode:0o700});
   const next=path.join(root,'jobs.json.'+crypto.randomUUID());await fs.writeFile(next,JSON.stringify([...this.jobs.values()]),{mode:0o600});await fs.rename(next,path.join(root,'jobs.json'));
  });
 }
 set(job,more){Object.assign(job,more,{updated:Date.now()/1000});return this.save();}
 /** The app closes, or another account signs in. What was begun carries on at the next start. */
 stop(){for(const one of this.running.values())one.abort();this.running.clear();}
 async wipe(){this.stop();this.jobs.clear();this.whose=null;await this.writing.catch(()=>{});await fs.rm(this.home,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}

 // ── what the page asks ──
 async call(name,...args){
  await this.load();
  if(name==='able')return {video:this.tools.able};
  if(name==='list')return [...this.jobs.values()].map(job=>Object.fromEntries(PUBLIC.map(key=>[key,job[key]??null])));
  if(name==='add')return this.add(args[0]||{});
  const job=this.jobs.get(String(args[0]));if(!job)throw refused('That download is no longer here.');
  if(name==='pause'&&OPEN.includes(job.state))return this.halt(job,{state:'paused',note:null});
  if(name==='resume'&&job.state==='paused'){await this.set(job,{state:'queued',note:null,error:null});return this.pump();}
  if(name==='cancel'&&OPEN.includes(job.state)){await this.halt(job,{state:'cancelled'});return this.clean(job);}
  if(name==='remove'&&!OPEN.includes(job.state)){this.jobs.delete(job.id);await this.clean(job);return this.save();}
 }
 async add({url,server=''}){
  const source=String(url||'').trim().slice(0,4096),kind=kindOf(source);
  if(kind==='video'&&!this.tools.able)throw refused('Video links cannot be downloaded on this computer yet. Choose a server under Download on.');
  const now=Date.now()/1000,name=kind==='http'?clean(decodeURIComponent((()=>{try{return new URL(source).pathname.split('/').pop();}catch{return '';}})().replace(/%(?![\da-f]{2})/gi,'%25'))):'Video';
  const job={id:crypto.randomUUID(),kind:'device',way:kind,source,server:String(server||''),sends:Boolean(server),ups:[],label:name,library:kind==='video'?isMusic(source)?'music':'movies':libraryOf(name)||'movies',
   state:'queued',phase:'',progress:null,bytes:0,total:null,files:[],items:[],error:null,note:null,created:now,updated:now};
  this.jobs.set(job.id,job);
  const past=[...this.jobs.values()].filter(one=>!OPEN.includes(one.state)).sort((a,b)=>b.updated-a.updated);
  for(const old of past.slice(KEPT))this.jobs.delete(old.id);
  await this.save();this.pump();
  return Object.fromEntries(PUBLIC.map(key=>[key,job[key]??null]));
 }
 async halt(job,more){const work=this.running.get(job.id);this.running.delete(job.id);work?.abort();await work?.ended;await this.set(job,more);this.pump();}
 clean(job){return fs.rm(this.dir(job),{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}

 // ── the work ──
 pump(){
  for(const job of this.jobs.values()){
   if(this.running.size>=AT_ONCE)return;
   if(job.state!=='queued'||this.running.has(job.id))continue;
   const work=new AbortController();this.running.set(job.id,work);
   work.ended=this.work(job,work.signal).catch(async error=>{
    if(work.signal.aborted||error.stopped)return;
    if(error.waits)return this.set(job,{state:'paused',note:error.waits});
    const full=error.code==='ENOSPC';
    await this.set(job,{state:'failed',error:full?'This computer has no room left for it.':error.said?error.message:'This download failed.'});
    if(!full)await this.clean(job);
   }).catch(()=>{}).finally(()=>{if(this.running.get(job.id)===work){this.running.delete(job.id);this.pump();}});
  }
 }
 async work(job,signal){
  await fs.mkdir(this.dir(job),{recursive:true,mode:0o700});
  if(!job.got){
   await this.set(job,{state:'running',phase:'Downloading.',note:null});
   const files=job.way==='video'?await this.video(job,signal):[await this.link(job,signal)];
   const items=[];
   for(const name of files)items.push({name,size:(await fs.stat(path.join(this.dir(job),name))).size,state:'waiting',progress:0,converts:false});
   if(items.some(one=>!one.size))throw refused('The source sent an empty file.');
   await this.set(job,{got:true,items,library:libraryOf(files[0]),...(files.length===1?{label:files[0].replace(/\.\w+$/,'')}:{})});
  }
  return job.server?this.store(job,signal):this.keep(job);
 }
 /** It stays on this computer, among the person's own downloads, and never over another file. */
 async keep(job){
  const folder=this.folder();await fs.mkdir(folder,{recursive:true});
  for(const item of job.items){
   if(item.state==='ready')continue;
   const {name,ext}=path.parse(item.name);let to;
   for(let n=1;;n++){to=path.join(folder,n===1?item.name:name+' ('+n+')'+ext);if(!await fs.access(to).then(()=>true,()=>false))break;}
   const from=path.join(this.dir(job),item.name);
   await fs.rename(from,to).catch(async error=>{if(error.code!=='EXDEV')throw error;await fs.copyFile(from,to,require('node:fs').constants.COPYFILE_EXCL);await fs.rm(from);});
   item.state='ready';await this.save();
  }
  await this.set(job,{state:'done',progress:100,note:'Saved in '+path.basename(folder)+' on this computer'});await this.clean(job);
 }

 /** A link to a file. The line may drop: it asks only for the rest, as long as the source still has the same file. */
 async link(job,signal){
  const part=path.join(this.dir(job),'.part');
  for(let tries=0;;){
   const had=(await fs.stat(part).catch(()=>null))?.size||0;
   try{
    const resumes=had>0&&job.tag;
    const answer=await this.fetch(job.source,{signal,redirect:'follow',headers:resumes?{Range:'bytes='+had+'-','If-Range':job.tag}:{}});
    if(answer.status===416&&had&&had===job.total)break;
    if(answer.status>=500||answer.status===429)throw Object.assign(Error(),{again:true});
    if(!answer.ok||!answer.body)throw refused(answer.status===404||answer.status===410?'There is nothing at that link.':answer.status===401||answer.status===403?'The source refused this computer.':'The source could not give that file.');
    const type=(answer.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
    if(/^(text\/html|application\/xhtml\+xml)$/.test(type)){void answer.body.cancel().catch(()=>{});throw refused('That link opens a page, not a file.');}
    const name=nameFrom(answer,job.source),library=libraryOf(name);
    if(!library){void answer.body.cancel().catch(()=>{});throw refused('That is not a kind of file Media can hold.');}
    const more=answer.status===206,length=Number(answer.headers.get('content-length'))||0,from=more?had:0;
    const tag=answer.headers.get('etag');
    await this.set(job,{name,library,label:name.replace(/\.\w+$/,''),bytes:from,total:length?from+length:null,tag:tag&&!tag.startsWith('W/')?tag:answer.headers.get('last-modified')||null});
    if(job.total>SIZE_LIMIT)throw refused('That file is too large.');
    const count=new Transform({transform:(chunk,_,done)=>{
     job.bytes+=chunk.length;tries=0;if(job.total)job.progress=Math.min(100,job.bytes/job.total*100);
     done(job.bytes>SIZE_LIMIT?refused('That file is too large.'):null,chunk);}});
    await pipeline(Readable.fromWeb(answer.body),count,createWriteStream(part,{flags:more?'a':'w',mode:0o600}),{signal});
    if(job.total&&job.bytes<job.total)throw Object.assign(Error(),{again:true});
    break;
   }catch(error){
    if(signal.aborted)throw stopped();
    if(error.said||error.code==='ENOSPC'||++tries>6)throw error.said||error.code==='ENOSPC'?error:refused('The source stopped answering.');
    await pause(this.wait(Math.min(30000,2000*2**(tries-1))),signal);
   }
  }
  const name=job.name;await fs.rename(part,path.join(this.dir(job),name));return name;
 }

 /** A video or music link, by the same program a server uses and the same choices of picture and sound. */
 async video(job,signal){
  const told=(what,bytes)=>{job.phase='Getting ready for video links.';job.bytes=0;job.updated=Date.now()/1000;};
  const tool=await this.tools.get('yt-dlp',got=>told('yt-dlp',got),signal),ffmpeg=await this.tools.get('ffmpeg',got=>told('ffmpeg',got),signal);
  const music=isMusic(job.source),list=isList(job.source),dir=this.dir(job);
  await this.set(job,{phase:'Downloading.'});
  const argv=['--ignore-config','--no-update','--no-js-runtimes','--js-runtimes','node:'+this.node,'--ffmpeg-location',ffmpeg,'--no-warnings','--newline','--no-mtime','--windows-filenames','--retries','3',
   '--match-filters','!is_live','--max-filesize',String(SIZE_LIMIT),'--paths',dir,'-o',(list?'%(playlist_index)03d ':'')+'%(title).150B.%(ext)s',
   '--progress','--progress-template','download:#P %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s',
   '--print','before_dl:#T %(playlist_title|)j %(title)j','--no-simulate',
   ...(list?['--yes-playlist','--ignore-errors','--playlist-items',':'+TRACKS]:['--no-playlist']),
   '-f',music?'bestaudio[ext=m4a]/bestaudio[ext=mp3]':'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',...(music?[]:['--merge-output-format','mp4']),'--',job.source];
  const number=text=>{const value=Number(text);return Number.isFinite(value)&&value>0?value:0;};
  let stage=0,before=0,last=0,error='';
  const line=text=>{
   if(text.startsWith('#T ')){const found=/^#T (null|"(?:[^"\\]|\\.)*"|) (.*)$/.exec(text);try{job.label=JSON.parse(found[1]||'null')||JSON.parse(found[2])||job.label;}catch{/* It keeps its name. */}return;}
   if(text.startsWith('ERROR:'))error=text;
   if(!text.startsWith('#P '))return;
   const [,got,total,about]=text.split(' ').map(number),whole=total||about;
   // The picture comes first, then its sound: one bar for both, which never goes back.
   if(got<last){stage++;before+=last;}last=got;
   job.bytes=before+got;job.total=null;
   if(whole&&!list)job.progress=Math.max(job.progress||0,Math.min(99,music?got/whole*100:stage?92+got/whole*7:got/whole*92));
   job.updated=Date.now()/1000;
  };
  const env={...process.env,ELECTRON_RUN_AS_NODE:'1',PYTHONIOENCODING:'utf-8'};delete env.LD_LIBRARY_PATH;delete env.NODE_OPTIONS;
  const ended=await new Promise((done,fail)=>{
   const windows=process.platform==='win32',child=spawn(tool,argv,{cwd:dir,env,windowsHide:true,detached:!windows,stdio:['ignore','pipe','pipe']});
   // With everything it started: what joins the files is a program of its own.
   const end=()=>{try{if(windows)spawn('taskkill',['/pid',String(child.pid),'/T','/F'],{windowsHide:true});else process.kill(-child.pid,'SIGTERM');}catch{/* It has ended. */}};
   if(signal.aborted)end();signal.addEventListener('abort',end,{once:true});
   for(const stream of [child.stdout,child.stderr]){let rest='';stream.setEncoding('utf8');stream.on('data',data=>{const lines=(rest+data).split(/\r?\n/);rest=lines.pop().slice(-8192);lines.forEach(line);});stream.on('end',()=>line(rest));}
   child.on('error',()=>fail(refused('What downloads video links could not be started on this computer.')));
   child.on('close',code=>{signal.removeEventListener('abort',end);done(code);});
  });
  if(signal.aborted)throw stopped();
  const files=(await fs.readdir(dir)).filter(name=>KINDS[music?'music':'movies'].test(name)&&!/\.f\d+\.\w+$/.test(name)).sort();
  if(!files.length||ended&&!list)throw refused(/not a bot|Sign in to confirm/i.test(error)?'The source asked this computer to prove it is not a robot. Try again later.'
   :/Private video|unavailable|removed|members-only|not available/i.test(error)?'That video is not available.':'That video could not be downloaded.');
  return files;
 }

 // ── on to the e-server ──
 async store(job,signal){
  await this.set(job,{state:'storing',phase:'Uploading.',bytes:0,total:job.items.reduce((sum,one)=>sum+one.size,0),note:null});
  const sent=()=>{job.bytes=job.items.reduce((sum,one)=>sum+(one.state==='ready'?one.size:one.sent||0),0);job.progress=job.total?job.bytes/job.total*100:0;job.updated=Date.now()/1000;};
  for(let wait=2000;;){
   try{
    await this.reach(job);job.phase='Uploading.';
    for(const item of job.items)if(item.state!=='ready'){item.state='uploading';await this.send(job,item,signal,()=>{wait=2000;sent();});sent();}
    break;
   }catch(error){
    if(signal.aborted)throw stopped();
    if(error.said||error.waits||error.code==='ENOENT')throw error.code==='ENOENT'?refused('The downloaded file is no longer on this computer.'):error;
    // The line, not the file.
    job.phase='Waiting for the connection.';await this.save();await pause(this.wait(wait),signal);wait=Math.min(30000,wait*2);
   }
  }
  await this.set(job,{state:'done',progress:100,phase:''});await this.clean(job);
  void Promise.resolve(this.library.gather(job.server)).catch(()=>{});
 }
 /** The server lets this person in; one that sleeps is woken. A PIN is only ever asked for by the page. */
 async reach(job){
  const name=this.library.nameOf(job.server),{access}=await this.library.open(job.server,null,{full:true,wake:true});
  if(access==='full')return;
  if(access==='pin')throw Object.assign(Error(),{waits:'Downloaded. '+name+' needs its PIN before this can be added'});
  if(access==='signin')throw Object.assign(Error(),{waits:'Downloaded. Sign in again to add it to '+name});
  if(access==='refused')throw refused('Your account cannot open '+name+'.');
  throw Error(access);
 }
 async ask(job,where,init={},{signal,timeout=20000}={}){
  const answer=await this.library.send(job.server,'/api/media/uploads'+where,{method:'POST',...init,signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(timeout)])});
  const data=await answer.json().catch(()=>({}));
  if(answer.ok)return data;
  const said=data.detail?.message||(typeof data.detail==='string'?data.detail:'');
  if(data.detail?.code==='upload_held')throw Object.assign(Error(),{waits:'Paused by an admin'});
  if(answer.status===401||answer.status===421||answer.status===429||answer.status===408||answer.status>=500)throw Error('status '+answer.status);
  throw Object.assign(refused(said||'The server refused this file.'),{gone:answer.status===404||answer.status===410});
 }
 async send(job,item,signal,moved){
  const json=value=>({headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  const begin=async()=>{const {id,partSize,partCount,parts=[]}=await this.ask(job,'',json({path:libraryOf(item.name)+'/'+crypto.randomUUID()+'/'+item.name,size:item.size}),{signal});item.up={id,partSize,partCount,parts};job.ups.push(id);await this.save();};
  const file=await fs.open(path.join(this.dir(job),item.name));
  try{
   for(let again=false;;){
    try{
     if(!item.up)await begin();
     const {id,partSize,partCount,parts}=item.up,left=[];
     const size=number=>number<partCount?partSize:item.size-partSize*(partCount-1);
     const count=()=>{item.sent=parts.reduce((sum,number)=>sum+size(number),0);item.progress=item.sent/item.size*100;moved();};
     for(let number=1;number<=partCount;number++)if(!parts.includes(number))left.push(number);
     count();let broken=null;
     await Promise.all(Array.from({length:PARTS},async()=>{
      while(left.length&&!broken&&!signal.aborted){
       const number=left.shift(),body=Buffer.alloc(size(number));
       try{
        await file.read(body,0,body.length,(number-1)*partSize);
        await this.ask(job,'/'+id+'?partNumber='+number,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body},{signal,timeout:PART_TIMEOUT});
        parts.push(number);count();await this.save();
       }catch(error){broken??=error;}
      }
     }));
     if(signal.aborted)throw stopped();
     if(broken)throw broken;
     const {key}=await this.ask(job,'/'+id+'/complete',{},{signal,timeout:120000});
     const library=libraryOf(item.name);Object.assign(item,{state:'ready',key,progress:100,up:null});
     job.files.push({key,path:item.name,library});await this.save();return;
    }catch(error){if(!error.gone||again)throw error;again=true;item.up=null;}  // the server has let go of it: once more, from the start
   }
  }finally{await file.close();}
 }
}
module.exports={Downloads,Tools,clean,kindOf,libraryOf};
