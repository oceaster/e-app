// A DISCOUNT CODE AT THE CHECKOUT, the same on the website and in the app. The service says what a code takes off and
// refuses it in its own words; paying is where it counts, so an amount here is only ever a promise of what Stripe shows.
/**
 * @param ask     code => {code, words, percentOff, amountOffCents, months}, or throws a sentence
 * @param changed called when the price may be different
 */
export function createCoupon({el,button,ask,changed=()=>{}}){
  const root=el('div',null,'coupon'),label=el('label','Discount code'),row=el('div',null,'coupon-row'),input=el('input'),said=el('p');
  input.type='text';input.maxLength=40;input.autocomplete='off';input.spellcheck=false;input.placeholder='Optional';input.autocapitalize='characters';
  said.setAttribute('role','status');
  // Only the newest question may answer: a code changed meanwhile is a different one.
  let taken=null,asked=0;
  const typed=()=>input.value.trim();
  const say=(words,wrong=false)=>{said.textContent=words;root.classList.toggle('wrong',wrong);};
  async function apply(){
    const code=typed(),turn=++asked;
    if(!code)return true;
    say('Checking it…');
    try{
      const answer=await ask(code);
      if(turn!==asked)return false;
      taken=answer;input.value=answer.code;say(answer.words[0].toUpperCase()+answer.words.slice(1)+'.');
    }catch(failure){
      if(turn!==asked)return false;
      taken=null;say(failure.message||'The code could not be checked. Try again.',true);
    }
    changed();
    return !!taken;
  }
  const press=button('Apply',()=>void apply());press.disabled=true;
  input.addEventListener('input',()=>{asked++;press.disabled=!typed();say('');if(taken){taken=null;changed();}});
  // Enter tries the code. It must not go on to the payment.
  input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void apply();}});
  row.append(input,press);label.append(row);root.append(label,said);
  return {root,typed,
    /** Put a code back, as it was left, and ask about it again. */
    restore(code){input.value=code||'';press.disabled=!typed();if(typed())void apply();},
    clear(){asked++;taken=null;input.value='';press.disabled=true;say('');},
    /** The code to order with, or null when it has to be put right first. */
    async settle(){if(!typed())return '';if(taken||await apply())return taken.code;input.focus();return null;},
    /** What the plan costs with it: [now, for how long], or null without one. */
    price(cents){
      if(!taken)return null;
      const less=taken.percentOff?Math.round(cents*taken.percentOff/100):taken.amountOffCents;
      return [Math.max(0,cents-less),taken.months===1?'for the first month':taken.months?'a month for the first '+taken.months+' months':'a month'];
    }};
}
