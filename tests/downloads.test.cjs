'use strict';
// Downloading on this computer (desktop/downloads.cjs), against a source and an e-server that misbehave.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Downloads,Tools,clean,kindOf}=require('../desktop/downloads.cjs');
const FILM=crypto.randomBytes(300000),SERVER='https://home.example';
const until=async check=>{for(let i=0;i<400;i++){const seen=await check();if(seen)return seen;await new Promise(done=>setTimeout(done,10));}throw Error('it did not happen: '+check);};
async function bench(t,{pins=null}={}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'downloads-')),asked=[],source={drop:0,tag:'"one"',film:FILM};
 const site=http.createServer((request,response)=>{
  asked.push(request.url+' '+(request.headers.range||''));
  if(request.url==='/page')return response.writeHead(200,{'Content-Type':'text/html'}).end('<p>hello');
  if(request.url==='/no')return response.writeHead(403).end();
  if(request.url==='/doc')return response.writeHead(200,{'Content-Type':'application/pdf'}).end('x');
  if(request.url==='/tool')return response.writeHead(200).end('#!/bin/sh\n');
  const from=Number(/bytes=(\d+)-/.exec(request.headers.range||'')?.[1]||0),same=from&&request.headers['if-range']===source.tag,body=source.film.subarray(same?from:0);
  response.writeHead(same?206:200,{'Content-Type':'video/mp4','Content-Length':body.length,ETag:source.tag,'Content-Disposition':"attachment; filename*=UTF-8''The%20Quiet%3A%20Coast.mp4"});
  if(source.drop>0){source.drop--;response.write(body.subarray(0,100000));setTimeout(()=>response.destroy(),30);}
  else if(source.slow){response.write(body.subarray(0,50000));}
  else response.end(body);
 });
 await new Promise(done=>site.listen(0,'127.0.0.1',done));
 const server={access:'full',parts:new Map(),begun:0,down:0,held:false,gathered:0,forget:false,path:''};
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
 const library={nameOf:()=>'Home',gather:async()=>{server.gathered++;},open:async(_,pin,how)=>{server.how=how;return {access:server.access};},
  async send(_,where,init){
   if(server.down>0){server.down--;throw Error('the line');}
   const url=new URL(where,SERVER);
   if(url.pathname==='/api/media/uploads'){const body=JSON.parse(init.body);server.begun++;server.path=body.path;server.size=body.size;return json({id:'u'+server.begun,partSize:100000,partCount:Math.ceil(body.size/100000),parts:[]});}
   if(url.pathname.endsWith('/complete'))return json({key:'instances/a/media/'+server.path});
   if(server.held)return json({detail:{code:'upload_held',message:'An admin paused this upload.'}},409);
   if(server.forget){server.forget=false;return json({detail:{code:'upload_not_found',message:'gone'}},404);}
   server.parts.set(Number(url.searchParams.get('partNumber')),Buffer.from(init.body));return json({ok:true});
  }};
 const make=()=>new Downloads({home,account:()=>'me',library,fetch:(...args)=>fetch(...args),folder:()=>path.join(home,'Kept'),wait:()=>5,tools:new Tools({home:path.join(home,'tools'),fetch,pins:{[process.platform+'-'+process.arch]:pins&&pins('http://127.0.0.1:'+site.address().port)}})});
 let engine=make();
 t.after(async()=>{await engine.wipe();site.closeAllConnections();site.close();fs.rmSync(home,{recursive:true,force:true});});
 const list=()=>engine.call('list');
 return {home,source,server,asked,list,link:at=>'http://127.0.0.1:'+site.address().port+at,one:async state=>until(async()=>(await list()).find(job=>job.state===state)),
  call:(...args)=>engine.call(...args),async again(){engine.stop();await engine.writing;engine=make();},engine:()=>engine};
}
const whole=server=>Buffer.concat([...server.parts].sort((a,b)=>a[0]-b[0]).map(one=>one[1]));

