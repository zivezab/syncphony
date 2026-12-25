// DJ control presets and live PA. Only the conductor's explicit mic button requests capture.
// Signaling is room-authenticated; media stays on encrypted WebRTC peer connections.
export function channelBalanceFactor(members,partId,memberId,currentLocalVolume=1){
 const total=members.filter(m=>m.role==='speaker'&&m.connected&&m.ready&&m.assignment===partId).reduce((n,m)=>n+(m.volume??1)*(m.id===memberId?currentLocalVolume:m.localVolume??1),0);
 return 1/Math.max(1,total);
}
export function createStudio({command,signal,sendAudio,clock,toast}){
 const get=id=>document.getElementById(id);
 const element=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
 const button=(label,cls='secondary')=>{const b=element('button',cls,label);b.type='button';return b};
 const label=(text,input)=>{const l=element('label','studio-label',text);l.append(input);return l};
 const slider=(id,value=65)=>{const i=element('input');i.id=id;i.type='range';i.min='0';i.max='100';i.value=String(value);i.step='5';return i};
 const conductor=get('conductor'),speaker=get('speaker');
 const head=element('section','panel studio-presets');head.id='studio-presets';
 const heading=element('div','studio-heading');heading.append(element('div','eyebrow','SYNC / STUDIO'),element('h2','','Choose your performance'),element('p','fine','One conductor. A room of connected sound.'));head.append(heading);
 const cards=element('div','studio-preset-grid');
 function makeCard(id,icon,title,subtitle,tag){
  const b=button('','studio-preset');b.id=id;b.setAttribute('aria-pressed','false');
  b.append(element('span','studio-preset-icon',icon),element('strong','',title),element('span','studio-preset-description',subtitle),element('span','studio-preset-tag',tag));cards.append(b);return b
 }
 const orchestra=makeCard('preset-orchestra','🎻','Orchestra','Different instrument parts on different phones.','DISTRIBUTED');
 const party=makeCard('preset-party','🔊','Party speakers','Every phone plays the same selected part.','UNISON');
 const live=makeCard('preset-pa','🎙','Live PA','Use your microphone as a live announcement system.','MICROPHONE');
 head.append(cards);
 const routing=element('div','studio-routing'),partSelect=element('select');partSelect.id='studio-unison-part';
 const routingHelp=element('p','fine','');routing.append(label('Shared music part',partSelect),routingHelp);head.append(routing);
 const autoBalance=element('input');autoBalance.type='checkbox';autoBalance.id='studio-auto-balance';const balanceLabel=element('label','concert-switch');balanceLabel.append(autoBalance,element('span','','Auto-balance duplicate speakers'));head.append(balanceLabel,element('p','fine','Uses in-app volume levels to avoid stacking the same channel too loudly; does not read hardware volume buttons.'));
 const paPanel=element('div','studio-pa');paPanel.id='studio-pa-panel';paPanel.hidden=true;
 const paTag=element('span','tag','MIC OFF');paTag.id='studio-pa-status';
 const paTitle=element('div','studio-pa-head');paTitle.append(element('h3','','Live microphone'),paTag);
 const paText=element('p','fine','Use a quiet starting volume. The conductor’s microphone is sent directly to connected browsers. Echo cancellation and noise suppression are requested, but room feedback is still possible.');
 const paButtons=element('div','studio-pa-buttons'),micStart=button('🎙 Start microphone','primary'),micMute=button('Mute mic'),micStop=button('Stop microphone');
 micStart.id='studio-mic-start';micMute.id='studio-mic-mute';micStop.id='studio-mic-stop';
 paButtons.append(micStart,micMute,micStop);
 const connectionSelect=element('select');connectionSelect.id='studio-pa-connection';connectionSelect.append(new Option('Direct (WebRTC, lowest latency)','direct'),new Option('Compatibility relay (up to 12 phones)','relay'));
 const paVolume=slider('studio-pa-volume'),paConnections=element('p','fine','0 listeners');paPanel.append(paTitle,paText,label('Connection mode',connectionSelect),element('p','fine','Direct is best for live speech. Compatibility relay works on restrictive networks, but adds delay and uses hosting bandwidth.'),paButtons,label('PA master volume',paVolume),paConnections);
 head.append(paPanel);conductor.prepend(head);
 const samplePanel=element('section','panel studio-samples');samplePanel.id='studio-samples';
 const sampleHeader=element('div','studio-heading');sampleHeader.append(element('div','eyebrow','STARTER MUSIC'),element('h2','','Choose a sample'),element('p','fine','Original arrangements, ready to load. Choose Orchestra for separate instruments or Party speakers for a full ensemble mix.'));
 const sampleCards=element('div','studio-preset-grid');samplePanel.append(sampleHeader,sampleCards);head.after(samplePanel);
 let catalogKey='',sampleButtons=[];
 function renderSamples(){
  const items=state.samples||[],key=items.map(x=>x.id).join('|');
  if(key!==catalogKey){
   catalogKey=key;sampleButtons=items.map(item=>{
    const card=button('','studio-preset studio-sample');card.id='sample-'+item.id;
    card.append(element('span','studio-preset-icon',item.icon),element('strong','',item.title),element('span','studio-preset-description',item.description),element('span','studio-preset-tag',item.theme+' · '+Math.round(item.duration)+'s · '+item.channels+' parts'));
    card.onclick=()=>{if(state.mode!=='rehearsal'&&state.sampleId!==item.id&&!confirm('Replace the current arrangement with '+item.title+'?'))return;safe('sample',{id:item.id}).catch(()=>{})};
    return [card,item.id]
   });
   sampleCards.replaceChildren(...sampleButtons.map(([b])=>b));
  }
  for(const [b,id] of sampleButtons){b.disabled=!online||state.transport.playing||state.pa.active;b.setAttribute('aria-pressed',String(state.sampleId===id))}
 }

 // Turntable decoration is tied to the real music transport, never to invented audio.
 const transport=conductor.querySelector('.transport');transport.classList.add('studio-deck');
 const platter=element('div','studio-platter');platter.setAttribute('aria-hidden','true');
 const disc=element('div','studio-disc');disc.append(element('i','studio-disc-ring'),element('i','studio-disc-ring'),element('i','studio-disc-ring'),element('span','studio-disc-label','SYNC'));
 const arm=element('div','studio-tonearm');platter.append(disc,arm);transport.querySelector('.time').before(platter);
 const deckLabel=element('div','studio-deck-label');deckLabel.append(element('span','','DECK A'),element('span','','ROOM TRANSPORT'));platter.before(deckLabel);
 const paSpeaker=element('section','panel studio-listener');paSpeaker.id='studio-pa-listener';paSpeaker.hidden=true;
 paSpeaker.append(element('div','eyebrow','LIVE PA MODE'),element('div','studio-mic-orb','🎙'),element('h2','','Live speaker'),element('p','fine','Listen to the conductor’s microphone. Your own microphone is never used.'));
 const listenerStatus=element('div','tag','WAITING');listenerStatus.id='studio-listener-status';
 const listen=button('Enable live speaker','primary');listen.id='studio-listen';
 const leave=button('Mute this speaker');leave.id='studio-listen-mute';
 const localVolume=slider('studio-local-pa-volume',65);
 paSpeaker.append(listenerStatus,listen,leave,label('My PA volume',localVolume),element('p','fine','For less feedback, keep the microphone away from the phones and raise volume gradually.'));speaker.prepend(paSpeaker);
 const css=element('style');css.textContent=`
.studio-samples{margin-bottom:18px;padding:20px}.studio-presets{margin-bottom:18px;padding:20px;border:1px solid #423659;background:linear-gradient(145deg,#252037,#12121d 70%)}.studio-heading h2{margin:0}.studio-heading p{margin:4px 0 16px}.studio-preset-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.studio-preset{display:flex;flex-direction:column;align-items:flex-start;white-space:normal;text-align:left;padding:16px;min-height:140px;border:1px solid #3b3651;border-radius:14px;background:#191927;color:#fdfbff;gap:7px;cursor:pointer}.studio-preset:hover{border-color:#b299f5}.studio-preset[aria-pressed=true]{background:linear-gradient(145deg,#423366,#25243a);border-color:#b39cf5;box-shadow:0 0 0 1px #b39cf555}.studio-preset:disabled{opacity:.5}.studio-preset-icon{font-size:24px}.studio-preset strong{font-size:17px}.studio-preset-description{color:#cdc7da;font-size:12px;font-weight:400;line-height:1.45}.studio-preset-tag{margin-top:auto;font-size:9px;font-weight:700;letter-spacing:.14em;color:#c5bcff}.studio-routing{margin-top:14px;display:flex;gap:14px;align-items:end}.studio-routing>.studio-label{flex:1}.studio-routing>p{flex:2;margin:0}.studio-label{display:flex;flex-direction:column;gap:6px;color:var(--muted);font-size:13px;font-weight:600;min-width:0}.studio-label select{width:100%;padding:8px;border-radius:9px;background:#11111d;border:1px solid #4e4668;color:#fff}.studio-label input[type=range]{width:100%;accent-color:#ae92fe}.studio-pa{margin-top:16px;padding:15px;border:1px solid #4a3d61;border-radius:14px;background:#161321}.studio-pa-head{display:flex;align-items:center;gap:12px;justify-content:space-between}.studio-pa-head h3{margin:0}.studio-pa-buttons{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.studio-pa .tag{font-size:11px}.studio-pa-status{color:#fff}.studio-deck{overflow:hidden;position:relative;background:linear-gradient(145deg,#201e32,#151523)!important}.studio-deck-label{display:flex;justify-content:space-between;color:#b5a7dc;font-size:10px;letter-spacing:.12em;margin:14px 0 5px}.studio-platter{position:relative;min-height:172px;display:flex;align-items:center;justify-content:center;border-radius:16px;background:radial-gradient(ellipse at center,#393146aa,#141622 67%);border:1px solid #343143;margin-bottom:10px;overflow:hidden}.studio-disc{height:146px;width:146px;border-radius:50%;position:relative;background:repeating-radial-gradient(circle,#1b1b25 0,#1b1b25 3px,#31303e 4px,#181820 5px);border:4px solid #4b465c;box-shadow:0 5px 20px #0009;display:grid;place-items:center}.studio-disc:after{content:'';position:absolute;inset:11px;border:1px solid #9c79e1aa;border-radius:50%;border-top-color:#e3b9fc}.studio-disc-label{height:51px;width:51px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:850;letter-spacing:.1em;color:#241936;background:#b69aff;border:4px solid #46346f}.studio-disc-ring{display:none}.studio-tonearm{position:absolute;top:18px;right:calc(50% - 117px);height:83px;width:8px;border-radius:12px;background:linear-gradient(#726d85,#a49bb8);transform-origin:50% 7px;transform:rotate(23deg);box-shadow:0 2px 4px #0008}.studio-tonearm:before{content:'';width:20px;height:20px;background:#574b69;border:3px solid #9085ad;border-radius:50%;position:absolute;top:-7px;left:-6px}.studio-tonearm:after{content:'';position:absolute;bottom:0;width:18px;height:10px;border-radius:3px;background:#bda2ef;left:-4px}.studio-listener{text-align:center;padding:26px;display:flex;flex-direction:column;gap:14px;align-items:center;background:linear-gradient(150deg,#34284c,#141520)}.studio-listener .studio-label{width:min(100%,300px);text-align:left}.studio-listener .studio-mic-orb{font-size:64px;line-height:1}.studio-listener button{width:min(100%,300px)}.studio-listener .tag{white-space:normal}.studio-listener .fine{max-width:350px}.studio-pa-meter{height:5px;background:#2d2941;border-radius:5px}
@media(max-width:600px){.studio-presets{padding:15px}.studio-preset-grid{grid-template-columns:1fr}.studio-preset{min-height:0;display:grid;grid-template-columns:32px 1fr;gap:5px 10px}.studio-preset-icon{grid-row:1/4;align-self:center}.studio-preset-description,.studio-preset-tag{grid-column:2}.studio-routing{display:block}.studio-routing>p{margin-top:6px}.studio-platter{min-height:145px}.studio-disc{width:120px;height:120px}.studio-tonearm{height:68px;right:calc(50% - 95px)}}@media(prefers-reduced-motion:reduce){.studio-disc{transform:none!important}}
`;document.head.append(css);
 let state=null,me=null,online=false,selectedPA=false,stream=null,starting=false,stopping=false,ctx=null,output=null,localMuted=false,requested=false,requestedVersion=-1,listenerEpoch=-1,receiver=null,gain=null;
 const peers=new Map(),pending=new Map();
 let captureCtx=null,captureSource=null,captureNode=null,relaySending=false,relayLast=-1,relayHeard=false;const relaySources=new Set();
 const isHost=()=>me?.role==='conductor';
 const currentVersion=()=>state?.pa?.version;
 async function safe(op,values={}){try{return await command(op,values)}catch(e){toast(e.message||'Unable to complete that action.');throw e}}
 function selectMode(mode){
  selectedPA=false;
  if(state?.pa?.active){toast('Stop the microphone before switching modes.');return}
  safe('routing',{mode,partId:mode==='unison'?(state.routing.partId||state.parts[0]?.id||null):null}).catch(()=>{});
  render();
 }
 orchestra.onclick=()=>selectMode('split');party.onclick=()=>selectMode('unison');live.onclick=()=>{selectedPA=true;render()};
 partSelect.onchange=()=>safe('routing',{mode:'unison',partId:partSelect.value}).catch(()=>{});
 autoBalance.onchange=()=>safe('balance',{enabled:autoBalance.checked}).catch(()=>{});
 const stopTracks=()=>{if(stream){for(const t of stream.getTracks())t.stop();stream=null}};
 const closePeer=p=>{if(!p)return;clearTimeout(p.timeout);p.pc.onicecandidate=p.pc.ontrack=p.pc.onconnectionstatechange=null;try{p.pc.close()}catch{}};
 function clearPeers(){for(const s of relaySources)try{s.stop()}catch{}relaySources.clear();relayLast=-1;relayHeard=false;for(const p of peers.values())closePeer(p);peers.clear();pending.clear();if(receiver){closePeer(receiver);receiver=null}if(output){try{output.disconnect()}catch{}output=null}if(gain){try{gain.disconnect()}catch{}gain=null}}
 function stopCapture(){if(captureSource)try{captureSource.disconnect()}catch{}if(captureNode){captureNode.port.onmessage=null;try{captureNode.disconnect()}catch{}}captureSource=captureNode=null;if(captureCtx)captureCtx.close().catch(()=>{});captureCtx=null;relaySending=false}
 function emergencyStop(){stopTracks();stopCapture();clearPeers()}
 async function startRelay(){
  if(!captureCtx?.audioWorklet||!stream)throw Error('This browser does not support compatibility relay capture. Try direct mode.');
  await captureCtx.audioWorklet.addModule('/pa-capture.js');
  captureSource=captureCtx.createMediaStreamSource(stream);captureNode=new AudioWorkletNode(captureCtx,'pa-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
  const silent=captureCtx.createGain();silent.gain.value=0;captureSource.connect(captureNode).connect(silent).connect(captureCtx.destination);
  captureNode.port.onmessage=e=>{if(!state?.pa?.active||state.pa.muted||state.pa.connection!=='relay'||relaySending||!online)return;relaySending=true;sendAudio(e.data,currentVersion()).catch(err=>console.warn('PA relay:',err.message)).finally(()=>{relaySending=false})};
 }
 async function disableMic(){
  if(stopping)return;stopping=true;emergencyStop();render();
  try{await safe('paStop')}catch{}finally{stopping=false;render()}
 }
 micStart.onclick=async()=>{
  if(starting||stream||!online)return;
  if(state.transport.playing&&!confirm('Pause music and switch to live microphone?'))return;
  if(!navigator.mediaDevices?.getUserMedia||(!window.RTCPeerConnection&&connectionSelect.value==='direct')){toast('Microphone streaming requires a supported browser on HTTPS.');return}
  starting=true;render();
  const connection=connectionSelect.value;
  try{
   if(connection==='relay'){const C=window.AudioContext||window.webkitAudioContext;captureCtx=new C();await captureCtx.resume()}
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},video:false});
   if(!online){emergencyStop();throw Error('Disconnected. Try again.')}
   for(const track of stream.getAudioTracks()){track.onended=()=>{if(stream)disableMic()}}
   if(connection==='relay')await startRelay();
   await safe('paStart',{connection});
  }catch(e){emergencyStop();toast('Microphone not started: '+(e.message||'Permission unavailable.'))}
  finally{starting=false;render()}
 };
 micStop.onclick=disableMic;
 micMute.onclick=async()=>{if(!state?.pa?.active||!stream)return;const muted=!state.pa.muted;if(muted)for(const t of stream.getAudioTracks())t.enabled=false;try{await safe('paMute',{muted});if(!muted&&stream)for(const t of stream.getAudioTracks())t.enabled=true}catch{}};
 paVolume.onchange=()=>safe('paLevel',{level:Number(paVolume.value)/100}).catch(()=>{});
 // Public STUN helps establish peer-to-peer links outside the same LAN. No TURN/relay or recording.
 const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'}]};
 function send(to,p,kind,payload){return signal({to,version:p.version,callId:p.callId,kind,payload}).catch(e=>{if(state?.pa?.active&&p.version===currentVersion())console.warn('PA signaling:',e.message)})}
 function newPeer(to,version,callId){
  const pc=new RTCPeerConnection(rtcConfig),p={pc,to,version,callId,queue:[],connected:false};
  pc.onicecandidate=e=>{if(e.candidate)send(to,p,'candidate',e.candidate.toJSON())};
  pc.onconnectionstatechange=()=>{
   p.connected=pc.connectionState==='connected';if(p.connected){clearTimeout(p.timeout);p.failed=false}
   if(pc.connectionState==='failed'){p.failed=true;listenerStatus.textContent='CONNECTION FAILED · RETRY'}
   render();
  };
  p.timeout=setTimeout(()=>{if(!p.connected){p.failed=true;render()}},15000);return p;
 }
 async function offer(to){
  if(!stream||peers.has(to)||!state?.pa?.active)return;
  const p=newPeer(to,currentVersion(),crypto.randomUUID());peers.set(to,p);
  try{
   for(const t of stream.getAudioTracks())p.pc.addTrack(t,stream);
   await p.pc.setLocalDescription(await p.pc.createOffer());if(peers.get(to)!==p)return;
   await send(to,p,'offer',p.pc.localDescription.toJSON());
  }catch(e){closePeer(p);peers.delete(to);console.warn('Live PA connection:',e.message)}
 }
 async function candidates(p){if(!p.pc.remoteDescription)return;for(const item of p.queue.splice(0))try{await p.pc.addIceCandidate(item)}catch(e){console.warn('ICE candidate:',e.message)}}
 function updateGain(){
  if(!gain||!ctx)return;const pa=state?.pa;
  const v=pa?.active&&!pa.muted&&!localMuted?Number(localVolume.value)/100*pa.level:0;
  gain.gain.setTargetAtTime(Math.min(1,Math.max(0,v)),ctx.currentTime,.03);
 }
 async function ensureContext(){
  if(!ctx){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Audio output is not supported.');ctx=new C()}
  await ctx.resume();if(ctx.state!=='running')throw Error('Tap Enable live speaker again.');
 }
 async function reportReady(){
  if(!online||!state?.pa?.active||!requested||requestedVersion===currentVersion())return;
  requestedVersion=currentVersion();
  try{await safe('paReady',{ready:true,version:requestedVersion})}catch{requestedVersion=-1}
 }
 listen.onclick=async()=>{
  try{
   await ensureContext();
   if(receiver){closePeer(receiver);receiver=null}
   if(requested&&state?.pa?.active){
    await safe('paReady',{ready:false,version:currentVersion()});
   }
   requested=true;requestedVersion=-1;localMuted=false;
   await reportReady();render();
  }catch(e){toast(e.message)}
 };
 leave.onclick=()=>{localMuted=!localMuted;updateGain();render()};localVolume.oninput=updateGain;
 function attachRemote(e,p){
  if(receiver!==p||!ctx||!e.track)return;
  if(output)try{output.disconnect()}catch{}
  if(gain)try{gain.disconnect()}catch{}
  const media=e.streams[0]||new MediaStream([e.track]);
  output=ctx.createMediaStreamSource(media);gain=ctx.createGain();gain.gain.value=0;output.connect(gain).connect(ctx.destination);updateGain();render();
 }
 async function receive(d){
  if(!online||!state?.pa?.active||state.pa.connection!=='direct'||d.version!==currentVersion())return;
  try{
   if(isHost()){
    const p=peers.get(d.from);if(!p||p.callId!==d.callId)return;
    if(d.kind==='answer'){await p.pc.setRemoteDescription(d.payload);await candidates(p)}
    else if(d.kind==='candidate'){p.queue.push(d.payload);await candidates(p)}
    return;
   }
   if(!requested||d.from!==state.hostId)return;
   if(d.kind==='candidate'&&(!receiver||receiver.callId!==d.callId)){
    if(pending.size<8){const q=pending.get(d.callId)||[];if(q.length<32)q.push(d.payload);pending.set(d.callId,q)}return
   }
   if(d.kind==='offer'){
    closePeer(receiver);
    const p=newPeer(d.from,d.version,d.callId);receiver=p;p.queue=pending.get(d.callId)||[];pending.clear();p.pc.ontrack=e=>attachRemote(e,p);
    await p.pc.setRemoteDescription(d.payload);await candidates(p);await p.pc.setLocalDescription(await p.pc.createAnswer());if(receiver===p)await send(d.from,p,'answer',p.pc.localDescription.toJSON());
   }else if(d.kind==='candidate'&&receiver?.callId===d.callId){receiver.queue.push(d.payload);await candidates(receiver)}
  }catch(e){console.warn('Live PA:',e.message);toast('Live audio connection failed. Tap Enable live speaker to retry.')}
 }
 function receiveRelay(d){
  if(isHost()||!requested||!ctx||ctx.state!=='running'||!online||!state?.pa?.active||state.pa.connection!=='relay'||d.version!==currentVersion()||d.seq<=relayLast)return;
  relayLast=d.seq;
  try{
   const raw=atob(d.pcm);if(raw.length!==3200)return;
   const buffer=ctx.createBuffer(1,1600,16000),pcm=buffer.getChannelData(0);
   for(let i=0;i<pcm.length;i++){let x=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(x&32768)x-=65536;pcm[i]=x/32768}
   if(!gain){gain=ctx.createGain();gain.gain.value=0;gain.connect(ctx.destination);updateGain()}
   const wait=(d.at-clock())/1000-(ctx.outputLatency||ctx.baseLatency||0);
   if(wait<-.095)return;const s=ctx.createBufferSource();s.buffer=buffer;s.connect(gain);relaySources.add(s);s.onended=()=>relaySources.delete(s);s.start(ctx.currentTime+Math.max(.005,wait),Math.max(0,-wait));
   if(!relayHeard){relayHeard=true;render()}
  }catch(e){console.warn('PA relay playback:',e.message)}
 }
 function sync(s,user,connected){
  state=s;me=user;online=connected;if(!state||!me)return;
  if(isHost()){
   if(!online){emergencyStop()}
   if(!s.pa.active&&!starting&&!stopping){emergencyStop()}
   if(s.pa.active&&stream&&online){
    for(const t of stream.getAudioTracks())t.enabled=!s.pa.muted;
    const listeners=new Set(s.members.filter(m=>m.role==='speaker'&&m.connected&&m.paReady).map(m=>m.id));
    for(const [id,p] of peers)if(!listeners.has(id)||p.version!==s.pa.version){closePeer(p);peers.delete(id)}
    if(s.pa.connection==='direct')for(const id of listeners)offer(id);
   }else if(s.pa.active&&online&&!stream&&!starting&&!stopping){disableMic()}
  }else{
   if(!s.pa.active||!online){clearPeers();requestedVersion=-1;listenerEpoch=-1}
   else if(s.pa.version!==listenerEpoch){clearPeers();listenerEpoch=s.pa.version;requestedVersion=-1}
   if(s.pa.active&&online&&requested)reportReady();
   updateGain();
  }
  render();
 }
 function render(){
  if(!state||!me)return;
  const pa=state.pa||{active:false,muted:true,level:.65},host=isHost(),routingMode=state.routing?.mode||'split';
  if(host){
   renderSamples();autoBalance.checked=!!state.balance;autoBalance.disabled=!online;const paSelected=selectedPA||pa.active;
   orchestra.setAttribute('aria-pressed',String(!paSelected&&routingMode==='split'));
   party.setAttribute('aria-pressed',String(!paSelected&&routingMode==='unison'));
   live.setAttribute('aria-pressed',String(paSelected));
   orchestra.disabled=party.disabled=!online||state.transport.playing||pa.active;
   partSelect.disabled=!online||state.transport.playing||pa.active;
   routing.hidden=paSelected||routingMode!=='unison';
   const value=state.routing?.partId||state.parts[0]?.id||'';
   if(partSelect.options.length!==state.parts.length||[...partSelect.options].some((o,i)=>o.value!==state.parts[i].id)){partSelect.replaceChildren(...state.parts.map(p=>new Option(p.name,p.id)))}
   partSelect.value=value;routingHelp.textContent='All connected phones will play this exact part together. Pause playback to choose another part.';
   paPanel.hidden=!paSelected;micStart.disabled=!online||starting||pa.active||!!stream;
   micStart.textContent=starting?'Requesting microphone…':'🎙 Start microphone';micMute.disabled=!pa.active||!stream;micStop.disabled=!pa.active&&!stream;
   micMute.textContent=pa.muted?'Unmute mic':'Mute mic';paTag.textContent=pa.active?(pa.muted?'MIC MUTED':'● MIC LIVE'):'MIC OFF';
   paTag.classList.toggle('is-ready',pa.active&&!pa.muted);
   if(document.activeElement!==paVolume)paVolume.value=String(Math.round(pa.level*100));
   connectionSelect.disabled=pa.active||starting;if(pa.active)connectionSelect.value=pa.connection;
   paConnections.textContent=(pa.connection==='relay'&&pa.active?state.members.filter(m=>m.role==='speaker'&&m.connected&&m.paReady).length:[...peers.values()].filter(p=>p.connected).length)+'/'+state.members.filter(m=>m.role==='speaker'&&m.connected).length+' listeners connected · No microphone monitoring on conductor.'+([...peers.values()].some(p=>p.failed)?' Direct connection stalled: stop and select Compatibility relay.':'');
  }else{
   paSpeaker.hidden=!pa.active;
   const music=speaker.querySelector('.speaker-panel');if(music)music.hidden=pa.active;
   listenerStatus.textContent=!online?'RECONNECTING':(receiver?.connected||relayHeard)?(pa.muted?'CONDUCTOR MUTED':localMuted?'LOCAL MUTE':'● LIVE AUDIO'):receiver?.failed?'CONNECTION FAILED · RETRY':requested?'CONNECTING…':'READY TO LISTEN';
   listenerStatus.classList.toggle('is-ready',!!(receiver?.connected||relayHeard)&&!localMuted&&!pa.muted);
   listen.textContent=requested?'Reconnect live speaker':'Enable live speaker';listen.disabled=!!receiver?.connected||relayHeard;
   leave.textContent=localMuted?'Unmute this speaker':'Mute this speaker';leave.disabled=!requested;
  }
 }
 function draw(pos,playing){if(isHost())disc.style.transform='rotate('+((pos*35)%360)+'deg)'}
 return {sync,receive,receiveRelay,draw,shutdown:emergencyStop};
}
