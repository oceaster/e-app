'use strict';
// THE APP'S OWN MEDIA AND MESSAGES (Owen, 2026-12-31): every e-server's, in one place.
//
// This is the main process's half. It keeps what was read of each server, private to the signed-in
// account; it holds each server's PIN session in that server's own Electron session, the one its window
// uses; and it serves the library's pages and plays its files under `easter-library://app`. The pages
// (desktop/library) name a server and a path. They are never given the Company session or a cookie, and
// a server is only ever asked for the paths below.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {HEADER,CLIENT}=require('./security.cjs');
const {REQUEST_HEADER}=require('./bridge.cjs');
const SCHEME='easter-library',ORIGIN=SCHEME+'://app';
const TIMEOUT=20000,SEND_TIMEOUT=120000,PART_TIMEOUT=30*60000;
//: What is played or shown straight from a server. Images & Videos are never among them.
const PLAYED=/^\/(?:api\/media\/(?:download-stream|subtitles\/\d+)|v1\/browser\/messages\/(?:file|voice)\/\d+)$/;
const PICTURE=/^\/(?:api\/media\/(?:art|covers)\/[A-Za-z0-9]+\/[A-Za-z0-9._-]+|profiles\/avatar\/[\w-]+)$/;
const SHOWN=/^(?:(?:image|audio|video)\/[\w.+-]+|text\/(?:vtt|plain)|application\/(?:pdf|ogg))\b/;
const TYPES={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
// No inline script and no other origin: the pages are this app's files, whatever a server puts in them.
const POLICY="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; frame-src 'self'; form-action 'none'; base-uri 'none'";
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
/** Whether a stream's key is one this library holds. */
const kept=key=>/^instances\/[^/]+\/media\/(?:movies|music)\//.test(String(key||''));

class Library{
 /** @param rows () => [{origin,name,manages}]   @param whole () => whether that is the whole list, freshly answered   @param sessionFor (origin) => that server's Electron session
  *  @param bind (origin, session) => bridge.bindSession's answer   @param wake (origin) => Promise<boolean>
  *  @param seal {seal(text)=>Buffer, open(Buffer)=>text} or null when this computer has no keyring */
 constructor({home,account,rows,whole=()=>true,sessionFor,bind,wake,token,seal}){
  Object.assign(this,{home:path.join(home,'library'),account,rows,whole,sessionFor,bind,wake,token,seal});
  this.slots=[];this.held=new Map();this.mine=new Set();this.opening=null;this.carried=new Map();this.visits=null;this.fetching=null;
 }
 slot(server){let at=this.slots.indexOf(server);if(at<0)at=this.slots.push(server)-1;return at;}
 nameOf(server){return this.rows().find(row=>row.origin===server)?.name||'Your e-server';}
 known(server){return this.rows().some(row=>row.origin===server);}
 async send(server,where,{timeout=TIMEOUT,headers={},...init}={}){
  if(!this.known(server))throw Error('This e-server is not on your account.');
  const carried=this.carried.get(server);
  const answer=await (carried||this.sessionFor(server)).fetch(server+where,{credentials:'include',cache:'no-store',...init,
   headers:{...headers,[HEADER]:CLIENT,[REQUEST_HEADER]:'1'},signal:init.signal||AbortSignal.timeout(timeout)});
  if(carried&&answer.status===401)this.carried.delete(server);
  return answer;
 }
 /** Its window begins at the PIN again, and what is playing from it here goes on with the PIN session it has. */
 carry(server,own){this.carried.set(server,own);}

 // ── what is kept ──
 file(server,account=this.account()){return path.join(this.home,hash(String(account)).slice(0,24),hash(server).slice(0,24));}
 async read(server){
  const mark=this.account()+'\0'+server;
  if(this.held.has(mark))return this.held.get(mark);
  let doc=null;
  try{
   const data=await fs.readFile(this.file(server));
   doc=JSON.parse(data[0]===123?data.toString():this.seal.open(data));if(doc.v!==1)doc=null;
  }catch{/* Nothing is kept yet, or not by this keyring. */}
  this.held.set(mark,doc);return doc;
 }
 async keep(server,doc){
  const account=this.account();this.held.set(account+'\0'+server,doc);
  // Without a keyring, conversations stay in memory: the disk gets the lists of films and songs alone.
  const data=this.seal?this.seal.seal(JSON.stringify(doc)):Buffer.from(JSON.stringify({...doc,messages:null}));
  const file=this.file(server,account);
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const next=file+'.'+crypto.randomUUID();await fs.writeFile(next,data,{mode:0o600});await fs.rename(next,file);
 }
 /** Signing out takes everything along, pictures too. */
 async wipe(){this.stop();await this.downloads?.wipe();this.held.clear();this.mine.clear();this.carried.clear();(await this.opening)?.bound.clear();await fs.rm(this.home,{recursive:true,force:true}).catch(()=>{});}
 async servers(){
  const rows=this.rows();
  // What was kept of a server this person has left goes with it.
  const names=new Set(rows.map(row=>path.basename(this.file(row.origin)))),folder=path.dirname(this.file(''));
  if(this.whole())for(const name of await fs.readdir(folder).catch(()=>[]))if(!names.has(name.split('.')[0]))await fs.rm(path.join(folder,name),{force:true});
  return Promise.all(rows.map(async row=>({server:row.origin,slot:this.slot(row.origin),name:row.name,manages:row.manages===true,doc:await this.read(row.origin)})));
 }

 // ── being let in, asking, and reading a server again (desktop/library/door.mjs) ──
 door(){
  return this.opening||=import('./library/door.mjs').then(({createDoor,createVisits})=>{
   this.visits=createVisits(server=>this.gather(server));
   return createDoor({known:server=>this.known(server),wake:server=>this.wake(server),bind:server=>this.bind(server,this.sessionFor(server)),
    // A PIN given in an earlier run of the app is not one given now (main.cjs, connect).
    first:async server=>{if(this.mine.has(server))return;this.mine.add(server);await this.sessionFor(server).cookies.remove(server,'sec_session').catch(()=>{});},
    send:async(server,where,{method='GET',type='',body,company=false}={})=>{
     const sent=body===undefined||typeof body==='string'?body:Buffer.from(body);
     const answer=await this.send(server,where,{method,body:sent,timeout:!sent||typeof sent==='string'?TIMEOUT:method==='PUT'&&where.startsWith('/api/media/uploads/')?PART_TIMEOUT:SEND_TIMEOUT,
      headers:{...(type?{'Content-Type':type}:{}),...(company?{Authorization:'Bearer '+this.token()}:{})}});
     return {status:answer.status,body:await answer.text()};
    }});
  });
 }
 async open(...args){return (await this.door()).open(...args);}
 async ask(...args){return (await this.door()).ask(...args);}
 gather(server){
  const account=this.account();
  return this.fetching=(this.fetching||Promise.resolve()).catch(()=>{}).then(async()=>{
   const {collect}=await import('./library/collect.mjs'),previous=await this.read(server);
   const doc=await collect({server,previous,get:async where=>{
    const answer=await this.send(server,where);if(!answer.ok)throw Error('This e-server answered '+answer.status+'.');return answer.json();
   }});
   if(this.account()!==account)return null;
   await this.keep(server,doc);void this.pictures(server,doc.pictures);
   return doc;
  });
 }
 /** Its own window is open: the PIN was given there, and what is on it is read now and then. */
 async visited(server){this.carried.delete(server);this.mine.add(server);const door=await this.door();door.bound.add(server);this.visits.start(server);}
 /** Its window begins at the PIN again (forgetPin): the library has to be let in again too. */
 async left(server){(await this.door()).bound.delete(server);}
 stop(){this.visits?.stop();}

 // ── pictures: posters, covers and faces, once for every server ──
 pictureFile(where){return path.join(this.home,'pictures',hash(where));}
 async picture(where,servers){
  const file=this.pictureFile(where);
  try{const data=await fs.readFile(file),at=data.indexOf(10);return {type:data.subarray(0,at).toString(),data:data.subarray(at+1)};}catch{/* Not here yet. */}
  for(const server of servers){
   try{
    const answer=await this.send(server,where),type=answer.headers.get('content-type')||'';
    if(!answer.ok||!/^image\//.test(type))continue;
    const data=Buffer.from(await answer.arrayBuffer());
    await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
    const next=file+'.'+crypto.randomUUID();await fs.writeFile(next,Buffer.concat([Buffer.from(type+'\n'),data]),{mode:0o600});await fs.rename(next,file);
    return {type,data};
   }catch{/* The next one may have it. */}
  }
  return null;
 }
 async pictures(server,wanted){
  const left=[...wanted||[]];
  await Promise.all([1,2,3].map(async()=>{for(let where;(where=left.shift());)if(PICTURE.test(where)&&!await fs.access(this.pictureFile(where)).then(()=>true,()=>false))await this.picture(where,[server]);}));
 }

 // ── the pages, and what they play ──
 async handle(request){
  const url=new URL(request.url),where=decodeURIComponent(url.pathname);
  if(url.host!=='app'||!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
  const at=/^\/at\/(\d+)(\/.*)$/.exec(where);
  if(at)return this.play(this.slots[Number(at[1])],at[2],url,request);
  if(PICTURE.test(where)){
   const found=await this.picture(where,[...(await this.door()).bound]);
   return found?new Response(found.data,{headers:{'content-type':found.type,'x-content-type-options':'nosniff','cache-control':'private, max-age=3600'}}):new Response(null,{status:404});
  }
  const own=where.startsWith('/library/'),root=path.join(__dirname,own?'library':'vendor/library');
  const file=path.normalize(path.join(root,own?where.slice(9):where)),type=TYPES[path.extname(file)];
  if(!file.startsWith(root+path.sep)||!type)return new Response(null,{status:404});
  try{return new Response(await fs.readFile(file),{headers:{'content-type':type,'content-security-policy':POLICY,'x-content-type-options':'nosniff','cache-control':'no-cache'}});}
  catch{return new Response(null,{status:404});}
 }
 async play(server,where,url,request){
  const query=url.searchParams;
  if(!server||!PLAYED.test(where)||where.startsWith('/api/media/')&&(!kept(query.get('key'))||query.has('save')))return new Response(null,{status:404});
  const headers={};for(const name of ['range','if-range'])if(request.headers.get(name))headers[name]=request.headers.get(name);
  let answer;try{answer=await this.send(server,where+url.search,{headers,signal:request.signal});}catch{return new Response(null,{status:502});}
  const type=answer.headers.get('content-type')||'',out={'x-content-type-options':'nosniff','cache-control':'no-store','content-type':SHOWN.test(type)?type:'application/octet-stream'};
  // Nothing a server sends may act as a page here.
  if(!/^application\/pdf\b/.test(type))out['content-security-policy']="default-src 'none'; sandbox";
  for(const name of ['content-length','content-range','accept-ranges','content-disposition'])if(answer.headers.get(name))out[name]=answer.headers.get(name);
  return new Response(answer.body,{status:answer.status,headers:out});
 }

 /** What the pages may have done for them (desktop/library/core.mjs). */
 call(name,args){
  if(name==='servers')return this.servers();
  if(name==='open')return this.open(String(args[0]),args[1]?String(args[1]).slice(0,64):null,args[2]||{});
  if(name==='ask')return this.ask(String(args[0]),args[1],args[2]||{});
  if(name==='gather')return this.gather(String(args[0]));
  if(name==='downloads'&&this.downloads)return this.downloads.call(String(args[0]),...args.slice(1));
  throw Error('Unknown library action.');
 }
}
module.exports={Library,SCHEME,ORIGIN,POLICY};