test('a file arrives here, goes to the server in parts, and nothing of it stays',async t=>{
 const at=await bench(t);at.source.drop=2;at.server.down=2;
 await at.call('add',{url:at.link('/film'),server:SERVER});
 const job=await at.one('done');
 assert.equal(job.label,'The Quiet Coast');assert.equal(job.library,'movies');assert.ok(whole(at.server).equals(FILM));
 assert.match(at.server.path,/^movies\/[\da-f-]{36}\/The Quiet Coast\.mp4$/);
 assert.deepEqual(job.files,[{key:'instances/a/media/'+at.server.path,path:'The Quiet Coast.mp4',library:'movies'}]);
 assert.ok(at.asked.filter(one=>/bytes=\d{5,}-/.test(one)).length===2,'the line dropped twice, and only the rest was asked for: '+at.asked);
 assert.equal(at.server.how.wake,true);assert.equal(at.server.begun,1);
 await until(()=>!fs.existsSync(at.engine().dir(job)));assert.equal(at.server.gathered,1);
});
test('another file at the same link starts again, and is whole',async t=>{
 const at=await bench(t);at.source.slow=true;
 await at.call('add',{url:at.link('/film'),server:SERVER});await until(async()=>(await at.list())[0].bytes>=50000);
 const [{id}]=await at.list();await at.call('pause',id);assert.equal((await at.list())[0].state,'paused');
 at.source.slow=false;at.source.tag='"two"';at.source.film=crypto.randomBytes(200000);
 await at.call('resume',id);await at.one('done');assert.ok(whole(at.server).equals(at.source.film));
});
test('the app closes half way, and it carries on',async t=>{
 const at=await bench(t);at.server.held=true;
 await at.call('add',{url:at.link('/film'),server:SERVER});assert.equal((await at.one('paused')).note,'Paused by an admin');
 const asked=at.asked.length;await at.again();at.server.held=false;
 const [{id,state}]=await at.list();assert.equal(state,'paused');await at.call('resume',id);await at.one('done');
 assert.equal(at.asked.length,asked,'it is not downloaded twice');assert.equal(at.server.begun,1);assert.ok(whole(at.server).equals(FILM));
});
test('a server that wants its PIN is waited for, and one that forgot an upload is given it again',async t=>{
 const at=await bench(t);at.server.access='pin';at.server.forget=true;
 await at.call('add',{url:at.link('/film'),server:SERVER});
 const job=await at.one('paused');assert.equal(job.note,'Downloaded. Home needs its PIN before this can be added');
 at.server.access='full';await at.call('resume',job.id);await at.one('done');assert.equal(at.server.begun,2);
});
test('without a server it stays on this computer, and never over another file',async t=>{
 const at=await bench(t);fs.mkdirSync(path.join(at.home,'Kept'));fs.writeFileSync(path.join(at.home,'Kept','The Quiet Coast.mp4'),'mine');
 await at.call('add',{url:at.link('/film')});const job=await at.one('done');
 assert.equal(job.note,'Saved in Kept on this computer');assert.equal(at.server.begun,0);
 assert.equal(fs.readFileSync(path.join(at.home,'Kept','The Quiet Coast.mp4'),'utf8'),'mine');
 assert.ok(fs.readFileSync(path.join(at.home,'Kept','The Quiet Coast (2).mp4')).equals(FILM));
});
test('what cannot be downloaded says why, and leaves nothing',async t=>{
 const at=await bench(t);
 for(const [where,why] of [['/page','That link opens a page, not a file.'],['/no','The source refused this computer.'],['/doc','That is not a kind of file Media can hold.']]){
  const {id}=await at.call('add',{url:at.link(where),server:SERVER}),job=await until(async()=>(await at.list()).find(one=>one.id===id&&one.state==='failed'));
  assert.equal(job.error,why);await until(()=>!fs.existsSync(at.engine().dir(job)));await at.call('remove',id);
 }
 assert.deepEqual(await at.list(),[]);
 for(const url of ['magnet:?xt=urn:btih:x','file:///etc/passwd','nonsense','https://a:b@c.example/x.mp4','https://c.example/x.torrent'])assert.throws(()=>kindOf(url));
 assert.equal(kindOf('https://youtu.be/x'),'video');assert.equal(kindOf('https://notyoutu.be/x'),'http');
});
test('a program that is not the expected one is never run',async t=>{
 const wrong=await bench(t,{pins:base=>({'yt-dlp':{url:base+'/tool',sha256:'0'.repeat(64)},ffmpeg:{url:base+'/tool',sha256:'0'.repeat(64)}})});
 await wrong.call('add',{url:'https://www.youtube.com/watch?v=aqz-KE-bpKQ',server:SERVER});
 assert.match((await wrong.one('failed')).error,/could not be fetched/);assert.deepEqual(fs.readdirSync(path.join(wrong.home,'tools')),[]);
});
test('names are safe on every computer, and sign-out takes it all',async t=>{
 assert.equal(clean('../../etc/a:b?.mp4'),'etc a b .mp4');assert.equal(clean('\u0000'),'Download');assert.ok(clean('x'.repeat(400)+'.mkv').length<=164);
 const at=await bench(t);at.source.slow=true;await at.call('add',{url:at.link('/film'),server:SERVER});await until(async()=>(await at.list())[0].bytes>0);
 await at.engine().wipe();assert.equal(fs.existsSync(path.join(at.home,'downloads')),false);
});
