'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {accountAction}=require('../desktop/account-actions.cjs');
function fixture(){
 const saved=[];
 const session={token:'private',expiresAt:Date.now()+60000,account:{name:'Before'}};
 const company={session,require(){},credential:()=>session.token,run:async work=>{saved.push(await work());}};
 const client={updateProfile:async(token,body)=>{assert.equal(token,'private');return {...session.account,...body};}};
 return {company,client,saved};
}
test('profile saves preserve the authenticated session and return no credential',async()=>{
 const f=fixture();const answer=await accountAction(f,'profile',{displayName:'After'});
 assert.deepEqual(answer,{ok:true});
 assert.deepEqual(f.saved,[{session:{token:'private',expiresAt:f.company.session.expiresAt},account:{name:'Before',displayName:'After'}}]);
});
test('unknown operations and invalid profile payloads are refused before transport',async()=>{
 const f=fixture();
 for(const [method,body] of [['unknown',{}],['profile',{roles:['owner']}],['profile',{displayName:''}],['profile',{picture:'https://example.com/avatar'}]])await assert.rejects(()=>accountAction(f,method,body));
 assert.equal(f.saved.length,0);
});
test('settings preserve conflict answers and refresh the account theme',async()=>{
 const f=fixture();let refreshed=0;
 f.refreshTheme=async()=>{refreshed++;};
 f.client.saveSettings=async(token,settings,revision)=>{assert.equal(token,'private');assert.equal(revision,3);return {settings,revision:4,conflict:true};};
 const answer=await accountAction(f,'saveSettings',{theme:'light'},3);
 assert.equal(answer.value.conflict,true);assert.equal(refreshed,1);
});
test('provider linking uses the current credential and the account action lock',async()=>{
 const f=fixture();let linked=false;
 f.link=async(provider,token)=>{assert.equal(provider,'microsoft');assert.equal(token,'private');linked=true;return {account:{},session:{}};};
 assert.deepEqual(await accountAction(f,'link','microsoft'),{ok:true});assert.ok(linked);
 await assert.rejects(()=>accountAction(f,'link','unknown'));
});
