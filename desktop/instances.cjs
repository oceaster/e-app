'use strict';
// THE ACCOUNT'S e-server INSTANCES: the first screen after sign-in, and the four things a person
// may do to one of them.
//
// Owen, 2026-11-09: after sign-in the client must land on the instance menu, each instance must
// carry a display name and a domain, and the owner must be able to rename, delete (cancelling the
// plan at the end of the paid period) and create a new one; a member must be able to leave. Those
// facts live on the Easter Company accounts service's instance plane, not on this disk, so this
// module is the client's half of that API and nothing else:
//
//     GET    /v2/accounts/instances                     every instance this account may use
//     GET    /v2/accounts/instance-plans                the plans the create page may offer
//     POST   /v2/accounts/instances                     create one, opening Stripe Checkout
//     PATCH  /v2/accounts/instances/{id}                rename the display name (owner)
//     DELETE /v2/accounts/instances/{id}                delete (owner): plan cancels at period end
//     DELETE /v2/accounts/instances/{id}/members/me     leave (member): remove my records
//
// THE RULES ARE THE CONNECTIONS LIST'S, deliberately: a READ is repeated once when the transport
// failed and never when the service answered; every call is bounded; a 4xx is an ANSWER whose code
// travels out unchanged so the renderer can say the true sentence; a store failure is never an
// empty list. The two lists differ in what they are about, not in how they are fetched.
//
// THE TOKEN NEVER COMES NEAR THE RENDERER. `credential()` is read per call by the main process and
// is the only thing that leaves this module's bearer header; the page names an instance, a name or
// a plan and never sees the Company session or the accounts origin.

const INSTANCES_PATH='/v2/accounts/instances';
const WAKE_PATH='/v2/instances';
const PLANS_PATH='/v2/accounts/instance-plans';
const COUPON_PATH='/v2/accounts/instance-coupons/check';
const READ_TIMEOUT_MS=10000;
const WRITE_TIMEOUT_MS=15000;
// Waking a sleeping server: how often to ask, and when to stop. A cold start is a machine booting.
const WAKE_POLL_MS=1500,WAKE_LIMIT_MS=5*60*1000;
const MAX_DISPLAY_NAME=80;
const PAID_WAIT_MS=30*60*1000;
const PAID=new Map(); // new servers this app has seen paid and the list does not name yet

/** Shown for a refusal whose code this client does not know; the service's own sentence wins. */
const FALLBACK='The instance service refused this request.';

const MESSAGES={
 invalid_session:'Sign in to your Easter Company account again.',
 instances_unavailable:'This account service does not offer instance management yet.',
 not_the_owner:'Only the account that owns this instance can do that.',
 not_a_member:'You are not a member of this instance.',
 not_found:'That instance is no longer on your account.',
 instance_exists:'That name is already used by another instance. Choose a different display name.',
 account_owns_an_instance:'Your account already owns an instance. Delete it before creating another.',
 invalid_display_name:'A display name is 1 to '+MAX_DISPLAY_NAME+' characters.',
 invalid_plan:'Choose one of the plans offered.',
 checkout_not_configured:'Plans are not available on this service yet, so a new instance cannot be paid for.',
 deletion_already_scheduled:'This e-server is already going to be deleted.',
 nothing_to_undo:'This e-server is not going to be deleted.',
 deletion_started:'This e-server has been deleted. It cannot be brought back.',
 owner_cannot_leave:'You own this instance, so you delete it rather than leave it.',
 rate_limited:'Too many changes at once. Wait a moment and try again.',
 database_unavailable:'Your instances could not be read. Try again in a moment.',
 unreachable:'The Easter Company account service could not be reached.',
 timeout:'The account service did not answer in time.',
 wake_timeout:'Your e-server is taking too long to wake up. Try again in a moment.',
 invalid_response:'The account service answered with something this app cannot read.'
};

class InstanceError extends Error{
 constructor(code,message,{status=0,detail=''}={}){
  super(message||detail||code);
  this.name='InstanceError';this.code=code;this.status=status;this.detail=detail||message||code;
 }
}

