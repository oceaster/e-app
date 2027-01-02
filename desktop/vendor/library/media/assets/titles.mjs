/** Real details for TV & Movies: a film's page, a show's seasons and episodes, and corrections. */
import {waiting} from '/static/loading.mjs';
export function createTitles({api,node,away=()=>false,fragment,play,manage,erasable=()=>manage(),guess,search,changed,objects,everything,settle,remove,arrived,about:suggested,idea,decline}){
  const $=id=>document.getElementById('titles-'+id);
  const page=document.getElementById('film'),dialog=$('dialog');
  let data={pending:0,titles:{},shows:{}},reading=null,timer=null,first=null,asking=null;

  const of=object=>data.titles[object.key]?.film;
  const place=object=>{const found=data.titles[object.key];return found?.show&&data.shows[found.show]?found:null;};
  const about=object=>{const at=place(object);return at?data.shows[at.show]:of(object);};
  const seasonName=number=>number?'Season '+number:'Specials';
  const listed=at=>data.shows[at.show].episodes[at.season]?.filter(one=>at.episodes.includes(one.number))||[];
  const numbers=at=>at.episodes.length>1?at.episodes[0]+'–'+at.episodes.at(-1):String(at.episodes[0]);
  /** What its episodes are called; empty for a show whose episodes only have their number, 'Episode 1'. */
  const ownTitle=at=>listed(at).filter(one=>one.title&&one.title.trim().toLowerCase()!=='episode '+one.number).map(one=>one.title).join(' / ');
  const episodeTitle=at=>ownTitle(at)||'Episode '+numbers(at);
  const order=(a,b)=>{const x=place(a),y=place(b);return (x.season||999)-(y.season||999)||x.episodes[0]-y.episodes[0];};
  // ── one entry for each episode or film, however many files hold it ──
  const part=object=>/(?:^|[^a-z])(?:cd|dis[ck]|part|pt)[ ._-]?(\d)(?!\d)/i.exec(guess(object))?.[1]||'';
  const covers=object=>work.files[object.key]?.state==='kept'?[]:holds(object);  // kept on purpose, not an extra copy
  const holds=object=>{
    const at=place(object),film=of(object);
    return at?at.episodes.map(number=>[at.show,at.season,number].join('/')):film?['film/'+film.id+'/'+part(object)]:[];
  };
  /** Groups of files that hold the same thing. A file is extra when the others hold all it does. */
  function copies(list=objects()){
    const held=new Map(),extras=[],keeps=new Map();
    const each=(object,run)=>covers(object).forEach(run);
    list.forEach(object=>each(object,key=>held.set(key,(held.get(key)||0)+1)));
    const size=object=>Number(object.size||0);
    // A copy that plays stands for the episode before a larger one that does not.
    const plays=object=>work.files[object.key]?0:1;
    for(const object of [...list].sort((a,b)=>plays(a)-plays(b)||size(a)-size(b)||String(b.modified||'').localeCompare(String(a.modified||'')))){
      const keys=covers(object);
      if(keys.length&&keys.every(key=>held.get(key)>1)){extras.push(object);keys.forEach(key=>held.set(key,held.get(key)-1));}
      else keys.forEach(key=>keeps.has(key)||keeps.set(key,object));
    }
    const groups=new Map();
    for(const object of extras){
      const keep=keeps.get(covers(object)[0]);
      groups.set(keep.key,groups.get(keep.key)||{keep,extras:[]});groups.get(keep.key).extras.push(object);
    }
    return [...groups.values()];
  }
  // ── files being made to play in every browser ──
  let work={files:{},behind:[]},looking=null;
  function status(object){
    const one=work.files[object.key];
    return !one||one.state==='kept'?'':one.state==='failed'?'May not play in this browser':one.state==='converting'?'Converting, ':'Waiting to be converted';
  }
  function tell(object){
    const words=status(object);if(!words)return null;
    const line=node('span',words);if(words.endsWith(', '))line.append(percent(object));return line;
  }
  const percent=object=>{const spot=node('span',work.files[object.key].progress+'%');spot.dataset.converting=object.key;return spot;};
  function unplayable(object){
    const one=work.files[object.key];
    return !one||one.state==='kept'?'':one.state==='failed'?'This file could not be converted to play here. '+one.note+' Try Download to open it on your device.':'This file is still being converted to play in browsers. Try again when it has finished.';
  }
  async function convert(){
    clearTimeout(looking);
    let found;try{found=await api('/conversions');}catch{return;}
    const shape=()=>JSON.stringify([Object.entries(work.files).map(([key,one])=>[key,one.state]),work.behind]);
    const before=shape(),left=Object.keys(work.files);
    work={files:found.files||{},behind:found.behind||[]};
    const going=Object.values(work.files).some(one=>['converting','waiting'].includes(one.state));
    if(going&&!away())looking=setTimeout(()=>void convert(),5000);
    if(left.some(key=>!work.files[key]))arrived();
    else if(shape()!==before)changed();
    // Progress alone is written in place, so nothing a person is using is drawn again.
    else for(const [key,one] of Object.entries(work.files))for(const spot of document.querySelectorAll('[data-converting]'))if(spot.dataset.converting===key)spot.textContent=one.progress+'%';
  }
  /** What could not be converted. Work under way is in the window's own corner (/api/activity); a
   *  page opened without that window says it here. */
  function working(){
    const files=objects().filter(object=>work.files[object.key]),of=state=>files.filter(object=>work.files[object.key].state===state);
    const alone=window.parent===window,now=alone&&of('converting')[0],waiting=alone?of('waiting').length:0,failed=of('failed');
    if(!now&&!waiting&&!failed.length)return null;
    const box=node('div'),words=node('div');box.className='convert-note';
    if(now){
      const line=node('p','Converting '+(label(now)||guess(now))+' to play in any browser, ');
      line.append(percent(now),waiting?'. '+several(waiting,'more file')+' waiting.':'.');words.append(line);
    }else if(waiting)words.append(node('p',several(waiting,'file')+' waiting to be converted to play in any browser.'));
    for(const object of failed)words.append(node('p',(label(object)||guess(object))+' could not be converted. '+work.files[object.key].note));
    box.append(words);
    if(failed.length)box.append(owned(button('Try again',async()=>{
      for(const object of failed)try{await api('/conversions/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:object.key})});}catch{/* The next look says how it stands. */}
      void convert();
    })));
    return box;
  }
  const fileSize=count=>count>=1e9?(count/1e9).toFixed(1)+' GB':Math.max(1,Math.round(count/1e6))+' MB';
  /** What to say about extra copies, with the way to delete them; null when there are none. */
  function warning(groups){
    if(!groups.length)return null;
    const extras=groups.flatMap(group=>group.extras),box=node('div'),total=extras.reduce((sum,one)=>sum+Number(one.size||0),0);
    box.className='copies-warning';box.setAttribute('role','status');
    box.append(node('p',(groups.length===1?label(groups[0].keep)+' has':groups.length+' episodes or films have')+' more than one copy. The extra '+(extras.length===1?'file uses ':'files use ')+fileSize(total)+'.'),
      owned(button('Review copies',()=>review(groups))));
    return box;
  }
  function review(groups){
    const dialog=document.getElementById('copies-dialog'),list=document.getElementById('copies-list'),message=document.getElementById('copies-message'),go=document.getElementById('copies-delete');
    const rows=[];list.replaceChildren();message.textContent='';
    for(const group of groups){
      const set=node('fieldset');set.append(node('legend',label(group.keep)));
      for(const object of [group.keep,...group.extras]){
        const row=node('div'),tick=node('label'),box=node('input'),words=node('span');
        row.className='copies-row';box.type='checkbox';box.checked=object!==group.keep;box.onchange=count;
        words.append(node('strong',guess(object,true)),node('small',fileSize(Number(object.size||0))+(object.modified?', added '+new Date(object.modified).toLocaleDateString(undefined,{dateStyle:'medium'}):'')));
        const verdict=node('span');verdict.className='copies-verdict';
        tick.append(box,words,verdict);
        const other=button('Not the same',()=>{dialog.close();ask(object);});other.setAttribute('aria-label','Not the same: '+guess(object,true));
        row.append(tick,other);set.append(row);rows.push({object,box,verdict});
      }
      list.append(set);
    }
    const picked=()=>rows.filter(row=>row.box.checked).map(row=>row.object);
    function count(){
      const going=picked(),left=new Set(objects().filter(object=>!going.includes(object)).flatMap(covers));
      rows.forEach(row=>{row.verdict.textContent=row.box.checked?'Delete':'Keep';});
      const lost=going.find(object=>!covers(object).every(key=>left.has(key)));
      go.disabled=!going.length||Boolean(lost);go.textContent=going.length?'Delete '+several(going.length,'file'):'Delete';
      message.textContent=lost?'Keep at least one copy of '+label(lost)+'.':'';
    }
    go.onclick=async()=>{
      const going=picked();go.disabled=true;rows.forEach(row=>{row.box.disabled=true;});
      try{await remove(going,done=>{message.textContent='Deleted '+done+' of '+going.length+'.';});dialog.close();}
      catch(problem){message.textContent=problem.message;}
    };
    count();dialog.showModal();
  }
  // ── deleting an episode, a season, a show or a film ──
  // Everything that holds it goes, so that no other copy and no original takes its place.
  const ofShow=(show,season)=>()=>everything().list.filter(object=>{const at=place(object);return at?.show===show&&(season===undefined||at.season===season);});
  const ofEpisode=object=>()=>{const own=new Set(holds(object));return everything().list.filter(one=>place(one)&&holds(one).every(key=>own.has(key)));};
  const ofFilm=object=>()=>everything().list.filter(one=>one.key===object.key||of(object)&&!place(one)&&of(one)?.id===of(object).id);
  function erase(title,files){
    const dialog=$('delete-dialog'),message=$('delete-message'),go=$('delete'),cancel=$('delete-cancel');
    let going=[],busy=false;
    const gone=new Set(),left=()=>files().filter(object=>!gone.has(object.key));  // a list read earlier may still name them
    function draw(){
      going=left();
      const episodes=new Set(going.filter(place).flatMap(holds)).size,size=fileSize(going.reduce((sum,one)=>sum+Number(one.size||0),0));
      $('delete-title').textContent='Delete '+title+'?';
      $('delete-what').textContent=(episodes>1?several(episodes,'episode')+' in ':'')+several(going.length,'file')+', '+size+'. This removes '+(going.length===1?'it':'them')+' for everyone on this server and cannot be undone.';
      $('delete-files').replaceChildren(...going.map(object=>node('li',guess(object,true))));
      const whole=everything().whole;
      message.textContent=whole?'':'The library has not finished loading. Close this and try again in a moment.';
      go.disabled=!whole||!going.length;cancel.disabled=false;
    }
    go.onclick=async()=>{
      busy=true;go.disabled=cancel.disabled=true;message.textContent='Deleting…';
      try{await remove(going,done=>{gone.add(going[done-1].key);message.textContent='Deleted '+done+' of '+going.length+'.';});
        await refresh();busy=false;  // a file sorted into its folder meanwhile has a new address, and is still here
        if(!left().length)return dialog.close();
        draw();message.textContent='These files were moved while they were being deleted. Delete them again.';}
      catch(problem){busy=false;draw();message.textContent=problem.message+(going.length?' What is listed here is still in the library.':'');}
    };
    cancel.onclick=()=>dialog.close();dialog.oncancel=event=>{if(busy)event.preventDefault();};
    draw();dialog.showModal();cancel.focus();
  }
  const eraser=(words,title,files)=>{
    const el=button(words,()=>erase(title,files),'film-delete'),all=files();
    el.disabled=!manage()&&!(all.length&&all.every(erasable));
    if(el.disabled)el.title='Only this server’s owner or the person who uploaded '+(all.length===1?'it':'every file')+' can delete it.';
    return el;
  };

  const owned=(button,allowed=manage())=>{button.disabled=!allowed;if(!allowed)button.title='Only this server’s owner can change it.';return button;};

  const showFiles=show=>objects().filter(object=>place(object)?.show===show&&work.files[object.key]?.state!=='kept');
  const episodesOf=show=>{
    const all=showFiles(show),extra=new Set(copies(all).flatMap(group=>group.extras));
    return all.filter(object=>!extra.has(object)).sort(order);
  };
  /** What plays in order with this: every episode of its show, whatever the season, or only the film itself. */
  const run=object=>{
    const at=place(object);if(!at)return [object];
    const own=episodesOf(at.show);if(own.includes(object))return own;
    // An extra copy stands where the one that is kept would.
    const same=own.findIndex(one=>!order(one,object));
    return same<0?[...own,object].sort(order):own.with(same,object);
  };
  const label=object=>{const at=place(object);return at?data.shows[at.show].title+', season '+at.season+' episode '+numbers(at)+(ownTitle(at)&&': '+ownTitle(at)):of(object)?.title;};
  const several=(count,one,many=one+'s')=>count+' '+(count===1?one:many);
  function count(show){
    const own=episodesOf(show),seasons=new Set(own.map(object=>place(object).season));
    return seasons.size>1?several(seasons.size,'season'):several(new Set(own.flatMap(covers)).size,'episode');
  }
  const start=show=>{const own=episodesOf(show);if(own.length)play(own[0],own);};
  /** A video nobody can name is not a film or a show: it stands with Images & Videos. */
  const clip=object=>Boolean(data.videos?.includes(object.key));
  const choices=object=>data.titles[object.key]?.choices;
  const year=film=>(film.released||'').slice(0,4);
  const plain=text=>String(text).normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase();
  function matches(object,words){
    const film=about(object);if(!film)return false;
    const text=plain([film.title,film.originalTitle,film.released,...film.genres,...film.directors||[],...film.writers||[],...film.creators||[],...film.cast.flatMap(one=>[one.name,one.role])].join('\n'));
    return text.includes(plain(words));
  }
  function picture(file,size){
    const image=node('img');image.alt='';image.loading='lazy';image.decoding='async';
    image.src='/api/media/art/'+size+'/'+file;image.onerror=()=>image.remove();return image;
  }
  function length(minutes){
    const hours=Math.floor(minutes/60),rest=minutes%60;
    return [hours&&hours+' hr',rest&&rest+' min'].filter(Boolean).join(' ');
  }
  function facts(film){
    const line=node('p');line.className='film-facts';
    const add=(text,name)=>{if(text){const fact=node('span',text);if(name)fact.className=name;line.append(fact);}};
    add(film.episodes&&film.ended&&film.ended.slice(0,4)!==year(film)?year(film)+' to '+film.ended.slice(0,4):film.episodes&&!film.ended?'Since '+year(film):year(film));add(film.minutes&&length(film.minutes));add(film.certificate,'film-certificate');
    add(film.votes>=5&&film.rating&&film.rating.toFixed(1)+' out of 10');
    return line;
  }
  const button=(label,run,name)=>{const el=node('button',label);el.type='button';el.onclick=run;if(name)el.className=name;return el;};
  const finds=(words,name)=>{const el=button(words,()=>search(words),name||'film-find');el.title='Show everything here with '+words;return el;};

  function castOf(film,here=true){
    const cast=node('section'),list=node('ul');cast.className='film-cast';list.setAttribute('aria-label','Cast');
    for(const one of film.cast){
      const item=node('li'),face=here?finds(one.name,'film-person'):node('div'),photo=node('span');
      if(!here)face.className='film-person';
      photo.className='film-face';photo.textContent=one.name.split(/\s+/).map(part=>part[0]).slice(0,2).join('');
      if(one.photo)photo.append(picture(one.photo,'w185'));
      face.replaceChildren(photo,node('strong',one.name),node('small',one.role));item.append(face);list.append(item);
    }
    cast.append(node('h3','Cast'),list);return cast;
  }
  function showPage({show:id,season}){
    const film=data.shows[id],own=film?episodesOf(id):[];
    page.replaceChildren();page.hidden=false;
    const back=button('All titles',()=>search(''),'film-back');
    if(!own.length){const gone=node('div');gone.className='film-unknown';gone.append(node('h2','Nothing here any more'));page.append(back,gone);return;}
    const seasons=[...new Set(own.map(object=>place(object).season))];
    if(!seasons.includes(season))season=seasons[0];
    const poster=film.seasons.find(one=>one.number===season)?.poster||film.poster;
    const copy=head(film,back,poster),actions=copy.querySelector('.film-actions'),first=place(own[0]);
    actions.append(button('Play season '+first.season+' episode '+first.episodes[0],()=>play(own[0],own),'film-play'),owned(button('Wrong show?',()=>ask(own[0]))),eraser('Delete show',film.title,ofShow(id)));
    const credits=node('dl'),text=story(film,credits);
    credit(credits,film.creators.length>1?'Creators':'Creator',film.creators,true);
    credit(credits,'Genre',film.genres,true);
    page.append(text);

    const section=node('section'),bar=node('div'),list=node('ol');
    section.className='show-episodes';bar.className='show-seasons';bar.setAttribute('role','group');bar.setAttribute('aria-label','Season');
    for(const number of seasons){
      const pick=button(seasonName(number),()=>{settle({show:id,season:number});showPage({show:id,season:number});page.querySelector('.show-seasons [aria-pressed=true]').focus({preventScroll:true});});
      pick.setAttribute('aria-pressed',String(number===season));bar.append(pick);
    }
    const doubled=copies(showFiles(id)),notice=warning(doubled);
    const here=own.filter(object=>place(object).season===season),total=film.seasons.find(one=>one.number===season)?.episodes||0;
    const have=new Set(here.flatMap(object=>place(object).episodes)).size;
    const tally=node('span',total>have?have+' of '+several(total,'episode'):several(have,'episode'));bar.append(tally);
    for(const object of here){
      const at=place(object),facts=listed(at),item=node('li'),open=button('',()=>play(object,own),'episode');
      const still=node('span'),words=node('span'),line=node('span');still.className='episode-still';words.className='episode-words';line.className='episode-facts';
      still.append(node('b',numbers(at)));const shot=facts.find(one=>one.still);if(shot)still.append(picture(shot.still,'w342'));
      const minutes=facts.reduce((sum,one)=>sum+one.minutes,0);
      if(minutes)line.append(node('span',length(minutes)));
      if(/^\d{4}-\d\d-\d\d$/.test(facts[0]?.released||''))line.append(node('span',new Date(facts[0].released+'T00:00:00').toLocaleDateString(undefined,{dateStyle:'medium'})));
      words.append(node('strong',ownTitle(at)?numbers(at)+'. '+ownTitle(at):episodeTitle(at)),line);
      const making=tell(object);if(making)line.append(making);
      const group=doubled.find(one=>one.keep===object);
      if(group)line.append(node('span',group.extras.length+1+' copies'));
      if(facts[0]?.overview)words.append(node('span',facts.map(one=>one.overview).join(' ')));
      open.append(still,words);open.setAttribute('aria-label','Play '+label(object));
      const change=owned(button('Change',()=>ask(object)));change.setAttribute('aria-label','Change which episode this is: '+episodeTitle(at));
      const drop=eraser('Delete',label(object),ofEpisode(object));drop.setAttribute('aria-label','Delete '+episodeTitle(at));
      const tools=node('div');tools.className='episode-tools';tools.append(change,drop);
      item.append(open,tools);list.append(item);
    }
    if(notice)section.append(notice);
    const top=node('div');top.className='show-bar';
    top.append(bar,eraser('Delete '+(season?'season '+season:'specials'),film.title+', '+seasonName(season).toLowerCase(),ofShow(id,season)));
    section.append(top,list);page.append(section);
    if(film.cast.length)page.append(castOf(film));
  }

  /** A title that is not here: what it is, why it was suggested, and a way to say no. */
  async function showSuggestion(name){
    const back=button('All titles',()=>search(''),'film-back'),wait=node('div'),words=node('div');
    // The panel empties before the title is read: a ring stands where the title goes and the
    // words stay as its hidden copy (ticket 581abca8).
    waiting(words,'Loading…');
    if(page.dataset.suggest===name&&!page.hidden)return;
    page.dataset.suggest=name;wait.className='film-unknown';wait.append(words);page.replaceChildren(back,wait);page.hidden=false;
    let film;
    try{film=await suggested(name);}catch(problem){if(page.dataset.suggest===name){words.className='';words.textContent=problem.message;}return;}
    if(page.dataset.suggest!==name)return;
    const one=idea(name),series=name.startsWith('show/');
    const shown=series?{...film,episodes:{}}:film;
    page.replaceChildren();const copy=head(shown,back,film.poster),actions=copy.querySelector('.film-actions');
    const note=node('p','Not in your library'+(one?'. '+one.reason+'.':'.'));note.className='suggest-note';
    if(one){const badge=node('span',one.badge);badge.className='slide-badge';copy.prepend(badge);}
    if(one)actions.append(button('Not interested',()=>void decline(one)));actions.before(note);
    const credits=node('dl'),text=story(film,credits),lead=film.creators||film.directors||[];
    credit(credits,(series?'Creator':'Director')+(lead.length>1?'s':''),lead);
    if(!series)credit(credits,film.writers.length>1?'Writers':'Writer',film.writers);
    credit(credits,'Genre',film.genres);
    const count=series?film.seasons.filter(season=>season.number>0).length:0;
    if(count)credit(credits,'Seasons',[String(count)]);
    page.append(text);if(film.cast.length)page.append(castOf(film,false));
  }

  function show(object){
    if(object.suggest)return void showSuggestion(object.suggest);
    delete page.dataset.suggest;
    if(object.show)return showPage(object);
    const film=of(object);
    page.replaceChildren();page.hidden=false;
    const back=button('All titles',()=>search(''),'film-back');
    const change=()=>ask(object);
    if(!film){
      const body=node('div');body.className='film-unknown';
      body.append(node('h2',guess(object)));
      body.querySelector('h2').id='film-title';
      const actions=node('div');actions.className='film-actions';actions.append(button('Play',()=>play(object),'film-play'));
      if(choices(object)&&manage())actions.append(button('Choose what it is',change));
      actions.append(eraser('Delete',guess(object),ofFilm(object)));
      body.append(node('p','This file’s name doesn’t say for certain what it is.'),actions);
      page.append(back,body);return;
    }
    const copy=head(film,back,film.poster,tell(object)),actions=copy.querySelector('.film-actions');
    const save=node('a','Download');save.href='/api/media/download-stream?'+new URLSearchParams({key:object.key,save:1});
    actions.append(button('Play',()=>play(object),'film-play'),save,owned(button('Wrong film?',change)),eraser('Delete film',film.title,ofFilm(object)));
    const credits=node('dl'),text=story(film,credits);
    credit(credits,film.directors.length>1?'Directors':'Director',film.directors,true);
    credit(credits,film.writers.length>1?'Writers':'Writer',film.writers,true);
    credit(credits,'Genre',film.genres,true);
    if(/^\d{4}-\d\d-\d\d$/.test(film.released))credit(credits,'Released',[new Date(film.released+'T00:00:00').toLocaleDateString(undefined,{dateStyle:'long'})]);
    page.append(text);
    const notice=warning(copies().filter(group=>group.keep===object||group.extras.includes(object)));
    if(notice){notice.classList.add('film-copies');page.append(notice);}
    if(film.cast.length)page.append(castOf(film));
  }

  // ── what a film's page and a show's page share ──
  function head(film,back,cover,state){
    const sky=node('div');sky.className='film-sky';if(film.backdrop)sky.append(picture(film.backdrop,'w1280'));
    const poster=node('div');poster.className='film-poster';if(cover)poster.append(picture(cover,'w780'));
    const copy=node('div'),actions=node('div');copy.className='film-copy';actions.className='film-actions';
    const heading=node('h2',film.title);heading.id='film-title';copy.append(heading);
    if(film.originalTitle&&film.originalTitle!==film.title)copy.append(node('p',film.originalTitle));
    copy.append(facts(film),actions);if(state)copy.querySelector('.film-facts').append(state);page.append(sky,back,poster,copy);return copy;
  }
  function story(film,credits){
    const about=node('div');about.className='film-about';
    if(film.tagline){const line=node('p',film.tagline);line.className='film-tagline';about.append(line);}
    if(film.overview)about.append(node('p',film.overview));
    about.append(credits);return about;
  }
  function credit(credits,label,names,act){
    if(!names.length)return;
    const value=node('dd');names.forEach(one=>value.append(act?finds(one):node('span',one)));
    const group=node('div');group.append(node('dt',label),value);credits.append(group);
  }

  // ── saying what a file is ──
  const kind=()=>$('form').elements.kind.value;
  const tv=on=>{$('form').elements.kind.value=on?'show':'film';$('place').hidden=!on;};
  for(const choice of $('form').elements.kind)choice.onchange=()=>{
    $('place').hidden=kind()!=='show';$('results').replaceChildren();
    if($('query').value.trim())$('form').requestSubmit();
  };
  function offer(object,list){
    $('results').replaceChildren(...list.map(film=>{
      const item=node('li'),pick=button('',()=>void choose(object,film.id)),art=node('span'),copy=node('span');
      art.className='titles-poster';if(film.poster)art.append(picture(film.poster,'w185'));
      copy.append(node('strong',film.title+(year(film)?' ('+year(film)+')':'')),node('small',film.overview||'No description.'));
      pick.append(art,copy);item.append(pick);return item;
    }));
  }
  function ask(object){
    asking=object;$('file').textContent=guess(object);$('message').textContent='';
    const at=place(object),found=data.titles[object.key];
    tv(Boolean(at||found?.kind==='show'));
    $('season').value=at?at.season:'';$('episode').value=at?at.episodes[0]:'';
    $('query').value=about(object)?.title||'';$('year').value='';
    offer(object,choices(object)||[]);dialog.showModal();$('query').focus();
  }
  async function choose(object,id){
    const answer={key:object.key};
    if(id&&kind()==='show'){
      const season=$('season').value.trim(),episode=$('episode').value.trim();
      if((season||episode)&&!(/^\d+$/.test(season)&&/^[1-9]\d*$/.test(episode))){$('message').textContent='Enter the season and episode as numbers.';$('season').focus();return;}
      Object.assign(answer,{show:id},season?{season:Number(season),episode:Number(episode)}:{});
    }else answer.film=id;
    $('message').textContent='Saving…';
    try{
      take(await api('/titles',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(answer)}));
      dialog.close();const at=place(object);if(at)settle({show:at.show,season:at.season});else settle(object);changed();
    }catch(failure){$('message').textContent=failure.message;}
  }
  $('form').onsubmit=async event=>{
    event.preventDefault();
    const words=$('query').value.trim(),when=$('year').value.trim(),object=asking;if(!words)return;
    $('message').textContent='Searching…';
    try{
      const found=await api('/titles/search?'+new URLSearchParams({title:words,kind:kind(),...(/^\d{4}$/.test(when)?{year:when}:{})}));
      if(asking!==object)return;
      offer(object,found.results);$('message').textContent=found.results.length?'':'Nothing found. Try fewer words.';
    }catch(failure){$('message').textContent=failure.message;}
  };
  $('none').onclick=()=>void choose(asking,null);
  $('cancel').onclick=()=>dialog.close();

  // ── reading ──
  function take(found){
    data={pending:0,titles:{},shows:{},...found};found=data;
    clearTimeout(timer);timer=found.pending?setTimeout(()=>void refresh(),2000):null;
  }
  async function refresh(){
    if(reading)return reading;
    reading=(async()=>{
      const before=JSON.stringify([data.titles,data.shows,data.videos]);
      try{take(await api('/titles'));if(JSON.stringify([data.titles,data.shows,data.videos])!==before)changed();}
      catch{/* Files keep their own names. */}
      finally{reading=null;}
    })();
    first??=reading;
    return reading;
  }
  return {run,clip,ask,convert,working,unplayable,behind:object=>work.behind.includes(object.key),warning:()=>warning(copies()),extras:()=>new Set(copies().flatMap(group=>group.extras).filter(object=>of(object)).concat(objects().filter(object=>of(object)&&work.files[object.key]?.state==='kept'))),tv:object=>Boolean(place(object))||data.titles[object.key]?.kind==='show',of,place,about,label,count,start,episodes:episodesOf,has:show=>Boolean(data.shows[show]),choices,matches,picture,facts,show,refresh,ready:()=>first,
    hide(){delete page.dataset.suggest;page.hidden=true;page.replaceChildren();}};
}
