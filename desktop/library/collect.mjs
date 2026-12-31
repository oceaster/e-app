// WHAT THE APP KEEPS OF ONE E-SERVER, so its media and messages are here when it is not connected.
//
// Owen, 2026-12-31: "content here will be updated from individual instances when you connect to them
// from this client". `collect` reads one server that lets this person in and answers one document;
// who asks (`get`) and where the document is kept belong to the app around it. TV & Movies and Music
// only: Images & Videos are never read here, so they are never kept outside their server.
const VERSION=1,PICTURES=6000,THREADS=60;
const KEPT=/^(?:movies|music)\//;
/** The part of a file's key that says which server it is on: `instances/<this>/media/...`. */
export const homeOf=key=>/^instances\/([^/]+)\/media\//.exec(String(key||''))?.[1]||'';
const pathOf=object=>String(object.path||String(object.key||'').replace(/^instances\/[^/]+\/media\//,''));
const mine=(keep,rows)=>Object.fromEntries(Object.entries(rows||{}).filter(([key])=>keep.has(key)));

/** @param get (path) => the JSON of a 200, or a throw. @param previous the document kept before. */
export async function collect({get,server,previous=null,now=Date.now}){
 const maybe=async(path,without)=>{try{return await get(path);}catch{return without;}};
 const objects=[];let cursor=null,page=0;
 do{
  const answer=await get('/api/media'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
  objects.push(...(answer.objects||[]).filter(one=>KEPT.test(pathOf(one))));
  cursor=answer.cursor||null;
 }while(cursor&&++page<200);
 const keep=new Set(objects.map(one=>one.key)),old=previous?.media||{};
 const [titles,tracks,watching,choices,taste,picks]=await Promise.all([
  maybe('/api/media/titles',old.titles||{}),maybe('/api/media/tracks',{tracks:old.tracks||{}}),
  maybe('/api/media/watching',{watching:old.watching||[]}),maybe('/api/media/choices',old.choices||{}),
  maybe('/api/media/music-taste',{tastes:old.tastes||[]}),maybe('/api/media/music-picks',{picks:old.picks||[]})]);
 const media={objects,
  titles:{titles:mine(keep,titles.titles),shows:titles.shows||{},videos:(titles.videos||[]).filter(key=>keep.has(key))},
  tracks:mine(keep,tracks.tracks),
  watching:(watching.watching||[]).filter(one=>keep.has(one.key)),choices,
  tastes:(taste.tastes||[]).filter(one=>keep.has(one.key)),picks:(picks.picks||[]).filter(one=>keep.has(one.key))};
 const messages=await letters(get,previous?.messages).catch(()=>previous?.messages||null);
 return {v:VERSION,server,home:homeOf(objects[0]?.key)||previous?.home||'',at:now(),media,messages,pictures:pictures(media,messages)};
}

// How long a server keeps its messages (core/messages.EXPIRY), in seconds.
const EXPIRY={'1h':3600,'1d':86400,'1w':7*86400,'1m':30*86400,'3m':90*86400};
/** The shortest of these times; undefined when no server has said one. */
export const shortest=list=>Object.keys(EXPIRY).find(one=>list.includes(one));
/** What has expired on its server goes from the copy kept here too, whether that server answers or not.
 *  A saved message stays, as it does there. */
export function expire(messages,now){
 const kept=EXPIRY[messages?.threads?.[messages.group?.id]?.expiry];
 if(!kept)return messages;
 const past=now/1000-kept,row=one=>one?.last?.at<past&&!one.last.saved?{...one,last:null}:one;
 return {...messages,group:row(messages.group),people:(messages.people||[]).map(row),
  threads:Object.fromEntries(Object.entries(messages.threads).map(([id,one])=>[id,one.messages?.some(item=>item.at<past&&!item.saved)?{...one,messages:one.messages.filter(item=>item.at>=past||item.saved)}:one]))};
}

/** The conversations: the list, and every thread that has something new in it.
 *  @param open the conversation on screen, read again whole: a reaction or a save moves no last message */
export async function letters(get,previous,open=''){
 const list=await get('/v1/browser/messages/threads'),threads={};
 if(!list?.group)throw Error('These are not conversations.');
 const rows=[list.group,...(list.people||[])].filter(Boolean).sort((a,b)=>(b.last?.at||0)-(a.last?.at||0));
 for(const row of rows.slice(0,THREADS)){
  const held=previous?.threads?.[row.id];
  // The newest message says whether a chat moved; the group is read again for who is in it.
  if(held&&row.kind!=='group'&&row.id!==open&&held.messages.at(-1)?.id===row.last?.id){threads[row.id]=held;continue;}
  if(!row.last&&row.kind!=='group'){threads[row.id]={thread:row.id,kind:row.kind,title:row.title,messages:[]};continue;}
  try{threads[row.id]=await get('/v1/browser/messages/thread?thread='+encodeURIComponent(row.id));}
  catch{if(held)threads[row.id]=held;}
 }
 return {reader:String(list.reader||''),group:list.group||null,people:list.people||[],threads};
}

/** The pictures of the whole library, so that it is all here while its server sleeps (Owen, 2026-12-31): posters,
 *  covers and faces first, then what the page of one film or show adds. */
function pictures(media,messages){
 const posters=new Set(),scenes=new Set(),covers=new Set(),faces=new Set(),stills=new Set(),cast=new Set();
 const newest=[...media.objects].sort((a,b)=>String(b.modified||'').localeCompare(String(a.modified||'')));
 for(const object of newest){
  const title=media.titles.titles[object.key],film=title?.film||media.titles.shows[title?.show];
  if(film?.poster)posters.add('/api/media/art/w342/'+film.poster);
  if(film?.backdrop)scenes.add('/api/media/art/w1280/'+film.backdrop);
  for(const one of [...film?.cast||[],...film?.crew||[]])if(one?.photo)cast.add('/api/media/art/w185/'+one.photo);
  const owned=new Set(title?.episodes||[]);
  if(title?.show)for(const one of film?.episodes?.[title.season]||[])if(one?.still&&owned.has(one.number))stills.add('/api/media/art/w342/'+one.still);
  const album=media.tracks[object.key]?.albumId;if(album)covers.add('/api/media/covers/250/'+album);
 }
 for(const row of messages?.people||[])if(row.account_id)faces.add('/profiles/avatar/'+row.account_id);
 if(messages?.reader)faces.add('/profiles/avatar/'+messages.reader);
 return [...new Set([...faces,...posters,...covers,...scenes,...stills,...cast])].slice(0,PICTURES);
}
