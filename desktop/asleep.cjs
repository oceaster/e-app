'use strict';
// THE SERVER BEHIND AN OPEN WINDOW HAS GONE TO SLEEP (Owen, 2026-12-28). An open window alone no
// longer keeps a hosted server on, so this happens to anybody who walks away. The page's own small
// check, every few seconds, is then answered 421 by the gateway: nobody is at that address now.
// The page is covered with a screen that says so (asleep-screen.js), in the same window. Only the
// person wakes the server. The same page is then shown again, with what they had typed.
const ASLEEP=421;

/** `screen(state)` draws and resolves with 'wake' or 'back'; `wake()` starts the server and is true
 *  when it answers; `back()` is the server list; `woken()` runs once it is awake again. */
function asleepWatch({screen,wake,back=()=>{},woken=()=>{}}){
 let asleep=false,waking=false,turn=0;
 async function ask(state){
  const mine=++turn;
  const choice=await Promise.resolve(screen(state)).catch(()=>''); // that page went away
  if(mine!==turn||!asleep)return;
  if(choice==='back'){void ask('asleep');back();return;}
  if(choice!=='wake')return;
  waking=true;turn++;void Promise.resolve(screen('waking')).catch(()=>{});
  const ready=await Promise.resolve().then(wake).catch(()=>false);
  waking=false;
  if(ready)awake();else if(asleep)void ask('failed');
 }
 function awake(){
  if(!asleep)return;
  asleep=false;turn++;void Promise.resolve(screen('')).catch(()=>{});woken();
 }
 return {
  answered(status){
   if(status===ASLEEP){if(!asleep){asleep=true;void ask('asleep');}}
   else if(status>=200&&status<400&&!waking)awake(); // somebody else woke it
  },
  /** A new document is in the window: it has no screen yet. */
  loaded(){if(asleep)void(waking?Promise.resolve(screen('waking')).catch(()=>{}):ask('asleep'));},
  asleep:()=>asleep
 };
}
module.exports={ASLEEP,asleepWatch};
