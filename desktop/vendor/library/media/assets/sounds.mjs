/** The player's Audio menu. A film plays in the language somebody last picked, in any film, and in
    English until they pick or where a film does not have it (api/media_audio.py). */
import {labelled} from './subtitles.mjs';

export function createSounds({api,menu,stream,choices}){
  let turn=0;
  const address=(object,asked)=>stream(object)+'&'+new URLSearchParams(asked);
  /** Where to play a film from. */
  function source(object){
    const choice=choices.of('audio');
    if(choice?.key===object.key)return address(object,{audio:choice.id});
    return address(object,{audio:choice?.language||'eng',name:choice?.name||''});
  }
  function state(words){menu.replaceChildren(new Option(words,''));menu.disabled=true;}
  function hide(){turn++;menu.parentElement.hidden=true;menu.onchange=null;}
  async function show(video,object){
    hide();const mine=turn;menu.parentElement.hidden=false;state('Looking…');
    const query=new URLSearchParams({key:object.key}),asked=new URL(video.src,location.href).searchParams;
    for(const part of ['audio','name'])query.set(part,asked.get(part)||'');  // what this player was really given
    let found;
    try{found=await api('/audio?'+query);}catch{if(mine===turn)state('Not available');return;}
    if(mine!==turn)return;
    const tracks=labelled(found.tracks||[],'Audio track');
    if(tracks.length<2){state(tracks[0]?.code?tracks[0].label:'Only one in this file');return;}
    menu.replaceChildren(...tracks.map(track=>{
      const one=new Option(track.label,String(track.id));one.disabled=!track.plays;
      if(!track.plays)one.title='This sound cannot be played here.';return one;
    }));
    menu.disabled=false;menu.value=String(found.playing);
    menu.onchange=()=>{
      const track=tracks.find(one=>String(one.id)===menu.value);if(!track)return;
      choices.keep('audio',{key:object.key,id:track.id,language:track.language,name:track.name});
      // The same film from the same moment, in the other sound.
      const at=video.currentTime,playing=!video.paused&&!video.ended,speed=video.playbackRate;
      video.addEventListener('loadedmetadata',()=>{video.currentTime=at;video.playbackRate=speed;if(playing)void video.play().catch(()=>{});},{once:true});
      video.src=address(object,{audio:track.id});
    };
  }
  return {source,show,hide};
}
