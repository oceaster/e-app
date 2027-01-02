import {send} from '/theme/assets/session-lock.mjs';
import {quietWords,skeleton,waiting} from '/static/loading.mjs';
import {createDownloads,musicTitle,musicMatchKey,musicMatchIcon,MUSIC_MATCH_NOTE} from './downloads.mjs';
import {createUploads} from './uploads.mjs';
import {createTitles} from './titles.mjs';
import {createSlideshow} from './slideshow.mjs';
import {mix} from './mix.mjs';
import {createSuggestions} from './suggestions.mjs';
import {createSubtitles} from './subtitles.mjs';
import {createSounds} from './sounds.mjs';
import {createChoices} from './choices.mjs';
import {createShare} from './share.mjs';

const $=id=>document.getElementById(id);
const libraries=[...document.querySelectorAll('[data-library]')];
const panelLinks=[...document.querySelectorAll('[data-panel]')];
const state={library:libraries[0].dataset.library,objects:[],cursor:null,query:'',loading:false,manage:false,upload:false,current:null,queue:[],panel:null,stale:false};
const images=/\.(avif|gif|jpe?g|png|webp)$/i;
const videos=/\.(mkv|mp4|m4v|mov|webm|ogv|ogg|avi|wmv|flv|mpe?g|m2?ts|3gp)$/i;
const audio=/\.(mp3|m4a|aac|wav|flac|oga|ogg|opus)$/i;
const name=o=>o.name||o.path?.split('/').pop()||'Untitled';
/** Where a file stands: by its folder and kind, and a film nobody can name stands with the videos. */
function libraryOf(o){
  const kind=kindOf(o);
  return kind==='movies'&&films.clip(o)?'photos':kind;
}
export function kindOf(o){
  const path=o.path||name(o);
  if(path.startsWith('music/')&&(audio.test(path)||/\.webm$/i.test(path)))return 'music';
  if(path.startsWith('movies/')&&videos.test(path))return 'movies';
  if(path.startsWith('photos/')&&(images.test(path)||videos.test(path)))return 'photos';
  if(audio.test(path))return 'music';
  if(images.test(path))return 'photos';
  if(videos.test(path))return path.startsWith('movies/')?'movies':'photos';
  return null;
}
function bytes(n){
  const [unit,divisor]=n>=1e9?['gigabyte',1e9]:n>=1e6?['megabyte',1e6]:['kilobyte',1e3];
  return new Intl.NumberFormat(undefined,{style:'unit',unit,maximumFractionDigits:1}).format(n/divisor);
}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;}
// The window loads this page ahead of time and keeps it, hidden, when another app is open.
const away=()=>document.hidden||Boolean(window.frameElement?.hidden);
function error(e){$('media-error').textContent=e.message;$('media-error').hidden=false;}
async function api(path='',options={}){
  const response=await send('/api/media'+path,{credentials:'same-origin',cache:'no-store',...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(Error(typeof data.detail==='string'?data.detail:data.detail?.message||'Media could not complete that request. Try again.'),{status:response.status});
  return data;
}
const stream=o=>'/api/media/download-stream?'+new URLSearchParams({key:o.key});
const saving=o=>stream(o)+'&save=1';
/** The server's owner deletes anything, and everyone what they uploaded (the server decides again). */
const erasable=o=>state.manage||Boolean((state.objects.find(one=>one.key===o.key)||o).mine);
function fragment(library,key){return '#'+new URLSearchParams({library,...(key?{item:key}:{})});}
function visible(){
  const music=state.library==='music', query=state.query.toLocaleLowerCase();
  return state.objects.filter(o=>libraryOf(o)===state.library&&!films.behind(o)
    &&((music?musicName(o)+' '+about(o).album:name(o)).toLocaleLowerCase().includes(query)||films.matches(o,state.query)))
    .sort((a,b)=>music?about(a).title.localeCompare(about(b).title)||byline(a).localeCompare(byline(b)):String(b.modified||'').localeCompare(String(a.modified||'')));
}
/** WHICH SONG EACH TRACK IS (api/media_tracks.py, AcoustID through e-cloud): "Artist - Title" when it is
    known, which every reader of a track's name already splits on; the file's own name until then. */
let identified={},trackChoices={},trackDoubts=new Set(),trackUnknown=new Set(),identifying=null,identifyTimer=null;
const musicName=o=>{const known=about(o);return (known.artist?known.artist+' - ':'')+known.title;};
/** One track as the page shows it: the song, its artist and album, and its cover when known.
    A track not identified yet is read from its file's name, without the "03 - " a sorted file
    carries for ordering on disk. */
function about(o){
  const known=identified[o.key];
  if(known?.title)return {title:known.title,artist:known.artist||'',album:known.album||'',year:known.year||null,
    albumId:known.albumId||null,albumArtist:known.albumArtist||known.artist||'',disc:known.disc||1,track:known.track||null,known:true};
  const plain=musicTitle(name(o)).replace(/^\s*(?:\d{1,2}-)?\d{1,3}\s*[-–.]\s+/,'').trim()||musicTitle(name(o));
  const cut=plain.indexOf(' - ');
  return {title:cut>0?plain.slice(cut+3):plain,artist:cut>0?plain.slice(0,cut):'',album:'',year:null,albumId:null,
    albumArtist:'',disc:1,track:null,known:false};
}
const byline=o=>{const one=about(o);return [one.artist,one.album].filter(Boolean).join(' · ');};
async function readTracks(){
  if(identifying)return;
  clearTimeout(identifyTimer);
  try{
    identifying=api('/tracks');const data=await identifying;
    const before=JSON.stringify([identified,[...trackDoubts],[...trackUnknown]]);identified=data.tracks||{};
    trackChoices=data.choices||{};trackDoubts=new Set(data.doubtful||[]);trackUnknown=new Set(data.unknown||[]);
    if(JSON.stringify([identified,[...trackDoubts],[...trackUnknown]])===before&&!data.pending)return;
    if(state.library==='music')render();
    // Still being identified: ask again shortly, so names fill in while the page is open.
    if(data.pending)identifyTimer=setTimeout(()=>{if(state.library==='music')void readTracks();},8000);
  }catch{/* The file names stand in. */}
  finally{identifying=null;}
}
const title=o=>libraryOf(o)==='music'?musicName(o):films.label(o)||name(o).replace(/\.[^.]+$/,'').replaceAll('_',' ');
const app=document.querySelector('.media-app');
// Earlier addresses for this page still open it.
const panelAt=target=>['downloads','download','torrents','uploads','upload'].includes(target)?'downloads':null;
let indexedObjects,musicMatches;
function trackMatches(name,key){
  if(indexedObjects!==state.objects){
    indexedObjects=state.objects;musicMatches=new Map();
    for(const track of state.objects){
      if(libraryOf(track)!=='music')continue;
      const label=musicMatchKey(title(track));
      if(!label)continue;
      if(!musicMatches.has(label))musicMatches.set(label,new Set());
      musicMatches.get(label).add(track.key);
    }
  }
  const matches=musicMatches.get(musicMatchKey(name));
  return Boolean(matches&&matches.size>(matches.has(key)?1:0));
}
const downloads=createDownloads({api,bytes,node,away,fragment,artwork,stream,link:panelLinks[0],
  possibleTrackDuplicate:trackMatches,
  saved(){state.stale=true;void usage();}});
const uploads=createUploads({fail:downloads.fail,changed:()=>downloads.render(),api,bytes,node,away,fragment,artwork,shelf:o=>libraryOf(o),
  kind:file=>audio.test(file)?'music':images.test(file)?'photos':videos.test(file)?'movies':null,
  saved(fresh=true){if(fresh)state.stale=true;void usage();if(fresh&&!state.panel)void freshen();if(fresh)void films.refresh();}});
downloads.join(uploads);
const films=createTitles({api,node,away,fragment,play:(object,queue)=>playFrom(object,queue),
  async remove(objects,progress){
    try{
      for(const [done,object] of objects.entries()){
        await api('',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:object.key})});
        progress(done+1);
      }
    }finally{
      const film=state.film;await load();void usage();
      if(film&&!state.objects.some(one=>film.show?films.place(one)?.show===film.show:one.key===film.key))closeFilm();
      else if(film)films.show(film.show?film:state.objects.find(one=>one.key===film.key));
      render();
    }
  },
  async arrived(){
    if(watching()){state.stale=true;return;}  // never under somebody who is watching
    const film=state.film,old=film?.key&&state.objects.find(one=>one.key===film.key);
    await load();
    if(!old||state.film!==film||state.objects.some(one=>one.key===old.key&&!films.behind(one)))return;
    const stem=o=>name(o).replace(/\.[^.]+$/,''),next=state.objects.find(one=>one.key!==old.key&&stem(one)===stem(old));
    if(next){await films.refresh();showFilm(next);}else closeFilm();
  },
  everything:()=>({list:state.objects.filter(o=>kindOf(o)==='movies'),whole:!state.cursor&&!state.loading}),
  objects:()=>state.objects.filter(o=>libraryOf(o)==='movies'&&!films.behind(o)),settle:address=>{
    // What it turned out to be decides where it stands.
    const at=address.key?libraryOf(address):'movies';
    if(at!==state.library||state.panel)select(at);
    if(at!=='movies')return;
    state.film=address;history.replaceState(null,'',pageAddress());},
  about:name=>suggestions.about(name),idea:name=>suggestions.find(name),
  async decline(idea){await decline(idea);closeFilm();render();},
  manage:()=>state.manage,erasable,guess:(o,whole)=>whole?name(o):name(o).replace(/\.[^.]+$/,''),
  search(words){closeFilm();state.query=$('media-search').value=words;render();},
  changed(){if(state.film)films.show(state.film);if(!state.panel)render();uploads.render();}});
const pageAddress=()=>state.film?.suggest?'#'+new URLSearchParams({library:'movies',suggest:state.film.suggest}):state.film?.show?'#'+new URLSearchParams({library:'movies',show:state.film.show,season:state.film.season}):fragment('movies',state.film?.key);
/** A film's page, or a show's: an episode opens its show at its own season. */
function showFilm(target){
  const place=target.key&&films.place(target);
  state.film=place?{show:place.show,season:place.season}:target;
  app.dataset.film='';films.show(state.film);history.replaceState(null,'',pageAddress());app.scrollTop=0;
}
function closeFilm(){
  if(!state.film)return;
  state.film=null;delete app.dataset.film;films.hide();
  if(!state.panel)history.replaceState(null,'',fragment(state.library));
}
const panels={downloads};
function selectPanel(name){
  closeFilm();leavePlayer();
  state.panel=name;app.dataset.section=name;
  for(const link of libraries)link.removeAttribute('aria-current');
  for(const link of panelLinks){
    const here=link.dataset.panel===name;
    if(here)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    if(here)document.querySelector('[data-workspace-nav]').dataset.workspaceTitle=link.textContent;
    else panels[link.dataset.panel].hide();
  }
  document.dispatchEvent(new Event('easter:workspace-title'));
  $('media-error').hidden=true;panels[name].show();syncMusicPlayer();
}
async function freshen(){if(state.stale&&!state.loading){state.stale=false;await load();}}
const feature=node('div'),tools=node('div');
feature.id='media-feature';tools.id='media-tools';
feature.hidden=tools.hidden=true;
const musicShelves=node('div'),musicPages=node('nav');
musicShelves.id='music-shelves';musicPages.id='music-pages';
musicPages.setAttribute('aria-label','All Tracks pages');
const filmShelves=node('div');filmShelves.id='film-shelves';
musicShelves.hidden=musicPages.hidden=filmShelves.hidden=true;
$('media-empty').before(feature,musicShelves,filmShelves,tools);
$('media-items').after(musicPages);
let galleryFilter='All',dense=false;
const TRACKS_PER_PAGE=20,ROW_TILES=20;
const RECENT_MUSIC_MS=3*24*60*60*1000;
let tastes=new Map(),tastesReady=false;
/** Playing a mix: the tracks it is made from. A mix may hold one track twice, so places count, not keys. */
let mixed=null,at=-1;
let musicPage=0,picks=new Map(),picksReady=false,picksReading=false;
function action(label,run){
  const button=node('button',label);button.type='button';button.onclick=run;return button;
}
export function artwork(el,object){
  // Give each file a stable cover without fetching metered movie or audio bytes.
  let seed=0;
  for(const c of object.key)seed=(seed*31+c.charCodeAt(0))>>>0;
  el.style.setProperty('--tone',String(seed%360));
  el.style.setProperty('--sun',(50+seed%36)+'%');
  // A track whose album is known shows its cover (api/media_tracks.py): Easter Company fetches each
  // cover once for every server, this server keeps it, and the coloured cover stays beneath it.
  el.querySelector(':scope>img.media-cover')?.remove();
  const album=(el.classList.contains('media-art')||el.classList.contains('now-art'))&&libraryOf(object)==='music'?identified[object.key]?.albumId:null;
  if(album){
    const cover=new Image();cover.className='media-cover';cover.alt='';cover.loading='lazy';cover.decoding='async';
    cover.onerror=()=>cover.remove();cover.src='/api/media/covers/250/'+album;el.append(cover);
  }
}
const suggestions=createSuggestions({api,changed:()=>{if(!state.panel)render();}});
const slideshow=createSlideshow({root:feature,node,picture:(...about)=>films.picture(...about),slide({object,film,idea}){
  if(idea){
    const badge=node('small',idea.badge),reason=node('p',idea.reason);badge.className='slide-badge';reason.className='slide-reason';
    return [badge,node('h2',film.title),films.facts(film),reason,
      action('Details',()=>showFilm({suggest:suggestions.key(idea)})),action('Not interested',()=>void decline(idea))];
  }
  const episode=films.place(object);
  return [node('small','FEATURED'),node('h2',film.title),films.facts(film),
    action('▶  Play',()=>episode?films.start(episode.show):playFrom(object)),action(episode?'Episodes':'Details',()=>showFilm(object))];
}});
async function decline(idea){try{await suggestions.decline(idea);}catch(e){error(e);}}

