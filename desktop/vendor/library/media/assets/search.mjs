/** Searching the internet's media libraries from the Media toolbar, through e-cloud.
 *
 *  Every picture and every result comes from this host (/api/media/search, /api/media/search/thumb):
 *  a viewer's own address never reaches Openverse, Wikimedia, the Internet Archive or YouTube.
 *  A site that has no key, or refused, says so in its own words instead of showing an empty group.
 */
export function createSearch({api,node}){
  const $=id=>document.getElementById(id);
  const dialog=$('isearch-dialog'),openButton=$('isearch-open'),form=$('isearch-form');
  const query=$('isearch-query'),kind=$('isearch-kind'),sitesList=$('isearch-sites');
  const note=$('isearch-note'),results=$('isearch-results');
  const NOTHING_YET='Search Openverse, Wikimedia Commons, Internet Archive, YouTube and YouTube Music for images, videos and audio.';

  const text=(tag,words,className)=>{const el=node(tag,words);if(className)el.className=className;return el;};

  /** A state, in words as well as colour, beside the site's name. */
  function stateWords(site){
    if(site.state==='ok')return site.total===1?'1 result':`${site.total} results`;
    if(site.state==='failed')return 'Failed: '+(site.reason||'that site did not answer');
    return 'Not searched: '+(site.reason||'that site is not available');
  }

  function say(message,error=false){
    note.textContent=message||'';
    note.hidden=!message;
    note.dataset.error=error?'true':'false';
  }

  function chips(sites){
    sitesList.replaceChildren();
    for(const site of sites){
      const item=node('li');item.className='isearch-site';item.dataset.state=site.state||'';
      item.append(text('b',site.name||site.key),text('span',stateWords(site)));
      sitesList.append(item);
    }
    sitesList.hidden=!sites.length;
  }

  const seconds=value=>{
    const total=Math.round(Number(value)||0);
    return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
  };

  function card(result,site){
    const item=node('li');item.className='isearch-card';
    const figure=node('div');figure.className='isearch-art';
    const picture=result.preview?'/api/media/search/thumb?'+new URLSearchParams({site:result.site||site.key,id:result.id}):'';
    if(picture){
      const image=node('img');image.alt='';image.loading='lazy';image.decoding='async';image.src=picture;
      figure.append(image);
    }else{
      const kindName={image:'Image',video:'Video',audio:'Audio'}[result.kind]||'Media';
      figure.append(text('span',kindName,'isearch-elsewhere'));
    }
    item.append(figure);
    item.append(text('strong',result.title||result.id));
    const under=[result.author,result.licence&&result.licence.name,
      result.duration?seconds(result.duration):''].filter(Boolean).join(' · ');
    if(under)item.append(text('small',under));
    // Only an http(s) source is ever linked; a site's own idea of a URL is not followed blindly.
    let source='';
    try{source=new URL(result.source_url,location.origin).href;}catch{source='';}
    if(/^https?:/.test(source)){
      const link=node('a','Open on '+(site.name||site.key));
      link.href=source;link.target='_blank';link.rel='noopener noreferrer';
      item.append(link);
    }
    return item;
  }

  function groups(sites){
    results.replaceChildren();
    let shown=0;
    for(const site of sites){
      const found=(site.results||[]);
      if(site.state!=='ok'||!found.length)continue;
      shown+=found.length;
      const group=node('section');group.className='isearch-group';
      const head=node('h3');head.append(document.createTextNode(site.name||site.key),
        text('span',site.total===1?'1 result':`${site.total} results`,'isearch-count'));
      const list=node('ul');list.className='isearch-cards';
      for(const result of found)list.append(card(result,site));
      group.append(head,list);results.append(group);
    }
    return shown;
  }

  async function run(){
    const words=query.value.trim();
    if(!words){say(NOTHING_YET);chips([]);results.replaceChildren();return;}
    say('Searching '+words+'…');
    let answer;
    try{
      answer=await api('/search?'+new URLSearchParams({q:words,kind:kind.value,site:'',offset:'0'}));
    }catch(error){
      chips([]);results.replaceChildren();
      say(error.message||'The Media service could not be reached.',true);
      return;
    }
    const sites=answer.sites||[];
    chips(sites);
    const shown=groups(sites);
    const refused=sites.filter(site=>site.state!=='ok');
    if(refused.length&&refused.length===sites.length){
      say('No site could be searched: '+refused.map(site=>(site.name||site.key)+' — '+(site.reason||site.state)).join('; ')+'.',true);
    }else if(!shown){
      say(`Nothing found for “${words}”. Try other words${refused.length?'; '+(sites.length-refused.length)+' of '+sites.length+' sites could not be searched':''}.`);
    }else{
      say(shown===1?'1 result.':`${shown} results.`);
    }
  }

  function open(){
    if(!dialog.open)dialog.showModal();
    query.focus();
  }

  openButton?.addEventListener('click',open);
  $('isearch-close')?.addEventListener('click',()=>dialog.close());
  // Escape closes the panel, not the query: a `type="search"` box would otherwise swallow it to
  // clear the field (measured in Chromium, 2026-12-30) and the dialog would stay open.
  dialog?.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    event.preventDefault();event.stopPropagation();dialog.close();
  });
  dialog?.addEventListener('close',()=>openButton?.focus({preventScroll:true}));
  form?.addEventListener('submit',event=>{event.preventDefault();void run();});
  kind?.addEventListener('change',()=>{if(query.value.trim())void run();});
  say(NOTHING_YET);
  return {open};
}
