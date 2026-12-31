/** The two marks a server wears: where it runs, and its plan as a rank, as in a game (Owen, 2026-12-31). */

// Drawn, because Windows has no flag emoji.
const star=(x,y,r,fill)=>'<path fill="'+fill+'" d="M'+Array.from({length:10},(_,at)=>{const far=at%2?r*.4:r,turn=Math.PI*(at/5-.5);return (x+far*Math.cos(turn)).toFixed(2)+' '+(y+far*Math.sin(turn)).toFixed(2);}).join('L')+'z"/>';
const FLAGS={
  us:'<path fill="#fff" d="M0 0h30v20H0z"/><path stroke="#b22234" stroke-width="1.54" d="M0 .77h30M0 3.85h30M0 6.92h30M0 10h30M0 13.08h30M0 16.15h30M0 19.23h30"/><path fill="#3c3b6e" d="M0 0h13v10.77H0z"/>'
    +[2,5.4,8.8].flatMap(y=>[2,5,8,11].map(x=>star(x,y,1.1,'#fff'))).join(''),
  ca:'<path fill="#fff" d="M0 0h30v20H0z"/><path fill="#d52b1e" d="M0 0h7.500v20H0zM22.500 0H30v20h-7.500z"/><path fill="#d52b1e" transform="translate(15 10.300) scale(.0033)" d="m-90 2030 45-863a95 95 0 0 0-111-98l-859 151 116-320a65 65 0 0 0-20-73l-941-762 212-99a65 65 0 0 0 34-79l-186-572 542 115a65 65 0 0 0 73-38l105-247 423 454a65 65 0 0 0 111-57l-204-1052 327 189a65 65 0 0 0 91-27l332-652 332 652a65 65 0 0 0 91 27l327-189-204 1052a65 65 0 0 0 111 57l423-454 105 247a65 65 0 0 0 73 38l542-115-186 572a65 65 0 0 0 34 79l212 99-941 762a65 65 0 0 0-20 73l116 320-859-151a95 95 0 0 0-111 98l45 863z"/>',
  uk:'<path fill="#012169" d="M0 0h30v20H0z"/><path stroke="#fff" stroke-width="4" d="m0 0 30 20M30 0 0 20"/><path stroke="#c8102e" stroke-width="1.6" d="m0 0 30 20M30 0 0 20"/><path stroke="#fff" stroke-width="6.6" d="M15 0v20M0 10h30"/><path stroke="#c8102e" stroke-width="4" d="M15 0v20M0 10h30"/>',
  eu:'<path fill="#039" d="M0 0h30v20H0z"/>'+Array.from({length:12},(_,at)=>star(15+6.4*Math.cos(at*Math.PI/6),10+6.4*Math.sin(at*Math.PI/6),1.35,'#fc0')).join(''),
};
// Where an e-server can run: its flag, its name, and whether it is on offer. The servers are in Ohio.
export const REGIONS=[
  ['us','USA (East)',true],
  ['us','USA (West)'],
  ['ca','Canada'],
  ['uk','United Kingdom'],
  ['eu','European Union'],
];
// Not in the cloud: the development server runs at home.
const HOME='<path fill="#4b5a6b" d="M0 0h30v20H0z"/><path fill="#fff" d="m15 3 8 7h-2v7h-4v-5h-4v5H9v-7H7z"/>';
export const flag=key=>'<svg viewBox="0 0 30 20">'+(key==='home'?HOME:FLAGS[key])+'</svg>';

// RANKS. The enamel is the plan's colour in the shop; the metal and the insignia climb with the plan: chevrons,
// then stars and wings, then a crown. [light metal, dark metal, enamel, light enamel]
const METAL={
  nano:['#d9a066','#9a6230','#e0a020','#f4bb42'],
  basic:['#c3cad3','#7f8a97','#8a2032','#a93247'],
  personal:['#e6ebf1','#9fabb8','#1c574a','#2b7a69'],
  plus:['#f3d58a','#b98a2c','#4731a0','#6249c8'],
  pro:['#ffe08a','#c4902a','#174a7c','#2468a8'],
  ultimate:['#fff0b8','#d79f2b','#171c38','#343d73'],
  development:['#9fb0c0','#5b6b7b','#22303c','#33475a'],
};
const SHIELD='M32 9 46 13v12c0 10-6 16-14 20-8-4-14-10-14-20V13z',ENAMEL='M32 12.6 43 15.8V25c0 8-4.600 12.800-11 16.200C25.600 37.800 21 33 21 25v-9.200z';
const chevrons=(count,fill)=>Array.from({length:count},(_,at)=>{
  const y=27-count*2.600+at*6;
  return '<path fill="none" stroke="'+fill+'" stroke-width="3" d="m25 '+(y+4)+' 7-4 7 4"/>';
}).join('');
const wing=(light,dark)=>'<path fill="'+dark+'" d="M20 15 3 9c0 5 3 8 6 9.500L5 18c1 5 4 7 7.500 8.500L9 27c2 5 6 7 11 8z"/><path fill="'+light+'" d="M20 15 3 9c0 3 1.500 5.500 3.500 7.200L20 20zM20 22.500 5 18c.6 2.700 1.800 4.600 3.500 6L20 28zM20 30 9 27c1 2.300 2.500 4 4.500 5.300L20 33z"/>';
// Grown wings, or half-grown ones for the first plan that has any.
const wings=(light,dark)=>wing(light,dark)+'<g transform="matrix(-1 0 0 1 64 0)">'+wing(light,dark)+'</g>';
const INSIGNIA={
  nano:light=>chevrons(1,'#5b3710'),
  basic:light=>chevrons(2,light),
  personal:light=>chevrons(3,light),
  plus:light=>star(32,26,8,light),
  pro:light=>star(32,20.500,4.800,light)+star(26.800,29,4.800,light)+star(37.200,29,4.800,light),
  ultimate:light=>star(32,26,9.500,light)+star(32,26,4,'#e2574c'),
  development:light=>'<path fill="none" stroke="'+light+'" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" d="m28 21-4 5 4 5M36 21l4 5-4 5"/>',
};
/** One plan's badge. A plan this page does not know gets the plain shield. */
export function rank(plan){
  const known=METAL[plan]?plan:'',[light,dark,enamel,lit]=METAL[known]||['#c3cad3','#7f8a97','#4b5a6b','#5f7083'];
  return '<svg viewBox="0 0 64 48">'+(known==='plus'?'<g transform="translate(11.2 8.4) scale(.65)">'+wings(light,dark)+'</g>':['pro','ultimate'].includes(known)?wings(light,dark):'')
    +'<path fill="'+dark+'" d="'+SHIELD+'"/><path fill="'+light+'" d="M32 9 18 13v12c0 10 6 16 14 20z"/>'
    +'<path fill="'+enamel+'" d="'+ENAMEL+'"/><path fill="'+lit+'" d="M32 12.600 21 15.800V25c0 8 4.600 12.800 11 16.200z"/>'
    +(known?INSIGNIA[known](light):'')
    +(known==='ultimate'?'<path fill="'+dark+'" d="M23 11.500 21 1.500l6 4L32 0l5 5.500 6-4-2 10z"/><path fill="'+light+'" d="M23 11.500 21 1.500l6 4L32 0v11.500z"/><circle cx="32" cy="8" r="1.700" fill="#e2574c"/>':'')
    +'</svg>';
}
