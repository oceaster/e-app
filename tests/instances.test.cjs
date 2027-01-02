'use strict';
// THE ACCOUNT'S INSTANCES: the client's half of the accounts service's instance plane.
//
// desktop/instances.cjs is what the first screen after sign-in is made of. This file exercises
// everything about it that can be proved without Electron: the exact request per verb, the shape
// the renderer reads, the retry policy (a read and a leave may be repeated, a create/rename/delete
// may not), the code carried out of every refusal, and the two answers that mean "this service
// has not shipped the plane yet" rather than "you did something wrong".
const test=require('node:test'),assert=require('node:assert/strict');
const {Instances,InstanceError,instance,plan,originOf,MESSAGES,MAX_DISPLAY_NAME}=require('../desktop/instances.cjs');

const ORIGIN='https://accounts.example.test';
const TOKEN='tok_test_secret_value';
const ROW={
 id:'cy',displayName:'Cy',domain:'cy.instance.easter.company',origin:'https://cy.instance.easter.company',
 role:'owner',state:'active',createdAt:'2026-11-01T00:00:00Z',updatedAt:'2026-11-01T00:00:00Z',
 plan:{key:'family',name:'Family',includedTokensBillions:0},
 billing:{status:'active',cancelAtPeriodEnd:false,currentPeriodEnd:'2026-12-01T00:00:00Z'},
 deletion:{scheduledFor:null}
};

function transport(answers){
 const calls=[];
 const fetch=async(url,init={})=>{
  calls.push({url:String(url),method:init.method||'GET',headers:init.headers||{},body:init.body?JSON.parse(init.body):undefined});
  const next=answers.shift();
  if(next===undefined)throw Error('unexpected request '+url);
  if(next instanceof Error)throw next;
  const status=next.status===undefined?200:next.status;
  return {status,ok:status>=200&&status<300,text:async()=>JSON.stringify(next.body===undefined?null:next.body)};
 };
 return {fetch,calls};
}
function client(answers,options={}){
 const spy=transport(answers);
 const instances=new Instances({origin:ORIGIN,token:TOKEN,fetch:spy.fetch,...options});
 return {instances,calls:spy.calls};
}

test('the token leaves as one Bearer header and never comes back in the answer',async()=>{
 const {instances}=client([{body:{instances:[ROW],count:1}}]);
 const answer=await instances.list();
 assert.equal(JSON.stringify(answer).includes(TOKEN),false);
});

test('the list is read from the account route, in the shape the menu renders',async()=>{
 const {instances,calls}=client([{body:{instances:[ROW],count:1}}]);
 const answer=await instances.list();
 assert.equal(calls[0].url,ORIGIN+'/v2/accounts/instances');
 assert.equal(calls[0].method,'GET');
 assert.equal(calls[0].headers.Authorization,'Bearer '+TOKEN);
 assert.deepEqual(answer.instances[0],{
  id:'cy',displayName:'Cy',domain:'cy.instance.easter.company',origin:'https://cy.instance.easter.company',tailnet:'',
  role:'owner',owned:true,ownerName:'',rank:'owner',development:false,picture:'',badge:'',inviteId:'',usage:{},state:'active',
  plan:{key:'family',name:'Family',includedTokensBillions:0},
  pendingPlan:null,
  billing:{status:'active',cancelAtPeriodEnd:false,currentPeriodEnd:'2026-12-01T00:00:00Z'},
  deletion:{scheduledFor:null,switchesOffAt:null},createdAt:'2026-11-01T00:00:00Z',updatedAt:'2026-11-01T00:00:00Z',payment:null,setup:null
 });
});

test('a failed payment keeps its strike and its times',async()=>{
 const payment={strike:2,failedAt:'2026-12-16T00:00:00Z',switchesOffAt:'2026-12-17T00:00:00Z',endsAt:'2026-12-18T00:00:00Z',deletesAt:'2026-12-19T00:00:00Z'};
 const {instances}=client([{body:{instances:[{...ROW,payment}]}}]);
 const {instances:[row]}=await instances.list();
 assert.deepEqual(row.payment,{strike:2,switchesOffAt:'2026-12-17T00:00:00Z',deletesAt:'2026-12-19T00:00:00Z'});
});