const text=value=>typeof value==='string'?value:'';
const number=value=>Number.isFinite(value)?value:null;
const iso=value=>typeof value==='string'&&value?value:null;

/** The origin a domain means. A domain is a HOST; the client always speaks https to it. */
function originOf(domain){
 const host=text(domain).trim().toLowerCase();
 return host?'https://'+host:'';
}

/** One instance, in the shape every view reads. Missing optional parts are explicit nulls so a
 *  renderer never has to tell "absent" from "the service does not have one". */
function instance(row){
 if(!row||typeof row!=='object')throw new InstanceError('invalid_response',MESSAGES.invalid_response);
 const id=text(row.id);
 if(!id)throw new InstanceError('invalid_response',MESSAGES.invalid_response);
 // AN INSTANCE CAN PREDATE DOMAINS. The plane registered instances before the field existed, and
 // a legacy row publishes domain:null rather than an invented address - so the menu must render
 // it (owner actions and all) instead of failing the whole list. `origin` falls back to the
 // domain when the service did not send one; an instance with neither is shown as having no
 // address yet and cannot be connected to.
 let domain=text(row.domain).trim().toLowerCase();
 let origin=text(row.origin);
 if(!domain&&origin){try{domain=new URL(origin).hostname.toLowerCase();}catch{domain='';}}
 if(!origin&&domain)origin=originOf(domain);
 const plan=row.plan&&typeof row.plan==='object'?row.plan:null;
 const billing=row.billing&&typeof row.billing==='object'?row.billing:null;
 const deletion=row.deletion&&typeof row.deletion==='object'?row.deletion:null;
 // Present only while a charge is unpaid: the strike, and when each thing happens if it stays so.
 const payment=row.payment&&typeof row.payment==='object'?row.payment:null;
 // Present only while a new server starts for the first time (e-cloud api/hosting_mark.py, setup).
 const setup=row.setup&&typeof row.setup==='object'?row.setup:null;
 const role=row.role==='owner'?'owner':row.role==='pending'?'pending':'member';
 return {
  id,
  displayName:text(row.displayName).trim()||domain.split('.')[0]||id,
  domain,
  origin,
  // Its address on the Tailscale network it joined, for a device on the same one (desktop/road.cjs).
  tailnet:/^(https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+\.ts\.net|http:\/\/127\.0\.0\.1:\d+)$/.test(text(row.tailnet))?row.tailnet:'',
  role,
  owned:role==='owner',
  ownerName:text(row.ownerName),
  rank:role==='owner'?'owner':row.rank==='admin'?'admin':'user',
  development:row.development===true,
  // Its own picture, small, as a data address; the card shows its first letter without one.
  picture:/^data:image\/png;base64,[A-Za-z0-9+/=]{1,90000}$/.test(text(row.picture))?row.picture:'',
  badge:typeof row.badge==='string'?row.badge.slice(0,60):'',
  inviteId:text(row.inviteId),
  usage:row.usage||{},
  state:text(row.state)||'active',
  plan:plan?{key:text(plan.key)||'',name:text(plan.name)||text(plan.key)||'',
   includedTokensBillions:number(plan.includedTokensBillions)}:null,
  pendingPlan:(row.pendingPlan&&typeof row.pendingPlan==='object')?{
   key:text(row.pendingPlan.key),effectiveAt:iso(row.pendingPlan.effectiveAt)}:null,
  billing:billing?{status:text(billing.status)||'none',cancelAtPeriodEnd:billing.cancelAtPeriodEnd===true,
   currentPeriodEnd:iso(billing.currentPeriodEnd)}:{status:'none',cancelAtPeriodEnd:false,currentPeriodEnd:null},
  deletion:{scheduledFor:deletion?iso(deletion.scheduledFor):null,switchesOffAt:deletion?iso(deletion.switchesOffAt):null},
  payment:payment?{strike:number(payment.strike)||1,switchesOffAt:iso(payment.switchesOffAt),deletesAt:iso(payment.deletesAt)}:null,
  setup:setup?{stage:text(setup.stage),percent:number(setup.percent),step:number(setup.step),steps:number(setup.steps),
   hint:text(setup.hint)}:null,
  createdAt:iso(row.createdAt),
  updatedAt:iso(row.updatedAt)
 };
}