/** Ratings and plays, which the mix is made from. Without them playback is a plain mix, and rating is off. */
async function readTastes(){
  if(tastesReady)return;
  try{
    const data=await api('/music-taste');
    for(const {key,...taste} of data.tastes||[])tastes.set(key,{...taste,...tastes.get(key)});
    tastesReady=true;showRatings();
  }catch{/* Asked again when Music is next opened. */}
}
function makeMix(tracks,after=null){
  return mix(tracks,track=>{
    return {taste:tastes.get(track.key),picks:picks.get(track.key)||0,added:Date.parse(track.modified)||0,
      artist:about(track).artist.toLowerCase()};
  },{after});
}
async function rate(track,wanted){
  const before=tastes.get(track.key)||{},rating=before.rating===wanted?null:wanted;
  tastes.set(track.key,{...before,rating,ratedAt:Date.now()});showRatings();
  // Disliked while a mix plays: it leaves the mix, and the next track starts.
  if(rating==='dislike'&&mixed&&state.current?.key===track.key){
    state.queue=state.queue.filter((one,index)=>index<=at||one.key!==track.key);step(1);
  }
  try{await api('/music-taste',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:track.key,rating})});}
  catch(e){tastes.set(track.key,before);showRatings();error(e);}
}
/** Half a minute of it has been played, or half of a short one. */
function enoughOf(media){
  let sum=0;for(let i=0;i<media.played.length;i++)sum+=media.played.end(i)-media.played.start(i);
  return sum>=Math.min(30,(media.duration||60)/2);
}
/** The server's timeline says what was watched, as it does what was listened to. */
function watchVideo(video,object){
  let told=false;
  const enough=()=>{
    if(told||!enoughOf(video))return;told=true;
    void api('/watched',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:object.key})}).catch(()=>{});
  };
  video.addEventListener('timeupdate',enough);video.addEventListener('ended',enough);
}
/** A track counts as played when enough of it was; as skipped when left sooner. */
function watchListening(audio,track){
  let told=false;
  const tell=skipped=>{
    if(told)return;told=true;
    const one=tastes.get(track.key)||{};
    tastes.set(track.key,skipped?{...one,skips:(one.skips||0)+1}:{...one,plays:(one.plays||0)+1,playedAt:Date.now()});
    void api('/music-heard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:track.key,skipped})}).catch(()=>{});
  };
  const enough=()=>{if(enoughOf(audio))tell(false);};
  audio.addEventListener('timeupdate',enough);audio.addEventListener('ended',enough);
  audio.skipped=()=>{if(audio.played.length)tell(true);};
}
async function readPicks(){
  void readTastes();
  if(picksReady||picksReading)return;
  picksReading=true;
  try{
    const data=await api('/music-picks');
    for(const {key,count} of data.picks||[])picks.set(key,Math.max(count,picks.get(key)||0));
    picksReady=true;
  }catch{/* Playback remains available while picks cannot be read. */}
  finally{picksReading=false;if(state.library==='music'&&!state.panel)drawPicked(visible());}
}
/** WHAT IS CHOSEN PLAYS FIRST, THEN MUSIC GOES ON (Owen, 2026-12-23). A song, an album or an artist
    chosen anywhere on the page starts a new queue that begins with the choice; after it, or as soon
    as it is skipped past, a mix of the whole library follows and refills itself. */
function startFrom(selection){
  if(!selection.length)return;
  const pool=state.objects.filter(o=>libraryOf(o)==='music'),chosen=new Set(selection.map(o=>o.key));
  const queue=[...selection,...makeMix(pool.filter(o=>!chosen.has(o.key)),selection.at(-1))];
  playFrom(queue[0],queue,pool);
}
function pickTrack(track){
  startFrom([track]);
  void api('/music-picks',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({key:track.key})}).then(({count})=>{
    if(!Number.isInteger(count))return;
    picks.set(track.key,Math.max(count,picks.get(track.key)||0));
    if(state.library==='music'&&!state.panel)drawPicked(visible());
  }).catch(()=>{});
}
function musicCard(track,queue,{number,detail,cover=false}={}){
  const card=action('',()=>pickTrack(track,queue)),label=title(track),shown=about(track),line=byline(track);
  card.className=cover?'music-cover':'media-card';
  card.dataset.key=track.key;card.title=label;card.setAttribute('aria-label',label);
  const art=node('span');art.className='media-art';art.setAttribute('aria-hidden','true');
  artwork(art,track);art.append(node('span','♪'));
  if(number!==undefined)card.append(node('small',String(number).padStart(2,'0')));
  const caption=node('span'),heading=node('span');caption.className='music-caption';heading.className='music-heading';
  heading.append(node('strong',shown.title));caption.append(heading);
  if(line){const by=node('span',line);by.className='music-byline';caption.append(by);}
  if(trackMatches(label,track.key)){
    heading.append(musicMatchIcon(node));card.setAttribute('aria-description',MUSIC_MATCH_NOTE);
  }
  card.append(art,caption);
  if(detail)card.append(node('small',detail));
  if(state.manage&&(trackDoubts.has(track.key)||trackUnknown.has(track.key))){
    const hint=node('small',trackDoubts.has(track.key)?'Check this match':'Who is this?');hint.className='track-hint';heading.append(hint);
  }
  markRating(card);
  return card;
}
/** Albums with a known cover and name, the largest first, each with its tracks in disc and track order. */
function albumsOf(tracks){
  const albums=new Map();
  for(const track of tracks){
    const one=about(track);if(!one.album||!one.albumId)continue;
    const album=albums.get(one.albumId)||{id:one.albumId,title:one.album,artist:one.albumArtist,year:one.year,tracks:[]};
    album.tracks.push(track);albums.set(one.albumId,album);
  }
  const order=t=>{const one=about(t);return (one.disc||1)*1000+(one.track||999);};
  return [...albums.values()].map(album=>({...album,tracks:album.tracks.sort((a,b)=>order(a)-order(b))}))
    .sort((a,b)=>b.tracks.length-a.tracks.length||(b.year||0)-(a.year||0)||a.title.localeCompare(b.title));
}
function albumCard(album){
  const label=album.title+(album.artist?' by '+album.artist:'');
  const card=action('',()=>{shelfPicked('album',album.id);startFrom(album.tracks);});
  card.dataset.lead=album.tracks[0].key;card.className='music-cover music-album';card.title=label;card.setAttribute('aria-label','Play '+label);
  const art=node('span');art.className='media-art';art.setAttribute('aria-hidden','true');
  artwork(art,album.tracks[0]);art.append(node('span','♪'));
  const caption=node('span');caption.className='music-caption';
  const heading=node('span');heading.className='music-heading';heading.append(node('strong',album.title));
  const by=node('span',[album.artist,album.year].filter(Boolean).join(' · '));by.className='music-byline';
  caption.append(heading,by);card.append(art,caption);
  return card;
}
/** Artists, each with every track they lead: named by the first artist of a track, so a duet is
    found under who it is by, and a sampler under the artist rather than "Various Artists". */
function artistsOf(tracks){
  const artists=new Map();
  for(const track of tracks){
    const one=about(track),name=(one.artist||'').split(/\s+(?:&|feat\.?|ft\.?|x|vs\.?)\s+|,\s+/i)[0].trim();
    if(!name)continue;
    const id=name.toLocaleLowerCase(),artist=artists.get(id)||{id,name,tracks:[],covers:new Map()};
    artist.tracks.push(track);
    if(one.albumId)artist.covers.set(one.albumId,(artist.covers.get(one.albumId)||0)+1);
    artists.set(id,artist);
  }
  return [...artists.values()].map(artist=>({...artist,
    cover:[...artist.covers].sort((a,b)=>b[1]-a[1])[0]?.[0]||null}));
}
function artistCard(artist){
  const count=artist.tracks.length,label=artist.name+', '+count+(count===1?' track':' tracks');
  const card=action('',()=>{shelfPicked('artist',artist.id);startFrom(makeMix(artist.tracks));});
  card.dataset.lead=artist.tracks[0].key;card.className='music-cover music-artist';card.title=label;card.setAttribute('aria-label','Play '+label);
  const art=node('span');art.className='media-art';art.setAttribute('aria-hidden','true');
  artwork(art,artist.tracks[0]);art.querySelector(':scope>img.media-cover')?.remove();art.append(node('span','♪'));
  if(artist.cover){
    const cover=new Image();cover.className='media-cover';cover.alt='';cover.loading='lazy';cover.decoding='async';
    cover.onerror=()=>cover.remove();cover.src='/api/media/covers/250/'+artist.cover;art.append(cover);
  }
  const caption=node('span');caption.className='music-caption';
  const heading=node('span');heading.className='music-heading';heading.append(node('strong',artist.name));
  const by=node('span',count+(count===1?' track':' tracks'));by.className='music-byline';
  caption.append(heading,by);card.append(art,caption);
  return card;
}
/** THE ORDER OF THE ALBUMS AND ARTISTS SHELVES: part chance, part what this person picks from that
    shelf, part what is new. Worked out once a visit, so a pick does not shuffle the page under them. */
const SHELF_PICKS='easter.media.music.shelf-picks',shelfScores=new Map(),shelfSeed=Math.random();
/** Albums and Artists are always exactly one row across (Owen, 2026-12-23): a page holds as many
    tiles as fit the shelf's width, worked out again when the window changes. */
/** CAROUSELS (Owen, 2026-12-23: "instead of paginated sections, carousels, mobile first"). Each shelf
    is one row that is swiped (or scrolled, or stepped with its arrows) sideways and settles on a
    tile; the next tile peeks in at the edge so there is plainly more. Where it was scrolled to is
    kept when the page draws again. */