test('a member is not an owner, and a row with no plan or billing says so with nulls',async()=>{
 const {instances}=client([{body:{instances:[{...ROW,role:'member',plan:null,billing:null,deletion:null}]}}]);
 const {instances:[row]}=await instances.list();
 assert.equal(row.owned,false);
 assert.equal(row.role,'member');
 assert.equal(row.plan,null);
 assert.deepEqual(row.billing,{status:'none',cancelAtPeriodEnd:false,currentPeriodEnd:null});
 assert.deepEqual(row.deletion,{scheduledFor:null,switchesOffAt:null});
 assert.equal(row.pendingPlan,null);
});

test('an invitation is its own kind of row, answered by its id',async()=>{
 const {instances,calls}=client([{body:{instances:[{id:'cy',displayName:'Cy',role:'pending',ownerName:'Ada',inviteId:'abc'}]}},{body:{ok:true}}]);
 const {instances:[row]}=await instances.list();
 assert.equal(row.role,'pending');assert.equal(row.owned,false);assert.equal(row.origin,'');assert.equal(row.ownerName,'Ada');
 await instances.invitation('cy',row.inviteId,'accept');
 assert.equal(calls[1].url,ORIGIN+'/v2/accounts/instances/cy/invitations');
 assert.equal(calls[1].method,'POST');
 await assert.rejects(()=>instances.invitation('cy','abc','invite'),/pending invitation/);
});

test('an unrouted list is a capability answer, not a failure sentence',async()=>{
 const {instances}=client([{status:404,body:{message:'Not Found'}}]);
 await assert.rejects(()=>instances.list(),error=>{
  assert.equal(error.code,'instances_unavailable');
  assert.equal(error.message,MESSAGES.instances_unavailable);
  return true;
 });
});

test('an unrouted plan catalogue is an empty catalogue, not a broken page',async()=>{
 const {instances}=client([{status:404,body:{message:'Not Found'}}]);
 assert.deepEqual(await instances.plans(),{configured:false,mode:null,plans:[]});
});

test('the options for extra usage come from the service, and the choice goes back with the order',async()=>{
 const {instances,calls}=client([{body:{configured:true,mode:'test',plans:[],usageNote:'Paying also authorises…',usage:[
  {key:'fullSpeed',name:'Overclock CPU',description:'Faster',enabled:true,capCents:100,includedIn:['ultimate']},{key:'nameless'}]}},
  {status:201,body:{instance:ROW,checkout:{url:'https://checkout.stripe.com/c/pay/cs_test_1'}}}]);
 const answer=await instances.plans(),spending={fullSpeed:{enabled:false,capCents:100}};
 assert.equal(answer.usageNote,'Paying also authorises…');
 assert.deepEqual(answer.usage,[{key:'fullSpeed',name:'Overclock CPU',description:'Faster',enabled:true,capCents:100,includedIn:['ultimate']}]);
 await instances.create({displayName:'Cy',plan:'nano',spending,timezone:'Asia/Tokyo'});
 assert.deepEqual(calls[1].body,{displayName:'Cy',plan:'nano',spending,timezone:'Asia/Tokyo'});
});

test('the plan list is formatted from the service, key and all',async()=>{
 const {instances,calls}=client([{body:{configured:true,mode:'test',plans:[
  {key:'family',name:'Family',monthlyPence:1299,currency:'GBP',includedTokensBillions:0,description:'Metered'}
 ]}}]);
 const answer=await instances.plans();
 assert.equal(calls[0].url,ORIGIN+'/v2/accounts/instance-plans');
 assert.equal(answer.mode,'test');
 assert.equal(answer.plans[0].key,'family');
 assert.equal(answer.plans[0].monthlyPence,1299);
});