function plan(row){
 if(!row||typeof row!=='object')throw new InstanceError('invalid_response',MESSAGES.invalid_response);
 const key=text(row.key);
 if(!key)throw new InstanceError('invalid_response',MESSAGES.invalid_response);
 return {
  key,
  name:text(row.name)||key,
  monthlyPence:number(row.monthlyPence),
  currency:text(row.currency)||'GBP',
  includedTokensBillions:number(row.includedTokensBillions),
  description:text(row.description),
  ingredients:row.ingredients&&typeof row.ingredients==='object'?{inside:amounts(row.ingredients.inside),extra:amounts(row.ingredients.extra)}:null
 };
}
/** What is in a plan, as the shop's card lists it. */
function amounts(rows){return Array.isArray(rows)?rows.map(row=>({name:text(row?.name),amount:text(row?.amount)})).filter(row=>row.name):[];}

/** One kind of extra usage a buyer may switch or limit before paying, in the service's own words. */
/** Who may connect to a new server besides the apps, as the service offers it. */
function outsideChoice(value){
 const choices=(Array.isArray(value&&value.choices)?value.choices:[]).filter(one=>one&&typeof one.key==='string'&&typeof one.name==='string')
  .map(one=>({key:one.key,name:text(one.name),description:text(one.description),available:one.available===true}));
 return choices.some(one=>one.available&&one.key===value.default)?{default:value.default,choices}:null;
}
function usageOption(row){
 if(!row||!text(row.key)||!text(row.name))return null;
 return {key:row.key,name:row.name,description:text(row.description),enabled:row.enabled===true,capCents:number(row.capCents)||0,
  includedIn:Array.isArray(row.includedIn)?row.includedIn.map(String):[]};
}

/**
 * @param {{origin:string, credential:Function, fetch?:Function, development?:boolean}} options
 *   `origin` is the accounts API origin the vendored account client authored; `credential()` is
 *   read per call so a refreshed session needs no rebuild.
 */
class Instances{
 constructor({origin,credential,token,fetch:fetchImpl,development=false,timeout}={}){
  if(!origin)throw Error('An instances client needs the accounts API origin.');
  this.origin=String(origin).replace(/\/+$/,'');
  this.development=!!development;
  // A test may shorten the bound; production never passes one, so the value is the constant.
  this.readTimeout=Number.isFinite(timeout)&&timeout>0?timeout:READ_TIMEOUT_MS;
  this.credential=credential||(()=>token);
  this.fetch=fetchImpl||((url,init)=>fetch(url,init));
 }

