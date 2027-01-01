'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {choose,homeOf,RoadWatch}=require('../desktop/road.cjs');
const {instance}=require('../desktop/instances.cjs');
const HOME='https://cy.instance.easter.company',TAILNET='https://cy.tail1.ts.net',ROWS=[{origin:HOME,tailnet:TAILNET},{origin:'https://b.instance.easter.company',tailnet:''}];

test('only a tailnet address is taken from the service',()=>{
 const row=tailnet=>instance({id:'cy',domain:'cy.instance.easter.company',tailnet}).tailnet;
 assert.equal(row(TAILNET),TAILNET);
 for(const bad of ['https://evil.example','http://cy.tail1.ts.net','https://cy.ts.net.evil.example','https://a@cy.tail1.ts.net',TAILNET+'/x',null,7])assert.equal(row(bad),'',String(bad));
});
test('it starts on the tailnet when that answers, and on the public address otherwise',async()=>{
 assert.equal(await choose(ROWS,HOME,async()=>true),TAILNET);
 assert.equal(await choose(ROWS,HOME,async()=>false),HOME);
 assert.equal(await choose(ROWS,ROWS[1].origin,async()=>assert.fail('nothing to ask')),ROWS[1].origin);
 assert.equal(homeOf(ROWS,TAILNET),HOME);assert.equal(homeOf(ROWS,HOME),HOME);
});
test('it moves only at a quiet moment, and leaves a dead road after a second look',async()=>{
 const up=new Set([HOME]),taken=[];let road=HOME,quiet=false,safe=true;
 const watch=new RoadWatch({rows:()=>ROWS,home:()=>HOME,road:()=>road,answers:async one=>up.has(one),quiet:()=>quiet,safe:async()=>safe,take:async to=>{taken.push(to);road=to;}});
 await watch.look();up.add(TAILNET);await watch.look();assert.deepEqual(taken,[],'somebody is using it');
 quiet=true;safe=false;await watch.look();assert.deepEqual(taken,[],'something would be lost');
 safe=true;await watch.look();await watch.look();assert.deepEqual(taken,[TAILNET]);
 quiet=false;up.delete(TAILNET);await watch.look();assert.equal(road,TAILNET,'one miss is a hitch');
 up.add(TAILNET);await watch.look();up.delete(TAILNET);await watch.look();assert.equal(road,TAILNET,'the count began again');
 await watch.look();assert.equal(road,HOME);
});
