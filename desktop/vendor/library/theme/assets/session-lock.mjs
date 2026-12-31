// The app's window asks for the PIN (pin-entry.js). A request the lock refuses waits for that and is
// sent again, so the refusal is never an error on a page. Outside the app there is nobody to ask,
// and the refusal is returned as it came.
const shell=(()=>{
  // A page may be framed more than once: File Storage is two frames below the window.
  try{
    for(let at=window;at!==at.parent;){at=at.parent;if(at.document.getElementById('shell-content'))return at;}
  }catch{/* Framed by somebody else. */}
  return null;
})();
let unlocking=null;
export const waiting=()=>Boolean(unlocking);
export const pinLocked=(status,body)=>Boolean(shell)&&status===401&&body?.code==='pin_locked';
export function unlocked(){
  return unlocking??=new Promise(done=>{
    const finish=()=>{shell.removeEventListener('easter:pin-unlocked',finish);clearInterval(timer);unlocking=null;done();};
    const timer=setInterval(async()=>{  // another window of this session may have been given the PIN
      try{const r=await fetch('/auth/session',{cache:'no-store'});if(r.ok&&(await r.json()).alive)finish();}catch{/* Asked again. */}
    },5000);
    shell.addEventListener('easter:pin-unlocked',finish);
    shell.dispatchEvent(new Event('easter:session-check'));
  });
}
/** `fetch`, with a request the lock refused sent again after the PIN. */
export async function send(input,options){
  for(;;){
    const r=await fetch(input,options);
    if(r.status!==401||!pinLocked(401,await r.clone().json().catch(()=>null)))return r;
    await unlocked();
  }
}
