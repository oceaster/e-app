#!/usr/bin/env node
'use strict';
// THE APP'S MEDIA AND MESSAGES ARE e-server's OWN PAGES, copied here from one checkout of it:
//
//     node scripts/sync-library.cjs /root/e-server
//
// Media is the page that server draws, with its own scripts and sheets; Messages is a bundle of its
// People components (scripts/library/messages.tsx). desktop/vendor/library mirrors the addresses the
// pages ask for, so nothing in them is rewritten; desktop/library answers what they ask. Inline
// scripts are lifted into files, which is what lets these pages run under a strict script policy.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const server=path.resolve(process.argv[2]||'/root/e-server'),root=path.join(__dirname,'..'),out=path.join(root,'desktop/vendor/library');
const harness=path.join(server,'harness'),client=path.join(harness,'packages/client');
const put=(name,data)=>{const file=path.join(out,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);};
const python=[path.join(server,'.venv/bin/python'),'/root/e-server/.venv/bin/python'].find(fs.existsSync);
fs.rmSync(out,{recursive:true,force:true});

let page=execFileSync(python,['-c','import sys;from api import media_app;sys.stdout.write("\\0"+media_app.document())'],
 {cwd:server,encoding:'utf8',maxBuffer:1<<26,stdio:['ignore','pipe','ignore']});
page=page.slice(page.indexOf('\0')+1);
let at=0;
page=page.replace(/<script>([\s\S]*?)<\/script>/g,(whole,code)=>{
 // Two of them belong to a server: its error report, and the page for a server without a plan.
 if(code.includes('/api/client-error')||code.includes('plan-required'))return '';
 const name='media-page-'+(++at)+'.js';put(name,code);return '<script src="/'+name+'"></script>';
});
page=page.replace(/<link rel="(?:icon|apple-touch-icon|modulepreload|manifest)"[^>]*>/g,'')
 .replace('</head>','<link rel="stylesheet" href="/library/media.css"><script type="module" src="/library/media.mjs"></script></head>');
// The adapter goes first: the page's own module must find it there.
const mine='<script type="module" src="/media/assets/media.mjs"></script>';
if(!page.includes(mine))throw Error('The Media page no longer loads /media/assets/media.mjs the way this expects.');
page=page.replace(mine,'');
put('media.html',page);
const asked=[...page.matchAll(/(?:src|href)="(\/[^"?#]+)[^"]*"/g)].map(found=>found[1]).filter(name=>!name.startsWith('/library/')&&!name.startsWith('/media-page-'));
const places=[['/media/assets/','api/media_assets/'],['/theme/assets/','api/theme_assets/'],['/dialog/assets/','api/dialog_assets/'],['/static/','infra/web-app/static/'],['/player/assets/','harness/packages/client/ui-primitives/lib/types/']];
const source=name=>{for(const [url,dir] of places)if(name.startsWith(url)){const file=path.join(server,dir,name.slice(url.length));if(fs.existsSync(file))return file;}throw Error('No file for '+name);};
for(const file of fs.readdirSync(path.join(server,'api/media_assets')))if(/\.(mjs|css|svg)$/.test(file))asked.push('/media/assets/'+file);
asked.push('/theme/assets/theme.css','/theme/assets/session-lock.mjs','/theme/assets/pin.css','/theme/assets/pin-adapter.css','/theme/assets/pin-entry.js');
// And what those scripts bring in themselves: one left behind, and the page does not start at all.
const copied=new Set(),drawnHere=name=>name.startsWith('/library/');
for(const name of asked){
 if(copied.has(name))continue;copied.add(name);
 const data=fs.readFileSync(source(name));put(name.slice(1),data);
 if(/\.m?js$/.test(name))for(const [,from] of data.toString().matchAll(/^\s*(?:import|export)\b[^'"\n]*?['"]([^'"]+)['"]/gm))
  if(/^[./]/.test(from)){const next=new URL(from,'http://x'+name).pathname;if(!drawnHere(next))asked.push(next);}
}
// The PIN pad's own markup: the server's name in it is the one thing the adapter fills in.
put('pin.html',execFileSync(python,['-c','import sys;from api import app;sys.stdout.write("\\0"+app.pin_screen_markup(ask=True))'],
 {cwd:server,encoding:'utf8',stdio:['ignore','pipe','ignore']}).split('\0').pop().replace(/(<p class="pin-server"[^>]*>)[\s\S]*?<\/p>/,'$1<span></span></p>'));

const entry=path.join(__dirname,'library/messages.tsx'),inbox=path.join(client,'ui-inbox');
const store=path.join(harness,'node_modules/.pnpm');
const esbuild=require(path.join(store,fs.readdirSync(store).filter(name=>/^esbuild@/.test(name)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).pop(),'node_modules/esbuild'));
// Messages shows text as text: the agent chat's 2.5 MB of code grammars stay out.
const plain={name:'no-grammars',setup(build){build.onLoad({filter:/@shikijs[\\/]langs[\\/]/},({path:file})=>{const name=path.basename(file).replace(/\.\w+$/,'');return {contents:'export default '+JSON.stringify([{name,scopeName:'source.'+name,patterns:[],repository:{}}])};});}};
const built=esbuild.build({entryPoints:[entry],bundle:true,format:'iife',platform:'browser',target:'chrome110',minify:true,jsx:'automatic',legalComments:'none',logLevel:'error',
 absWorkingDir:inbox,nodePaths:[path.join(inbox,'node_modules')],external:['/*.svg'],plugins:[plain],outfile:path.join(out,'messages.js'),
 loader:{'.module.css':'local-css','.woff2':'empty','.woff':'empty','.ttf':'empty'},define:{'process.env.NODE_ENV':'"production"'},
 alias:{'@inbox':path.join(inbox,'src/client'),'@theme':path.join(client,'ui-theme/src/styles'),'@household':path.join(server,'api/theme_assets'),'@common':path.join(client,'locale/src/locales/en.ts')}});

built.then(()=>{
const sums=[];
const walk=dir=>{for(const one of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){const file=path.join(dir,one.name);if(one.isDirectory())walk(file);else sums.push(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')+'  '+path.relative(out,file).replaceAll('\\','/'));}};
walk(out);
const revision=execFileSync('git',['-C',server,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
put('SHA256SUMS',sums.join('\n')+'\n');put('UPSTREAM.txt','e-server '+revision+'\n');
console.log('library copied: '+sums.length+' files from '+revision.slice(0,8));
}).catch(error=>{console.error(error.message);process.exit(1);});
