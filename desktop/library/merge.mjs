// EVERY SERVER'S MEDIA AND MESSAGES AS ONE, in the shapes one server answers with. The two front
// ends are e-server's own (desktop/vendor/e-server) and ask what they always ask; the answers are
// made here from the documents the app keeps (collect.mjs), one for each server.
import {homeOf,shortest} from './collect.mjs';
const objects=doc=>doc.media?.objects||[];
const flat=(docs,take)=>docs.flatMap(doc=>take(doc)||[]);

/** The server a file is on, by its key. */
export const keeperOf=(docs,key)=>{const home=homeOf(key);return home?docs.find(doc=>doc.home===home)||null:null;};
export const hasMusic=doc=>objects(doc).some(one=>String(one.path||'').startsWith('music/')||/\/media\/music\//.test(one.key));

export const media={
 list:docs=>({ok:true,objects:flat(docs,objects),cursor:null,manage:false}),
 titles:docs=>{
  const answer={ok:true,pending:0,reason:'',titles:{},shows:{},videos:[]};
  for(const doc of docs){
   const one=doc.media?.titles||{};
   Object.assign(answer.titles,one.titles);answer.videos.push(...(one.videos||[]));
   for(const [id,show] of Object.entries(one.shows||{})){
    const held=answer.shows[id];
    // The same show on two servers is one show, with the seasons of both.
    answer.shows[id]=held?{...held,episodes:{...show.episodes,...held.episodes}}:show;
   }
  }
  return answer;
 },
 tracks:docs=>({ok:true,tracks:Object.assign({},...docs.map(doc=>doc.media?.tracks||{})),choices:{},doubtful:[],unknown:[],pending:0}),
 watching:docs=>({watching:flat(docs,doc=>doc.media?.watching).sort((a,b)=>(b.updated||0)-(a.updated||0))}),
 choices:docs=>Object.assign({},...[...docs].reverse().map(doc=>doc.media?.choices||{})),
 tastes:docs=>({tastes:flat(docs,doc=>doc.media?.tastes)}),
 picks:docs=>({picks:flat(docs,doc=>doc.media?.picks)}),
 usage:docs=>({ok:true,mediaBytes:flat(docs,objects).reduce((sum,one)=>sum+Number(one.size||0),0)}),
};

// ── messages ──
// A person met on several servers is one conversation; each server's own chat stays its own. A
// message keeps its number and says which server it is on (`slot`, in core.mjs).
const rowsOf=doc=>doc.messages?[doc.messages.group,...(doc.messages.people||[])].filter(Boolean):[];
const lastAt=row=>row.last?.at||0;
const PRESENCE=['offline','mobile','away','online'];
/** `live`: whether a server is answering now. Who is online is only known of those. */
/** `away`: why a server cannot be reached now, or null. */
export function createMessages(slot,nameOf,live=()=>true,away=()=>null){
 const stamped=(doc,message)=>message?{...message,id:slot.pack(doc.server,message.id)}:null;
 const place=(doc,row)=>({server:doc.server,thread:row.id,at:lastAt(row)});
 /** Where a merged conversation really is, the most recent first. */
 function places(docs,thread){
  const found=[];
  for(const doc of docs)for(const row of rowsOf(doc)){
   if(row.kind==='group'?thread==='chat:'+doc.server:thread==='person:'+row.account_id)found.push(place(doc,row));
  }
  return found.sort((a,b)=>b.at-a.at);
 }
 return {places,
  threads(docs){
   const groups=[],people=new Map();let reader='';
   for(const doc of docs){
    if(!doc.messages)continue;
    reader||=doc.messages.reader;
    for(const row of rowsOf(doc)){
     if(row.kind==='group'){groups.push({...row,id:'chat:'+doc.server,title:nameOf(doc.server),last:stamped(doc,row.last),...(away(doc.server)?{away:away(doc.server)}:{})});continue;}
     const id='person:'+row.account_id,held=people.get(id),next={...row,id,last:stamped(doc,row.last)};
     if(!live(doc.server))delete next.presence;
     const gone=away(doc.server);if(gone)next.away=gone;
     if(!held){people.set(id,next);continue;}
     const presence=PRESENCE[Math.max(PRESENCE.indexOf(held.presence),PRESENCE.indexOf(next.presence))];
     const one={...(lastAt(next)>lastAt(held)?next:held),presence};
     // Reached through any one of their servers, they are here.
     if(!held.away||!next.away)delete one.away;
     if(!presence)delete one.presence;people.set(id,one);
    }
   }
   const [group,...others]=groups;
   return group?{reader,group,people:[...others,...[...people.values()].sort((a,b)=>lastAt(b)-lastAt(a)||a.title.localeCompare(b.title))]}:null;
  },
  thread(docs,thread){
   const at=places(docs,thread);if(!at.length)return null;
   const messages=[],members=new Map();let title='';
   for(const one of at){
    const doc=docs.find(item=>item.server===one.server),held=doc.messages.threads?.[one.thread];
    title||=rowsOf(doc).find(row=>row.id===one.thread)?.title||'';
    messages.push(...(held?.messages||[]).map(message=>stamped(doc,message)));
    for(const member of held?.members||[])if(!members.has(member.account_id))members.set(member.account_id,live(one.server)?member:{...member,presence:'offline',callable:false});
   }
   const group=thread.startsWith('chat:'),expiry=shortest(at.map(one=>docs.find(item=>item.server===one.server).messages).map(kept=>kept.threads?.[kept.group?.id]?.expiry));
   return {thread,kind:group?'group':'direct',title:group?nameOf(at[0].server):title,
    messages:messages.sort((a,b)=>a.at-b.at||a.id-b.id),...(expiry?{expiry}:{}),...(members.size?{members:[...members.values()]}:{})};
  }};
}