 /** One bounded call, with the read/answer rule stated at every caller. */
 async call(path,{method='GET',body,timeout,repeat=false}={}){
  const limit=Number.isFinite(timeout)&&timeout>0?timeout:this.readTimeout;
  const bearer=this.credential();
  if(!bearer)throw new InstanceError('invalid_session',MESSAGES.invalid_session);
  const attempt=async()=>{
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),limit);
   try{
    const headers={Authorization:'Bearer '+bearer,'Accept':'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    const response=await this.fetch(this.origin+path,{method,headers,
     body:body===undefined?undefined:JSON.stringify(body),signal:controller.signal,redirect:'error',cache:'no-store'});
    const raw=await response.text().catch(()=>'');
    let document=null;try{document=raw?JSON.parse(raw):null;}catch{document=null;}
    if(response.status===204)return null;
    if(response.ok)return document;
    let code=document&&typeof document.error==='string'?document.error:'invalid_response';
    // An unrouted path on the accounts API is API Gateway's own {"message":"Not Found"} with no
    // code. On the LIST that is "this service has not shipped the instance plane yet", which is a
    // capability fact and not a failure to report as one.
    if(!document||typeof document.error!=='string'){
     if(response.status===404)code='instances_unavailable';
     else if(response.status===503)code='database_unavailable';
    }
    const detail=document&&typeof document.message==='string'?document.message:
     document&&typeof document.detail==='string'?document.detail:'';
    throw new InstanceError(code,MESSAGES[code]||detail||FALLBACK,{status:response.status,detail});
   }catch(error){
    if(error instanceof InstanceError)throw error;
    if(error&&(error.name==='AbortError'||error.name==='TimeoutError'))throw new InstanceError('timeout',MESSAGES.timeout);
    throw new InstanceError('unreachable',MESSAGES.unreachable);
   }finally{clearTimeout(timer);}
  };
  if(!repeat)return attempt();
  try{return await attempt();}
  catch(error){
   if(!['unreachable','timeout'].includes(error.code))throw error;
   return attempt();
  }
 }

 /** Every instance this account owns or is a member of, in the service's order. */
 /** A server whose payment was just made. The service creates it when the bank's answer reaches it,
  *  a few seconds later; until the list names it, the list shows it as the first step of its setup. */
 bought(row){
  PAID.set(row.id,{until:Date.now()+PAID_WAIT_MS,row:{...row,setup:{stage:'payment',percent:4,step:1,steps:5,
   hint:'Payment approved. Waiting for the bank\u2019s confirmation to reach us.'}}});
 }
 /** At sign-out: the next person's list is their own. */
 forget(){PAID.clear();}
 async list(){
  try{
   const document=await this.call(INSTANCES_PATH,{repeat:true});
   // An answer without a list is not an empty list: it must never read as "you have no servers".
   if(!document||!Array.isArray(document.instances))throw new InstanceError('invalid_response',MESSAGES.invalid_response);
   const rows=document.instances.map(instance);
   for(const [id,held] of PAID){
    if(rows.some(row=>row.id===id)||Date.now()>held.until)PAID.delete(id);else rows.push(held.row);
   }
   return {instances:rows,count:rows.length};
  }catch(error){
   // The LIST path has no per-resource 404: a 404 here is this service not routing the plane at
   // all, which is a capability answer rather than a missing instance.
   if(error.status===404)throw new InstanceError('instances_unavailable',MESSAGES.instances_unavailable,{status:404});
   throw error;
  }
 }

 /** The plans the create page may offer, and whether this service sells any at all. */
 async plans(){
  let document;
  try{document=await this.call(PLANS_PATH,{repeat:true});}
  catch(error){
   // An unrouted catalogue is the same fact as an empty one: nothing to sell yet.
   if(error.status===404)return {configured:false,mode:null,plans:[]};
   throw error;
  }
  const rows=document&&Array.isArray(document.plans)?document.plans:[];
  return {
   configured:document&&document.configured===true,
   mode:document&&(document.mode==='test'||document.mode==='production')?document.mode:null,
   plans:rows.map(plan),
   usage:document&&Array.isArray(document.usage)?document.usage.map(usageOption).filter(Boolean):[],
   usageNote:text(document&&document.usageNote),
   changesPaused:text(document&&document.planChangesPaused),
   outside:outsideChoice(document&&document.outside)
  };
 }

 /** Create one. The service derives the instance id, records the plan and returns the Stripe
  *  Checkout URL. Nothing exists until that page is paid: paying is what creates the server. */
 async create({displayName,plan:planKey,spending,timezone,coupon,outsideAccess}={}){
  const name=String(displayName||'').trim();
  if(!name||name.length>MAX_DISPLAY_NAME)throw new InstanceError('invalid_display_name',MESSAGES.invalid_display_name);
  const document=await this.call(INSTANCES_PATH,{method:'POST',timeout:WRITE_TIMEOUT_MS,
   body:{displayName:name,plan:String(planKey||''),...(spending?{spending}:{}),...(timezone?{timezone}:{}),...(coupon?{coupon:String(coupon)}:{}),...(outsideAccess?{outsideAccess:String(outsideAccess)}:{})}});
  return {
   instance:instance(document&&document.instance),
   checkout:document&&document.checkout&&typeof document.checkout.url==='string'?document.checkout.url:null,
   // The account has no email: the purchase goes ahead and the person is told (Owen, 2026-12-23).
   warning:document&&document.checkout&&typeof document.checkout.warning==='string'?document.checkout.warning:null
  };
 }

 /** What a discount code takes off a new server. A code that cannot be used is refused in the service's words. */
 async coupon(code){
  const answer=await this.call(COUPON_PATH,{method:'POST',body:{code:String(code||'')}});
  if(!answer||!text(answer.code)||!text(answer.words))throw new InstanceError('invalid_response',MESSAGES.invalid_response);
  return {code:answer.code,words:answer.words,percentOff:number(answer.percentOff),amountOffCents:number(answer.amountOffCents)||0,months:number(answer.months)||0};
 }

 /** Rename the display name. Owner only, enforced by the service. */
 async rename(id,displayName){
  const name=String(displayName||'').trim();
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  if(!name||name.length>MAX_DISPLAY_NAME)throw new InstanceError('invalid_display_name',MESSAGES.invalid_display_name);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id)),
   {method:'PATCH',body:{displayName:name},timeout:WRITE_TIMEOUT_MS});
  return instance(document&&document.instance);
 }

 /** This person has just opened it: the website's homepage shows the server opened last. Best effort. */
 async opened(id){
  try{await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id)),{method:'PATCH',body:{opened:true},timeout:WRITE_TIMEOUT_MS});return true;}
  catch{return false;}
 }

 /** Change an owned instance's plan. Upgrade is prorated by the service; downgrade takes
  *  the lower price now. The service owns Stripe and the proration policy. */
 async changePlan(id,planKey){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  if(!planKey)throw new InstanceError('invalid_plan',MESSAGES.invalid_plan);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/plan',
   {method:'PATCH',body:{plan:String(planKey)},timeout:WRITE_TIMEOUT_MS});
  return instance(document&&document.instance);
 }

 /** Stripe's page for the card that pays for this one server. Works while the server is off. */
 async paymentMethod(id){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/payment-method',
   {method:'POST',timeout:WRITE_TIMEOUT_MS});
  if(!document||typeof document.url!=='string')throw new InstanceError('invalid_response',MESSAGES.invalid_response);
  return document.url;
 }

 /** Keep an owned instance that is going to be deleted. Null when it is kept; the address of
  *  the plan's payment page when it has already switched off and the plan must be paid again. */
 async undo(id){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/undo',
   {method:'POST',timeout:WRITE_TIMEOUT_MS});
  return document&&typeof document.url==='string'?document.url:null;
 }

 /** Delete, now, an owned instance that is already going to be deleted. Its plan ends at once
  *  with no refund and its open bills are paid if they can be; the service may finish the
  *  erasing a little later (202), but the server is gone to its owner either way. */
 async removeNow(id){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/delete-now',
   {method:'POST',timeout:WRITE_TIMEOUT_MS});
  return {deleted:true,pending:!!(document&&document.pending)};
 }

 /** Delete an owned instance. The plan is cancelled at the end of the paid period, so the
  *  answer carries the deadline rather than claiming the instance is already gone. */
 async remove(id){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  const document=await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id)),
   {method:'DELETE',timeout:WRITE_TIMEOUT_MS});
  if(!document)return {deleted:true,instance:null,deletion:{scheduledFor:null}};
  return {
   deleted:false,
   instance:document.instance?instance(document.instance):null,
   deletion:{scheduledFor:document.deletion?iso(document.deletion.scheduledFor):null}
  };
 }

 /** What the rack says about one server: 'runtime' (is it awake), 'schedule' (its hours) or 'billing' (what it costs).
  *  The service decides who may ask. */
 async read(id,what){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  if(!['runtime','schedule','billing'].includes(what))throw Error('Unknown question.');
  return this.call((what==='runtime'?WAKE_PATH:INSTANCES_PATH)+'/'+encodeURIComponent(String(id))+'/'+what);
 }
 /** The timezone its sleep and work hours are kept in. Answers with the saved schedule. */
 async setZone(id,zone){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  return this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/schedule',{method:'PUT',body:{zone:String(zone||'')},timeout:WRITE_TIMEOUT_MS});
 }

 /** Start a sleeping server and wait until it answers. True when it can be connected to, false
  *  when `current()` says nobody is waiting any more.
  *
  *  A server we do not host, or a service that cannot be asked, is not a reason to refuse the
  *  person: they connect as they always did, and the server answers for itself. Only a server we
  *  KNOW is starting is waited for. `onWaking` is told once, when there is something to wait for. */
 async awake(id,{onWaking=()=>{},current=()=>true,sleep=ms=>new Promise(done=>setTimeout(done,ms)),now=Date.now}={}){
  if(!id)return current();
  const until=now()+WAKE_LIMIT_MS;let waking=false;
  while(current()){
   let state='';
   try{
    const answer=await this.call(WAKE_PATH+'/'+encodeURIComponent(String(id))+'/wake',{method:'POST'});
    state=text(answer&&answer.state);
   }catch(error){if(!waking)return current();}
   if(state==='ready')return current();
   if(state==='starting'&&!waking){waking=true;onWaking();}
   if(!waking)return current();
   if(now()>=until)throw new InstanceError('wake_timeout',MESSAGES.wake_timeout);
   await sleep(WAKE_POLL_MS);
  }
  return false;
 }

 /** Leave an instance somebody else owns: this account's membership and the per-instance records
  *  the service holds for it are removed, and the caller removes it from the local list too. */
 async invitation(id,inviteId,action){
  if(!id||!inviteId||!['accept','decline'].includes(action))throw new Error('Choose a pending invitation.');
  return this.call(INSTANCES_PATH+'/'+encodeURIComponent(id)+'/invitations',
   {method:'POST',body:{inviteId,action},timeout:WRITE_TIMEOUT_MS});
 }

 async leave(id){
  if(!id)throw new InstanceError('not_found',MESSAGES.not_found);
  await this.call(INSTANCES_PATH+'/'+encodeURIComponent(String(id))+'/members/me',
   {method:'DELETE',timeout:WRITE_TIMEOUT_MS,repeat:true});
  return {ok:true};
 }
}

