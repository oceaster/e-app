#!/usr/bin/env node
'use strict';
// THE PROGRAMS THAT FETCH VIDEO LINKS ON A COMPUTER (desktop/downloads.cjs), named by version and checksum.
//   node scripts/pin-downloader.cjs        writes desktop/downloads-tools.json with the newest release
// Run it before a release: video sites change, and an old program stops working.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const FFMPEG='b6.1.1',file=path.join(__dirname,'../desktop/downloads-tools.json');
const get=async url=>{const answer=await fetch(url);if(!answer.ok)throw Error(url+' answered '+answer.status);return answer;};
(async()=>{
 const base='https://github.com/yt-dlp/yt-dlp/releases/',version=(await get(base+'latest')).url.split('/').pop();
 const sums=await (await get(base+'download/'+version+'/SHA2-256SUMS')).text(),out={version};
 for(const [platform,name,sound] of [['linux-x64','yt-dlp_linux','ffmpeg-linux-x64.gz'],['win32-x64','yt-dlp.exe','ffmpeg-win32-x64.gz']]){
  const sha256=sums.split('\n').map(line=>line.trim().split(/\s+/)).find(one=>one[1]===name)?.[0];if(!/^[\da-f]{64}$/.test(sha256||''))throw Error('No checksum for '+name);
  const url='https://github.com/eugeneware/ffmpeg-static/releases/download/'+FFMPEG+'/'+sound;
  out[platform]={'yt-dlp':{url:base+'download/'+version+'/'+name,sha256},ffmpeg:{url,sha256:crypto.createHash('sha256').update(Buffer.from(await (await get(url)).arrayBuffer())).digest('hex'),gzip:true}};
 }
 fs.writeFileSync(file,JSON.stringify(out,null,1)+'\n');console.log('pinned '+version);
})().catch(error=>{console.error(error.message);process.exit(1);});
