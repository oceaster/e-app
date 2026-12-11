'use strict';
// Exercise the real setup document and the corporate site's vendored account UI.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'e-app-account-')));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:true,width:680,height:860,webPreferences:{preload:path.join(__dirname,'fixtures/shell-bridge.cjs'),contextIsolation:true,sandbox:true}});
 const errors=[];win.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message);});
 const evaluate=code=>win.webContents.executeJavaScript(code,true);
 const wait=()=>new Promise(resolve=>setTimeout(resolve,180));
 await win.loadFile(path.join(__dirname,'../desktop/shell.html'));await wait();
 const account={id:'EC-7',name:'Owen Easter',username:'oceaster',providers:['microsoft'],microsoftLinked:true};
 const push=async data=>{await evaluate(`window.__barTest.push(${JSON.stringify(data)})`);await wait();};
 assert.equal(await evaluate(`document.querySelector('#account-pill').hidden`),true,'the sign-in page has no redundant nav Sign in button');
 assert.equal(await evaluate(`document.querySelector('#app-home').textContent`),'Easter Company');
 await push({phase:'setup',account,accountReady:true});
 assert.equal(await evaluate(`document.querySelector('.web-account-initial').textContent`),'O');
 assert.equal(await evaluate(`document.querySelector('#account-button').offsetHeight`),40,'the face pill has the corporate height');
 for(const width of [680,360,240]){
  win.setContentSize(width,860);await wait();
  await evaluate(`document.querySelector('#account-button').click()`);await wait();
  const bounds=await evaluate(`(async()=>{const drawer=document.querySelector('#account-menu');await Promise.all(drawer.getAnimations().map(animation=>animation.finished));const b=drawer.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:innerWidth,height:innerHeight,open:drawer.open};})()`);
  assert.ok(bounds.open&&bounds.left>=0&&bounds.right===bounds.width&&bounds.top===0&&bounds.bottom===bounds.height,JSON.stringify(bounds));
  await evaluate(`document.querySelector('#account-menu .web-account-drawer-close').click()`);
  assert.equal(await evaluate(`document.activeElement.id`),'account-button','drawer close restores focus');
  await evaluate(`document.querySelector('#account-button').click()`);
  await evaluate(`document.querySelector('#account-menu').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:1,clientY:300}))`);
  assert.equal(await evaluate(`document.querySelector('#account-menu').open`),false,'outside press dismisses');
 }
 win.setContentSize(680,860);
 for(const [index,id] of [[0,'company-profile'],[1,'company-linked-accounts'],[2,'user-settings']]){
  await evaluate(`document.querySelector('#account-button').click();document.querySelectorAll('#account-menu > button')[${index}].click()`);await wait();
  assert.equal(await evaluate(`!!document.querySelector('dialog[open]')`),true,id+' opens');
  const visible=await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),b=d.getBoundingClientRect();return {width:b.width,height:b.height,display:getComputedStyle(d).display};})()`);
  assert.ok(visible.width>0&&visible.height>0&&visible.display!=='none',id+' is visible');
  if(index===0){
   await evaluate(`const f=document.querySelector('[data-name-form]');f.querySelector('input').value='Updated Name';f.requestSubmit()`);await wait();
   const calls=await evaluate(`window.__barTest.calls()`);
   assert.ok(calls.some(c=>c[0]==='accountRequest'&&c[1]==='profile'&&c[2].displayName==='Updated Name'),'name change reaches the authenticated bridge');
  }
  if(index===2){
   await evaluate(`document.querySelector('input[name="es-theme"][value="light"]').click();document.querySelector('dialog[open] .es-primary').click()`);await wait();
   const calls=await evaluate(`window.__barTest.calls()`);
   assert.ok(calls.some(c=>c[0]==='accountRequest'&&c[1]==='saveSettings'&&c[2].theme==='light'),'settings save reaches the account service bridge');
  }
  await evaluate(`document.querySelector('dialog[open]')?.close()`);await wait();
 }
 const images=await evaluate(`(()=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(8,8,8,8);x.fillStyle='blue';x.fillRect(40,8,8,8);return {skin:c.toDataURL()};})()`);
 await push({account:{...account,skin:images.skin}});
 assert.equal(await evaluate(`document.querySelector('.web-account-picture').classList.contains('web-account-head')`),true,'Minecraft head is used without a custom picture');
 const crop=await evaluate(`(()=>{const c=document.createElement('canvas');c.width=c.height=32;const x=c.getContext('2d');x.drawImage(document.querySelector('.web-account-picture'),0,0);return [...x.getImageData(16,16,1,1).data];})()`);
 assert.deepEqual(crop,[0,0,255,255],'Minecraft hat overlay is included');
 await push({account:{...account,skin:images.skin,picture:images.skin}});
 assert.equal(await evaluate(`document.querySelector('.web-account-picture').classList.contains('web-account-head')`),false,'uploaded picture wins over Minecraft');
 await push({account:null,accountReady:false});
 assert.equal(await evaluate(`document.querySelector('#account-pill').hidden`),true,'sign out hides the nav account button');
 assert.deepEqual(errors,[],'no browser errors');
 console.log('PASS: account menu bounds, dismissal, shared dialogs, profile save, uploaded picture priority, Minecraft overlay, fallback and sign-out');
 win.destroy();app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
