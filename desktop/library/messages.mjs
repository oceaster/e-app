// e-server's Messages, over every server: a person met on several is one conversation.
import {library} from './page.mjs';
await library.ready;
window.easterLibrary={file:path=>library.file(path),manages:thread=>library.manages(thread),reach:thread=>library.reach(thread),waiting:thread=>library.waiting(thread),changed:run=>{library.on(()=>run());}};
const script=document.createElement('script');script.src='/messages.js';document.head.append(script);
document.addEventListener('click',event=>{
 const link=event.target.closest?.('a[href]');if(!link||link.hasAttribute('download'))return;
 const url=new URL(link.href);if(url.origin===location.origin)return;
 event.preventDefault();event.stopPropagation();parent.follow(url);
},true);
