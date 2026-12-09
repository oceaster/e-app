'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../desktop/account-mount.js'),'utf8').replace("import('/profiles/assets/account-host.mjs')",'Promise.resolve()');
async function seed(account){
 const node={dataset:{}};
 await vm.runInNewContext(source,{window:{__eappAccount:account},document:{querySelector:()=>node},setTimeout});
 return node.dataset;
}
test('the connected control starts with the uploaded picture',async()=>{
 const picture='data:image/png;base64,photo';
 const data=await seed({id:'EC-3',name:'Name',picture});
 assert.equal(data.accountAvatar,picture);assert.equal(JSON.parse(data.account).picture,picture);
});
test('the connected control resolves instance uploads and Minecraft through the avatar route on its first paint',async()=>{
 for(const microsoftLinked of [true,false]){
  const data=await seed({id:'EC-3',name:'Name',microsoftLinked});
  assert.equal(data.accountAvatar,'/profiles/avatar/3');
  assert.equal(JSON.parse(data.account).picture,data.accountAvatar);
 }
});
