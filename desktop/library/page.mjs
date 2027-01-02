// What both framed pages share: their requests are answered by the library around them.
export const library=parent.library;
const real=window.fetch.bind(window);
const URLS=/^\/(?:api\/|v1\/|auth|profiles\/)/;
window.fetch=async(input,init={})=>{
 const address=new URL(typeof input==='string'?input:input.url,location.href);
 if(address.origin!==location.origin||!URLS.test(address.pathname))return real(input,init);
 let body=init.body??null,size=0;
 let form='';
 if(body instanceof FormData){const sent=new Response(body);form=sent.headers.get('content-type');body=await sent.arrayBuffer();size=body.byteLength;}
 if(body instanceof Blob){size=body.size;body=size>32*1024*1024?null:await body.arrayBuffer();}
 const type=form||new Headers(init.headers||{}).get('content-type')||(init.body instanceof Blob?init.body.type:'');
 const answer=await library.answer(address.pathname+address.search,{method:init.method||'GET',body,type,size});
 init.signal?.throwIfAborted();
 return new Response(JSON.stringify(answer.body??{}),{status:answer.status||503,headers:{'content-type':'application/json'}});
};
for(const kind of ['pointerdown','keydown'])window.addEventListener(kind,()=>parent.present(),true);
