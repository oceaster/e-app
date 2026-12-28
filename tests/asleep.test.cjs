'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {asleepWatch}=require('../desktop/asleep.cjs');
const settle=()=>new Promise(done=>setImmediate(done));

test('a window left open never wakes its server; the person coming back does, once',async()=>{
 let woken=0,finish;const watch=asleepWatch(()=>{woken++;return new Promise(done=>{finish=done;});});
 assert.equal(watch.touched(),false,'an awake server is left alone');
 for(let i=0;i<50;i++)watch.answered(421);
 await settle();assert.equal(woken,0);
 assert.equal(watch.touched(),true);assert.equal(watch.touched(),false,'one wake at a time');
 await settle();assert.equal(woken,1);
 watch.answered(200);finish();await settle();
 assert.equal(watch.touched(),false,'it answers again: nothing to wake');
});
test('a wake that fails can be asked for again, and a server error is not sleep',async()=>{
 let woken=0;const watch=asleepWatch(async()=>{woken++;throw Error('no');});
 watch.answered(502);assert.equal(watch.touched(),false);
 watch.answered(421);watch.answered(502);assert.equal(watch.touched(),true);await settle();
 assert.equal(watch.touched(),true);await settle();assert.equal(woken,2);
});
