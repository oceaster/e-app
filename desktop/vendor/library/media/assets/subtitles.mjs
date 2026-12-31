/** The player's subtitles: one menu. What somebody picks holds for every film after it (choices.mjs). */
/** "ger" and "de" are one language. */
const tongue=code=>{try{return new Intl.Locale(code).language;}catch{return '';}};
const names=(()=>{try{return new Intl.DisplayNames(undefined,{type:'language'});}catch{return null;}})();

export function labelled(tracks,unnamed='Subtitles'){
  const used=new Map();
  return tracks.map(track=>{
    const code=tongue(track.language),language=code&&code!=='und'?names?.of(code)||code:'';
    const extra=track.name&&track.name.toLowerCase()!==language.toLowerCase()?track.name:'';
    let label=language&&extra?language+' ('+extra+')':language||extra||unnamed;
    if(track.deaf&&!/\b(sdh|cc|hearing)\b/i.test(label))label+=' (SDH)';
    if(track.forced&&!/forced/i.test(label))label+=' (foreign parts only)';
    const count=(used.get(label)||0)+1;used.set(label,count);
    return {...track,code,label:count>1?label+' '+count:label};
  }).sort((a,b)=>a.label.localeCompare(b.label));
}
const ENGLISH={on:true,code:'en',label:'English'};
/** The track that is the same choice in another file: by its full name, else by its language. */
export function same(tracks,choice){
  const near=tracks.filter(track=>Boolean(track.forced)===Boolean(choice.forced)&&(track.code?track.code===choice.code:track.label===choice.label));
  return near.find(track=>track.label===choice.label)||near.find(track=>Boolean(track.deaf)===Boolean(choice.deaf))||near[0]||null;
}
/** What to show for somebody's last choice: that language, else English. Off stays off, and English is on until they choose. */
export function wanted(tracks,choice=ENGLISH){
  if(!choice.on)return null;
  return same(tracks,choice)||(choice.forced?null:same(tracks,ENGLISH));
}

export function createSubtitles({api,menu,choices}){
  let timer=null,turn=0,player=null;
  function state(words){menu.replaceChildren(new Option(words,''));menu.disabled=true;}
  function hide(){turn++;clearTimeout(timer);menu.parentElement.hidden=true;menu.onchange=null;player?.abort();player=null;}
  async function show(video,object){
    hide();const mine=turn;menu.parentElement.hidden=false;state('Looking…');
    const query=new URLSearchParams({key:object.key});
    let found;
    try{found=await api('/subtitles?'+query);}catch{if(mine===turn)state('Not available');return;}
    if(mine!==turn)return;
    if(['waiting','unknown'].includes(found.state)){state('Being prepared');timer=setTimeout(()=>void show(video,object),15000);return;}
    if(!found.tracks?.length){state(found.state==='unreadable'?'Not available':'None in this file');return;}
    const tracks=labelled(found.tracks);player=new AbortController();
    // A film put away and brought back still has the tracks from before.
    for(const old of video.querySelectorAll('track'))old.remove();
    for(const track of tracks){
      const el=document.createElement('track');
      el.kind='subtitles';el.label=track.label;if(track.code)el.srclang=track.code;
      el.src='/api/media/subtitles/'+track.id+'?'+query;video.append(el);track.text=el.track;
    }
    menu.replaceChildren(new Option('Off',''),...tracks.map((track,index)=>new Option(track.label,String(index))));
    menu.disabled=false;
    let chosen=null;
    const pick=track=>{chosen=track||null;for(const one of tracks)one.text.mode=one===track?'showing':'disabled';menu.value=track?String(tracks.indexOf(track)):'';};
    pick(wanted(tracks,choices.of('subtitles')));
    /** Off keeps the language, so turning them on again brings the same one back. */
    const remember=track=>choices.keep('subtitles',track?{on:true,code:track.code,label:track.label,deaf:Boolean(track.deaf),forced:Boolean(track.forced)}:{...ENGLISH,...choices.of('subtitles'),on:false});
    menu.onchange=()=>{const track=tracks[Number(menu.value)];const on=menu.value===''?null:track;pick(on);remember(on);};
    // The player's own button turns them on and off; the language stays the one last picked.
    video.addEventListener('subtitles',event=>{
      event.preventDefault();
      const last={...ENGLISH,...choices.of('subtitles'),on:event.detail};
      choices.keep('subtitles',last);pick(event.detail?wanted(tracks,last)||tracks[0]:null);
    },{signal:player.signal});
    // Browsers turn tracks on by themselves as a video opens. Nobody chose that, so it is undone.
    video.textTracks.onchange=()=>{
      if(mine===turn&&tracks.some(track=>(track.text.mode==='showing')!==(track===chosen)))pick(chosen);
    };
  }
  return {show,hide};
}
