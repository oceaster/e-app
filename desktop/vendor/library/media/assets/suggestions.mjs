/** Ideas from outside the library, for the Featured slides and a page of their own. */
export function createSuggestions({api,changed}){
  let all=[],timer=null;
  const told=new Map(),key=one=>one.kind+'/'+one.id;
  function take(found){
    const before=all.map(key).join();all=found.suggestions||[];
    if(all.map(key).join()!==before)changed();
  }
  async function refresh(){
    clearTimeout(timer);
    try{const found=await api('/suggestions');take(found);if(found.pending)timer=setTimeout(()=>void refresh(),5000);}
    catch{/* The library is whole without them. */}
  }
  return {
    refresh,key,
    list:kind=>all.filter(one=>!kind||one.kind===kind),
    find:name=>all.find(one=>key(one)===name),
    async about(name){
      if(!told.has(name)){const found=await api('/suggestions/'+name);told.set(name,found.title);}
      return told.get(name);
    },
    async decline(one){
      take(await api('/suggestions/decline',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:one.kind,id:one.id})}));
    },
  };
}