test('create sends a display name and a plan, never an address, and answers the Checkout URL',async()=>{
 const {instances,calls}=client([{status:201,body:{instance:ROW,checkout:{url:'https://checkout.stripe.com/c/pay/cs_test_1',sessionId:'cs_test_1'}}}]);
 const answer=await instances.create({displayName:'  Cy  ',domain:'typed.example',plan:'family'});
 assert.equal(calls[0].url,ORIGIN+'/v2/accounts/instances');
 assert.equal(calls[0].method,'POST');
 assert.deepEqual(calls[0].body,{displayName:'Cy',plan:'family'});
 assert.equal(answer.checkout,'https://checkout.stripe.com/c/pay/cs_test_1');
 assert.equal(answer.instance.id,'cy');
});

test('create passes on the service\'s no-email warning, and answers none when there is none',async()=>{
 const warned=client([{status:201,body:{instance:ROW,checkout:{url:'https://checkout.stripe.com/c/pay/cs_test_2',sessionId:'cs_test_2',warning:'Add an email.'}}}]);
 assert.equal((await warned.instances.create({displayName:'Cy',plan:'family'})).warning,'Add an email.');
 const quiet=client([{status:201,body:{instance:ROW,checkout:{url:'https://checkout.stripe.com/c/pay/cs_test_3',sessionId:'cs_test_3'}}}]);
 assert.equal((await quiet.instances.create({displayName:'Cy',plan:'family'})).warning,null);
});

test('create checks the fields before a round trip',async()=>{
 const {instances,calls}=client([]);
 await assert.rejects(()=>instances.create({displayName:'',plan:'family'}),e=>e.code==='invalid_display_name');
 await assert.rejects(()=>instances.create({displayName:'x'.repeat(MAX_DISPLAY_NAME+1),plan:'family'}),e=>e.code==='invalid_display_name');
 assert.equal(calls.length,0);
 assert.equal(originOf('Cy.Example.Test'),'https://cy.example.test');
});

test('a refusal code and the service sentence travel out unchanged',async()=>{
 const {instances}=client([{status:409,body:{error:'instance_exists',message:'Taken.'}}]);
 await assert.rejects(()=>instances.create({displayName:'Cy',plan:'family'}),error=>{
  assert.equal(error.code,'instance_exists');
  assert.equal(error.status,409);
  assert.equal(error.message,MESSAGES.instance_exists);
  return true;
 });
});

test('rename sends one display name to one instance',async()=>{
 const {instances,calls}=client([{body:{instance:{...ROW,displayName:'Cyan'}}}]);
 const answer=await instances.rename('cy',' Cyan ');
 assert.equal(calls[0].url,ORIGIN+'/v2/accounts/instances/cy');
 assert.equal(calls[0].method,'PATCH');
 assert.deepEqual(calls[0].body,{displayName:'Cyan'});
 assert.equal(answer.displayName,'Cyan');
});

test('opening a server is noted on that server, and a refusal never stops it',async()=>{
 const {instances,calls}=client([{body:{opened:true}},{status:404,body:{error:'instance_not_found'}}]);
 assert.equal(await instances.opened('cy'),true);
 assert.deepEqual([calls[0].url,calls[0].method,calls[0].body],[ORIGIN+'/v2/accounts/instances/cy','PATCH',{opened:true}]);
 assert.equal(await instances.opened('gone'),false);
});

test('delete answers the deadline rather than claiming the instance is gone',async()=>{
 const {instances,calls}=client([{body:{instance:{...ROW,billing:{...ROW.billing,status:'canceling',cancelAtPeriodEnd:true}},
  deletion:{scheduledFor:'2026-12-01T00:00:00Z'}}}]);
 const answer=await instances.remove('cy');
 assert.equal(calls[0].method,'DELETE');
 assert.equal(answer.deleted,false);
 assert.equal(answer.deletion.scheduledFor,'2026-12-01T00:00:00Z');
});

test('undo keeps a running server, and gives the payment page of one that switched off',async()=>{
 const {instances,calls}=client([{body:{instance:ROW,url:null}},{body:{instance:ROW,url:'https://checkout.stripe.com/c/x'}}]);
 assert.equal(await instances.undo('cy'),null);
 assert.equal(await instances.undo('cy'),'https://checkout.stripe.com/c/x');
 assert.ok(calls.every(call=>call.url===ORIGIN+'/v2/accounts/instances/cy/undo'&&call.method==='POST'));
});

