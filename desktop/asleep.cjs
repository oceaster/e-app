'use strict';
// THE SERVER BEHIND AN OPEN WINDOW HAS GONE TO SLEEP (Owen, 2026-12-28). An open window alone no
// longer keeps a hosted server on, so this happens to anybody who walks away. The page's own small
// check, every few seconds, is then answered 421 by the gateway: nobody is at that address now.
// Nothing is done about it until the person touches the window. Then the server is woken and the
// SAME page is shown again, with what they had typed: it reconnects by itself.
const ASLEEP=421;

/** `wake()` starts the server and resolves when it is over, whatever came of it. */
function asleepWatch(wake){
 let asleep=false,waking=null;
 return {
  answered(status){if(status===ASLEEP)asleep=true;else if(status>=200&&status<400)asleep=false;},
  touched(){
   if(!asleep||waking)return false;
   waking=Promise.resolve().then(wake).catch(()=>{}).finally(()=>{waking=null;});
   return true;
  },
  asleep:()=>asleep
 };
}
module.exports={ASLEEP,asleepWatch};
