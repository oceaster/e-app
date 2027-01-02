// YOUR SERVERS AS CARDS TO SWIPE THROUGH (Owen, 2026-12-31): the apps' own; the website keeps its grid.
// A phone has one card with its neighbours showing at the edges, and three servers are shown that way at every width:
// one in the middle, the others faint beside it (Owen, 2027-01-02). From the fourth server on a wide window has a row of
// three, and the next one each way fades into the background. The list goes round.
// Every card sits in the same grid cell and is only moved, so the row is as high as its highest card, or with
// `fill`, as in the apps, as high as the window leaves room for (Owen, 2027-01-01).
const CARD=300,GAP=20;
const wrap=(value,n)=>((value%n)+n)%n;
export function createCarousel({list,bar,said,fill=false}){
 const still=matchMedia('(prefers-reduced-motion: reduce)');
 let cards=[],twins=[],ids=[],at=0,to=0,speed=0,frame=0,last=0,wide=false,step=CARD+GAP,held=null,pressed=0,told='';
 let chosen='';try{chosen=localStorage.getItem('e-server-centre')||'';}catch{/* Only for this visit. */}
 const [before,dots,after]=bar.children;
 const turns=()=>cards.length>(wide?3:1);
 const here=()=>wrap(Math.round(to),cards.length||1);
 function measure(){
  if(!cards.length)return;
  // The whole width of the page, so that the outer cards fade at its edges.
  const page=list.closest('.account-main')||document.documentElement,room=page.clientWidth;
  if(!room)return;
  const column=list.parentElement.getBoundingClientRect(),left=page.getBoundingClientRect().left+page.clientLeft;
  list.style.width=room+'px';list.style.marginInlineStart=left-column.left+'px';
  // Taken back at the end as well, or the column would grow to hold it.
  list.style.marginInlineEnd=column.right-left-room+'px';
  const was=wide;wide=room>=3*CARD+2*GAP&&cards.length!==3;
  const card=wide?CARD:Math.min(340,Math.round(room*.8));
  step=card+(wide?GAP:12);list.style.setProperty('--card',card+'px');list.dataset.wide=String(wide);
  if(fill)list.style.setProperty('--high',Math.max(0,Math.floor(height(page)))+'px');
  if(was!==wide){pair();seat();}else place();
 }
 /** What the window leaves for a card, between what is above the row and what is below it. */
 function height(page){
  const px=(node,...names)=>{const style=getComputedStyle(node);return names.reduce((sum,name)=>sum+(parseFloat(style[name])||0),0);};
  const top=page===document.documentElement?-window.scrollY:page.getBoundingClientRect().top+page.clientTop-page.scrollTop;
  let left=page.clientHeight-(list.getBoundingClientRect().top-top)-px(list,'paddingTop','paddingBottom');
  for(let next=list.nextElementSibling;next;next=next.nextElementSibling)
   if(next.offsetHeight&&getComputedStyle(next).position!=='absolute')left-=next.offsetHeight+px(next,'marginTop','marginBottom');
  for(let node=list.parentElement;node;node=node.parentElement){left-=px(node,'paddingBottom');if(node===page)break;left-=px(node,'marginBottom','borderBottomWidth');}
  return left;
 }
 /** Two or three about the middle one, or four in a row of five places: each is needed on both sides at once. The second one
  *  is for the eye alone. */
 function pair(){
  for(const twin of twins)twin.remove();
  twins=!(wide?[4]:[2,3]).includes(cards.length)?[]:cards.map(card=>{
   const twin=card.cloneNode(true);twin.classList.add('twin');twin.setAttribute('aria-hidden','true');
   for(const one of [twin,...twin.querySelectorAll('*')])for(const name of ['id','data-instance','data-origin','aria-current'])one.removeAttribute(name);
   return twin;
  });
  list.append(...twins);
 }
 /** Where nothing turns, the row stands still about its middle. */
 function seat(){
  if(!turns()){at=to=(cards.length-1)/2;speed=0;}
  else{const found=ids.indexOf(chosen);at=to=found<0?0:found;speed=0;}
  place();mark();
 }
 function place(){
  const n=cards.length,round=turns();
  for(let i=0;i<n;i++){
   let d=i-at;if(round)d=wrap(d+n/2,n)-n/2;
   set(cards[i],d,round);
   if(twins[i])set(twins[i],d<0?d+n:d-n,round,true);
  }
 }
 function set(card,d,round,twin){
  const far=Math.abs(d),edge=wide?1:0;
  // Whole inside the row, faint beside it, gone past that.
  const seen=!round?1:far<=edge?1:wide?far<=2?1-.68*(far-1):Math.max(0,.32*(1-(far-2)/.45)):Math.max(0,1-.5*far);
  card.style.transform=`translate3d(${(d*step).toFixed(2)}px,0,0) scale(${(1-(round?Math.min(far,2)*.045:0)).toFixed(4)})`;
  card.style.opacity=seen.toFixed(3);card.style.visibility=seen<.01?'hidden':'visible';
  card.style.zIndex=String(10-Math.round(far));
  card.inert=Boolean(twin)||round&&far>edge+.4;
 }
 function mark(){
  const now=here(),round=turns();bar.hidden=!round;
  cards.forEach((card,i)=>{if(round&&i===now)card.setAttribute('aria-current','true');else card.removeAttribute('aria-current');});
  [...dots.children].forEach((dot,i)=>dot.toggleAttribute('data-on',i===now));
  if(dots.dataset.count)dots.textContent=(now+1)+' of '+cards.length;
  if(!round)return;
  if(chosen!==ids[now]){chosen=ids[now];try{localStorage.setItem('e-server-centre',chosen);}catch{/* Only for this visit. */}}
  const words=(cards[now].querySelector('.server-name')?.textContent||'')+', '+(now+1)+' of '+cards.length;
  if(told&&told!==words)said.textContent=words;told=words;
 }
 function run(){cancelAnimationFrame(frame);last=0;frame=requestAnimationFrame(tick);}
 function tick(time){
  const dt=Math.min(.032,last?(time-last)/1000:.016);last=time;
  // A spring that settles without swinging back.
  for(let i=0;i<4;i++){const h=dt/4;speed+=(-190*(at-to)-27*speed)*h;at+=speed*h;}
  if(Math.abs(at-to)<.0008&&Math.abs(speed)<.01){at=to;speed=0;place();return;}
  place();frame=requestAnimationFrame(tick);
 }
 function go(target){if(!turns())return;to=target;mark();if(still.matches){at=to;speed=0;place();}else run();}
 const by=count=>go(Math.round(to)+count);
 before.onclick=()=>by(-1);after.onclick=()=>by(1);
 dots.addEventListener('click',event=>{const i=[...dots.children].indexOf(event.target.closest('i'));if(i>=0)nearest(i);});
 /** The short way round to one of them. */
 function nearest(i){const n=cards.length;let d=wrap(i-Math.round(to),n);if(d>n/2)d-=n;by(d);}

 // ── a finger or the mouse ──
 list.addEventListener('pointerdown',event=>{
  if(!turns()||event.button||!event.isPrimary)return;
  held={id:event.pointerId,x:event.clientX,y:event.clientY,from:at,moving:false,trail:[[event.timeStamp,event.clientX]]};
 });
 list.addEventListener('pointermove',event=>{
  if(!held||event.pointerId!==held.id)return;
  if(!held.moving&&!event.buttons){held=null;return;}
  const dx=event.clientX-held.x,dy=event.clientY-held.y;
  if(!held.moving){
   if(Math.abs(dx)<7)return;
   if(Math.abs(dy)>Math.abs(dx)){held=null;return;}
   held.moving=true;held.x=event.clientX;held.from=at;cancelAnimationFrame(frame);speed=0;list.setPointerCapture(held.id);list.dataset.held='';return;
  }
  held.trail.push([event.timeStamp,event.clientX]);while(held.trail.length>2&&event.timeStamp-held.trail[0][0]>90)held.trail.shift();
  at=held.from-(event.clientX-held.x)/step;place();
  const near=Math.round(at);if(near!==to){to=near;mark();}
 });
 const release=event=>{
  if(!held||event.pointerId!==held.id)return;
  const one=held;held=null;delete list.dataset.held;if(!one.moving)return;
  pressed=event.timeStamp;
  const first=one.trail[0],end=one.trail.at(-1),ms=event.timeStamp-first[0];
  speed=event.type==='pointerup'&&ms>0&&event.timeStamp-end[0]<60?-(end[1]-first[1])/ms*1000/step:0;
  // Where the push would carry it; a flick always passes at least one card, and never more than three.
  const start=Math.round(one.from);let aim=Math.round(at+speed*.1);
  if(aim===start&&Math.abs(speed)>.9)aim=start+Math.sign(speed);
  go(Math.max(start-3,Math.min(start+3,aim)));
 };
 list.addEventListener('pointerup',release);list.addEventListener('pointercancel',release);
 // Letting go over a button does not press it. A press on a faint card brings it to the middle.
 list.addEventListener('click',event=>{
  if(event.timeStamp-pressed<350&&event.isTrusted){event.preventDefault();event.stopPropagation();return;}
  if(event.target!==list||!turns())return;
  const box=list.getBoundingClientRect(),count=Math.round((event.clientX-box.left-box.width/2)/step);if(count)by(Math.sign(count)*Math.min(2,Math.abs(count)));
 },true);
 list.addEventListener('dragstart',event=>event.preventDefault());
 // A trackpad's sideways push: one card each time, however long it runs on.
 let rolled=0,rolling=0;
 list.addEventListener('wheel',event=>{
  const along=event.shiftKey&&!event.deltaX?event.deltaY:event.deltaX;
  if(!turns()||Math.abs(along)<=Math.abs(event.shiftKey?0:event.deltaY))return;
  event.preventDefault();
  if(event.timeStamp-rolling>160)rolled=0;rolling=event.timeStamp;
  if(rolled===Infinity)return;rolled+=along;
  if(Math.abs(rolled)>40){by(Math.sign(rolled));rolled=Infinity;}
 },{passive:false});
 list.addEventListener('keydown',event=>{
  const count={ArrowLeft:-1,ArrowRight:1}[event.key];if(!count||!turns()||event.altKey||event.ctrlKey||event.metaKey)return;
  event.preventDefault();by(count);cards[here()].querySelector('.server-connect:not(:disabled),button:not(:disabled)')?.focus({preventScroll:true});
 });
 list.addEventListener('focusin',event=>{list.scrollLeft=0;const i=cards.findIndex(card=>card.contains(event.target));if(i>=0&&!wide&&i!==here()&&!held)nearest(i);});
 new ResizeObserver(measure).observe(list.parentElement);window.addEventListener('resize',measure);
 return {
  /** The cards, drawn again; the one in the middle stays there. */
  show(nodes){
   const next=nodes.map(node=>node.dataset.instance),same=next.length===ids.length&&next.every((id,i)=>id===ids[i]);
   cards=nodes;ids=next;
   list.classList.toggle('carousel',nodes.length>0);
   twins=[];list.replaceChildren(...nodes);
   if(nodes.length>10){dots.dataset.count='1';dots.replaceChildren();}
   else{delete dots.dataset.count;dots.replaceChildren(...nodes.map(()=>document.createElement('i')));}
   if(!nodes.length){bar.hidden=true;return;}
   measure();pair();
   if(same){place();mark();}else seat();
  },
  /** Bring one server to the middle: the one being opened. */
  centre(id){const i=ids.indexOf(id);if(i>=0&&turns()&&i!==here())nearest(i);},
  rest(){cards=[];twins=[];ids=[];bar.hidden=true;list.classList.remove('carousel');list.removeAttribute('style');},
 };
}
