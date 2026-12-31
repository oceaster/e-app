// BEING LET IN TO A SERVER, and what the library may ask it. The same on a computer and on a phone:
// `send` is the app's own request to that server, with the cookies of that server's own window.
export const ASKED=/^\/(?:api\/media(?:\/[\w/-]*)?|v1\/browser\/messages\/(?:threads|thread|read|send|react|delete|file|voice|save|expiry)|auth\/session)$/;
const ok=answer=>answer.status>=200&&answer.status<300;
const read=answer=>{try{return JSON.parse(answer.body)||{};}catch{return {};}};

/** @param known (server) => whether it is on this account
 *  @param send (server, path, {method, type, body, company}) => Promise<{status, body}>; `company` adds the account's own session
 *  @param bind (server) => bridge.bindSession's answer   @param wake (server) => Promise<boolean>
 *  @param first (server) => Promise, before anything is asked of it */
export function createDoor({known,send,bind,wake,first=async()=>{}}){
 const bound=new Set();
 const get=(server,path)=>send(server,path,{method:'GET'});
 const post=(server,path,body)=>send(server,path,{method:'POST',type:'application/json',body:JSON.stringify(body)});
 async function state(server){
  const answer=await get(server,'/auth/session');
  if(answer.status===421)throw Object.assign(Error('asleep'),{asleep:true});
  if(!ok(answer))throw Error('This e-server did not answer.');
  return read(answer);
 }
 async function enter(server,pin,{quiet,full}){
  let now=await state(server);
  if(!now.alive&&pin){
   const give=resume=>post(server,'/auth',{pin:String(pin),...(resume?{resume:true}:{})}).then(read);
   let answer=await give(now.resumable);if(answer.expired)answer=await give(false);
   if(!answer.ok)return {access:'pin',block:Number(answer.block)||0};
   bound.delete(server);now={alive:true};
  }
  if(!now.alive){
   // A server without a PIN lets this in by itself, and one that has its PIN on answers nothing.
   await get(server,'/api/media/capabilities').catch(()=>{});
   now=await state(server);if(now.alive)bound.delete(server);
  }
  if(now.alive){
   if(!bound.has(server)){
    const answer=await bind(server);
    if(!answer.ok)return {access:answer.status===401||answer.error==='company_sign_in_required'?'signin':answer.status===403?'refused':'offline'};
    bound.add(server);
   }
   return {access:'full'};
  }
  if(quiet||full)return {access:'pin'};
  const answer=await send(server,'/auth/media',{method:'POST',company:true}),said=read(answer);
  return {access:ok(answer)&&said.ok?'media':said.error==='refused'?'refused':said.error==='company_sign_in_required'?'signin':'pin'};
 }
 return {bound,
  async open(server,pin=null,{quiet=false,full=false,wake:chosen=false}={}){
   if(!known(server))return {access:'refused'};
   await first(server);
   try{return await enter(server,pin,{quiet,full});}
   catch(error){
    if(error.asleep&&chosen){
     if(!await wake(server))return {access:'asleep'};
     // The address follows the server by a moment.
     for(let i=0;i<20;i++){try{return await enter(server,pin,{quiet,full});}catch{await new Promise(done=>setTimeout(done,1500));}}
    }
    return {access:error.asleep?'asleep':'offline'};
   }
  },
  /** One of the library's own questions. */
  async ask(server,where,{method='GET',type='',body}={}){
   const url=new URL(String(where),server);
   if(url.origin!==new URL(server).origin||!ASKED.test(url.pathname))throw Error('The library does not ask that.');
   return send(server,url.pathname+url.search,{method,type:String(type||''),body:body??undefined});
  }};
}

/** A server whose own window is open is read now and then; `gather` rejects while its PIN is still asked. */
export function createVisits(gather,{again=10*60*1000}={}){
 let timer=null;
 const stop=()=>{clearTimeout(timer);timer=null;};
 return {stop,start(server){
  stop();
  let left=6,mine;
  const run=async()=>{
   let wait=again;try{await gather(server);left=6;}catch{if(--left>0)wait=20000;}
   if(timer===mine)timer=mine=setTimeout(run,wait);
  };
  timer=mine=setTimeout(run,3000);timer.unref?.();
 }};
}
