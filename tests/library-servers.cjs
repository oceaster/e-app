'use strict';
// E-SERVERS FOR THE LIBRARY'S JOURNEYS: the doors, lists and files its pages ask a real one for, with
// the same answers (api/auth_routes.py, api/media_door.py, api/media_routes.py, core/messages.py).
const http=require('node:http'),crypto=require('node:crypto');
const TOKEN='t'.repeat(43);
/** A quiet WAV of so many seconds: every browser build plays it, in <audio> and in <video>. */
function tone(seconds){
 const rate=8000,data=Buffer.alloc(rate*seconds,128),head=Buffer.alloc(44);
 head.write('RIFF',0);head.writeUInt32LE(36+data.length,4);head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);
 head.writeUInt32LE(rate,24);head.writeUInt32LE(rate,28);head.writeUInt16LE(1,32);head.writeUInt16LE(8,34);head.write('data',36);head.writeUInt32LE(data.length,40);
 return Buffer.concat([head,data]);
}
const PIXEL=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==','base64');
/** @param options {id, name, pin, free, files:[path], titles, chats, pages (path, pinGiven) => {type, body} or null} */
async function eServer({id,name,pin='',free=false,files=[],titles={},shows={},tracks={},people=[],group=[],seconds=2,pages=null}){
 const key=file=>`instances/${id}/media/${file}`,sessions=new Map(),log=[];
 const known={unmarked:[],asleep:false,sent:[],expiry:'3m',watching:[],tastes:[],downloads:[],others:[],uploads:[],orders:[]};
 let next=1000;
 const messages={'server-chat':group,...Object.fromEntries(people.map(one=>[`dm:1:${one.account_id}`,one.messages]))};
 const row=(thread,kind,title,more={})=>({id:thread,kind,title,last:messages[thread].at(-1)||null,...more});
 const server=http.createServer(async(request,response)=>{
  const url=new URL(request.url,'http://x'),where=url.pathname;
  const token=/sec_session=(\w+)/.exec(request.headers.cookie||'')?.[1],mine=sessions.get(token);
  const chunks=[];for await(const chunk of request)chunks.push(chunk);
  const raw=Buffer.concat(chunks);let body={};try{body=JSON.parse(raw);}catch{/* A file, or nothing. */}
  log.push(request.method+' '+where);
  const json=(value,status=200,headers={})=>{response.writeHead(status,{'Content-Type':'application/json',...headers});response.end(JSON.stringify(value));};
  const issue=(session)=>{const fresh=crypto.randomBytes(8).toString('hex');sessions.set(fresh,session);return {'Set-Cookie':`sec_session=${fresh}; HttpOnly; Path=/`};};
  if(known.asleep)return json({state:'asleep'},421);
  if(where==='/healthz')return response.end('ok');
  // What the gateway answers a request that is not the app's own.
  if(!request.headers['x-easter-desktop']){known.unmarked.push(where);response.writeHead(403);return response.end('Use e-app.');}
  if(where==='/auth/session')return json({alive:Boolean(mine?.alive),resumable:Boolean(mine&&!mine.alive)});
  if(where==='/auth'){
   if(body.pin!==pin)return json({ok:false,error:'Wrong PIN',block:0});
   if(body.resume){if(!mine)return json({ok:false,expired:true},401);mine.alive=true;return json({ok:true});}
   return json({ok:true},200,issue({alive:true,account:0}));
  }
  if(pages){const page=pages(where,Boolean(mine?.alive),mine);if(page){response.writeHead(200,{'Content-Type':page.type});return response.end(page.body);}}
  if(where==='/auth/media'){
   if(!free)return json({ok:false,error:'pin_required'},403);
   if(request.headers.authorization!=='Bearer '+TOKEN||request.headers['x-easter-desktop-request']!=='1')return json({ok:false,error:'company_sign_in_required'},401);
   return json({ok:true},200,issue({alive:false,account:1}));
  }
  if(!pin&&!mine?.alive){if(mine)mine.alive=true;response.writeHead(303,{Location:request.url,...(mine?{}:issue({alive:true,account:0}))});return response.end();}
  if(where==='/desktop/auth/company'){if(!mine?.alive)return json({detail:'PIN'},401);mine.account=1;return json({ok:true,next:'/'});}
  const library=/^instances\/[^/]+\/media\/(\w+)\//.exec(url.searchParams.get('key')||'')?.[1];
  const plays=/^\/api\/media\/(download-stream|audio|subtitles|watching|watched|music-heard|art|covers)/.test(where)&&library!=='photos';
  if(!mine||!mine.account||!mine.alive&&!(free&&plays))return json({detail:'Enter the PIN to unlock this e-server.',code:'pin_locked'},401);
  if(where==='/api/media')return json({ok:true,objects:[...files,'photos/Secret holiday.jpg'].map((file,at)=>({key:key(file),path:file,size:1000,modified:'2026-12-0'+(at%9+1)+'T00:00:00+00:00'})),cursor:null,manage:true});
  if(where==='/api/media/titles')return json({ok:true,pending:0,reason:'',videos:[],shows,titles:Object.fromEntries(Object.entries(titles).map(([file,title])=>[key(file),title]))});
  if(where==='/api/media/tracks')return json({ok:true,tracks:Object.fromEntries(Object.entries(tracks).map(([file,track])=>[key(file),track])),choices:{},doubtful:[],unknown:[],pending:0});
  if(where==='/api/media/watching'){if(request.method==='GET')return json({watching:known.watching});if(request.method==='PUT')known.watching=[body];return json({ok:true});}
  if(where==='/api/media/music-taste'){if(request.method==='PUT'){known.tastes.push(body);return json({ok:true});}return json({tastes:known.tastes});}
  if(where==='/api/media/music-picks')return json(request.method==='POST'?{count:1}:{picks:[]});
  if(where==='/api/media/now-playing')return json(request.method==='PUT'?{stolen:false}:{playing:[]});
  if(where==='/api/media/audio')return json({ok:true,state:'ready',tracks:[]});
  if(where==='/api/media/subtitles')return json({ok:true,state:'ready',tracks:[]});
  if(/^\/(api\/media\/(art|covers)|profiles\/avatar)\//.test(where)){response.writeHead(200,{'Content-Type':'image/png'});return response.end(PIXEL);}
  if(where==='/api/media/download-stream'){
   const data=tone(seconds),range=/bytes=(\d+)-(\d*)/.exec(request.headers.range||'');
   if(!range){response.writeHead(200,{'Content-Type':'audio/wav','Content-Length':data.length,'Accept-Ranges':'bytes'});return response.end(data);}
   const from=Number(range[1]),to=range[2]?Number(range[2]):data.length-1;
   response.writeHead(206,{'Content-Type':'audio/wav','Content-Length':to-from+1,'Content-Range':`bytes ${from}-${to}/${data.length}`,'Accept-Ranges':'bytes'});return response.end(data.subarray(from,to+1));
  }
  if(where==='/v1/browser/messages/threads')return json({reader:'1',group:row('server-chat','group','Server Chat'),people:people.map(one=>row(`dm:1:${one.account_id}`,'direct',one.title,{account_id:one.account_id,presence:'online'}))});
  if(where==='/v1/browser/messages/thread'){const thread=url.searchParams.get('thread');if(!messages[thread])return json({detail:'gone'},404);
   return json({thread,kind:thread==='server-chat'?'group':'direct',title:thread,messages:messages[thread],members:[{account_id:'1',display_name:'Tester',role:'owner',presence:'online',callable:false}],expiry:known.expiry});}
  if(where==='/v1/browser/messages/send'){const message={id:++next,author:{account_id:'1',display_name:'Tester'},body:body.body,at:Date.now()/1000};messages[body.thread].push(message);known.sent.push(body);return json({message});}
  if(where==='/v1/browser/messages/expiry'){known.expiry=body.expiry;return json({expiry:body.expiry});}
  if(where==='/v1/browser/messages/save'){messages[body.thread].find(one=>one.id===body.message_id).saved=body.saved===false?undefined:'media';return json({saved:body.saved!==false});}
  if(where==='/v1/browser/messages/file'){const message={id:++next,author:{account_id:'1',display_name:'Tester'},body:'',at:Date.now()/1000,file:{name:url.searchParams.get('name'),type:'image/png',size:raw.length,preview:'image',media:true}};
   messages[url.searchParams.get('thread')].push(message);known.sent.push({file:message.file.name,size:raw.length});return json({message});}
  if(/^\/v1\/browser\/messages\/file\/\d+$/.test(where)){response.writeHead(messages[url.searchParams.get('thread')]?200:404,{'Content-Type':'image/png'});return response.end(PIXEL);}
  if(/^\/v1\/browser\/messages\/(read|react|delete)$/.test(where)){known.sent.push({[where.split('/').pop()]:body});return json({ok:true,deleted:true,reactions:[]});}
  // What is on its way, as api/media_download_routes.py and api/media_device_routes.py answer it.
  const now=Date.now()/1000,order=/^\/api\/media\/(downloads|uploads)\/([\w-]+)(?:\/([\w-]+))?$/.exec(where);
  if(where==='/api/media/downloads'){
   if(request.method==='GET')return json({ok:true,downloads:known.downloads});
   const job={id:'j'+(++next),kind:'http',source:body.url,label:'From the server',library:'movies',state:'running',phase:'Downloading.',progress:20,bytes:2e6,total:1e7,files:[],items:[],mine:true,manage:true,created:now,updated:now};
   known.downloads.unshift(job);return json({ok:true,download:job},202);
  }
  if(where==='/api/media/uploads'){
   if(request.method==='GET')return json({ok:true,uploads:known.uploads.filter(one=>!one.key),done:known.uploads.filter(one=>one.key),others:known.others});
   const one={id:'u'+(++next),path:body.path,size:body.size,partSize:100000,partCount:Math.ceil(body.size/100000),parts:[],created:now,updated:now,key:null,held:'',quiet:0};
   known.uploads.push(one);return json({ok:true,...one});
  }
  if(order&&order[1]==='uploads'&&request.method==='PUT'){const one=known.uploads.find(up=>up.id===order[2]),number=Number(url.searchParams.get('partNumber'));one.parts.push(number);(one.bytes||={})[number]=raw;return json({ok:true,partNumber:number});}
  if(order&&order[3]==='complete'){const one=known.uploads.find(up=>up.id===order[2]);one.key=key(one.path);files.push(one.path);return json({ok:true,key:one.key});}
  if(order&&where!=='/api/media/downloads/settings'){
   known.orders.push(request.method+' '+order.slice(1).filter(Boolean).join(' '));
   for(const one of [...known.downloads,...known.others])if(one.id===order[2]&&order[3]){if('held' in one)one.held=order[3]==='pause'?'Tester':'';else one.state={pause:'paused',resume:'running',cancel:'cancelled'}[order[3]];}
   return json({ok:true});
  }
  if(where.startsWith('/api/media/'))return json({ok:true});
  response.writeHead(200,{'Content-Type':'text/html'});response.end(`<!doctype html><title>${name}</title><h1>${name}</h1>`);
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return Object.assign(known,{id,name,origin:'http://127.0.0.1:'+server.address().port,key,log,sessions,lock:()=>{for(const one of sessions.values())one.alive=false;},close:()=>server.close()});
}
const said=(id,who,name,body,at)=>({id,author:{account_id:String(who),display_name:name},body,at});
/** Three servers: a PIN on everything, a PIN on all but films and music, and none at all. */
async function household(){
 const now=Math.floor(Date.now()/1000);
 const home=await eServer({id:'home0001',name:'Home',pin:'1234',seconds:20,files:['music/Harbour Lights.mp3','movies/The Quiet Coast (2021).mp4','movies/Night Ferry - S01E01.mkv'],
  tracks:{'music/Harbour Lights.mp3':{title:'Harbour Lights',artist:'North Pier',album:'Tides',albumId:null,year:2019}},
  titles:{'movies/The Quiet Coast (2021).mp4':{film:{id:1,title:'The Quiet Coast',year:2021,released:'2021-05-01',overview:'A lighthouse keeper returns.',poster:'coast.jpg',backdrop:'coast-wide.jpg',genres:['Drama'],cast:[],crew:[],minutes:102}},
   'movies/Night Ferry - S01E01.mkv':{show:7,season:1,episodes:[1]}},
  shows:{7:{id:7,title:'Night Ferry',year:2020,poster:'ferry.jpg',genres:[],cast:[],crew:[],episodes:{1:[{number:1,title:'Departure'},{number:2,title:'Crossing'}]}}},
  group:[said(1,2,'Mira','Dinner at seven',now-4000)],people:[{account_id:'2',title:'Mira',messages:[said(2,2,'Mira','Hello from Home',now-3000)]}]});
 const cloud=await eServer({id:'cloud001',name:'Cloud',pin:'9999',free:true,files:['music/Paper Boats.mp3','movies/Night Ferry - S01E02.mkv'],
  tracks:{'music/Paper Boats.mp3':{title:'Paper Boats',artist:'North Pier',album:'Tides',albumId:null,year:2019}},
  titles:{'movies/Night Ferry - S01E02.mkv':{show:7,season:1,episodes:[2]}},
  shows:{7:{id:7,title:'Night Ferry',year:2020,poster:'ferry.jpg',genres:[],cast:[],crew:[],episodes:{1:[{number:1,title:'Departure'},{number:2,title:'Crossing'}]}}},
  group:[said(1,3,'Sol','Backups moved',now-2000)],people:[{account_id:'2',title:'Mira',messages:[said(2,2,'Mira','Hello from Cloud',now-1000)]}]});
 const open=await eServer({id:'open0001',name:'Studio',files:['music/Open Door.mp3'],tracks:{'music/Open Door.mp3':{title:'Open Door',artist:'Studio Band',album:'Demos',albumId:null,year:2024}},
  group:[said(1,4,'Ash','Mix is ready',now-500)],people:[]});
 return {home,cloud,open,all:[home,cloud,open]};
}
module.exports={TOKEN,eServer,household,tone};
