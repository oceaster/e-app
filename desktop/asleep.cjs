'use strict';
// THE SERVER BEHIND AN OPEN WINDOW HAS GONE TO SLEEP (Owen, 2026-12-28). An open window alone no
// longer keeps a hosted server on, so this happens to anybody who walks away. The page's own small
// check, every few seconds, is then answered 421 by the gateway: nobody is at that address now.
// The page is covered with a screen that says so (asleep-screen.js), in the same window. Only the
// person wakes the server. The same page is then shown again, with what they had typed.
const ASLEEP=421;

/** `screen(state)` draws and resolves with 'wake' or 'back'; `wake()` starts the server and is true
 *  when it answers; `back()` is the server list; `woken()` runs once it is awake again. */
function asleepWatch({screen,wake,back=()=>{},woken=()=>{},settle=8000,now=Date.now}){
 let asleep=false,waking=false,turn=0,run=0,began=0,answers=0;
 // The list can be opened while it wakes, too; the wake goes on.
 function showWaking(){void Promise.resolve(screen('waking')).then(choice=>{if(choice==='back'&&waking)back();}).catch(()=>{});}
 async function ask(state){
  const mine=++turn;
  const choice=await Promise.resolve(screen(state)).catch(()=>''); // that page went away
  if(mine!==turn||!asleep)return;
  if(choice==='back'){void ask('asleep');back();return;}
  if(choice!=='wake')return;
  const mineToo=++run;
  waking=true;began=now();answers=0;turn++;showWaking();
  const ready=await Promise.resolve().then(wake).catch(()=>false);
  if(mineToo!==run)return; // the server itself answered first
  waking=false;
  if(ready)awake();else if(asleep)void ask('failed');
 }
 function awake(){
  if(!asleep)return;
  asleep=false;waking=false;run++;turn++;void Promise.resolve(screen('')).catch(()=>{});woken();
 }
 return {
  answered(status){
   if(status===ASLEEP){answers=0;if(!asleep){asleep=true;void ask('asleep');}}
   else if(status>=200&&status<400){
    // Its own answer is sooner than the cloud's word that it is up (half a minute, 2026-12-29). Not the
    // first one, nor one from before it went: a last reply can still arrive as it is switched off.
    answers++;
    if(!waking||(answers>1&&now()-began>settle))awake();
   }
  },
  /** A new document is in the window: it has no screen yet. */
  loaded(){if(asleep)void(waking?showWaking():ask('asleep'));},
  asleep:()=>asleep
 };
}
module.exports={ASLEEP,asleepWatch};
