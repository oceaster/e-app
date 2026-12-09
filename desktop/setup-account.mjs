// The corporate site's control and dialogs, with the desktop's authenticated IPC seam.
import {mountAccountControl} from './vendor/account-ui/account-control.mjs';
const bridge=window.eServerSetup;
const listeners=new Set();
let state={account:null,startupReady:true,accountWorking:false};
const call=(method,...args)=>bridge.accountRequest(method,...args);
const seam={
 getState:()=>state,ready:Promise.resolve(),subscribe(fn){listeners.add(fn);fn(state);return()=>listeners.delete(fn);},
 accountProviders:()=>bridge.providers(),profileEmails:()=>call('emails'),
 selectLoginEmail:email=>call('selectEmail',email),updateProfile:displayName=>call('profile',{displayName}),
 setCompanyPassword:(password,replace,username)=>replace?call('password',password):bridge.finish(username,password),
 loginCompany:(identifier,password)=>bridge.login(identifier,password),
 checkCompanyUsername:username=>bridge.checkUsername(username),
 settingsRead:()=>call('settings'),settingsSave:(settings,revision)=>call('saveSettings',settings,revision),
 settingsLanguages:()=>call('languages'),cancelSignIn:()=>bridge.cancelAccount(),
 signInProvider:provider=>state.account?call('link',provider):bridge.provider(provider),
 startMicrosoftSignIn:()=>state.account?call('link','microsoft'):bridge.provider('microsoft'),
 signOut:()=>bridge.signOut(),
 async setProfilePicture(remove){
  if(remove)return call('profile',{picture:null});
  const input=document.createElement('input');input.type='file';input.accept='image/png,image/jpeg,image/webp';
  const file=await new Promise(resolve=>{input.onchange=()=>resolve(input.files?.[0]);input.oncancel=()=>resolve(null);input.click();});
  if(!file)return {ok:true,value:{cancelled:true}};
  try{
   if(file.size>10*1024*1024)throw Error('Choose a picture smaller than 10 MiB.');
   const bitmap=await createImageBitmap(file);
   const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
   const side=Math.min(bitmap.width,bitmap.height);
   canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,256,256);bitmap.close();
   return await call('profile',{picture:canvas.toDataURL('image/png')});
  }catch(error){return {ok:false,error:error.message};}
 }
};
const nav=document.getElementById('account-pill');
const {account,menu}=await mountAccountControl({nav,seam});
account.id='account-button';menu.id='account-menu';menu.setAttribute('role','menu');
for(const row of menu.querySelectorAll('button'))row.setAttribute('role','menuitem');
// Native popovers stay in the top layer. Re-anchor after viewport changes and bound
// both axes, including windows narrower than the menu's preferred width.
function position(){
 if(!menu.matches(':popover-open'))return;
 const box=account.getBoundingClientRect();
 menu.style.minWidth='0';menu.style.boxSizing='border-box';menu.style.width='min(280px, calc(100vw - 24px))';
 menu.style.left='auto';menu.style.right=Math.max(12,Math.min(innerWidth-menu.offsetWidth-12,innerWidth-box.right))+'px';
 menu.style.top=Math.max(12,Math.min(box.bottom+8,innerHeight-menu.offsetHeight-12))+'px';
}
menu.addEventListener('toggle',position);window.addEventListener('resize',position);document.addEventListener('scroll',position,true);
export function drawAccountPill(next){
 // The signed-out document already contains the sign-in form.
 nav.hidden=!next.account;
 document.body.dataset.accountState=next.account?'signed-in':'signed-out';
 state={account:next.account||null,startupReady:true,accountWorking:next.accountBusy===true};
 for(const listener of listeners)listener(state);
}
