// CHOOSING A SERVER'S TIMEZONE, the same at the checkout and on My Servers. The names are the ones the service keeps.
const own=Intl.DateTimeFormat().resolvedOptions().timeZone;
/** This device's timezone, or UTC when it will not say. */
export const here=own&&own!=='Etc/Unknown'?own:'UTC';

/** The list, with this device's own first, and the time there under it. */
export function createZonePicker({el,value=here}){
  const names=new Set([...(Intl.supportedValuesOf?.('timeZone')||[]),'UTC',value]);names.delete(here);
  const choice=el('select'),clock=el('p',null,'zone-clock'),label=el('label','Timezone','zone-choice');choice.required=true;
  for(const [words,list] of [['This device',[here]],['All timezones',[...names].sort()]]){
    const group=el('optgroup');group.label=words;
    group.append(...list.map(name=>new Option(name.replaceAll('_',' '),name)));choice.append(group);
  }
  const draw=()=>{
    let time='';try{time=new Date().toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',timeZone:choice.value});}catch{/* A zone this browser does not know. */}
    clock.textContent=time?'It is '+time+' there now.':'';
  };
  /** Choose one. A name that is not in the list changes nothing. */
  const pick=name=>{if([...choice.options].some(one=>one.value===name))choice.value=name;draw();};
  choice.addEventListener('change',draw);pick(value);label.append(choice);
  return {label,choice,clock,pick};
}
