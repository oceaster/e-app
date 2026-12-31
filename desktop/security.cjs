'use strict';
const HEADER='X-Easter-Desktop',CLIENT='e-server/1';
function serverRequest(value,origin){
 try{const target=new URL(value),server=new URL(origin);const protocol=target.protocol.replace('wss:','https:').replace('ws:','http:');return !target.username&&!target.password&&target.hostname===server.hostname&&protocol===server.protocol;}catch{return false;}
}
function serverOrigin(value,{development=false}={}){
 let url;try{url=new URL(String(value).trim());}catch{throw Error('Enter the full HTTPS address of your e-server.');}
 const loopback=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
 // Older download splashes advertised the reverse proxy's internal HTTP scheme.
 // This one known host has verified TLS; never downgrade or allow other HTTP hosts.
 if(url.protocol==='http:'&&url.hostname==='easter-server.char-istrian.ts.net'&&(!url.port||url.port==='80'))url.protocol='https:';
 if(url.protocol!=='https:'&&!(development&&loopback&&url.protocol==='http:'))throw Error('Your e-server address must use HTTPS.');
 if(url.username||url.password||url.search||url.hash||!['','/'].includes(url.pathname))throw Error('Enter a server origin without a path, password or query.');
 return url.origin;
}
function externalURL(value){const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password)throw Error('Only HTTPS links can open in your browser.');return url.href;}
function connectionLink(value,options){const url=new URL(value);if(url.protocol!=='e-server:'||url.hostname!=='connect')throw Error('Invalid e-server connection link.');return serverOrigin(url.searchParams.get('server'),options);}
function trusted(event,origin){return event.senderFrame===event.sender.mainFrame&&new URL(event.senderFrame.url).origin===origin;}
function localFrame(event){return event.senderFrame===event.sender.mainFrame&&event.senderFrame.url.startsWith('file://');}
function voiceFrame(value, origin, development = false) {
 try {
  const requester = new URL(value);
  const server = new URL(origin);
  if (requester.username || requester.password || requester.hostname !== server.hostname ||
      requester.protocol !== server.protocol || requester.origin === server.origin) return false;
  if (server.protocol === 'https:') return requester.port === '8443';
  return development && server.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(server.hostname);
 } catch { return false; }
}
function updateLevel(from,to){const a=from.split('.').map(Number),b=to.split('.').map(Number);return a[0]!==b[0]?'major':a[1]!==b[1]?'minor':'patch';}
function relaunchOptions({platform=process.platform,env=process.env,execPath=process.execPath,argv=process.argv,packaged=true,appPath='',hidden=false}={}){
 const args=packaged?[]:[appPath];if(argv.includes('--no-sandbox'))args.push('--no-sandbox');if(hidden)args.push('--hidden-to-tray');
 return {execPath:platform==='linux'&&env.APPIMAGE?env.APPIMAGE:execPath,args};
}
/** The handshake headers of a socket this process opens to an e-server: this client, and one sign-in. */
function socketHeaders({token,cookie}={}){
 return {[HEADER]:CLIENT,...(token?{Authorization:'Bearer '+token}:cookie?{Cookie:'sec_session='+cookie}:{})};
}
module.exports={HEADER,CLIENT,socketHeaders,serverRequest,serverOrigin,externalURL,connectionLink,trusted,localFrame,voiceFrame,updateLevel,relaunchOptions};