const shelfScroll={recent:0,album:0,artist:0,watching:0,added:0,shows:0,films:0};
function shelfPicksRead(){try{return JSON.parse(localStorage.getItem(SHELF_PICKS))||{};}catch{return {};}}
function shelfPicked(kind,id){
  const all=shelfPicksRead(),held=all[kind]||(all[kind]={});
  held[id]=(held[id]||0)+1;
  // Only the most picked are kept, so the note stays small.
  const kept=Object.entries(held).sort((a,b)=>b[1]-a[1]).slice(0,300);all[kind]=Object.fromEntries(kept);
  try{localStorage.setItem(SHELF_PICKS,JSON.stringify(all));}catch{/* private browsing: chance and newness still order it */}
}
function chance(text){
  let seed=Math.floor(shelfSeed*2**31);
  for(const c of text)seed=Math.imul(seed^c.charCodeAt(0),2654435761)>>>0;
  return (seed%100000)/100000;
}
function shelfOrder(kind,groups){
  const held=shelfPicksRead()[kind]||{},most=Math.max(1,...Object.values(held)),now=Date.now();
  for(const group of groups){
    const name=kind+'/'+group.id;
    if(shelfScores.has(name))continue;
    const picked=Math.log2(1+(held[group.id]||0))/Math.log2(1+most);
    const newest=Math.max(0,...group.tracks.map(t=>Date.parse(t.modified)||0));
    const fresh=Math.max(0,Math.min(1,1-(now-newest-14*86400000)/(46*86400000)));
    shelfScores.set(name,.4*chance(name)+.35*picked+.25*fresh);
  }
  return [...groups].sort((a,b)=>shelfScores.get(kind+'/'+b.id)-shelfScores.get(kind+'/'+a.id));
}
function pagedShelf(kind,title,id,groups,card,{ordered=false,into=musicShelves,className=''}={}){
  if(!groups.length)return;
  const shelf=musicShelf(title,id,into),track=node('div'),heading=shelf.querySelector('h3');
  track.className='music-covers music-carousel '+className;track.tabIndex=-1;
  track.setAttribute('role','list');track.setAttribute('aria-label',title);
  // A row is as long as the library: what is swiped to is drawn then, or a phone draws hundreds of cards at once.
  const due=ordered?[...groups]:shelfOrder(kind,groups);
  const draw=()=>{for(const group of due.splice(0,ROW_TILES)){const tile=card(group);tile.setAttribute('role','listitem');track.append(tile);}};
  /** Cards for three widths past this place. */
  const fill=(left=track.scrollLeft)=>{
    let drawn=false;
    while(due.length&&track.clientWidth&&track.scrollWidth-left<track.clientWidth*4){draw();drawn=true;}
    if(drawn)markCurrent();
  };
  draw();
  const head=node('div');head.className='music-shelf-head';
  const count=node('span',String(groups.length));count.className='music-shelf-count';
  heading.replaceWith(head);head.append(heading,count);
  const arrows=node('div');arrows.className='music-shelf-arrows';
  const previous=action('',()=>move(-1)),next=action('',()=>move(1));
  previous.className='music-shelf-arrow';next.className='music-shelf-arrow';
  previous.setAttribute('aria-label','Previous '+title.toLowerCase());next.setAttribute('aria-label','More '+title.toLowerCase());
  previous.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg>';
  next.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>';
  arrows.append(previous,next);head.append(arrows);
  // A step is a screenful less one tile, so the last tile seen is the first one after.
  const move=direction=>{
    const tile=track.firstElementChild?.getBoundingClientRect().width||track.clientWidth;
    track.scrollBy({left:direction*Math.max(tile,track.clientWidth-tile),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  const ends=()=>{
    fill();
    const left=track.scrollLeft,room=track.scrollWidth-track.clientWidth;
    previous.disabled=left<=2;next.disabled=left>=room-2;
    shelf.toggleAttribute('data-start',left>2);shelf.toggleAttribute('data-end',left<room-2);
    shelf.toggleAttribute('data-scrolls',room>2);
  };
  track.addEventListener('scroll',()=>{shelfScroll[kind]=track.scrollLeft;ends();},{passive:true});
  new ResizeObserver(ends).observe(track);
  shelf.append(track);
  requestAnimationFrame(()=>{fill(shelfScroll[kind]);track.scrollLeft=shelfScroll[kind];ends();});
}
function musicShelf(name,id,into=musicShelves){
  const section=node('section'),heading=node('h3',name);
  section.id=id;section.className='music-shelf';heading.id=id+'-heading';
  section.setAttribute('aria-labelledby',heading.id);
  section.append(heading);into.append(section);
  return section;
}
function drawPicked(tracks){
  const section=$('music-picked');if(!section)return;
  const old=section.lastElementChild,focused=old.contains(document.activeElement)?document.activeElement.dataset.key:null;
  const ranked=tracks.filter(track=>picks.has(track.key)).sort((a,b)=>picks.get(b.key)-picks.get(a.key)).slice(0,5);
  const list=node('div');list.className='music-pick-list';
  if(!ranked.length){
    // A shelf still reading draws a ring in its own space; the words stay for a screen reader.
    if(picksReading){const held=node('div');waiting(held,'Loading your picks…');list.append(held);}
    else list.append(node('p',picksReady?'Choose a track to start building your picks.':'Your picks are unavailable.'));
  }
  ranked.forEach((track,index)=>{
    const count=picks.get(track.key);
    list.append(musicCard(track,tracks,{number:index+1,detail:count+(count===1?' pick':' picks')}));
  });
  old.replaceWith(list);
  if(focused)[...list.children].find(card=>card.dataset.key===focused)?.focus({preventScroll:true});
}
function renderMusic(tracks,items){
  musicShelves.replaceChildren();musicPages.replaceChildren();musicPages.hidden=true;
  const empty=$('media-empty');empty.replaceChildren();
  $('media-more').hidden=true;tools.hidden=!tracks.length;
  // A search shows only what it finds: no "My Music" header above it (Owen, 2026-12-23).
  feature.hidden=!tracks.length||Boolean(state.query);
  musicShelves.hidden=!tracks.length||Boolean(state.query);
  if(!tracks.length){
    empty.hidden=state.loading||!state.known||Boolean(state.cursor)||!$('media-error').hidden;
    if(!empty.hidden){
      empty.append(node('h2',state.query?'No matches':'No tracks yet'));
      if(!state.query&&state.upload)empty.append(action('Upload files',()=>$('media-input').click()));
    }
    return;
  }
  empty.hidden=true;
  artwork(feature,tracks[0]);
  const copy=node('div');copy.className='music-feature-copy';const play=action('Play all',()=>void playAll());
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d','M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c5 0 7-12 12-12h3m-4-4 4 4-4 4');
  svg.append(path);play.prepend(svg);
  play.setAttribute('aria-label','Play all shuffled');
  copy.append(node('h2','My Music'),play);feature.append(copy);
  // The albums in the library, fanned out where the record was: covers already kept by this server.
  const fanned=albumsOf(tracks).slice(0,5);
  feature.toggleAttribute('data-covers',fanned.length>=3);
  if(fanned.length>=3){
    const fan=node('div');fan.className='music-fan';fan.setAttribute('aria-hidden','true');
    for(const album of fanned){const cover=new Image();cover.alt='';cover.decoding='async';cover.src='/api/media/covers/250/'+album.id;
      cover.onerror=()=>cover.remove();fan.append(cover);}
    feature.append(fan);
  }
  if(!state.query){
    const now=Date.now();
    const recent=tracks.map(track=>({track,added:Date.parse(track.modified)}))
      .filter(({added})=>added>=now-RECENT_MUSIC_MS&&added<=now)
      .sort((a,b)=>b.added-a.added);
    // Newest first, one row across like Albums and Artists.
    pagedShelf('recent','Recently Added','music-recent',recent.map(({track})=>({id:track.key,tracks:[track]})),
      ({tracks:[track]})=>musicCard(track,tracks,{cover:true}),{ordered:true});
    pagedShelf('album','Albums','music-albums',albumsOf(tracks),albumCard);
    pagedShelf('artist','Artists','music-artists',artistsOf(tracks),artistCard);
    musicShelf('Most Picked','music-picked').append(node('div'));drawPicked(tracks);
  }
  const pages=Math.ceil(tracks.length/TRACKS_PER_PAGE);
  musicPage=Math.min(pages-1,musicPage);
  const start=musicPage*TRACKS_PER_PAGE;
  tools.append(node('h3','All Tracks'),node('span',String(tracks.length)));
  items.setAttribute('aria-label','All Tracks');
  tracks.slice(start,start+TRACKS_PER_PAGE).forEach((track,index)=>
    items.append(musicCard(track,tracks,{number:start+index+1,detail:bytes(Number(track.size||0))})));
  if(pages>1){
    const move=(step,focus)=>{
      musicPage+=step;render();
      (musicPages.querySelector(focus+':not(:disabled)')||musicPages.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
      tools.scrollIntoView({block:'start'});
    };
    const previous=action('Previous page',()=>move(-1,'button:first-child'));
    const next=action('Next page',()=>move(1,'button:last-child'));
    previous.disabled=!musicPage;next.disabled=musicPage===pages-1;
    const position=node('span',(start+1)+'–'+Math.min(start+TRACKS_PER_PAGE,tracks.length)+' of '+tracks.length);
    position.setAttribute('role','status');musicPages.append(previous,position,next);musicPages.hidden=false;
  }
  markCurrent();
}

function render(){
  const items=$('media-items');items.replaceChildren();items.removeAttribute('aria-busy');items.dataset.libraryKind=state.library;
  const gallery=state.library==='photos',music=state.library==='music',movies=state.library==='movies';
  app.dataset.section=state.panel||state.library;
  const matches=visible();
  filmShelves.replaceChildren();filmShelves.hidden=true;items.hidden=false;
  // The other libraries' grids are classes on this same list: left on, they squash every track.
  if(music){items.classList.remove('posters','dense');feature.classList.remove('film-feature');
    slideshow.stop();feature.replaceChildren();tools.replaceChildren();
    for(const id of ['library-copies','library-converting'])$(id)?.remove();
    renderMusic(matches,items);return;}
  musicShelves.hidden=musicPages.hidden=true;items.removeAttribute('aria-label');
  const sortOf=o=>gallery?(images.test(name(o))?'Images':'Videos'):films.tv(o)?'TV shows':'Films';
  const kinds=movies?new Set(matches.map(sortOf)):null;
  if(movies&&kinds.size<2)galleryFilter='All';
  const chosen=matches.filter(o=>galleryFilter==='All'||sortOf(o)===galleryFilter);
  // A show is one card, standing where its newest episode would.
  const seen=new Set(),extra=movies?films.extras():null;
  const shown=movies?chosen.filter(o=>{if(extra.has(o))return false;const show=films.place(o)?.show;if(!show)return true;if(seen.has(show))return false;seen.add(show);return true;}):chosen;
  const empty=$('media-empty');
  const slides=movies&&!state.query?shown.filter(o=>films.about(o)?.backdrop).map(object=>({object,film:films.about(object),id:films.place(object)?.show||object.key})):[];
  if(!slides.length){slideshow.stop();feature.replaceChildren();}
  tools.replaceChildren();empty.replaceChildren();
  items.classList.toggle('posters',movies&&shown.some(o=>films.about(o)));
  feature.classList.toggle('film-feature',Boolean(slides.length));
  const notice=movies&&!state.query&&films.warning();
  document.getElementById('library-copies')?.remove();
  if(notice){notice.id='library-copies';tools.before(notice);}
  const work=movies&&!state.query&&films.working();
  document.getElementById('library-converting')?.remove();
  if(work){work.id='library-converting';tools.before(work);}
  tools.hidden=!matches.length;feature.hidden=gallery||!shown.length||Boolean(state.query);
  if(gallery){
    for(const filter of ['All','Images','Videos']){
      const button=action(filter,()=>{galleryFilter=filter;render();});
      button.setAttribute('aria-pressed',String(filter===galleryFilter));tools.append(button);
    }
    items.classList.toggle('dense',dense);
    tools.append(action(dense?'Larger tiles':'Smaller tiles',()=>{dense=!dense;render();}));
    if(!app.dataset.workspaceView)tools.append(action(app.classList.contains('expanded')?'Exit fullscreen':'Fullscreen',async()=>{
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(app.classList.contains('expanded'))app.classList.remove('expanded');
      else{
        app.classList.add('expanded');
        await app.requestFullscreen?.().catch(()=>{});
      }
      render();
    }));
    if(app.classList.contains('expanded'))tools.hidden=false;
  }else if(shown.length){
    const first=shown[0];
    artwork(feature,first);
    const copy=node('div'),film=movies&&films.about(first),episode=movies&&films.place(first);
    copy.append(node('small','FEATURED'),node('h2',film?.title||title(first)));
    copy.append(action('▶  Play',()=>episode?films.start(episode.show):playFrom(first,shown)));
    if(film){copy.querySelector('h2').after(films.facts(film));copy.append(action(episode?'Episodes':'Details',()=>showFilm(first)));}
    if(slides.length)slideshow.show(slides,state.query?[]:suggestions.list({'Films':'film','TV shows':'show'}[galleryFilter]).map(idea=>({idea,film:idea,id:'suggest/'+suggestions.key(idea),isNew:idea.badge==='New'})));else feature.append(copy);
    tools.append(node('h3',movies?'Results':'Recently added'),node('span',String(shown.length)));
    if(movies&&kinds.size>1){
      const filters=node('div');filters.className='kind-filters';
      for(const filter of ['All','Films','TV shows']){
        const button=action(filter,()=>{galleryFilter=filter;render();});
        button.setAttribute('aria-pressed',String(filter===galleryFilter));filters.append(button);
      }
      tools.append(filters);
    }
  }
  // TV & Movies without a search: shelves (Owen, 2026-12-23) in place of one long grid.
  if(movies&&!state.query&&shown.length){
    galleryFilter='All';tools.hidden=true;items.hidden=true;filmShelves.hidden=false;
    filmShelvesDraw(shown);
  }
  else for(const object of shown)items.append(filmCard(object,shown,movies));
  markCurrent();
  // "None yet" needs the whole answer: not the moment before the first read, nor a film library
  // whose later pages are still on their way.
  const reading=state.loading||!state.known||state.library==='movies'&&Boolean(state.cursor);
  empty.hidden=Boolean(shown.length)||reading||!$('media-error').hidden;
  if(!empty.hidden){
    const filtered=state.query||matches.length;
    const subject=gallery?'images or videos':'shows or movies';
    empty.append(node('h2',filtered?'No matches':state.cursor?'No '+subject+' so far':'No '+subject+' yet'),
      node('p',filtered?'Try another search or filter.':state.cursor?'Load more to check the next page.':
        'Upload files to share with everyone on this instance.'));
    if(filtered)empty.append(action('Clear filters',()=>{galleryFilter='All';state.query=$('media-search').value='';render();}));
    else if(state.upload&&!state.cursor)empty.append(action('Upload files',()=>$('media-input').click()));
  }
  $('media-more').hidden=!state.cursor;$('media-more').disabled=state.loading;
}
function filmCard(object,shown,movies){
    const card=node('button');card.type='button';card.className='media-card';
    const cardName=name(object);
    card.dataset.key=object.key;card.title=cardName;card.setAttribute('aria-label',cardName);
    const art=node('span');art.className='media-art';art.setAttribute('aria-hidden','true');
    artwork(art,object);
    const film=movies&&films.about(object),episode=movies&&films.place(object);
    if(film?.poster)art.append(films.picture(film.poster,'w342'));
    else if(images.test(name(object))){const img=node('img');img.alt='';img.loading='lazy';img.src=stream(object);art.append(img);}
    else art.append(node('span','▶'));
    card.append(art,node('strong',film?.title||title(object)));
    if(episode)card.append(node('small',films.count(episode.show)));
    else if(film?.released)card.append(node('small',film.released.slice(0,4)));
    if(film){card.setAttribute('aria-label',film.title);card.title=film.title;}
    else if(movies&&films.choices(object)&&state.manage)card.append(node('small','What is this?'));
    card.onclick=()=>film||movies&&films.choices(object)&&state.manage?showFilm(object):images.test(name(object))?showImage(object,shown):playFrom(object,shown);
    return card;
}
/** CURRENTLY WATCHING (Owen, 2026-12-23): where this person left each film or episode, kept by the
    server for 15 days (api/media_watching.py). Near the end it comes off by itself, and a show's
    next episode takes the finished one's place; a person can take anything off by hand. */
let watchingList=[];
const WATCH_SAVE_MS=15000,WATCH_FROM_S=30;
const filmEnded=(position,duration)=>duration>0&&duration-position<=Math.max(120,duration*0.05);
async function loadWatching(){
  try{const data=await (await send('/api/media/watching',{credentials:'same-origin'})).json();watchingList=Array.isArray(data.watching)?data.watching:[];}
  catch{return;}
  if(state.library==='movies'&&!state.panel&&!state.query)render();
}
function placeOf(key){return watchingList.find(one=>one.key===key);}
function saveWatching(body){
  const old=placeOf(body.key);
  watchingList=watchingList.filter(one=>one.key!==body.key&&one.key!==body.replaces);
  if(!filmEnded(body.position,body.duration))watchingList.unshift({...old,...body,updated:Date.now()});
  return send('/api/media/watching',{method:'PUT',credentials:'same-origin',keepalive:true,
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).catch(()=>{});
}
function forgetWatching(key){
  watchingList=watchingList.filter(one=>one.key!==key);render();
  void send('/api/media/watching?key='+encodeURIComponent(key),{method:'DELETE',credentials:'same-origin'}).catch(()=>{});
}
/** A film or episode playing: it picks up where it was left, and its place is kept as it goes. */
function keepPlace(video,object){
  const kept=placeOf(object.key);
  // Nothing is saved before the film has gone to where it was left: the moment before would overwrite it.
  let settled=!(kept&&kept.position>5&&!filmEnded(kept.position,kept.duration));
  if(!settled){
    // A device handover or a parked film sets its own moment after this; only a fresh start resumes.
    video.addEventListener('loadedmetadata',()=>{if(video.currentTime<1)video.currentTime=Math.min(kept.position,video.duration-1);settled=true;},{once:true});
  }
  let saved=Date.now(),ended=false;
  const save=(force=false)=>{
    const position=video.currentTime,duration=video.duration;
    if(!settled||ended||!Number.isFinite(duration)||duration<=0)return;
    if(!force&&Date.now()-saved<WATCH_SAVE_MS)return;
    if(position<WATCH_FROM_S&&!placeOf(object.key))return;  // a glance is not watching
    saved=Date.now();
    if(filmEnded(position,duration)){
      ended=true;
      const at=films.place(object),list=at?films.episodes(at.show):[],next=list[list.findIndex(one=>one.key===object.key)+1];
      if(at&&next)void saveWatching({key:next.key,position:0,duration:0,replaces:object.key});
      else void saveWatching({key:object.key,position,duration});
      return;
    }
    void saveWatching({key:object.key,position,duration});
  };
  video.addEventListener('timeupdate',()=>save());
  for(const event of ['pause','ended'])video.addEventListener(event,()=>save(true));
  addEventListener('pagehide',()=>{if(video.isConnected)save(true);});
}
const minutesLeft=one=>{const left=Math.max(0,(one.duration||0)-one.position);return one.duration?(left>=3600?Math.floor(left/3600)+' h '+Math.round(left%3600/60)+' min left':Math.max(1,Math.round(left/60))+' min left'):'Up next';};
function watchingCard(object,one){
  const box=node('div');box.className='film-watching';
  const card=filmCard(object,[object],true),at=films.place(object);
  card.onclick=()=>playFrom(object,at?films.episodes(at.show):[object]);
  const film=films.about(object);
  card.setAttribute('aria-label','Continue '+(films.label(object)||film?.title||title(object)));
  const small=card.querySelector('small');
  const where=node('small',(at?'S'+at.season+' · E'+at.episodes[0]+' · ':'')+minutesLeft(one));
  if(small)small.replaceWith(where);else card.append(where);
  const bar=node('span');bar.className='film-progress';bar.setAttribute('aria-hidden','true');
  bar.style.setProperty('--done',String(one.duration?Math.min(1,one.position/one.duration):0));
  card.querySelector('.media-art').append(bar);
  const off=action('',()=>forgetWatching(one.key));off.className='film-watching-off';
  off.setAttribute('aria-label','Remove '+(film?.title||title(object))+' from Currently Watching');off.title='Remove from Currently Watching';
  off.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  box.append(card,off);return box;
}
function filmShelvesDraw(shown){
  const byKey=new Map(state.objects.map(o=>[o.key,o])),seenShow=new Set(),watching=[];
  for(const one of watchingList){
    const object=byKey.get(one.key);if(!object)continue;
    const show=films.place(object)?.show;if(show){if(seenShow.has(show))continue;seenShow.add(show);}
    watching.push({object,one});
  }
  const nameOf=o=>(films.about(o)?.title||title(o)).toLocaleLowerCase();
  const byName=list=>[...list].sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));
  const time=o=>Date.parse(o.modified||'')||0;
  const tile=o=>filmCard(o,shown,true);
  const options=extra=>({ordered:true,into:filmShelves,className:'posters',...extra});
  pagedShelf('watching','Currently Watching','film-watching',watching,({object,one})=>watchingCard(object,one),options());
  pagedShelf('added','Recently Added','film-recent',[...shown].sort((a,b)=>time(b)-time(a)).slice(0,30),tile,options());
  pagedShelf('shows','TV Shows','film-shows',byName(shown.filter(o=>films.tv(o))),tile,options());
  pagedShelf('films','Movies','film-movies',byName(shown.filter(o=>!films.tv(o))),tile,options());
}

/** The library again, drawn only if it has changed, for a page that has been out of sight. */
async function glance(){
  if(state.loading||watching()||!state.known)return;
  if(state.cursor)return load();  // a long library is read in pages, so all of it again
  let data;try{data=await api();}catch{return;}
  if(state.loading||watching()||JSON.stringify(data.objects||[])===JSON.stringify(state.objects))return;
  state.objects=data.objects||[];state.cursor=data.cursor||null;render();void films.refresh();
}
/** The first posters of TV & Movies, so the library is drawn with its pictures. */
const posters=new Map();
async function ready(){
  await films.ready();
  if(navigator.connection?.saveData)return;
  for(const object of state.objects.filter(one=>libraryOf(one)==='movies')){
    const file=films.about(object)?.poster;
    if(posters.size>=24)break;
    if(file&&!posters.has(file)){const image=new Image();image.src='/api/media/art/w342/'+file;posters.set(file,image);}
  }
}
// ONE READER OF THE LIBRARY AT A TIME, AND A CALLER IS NEVER DROPPED. A second caller used to be
// turned away with nothing by `if(state.loading)return`, and its resume was lost: the page that
// was already in flight could then decline to continue (a panel was open, the library had
// changed), which left `state.cursor` set with nothing loading and Play all dead until a manual
// refresh. Now a caller that arrives mid-read waits for that page and may carry on itself.
let reading=null,gathering=null;
async function load(reset=true,fresh=false){
  if(reading)return reading;
  const page=(async()=>{
    state.loading=true;$('media-error').hidden=true;$('media-refresh').disabled=true;
    // THE FIRST LOAD OF THE LIBRARY draws skeleton tiles in the grid they will fill and keeps
    // the words as the hidden copy of the status line (ticket 581abca8); a later read adds to
    // tiles that are already on screen, so it keeps the words as text.
    if(reset&&!state.known){quietWords($('media-status'),'Loading media…');skeleton($('media-items'),'tile',8);}
    else $('media-status').textContent='Loading media…';
    try{
      const data=await api(reset?fresh?'?fresh=1':'':'?'+new URLSearchParams({cursor:state.cursor}));
      state.objects=reset?(data.objects||[]):[...state.objects,...(data.objects||[])];void films.convert();if(reset)void suggestions.refresh();
      state.known=true;state.cursor=data.cursor||null;void films.refresh();if(reset)void loadWatching();
      $('media-status').textContent='';
    }catch(e){
      error(e.message==='no such route'?Error('Media storage is unavailable. Refresh to try again.'):e);
      $('media-status').textContent='';
    }
    finally{state.loading=false;$('media-refresh').disabled=false;render();if(state.film?.show&&!(state.cursor&&$('media-error').hidden))films.show(state.film);}
  })();
  reading=page;
  try{await page;}finally{if(reading===page)reading=null;}
  // Shows and music rankings need the complete library before ordering its entries.
  if(state.cursor&&!state.panel&&['movies','music'].includes(state.library)&&$('media-error').hidden&&!gathering)await gather();
}
/** The rest of a library that arrives in pages, read to the end. A reader that arrives while a
    page is in flight waits for that page instead of being dropped, two callers share one read, and
    the loop stops the moment the cursor stops moving, so a read that cannot advance never spins.
    Answers whether the library is now whole; a page that failed leaves its own message on the page. */
function gather(){
  if(gathering)return gathering;
  const run=(async()=>{
    for(let tries=0;tries<500;tries++){
      if(!state.cursor)return true;
      if(reading){await reading;continue;}
      const before=state.cursor;
      await load(false);
      if(state.cursor===before)return false;
    }
    return false;
  })();
  gathering=run;
  const done=()=>{if(gathering===run)gathering=null;};
  void run.then(done,done);
  return run;
}
/** PLAY ALL IS NEVER A DEAD CONTROL (Owen, 2026-12-31: "appears dull and not re-active to clicks
    after opening the music page"). It used to be `disabled` while more pages were coming, and a
    press was refused while the library was half read. Now a press during the read finishes it and
    then plays the whole of what the page shows; a read that genuinely failed says so instead of
    quietly playing part of the library. The queue and its order are still makeMix's alone. */
let startingPlay=false;
async function playAll(){
  if(startingPlay)return;
  startingPlay=true;
  try{
    if(state.cursor&&!await gather()){
      if($('media-error').hidden)error(Error('Media could not finish reading your music. Press Play all again.'));
      return;
    }
    if(!$('media-error').hidden)return;  // the read failed, and the page already says why
    const tracks=visible();
    if(!tracks.length)return;
    const queue=makeMix(tracks);
    playFrom(queue[0],queue,tracks);
  }finally{startingPlay=false;}
}
async function usage(){
  try{const data=await api('/usage');$('media-usage').textContent=bytes(Number(data.mediaBytes||0))+' stored'+(/ EasterStore\/play\b/.test(navigator.userAgent)?'':' · storage and streaming billed by usage');}
  catch{$('media-usage').textContent='Usage unavailable';}
}
function markCurrent(){
  for(const card of document.querySelectorAll('.media-card,.music-cover')){
    const current=card.dataset.key===state.current?.key;
    card.classList.toggle('current',current);
    if(current)card.setAttribute('aria-current','true');else card.removeAttribute('aria-current');
  }
}
/** Something stands open over the page. A player put away in the window's island does not count. */
function watching(){return Boolean(state.current)&&!$('media-viewer').hidden;}
function playing(){return $('media-content').querySelector('audio,video');}
/** Music and films carry on in the window's island when their tab is left. */
function keepsPlaying(object){return ['music','movies'].includes(libraryOf(object));}
function leavePlayer(){
  if(state.current&&libraryOf(state.current)!=='music'&&!(musicShell&&keepsPlaying(state.current)))close();
}
/** MUSIC AND FILMS ARE KEPT (Owen, 2026-12-23). Three players, each kept apart:
    - music: lives until it has not played for an hour (or its ✕ is pressed);
    - film: closing it puts it away, paused where it was, and its card, Play or the island bring it back;
    - clip: a video from Images & Videos, gone when closed.
    They only meet over sound: a film pauses the music, music pauses a film, and a clip (or a voice
    message elsewhere in the app) turns the music down to a whisper while it plays. */
const DUCKED=0.15,MUSIC_IDLE_MS=60*60*1000,parked=new Map(),parkedBox=node('div');
parkedBox.id='media-parked';parkedBox.hidden=true;document.body.append(parkedBox);
function slotOf(o){const library=libraryOf(o);return library==='music'?'music':library==='movies'?'film':'clip';}
function elementOf(slot){
  if(state.current&&slotOf(state.current)===slot)return playing();
  return parked.get(slot)?.player.querySelector('audio,video')||null;
}
/** The front player goes to its place: a clip is let go, music and films wait, films paused. */
function park(){
  if(!state.current)return;
  const slot=slotOf(state.current),content=$('media-content'),player=content.querySelector('media-player'),el=playing();
  if(viewer.contains(document.fullscreenElement))void document.exitFullscreen().catch(()=>{});
  arrangePlayer();subtitles.hide();sounds.hide();
  if(slot==='clip'||!player){el?.pause();duck('clip',false);content.replaceChildren();}
  else{if(slot==='film')el?.pause();parked.set(slot,{object:state.current,queue:state.queue,at,mixed,player});parkedBox.append(player);}
  content.replaceChildren();state.current=null;viewer.hidden=true;markCurrent();
}
/** A waiting player comes back to the front exactly as it was. */
function bringBack(slot){
  const waiting=parked.get(slot);if(!waiting)return false;
  if(state.current&&slotOf(state.current)!==slot)park();
  parked.delete(slot);
  state.current=waiting.object;state.queue=waiting.queue;at=waiting.at;mixed=waiting.mixed;
  present(waiting.object,waiting.player,document.activeElement);
  return true;
}
/** Music waiting behind something else goes on to its next track there, not in the front player. */
function advanceMusic(waiting,delta){
  let i=waiting.at+delta,queue=waiting.queue;
  if(!waiting.mixed){const there=i;while(queue[i]&&tastes.get(queue[i].key)?.rating==='dislike')i+=delta;if(!queue[i])i=there;}
  if(waiting.mixed&&i>=queue.length){queue=makeMix(waiting.mixed,waiting.object);i=0;}
  if(i<0||i>=queue.length)return;
  const audio=waiting.player.querySelector('audio');
  waiting.queue=queue;waiting.at=i;waiting.object=queue[i];
  audio.src=stream(queue[i]);watchListening(audio,queue[i]);void audio.play().catch(()=>{});syncMusicPlayer();
}
/** WHO GIVES WAY: run whenever anything starts playing. */
function claim(slot){
  if(slot==='film'||slot==='clip'){const music=slot==='film'?elementOf('music'):null;music?.pause();}
  if(slot==='music'||slot==='clip'){const film=elementOf('film');if(film&&!film.paused)film.pause();}
  if(slot==='clip')duck('clip',true);
  if(slot==='music')duck();
}
/** Turned down while anything interrupts, by name, so two at once do not undo each other. Others
    elsewhere in the app say so on a channel and keep saying it; one that goes quiet is let go. */
const interruptions=new Map();let duckedFrom=null;
function duck(id,on){
  const now=Date.now();
  if(id!==undefined){if(on)interruptions.set(id,id.startsWith('away:')?now+8000:Infinity);else interruptions.delete(id);}
  for(const [one,until] of interruptions)if(until<now)interruptions.delete(one);
  const audio=elementOf('music');if(!audio)return;
  if(interruptions.size){if(audio.dataset.ducked!=='1'){audio.dataset.ducked='1';duckedFrom=audio.volume;audio.volume=duckedFrom*DUCKED;}}
  else if(audio.dataset.ducked==='1'){delete audio.dataset.ducked;audio.volume=duckedFrom??1;}
}
try{
  const focus=new BroadcastChannel('easter-audio-focus');
  focus.onmessage=event=>{const data=event.data;if(data&&typeof data.id==='string')duck('away:'+data.id,data.playing===true);};
}catch{/* no channel: only this page's own clips turn the music down */}
let musicHeard=Date.now();
setInterval(()=>{
  if(interruptions.size)duck();
  const audio=elementOf('music');if(!audio)return;
  if(!audio.paused){musicHeard=Date.now();return;}
  if(Date.now()-musicHeard<MUSIC_IDLE_MS)return;
  // An hour without music: the session ends.
  if(state.current&&slotOf(state.current)==='music')close();
  else{const waiting=parked.get('music');parked.delete('music');waiting?.player.remove();syncMusicPlayer();}
},2000);
function playFrom(object,queue,source=null){
  open(object,queue,undefined,source);
  // A film starts in full screen, while the press that asked for it still allows that.
  if(libraryOf(object)==='movies'){
    const player=$('media-content').querySelector('media-player');
    if(player&&document.fullscreenElement!==player)void player.requestFullscreen?.()?.catch(()=>{});
  }
  playing()?.play().catch(()=>{});
}
const viewer=$('media-viewer'),viewerTitle=$('media-title'),viewerClose=$('media-close');
const viewerActions=viewer.querySelector('.media-actions');
const previous=$('media-previous'),next=$('media-next');
const track=node('div'),record=node('div'),playerTools=node('div'),options=node('details'),optionsList=node('div');
track.className='now-track';record.className='now-art';record.setAttribute('aria-hidden','true');
playerTools.className='now-tools';options.className='now-options';optionsList.className='now-menu';
const header=viewerTitle.parentElement;
const words=node('div'),ratings=node('div');
words.className='now-words';ratings.className='now-ratings';ratings.setAttribute('role','group');ratings.setAttribute('aria-label','Rate this track');
for(const [value,label] of [['dislike','Dislike'],['like','Like'],['love','Love']]){
  const button=action('',()=>{if(state.current)void rate(state.current,value);});
  button.dataset.rate=value;button.title=label;button.setAttribute('aria-label',label);ratings.append(button);
}
const viewerByline=node('p');viewerByline.className='now-byline';viewerByline.hidden=true;
header.prepend(track);track.append(record,words);words.append(viewerTitle,viewerByline,ratings);
header.append(playerTools);playerTools.append(options,viewerClose);
const optionButton=node('summary');optionButton.title='More options';
optionButton.setAttribute('aria-label','More options');
options.append(optionButton,optionsList);
const subtitlesRow=$('media-subtitles'),soundsRow=$('media-audio');
// The player's ⋯ menu, top to bottom (Owen, 2026-12-23): Trash first, Exit Player last.
const fileActions=[$('media-delete'),$('media-share'),$('media-download'),$('media-identify'),$('media-track')].filter(Boolean);
const exitPlayer=$('media-exit');
const shellParams=new URLSearchParams(location.search);
const musicShell=shellParams.get('shell')==='1'&&shellParams.get('route')==='media'&&parent!==window
  &&shellParams.get('nav')&&shellParams.get('tok');
const shellOrigin=shellParams.get('parent')||location.origin;
let lastMusicState,lastSession;

function musicIsExpanded(){
  return !state.panel&&Boolean(state.current)&&state.library===libraryOf(state.current)&&app.dataset.workspaceView!=='list';
}
/** What the island shows: what plays, music before a film; else the front player; else what waits. */
function shownSession(){
  const front=state.current&&keepsPlaying(state.current)?{object:state.current,el:playing(),front:true}:null;
  const all=[front,...['music','film'].map(slot=>parked.get(slot)).filter(Boolean)
    .map(one=>({object:one.object,el:one.player.querySelector('audio,video'),slot:slotOf(one.object)}))].filter(one=>one?.el);
  return all.find(one=>!one.el.paused)||all[0]||null;
}
function syncMusicPlayer(){
  if(!musicShell)return;
  const shown=shownSession(),audio=shown?.el||null;
  const frontAudio=state.current&&keepsPlaying(state.current)?playing():null;
  const expanded=musicIsExpanded()&&Boolean(shown?.front);
  if(frontAudio){
    viewer.hidden=!musicIsExpanded();
    if(!musicIsExpanded()&&viewer.contains(document.fullscreenElement))void document.exitFullscreen().catch(()=>{});
  }
  const music=audio?{title:shown.front?viewerTitle.textContent:libraryOf(shown.object)==='music'?about(shown.object).title:films.label(shown.object)||name(shown.object),
    paused:audio.paused||audio.ended,expanded,video:audio.localName==='video',
    elapsed:Math.floor(audio.currentTime||0),about:described(shown.object),
    rateable:libraryOf(shown.object)==='music'&&tastesReady,rating:libraryOf(shown.object)==='music'?tastes.get(shown.object.key)?.rating||null:null,
    duration:Number.isFinite(audio.duration)?Math.floor(audio.duration):null}:null;
  // What is behind it, for the app to go on with when this server is left (e-app, main.cjs handOver).
  const slot=shown&&slotOf(shown.object),{key,kind,queue,mixed}=slot?reportOf(slot,sessionFor(slot)):{};
  const session=slot?{key,kind,queue,mixed}:null,told=JSON.stringify(session);
  if(told!==lastSession){
    lastSession=told;
    parent.postMessage({type:'shell:music-session',navigationId:shellParams.get('nav'),
      token:shellParams.get('tok'),session},shellOrigin==='null'?'*':shellOrigin);
  }
  const snapshot=JSON.stringify(music);
  if(snapshot===lastMusicState)return;
  lastMusicState=snapshot;
  parent.postMessage({type:'shell:music-state',navigationId:shellParams.get('nav'),
    token:shellParams.get('tok'),music},shellOrigin==='null'?'*':shellOrigin);
}
if(musicShell)window.addEventListener('message',event=>{
  const data=event.data;
  if(event.source!==parent||event.origin!==shellOrigin||data?.type!=='shell:music-command'
      ||data.navigationId!==shellParams.get('nav')||data.token!==shellParams.get('tok'))return;
  // A call in the window (e-app call.js) turns the music down until it ends.
  if(data.control==='duck'){duck('call',data.at===true);return;}
  // What was playing in a server's window goes on here (e-app, library.mjs).
  if(data.control==='take'){if(typeof data.at?.key==='string')void handed(data.at);return;}
  const shown=shownSession(),audio=shown?.el;
  if(!audio)return;
  if(data.control==='exit'){quitSession(shown);return;}
  if(data.control==='share'){shareItem(shown.object);return;}
  if(data.control==='rate'){
    if(libraryOf(shown.object)!=='music'||!tastesReady||!['dislike','like','love'].includes(data.at))return;
    const was=tastes.get(shown.object.key)?.rating;
    void rate(shown.object,data.at).then(()=>{lastMusicState=null;syncMusicPlayer();});lastMusicState=null;syncMusicPlayer();
    // Disliked while it waits in the island: the next track starts, as on the big player.
    if(data.at==='dislike'&&was!=='dislike'&&!shown.front&&shown.slot==='music')advanceMusic(parked.get('music'),1);
    return;
  }
  if(data.control==='toggle'||(data.control==='locked-toggle'&&audio.localName==='audio'&&libraryOf(shown.object)==='music')){
    if(audio.paused||audio.ended)void audio.play().catch(()=>{});else audio.pause();
  }else if(data.control==='play')void audio.play().catch(()=>{});
  else if(data.control==='pause')audio.pause();
  else if(data.control==='next'||data.control==='previous'){
    const delta=data.control==='next'?1:-1;
    if(shown.front)step(delta);else if(shown.slot==='music')advanceMusic(parked.get('music'),delta);
  }
  else if(data.control==='seek'&&Number.isFinite(data.at)&&data.at>=0&&Number.isFinite(audio.duration))
    audio.currentTime=Math.min(data.at,audio.duration);
  else if(data.control==='open'){
    if(!shown.front)bringBack(shown.slot);
    const library=libraryOf(state.current);
    libraries.find(link=>link.dataset.library===library)?.click();
    if(state.current)history.replaceState(null,'',fragment(library,state.current.key));
    viewerClose.focus({preventScroll:true});
  }
});
/** The rating on the player and on every card that shows the track. */
function showRatings(){
  const now=tastes.get(state.current?.key)?.rating;
  for(const button of ratings.children){button.disabled=!tastesReady;button.setAttribute('aria-pressed',String(button.dataset.rate===now));}
  for(const card of document.querySelectorAll(':is(.media-card,.music-cover)[data-key]'))markRating(card);
  syncMusicPlayer();
}
function markRating(card){
  const rating=tastes.get(card.dataset.key)?.rating;
  if((card.dataset.rating||'')===(rating||''))return;
  card.querySelector('.music-rating')?.remove();
  if(!rating){delete card.dataset.rating;return;}
  card.dataset.rating=rating;
  const mark=node('span');mark.className='music-rating';mark.setAttribute('role','img');
  mark.setAttribute('aria-label',{dislike:'Disliked',like:'Liked',love:'Loved'}[rating]);
  mark.append(playerGlyph(rating));card.querySelector('.music-caption')?.append(mark);
}
const glyphs={
  dislike:'M7 13V3M10 18.9 11 14H5.2a2 2 0 0 1-2-2.3l1.3-7A2 2 0 0 1 6.4 3H17v10l-4 8a2.6 2.6 0 0 1-3-2.1ZM17 3h4v10h-4',
  like:'M17 11v10M14 5.1 13 10h5.8a2 2 0 0 1 2 2.3l-1.3 7a2 2 0 0 1-1.9 1.7H7V11l4-8a2.6 2.6 0 0 1 3 2.1ZM7 21H3V11h4',
  love:'M12 20.5 4.2 12.8a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.8.8.8-.8a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7Z',
  previous:'M19 5 8 12l11 7V5ZM5 5v14',
  next:'m5 5 11 7-11 7V5ZM19 5v14',
  close:'m6 6 12 12M18 6 6 18',
  menu:'M5 12h.01m6.99 0h.01m6.99 0h.01',
};
function playerGlyph(kind){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',glyphs[kind]);
  svg.append(path);return svg;
}
for(const button of ratings.children)button.append(playerGlyph(button.dataset.rate));
optionButton.append(playerGlyph('menu'));
options.addEventListener('click',event=>{if(optionsList.contains(event.target)&&event.target.closest('a,button'))options.open=false;});
document.addEventListener('pointerdown',event=>{if(options.open&&!options.contains(event.target))options.open=false;});
function arrangePlayer(kind,player){
  const music=kind==='audio',film=kind==='video';
  options.open=false;
  // A film's title and its buttons lie over the picture, so full screen has them too.
  if(film){player.setAttribute('cinema','');header.slot='top';if(header.parentElement!==player)player.append(header);}
  else{header.removeAttribute('slot');if(header.parentElement!==viewer)viewer.prepend(header);}
  if(!film&&subtitlesRow.parentElement!==viewerActions)viewerActions.prepend(soundsRow,subtitlesRow);
  if(music||film){
    if(music)player.setAttribute('music','');
    for(const [control,slot,label] of [[previous,'previous',music?'Previous track':'Previous'],[next,'next',music?'Next track':'Next']]){
      control.slot=slot;control.title=label;control.setAttribute('aria-label',label);
      control.replaceChildren(playerGlyph(slot));if(control.parentElement!==player)player.append(control);
    }
    // Exit Player is nearest the button that opened the menu, Trash furthest: music's opens upwards, a film's down.
    if(film)optionsList.append(exitPlayer,soundsRow,subtitlesRow,...fileActions.slice(1),fileActions[0]);
    else optionsList.append(...fileActions,exitPlayer);
    exitPlayer.hidden=false;
    viewerClose.title='Close player';viewerClose.replaceChildren(playerGlyph('close'));
  }else{
    for(const [control,label] of [[previous,'Previous'],[next,'Next']]){
      control.removeAttribute('slot');control.removeAttribute('aria-label');control.removeAttribute('title');
      control.textContent=label;
    }
    viewerActions.prepend(previous,next);viewerActions.append(...fileActions);exitPlayer.hidden=true;
    viewerClose.textContent='Close';
  }
}
function close(){
  const slot=state.current&&slotOf(state.current);
  // The big Music player's ✕ only puts it away (Owen, 2026-12-23): the music plays on in the island,
  // whose ⋯ menu has Exit Player. A page with no island around it has nowhere to put it, so it stops.
  if(slot==='music'&&musicShell){
    park();history.replaceState(null,'',state.film?pageAddress():fragment(state.library));
    nowPlaying(null);syncMusicPlayer();return;
  }
  if(slot==='film')park();
  else{
    playing()?.pause();if(slot==='clip')duck('clip',false);
    arrangePlayer();
    subtitles.hide();sounds.hide();$('media-content').replaceChildren();$('media-viewer').hidden=true;state.current=null;
  }
  // Currently Watching shows the place just left.
  if(slot==='film'&&state.library==='movies'&&!state.panel&&!state.query)render();
  if(slot!=='music'&&bringBack('music'))return;
  history.replaceState(null,'',state.film?pageAddress():fragment(state.library));
  markCurrent();nowPlaying(null);syncMusicPlayer();if(state.stale&&!state.panel)void freshen();
}
/** Exit Player, from the island's ⋯ menu: this session ends, front or waiting. */
function quitSession(shown){
  if(shown.front){
    const slot=slotOf(shown.object);
    playing()?.pause();if(slot==='clip')duck('clip',false);
    if(viewer.contains(document.fullscreenElement))void document.exitFullscreen().catch(()=>{});
    arrangePlayer();subtitles.hide();sounds.hide();$('media-content').replaceChildren();viewer.hidden=true;state.current=null;
    if(slot==='film'&&state.library==='movies'&&!state.panel&&!state.query)render();
    history.replaceState(null,'',state.film?pageAddress():fragment(state.library));
    markCurrent();nowPlaying(null);
  }else{
    const waiting=parked.get(shown.slot);if(!waiting)return;
    waiting.player.querySelector('audio,video')?.pause();waiting.player.remove();parked.delete(shown.slot);
  }
  syncMusicPlayer();
}
const share=createShare({send,node});
/** The Share panel for one item: its own address on this server, its name and its picture. */
function shareItem(object){
  const library=libraryOf(object),music=library==='music',film=library==='movies'&&films.about(object);
  const info=music?about(object):null,art=described(object)?.art||(images.test(name(object))?stream(object):'');
  share.open({href:'/media'+fragment(library,object.key),kind:music?'music':film?'film':images.test(name(object))?'picture':'video',
    title:music?info.title:films.label(object)||film?.title||name(object),
    detail:music?[info.artist,info.album].filter(Boolean).join(' · '):film?.released?.slice(0,4)||'',art});
}
const choices=createChoices({send});
const subtitles=createSubtitles({api,menu:$('media-subtitles-menu'),choices});
const sounds=createSounds({api,menu:$('media-audio-menu'),stream,choices});
/** A PICTURE NEVER STOPS WHAT IS PLAYING (Owen, 2026-12-23): it opens in its own viewer, over the
    page, and the player with its music or film carries on underneath, untouched. */
const imageViewer=node('dialog');imageViewer.id='media-image';imageViewer.className='media-image';
imageViewer.setAttribute('aria-label','Picture');document.body.append(imageViewer);
let imageList=[],imageAt=0;
function showImage(object,list=visible()){
  imageList=list.filter(o=>images.test(name(o)));imageAt=Math.max(0,imageList.findIndex(o=>o.key===object.key));
  if(!imageList.length)imageList=[object];
  paintImage();if(!imageViewer.open)imageViewer.showModal();
}
function paintImage(){
  const object=imageList[imageAt],picture=node('img'),many=imageList.length>1;
  picture.src=stream(object);picture.alt=name(object);
  const caption=node('p',name(object)+(many?' · '+(imageAt+1)+' of '+imageList.length:''));
  const close=action('✕',()=>imageViewer.close());close.className='media-image-close';close.setAttribute('aria-label','Close picture');
  const before=action('‹',()=>{imageAt=(imageAt-1+imageList.length)%imageList.length;paintImage();});
  const after=action('›',()=>{imageAt=(imageAt+1)%imageList.length;paintImage();});
  before.className='media-image-previous';after.className='media-image-next';
  before.setAttribute('aria-label','Previous picture');after.setAttribute('aria-label','Next picture');
  before.hidden=after.hidden=!many;
  const shareIt=action('Share',()=>shareItem(object));shareIt.className='media-image-share';
  const save=node('a','Download');save.className='media-image-save';save.href=saving(object);
  imageViewer.replaceChildren(picture,caption,before,after,save,shareIt,close);
  if(erasable(object)){const drop=action('Trash',()=>void eraseFile(object));drop.className='media-image-trash';imageViewer.append(drop);}
}
imageViewer.addEventListener('click',event=>{if(event.target===imageViewer)imageViewer.close();});
imageViewer.addEventListener('keydown',event=>{
  if(imageList.length<2||!['ArrowLeft','ArrowRight'].includes(event.key))return;
  imageAt=(imageAt+(event.key==='ArrowRight'?1:-1)+imageList.length)%imageList.length;paintImage();
  imageViewer.querySelector(event.key==='ArrowRight'?'.media-image-next':'.media-image-previous')?.focus();
});
// ── A LOST CONNECTION IS NOT THE END OF THE SONG ──────────────────────────────────────────────
// doc/REVIEW_MUSIC_STREAMING_PLAYER.md, defects 1-3. Owen, 2026-12-31: the player "should work when
// phones have unstable connection or are screen turned off". A plain `<audio src>` that has errored
// cannot be revived: measured in Chromium, `play()` reports playing while currentTime stands still,
// and a seek in place fetches nothing either. Only a fresh resource recovers — and the browser then
// asks for the bytes from where the song was (`Range: bytes=<n>-`, api/media_device_routes.py:517),
// which the route answers 206 from, so a resume is one request from the position and never the whole
// file again: measured, `bytes=229376-` for a song that had reached 9.82 s, audio back in 252 ms.
// The route's own `offset` parameter would say the same thing, but a 206 to a request that asked
// for no range puts the timestamp mapping in the browser's hands; a seek after load() is the path
// the review already measured working on a slow link (1503 ms to 200 s).
const LOST='Connection lost. Trying to reconnect…';
//: The pauses between tries for one stalled track: quick at first, then slow, and the last one is
//: kept for as long as the song is still the one on screen. It cannot stop after a fixed count:
//: a server that stops answering (or a cell that holds its address and answers nothing) is not
//: something the browser's own `online` event ever mentions, and giving up there leaves the last
//: track of the day dead until somebody presses something that, on an errored element, does
//: nothing at all (measured). Four requests a minute is not spinning.
const RECOVERY_PAUSES=[800,2000,4000,8000,15000];
/** Whether this is the element the page is still playing: the front player, or the music put away
    in the island. A replaced or closed player answers false and its retries stop. */
function stillPlaying(el,turn){return Boolean(el)&&el.isConnected&&el.turn===turn;}
/** Say what happened to the person, in words that are true: a link that went is not a bad file.
    `el.error.code === 2` is MEDIA_ERR_NETWORK; a file this browser cannot play keeps its own words. */
function playbackWords(el,object){
  if(el?.error?.code===2||(el&&el.error&&navigator.onLine===false))return LOST;
  return films.unplayable(object)||'This item could not be played here. Try Download to open it on your device.';
}
function sayPlayback(words){const line=$('media-playback-error');line.textContent=words;line.hidden=!words;}
/** Reload the resource and go back to where the song was (`el.lostAt`), then play on. */
function retryPlayback(el,object,turn){
  if(!stillPlaying(el,turn))return;
  el.recoveryTries=(el.recoveryTries||0)+1;
  el.load();
  // The position is set BEFORE the resource has metadata: the element keeps it as its default
  // playback start, so even the first request is `Range: bytes=<n>-` and never the file again
  // (measured: three retries under a dead link, each `bytes=229376-`, no `bytes=0-` at all).
  const at=el.lostAt||0;
  if(at)el.currentTime=at;
  const back=()=>{
    if(!stillPlaying(el,turn)||el.error)return;
    if(at&&Math.abs(el.currentTime-at)>0.25)el.currentTime=at;
    void el.play()?.catch(()=>{});
  };
  // A browser that resets the position when the metadata lands is put back by these two.
  el.addEventListener('loadedmetadata',back,{once:true});
  el.addEventListener('canplay',back,{once:true});
}
/** The link went while a song was playing. Remember the place, say so, and try again — paced. */
function lostConnection(el,object,turn){
  if(!stillPlaying(el,turn))return;
  if(!el.lostAt)el.lostAt=el.currentTime||0;  // load() puts the element back at zero
  sayPlayback(LOST);
  if(el.recoveryTimer)return;                 // one attempt is already on its way
  const waitOnline=()=>{
    if(el.waitingOnline)return;
    el.waitingOnline=true;
    window.addEventListener('online',()=>{el.waitingOnline=false;el.recoveryTries=0;retryPlayback(el,object,turn);},{once:true});
  };
  if(navigator.onLine===false){waitOnline();return;}  // the device says it is offline: nothing to try
  const tries=el.recoveryTries||0;
  const go=()=>{el.recoveryTimer=null;window.removeEventListener('online',go);retryPlayback(el,object,turn);};
  el.recoveryTimer=setTimeout(go,RECOVERY_PAUSES[Math.min(tries,RECOVERY_PAUSES.length-1)]);
  window.addEventListener('online',go,{once:true});
}
/** Whether our own stream route answers at all. A browser refuses a file it cannot play with
    code 3 or 4, and refuses a link that answers 503 with the same codes (measured), so on those
    two the route is asked for one byte before the person is told their file is unplayable. */
async function linkIsDown(object){
  try{
    const answer=await fetch(stream(object),{headers:{Range:'bytes=0-0'},cache:'no-store',credentials:'same-origin'});
    return answer.status===0||answer.status>=500||answer.status===429;
  }catch{return true;}   // no answer at all is the link, not the file
}
/** A press of play on a failed element is a person asking for another try, now. */
function playPressed(el,object,turn){
  if(!stillPlaying(el,turn)||!el.error)return;
  if(el.recoveryTimer){clearTimeout(el.recoveryTimer);el.recoveryTimer=null;}
  retryPlayback(el,object,turn);
}
/** What the system's media controls show as the song's place: the scrubber on a locked screen. */
let positionToldAt=0;
function tellPosition(el,now=false){
  const session=navigator.mediaSession;
  if(!session||typeof session.setPositionState!=='function'||!el)return;
  const clock=Date.now();
  if(!now&&clock-positionToldAt<1000)return;  // timeupdate is four times a second; a second is plenty
  positionToldAt=clock;
  const duration=Number.isFinite(el.duration)&&el.duration>0?el.duration:0;
  try{
    if(!duration){session.setPositionState();return;}  // nothing to say yet: clear what was there
    session.setPositionState({duration,playbackRate:el.playbackRate||1,
      position:Math.min(Math.max(0,el.currentTime||0),duration)});
  }catch{/* the browser does not take a position from this document */}
}
/** The element a lock-screen seek is about: the front player, or the music kept in the island. */
const soundElement=()=>playing()||elementOf('music');
function seekTo(el,at,fast=false){
  if(!el||!Number.isFinite(at))return;
  const end=Number.isFinite(el.duration)&&el.duration>0?Math.max(0,Math.min(at,el.duration-0.1)):Math.max(0,at);
  if(fast&&typeof el.fastSeek==='function')el.fastSeek(end);else el.currentTime=end;
  tellPosition(el,true);
}
function seekBy(delta){
  const el=soundElement();
  if(el)seekTo(el,(el.currentTime||0)+delta);
}
function open(object,queue=visible(),place,source=null){
  if(images.test(name(object)))return showImage(object,queue);
  const slot=slotOf(object),focused=document.activeElement;
  if(state.current&&slotOf(state.current)!==slot)park();
  const waiting=!state.current&&parked.get(slot);
  if(waiting){
    // The film put away comes back where it was; anything else new in its place replaces it.
    if(slot==='film'&&waiting.object.key===object.key&&place===undefined)return bringBack(slot);
    parked.delete(slot);$('media-content').append(waiting.player);
  }
  state.current=object;state.queue=queue;mixed=source;
  at=place??queue.findIndex(o=>o.key===object.key);
  // Wherever it was opened from, a show runs through all its episodes and a film stands alone.
  if(libraryOf(object)==='movies'){state.queue=films.run(object);at=state.queue.indexOf(object);}
  const content=$('media-content');playing()?.pause();
  const kind=libraryOf(object)==='music'?'audio':'video';
  // The next episode goes into the same player: a new one would drop out of full screen.
  const kept=kind==='video'?content.querySelector('media-player[cinema]'):null;
  if(kept)kept.querySelector('video')?.remove();else content.replaceChildren();
  const el=node(kind);el.src=kind==='video'?sounds.source(object):stream(object);
  // A new resource on this element (a parked player is used again) ends any recovery under way.
  el.turn=(el.turn||0)+1;el.lostAt=0;el.recoveryTries=0;el.waitingOnline=false;
  if(el.recoveryTimer){clearTimeout(el.recoveryTimer);el.recoveryTimer=null;}
  clearTimeout(el.settled);
  const turn=el.turn;
  // A seek the person makes while the track is dead is what the recovery comes back to.
  el.addEventListener('seeking',()=>{
    if(el.lostAt&&!el.error)return;             // our own seek back to the place that was lost
    if(el.lostAt&&Math.abs(el.currentTime-el.lostAt)>0.5)el.lostAt=el.currentTime;
  });
  el.onerror=()=>{
    clearTimeout(el.settled);
    // A link that went, or a server that could not answer, is recoverable. So is any failure on a
    // file this element has ALREADY played: Chromium reports a 503 on a resumed resource as
    // "not supported" once it has no bytes in hand (measured), and that is the link, not the file.
    // A file that has never played and is refused keeps its own words and is not retried.
    const played=Boolean(el.played&&el.played.length);
    if(el.error?.code===2||navigator.onLine===false||played||(el.recoveryTries||0)>0){
      lostConnection(el,object,turn);return;
    }
    // A file this browser cannot play keeps its own words — unless the route itself is not
    // answering, which is the link again.
    void linkIsDown(object).then(down=>{
      if(el.turn!==turn)return;
      if(down)lostConnection(el,object,turn);else sayPlayback(playbackWords(el,object));
    });
  };
  // Sound that lasts is the recovery: a failed try can play a moment from the bytes still in hand
  // before it needs new ones (measured: 0.1 s), so the note goes and the tries restart only once
  // it has played on for half a second. An error inside that keeps the note and the count.
  el.addEventListener('playing',()=>{
    tellPosition(el,true);
    clearTimeout(el.settled);
    el.settled=setTimeout(()=>{
      if(el.error||el.paused)return;
      el.lostAt=0;el.recoveryTries=0;sayPlayback('');
    },500);
  });
  el.addEventListener('play',()=>playPressed(el,object,turn));
  for(const event of ['loadedmetadata','durationchange','seeked','ratechange','pause'])
    el.addEventListener(event,()=>tellPosition(el,event!=='durationchange'));
  el.addEventListener('timeupdate',()=>tellPosition(el));
  let made=null;
  {
    el.controls=true;el.preload='metadata';el.setAttribute('playsinline','');
    if(kind==='audio'){
      el.onended=()=>{
        if(window.frameElement?.ownerDocument.querySelector('#server-pin-lock[open]'))return;
        const behind=parked.get('music');
        if(behind&&behind.player.contains(el))advanceMusic(behind,1);else step(1);
      };
      watchListening(el,object);showRatings();
    }
    else{
      watchVideo(el,object);
      if(films.place(object))el.onended=()=>step(1);
      if(libraryOf(object)==='movies'&&!films.clip(object))keepPlace(el,object);
    }
    if(kind==='audio'||musicShell&&keepsPlaying(object)){
      for(const event of ['play','pause','ended','loadedmetadata','durationchange','timeupdate'])
        el.addEventListener(event,syncMusicPlayer);
    }
    el.addEventListener('play',()=>claim(slot));
    if(slot==='clip')for(const event of ['pause','ended','emptied'])el.addEventListener(event,()=>duck('clip',false));
    const player=kept||node('media-player');
    player.toggleAttribute('subtitles',kind==='video'&&libraryOf(object)==='movies');
    const sky=kind==='video'&&libraryOf(object)==='movies'&&films.about(object)?.backdrop;
    if(sky)el.poster=films.picture(sky,'w1280').src;
    player.append(el);made=player;if(!kept)content.append(player);
  }
  present(object,made,focused);
}
/** Shows a player at the front: a new one, or one brought back as it was. */
function present(object,player,focused){
  const content=$('media-content'),el=player.querySelector('audio,video'),kind=el.localName;
  const isMusic=libraryOf(object)==='music';
  viewer.hidden=false;viewerTitle.textContent=isMusic?about(object).title:films.label(object)||name(object);
  viewerByline.textContent=isMusic?byline(object):'';viewerByline.hidden=!viewerByline.textContent;
  artwork(record,object);nowPlaying(object);
  $('media-playback-error').hidden=true;
  $('media-viewer').dataset.kind=kind;markCurrent();
  if(isMusic){void readTastes();showRatings();}
  arrangePlayer(kind,player);if(player.parentElement!==content)content.append(player);
  if(kind==='video'&&libraryOf(object)==='movies'){void subtitles.show(el,object);void sounds.show(el,object);}else{subtitles.hide();sounds.hide();}
  $('media-download').href=saving(object);
  $('media-share').onclick=()=>shareItem(object);
  $('media-delete').hidden=!erasable(object);
  $('media-identify').hidden=!state.manage||!films.clip(object);
  const trackButton=$('media-track');
  if(trackButton){
    // Shown on every track; only the server's owner and admins can change it (disabled, not hidden).
    trackButton.hidden=libraryOf(object)!=='music';trackButton.disabled=!state.manage;
    trackButton.title=state.manage?'':'Only the owner or an admin can change track details.';
  }
  // Nothing comes before or after a film.
  const film=libraryOf(object)==='movies',alone=film&&!films.place(object);
  $('media-previous').hidden=$('media-next').hidden=alone;
  if(film)for(const [button,label] of [[previous,'Last Episode'],[next,'Next Episode']]){button.title=label;button.setAttribute('aria-label',label);}
  for(const [action,delta] of [['previoustrack',-1],['nexttrack',1]]){try{navigator.mediaSession?.setActionHandler(action,alone?null:()=>step(delta));}catch{/* not offered here */}}
  // A mix does not end: another follows it.
  $('media-previous').disabled=at<=0;$('media-next').disabled=at<0||!mixed&&at>=state.queue.length-1;
  if(!(musicShell&&keepsPlaying(object))||musicIsExpanded())history.replaceState(null,'',fragment(libraryOf(object),object.key));
  syncMusicPlayer();
  if(kind==='video')content.querySelector('media-player').focus({preventScroll:true});
  else if(focused===previous||focused===next)(focused.disabled?viewerClose:focused).focus({preventScroll:true});
}
/** What the system's media controls show: the title, the artist and the poster, not the page's name. */
function nowPlaying(object){
  const session=navigator.mediaSession;
  if(!session||typeof MediaMetadata!=='function')return;
  if(!object||images.test(name(object))){session.metadata=null;return;}
  const about=described(object);
  session.metadata=new MediaMetadata({title:about.title,artist:about.artist,album:about.album,
    artwork:about.art?[{src:new URL(about.art,location.href).href,sizes:about.size,type:'image/jpeg'}]:[]});
}
/** A track or film as a media player names it; e-app's window passes this to the system's controls. */
function described(object){
  const music=libraryOf(object)==='music',full=title(object),one=music?about(object):null;
  const poster=music?null:films.about(object)?.poster,cover=music?identified[object.key]?.albumId:null;
  return {title:music?one.title:full,artist:music?one.artist:'',
    album:music?one.album||'Music':films.about(object)?.title||'',
    art:cover?'/api/media/covers/500/'+cover:poster?'/api/media/art/w342/'+poster:null,size:cover?'500x500':'342x513'};
}
if(navigator.mediaSession){
  // A locked screen can also move through the song, not only start and stop it (defect 4 of the
  // review: the system's controls had no position and no seek at all).
  const media=navigator.mediaSession,each=[
    ['play',()=>void soundElement()?.play().catch(()=>{})],['pause',()=>soundElement()?.pause()],
    ['previoustrack',()=>step(-1)],['nexttrack',()=>step(1)],
    ['seekto',details=>{if(details&&Number.isFinite(details.seekTime))seekTo(soundElement(),details.seekTime,Boolean(details.fastSeek));}],
    ['seekbackward',details=>seekBy(-((details&&details.seekOffset)||10))],
    ['seekforward',details=>seekBy((details&&details.seekOffset)||10)]];
  for(const [action,handler] of each){try{media.setActionHandler(action,handler);}catch{/* not offered here */}}
}
function step(delta){
  if(!state.current||at<0)return;
  let i=at+delta,queue=state.queue;
  if(libraryOf(state.current)==='music'&&!mixed){
    // Going down the list passes over what is disliked. Choosing it by hand still plays it.
    const there=i;
    while(queue[i]&&tastes.get(queue[i].key)?.rating==='dislike')i+=delta;
    if(!queue[i])i=there;
  }
  if(mixed&&i>=queue.length){queue=makeMix(mixed,state.current);i=0;}
  if(i>=0&&i<queue.length){open(queue[i],queue,i,mixed);(state.current&&(libraryOf(state.current)==='music'||films.place(state.current)))&&$('media-content').querySelector('audio,video')?.play().catch(()=>{});}
}
/** TAKE IT HERE (Owen, 2026-12-23). Each of a person's devices says what music and film it has
    (api/media_now_playing.py); on Music and on TV & Movies a button beside search lists the others
    playing that, and choosing one stops it there and goes on here from the same moment. */
const thisDevice=(()=>{
  const key='easter.media.device';
  try{let id=localStorage.getItem(key);if(!id){id=crypto.randomUUID();localStorage.setItem(key,id);}return id;}
  catch{return crypto.randomUUID();}
})();
/** What this device is called, and what kind it is (which picture the list shows). The app around
    the page names it (e-app: the computer's hostname; Android: the phone's own name); a plain
    browser can only say what kind of device it is. */
const deviceKind=(()=>{const ua=navigator.userAgent;
  return /iPad/.test(ua)||/Android/.test(ua)&&!/Mobile/.test(ua)?'tablet':/iPhone|Mobi|Android/.test(ua)?'phone':'computer';})();
let deviceLabel=null,deviceType=deviceKind;
function deviceName(){
  if(deviceLabel)return deviceLabel;
  const ua=navigator.userAgent;
  if(/iPad/.test(ua))return 'iPad';
  if(/iPhone/.test(ua))return 'iPhone';
  const os=/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Mac OS X/.test(ua)?'Mac':/CrOS/.test(ua)?'Chromebook':/Linux/.test(ua)?'Linux':'';
  return (os?os+' ':'')+deviceKind;
}
if(musicShell){
  window.addEventListener('message',event=>{
    const data=event.data;
    if(event.source!==parent||event.origin!==shellOrigin||data?.type!=='shell:device'
        ||data.navigationId!==shellParams.get('nav')||data.token!==shellParams.get('tok'))return;
    if(typeof data.name==='string'&&data.name.trim())deviceLabel=data.name.trim().slice(0,80);
    if(['phone','tablet','computer'].includes(data.deviceType))deviceType=data.deviceType;
  });
  parent.postMessage({type:'shell:device-ask',navigationId:shellParams.get('nav'),token:shellParams.get('tok')},shellOrigin==='null'?'*':shellOrigin);
}
const given={music:null,film:null},reported={music:false,film:false};
function sessionFor(slot){
  if(state.current&&slotOf(state.current)===slot)return {object:state.current,queue:state.queue,at,mixed,el:playing()};
  const waiting=parked.get(slot);
  return waiting?{object:waiting.object,queue:waiting.queue,at:waiting.at,mixed:waiting.mixed,el:waiting.player.querySelector('audio,video')}:null;
}
function reportOf(slot,one,extra={}){
  let queue=[],place=0;
  if(slot==='music'){
    const from=Math.max(0,one.at-50);queue=one.queue.slice(from,from+400).map(o=>o.key);place=Math.max(0,one.at-from);
  }
  return {device:thisDevice,name:deviceName(),type:deviceType,kind:slot,key:one.object.key,position:Math.max(0,one.el.currentTime||0),
    duration:Number.isFinite(one.el.duration)?one.el.duration:null,
    paused:one.el.paused||one.el.ended,queue,at:place,mixed:Boolean(one.mixed),...extra};
}
async function reportPlaying(){
  for(const slot of ['music','film']){
    const one=sessionFor(slot);
    if(one?.el&&!one.el.paused)given[slot]=null;  // played here again: it is this device's once more
    if(!one?.el||given[slot]===one.object.key){
      if(reported[slot]){reported[slot]=false;void api('/now-playing',{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({device:thisDevice,kind:slot,clear:true})}).catch(()=>{});}
      continue;
    }
    try{
      const answer=await api('/now-playing',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(reportOf(slot,one))});
      reported[slot]=true;
      if(answer.stolen){
        // Taken by another device: stop here, and say exactly where, which is where it goes on.
        // "paused" says whether it was playing when taken, so the other device carries on the same way.
        const wasPaused=one.el.paused||one.el.ended;
        one.el.pause();given[slot]=one.object.key;reported[slot]=false;
        await api('/now-playing',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(reportOf(slot,one,{paused:wasPaused,final:true}))}).catch(()=>{});
      }
    }catch{/* the next report tries again */}
  }
}
(function reportLoop(){
  const busy=['music','film'].some(slot=>{const one=sessionFor(slot);return one?.el&&!one.el.paused;});
  void reportPlaying().finally(()=>setTimeout(reportLoop,busy?1000:2000));
})();
const devicesWrap=$('media-devices-wrap'),devicesButton=$('media-devices'),devicesList=$('media-devices-list');
let devicesOffered=[];
function devicesKind(){return state.panel?null:state.library==='music'?'music':state.library==='movies'?'film':null;}
function objectFor(key){
  return state.objects.find(o=>o.key===key)||{key,path:key.replace(/^instances\/[^/]+\/media\//,''),name:key.split('/').pop(),size:0};
}
function clock(seconds){seconds=Math.floor(seconds);const m=Math.floor(seconds/60),h=Math.floor(m/60);
  return (h?h+':'+String(m%60).padStart(2,'0'):m)+':'+String(seconds%60).padStart(2,'0');}
const DEVICE_ICONS={
  phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  tablet:'<rect x="4" y="2.5" width="16" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  computer:'<rect x="2.5" y="4" width="19" height="12.5" rx="1.8"/><path d="M8 20.5h8M12 16.5v4"/>'};
function deviceIcon(type){
  const box=node('span');box.className='media-device-icon';box.setAttribute('aria-hidden','true');
  box.innerHTML='<svg viewBox="0 0 24 24">'+(DEVICE_ICONS[type]||DEVICE_ICONS.computer)+'</svg>';
  return box;
}
/** The button is always there on Music and TV & Movies; with nothing to take it is greyed and off. */
function paintDevices(){
  if(!devicesWrap)return;
  const kind=devicesKind(),offered=devicesOffered.filter(one=>one.kind===kind);
  devicesWrap.hidden=!kind;
  const none=!offered.length;
  devicesButton.disabled=none;devicesWrap.toggleAttribute('data-none',none);
  const label=none?(kind==='film'?'None of your other devices is playing a film':'None of your other devices is playing music')
    :'Play here from another device';
  devicesButton.setAttribute('aria-label',label);devicesButton.title=label;
  if(none){showDevices(false);return;}
  devicesList.replaceChildren(...offered.map(one=>{
    const object=objectFor(one.key),shown=described(object),music=one.kind==='music';
    const what=music?about(object).title:films.label(object)||title(object);
    const row=action('',()=>void takeHere(one));row.setAttribute('role','menuitem');row.className='media-device';
    // Which device: its picture, its name, what kind it is.
    const who=node('span');who.className='media-device-who';
    const names=node('span');names.className='media-device-names';
    names.append(node('strong',one.name||'Another device'),node('small',{phone:'Phone',tablet:'Tablet',computer:'Computer'}[one.type]||'Device'));
    who.append(deviceIcon(one.type),names);
    // What it plays, larger: cover or poster, the title, who or what it is, and how far in.
    const media=node('span');media.className='media-device-media'+(music?' is-music':' is-film');
    const art=node('span');art.className='media-device-art';art.append(node('span',music?'♪':'▶'));
    if(shown.art){const picture=new Image();picture.alt='';picture.decoding='async';picture.onerror=()=>picture.remove();picture.src=shown.art;art.append(picture);}
    const words=node('span');words.className='media-device-words';
    const detail=music?[shown.artist,shown.album&&shown.album!=='Music'?shown.album:''].filter(Boolean).join(' · ')
      :(film=>[film?.released?.slice(0,4),Array.isArray(film?.genres)?film.genres.slice(0,2).join(', '):''].filter(Boolean).join(' · '))(films.about(object));
    const state=node('span');state.className='media-device-state';
    state.append(node('span',one.paused?'Paused':'Playing'),node('span',clock(one.position)+(one.duration?' / '+clock(one.duration):'')));
    words.append(node('strong',what));if(detail)words.append(node('span',detail));words.append(state);
    if(one.duration){const bar=node('span');bar.className='media-device-bar';
      const fill=node('span');fill.style.width=Math.min(100,one.position/one.duration*100).toFixed(1)+'%';bar.append(fill);words.append(bar);}
    media.append(art,words);
    row.append(who,media);
    row.setAttribute('aria-label','Play '+what+' here from '+(one.name||'another device')+(one.paused?', paused at ':', at ')+clock(one.position));
    return row;
  }));
}
function showDevices(on){
  if(!devicesList)return;
  devicesList.hidden=!on;devicesButton.setAttribute('aria-expanded',String(on));
  if(on)devicesList.querySelector('button')?.focus();
}
devicesButton?.addEventListener('click',()=>{showDevices(devicesList.hidden);if(!devicesList.hidden)void askDevices();});
document.addEventListener('pointerdown',event=>{if(devicesList&&!devicesList.hidden&&!devicesWrap.contains(event.target))showDevices(false);});
devicesList?.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();showDevices(false);devicesButton.focus();}});
async function askDevices(){
  const kind=devicesKind();
  if(!kind||document.hidden){devicesOffered=[];paintDevices();return;}
  try{devicesOffered=(await api('/now-playing?'+new URLSearchParams({device:thisDevice,kind}))).playing||[];}
  catch{devicesOffered=[];}
  paintDevices();
}
(function devicesLoop(){void askDevices().finally(()=>setTimeout(devicesLoop,5000));})();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void askDevices();});
/** Go on with what was playing elsewhere: the same file, what follows it, and the place in it. */
function takeUp(got){
  const object=objectFor(got.key);
  if(got.kind==='music'){
    const pool=state.objects.filter(o=>libraryOf(o)==='music');
    let queue=(got.queue||[]).map(objectFor),place=queue.findIndex(o=>o.key===got.key);
    if(place<0){queue=[object];place=0;}
    open(queue[place],queue,place,got.mixed?pool:null);
  }else open(object,[object]);
  const el=playing();
  const go=()=>{el.currentTime=got.position||0;if(!got.paused)void el.play().catch(()=>{});};
  if(el.readyState>=1)go();else{el.addEventListener('loadedmetadata',go,{once:true});el.preload='auto';el.load();}
}
/** The same from an e-server's window. Its library may have come here only just now, and a mix is drawn from the list. */
async function handed(got){
  if(!state.objects.some(one=>one.key===got.key))await load();
  takeUp(got);
}
async function takeHere(one){
  showDevices(false);devicesButton.disabled=true;
  try{
    const got=await api('/now-playing/take',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({device:thisDevice,source:one.device,kind:one.kind})});
    takeUp(got);
    given[got.kind]=null;
    void reportPlaying();
  }catch(e){error(e);}
  finally{devicesButton.disabled=false;devicesOffered=devicesOffered.filter(o=>o.device!==one.device||o.kind!==one.kind);paintDevices();}
}
function select(key){
  closeFilm();
  state.panel=null;for(const one of Object.values(panels))one.hide();
  for(const link of panelLinks)link.removeAttribute('aria-current');
  if(key!==state.library){
    musicPage=0;
    state.query=$('media-search').value='';galleryFilter='All';
    leavePlayer();
  }
  state.library=libraries.some(link=>link.dataset.library===key)?key:libraries[0].dataset.library;
  for(const link of libraries){if(link.dataset.library===state.library)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  const active=libraries.find(link=>link.dataset.library===state.library);
  $('media-search').placeholder=state.library==='movies'?'Search titles and people':'Search by name';
  $('library-title').textContent=active.textContent;$('media-input').accept=active.dataset.accept;
  document.querySelector('[data-workspace-nav]').dataset.workspaceTitle=active.textContent;
  if(state.library==='music'){void readPicks();void readTracks();}
  if(['movies','music'].includes(state.library)&&state.cursor)void load(false);
  document.dispatchEvent(new Event('easter:workspace-title'));render();syncMusicPlayer();
  paintDevices();void askDevices();
}
async function locationChanged(){
  const p=new URLSearchParams(location.hash.slice(1));
  const target=p.get('library')||location.hash.slice(1);
  if(panelAt(target)){selectPanel(panelAt(target));return;}
  select(target);await freshen();
  const idea=p.get('suggest');
  if(idea){if(/^(film|show)\/\d+$/.test(idea))showFilm({suggest:idea});return;}
  const show=Number(p.get('show'));
  if(show){await films.ready();if(films.has(show))showFilm({show,season:Number(p.get('season'))});return;}
  const key=p.get('item');if(!key)return;
  while(!state.objects.some(o=>o.key===key)&&state.cursor&&!state.loading){const old=state.cursor;await load(false);if(old===state.cursor)break;}
  const object=state.objects.find(o=>o.key===key);
  // The player writes its own item into the address when it opens (open(), api/media_assets/
  // media.mjs:1246). This first read of the address runs after the library has been read, and a
  // press of Play all may have started a mix by then: re-opening the same item here would throw
  // that queue away and play the plain list instead.
  if(!object){error(Error('That item is unavailable in this instance.'));return;}
  if(state.current?.key===key&&watching())return;  // already playing it, with the queue it was given
  select(libraryOf(object));await Promise.all([films.ready(),choices.ready()]);if(libraryOf(object)!==state.library)select(libraryOf(object));if(libraryOf(object)==='movies'&&films.about(object))showFilm(object);else if(images.test(name(object)))showImage(object);else open(object);
}
for(const link of libraries)link.onclick=e=>{e.preventDefault();select(link.dataset.library);history.replaceState(null,'',fragment(state.library));void freshen();};
for(const link of panelLinks)link.onclick=e=>{
  e.preventDefault();selectPanel(link.dataset.panel);history.replaceState(null,'','#'+link.dataset.panel);
};
// File Storage hands over the files chosen there for Media.
window.addEventListener('message',event=>{
  const data=event.data;
  if(event.origin!==location.origin||!event.source)return;
  if(data?.type==='media:uploads-offer')event.source.postMessage({type:'media:uploads-ready',id:data.id},location.origin);
  else if(data?.type==='media:uploads'&&Array.isArray(data.files)){
    panelLinks.find(link=>link.dataset.panel==='downloads').click();
    uploads.add(data.files.filter(file=>file instanceof File),null,true);
  }
});
document.addEventListener('keydown',event=>{
  // The picture viewer answers its own keys; the player under it hears none of them.
  if(imageViewer.open||!watching()||$('media-delete-dialog').open||event.target.matches('input'))return;
  if(event.key==='Escape'){
    if(infoOpen())return;
    if(options.open){options.open=false;optionButton.focus();return;}
    if(viewer.contains(document.fullscreenElement))return;  // it leaves full screen first
    close();
  }
  if($('media-viewer').dataset.kind==='img'){
    if(event.key==='ArrowLeft')step(-1);
    if(event.key==='ArrowRight')step(1);
  }
});
$('media-search').oninput=e=>{state.query=e.target.value;musicPage=0;render();};
// What a library has to explain stands under its button. A mouse only has to rest there; a press keeps it open.
const infoOpen=()=>Boolean(document.querySelector('.media-info-text:popover-open'));
function explain(button,text){
  let timer=null,held=false;
  const open=()=>text.matches(':popover-open');
  const place=()=>{
    const box=button.getBoundingClientRect();
    text.style.top=Math.max(12,Math.min(box.bottom+8,innerHeight-12-text.offsetHeight))+'px';
    text.style.left=Math.max(12,Math.min(box.right,innerWidth-12)-text.offsetWidth)+'px';
  };
  const show=()=>{if(!open())text.showPopover();place();};
  text.addEventListener('toggle',event=>{if(event.newState==='open')place();else held=false;});
  button.onclick=event=>{event.preventDefault();if(open()&&held)text.hidePopover();else{held=true;show();}};
  for(const one of [button,text]){
    one.addEventListener('pointerenter',event=>{if(event.pointerType!=='mouse')return;clearTimeout(timer);timer=setTimeout(show,150);});
    one.addEventListener('pointerleave',event=>{if(event.pointerType!=='mouse')return;clearTimeout(timer);
      timer=setTimeout(()=>{if(open()&&!held)text.hidePopover();},200);});
  }
  window.addEventListener('resize',()=>{if(open())place();});
}
for(const id of ['music-info','titles-info'])explain($(id),$(id+'-text'));
$('media-refresh').onclick=()=>{void load(true,true);void usage();};
$('media-more').onclick=()=>void load(false);
$('media-upload').onclick=()=>$('media-input').click();
$('media-close').onclick=close;
$('media-previous').onclick=()=>step(-1);$('media-next').onclick=()=>{playing()?.skipped?.();step(1);};
/** TRACK DETAILS (api/media_tracks.py): one of the matches found by sound, or a person's own words.
    A match that did not fit the file's own name waits here for a person to confirm it. */
function showTrack(object){
  const dialog=$('track-dialog');if(!dialog||!state.manage)return;
  const known=identified[object.key],matches=trackChoices[object.key]||[],list=$('track-match-list');
  const message=$('track-message'),save=$('track-save'),form=$('track-form');
  $('track-file').textContent=name(object);message.textContent='';
  const note=$('track-note');
  note.hidden=!(trackDoubts.has(object.key)||trackUnknown.has(object.key));
  note.textContent=trackDoubts.has(object.key)
    ?'The match found by its sound does not fit this file\'s name, so it has not been used. Choose it if it is right, or enter the details.'
    :'Nothing was found for this track by its sound. Enter its details and it is labelled and sorted into its artist\'s folder.';
  const send=async(body,busy)=>{
    for(const control of dialog.querySelectorAll('button,input'))control.disabled=true;
    message.textContent=busy;
    try{
      const data=await api('/tracks',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:object.key,...body})});
      identified=data.tracks||{};trackChoices=data.choices||{};trackDoubts=new Set(data.doubtful||[]);trackUnknown=new Set(data.unknown||[]);
      dialog.close();render();
      // Sorting moves the file to its folder: the library is read again once that is done.
      setTimeout(()=>{void load(true,true).catch(()=>{});void readTracks();},4000);
    }catch(error){message.textContent=error.message;}
    finally{for(const control of dialog.querySelectorAll('button,input'))control.disabled=false;}
  };
  list.replaceChildren();
  for(const match of matches){
    const albums=match.albums?.length?match.albums:[{id:null,title:'',year:null}];
    for(const album of albums.slice(0,4)){
      const row=node('li'),pick=node('button'),words=node('span'),facts=node('small');
      pick.type='button';words.textContent=(match.artist?match.artist+' - ':'')+match.title;
      facts.textContent=album.title?album.title+(album.year?' ('+album.year+')':'')+(album.secondary?.length?' · '+album.secondary.join(', '):''):'Not on an album';
      const current=known&&!trackDoubts.has(object.key)&&known.title===match.title&&(known.albumId||null)===(album.id||null);
      if(current)pick.setAttribute('aria-current','true');
      pick.append(words,facts);pick.onclick=()=>send({recording:match.recording,album:album.id},'Saving…');
      row.append(pick);list.append(row);
    }
  }
  $('track-matches').hidden=!list.children.length;
  $('track-name').value=known?.title||'';$('track-artist').value=known?.artist||'';
  $('track-album').value=known?.album||'';$('track-year').value=known?.year||'';
  form.onsubmit=event=>{
    event.preventDefault();
    const year=$('track-year').value.trim();
    void send({title:$('track-name').value.trim(),artist:$('track-artist').value.trim(),
      album_title:$('track-album').value.trim()||null,year:year?Number(year):null},'Saving…');
  };
  $('track-cancel').onclick=()=>dialog.close();save.disabled=false;
  dialog.showModal();
}
if($('media-track'))$('media-track').onclick=()=>{const object=state.current;if(object)showTrack(object);};
$('media-identify').onclick=()=>{const object=state.current;if(!object)return;close();films.ask(object);};
exitPlayer.onclick=()=>{options.open=false;if(state.current)quitSession({front:true,object:state.current});};
$('media-delete').onclick=()=>{if(state.current)void eraseFile(state.current);};
async function eraseFile(object){
  if(!erasable(object))return;
  const dialog=$('media-delete-dialog');$('media-delete-message').textContent=name(object);dialog.returnValue='';
  const answer=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true}));
  dialog.showModal();if(await answer!=='delete')return;
  try{await api('',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:object.key})});if(imageViewer.open)imageViewer.close();else{closeFilm();close();}
    for(const [slot,waiting] of parked)if(waiting.object.key===object.key){waiting.player.querySelector('audio,video')?.pause();waiting.player.remove();parked.delete(slot);}
    syncMusicPlayer();await load();void usage();}catch(e){if(imageViewer.open)imageViewer.close();error(e);}
}
$('media-input').onchange=event=>{
  const files=[...event.target.files],library=state.library;event.target.value='';if(!files.length)return;
  selectPanel('downloads');history.replaceState(null,'','#downloads');uploads.add(files,library);
};
document.addEventListener('fullscreenchange',()=>{
  if(!document.fullscreenElement&&app.classList.contains('expanded')){
    app.classList.remove('expanded');render();
  }
});
window.addEventListener('hashchange',()=>void locationChanged());
// e-app's own Media holds several servers' libraries: another one has just been read.
document.addEventListener('easter:library',()=>{
  if(!state.known)return;
  tastesReady=picksReady=false;void glance();void films.refresh();void readTracks();void readPicks();void loadWatching();
});
document.addEventListener('easter:shown',()=>{void glance();void films.convert();void downloads.refresh();void uploads.refresh();});
document.addEventListener('easter:workspace-view',syncMusicPlayer);
document.addEventListener('visibilitychange',()=>{if(!away()){void films.convert();void downloads.refresh();void uploads.refresh();}});
const capable=api('/capabilities').then(caps=>{state.manage=Boolean(caps.manage);state.upload=Boolean(caps.upload);$('media-upload').hidden=!state.upload;uploads.allow(state.upload);},error);
const initialAddress=location.hash.slice(1);
const initialLibrary=new URLSearchParams(initialAddress).get('library')||initialAddress;
if(panelAt(initialLibrary))selectPanel(panelAt(initialLibrary));else select(initialLibrary);
await Promise.all([capable,load()]);
await locationChanged();void usage();void ready();
