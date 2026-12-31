/** The audio and subtitles this person last picked in the film player. e-server keeps them for the
    account, so they are the same on every device (api/media_watching.py). */
export function createChoices({send}){
  const address='/api/media/choices';
  let known={},made=0;
  async function load(){
    const before=made;
    try{
      const answer=await send(address,{credentials:'same-origin'});
      if(answer.ok){const found=await answer.json();if(before===made)known=found;}
    }catch{/* What is already known stands. */}
  }
  function keep(kind,choice){
    made++;known={...known,[kind]:choice};
    void send(address,{method:'PUT',credentials:'same-origin',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({[kind]:choice})}).catch(()=>{});
  }
  const first=load();
  // Another device may have chosen since.
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
  return {of:kind=>known[kind]||undefined,keep,load,ready:()=>first};
}
