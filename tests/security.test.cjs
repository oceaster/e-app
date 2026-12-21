'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {socketHeaders,serverOrigin,serverRequest,externalURL,connectionLink,trusted,updateLevel,voiceFrame}=require('../desktop/security.cjs');
test('native UI hint reaches this server and harness TLS ports only',()=>{
 for(const url of ['https://server.example/','https://server.example:8443/api/','wss://server.example:8443/socket'])assert.equal(serverRequest(url,'https://server.example'),true);
 for(const url of ['https://server.example.evil/','https://other.example/','http://server.example/','ws://server.example/','file:///etc/passwd','https://user:pass@server.example/'])assert.equal(serverRequest(url,'https://server.example'),false);
});
test('server address is a private connection choice, never arbitrary navigation or credentials',()=>{
 assert.equal(serverOrigin('http://easter-server.char-istrian.ts.net'),'https://easter-server.char-istrian.ts.net');
 assert.throws(()=>serverOrigin('http://easter-server.char-istrian.ts.net.evil.example'));
 assert.throws(()=>serverOrigin('http://easter-server.char-istrian.ts.net:8090'));
 assert.equal(serverOrigin('https://server.example:8443/'),'https://server.example:8443');
 for(const url of ['http://example.com','file:///etc/passwd','javascript:alert(1)','https://user:password@example.com','https://example.com/path','https://example.com/?token=x'])assert.throws(()=>serverOrigin(url));
 assert.throws(()=>serverOrigin('http://localhost:1234'));
 assert.equal(serverOrigin('http://localhost:1234',{development:true}),'http://localhost:1234');
});
test('deep links validate the target server and external links use HTTPS only',()=>{
 assert.equal(connectionLink('e-server://connect?server=https%3A%2F%2Fserver.example'),'https://server.example');
 for(const url of ['e-server://run?command=x','e-server://connect?server=file:///etc/passwd'])assert.throws(()=>connectionLink(url));
 assert.throws(()=>externalURL('file:///etc/passwd'));assert.throws(()=>externalURL('https://user:pass@host/'));
});
test('only the configured main frame can call native capabilities',()=>{
 const frame={url:'https://server.example/account'},sender={mainFrame:frame};
 assert.equal(trusted({sender,senderFrame:frame},'https://server.example'),true);
 assert.equal(trusted({sender,senderFrame:{url:frame.url}},'https://server.example'),false);
 assert.equal(trusted({sender,senderFrame:frame},'https://other.example'),false);
});
test('version policies preserve patch state, clear minor cache and major sessions',()=>{
 assert.equal(updateLevel('1.0.0','1.0.1'),'patch');assert.equal(updateLevel('1.0.1','1.1.0'),'minor');assert.equal(updateLevel('1.1.0','2.0.0'),'major');
});
test('voice microphone requests are limited to the connected server harness origin', () => {
 assert.equal(voiceFrame('https://server.example:8443/', 'https://server.example'), true);
 for (const url of ['https://other.example:8443/', 'https://server.example:8090/', 'http://server.example:8443/']) {
  assert.equal(voiceFrame(url, 'https://server.example'), false);
 }
 assert.equal(voiceFrame('http://127.0.0.1:40123/', 'http://127.0.0.1:40124'), false);
 assert.equal(voiceFrame('http://127.0.0.1:40123/', 'http://127.0.0.1:40124', true), true);
 assert.equal(voiceFrame('http://server.example:40123/', 'http://server.example:40124', true), false);
});
test('every socket this process opens names the app beside its one sign-in',async t=>{
 const server=require('node:http').createServer(),seen=[];
 server.on('upgrade',(request,socket)=>{seen.push(request.headers);socket.destroy();});
 await new Promise(done=>server.listen(0,'127.0.0.1',done));t.after(()=>server.close());
 for(const signIn of [{cookie:'pin'},{token:'node',cookie:'pin'},undefined]){
  const socket=new WebSocket('ws://127.0.0.1:'+server.address().port,{headers:socketHeaders(signIn)});
  await new Promise(done=>{socket.onerror=socket.onclose=done;});
 }
 assert.deepEqual(seen.map(h=>[h['x-easter-desktop'],h.cookie,h.authorization]),
  [['e-server/1','sec_session=pin',undefined],['e-server/1',undefined,'Bearer node'],['e-server/1',undefined,undefined]]);
 const main=require('node:fs').readFileSync(require('node:path').join(__dirname,'../desktop/main.cjs'),'utf8');
 assert.deepEqual(main.match(/new WebSocket\([^;]*;/g),['new WebSocket(url,{headers:socketHeaders(signIn)});']);
});