// ── what the list KNOWS, shared by the desktop and Android apps ───────────────────────────────
// Owen, 2026-12-15: the app told an owner they had no server while it was still asking. "You have
// none" is a claim only the service's own answer can make, so each state is one fact:
//   idle     nothing asked yet                loading  asking now
//   ready    answered, with rows              empty    answered, and there are none
//   error    the question failed (rows, if any, are the last known ones)
// `saved` is true while the rows are this device's copy and the service has not confirmed them.
// `at` is when the service last confirmed them; `account` is whose they are.
const NO_LIST={state:'idle',rows:[],error:'',available:true,account:'',at:0,saved:false};
function beginList(previous,account,saved){
 const own=previous&&previous.account===account;
 const held=own&&previous.at?previous:saved?{rows:saved.rows,at:saved.at,saved:true}:NO_LIST;
 return {...NO_LIST,account,rows:held.rows,at:held.at,saved:held.saved,state:'loading'};
}
function answeredList(account,rows,now=Date.now()){
 return {...NO_LIST,account,rows,at:now,state:rows.length?'ready':'empty'};
}
function failedList(previous,error){
 return {...previous,state:'error',error:(error&&error.message)||'Your e-servers could not be loaded.',
  available:!(error&&error.code==='instances_unavailable')};
}
/** This device's copy for one account, or null when it is missing or cannot be trusted. */
function savedList(document,account){
 try{
  const held=document&&document[account];
  if(!held||!Number.isFinite(held.at)||held.at<=0||!Array.isArray(held.rows))return null;
  return {at:held.at,rows:held.rows.map(instance)};
 }catch{return null;}
}

module.exports={NO_LIST,beginList,answeredList,failedList,savedList,Instances,InstanceError,instance,plan,originOf,MESSAGES,INSTANCES_PATH,PLANS_PATH,
 MAX_DISPLAY_NAME,READ_TIMEOUT_MS,WRITE_TIMEOUT_MS,WAKE_POLL_MS,WAKE_LIMIT_MS};
