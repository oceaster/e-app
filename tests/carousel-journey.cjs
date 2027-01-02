'use strict';
// THE SERVERS AS CARDS (Owen, 2026-12-31): swiped, pressed, rolled and stepped, in a wide window and a narrow one.
//   xvfb-run -a -s "-screen 0 2000x1100x24" npm run test:carousel      (EASTER_SHOTS=dir keeps pictures)
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const root=path.join(__dirname,'..'),shots=process.env.EASTER_SHOTS,pause=ms=>new Promise(done=>setTimeout(done,ms));
const NAMES=['Home','Studio','Workshop','Render farm','Garden cameras','Family','Archive'],PLANS=['nano','basic','personal','plus','pro','ultimate','nano'];
const rows=count=>NAMES.slice(0,count).map((name,i)=>({id:'s'+i,displayName:name,domain:'k7m2p9x'+i+'.instance.easter.company',origin:'https://s'+i+'.example',role:i===2?'member':'owner',owned:i!==2,ownerName:i===2?'Ada':'Tester',rank:i===2?'admin':'owner',usage:{},state:'active',plan:{key:PLANS[i],name:PLANS[i][0].toUpperCase()+PLANS[i].slice(1)},billing:{status:'active',cancelAtPeriodEnd:false,currentPeriodEnd:null},deletion:{scheduledFor:null}}));
setTimeout(()=>{console.error('timed out');app.exit(1);},90000);
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1600,height:900,show:true,webPreferences:{preload:path.join(root,'tests/fixtures/shell-bridge.cjs'),contextIsolation:true,sandbox:true}});
 await win.loadFile(path.join(root,'desktop/shell.html'));await win.webContents.executeJavaScript('localStorage.clear()');await win.loadFile(path.join(root,'desktop/shell.html'));
 const run=code=>win.webContents.executeJavaScript(code,true);
 const until=async(what,code)=>{for(let i=0;i<100;i++){if(await run(code))return;await pause(40);}if(shots)await shot('stuck');throw Error(what+' did not happen');};
 const shot=async name=>{if(!shots)return;await pause(120);fs.mkdirSync(shots,{recursive:true});fs.writeFileSync(path.join(shots,name+'.png'),(await win.webContents.capturePage()).toPNG());};
 const push=count=>run(`window.__barTest.push(${JSON.stringify({phase:'setup',account:{id:1,username:'tester',displayName:'Tester'},accountReady:true,version:'t',theme:'dark',title:'',view:'servers',servers:{state:'ready',rows:[]},instances:{state:'ready',rows:rows(count),error:'',available:true},plans:{rows:[]}})})`);
 const seen=()=>run(`(()=>{const list=document.getElementById('server-list'),box=list.getBoundingClientRect(),mid=box.left+box.width/2;return [...list.children].map(c=>{const r=c.getBoundingClientRect();return {name:c.querySelector('.server-name').textContent,at:Math.round((r.left+r.width/2-mid)/320*10)/10,dx:Math.round(r.left+r.width/2-mid),o:Number(c.style.opacity),inert:c.inert,twin:c.classList.contains('twin')};}).filter(c=>c.o>.01).sort((a,b)=>a.dx-b.dx);})()`);
 const centre=()=>run("document.querySelector('#server-list [aria-current] .server-name')?.textContent||''");
 const rest=name=>until(name+' in the middle',`(()=>{const c=document.querySelector('#server-list [aria-current]');if(!c||c.querySelector('.server-name').textContent!==${JSON.stringify(name)})return false;const b=document.getElementById('server-list').getBoundingClientRect(),r=c.getBoundingClientRect();return Math.abs(r.left+r.width/2-b.left-b.width/2)<1;})()`);
 const size=async(w,h)=>{win.setContentSize(w,h);await until('the size',`innerWidth===${w}`);await pause(150);};
 const where=()=>run("(()=>{const r=document.getElementById('server-list').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+60)};})()");
 const drag=async(by,{steps=8,wait=8,up=0}={})=>{const {x,y}=await where(),send=(type,dx)=>win.webContents.sendInputEvent({type,x:x+Math.round(dx),y,button:'left',clickCount:1,modifiers:['leftButtonDown']});
  send('mouseDown',0);for(let i=1;i<=steps;i++){send('mouseMove',by*i/steps);await pause(wait);}if(up)await pause(up);send('mouseUp',by);};

 // One or two stand still in the middle.
 for(const count of [1,2]){await push(count);await pause(80);const now=await seen();assert.equal(now.length,count);assert.ok(Math.abs(now[0].dx+now.at(-1).dx)<=1,'centred');assert.ok(now.every(one=>one.o===1&&!one.inert));assert.ok(await run("document.getElementById('carousel-bar').hidden"));}
 console.log('ok one or two servers are a still row in the middle');
 // THREE ARE SHOWN AS ON THE WEBSITE AT EVERY WIDTH (Owen, 2027-01-02): one in the middle, the others faint beside it.
 for(const width of [1500,942]){
  await size(width,900);await push(3);await rest('Home');const now=(await seen()).filter(one=>one.o>.01);
  assert.equal(now.length,3);assert.deepEqual(now.map(one=>one.inert),[true,false,true]);assert.ok(Math.abs(now[1].dx)<=1&&now[0].o<=.5&&now[2].o<=.5);await shot('three-'+width);
  await run("document.querySelector('#carousel-bar button:last-child').click()");await pause(900);assert.notEqual(await centre(),'Home');
  await run("document.querySelector('#carousel-bar button').click()");await pause(900);assert.equal(await centre(),'Home');
 }
 await size(1600,900);
 console.log('ok three go round one at a time, in a wide window too');

 // Four: the fourth is faint on both sides. Five and more: one each side, and the list goes round.
 await push(4);await rest('Home');let now=await seen();assert.equal(now.length,5);assert.equal(now[0].name,now[4].name);assert.ok(now[0].o<.5&&now[0].inert&&now[4].inert);await shot('wide-4');
 await push(7);await rest('Home');now=await seen();
 assert.deepEqual(now.map(one=>one.name),['Family','Archive','Home','Studio','Workshop']);
 assert.deepEqual(now.map(one=>one.inert),[true,false,false,false,true]);assert.ok(now[0].o<.5&&now[4].o<.5);await shot('wide-7');
 assert.ok(await run("document.querySelector('.account-main').scrollWidth<=document.querySelector('.account-main').clientWidth&&document.documentElement.scrollWidth<=innerWidth"),'nothing scrolls sideways');
 for(const name of ['Archive','Family']){await run("document.querySelector('#carousel-bar button').click()");await rest(name);}
 await run("document.querySelectorAll('#carousel-bar button')[1].click(),document.querySelectorAll('#carousel-bar button')[1].click(),document.querySelectorAll('#carousel-bar button')[1].click()");await rest('Studio');
 console.log('ok more than three go round, with the next one each way fading out');

 // It follows the hand, and a flick carries it on. Letting go over a button presses nothing.
 const {x,y}=await where();const mouse=(type,dx)=>win.webContents.sendInputEvent({type,x:x+dx,y,button:'left',clickCount:1,modifiers:['leftButtonDown']});
 mouse('mouseDown',0);for(const dx of [-10,-60,-110,-160]){mouse('mouseMove',dx);await pause(30);}
 now=await seen();const held=now.find(one=>one.name==='Studio');assert.ok(Math.abs(held.dx+150)<=12,'under the hand: '+held.dx);await shot('wide-held');
 await push(7);assert.ok(Math.abs((await seen()).find(one=>one.name==='Studio').dx+150)<=12,'a new answer from the service does not let go of it');
 await pause(150);mouse('mouseUp',-160);await pause(700);assert.ok(['Studio','Workshop'].includes(await centre()));
 const before=await centre();await drag(-120,{steps:5});await pause(900);const after=await centre();assert.notEqual(after,before);assert.equal((await run('window.__barTest.calls()')).filter(call=>call[0]==='connect').length,0);
 // A press on a faint card brings it nearer.
 const count=(await seen()).at(-1).name,side=await run("innerWidth/2+640-20");win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(side),y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(side),y,button:'left',clickCount:1});await rest(count);
 console.log('ok it follows the hand, a flick carries on, and a faint card comes when pressed');

 // Keys and a trackpad.
 await run("document.querySelector('#server-list [aria-current] .server-connect').focus({preventScroll:true})");const from=NAMES.indexOf(await centre());
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});await rest(NAMES[(from+1)%7]);assert.equal(await run("document.activeElement.closest('.server-row').hasAttribute('aria-current')"),true);
 const spot=await where();for(let i=0;i<12;i++){win.webContents.sendInputEvent({type:'mouseWheel',...spot,deltaX:-30,deltaY:0});await pause(12);}await pause(700);
 assert.equal(await centre(),NAMES[(from+2)%7],'one push of the trackpad is one card');
 console.log('ok the arrow keys and a trackpad move it too');

 // A narrow window, as on a phone: one card, its neighbours at the edges, also with only two.
 await size(390,844);await rest(await centre());now=await seen();assert.equal(now.filter(one=>!one.inert).length,1);await shot('narrow-7');
 await push(2);await rest('Home');now=await seen();assert.equal(now.length,3);assert.equal(now[0].name,now[2].name);await shot('narrow-2');
 await drag(-110,{steps:6,wait:16});await rest('Studio');await drag(-110,{steps:6,wait:16});await rest('Home');await drag(110,{steps:6,wait:16});await rest('Studio');
 await push(1);await pause(100);assert.equal((await seen()).length,1);await shot('narrow-1');
 assert.deepEqual(await run(`(()=>{const main=document.querySelector('.account-main'),edge=main.getBoundingClientRect().left+main.clientWidth;return main.scrollWidth<=main.clientWidth?[]:[main.scrollWidth,main.clientWidth,...[...main.querySelectorAll('*')].filter(n=>!n.closest('.carousel>*')&&n.getBoundingClientRect().right>edge+.5).map(n=>n.tagName+'#'+n.id+'.'+n.className+' '+n.getBoundingClientRect().right+' '+n.getBoundingClientRect().left)];})()`),[]);
 // The one left in the middle is there next time.
 await push(7);await rest('Studio');
 console.log('ok a narrow window has one card at a time, and two go round as well');
 // The cards take the height the window leaves, and a low window scrolls instead (Owen, 2027-01-01).
 const room=()=>run("(()=>{const main=document.querySelector('.account-main'),card=document.querySelector('#server-list [aria-current]')||document.querySelector('#server-list .server-row'),bar=document.getElementById('carousel-bar'),end=bar.hidden?document.getElementById('server-list'):bar;return {high:card.offsetHeight,below:Math.round(main.getBoundingClientRect().bottom-end.getBoundingClientRect().bottom),scrolls:main.scrollHeight>main.clientHeight};})()");
 for(const [w,h,count] of [[1600,900,7],[1600,900,3],[626,1016,3],[390,844,7]]){
  await size(w,h);await push(count);await pause(300);const now=await room();
  console.log(w+'x'+h+' with '+count+': '+JSON.stringify(now));
  assert.ok(now.high>400&&!now.scrolls&&now.below>=0&&now.below<=70,w+'x'+h+' is filled');await shot('fill-'+w+'x'+h+'-'+count);
 }
 const tall=(await room()).high;await size(390,1000);await pause(200);assert.equal((await room()).high,tall+156,'it grows with the window');
 await size(390,844);await pause(200);assert.equal((await room()).high,tall,'and shrinks with it');
 await size(900,420);await pause(200);const low=(await room()).high;assert.ok(low>=400&&low<480,'low '+low);assert.ok((await room()).scrolls);
 console.log('ok the cards fill the height that is left');
 app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