test('delete with no plan is gone now, and says so',async()=>{
 const {instances}=client([{status:204}]);
 assert.deepEqual(await instances.remove('cy'),{deleted:true,instance:null,deletion:{scheduledFor:null}});
});

test('leave is a repeatable DELETE of the caller own membership',async()=>{
 const {instances,calls}=client([{status:204}]);
 const answer=await instances.leave('cy');
 assert.equal(answer.ok,true);
 assert.equal(calls[0].url,ORIGIN+'/v2/accounts/instances/cy/members/me');
 assert.equal(calls[0].method,'DELETE');
});

test('the owner cannot leave, and the service sentence is what the page prints',async()=>{
 const {instances}=client([{status:403,body:{error:'owner_cannot_leave',message:'You own this instance, so you delete it rather than leave it.'}}]);
 await assert.rejects(()=>instances.leave('cy'),error=>{
  assert.equal(error.code,'owner_cannot_leave');
  assert.equal(error.message,MESSAGES.owner_cannot_leave);
  return true;
 });
});

test('a read is repeated once when the transport failed, and an answer never is',async()=>{
 const flaky=client([Error('socket hang up'),{body:{instances:[ROW],count:1}}]);
 assert.equal((await flaky.instances.list()).instances.length,1);
 assert.equal(flaky.calls.length,2);

 const refused=client([{status:409,body:{error:'deletion_already_scheduled',message:'Already scheduled.'}},{body:{}}]);
 await assert.rejects(()=>refused.instances.remove('cy'),e=>e.code==='deletion_already_scheduled');
 assert.equal(refused.calls.length,1);
});

test('no session is refused without a request, and every call is bounded',async()=>{
 const bare=new Instances({origin:ORIGIN,credential:()=>'',fetch:async()=>{throw Error('should not be called');}});
 await assert.rejects(()=>bare.list(),e=>e.code==='invalid_session');

 const hung=new Instances({origin:ORIGIN,token:TOKEN,timeout:25,
  fetch:(url,init)=>new Promise((resolve,reject)=>{
   init.signal.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})));
  })});
 const started=Date.now();
 await assert.rejects(()=>hung.list(),e=>e.code==='timeout');
 assert.ok(Date.now()-started<2000);
});

test('a missing or unreadable row is a refusal, never a half-drawn screen',()=>{
 assert.throws(()=>instance(null),e=>e.code==='invalid_response');
 assert.throws(()=>instance({domain:'x.example'}),e=>e.code==='invalid_response');
 assert.throws(()=>plan(null),e=>e.code==='invalid_response');
 assert.equal(instance({id:'x',domain:'x.example'}).displayName,'x');
});

test('an instance that predates domains still renders, without an address it does not have',()=>{
 // The account service's own registration predates the domain field and publishes domain:null
 // rather than an invented host. The menu must draw the row (and its owner actions) and must
 // not pretend there is a place to connect to.
 const legacy=instance({id:'easter-server',displayName:'Easter-Server',domain:null,origin:null,role:'owner'});
 assert.equal(legacy.displayName,'Easter-Server');
 assert.equal(legacy.domain,'');
 assert.equal(legacy.origin,'');
 assert.equal(legacy.owned,true);
 // A row whose origin survived but whose domain did not still gets its domain from the origin.
 const fromOrigin=instance({id:'old',origin:'https://Old.Example.Test',role:'member'});
 assert.equal(fromOrigin.domain,'old.example.test');
 assert.equal(fromOrigin.origin,'https://Old.Example.Test');
});

test('an answer without a list is a failure, never "you have none"', async () => {
  for (const body of ['{}', 'null', '<html>', '{"instances":null}']) {
    const client = new Instances({ origin: 'https://accounts.test', token: 't', fetch: async () => new Response(body, { status: 200 }) });
    await assert.rejects(client.list(), { code: 'invalid_response' }, body);
  }
});

