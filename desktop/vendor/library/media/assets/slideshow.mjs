/**
 * TV & Movies > Featured: a few titles in turn, the newest first, then others from the library, with
 * ideas from outside it in between.
 *
 * The bar that fills is the clock: when its animation ends, the next title comes. Whatever pauses
 * that animation (the pause button, a pointer or the keyboard on the slide, a video playing)
 * therefore pauses the show. With reduced motion nothing moves by itself.
 */
const MOST=6,NEWEST=3,IDEAS=3;

export function createSlideshow({root,node,picture,slide}){
  // One order for this visit, so the page does not reshuffle while somebody looks at it.
  const luck=new Map(),drawn=key=>{if(!luck.has(key))luck.set(key,Math.random());return luck.get(key);};
  let items=[],at=0,shape='',held=false,stage=null,copy=null,nav=null,from=null;

  function choose(all,ideas){
    const fresh=all.slice(0,NEWEST),rest=all.slice(NEWEST).sort((a,b)=>drawn(a.id)-drawn(b.id));
    const own=[...fresh,...rest].slice(0,ideas.length?MOST-1:MOST);
    // One that is new when there is one, then whichever this visit draws.
    const pool=[...ideas].sort((a,b)=>drawn(a.id)-drawn(b.id)),first=pool.find(item=>item.isNew);
    const extra=(first?[first,...pool.filter(item=>item!==first)]:pool).slice(0,IDEAS);
    return own.flatMap((item,index)=>extra[index]?[item,extra[index]]:[item]).concat(extra.slice(own.length));
  }
  function go(next,moved=true){
    at=(next+items.length)%items.length;
    const item=items[at],old=stage.querySelector('img:not(.leaving)'),image=picture(item.film.backdrop,'w1280');
    image.loading='eager';
    const arrive=()=>{image.classList.add('here');if(old){old.classList.add('leaving');setTimeout(()=>old.remove(),1200);}};
    for(const one of stage.querySelectorAll('img.leaving'))one.remove();
    stage.append(image);
    if(image.complete)requestAnimationFrame(arrive);else{image.onload=arrive;image.addEventListener('error',()=>old?.remove());}
    copy.replaceChildren(...slide(item));copy.classList.toggle('moved',moved);
    if(moved){copy.style.animation='none';void copy.offsetWidth;copy.style.animation='';}
    [...nav.querySelectorAll('.slide-mark')].forEach((mark,index)=>{
      if(index===at)mark.setAttribute('aria-current','true');else mark.removeAttribute('aria-current');
      mark.replaceChildren(node('span'));
    });
    // The next picture is fetched now, so it is there when its turn comes.
    if(items.length>1)new Image().src=picture(items[(at+1)%items.length].film.backdrop,'w1280').src;
  }
  function hold(on){
    held=on;root.classList.toggle('held',on);
    const button=nav.querySelector('.slide-hold');
    button.textContent=on?'▶':'❚❚';button.setAttribute('aria-label',on?'Play the slideshow':'Pause the slideshow');button.title=button.getAttribute('aria-label');
  }
  function build(){
    stage=node('div');stage.className='slide-stage';
    copy=node('div');copy.className='slide-copy';
    nav=node('div');nav.className='slide-nav';nav.setAttribute('role','group');nav.setAttribute('aria-label','Featured titles');
    root.replaceChildren(stage,copy,nav);
    root.setAttribute('role','region');root.setAttribute('aria-roledescription','carousel');root.setAttribute('aria-label','Featured');
    if(items.length<2)return;
    const pause=node('button');pause.type='button';pause.className='slide-hold';pause.onclick=()=>hold(!held);nav.append(pause);
    items.forEach((item,index)=>{
      const mark=node('button');mark.type='button';mark.className='slide-mark';mark.title=item.film.title;
      mark.setAttribute('aria-label','Show '+item.film.title);mark.onclick=()=>go(index);
      mark.addEventListener('animationend',()=>{if(index===at)go(at+1);});nav.append(mark);
    });
    hold(held);
  }
  root.addEventListener('touchstart',event=>{from=event.touches[0];},{passive:true});
  root.addEventListener('touchend',event=>{
    if(!from||!stage||items.length<2)return;
    const to=event.changedTouches[0],across=to.clientX-from.clientX;
    if(Math.abs(across)>50&&Math.abs(across)>2*Math.abs(to.clientY-from.clientY))go(at+(across<0?1:-1));
    from=null;
  });
  return {
    /** Draw these titles; the same ones again leave the show as it stands. */
    show(all,ideas=[]){
      const chosen=choose(all,ideas),now=JSON.stringify(chosen.map(item=>[item.id,item.film.title,item.film.backdrop]));
      const current=items[at]?.id;items=chosen;
      if(now===shape&&stage?.isConnected){copy.replaceChildren(...slide(items[at]));return;}
      shape=now;build();go(Math.max(0,items.findIndex(item=>item.id===current)),false);
    },
    stop(){
      if(!stage)return;
      stage=null;shape='';root.classList.remove('held');
      for(const name of ['role','aria-roledescription','aria-label'])root.removeAttribute(name);
    },
  };
}
