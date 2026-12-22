'use strict';
/* ONE-TO-ONE CALLS, IN THE APP'S FRAME (e-server core/calls.py, api/call_routes.py).
 *
 * Owen, 2026-12-22: Messenger's info panel offers "Audio Call" and "Video Call"; WebRTC, direct
 * where the two apps can reach each other and through the instance's coturn relay where they
 * cannot; one-to-one first. The call lives here, in the frame around every page, so it rings
 * wherever the person is and survives moving between apps. Messenger (another frame) asks for a
 * call by posting {type:"easter:call", to, name, kind} to this window.
 *
 * The server carries no sound or picture: it rings, says who answered, and passes the WebRTC
 * messages ({sdp} and {candidate}) between exactly the two apps in the call.
 */
(function calls(){
 var root=document.getElementById('call');
 if(!root||!window.EventSource||!window.RTCPeerConnection)return;
 var BASE='/api/calls';
 var el=function(id){return document.getElementById(id);};
 var title=el('call-title'),state=el('call-state'),remote=el('call-remote'),local=el('call-local');
 var accept=el('call-accept'),decline=el('call-decline'),hangup=el('call-hangup');
 var mute=el('call-mute'),camera=el('call-camera');
 var me=null,ice=[],call=null,pc=null,stream=null,pending=[],ringer=null,clock=null,closing=null;
 var WORDS={declined:'Declined',missed:'No answer','hung-up':'Call ended',busy:'Busy in another call',
  'answered-elsewhere':'Answered on another device',unreachable:'Their phone could not be reached'};

 function post(path,body){
  return fetch(BASE+path,{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})})
   .then(function(response){return response.json().catch(function(){return {};}).then(function(value){
    if(!response.ok)throw new Error(value.detail||'The call could not be placed.');return value;});});
 }

 /* ── what is shown ───────────────────────────────────────────────────────────────────────── */
 function show(mode,words){
  clearTimeout(closing);
  root.hidden=false;
  root.dataset.mode=mode;                     /* ringing | calling | live | ended */
  root.dataset.kind=call?call.kind:'audio';
  title.textContent=call?call.with:'';
  var parts=(call?call.with:'').trim().split(/\s+/).filter(Boolean);
  root.querySelector('.sf-call-face').textContent=(parts.length>1?parts[0][0]+parts[parts.length-1][0]:(parts[0]||'').slice(0,2)).toUpperCase();
  state.textContent=words;
 }
 function hide(){root.hidden=true;root.dataset.mode='';}
 function tick(){
  var started=Date.now();
  clearInterval(clock);
  clock=setInterval(function(){
   var s=Math.floor((Date.now()-started)/1000);
   state.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  },1000);
 }

 /* A ring made here rather than shipped: two short tones every two seconds, while it rings. */
 function ring(on){
  if(ringer){clearInterval(ringer.timer);ringer.context.close().catch(function(){});ringer=null;}
  if(!on||!window.AudioContext)return;
  var context=new AudioContext();
  function beep(at,freq){
   var osc=context.createOscillator(),gain=context.createGain();
   osc.frequency.value=freq;gain.gain.setValueAtTime(0.0001,at);
   gain.gain.exponentialRampToValueAtTime(0.12,at+0.02);gain.gain.exponentialRampToValueAtTime(0.0001,at+0.35);
   osc.connect(gain).connect(context.destination);osc.start(at);osc.stop(at+0.4);
  }
  function burst(){var t=context.currentTime;beep(t,660);beep(t+0.45,880);}
  burst();
  ringer={context:context,timer:setInterval(burst,2000)};
 }

 /* ── media and the connection ────────────────────────────────────────────────────────────── */
 function media(kind){
  return navigator.mediaDevices.getUserMedia({audio:true,video:kind==='video'?{width:{ideal:1280},height:{ideal:720}}:false})
   .then(function(value){stream=value;local.srcObject=value;return value;});
 }
 function connect(){
  pc=new RTCPeerConnection({iceServers:ice});
  stream.getTracks().forEach(function(track){pc.addTrack(track,stream);});
  pc.onicecandidate=function(event){if(event.candidate&&call)void post('/'+call.id+'/signal',{data:{candidate:event.candidate.toJSON()}}).catch(function(){});};
  pc.ontrack=function(event){remote.srcObject=event.streams[0];};
  pc.onconnectionstatechange=function(){
   if(pc&&pc.connectionState==='connected'&&root.dataset.mode!=='live'){show('live','0:00');tick();}
   if(pc&&pc.connectionState==='failed')end('The call could not connect.',true);
  };
 }
 function flush(){
  var queued=pending;pending=[];
  queued.forEach(function(candidate){pc.addIceCandidate(candidate).catch(function(){});});
 }
 async function onSignal(data){
  if(!pc)return;
  if(data.sdp){
   await pc.setRemoteDescription(data.sdp);
   flush();
   if(data.sdp.type==='offer'){
    await pc.setLocalDescription(await pc.createAnswer());
    await post('/'+call.id+'/signal',{data:{sdp:pc.localDescription.toJSON()}});
   }
  }else if(data.candidate){
   if(pc.remoteDescription)pc.addIceCandidate(data.candidate).catch(function(){});else pending.push(data.candidate);
  }
 }

 function end(words,tell){
  if(tell&&call)void post('/'+call.id+'/hangup').catch(function(){});
  ring(false);clearInterval(clock);
  if(pc){pc.close();pc=null;}
  if(stream){stream.getTracks().forEach(function(track){track.stop();});stream=null;}
  remote.srcObject=null;local.srcObject=null;pending=[];
  if(words){show('ended',words);closing=setTimeout(hide,2500);}else hide();
  call=null;
 }

 /* ── placing and answering ───────────────────────────────────────────────────────────────── */
 async function place(to,name,kind){
  if(call){return;}
  if(!me){show('ended','Calls are still connecting. Try again in a moment.');closing=setTimeout(hide,2500);return;}
  call={id:'',kind:kind,with:name||'Someone',outgoing:true};
  show('calling','Calling…');
  try{
   await media(kind);
   var placed=await post('',{to:to,kind:kind,connection:me});
   if(!call)return;                                   /* hung up while asking for the camera */
   call=placed;
   if(placed.state==='ended')end(WORDS[placed.reason]||'Call ended',false);
  }catch(error){end(error.message||'The call could not be placed.',false);}
 }
 async function pickUp(){
  if(!call)return;
  ring(false);
  show('calling','Connecting…');
  try{
   await media(call.kind);
   await post('/'+call.id+'/answer',{connection:me});
   connect();
  }catch(error){end(error.message||'The call could not be answered.',true);}
 }

 /* ── the stream ──────────────────────────────────────────────────────────────────────────── */
 function listen(){
  /* A WEBSOCKET, NOT AN EVENTSOURCE (2026-12-22): Android relays page requests through its own
     interceptor, which holds a streamed response back, so an EventSource there never heard
     "ready" or "ring". WebSockets are relayed natively on Android and directly here. The
     messages are the same JSON events, each naming its "type"; this keeps the handlers below
     unchanged and reconnects on its own, as an EventSource would. */
  var source=(function(){
   var handlers={},wait=1000,socket=null,api={onerror:null};
   api.addEventListener=function(type,fn){handlers[type]=fn;};
   function open(){
    socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+BASE+'/socket');
    socket.onopen=function(){wait=1000;};
    socket.onmessage=function(message){
     var value;try{value=JSON.parse(message.data);}catch(e){return;}
     var fn=value&&handlers[value.type];if(fn)fn({data:message.data});
    };
    socket.onclose=function(){if(api.onerror)api.onerror();setTimeout(open,wait);wait=Math.min(wait*2,15000);};
   }
   open();
   return api;
  })();
  source.addEventListener('ready',function(event){var value=JSON.parse(event.data);me=value.connection;ice=value.ice||[];});
  source.addEventListener('ring',function(event){
   var value=JSON.parse(event.data).call;
   if(call)return;                                    /* the server answers "busy" for us */
   call=value;
   show('ringing',(value.kind==='video'?'Video':'Audio')+' call');
   ring(true);
  });
  source.addEventListener('answered',async function(event){
   var value=JSON.parse(event.data).call;
   if(!call||call.id!==value.id)return;
   show('calling','Connecting…');
   connect();
   await pc.setLocalDescription(await pc.createOffer());
   await post('/'+call.id+'/signal',{data:{sdp:pc.localDescription.toJSON()}});
  });
  source.addEventListener('signal',function(event){
   var value=JSON.parse(event.data);
   if(call&&call.id===value.id)void onSignal(value.data).catch(function(){end('The call could not connect.',true);});
  });
  source.addEventListener('ended',function(event){
   var value=JSON.parse(event.data).call;
   if(call&&call.id===value.id)end(WORDS[value.reason]||'Call ended',false);
  });
  source.onerror=function(){me=null;};               /* the socket reconnects by itself */
 }

 accept.addEventListener('click',function(){void pickUp();});
 decline.addEventListener('click',function(){end('',true);});
 hangup.addEventListener('click',function(){end(call&&root.dataset.mode==='live'?'Call ended':'',true);});
 mute.addEventListener('click',function(){
  var track=stream&&stream.getAudioTracks()[0];if(!track)return;
  track.enabled=!track.enabled;mute.setAttribute('aria-pressed',String(!track.enabled));
 });
 camera.addEventListener('click',function(){
  var track=stream&&stream.getVideoTracks()[0];if(!track)return;
  track.enabled=!track.enabled;camera.setAttribute('aria-pressed',String(!track.enabled));
 });
 /* Messenger asks from its own frame: any page of this same host may ask, nothing else. */
 window.addEventListener('message',function(event){
  var data=event.data;
  if(!data||data.type!=='easter:call')return;
  var from;try{from=new URL(event.origin);}catch(error){return;}
  if(from.hostname!==location.hostname)return;
  if((data.kind==='audio'||data.kind==='video')&&typeof data.to==='string')void place(data.to,String(data.name||''),data.kind);
 });
 window.addEventListener('pagehide',function(){if(call)end('',true);});
 listen();
})();
