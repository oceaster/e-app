'use strict';
// The library's rules without a window: what is kept of a server, how several are one, and what the
// app will ask or play. The pages themselves are tests/library-journey.cjs.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {Library}=require('../desktop/library.cjs');
const vendor=path.join(__dirname,'../desktop/vendor/library');
const load=name=>import('../desktop/library/'+name+'.mjs');
const key=(home,file)=>`instances/${home}/media/${file}`;
const letter=(id,body,at,who='2')=>({id,body,at,author:{account_id:who,display_name:'P'+who}});
const doc=(server,home,files,more={})=>({v:1,server,home,at:1,media:{objects:files.map(file=>({key:key(home,file),path:file})),titles:{titles:{},shows:{},videos:[]},tracks:{},watching:[],choices:{},tastes:[],picks:[],...more.media},messages:more.messages||null});

test('pictures and videos are never read out of a server',async()=>{
 const {collect}=await load('collect'),asked=[];
 const answers={'/api/media':{objects:['music/a.mp3','movies/b.mp4','photos/c.jpg'].map(file=>({key:key('h1',file),path:file,modified:''}))},
  '/api/media/titles':{titles:{[key('h1','photos/c.jpg')]:{film:{poster:'no.jpg'}},[key('h1','movies/b.mp4')]:{film:{poster:'yes.jpg'}}},shows:{},videos:[]},
  '/v1/browser/messages/threads':{reader:'1',group:{id:'server-chat',kind:'group',title:'Server Chat',last:null},people:[]},'/v1/browser/messages/thread?thread=server-chat':{messages:[]}};
 const got=await collect({server:'https://a',get:async where=>{asked.push(where);if(answers[where])return answers[where];throw Error('404');}});
 assert.deepEqual(got.media.objects.map(one=>one.path),['music/a.mp3','movies/b.mp4']);
 assert.deepEqual(Object.keys(got.media.titles.titles),[key('h1','movies/b.mp4')]);
 assert.ok(got.pictures.includes('/api/media/art/w342/yes.jpg'));assert.ok(!JSON.stringify(got).includes('photos'));
 assert.equal(got.home,'h1');
});
async function twoServers(open){
 const {createLibrary}=await load('core'),calls=[],pads=[];
 const people=(id,at)=>({reader:'1',group:{id:'server-chat',kind:'group',title:'Server Chat',last:letter(1,'g',at-5)},people:[{id:'dm:1:2',kind:'direct',title:'Mira',account_id:'2',presence:'online',last:letter(id,'m'+id,at)}],
  threads:{'server-chat':{messages:[letter(1,'g',at-5)]},'dm:1:2':{messages:[letter(id,'m'+id,at)]}}});
 const list=[{server:'https://a',slot:0,name:'A',doc:doc('https://a','h1',['music/a.mp3'],{messages:people(7,100)})},{server:'https://b',slot:1,name:'B',doc:doc('https://b','h2',['music/b.mp3'],{messages:people(7,200)})}];
 const library=createLibrary({call:async(name,...args)=>{calls.push([name,...args]);if(name==='servers')return structuredClone(list);if(name==='open')return open(...args);if(name==='gather')return null;return {status:200,body:JSON.stringify({ok:true,message:letter(8,'new',300,'1')})};},
  askPin:async one=>{pads.push(one);return 'expired';}});
 await library.start();return {library,calls,pads};
}
test('a person met on two servers is one conversation; a message goes to the server of the last one',async()=>{
 const {library,calls}=await twoServers(async()=>({access:'full'}));
 const {body}=await library.answer('/v1/browser/messages/threads');
 assert.deepEqual([body.group.title,...body.people.map(one=>one.title)],['A','B','Mira']);
 const {body:thread}=await library.answer('/v1/browser/messages/thread?thread=person:2');
 assert.deepEqual(thread.messages.map(one=>one.id),[7000,7001]);
 await library.answer('/v1/browser/messages/send',{method:'POST',body:JSON.stringify({thread:'person:2',body:'hi'})});
 const [,server,,sent]=calls.find(([name,,where])=>name==='ask'&&where.endsWith('/send'));
 assert.equal(server,'https://b');assert.equal(JSON.parse(sent.body).thread,'dm:1:2');
 const reacted=await library.answer('/v1/browser/messages/react',{method:'POST',body:JSON.stringify({thread:'person:2',message_id:7000,emoji:'👍'})});assert.equal(reacted.status,200,JSON.stringify(reacted));
 const react=calls.find(([name,,where])=>name==='ask'&&where.endsWith('/react'));
 assert.equal(react[1],'https://a');assert.equal(JSON.parse(react[3].body).message_id,7);
 assert.equal(library.file('/v1/browser/messages/file/7001?thread=person%3A2'),'/at/1/v1/browser/messages/file/7?thread=dm%3A1%3A2');
});
test('what has expired on its server goes from the copy too, and one server is told of its own setting',async()=>{
 const {expire}=await load('collect'),day=86400,now=100*day*1000;
 const kept=expire({reader:'1',group:{id:'server-chat',last:letter(1,'old',98*day)},people:[{id:'dm:1:2',last:letter(3,'new',99.5*day)}],
  threads:{'server-chat':{expiry:'1d',messages:[letter(1,'old',98*day)]},'dm:1:2':{messages:[letter(2,'old',98*day),{...letter(4,'kept',98*day),saved:'chat'},letter(3,'new',99.5*day)]}}},now);
 assert.equal(kept.group.last,null);assert.deepEqual([kept.threads['server-chat'].messages.length,kept.threads['dm:1:2'].messages.map(one=>one.body)],[0,['kept','new']]);
 const {library,calls}=await twoServers(async()=>({access:'full'}));
 await library.answer('/v1/browser/messages/expiry',{method:'POST',body:JSON.stringify({thread:'chat:https://a',expiry:'1w'})});
 const sent=calls.filter(([name,,where])=>name==='ask'&&where.endsWith('/expiry'));
 assert.deepEqual(sent.map(one=>[one[1],JSON.parse(one[3].body)]),[['https://a',{expiry:'1w'}]]);
 assert.equal(library.manages('chat:https://a'),false);
});
test('a server that was not opened is passed over by itself, and asked again when chosen',async()=>{
 const {library,pads}=await twoServers(async()=>({access:'pin'}));
 assert.equal(await library.ensure('https://a',{chosen:false,timed:true}),'expired');
 assert.equal(await library.ensure('https://a',{chosen:false,timed:true}),'declined');
 assert.equal(pads.length,1);assert.equal(pads[0].timed,true);assert.equal(library.musicLeft(),true);
 await library.ensure('https://b',{chosen:false,timed:true});assert.equal(library.musicLeft(),false);
 await library.ensure('https://a',{chosen:true});assert.equal(pads.length,3);
});
test('playing without the PIN is not being let in',async()=>{
 const {library,calls}=await twoServers(async(server,pin,how)=>({access:how.full?'pin':'media'}));
 assert.equal(await library.ensure('https://a'),'open');assert.deepEqual(library.live(),[]);
 const rated=await library.answer('/api/media/music-taste',{method:'PUT',body:JSON.stringify({key:key('h1','music/a.mp3'),rating:'love'})});
 assert.equal(rated.status,401);assert.ok(!calls.some(([name,,where])=>name==='ask'&&String(where).includes('taste')));
});
function host(over={}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'library-unit-')),sent=[];
 const library=new Library({home,account:()=>5,rows:()=>[{origin:'https://a',name:'A'}],token:()=>'t',wake:async()=>true,bind:async()=>({ok:true}),seal:null,
  sessionFor:()=>({cookies:{remove:async()=>{}},fetch:async(url,init)=>{sent.push([url,init]);return new Response(url.includes('session')?'{"alive":true}':'x',{headers:{'content-type':over.type||'text/html'}});}}),...over});
 return {library,sent,home};
}
const page=url=>new Request('http://app'+url).url.replace('http:','easter-library:');
const ask=(library,url)=>library.handle({url:page(url),method:'GET',headers:new Headers(),signal:undefined});
test('only what plays is served from a server, and nothing it sends can act as a page',async()=>{
 const {library,sent}=host();library.slot('https://a');
 for(const url of ['/at/0/api/instance/pin','/at/0/api/media','/at/0/api/media/download-stream?key='+encodeURIComponent(key('h1','photos/c.jpg')),'/at/0/api/media/download-stream?save=1&key='+encodeURIComponent(key('h1','music/a.mp3')),'/at/4/api/media/download-stream?key='+encodeURIComponent(key('h1','music/a.mp3'))])
  assert.equal((await ask(library,url)).status,404,url);
 assert.equal(sent.length,0);
 const song=await ask(library,'/at/0/api/media/download-stream?key='+encodeURIComponent(key('h1','music/a.mp3')));
 assert.equal(song.headers.get('content-type'),'application/octet-stream');assert.match(song.headers.get('content-security-policy'),/sandbox/);
 assert.equal(sent[0][1].headers.Authorization,undefined);
});
test('the library’s pages come from this app alone',async()=>{
 const {library}=host();
 const front=await ask(library,'/library/index.html');assert.equal(front.status,200);assert.match(front.headers.get('content-security-policy'),/script-src 'self';/);
 for(const url of ['/library/..%2fmain.cjs','/..%2f..%2fmain.cjs','/SHA256SUMS'])assert.equal((await ask(library,url)).status,404,url);
});
test('a server is asked for its lists and chats, and nothing else',async()=>{
 const {library,sent}=host();
 for(const where of ['/api/instance/pin-required','/system/settings','https://elsewhere/api/media','//elsewhere/api/media','/desktop/auth/company'])await assert.rejects(library.ask('https://a',where),undefined,where);
 await assert.rejects(library.ask('https://b','/api/media'));assert.equal(sent.length,0);
});
test('without a keyring the conversations stay in memory, and signing out leaves nothing',async()=>{
 const {library,home}=host();const one=doc('https://a','h1',['music/a.mp3'],{messages:{reader:'1',people:[],threads:{}}});
 await library.keep('https://a',one);assert.equal((await library.read('https://a')).messages.reader,'1');
 library.held.clear();const kept=await library.read('https://a');assert.equal(kept.messages,null);assert.equal(kept.media.objects.length,1);
 if(process.platform!=='win32')assert.equal(fs.statSync(library.file('https://a')).mode&0o777,0o600);
 await library.wipe();assert.equal(fs.existsSync(path.join(home,'library')),false);
});
test('the copied pages are whole, and name nobody',()=>{
 for(const line of fs.readFileSync(path.join(vendor,'SHA256SUMS'),'utf8').trim().split('\n')){
  const [sum,name]=line.split('  '),data=fs.readFileSync(path.join(vendor,name));
  assert.equal(crypto.createHash('sha256').update(data).digest('hex'),sum,name);
 }
 const html=fs.readFileSync(path.join(vendor,'media.html'),'utf8')+fs.readFileSync(path.join(vendor,'pin.html'),'utf8');
 assert.ok(!/<script>|\son\w+="|Home\/Dev/.test(html));
});
