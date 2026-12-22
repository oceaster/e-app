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
  paintFace();
  state.textContent=words;
 }
 /* THE PERSON'S OWN PICTURE over their initials (Owen, 2026-12-22). The server names the one
    face route for the other person; the letters stay underneath until it loads, and stay if it
    cannot (a 404 or a broken image removes the picture, never the letters). */
 function paintFace(){
  var face=root.querySelector('.sf-call-face');
  var src=call&&typeof call.face==='string'&&call.face.charAt(0)==='/'?call.face:'';
  var img=face.querySelector('img');
  if(!src){if(img)img.remove();return;}
  if(img&&img.getAttribute('src')===src)return;
  img=document.createElement('img');img.alt='';img.decoding='async';
  img.onerror=function(){img.remove();};
  img.src=src;face.appendChild(img);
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
  pc.ontrack=function(event){remote.srcObject=event.streams[0];playRemote();};
  pc.onconnectionstatechange=function(){
   if(pc&&pc.connectionState==='connected'&&root.dataset.mode!=='live'){show('live','0:00');tick();}
   if(pc&&pc.connectionState==='failed')end('The call could not connect.',true);
  };
 }
 /* THE OTHER PERSON'S PICTURE AND VOICE MUST PLAY (Owen, 2026-12-22: on Android the laptop's
    video was only a play icon). Android's web view plays sound only straight after a tap, and
    the stream arrives seconds after the tap that started the call, so play() can be refused.
    Then one large "Tap to see and hear them" button covers the screen; one tap plays it. */
 function playRemote(){
  var p=remote.play();
  if(p&&p.catch)p.then(function(){delete root.dataset.tap;},function(error){if(call&&error&&error.name==='NotAllowedError')root.dataset.tap='1';});
 }
 var tapButton=document.createElement('button');
 tapButton.type='button';tapButton.className='sf-call-tap';
 tapButton.innerHTML='<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg><span>Tap to see and hear them</span>';
 tapButton.addEventListener('click',function(){remote.muted=false;playRemote();});
 root.appendChild(tapButton);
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
  remote.srcObject=null;local.srcObject=null;pending=[];delete root.dataset.tap;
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
   paintFace();
   if(placed.state==='ended')end(WORDS[placed.reason]||'Call ended',false);
  }catch(error){
   if(isMedia(error)){var again={to:to,name:name,kind:kind};call=null;help(error,kind,function(){place(again.to,again.name,again.kind);});return;}
   end(error.message||'The call could not be placed.',false);
  }
 }
 async function pickUp(){
  if(!call)return;
  ring(false);
  /* This tap is the one Android counts: start the (still empty) player now, inside the tap. */
  try{var unlock=remote.play();if(unlock&&unlock.catch)unlock.catch(function(){});}catch(e){}
  show('calling','Connecting…');
  try{
   await media(call.kind);
   await post('/'+call.id+'/answer',{connection:me});
   connect();
  }catch(error){
   /* The call keeps ringing on the server while the person fixes it, so "Try again" can still answer. */
   if(isMedia(error)&&call){help(error,call.kind,function(){if(call)void pickUp();else{show('ended','All set. Your microphone works now.');closing=setTimeout(hide,3000);}});return;}
   end(error.message||'The call could not be answered.',true);
  }
 }

 /* ── when the camera or microphone will not open ─────────────────────────────────────────────
    Owen, 2026-12-22: "assume users are dumb and need simple beautiful prompts". A raw browser
    error ("Permission denied by system") is replaced by one card: what is wrong in plain words,
    at most three steps, and one button that does the next thing. The desktop app (eServerChrome)
    can say whether Windows or macOS is blocking it, open that exact Settings page, and ask again. */
 var MEDIA=['NotAllowedError','PermissionDeniedError','SecurityError','NotFoundError','DevicesNotFoundError',
  'OverconstrainedError','NotReadableError','TrackStartError','AbortError'];
 function isMedia(error){return !!error&&MEDIA.indexOf(error.name)>=0;}
 var bridge=window.eServerChrome&&window.eServerChrome.mediaHelp?window.eServerChrome:null;
 var ICON={
  microphone:'<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>',
  camera:'<path d="M3 7h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM16 10.5l6-3.5v10l-6-3.5"/>'
 };
 var card=null;
 function build(){
  card=document.createElement('div');card.className='sf-call-help';
  card.innerHTML='<div class="sf-call-help-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></svg><span class="sf-call-help-slash"></span></div>'+
   '<h2 class="sf-call-help-title"></h2><p class="sf-call-help-lead"></p><ol class="sf-call-help-steps"></ol>'+
   '<div class="sf-call-help-actions"><button type="button" class="sf-call-help-main"></button><button type="button" class="sf-call-help-retry">Try again</button><button type="button" class="sf-call-help-close">Not now</button></div>';
  root.appendChild(card);
 }
 function platformName(info){
  var p=info&&info.platform||'';var ua=navigator.userAgent;
  if(p==='win32'||(!p&&/Windows/.test(ua)))return 'windows';
  if(p==='darwin'||(!p&&/Mac OS X/.test(ua)&&!/Mobile/.test(ua)))return 'mac';
  if(/Android/.test(ua))return 'android';
  return 'other';
 }
 async function help(error,kind,retry){
  ring(false);
  if(!card)build();
  var info=null;
  if(bridge){try{info=await bridge.mediaHelp();}catch(e){info=null;}}
  var os=platformName(info);
  var blockedOS=function(d){return info&&(info[d]==='denied'||info[d]==='restricted');};
  var device=kind==='video'&&(blockedOS('camera')&&!blockedOS('microphone')||/video|camera/i.test(error.message||''))?'camera':'microphone';
  var word=device==='camera'?'camera':'microphone';
  var system=os==='windows'?'Windows':os==='mac'?'Your Mac':'Your device';
  var t='',lead='',steps=[],main='',act=null;
  if(error.name==='NotFoundError'||error.name==='DevicesNotFoundError'||error.name==='OverconstrainedError'){
   t='No '+word+' found';lead='We could not find a '+word+' on this '+(os==='android'?'phone':'computer')+'.';
   steps=['Plug in a '+word+' or headset.','Press Try again.'];
  }else if(error.name==='NotReadableError'||error.name==='TrackStartError'||error.name==='AbortError'){
   t='Your '+word+' is busy';lead='Another app is using it right now.';
   steps=['Close apps like Zoom, Teams or Discord.','Press Try again.'];
  }else if(os==='android'){
   t='e-app needs your '+word;lead='Your phone is not letting e-app use it.';
   steps=['Open your phone\u2019s Settings, then Apps, then e-app.','Tap Permissions and allow the Microphone'+(kind==='video'?' and Camera':'')+'.','Come back and press Try again.'];
  }else if(/system/i.test(error.message||'')||blockedOS(device)){
   t=system+' is blocking your '+word;lead='It\u2019s a quick fix in Settings.';
   if(os==='windows'){
    steps=['Press Open Settings.','Turn on \u201c'+(device==='camera'?'Camera':'Microphone')+' access\u201d and \u201cLet desktop apps access your '+word+'\u201d.','Come back and press Try again.'];
   }else if(os==='mac'){
    steps=['Press Open Settings.','Turn on the switch next to e-app.','Come back and press Try again.'];
   }else{
    steps=['Open your system\u2019s privacy settings.','Allow apps to use the '+word+'.','Come back and press Try again.'];
   }
   if(bridge&&(os==='windows'||os==='mac')){main='Open Settings';act=function(){void bridge.mediaSettings(device);};}
  }else{
   t='e-app needs your '+word;lead='You\u2019ll be asked once. Choose Allow.';
   steps=['Press Try again.','Choose Allow.'];
  }
  card.querySelector('svg').innerHTML=ICON[device];
  card.querySelector('.sf-call-help-title').textContent=t;
  card.querySelector('.sf-call-help-lead').textContent=lead;
  var list=card.querySelector('.sf-call-help-steps');list.textContent='';
  steps.forEach(function(step){var li=document.createElement('li');li.textContent=step;list.appendChild(li);});
  var mainButton=card.querySelector('.sf-call-help-main'),retryButton=card.querySelector('.sf-call-help-retry'),close=card.querySelector('.sf-call-help-close');
  mainButton.hidden=!act;mainButton.textContent=main;mainButton.onclick=act;
  retryButton.className='sf-call-help-retry'+(act?'':' sf-call-help-primary');
  retryButton.onclick=async function(){
   retryButton.disabled=true;
   if(bridge){try{await bridge.mediaRetry();}catch(e){}}
   retryButton.disabled=false;
   retry();
  };
  close.onclick=function(){if(call)end('',true);else hide();};
  if(call)show('help','');else{clearTimeout(closing);root.hidden=false;root.dataset.mode='help';}
  (act?mainButton:retryButton).focus();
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
   if(answerWanted&&answerWanted===value.id){answerWanted='';show('calling','Connecting…');void pickUp();return;}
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
 /* ANSWERED ON THE PHONE'S OWN CALL SCREEN (e-app-android IncomingCall, 2026-12-22): Answer
    there was the person's choice, so the app opens and asks this page to pick up that one call
    (by id) the moment it rings here. Any other call still rings as usual. */
 var answerWanted='';
 window.easterAnswerCall=function(id){
  id=String(id||'');if(!id)return false;
  if(call&&call.id===id&&root.dataset.mode==='ringing'){void pickUp();return true;}
  answerWanted=id;return true;
 };
 window.addEventListener('pagehide',function(){if(call)end('',true);});
 listen();
})();
