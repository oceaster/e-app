/**
 * The order "Play all" plays in. Everything gets played, but not by pure chance: what this person
 * loves comes early and comes back, what has been on a lot without being asked for waits, and what
 * they dislike stays out, apart from a rare second chance.
 *
 * Every track gets a weight and the order is a weighted draw, so two mixes are never alike.
 */
const HOUR=3600000,DAY=24*HOUR;
const LIKING={love:3.2,like:1.8};
/** How many more plays than an ordinary track one may have before it needs a rest. */
const EARNED={love:2.5,like:1.5};
/** Hours until a track just heard is mostly welcome again. */
const REST={love:8,like:16,none:30};
const SECOND_CHANCE=.05,SECOND_CHANCE_AFTER=30*DAY;
const RETURN={love:1,like:.3},RETURN_GAP=25,SAME_ARTIST_GAP=3;

/** Plays nobody asked for. They fade: after a month each tires half as much. */
const tired=({taste,picks=0},now)=>Math.max(0,(taste?.plays||0)-picks)*.5**(Math.max(0,now-(taste?.playedAt||0))/(30*DAY));

export function weight({taste,picks=0,added=0,usual=0,now}){
  const rating=taste?.rating,plays=taste?.plays||0,skips=taste?.skips||0;
  const wanted=1+.4*Math.log2(1+picks);
  let value=(LIKING[rating]||1)*wanted;
  // On a lot, but not because anybody chose it: cool down. The plays it was picked for do not count.
  const over=tired({taste,picks},now)/(Math.max(3,usual)*(EARNED[rating]||1));
  if(over>1)value*=Math.max(.1,over**-1.5);
  if(plays)value*=Math.max(.03,1-Math.exp(-Math.max(0,now-taste.playedAt)/HOUR/(REST[rating]||REST.none)));
  else value*=now-added<14*DAY?1.5:1.2;
  if(skips&&rating!=='love')value*=(plays+3)/(plays+3+2*skips);
  return value;
}

/** @param about - for a track: `{taste, picks, added, artist}`. */
export function mix(tracks,about,{now=Date.now(),random=Math.random,after=null}={}){
  const known=new Map(tracks.map(track=>[track,about(track)]));
  const rating=track=>known.get(track).taste?.rating;
  const wanted=tracks.filter(track=>rating(track)!=='dislike');
  // Somebody who dislikes everything here and still presses play hears it.
  const pool=wanted.length?wanted:tracks;
  const usual=pool.reduce((sum,track)=>sum+tired(known.get(track),now),0)/Math.max(1,pool.length);
  const drawn=pool.map(track=>({track,at:-Math.log(1-random())/weight({...known.get(track),usual,now})}))
    .sort((a,b)=>a.at-b.at).map(one=>one.track);
  const artist=track=>known.get(track).artist;
  const near=(list,at,track)=>Boolean(artist(track))&&list.slice(Math.max(0,at-SAME_ARTIST_GAP),at+SAME_ARTIST_GAP).some(one=>artist(one)===artist(track));
  // Take the next one drawn, unless its artist was only just on and another is close behind.
  const order=[];
  while(drawn.length){
    const ahead=drawn.slice(0,12);
    let at=ahead.findIndex(track=>!near(order,order.length,track)&&!(order.length===0&&track===after));
    if(at<0)at=0;
    order.push(drawn.splice(at,1)[0]);
  }
  if(!wanted.length)return order;
  const put=(track,from)=>{
    for(let tries=0;tries<6;tries++){
      const at=from+Math.floor(random()*(order.length-from+1));
      if(!near(order,at,track)){order.splice(at,0,track);return;}
    }
  };
  // In a long mix a favourite heard early comes round once more.
  for(const track of [...order]){
    const first=order.indexOf(track);
    if(first+RETURN_GAP<=order.length&&random()<(RETURN[rating(track)]||0))put(track,first+RETURN_GAP);
  }
  // One disliked track, seldom, never near the start, and not again for a month.
  const forgiven=tracks.filter(track=>{const {taste}=known.get(track);
    return taste?.rating==='dislike'&&now-Math.max(taste.ratedAt||0,taste.playedAt||0)>SECOND_CHANCE_AFTER;});
  if(forgiven.length&&order.length>=10&&random()<SECOND_CHANCE)put(forgiven[Math.floor(random()*forgiven.length)],10);
  return order;
}
