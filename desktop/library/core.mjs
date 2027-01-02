// THE LIBRARY OVER EVERY E-SERVER: which servers there are, what was kept of each, who may be asked
// now, and the answer to anything e-server's Media and Messages pages ask. No page and no platform
// here: `call` is the app around it (what the main process, or Android's host, does for us) and
// `askPin` is the pad.
import {expire,letters} from './collect.mjs';
import {createMessages,hasMusic,keeperOf,media} from './merge.mjs';
// Why a server cannot be used at once, as its conversations and films say it.
const AWAY={asleep:'Server sleeping',pin:'PIN needed',refused:'No access',signin:'Sign in again',offline:'Not reachable'};
const FRESH=5*60*1000,LETTERS=8000,FILE_LIMIT=32*1024*1024;
const ok=(body,status=200)=>({status,body});
const no=(status,detail)=>({status,body:{detail}});

export function createLibrary({call,askPin,notice=()=>{},now=Date.now,here='this computer'}){
 let servers=[],slotOf=new Map();
 const access=new Map(),states=new Map(),asking=new Set(),declined=new Set(),opening=new Map(),listeners=new Set(),playingFrom=new Map();
 let pads=Promise.resolve();
 const slot={pack:(server,id)=>id*1000+slotOf.get(server),open:id=>({server:servers.find(one=>one.slot===id%1000)?.server,id:Math.floor(id/1000)})};
 const find=server=>servers.find(one=>one.server===server);
 const nameOf=server=>find(server)?.name||'e-server';
 const docs=()=>servers.map(one=>one.doc).filter(Boolean);
 const changed=what=>{for(const run of listeners)run(what);};
 const level=server=>{const held=access.get(server);return held&&now()-held.at<FRESH?held.level:'';};
 const live=server=>access.get(server)?.level==='full';
 let wakingNow='';
 /** Null while a server can be used, or not known yet. `full` is for its messages: a server that plays without its
  *  PIN does not show those. `busy`: somebody chose something on it, and it is on its way. */
 function away(server,full=false){
  if(asking.has(server))return {kind:'busy',busy:true,words:wakingNow===server?'Waking…':states.get(server)==='open'?'Loading…':'Connecting…'};
  const state=states.get(server),kind=full&&state==='media'?'pin':state;
  return AWAY[kind]?{kind,busy:false,words:AWAY[kind]}:null;
 }
 const chats=createMessages(slot,nameOf,live,server=>away(server,true));
 const serverOf=key=>keeperOf(docs(),key)?.server||null;

 const stale=doc=>{if(doc?.messages)doc.messages=expire(doc.messages,now());};
 function take(list){
  // What was read or written on this page since is newer than the copy the app holds.
  for(const one of list){const here=find(one.server);if(here?.doc&&here.doc.at>=(one.doc?.at||0))one.doc=here.doc;stale(one.doc);}
  servers=list;slotOf=new Map(list.map(one=>[one.server,one.slot]));for(const server of access.keys())if(!slotOf.has(server))access.delete(server);
 }
 function settle(server,answer){
  if(answer.access==='full'||answer.access==='media'){access.set(server,{level:answer.access,at:now()});declined.delete(server);}
  else access.delete(server);
  states.set(server,answer.access==='full'?'open':answer.access);
  changed('access');
  return answer.access;
 }
 const enough=(server,full)=>{const held=level(server);return held==='full'||held==='media'&&!full;};
 /** Whether this server may be asked now, with the PIN first when it wants one. Never rejects.
  *  @param full more than playing: its lists, ratings and messages.
  *  @param chosen the person asked for this very thing, so a sleeping server is woken for it.
  *  @param timed music: the pad goes away by itself, and the track is passed over. */
 async function ensure(server,{full=false,chosen=true,timed=false}={}){
  if(!find(server))return 'gone';
  if(enough(server,full))return 'open';
  if(!chosen&&declined.has(server))return 'declined';
  const mark=server+(full?'+':'');
  if(!opening.has(mark))opening.set(mark,(async()=>{
   if(chosen){asking.add(server);changed('access');}
   try{
    const found=settle(server,await call('open',server,null,{wake:chosen,full}));
    if(enough(server,full)){notice('');return 'open';}
    if(found==='pin'||found==='media'){
     const turn=pads.then(()=>enough(server,full)?'open':askPin({name:nameOf(server),timed,take:async pin=>{
      const answer=await call('open',server,pin,{full});
      if(answer.access==='pin'){
       const minutes=Math.ceil((answer.block||0)/60);
       throw Error(minutes>0?'PIN entry is temporarily locked. Try again in '+(minutes===1?'a minute':minutes+' minutes')+'.':'Wrong PIN.');
      }
      settle(server,answer);
      if(!enough(server,full))throw Error(why(answer.access,server));
     }}));
     pads=turn.catch(()=>{});
     const ended=await turn;
     if(ended!=='open')declined.add(server);
     return ended;
    }
    if(!chosen)declined.add(server);
    notice(why(found,server));return found;
   }catch{states.set(server,'offline');notice(why('offline',server));if(!chosen)declined.add(server);return 'offline';}
   finally{opening.delete(mark);if(asking.delete(server))changed('access');}
  })());
  const ended=await opening.get(mark);
  if(ended==='open'&&live(server))void gather(server);
  return ended;
 }
 const why=(found,server)=>({asleep:nameOf(server)+' is asleep.',refused:'Your account cannot open '+nameOf(server)+'.',
  signin:'Sign in to your Easter Company account again.'})[found]||nameOf(server)+' could not be reached.';

 const gathered=new Map();
 /** Read a server again and keep what it answers. One at a time for each, and not more than once a minute. */
 function gather(server,{again=false}={}){
  const held=gathered.get(server);
  if(held&&(held.running||!again&&now()-held.at<60000))return held.work;
  const one={at:now(),running:true};
  one.work=call('gather',server).then(doc=>{const row=find(server);if(doc&&row){row.doc=doc;changed('content');}},()=>{}).finally(()=>{one.running=false;});
  gathered.set(server,one);return one.work;
 }
 /** The list, then every server that lets this person in without being asked anything. */
 async function start(){
  api.canDownload=await call('downloads','able').then(Boolean,()=>false);
  take(await call('servers'));changed('content');
  await look();
 }
 /** Which of them can be used now. It wakes none, asks for no PIN, and reads again what has just come within reach. */
 let looking=null;
 function look(){
  return looking||=Promise.all(servers.map(async({server})=>{
   if(opening.has(server)||opening.has(server+'+'))return;
   const was=states.get(server);
   try{
    let answer=await call('open',server,null,{quiet:true,full:true});
    // Its owner may let films and music play without the PIN.
    if(answer.access==='pin')answer=await call('open',server,null,{});
    if(opening.has(server)||opening.has(server+'+'))return;
    if(settle(server,answer)==='full'&&was!=='open')await gather(server);
   }catch{states.set(server,'offline');changed('access');}
  })).finally(()=>{looking=null;});
 }
 async function ask(server,path,init={}){
  const answer=await call('ask',server,path,init);
  if(answer.status===401||answer.status===421){access.delete(server);states.set(server,answer.status===421?'asleep':'pin');changed('access');}
  let body=null;try{body=JSON.parse(answer.body);}catch{/* Not a document. */}
  return {status:answer.status,body:body??{}};
 }
 const post=(method,body)=>({method,type:'application/json',body:JSON.stringify(body)});
 const tell=(server,path,init,full=false)=>enough(server,full)?ask(server,path,init).catch(()=>no(503,'')):Promise.resolve(ok({ok:true}));
 const everyLive=()=>servers.filter(one=>live(one.server)).map(one=>one.server);

 // ── what the Media page asks ──
 // ── what is on its way: on every server that lets us in, and on this device ──
 // A server's own numbers get its slot in front; what this device fetches itself begins with "here".
 const moving=new Map();let landed=null;
 const marked=(server,job)=>({...job,id:slotOf.get(server)+'-'+job.id,where:'on '+nameOf(server)});
 const ours=job=>({...job,id:'here-'+job.id,mine:true,manage:true,where:'on '+here+(job.server?', for '+nameOf(job.server):'')});
 /** One server's list. Asked often only while something moves there, and never waited for long. */
 function listOf(server,kind,idle){
  const mark=server+' '+kind,held=moving.get(mark)||{body:{},at:0,asked:null};moving.set(mark,held);
  if(!held.asked&&now()-held.at>(idle(held.body)?9000:1500))held.asked=ask(server,'/api/media/'+kind).then(got=>{if(got.status===200)held.body=got.body;held.at=now();},()=>{held.at=now();}).finally(()=>{held.asked=null;});
  return Promise.race([held.asked,new Promise(done=>setTimeout(done,held.at?1500:6000))]).then(()=>held.body);
 }
 const everyList=(kind,idle)=>Promise.all(everyLive().map(async server=>[server,await listOf(server,kind,idle)]));
 const soon=server=>{for(const [mark,held] of moving)if(mark.startsWith(server+' '))held.at=0;};
 async function answerMoving(path,query,method,body,raw){
  const [,kind,id='',act='']=/^\/(downloads|uploads)(?:\/([^/]+))?(?:\/([\w-]+))?$/.exec(path)||[];
  const pass=(server,rest,init)=>{soon(server);return ask(server,'/api/media/'+kind+rest+(query.size?'?'+query:''),init);};
  const init=body&&!raw.binary?post(method,body):{method,...(raw.body?{type:raw.type,body:raw.body}:{})};
  if(!id||id==='torrent'){
   if(method==='GET'){
    if(kind==='uploads'){
     const all=await everyList('uploads',one=>!(one.uploads?.length||one.others?.some(up=>!up.key)));
     // What this device downloads and passes on is one thing, and has its row already.
     const passed=new Set((await call('downloads','list').catch(()=>[])).flatMap(job=>job.ups||[]));
     const part=name=>all.flatMap(([server,one])=>(one[name]||[]).filter(up=>!passed.has(up.id)).map(up=>marked(server,up)));
     return ok({uploads:part('uploads'),done:part('done'),others:part('others'),manage:false});
    }
    const mine=await call('downloads','list').catch(()=>[]);
    // What this device has just added to a server is read from there, so that it is in the library too.
    const ended=mine.filter(job=>job.state==='done'&&job.server&&!landed?.has(job.id));
    if(landed)for(const server of new Set(ended.map(job=>job.server)))void gather(server,{again:true});
    landed??=new Set();for(const job of ended)landed.add(job.id);
    const all=await everyList('downloads',one=>!one.downloads?.some(job=>['queued','running','storing','finishing'].includes(job.state)));
    return ok({downloads:[...mine.map(ours),...all.flatMap(([server,one])=>(one.downloads||[]).map(job=>marked(server,job)))]});
   }
   // Something new. One that is tried again goes the way it went before.
   let {here:alone,to}=api.way,again=body?.again||'';
   if(again){alone=again.startsWith('here-');to=alone?(await call('downloads','list')).find(one=>'here-'+one.id===again)?.server||'':bySlot(again);}
   if(kind==='uploads'||id==='torrent')alone=false;
   if(!alone&&!to)return no(422,kind==='uploads'?'Choose the server to add it to.':'A server downloads this. Choose one.');
   // The PIN is given now, while somebody is here, and not when a long download has ended.
   if(to&&await ensure(to,{full:true})!=='open')return no(401,nameOf(to)+' was not opened.');
   if(alone)return call('downloads','add',{url:body.url,server:to}).then(job=>ok({download:ours(job)}),error=>no(422,said(error)));
   const sent=again?post('POST',{url:body.url}):init,got=await pass(to,id&&'/'+id,sent);
   if(got.status<300){if(got.body.download)got.body.download=marked(to,got.body.download);else if(kind==='uploads'&&got.body.id)got.body=marked(to,got.body);}
   return got;
  }
  if(id.startsWith('here-')){
   const name=method==='DELETE'?'remove':act,own=id.slice(5);
   if(name==='resume'){const job=(await call('downloads','list')).find(one=>one.id===own);if(job?.server&&await ensure(job.server,{full:true})!=='open')return no(401,nameOf(job.server)+' was not opened.');}
   return call('downloads',name,own).then(()=>ok({ok:true}),error=>no(422,said(error)));
  }
  const server=bySlot(id);if(!server)return no(404,'That is no longer here.');
  if(!live(server)&&await ensure(server,{full:true})!=='open')return no(401,nameOf(server)+' was not opened.');
  const got=await pass(server,'/'+id.slice(id.indexOf('-')+1)+(act&&'/'+act),init);
  if(act==='complete'&&got.status<300)void gather(server,{again:true});
  return got;
 }
 const bySlot=id=>servers.find(one=>String(one.slot)===String(id).split('-')[0])?.server;
 const said=error=>String(error?.message||error).replace(/^(?:Error invoking remote method [^:]+: )?(?:Error: )?/,'');

 async function answerMedia(path,query,method,body,raw){
  if(/^\/(downloads|uploads)(\/|$)/.test(path))return answerMoving(path,query,method,body,raw);
  const all=docs(),key=query.get('key')||body?.key||'',server=key&&serverOf(key),doc=server&&find(server).doc;
  const at=method+' '+path;
  switch(at){
   case 'GET ':return ok(media.list(all));
   case 'GET /titles':return ok(media.titles(all));
   case 'GET /tracks':return ok(media.tracks(all));
   case 'GET /usage':return ok(media.usage(all));
   case 'GET /choices':return ok(media.choices(all));
   case 'GET /music-taste':return ok(media.tastes(all));
   case 'GET /music-picks':return ok(media.picks(all));
   case 'GET /watching':return ok(media.watching(all));
   case 'GET /capabilities':return ok({upload:true,manage:false});
   case 'GET /conversions':return ok({files:{},behind:[]});
   case 'GET /suggestions':return ok({suggestions:[],pending:0});
   case 'PUT /choices':
    for(const one of all)one.media.choices={...one.media.choices,...body};
    for(const one of everyLive())void tell(one,'/api/media/choices',post('PUT',body),true);
    return ok({ok:true});
   case 'GET /now-playing':{
    playingFrom.clear();
    const lists=await Promise.all(everyLive().map(async one=>{
     const got=await ask(one,'/api/media/now-playing?'+query).catch(()=>null);
     return (got?.body.playing||[]).map(item=>{playingFrom.set(item.device,one);return item;});
    }));
    return ok({playing:lists.flat()});
   }
   case 'POST /now-playing/take':{
    const from=playingFrom.get(body.source);
    return from?ask(from,'/api/media/now-playing/take',post('POST',body)):no(404,'That device is no longer playing it.');
   }
   case 'PUT /now-playing':
    if(body.clear){for(const one of everyLive())void tell(one,'/api/media/now-playing',post('PUT',body),true);return ok({stolen:false});}
    if(!server||!live(server))return ok({stolen:false});
    {
     // Each server knows its own files alone, so it is told of its own part of the queue.
     const queue=(body.queue||[]).filter(one=>serverOf(one)===server);
     return tell(server,'/api/media/now-playing',post('PUT',{...body,queue,at:Math.max(0,queue.indexOf(key))}),true);
    }
  }
  if(!server)return no(404,'That file is no longer here.');
  const passed='/api/media'+path+(query.size?'?'+query:'');
  switch(at){
   case 'GET /audio':case 'GET /subtitles':
    return await ensure(server,{chosen:false})==='open'?ask(server,passed):no(401,'');
   case 'PUT /watching':{
    const rest=(doc.media.watching||[]).filter(one=>one.key!==key),old=(doc.media.watching||[]).find(one=>one.key===key);
    doc.media.watching=[{...old,...body,updated:now()/1000},...rest];
    return tell(server,passed,post('PUT',body));
   }
   case 'DELETE /watching':
    doc.media.watching=(doc.media.watching||[]).filter(one=>one.key!==key);
    return tell(server,passed,{method:'DELETE'});
   case 'POST /watched':case 'POST /music-heard':return tell(server,passed,post('POST',body));
   case 'POST /music-picks':{
    const got=await tell(server,passed,post('POST',body),true),held=(doc.media.picks||[]).find(one=>one.key===key);
    if(held)held.count=(held.count||0)+1;else (doc.media.picks||=[]).push({key,count:1});
    return ok({count:got.body.count??(held?.count||1)});
   }
   case 'PUT /music-taste':{
    if(await ensure(server,{full:true})!=='open')return no(401,'Your rating was not saved: '+nameOf(server)+' was not opened.');
    const got=await ask(server,passed,post('PUT',body));
    if(got.status===200)doc.media.tastes=[...(doc.media.tastes||[]).filter(one=>one.key!==key),...(body.rating?[{key,rating:body.rating,at:now()/1000}]:[])];
    return got;
   }
   case 'DELETE ':{
    if(await ensure(server,{full:true})!=='open')return no(401,'It was not deleted: '+nameOf(server)+' was not opened.');
    const got=await ask(server,'/api/media',post('DELETE',body));
    if(got.status===200)doc.media.objects=doc.media.objects.filter(one=>one.key!==key);
    return got;
   }
  }
  return no(403,'Open '+nameOf(server)+' to do that.');
 }

 // ── what Messages asks ──
 let readAt=0,reading=null,open='';const keeping=new Map();
 /** The chats of every server that lets us in now. The page asks often; the servers are asked less. */
 function readLetters(){
  if(reading||now()-readAt<LETTERS)return;
  readAt=now();
  reading=Promise.all(everyLive().map(async server=>{
   const row=find(server);if(!row?.doc)return;
   const was=JSON.stringify(row.doc.messages);
   const got=await letters(async path=>{const answer=await ask(server,path);if(answer.status!==200)throw Error(String(answer.status));return answer.body;},row.doc.messages,real(open,server)).catch(()=>null);
   if(got){row.doc.messages=got;if(JSON.stringify(got)!==was){changed('messages');clearTimeout(keeping.get(server));keeping.set(server,setTimeout(()=>void gather(server),30000));}}
  })).finally(()=>{reading=null;});
 }
 const real=(thread,server)=>chats.places(docs(),thread).find(one=>one.server===server)?.thread;
 async function answerMessages(path,query,method,body,init){
  if(method==='GET'){
   docs().forEach(stale);readLetters();
   if(path==='/threads'){const list=chats.threads(docs());return list?ok(list):no(503,'No conversations are kept on this device yet.');}
   if(path==='/thread'){open=query.get('thread')||'';const thread=chats.thread(docs(),query.get('thread'));return thread?ok(thread):no(404,'');}
   return no(404,'');
  }
  const thread=body?.thread||query.get('thread')||'',number=body?.message_id??body?.through;
  let server,rest;
  // How long messages are kept is one server's setting: the page names the chat it was chosen in.
  if(path==='/expiry'){
   server=chats.places(docs(),thread)[0]?.server;if(!server)return no(404,'');
   if(await ensure(server,{full:true})!=='open')return no(401,'');
   const got=await ask(server,'/v1/browser/messages/expiry',post('POST',{expiry:body.expiry})),kept=find(server).doc.messages;
   if(got.status===200&&kept?.threads?.[kept.group?.id]){kept.threads[kept.group.id].expiry=got.body.expiry;stale(find(server).doc);readAt=0;changed('messages');}
   return got;
  }
  if(number!==undefined){const one=slot.open(number);server=one.server;rest={...body,...(body.through!==undefined?{through:one.id}:{message_id:one.id})};}
  else {server=chats.places(docs(),thread)[0]?.server;rest={...body};}
  const own=server&&real(thread,server);
  if(!own)return no(404,'');
  if(path==='/read')return live(server)?ask(server,'/v1/browser/messages/read',post('POST',{...rest,thread:own})):ok({ok:true});
  if(init.size>FILE_LIMIT)return no(413,'A file sent from here can be 32 MB at most. Open '+nameOf(server)+' to send a larger one.');
  if(await ensure(server,{full:true})!=='open')return no(401,'It was not sent: '+nameOf(server)+' was not opened.');
  let got;
  if(path==='/file'||path==='/voice'){query.set('thread',own);got=await ask(server,'/v1/browser/messages'+path+'?'+query,{method,type:init.type,body:init.body});}
  else got=await ask(server,'/v1/browser/messages'+path,post(method,{...rest,...(rest.body?{body:api.linked(rest.body)}:{}),thread:own}));
  if(got.body.message){
   // It is in the conversation at once, whatever becomes of the server a moment later.
   const kept=find(server).doc.messages,row=[kept.group,...kept.people].find(one=>one?.id===own),chat=kept.threads[own];
   if(chat&&!chat.messages.some(one=>one.id===got.body.message.id))chat.messages=[...chat.messages,got.body.message];
   if(row)row.last=got.body.message;
   got.body.message={...got.body.message,id:slot.pack(server,got.body.message.id)};
  }
  if(path==='/save'&&got.status===200){const kept=find(server).doc.messages.threads[own]?.messages.find(one=>one.id===rest.message_id);if(kept){if(got.body.saved)kept.saved=kept.file?.media?'media':'chat';else delete kept.saved;}}
  readAt=0;readLetters();
  return got;
 }

 const api={start,look,ensure,gather,docs,serverOf,nameOf,ready:null,here,
  /** Which device fetches what is asked for next, and the server it goes to ('' keeps it on this device). */
  way:{here:false,to:''},canDownload:false,
  refresh:async()=>{take(await call('servers'));changed('content');await look();},
  /** Which server is being woken, as the app says it. */
  waking:server=>{wakingNow=server||'';changed('access');},
  /** Why one file cannot play at once, or null. */
  awayOf:key=>{const server=serverOf(key);return server?away(server):null;},
  /** A conversation was chosen: its server is woken if it sleeps, and what was written there since is read. */
  reach:async thread=>{
   const at=chats.places(docs(),thread);
   if(!at.length||at.some(one=>live(one.server)))return;
   const {server}=at[0];
   if(await ensure(server,{full:true})!=='open')return;
   asking.add(server);changed('access');
   try{await gather(server);}finally{asking.delete(server);changed('content');}
  },
  /** What is said over a conversation whose server is not here, or ''. */
  waiting:thread=>{
   const at=chats.places(docs(),thread);if(!at.length||at.some(one=>!away(one.server,true)))return null;
   const {server}=at[0],{busy,kind}=away(server,true),name=nameOf(server);
   return {busy,words:busy?(wakingNow===server?'Waking '+name+'…':states.get(server)==='open'?'Loading messages from '+name+'…':'Connecting to '+name+'…')
    :({asleep:name+' is asleep.',pin:name+' asks for its PIN.'}[kind]||why(kind,server))+' These are the messages kept here.'};
  },
  servers:()=>servers.map(one=>({server:one.server,name:one.name,asleep:states.get(one.server)==='asleep',away:away(one.server,true),live:live(one.server),at:one.doc?.at||0,media:(one.doc?.media?.objects||[]).length})),
  live:everyLive,
  opening:server=>opening.has(server)||opening.has(server+'+'),
  /** Whether this person is an owner or admin wherever the conversation is. The server decides again. */
  manages:thread=>{const at=chats.places(docs(),thread);return at.length>0&&at.every(one=>find(one.server).manages===true);},
  forget:server=>{access.delete(server);changed('access');},
  /** Whether any other server could play the next track without somebody being asked twice. */
  musicLeft:()=>docs().some(doc=>hasMusic(doc)&&!declined.has(doc.server)),
  on:run=>{listeners.add(run);return()=>listeners.delete(run);},
  /** The address one file is played from: its own server, through the app. */
  address:(server,path)=>'/at/'+slotOf.get(server)+path,
  /** Words with links to something here: each names the server the thing is on. */
  linked:text=>String(text).replace(/\S+\/media(#\S*)/g,(whole,hash)=>{const server=serverOf(new URLSearchParams(hash.slice(1)).get('item')||'');return server?server+'/media'+hash:whole;}),
  /** A message's file, by the merged number and thread the page knows. */
  file:path=>{
   const url=new URL(path,'https://app/'),found=/^\/v1\/browser\/messages\/(file|voice)\/(\d+)$/.exec(url.pathname);
   if(!found)return path;
   const one=slot.open(Number(found[2])),thread=one.server&&real(url.searchParams.get('thread'),one.server);
   if(!thread)return path;
   url.searchParams.set('thread',thread);
   return '/at/'+slotOf.get(one.server)+'/v1/browser/messages/'+found[1]+'/'+one.id+url.search;
  },
  /** Any request of either page. Null: not one of theirs. */
  async answer(address,{method='GET',body=null,type='',size=0}={}){
   const url=new URL(address,'https://app/'),path=url.pathname;
   let sent=null;if(typeof body==='string'&&body)try{sent=JSON.parse(body);}catch{/* A file. */}
   try{
    if(path==='/api/media'||path.startsWith('/api/media/'))return await answerMedia(path.slice(10),url.searchParams,method,sent,{body,type,binary:!sent&&body!=null});
    if(path.startsWith('/v1/browser/messages/'))return await answerMessages(path.slice(20),url.searchParams,method,sent,{type,body,size});
   }catch{return no(503,'That e-server could not be reached.');}
   return no(404,'');
  }};
 return api;
}
