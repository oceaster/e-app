'use strict';
// Account operations available to the setup renderer. Credentials stay behind this boundary.
async function accountAction({company,client,link,refreshTheme},method,...args){
  company.require();
  const token=company.credential();
  const update=work=>company.run(async()=>{
   const session=company.session;
   const account=await work();
   return {session:{token:session.token,expiresAt:session.expiresAt},account};
  });
  switch(method){
   case 'emails': return await client.emails(token);
   case 'selectEmail': return {ok:true,value:await client.selectLoginEmail(token,args[0])};
   case 'settings': return {ok:true,value:await client.settings(token)};
   case 'saveSettings': {const value=await client.saveSettings(token,args[0],args[1]);await refreshTheme();return {ok:true,value};}
   case 'languages': return await client.settingsLanguages();
   // Privacy (vendor/account-ui/user-settings.mjs; e-cloud api/privacy.py).
   case 'privacy': return {ok:true,value:await client.privacy(token)};
   case 'privacyAct': {
    const body=args[0];
    if(!body||typeof body!=='object'||!['mode','key','expire'].includes(body.action))throw Error('Choose a privacy action.');
    return {ok:true,value:await client.privacyAct(token,{action:body.action,...(body.action==='mode'?{mode:body.mode}:{})})};
   }
   case 'profile': {
    const body=args[0];
    if(!body||typeof body!=='object'||Object.keys(body).some(key=>!['displayName','picture'].includes(key)))throw Error('Invalid profile change.');
    if(body.displayName!==undefined&&(typeof body.displayName!=='string'||!body.displayName.trim()||body.displayName.length>64))throw Error('Use a display name of 1–64 characters.');
    if(body.picture!==undefined&&body.picture!==null&&(typeof body.picture!=='string'||!body.picture.startsWith('data:image/png;base64,')||body.picture.length>349600))throw Error('Choose a PNG picture smaller than 256 KiB.');
    await update(()=>client.updateProfile(token,body));return {ok:true};
   }
   case 'password': await company.run(()=>client.setPassword(token,args[0],true));return {ok:true};
   case 'link': {
    const provider=args[0];
    if(!['microsoft','google','steam','discord'].includes(provider))throw Error('Choose a sign-in provider.');
    await company.run(signal=>link(provider,token,signal));
    return {ok:true};
   }
   default: throw Error('Unknown account action.');
  }
}
module.exports={accountAction};
