'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {asleepWatch}=require('../desktop/asleep.cjs');
const settle=()=>new Promise(done=>setImmediate(done));
function page(wake=async()=>true){
 const seen=[],all={seen,woken:0,wakes:0,backs:0};
 all.watch=asleepWatch({screen:state=>{seen.push(state);return state?new Promise(done=>{all.choose=done;}):Promise.resolve('');},
  wake:()=>{all.wakes++;return wake();},back:()=>all.backs++,woken:()=>all.woken++});
 return all;
}
test('the page says it is asleep once, and only the person wakes it',async()=>{
 const p=page();p.watch.answered(200);p.watch.answered(502);assert.deepEqual(p.seen,[]);
 for(let i=0;i<50;i++)p.watch.answered(421);
 await settle();assert.deepEqual(p.seen,['asleep']);assert.equal(p.wakes,0);
 p.choose('wake');await settle();
 assert.deepEqual(p.seen,['asleep','waking','']);assert.deepEqual([p.wakes,p.woken,p.watch.asleep()],[1,1,false]);
});
test('a wake that fails is offered again; a server woken elsewhere clears the screen',async()=>{
 const p=page(async()=>{throw Error('no');});p.watch.answered(421);
 p.choose('wake');await settle();assert.deepEqual(p.seen,['asleep','waking','failed']);
 p.watch.answered(200);await settle();assert.equal(p.seen.at(-1),'');assert.equal(p.woken,1);
 p.choose('wake');await settle();assert.equal(p.wakes,1,'an old press does nothing');
});
test('the list can be opened without waking it, and a new document gets the screen again',async()=>{
 const p=page();p.watch.answered(421);p.choose('back');await settle();
 assert.deepEqual([p.backs,p.wakes],[1,0]);p.watch.loaded();await settle();
 assert.deepEqual(p.seen,['asleep','asleep','asleep']);
 p.choose('wake');await settle();assert.equal(p.wakes,1);
});
test('the list can be opened while it wakes, and the wake goes on',async()=>{
 let up;const p=page(()=>new Promise(done=>{up=done;}));p.watch.answered(421);
 p.choose('wake');await settle();p.choose('back');await settle();
 assert.deepEqual([p.backs,p.wakes,p.watch.asleep()],[1,1,true]);
 up(true);await settle();assert.equal(p.watch.asleep(),false);
});
test('the server\'s own answers end the wait before the cloud says it is up',async()=>{
 let time=0,up;const seen=[];let choose,woken=0;
 const watch=asleepWatch({now:()=>time,woken:()=>woken++,wake:()=>new Promise(done=>{up=done;}),
  screen:state=>{seen.push(state);return state?new Promise(done=>{choose=done;}):Promise.resolve('');}});
 watch.answered(421);choose('wake');await settle();
 watch.answered(200);watch.answered(200);assert.equal(watch.asleep(),true,'a last reply from before it went');
 time=9000;watch.answered(421);watch.answered(200);assert.equal(watch.asleep(),true,'one answer is not enough');
 watch.answered(200);assert.deepEqual([watch.asleep(),woken,seen.at(-1)],[false,1,'']);
 up(false);await settle();assert.equal(seen.at(-1),'','the cloud\'s late word changes nothing');
 watch.answered(421);assert.equal(watch.asleep(),true,'and it can go to sleep again');
});