test('the saved list is shown while asking, kept on failure, and belongs to one account', () => {
  const { beginList, answeredList, failedList, savedList, NO_LIST } = require('../desktop/instances.cjs');
  const rows = [{ id: 'a', displayName: 'Home', domain: 'home.test', role: 'owner' }];
  const disk = JSON.parse(JSON.stringify({ 1: { at: 5, rows } }));
  const saved = savedList(disk, '1');
  assert.equal(saved.rows[0].owned, true);
  for (const bad of [null, {}, { 1: { at: 0, rows } }, { 1: { at: 5, rows: [{}] } }, { 1: { at: 5 } }]) assert.equal(savedList(bad, '1'), null);
  const asking = beginList(NO_LIST, '1', saved);
  assert.deepEqual([asking.state, asking.rows.length, asking.saved], ['loading', 1, true]);
  const failed = failedList(asking, Error('No.'));
  assert.deepEqual([failed.state, failed.rows.length, failed.at], ['error', 1, 5]);
  const answered = answeredList('1', [], 9);
  assert.deepEqual([answered.state, answered.saved, answered.at], ['empty', false, 9]);
  assert.equal(beginList(asking, '2', null).rows.length, 0, 'another account never sees these rows');
});

test('delete now posts once and the server is gone, even while the service finishes erasing',async()=>{
 const {instances,calls}=client([{status:204},{status:202,body:{pending:true}}]);
 assert.deepEqual(await instances.removeNow('cy'),{deleted:true,pending:false});
 assert.deepEqual(await instances.removeNow('cy'),{deleted:true,pending:true});
 assert.ok(calls.every(call=>call.url===ORIGIN+'/v2/accounts/instances/cy/delete-now'&&call.method==='POST'));
});

// ── waking a sleeping server ──────────────────────────────────────────────────────────────────
const starting={status:202,body:{state:'starting'}},ready={body:{state:'ready'}};
const quick={sleep:async()=>{}};

test('a sleeping server is asked for until it is ready, and the person is told once',async()=>{
 const {instances,calls}=client([starting,starting,{status:503,body:{error:'database_unavailable'}},ready]);
 let told=0;
 assert.equal(await instances.awake('cy',{...quick,onWaking:()=>told++}),true);
 assert.equal(told,1);
 assert.deepEqual([...new Set(calls.map(call=>call.method+' '+call.url))],['POST '+ORIGIN+'/v2/instances/cy/wake']);
});
test('a running server, one we do not host, and an unreachable service are connected to at once',async()=>{
 for(const answer of [ready,{status:409,body:{error:'not_startable'}},{status:404,body:{message:'Not Found'}},Error('offline')]){
  const {instances,calls}=client([answer]);let told=0;
  assert.equal(await instances.awake('cy',{...quick,onWaking:()=>told++}),true);
  assert.equal(calls.length,1);assert.equal(told,0);
 }
});
test('a wait nobody wants ends, and one that never finishes says so',async()=>{
 let wanted=true;
 const left=client([starting,starting]);
 assert.equal(await left.instances.awake('cy',{current:()=>wanted,sleep:async()=>{wanted=false;}}),false);
 let clock=0;
 const slow=client(Array.from({length:200},()=>starting));
 await assert.rejects(slow.instances.awake('cy',{sleep:async ms=>{clock+=ms;},now:()=>clock}),{code:'wake_timeout'});
});

test('a server just paid for is in the list from the first moment, until the service names it',async()=>{
 const setup={stage:'starting',percent:44,step:4,steps:5,hint:'Starting it.'};
 const {instances}=client([{body:{instances:[ROW]}},{body:{instances:[ROW,{...ROW,id:'new',setup}]}},{body:{instances:[ROW]}}]);
 instances.bought({...instance(ROW),id:'new',displayName:'New'});
 let rows=(await instances.list()).instances;
 assert.equal(rows[1].id,'new');assert.deepEqual([rows[1].setup.stage,rows[1].setup.step,rows[1].setup.steps],['payment',1,5]);
 rows=(await instances.list()).instances;
 assert.equal(rows.length,2);assert.deepEqual(rows[1].setup,setup);
 assert.equal((await instances.list()).instances.length,1,'and it is the service\u2019s from then on');
});
