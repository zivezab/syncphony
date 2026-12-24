import { planPlayback, transportPosition } from './timing.js';
const $=id=>document.getElementById(id);
const qs=new URLSearchParams(location.search);
const fmt=s=>{s=Math.max(0,Math.floor(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
let me=null,state=null,events=null,online=false,offset=0,rtt=0,syncing=false,clockSamples=[],toastTimer;
let ac=null,gain=null,source=null,buffer=null,bufferPart=null,loading=0,enabled=false,trim=0,localVolume=1,scheduledKey='',scheduledAt=0,scheduledPosition=0,scheduledContext=0,silent=false;
const epoch=()=>performance.timeOrigin+performance.now();
const serverNow=()=>epoch()+offset;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const icons=['♫','♬','♩','◉','✦','◆','◎','✧'];
const member=()=>state?.members.find(m=>m.id===me?.id);
const currentPart=()=>state?.parts.find(p=>p.id===member()?.assignment);
const roomApi=(p='')=>'/api/rooms/'+me.code+(p?'/'+p:'');
function say(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500)}
async function api(url,config={}){
 const response=await fetch(url,{cache:'no-store',...config,headers:{...(me?{Authorization:'Bearer '+me.token}:{}),...(config.headers||{})}});
 let result;try{result=await response.json()}catch{throw Error('Server did not respond correctly.')}
 if(!response.ok)throw Error(result.error||'Connection failed.');return result;
}
const post=(url,data)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const action=(op,values={})=>post(roomApi('action'),{op,...values}).catch(e=>say(e.message));
function node(tag,className,text){const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n}
function control(text,fn,disabled=false){const b=node('button','secondary',text);b.disabled=disabled;b.addEventListener('click',fn);return b}
function slider(value,fn){const input=node('input');input.type='range';input.min=0;input.max=1;input.step=.02;input.value=value;input.addEventListener('change',()=>fn(Number(input.value)));return input}
function syncStatus(){
 $('nav-status').textContent=online?'● CONNECTED':'◌ RECONNECTING';
 $('nav-status').classList.toggle('is-ready',online);
 if(!online&&me)stopAudio();
}
function getStored(code){try{return JSON.parse(sessionStorage.getItem('syncphony:'+code)||'null')}catch{return null}}
function persist(){try{sessionStorage.setItem('syncphony:'+me.code,JSON.stringify(me))}catch{}}
async function enter(mode){
 const name=$('nickname').value.trim()||'';
 const code=$('code').value.trim().toUpperCase();
 if(mode==='join'&&!/^[A-F0-9]{8}$/.test(code)){say('Enter the 8-character room code.');return}
 $('create').disabled=$('join').disabled=true;
 try{
  const result=mode==='create'?await post('/api/rooms',{name}):await post('/api/rooms/'+code+'/join',{name});
  me={code:result.code,token:result.token,id:result.id,role:result.role};
  persist();history.replaceState({},'',location.pathname+'?room='+me.code);openRoom(result.state);
 }catch(e){say(e.message)}finally{$('create').disabled=$('join').disabled=false}
}
$('create').onclick=()=>enter('create');$('join').onclick=()=>enter('join');
$('code').addEventListener('keydown',e=>{if(e.key==='Enter')enter('join')});
$('code').value=qs.get('room')?.toUpperCase()||'';
async function synchronize(){
 if(syncing)return;syncing=true;const samples=[];
 try{
  for(let i=0;i<4;i++){const sent=epoch();const v=await api('/api/time');const got=epoch();samples.push({offset:v.serverNow-(sent+got)/2,rtt:got-sent});if(i<3)await sleep(40)}
  samples.sort((a,b)=>a.rtt-b.rtt);const best=samples[0];
  clockSamples=(clockSamples.concat(best)).slice(-3);const sorted=[...clockSamples].sort((a,b)=>a.offset-b.offset);
  offset=sorted[Math.floor(sorted.length/2)].offset;rtt=best.rtt;
  $('latency').textContent='Network round trip: '+Math.round(rtt)+' ms · device correction '+trim+' ms';
 }catch{}finally{syncing=false}
}
function openRoom(s){
 $('welcome').hidden=true;$('room').hidden=false;$('room-code').textContent=me.code;
 const host=me.role==='conductor';$('conductor').hidden=!host;$('speaker').hidden=host;
 $('role-label').textContent=host?'CONDUCTOR PODIUM':'ORCHESTRA SPEAKER';$('room-heading').textContent=host?'Your ensemble':"You're in the orchestra";
 $('role-sub').textContent=host?'Assign parts, check readiness and conduct every device.':'Your device plays only the conductor’s assigned part.';
 accept(s);connect();synchronize();
}
function connect(){
 events?.close();events=new EventSource(roomApi('events')+'?token='+encodeURIComponent(me.token));
 events.onopen=()=>{online=true;syncStatus();synchronize();if(enabled&&me.role==='speaker')prepare()};
 events.onmessage=e=>{try{online=true;accept(JSON.parse(e.data));syncStatus()}catch(err){console.error(err)}};
 events.onerror=()=>{online=false;syncStatus();if(me) $('speaker-status').textContent='RECONNECTING'};
}
function accept(s){
 if(state&&s.revision<state.revision)return;
 const old=member()?.assignment;state=s;
 if(me.role==='conductor')renderHost();else{
  renderSpeaker();
  if(old!==member()?.assignment||bufferPart!==currentPart()?.id)prepare();
  else applyTransport();
 }
}
function renderHost(){
 const {parts,members,transport}=state;
 const speakers=members.filter(m=>m.role==='speaker'),connected=speakers.filter(m=>m.connected),ready=connected.filter(m=>m.ready);
 const covered=new Set(ready.map(m=>m.assignment).filter(Boolean));
 $('ready-count').textContent=ready.length+'/'+connected.length;
 $('ready-bar').style.width=(connected.length?ready.length/connected.length*100:0)+'%';
 $('covered').textContent=covered.size+'/'+parts.length;$('connected-count').textContent=connected.length;
 $('readiness-help').textContent=!connected.length?'Share the room invite and have each device join.':covered.size<parts.length?'Some parts have no ready speaker yet. Invite more devices or reassign parts.':'All sections have a ready speaker.';
 $('play').disabled=!online||transport.playing||!ready.length||!parts.length;
 $('pause').disabled=!transport.playing;$('stop').disabled=!transport.playing&&transport.position===0;
 $('seek').max=state.duration;$('master').value=state.master;$('master-out').textContent=Math.round(state.master*100)+'%';$('bpm').value=state.bpm;
 $('add-parts').disabled=transport.playing||parts.filter(p=>!p.demo).length>=8;$('rehearsal').disabled=transport.playing||state.mode==='rehearsal';$('auto-assign').disabled=transport.playing||!speakers.length;
 $('parts-help').textContent=state.mode==='rehearsal'?'Silent rehearsal: four visual instrument sections. To hear a performance, upload time-aligned instrument stems that you have permission to share.':'Uploaded stems are aligned at 0:00. Only assigned speakers receive their part. Raise or mute each instrument here.';
 const pfrag=document.createDocumentFragment();
 parts.forEach((p,i)=>{
  const card=node('div','part'),head=node('div','part-head'),icon=node('span','part-icon',icons[i%icons.length]);icon.style.background=p.color;
  const info=node('div');info.append(node('strong','',p.name),node('div','sub',speakers.filter(m=>m.assignment===p.id&&m.connected).length+' speakers · '+(p.demo?'visual only':fmt(p.duration))));
  head.append(icon,info);card.append(head);
  const label=node('label','','Mix');label.append(slider(p.volume,value=>action('part',{id:p.id,volume:value})));card.append(label);
  const b=node('div','part-buttons');b.append(control(p.muted?'Unmute':'Mute',()=>action('part',{id:p.id,muted:!p.muted})));
  if(!p.demo)b.append(control('Remove',()=>{if(confirm('Remove this stem from the room?'))action('remove',{id:p.id})},transport.playing));
  card.append(b);pfrag.append(card)
 });
 $('parts').replaceChildren(pfrag);
 const frag=document.createDocumentFragment();
 for(const m of speakers){
  const row=node('div','speaker-row'),name=node('div');name.append(node('strong','',m.name),node('small','',m.connected?(m.latency===undefined?'Connected':Math.round(m.latency)+' ms RTT'):'Disconnected'));
  const select=node('select');select.setAttribute('aria-label','Assign part to '+m.name);select.add(new Option('Unassigned',''));for(const p of parts)select.add(new Option(p.name,p.id));select.value=m.assignment||'';select.disabled=state.transport.playing;select.onchange=()=>action('speaker',{id:m.id,assignment:select.value||null});
  const status=node('span','tag '+(m.connected&&m.ready?'is-ready':''),m.connected?(m.ready?'READY':'NOT READY'):'OFFLINE');
  const vol=slider(m.volume,value=>action('speaker',{id:m.id,volume:value}));vol.setAttribute('aria-label','Volume for '+m.name);row.append(name,select,status,vol);frag.append(row)
 }
 $('speakers').replaceChildren(frag);$('empty').hidden=speakers.length!==0;
}
function renderSpeaker(){
 const p=currentPart(),m=member();
 $('assignment').textContent=p?.name||'Awaiting assignment';
 $('speaker-orb').style.borderColor=p?.color||'#a78bfa';
 $('orb-icon').textContent=p?icons[state.parts.indexOf(p)%icons.length]:'♫';
 $('speaker-status').textContent=!online?'RECONNECTING':m?.ready?'READY':enabled?'PREPARING':'NOT READY';
 $('speaker-status').classList.toggle('is-ready',!!(online&&m?.ready));
 $('speaker-instructions').textContent=p?.demo?'Silent rehearsal. Watch the conductor’s shared timeline. Upload real instrument stems from the conductor screen for audio.':p?'Only your assigned instrument will play. Keep this tab open.':'Wait for the conductor to assign a part.';
 $('enable').textContent=enabled?'Playback enabled':'Enable playback';
 $('enable').disabled=enabled&&!!m?.ready;
 $('enable').hidden=enabled&&!!m?.ready;
}
function getAC(){if(!ac){const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)throw Error('Web Audio is not supported in this browser.');ac=new AudioContext();gain=ac.createGain();gain.connect(ac.destination)}return ac}
$('enable').onclick=async()=>{
 try{const p=currentPart();if(!p){say('Wait for your part assignment.');return}
  const ctx=getAC();await ctx.resume();if(ctx.state!=='running'&&!p.demo)throw Error('Tap Enable playback again to unlock audio.');
  enabled=true;await synchronize();await prepare();
 }catch(e){enabled=false;say('Unable to enable playback: '+e.message);renderSpeaker()}
};
async function prepare(){
 if(!enabled||!me||me.role!=='speaker')return;
 const p=currentPart(),m=member();
 if(!p||!m||!online){stopAudio();buffer=null;bufferPart=null;return}
 if(p.id===bufferPart&&(p.demo||buffer)){
  if(!m.ready)await action('ready',{assignment:p.id,ready:true,latency:rtt});
  applyTransport();return;
 }
 if(p.id===silent)return;silent=p.id;
 const request=++loading;stopAudio();buffer=null;bufferPart=null;
 $('speaker-status').textContent='LOADING PART';
 try{
  if(!p.demo){
   const ctx=getAC();if(ctx.state!=='running')await ctx.resume();
   if(ctx.state!=='running')throw Error('Tap Enable playback again to unlock audio.');
   const resp=await fetch(roomApi('audio/'+p.id),{headers:{Authorization:'Bearer '+me.token},cache:'no-store'});
   if(!resp.ok)throw Error('Unable to load your assigned stem.');
   const decoded=await ctx.decodeAudioData(await resp.arrayBuffer());
   if(request!==loading||currentPart()?.id!==p.id)return;
   buffer=decoded;
  }
  if(request!==loading||currentPart()?.id!==p.id)return;
  bufferPart=p.id;await action('ready',{assignment:p.id,ready:true,latency:rtt});
  applyTransport();
 }catch(e){if(request===loading){enabled=false;buffer=null;bufferPart=null;say(e.message);renderSpeaker()}}
 finally{if(silent===p.id)silent=false}
}
function clearSource(at){
 if(source){try{source.stop(at??0)}catch{}source=null}
 scheduledKey='';
}
function stopAudio(){clearSource()}
function outputLatency(){return clamp((ac?.baseLatency||0)+(ac?.outputLatency||0),0,.25)}
function clamp(v,l,h){return Math.min(h,Math.max(l,v))}
function setGain(){
 if(!gain||!ac)return;
 const p=currentPart(),m=member();
 const value=p&&!p.muted?state.master*p.volume*(m?.volume??1)*localVolume:0;
 gain.gain.setTargetAtTime(clamp(value,0,1),ac.currentTime,.04);
}
function applyTransport(force=false){
 if(!state||!me||me.role!=='speaker')return;
 setGain();
 const t=state.transport,p=currentPart();
 if(!p||p.demo||!buffer||bufferPart!==p.id||!enabled||!online||!ac||ac.state!=='running'){stopAudio();return}
 const key=t.version+':'+p.id+':'+trim;
 if(!t.playing){
  if(source){const stopAt=ac.currentTime+Math.max(0,(t.at-serverNow())/1000-outputLatency()+trim/1000);clearSource(stopAt)}
  return;
 }
 if(!force&&scheduledKey===key)return;
 const {wallAt,contextAt:ctxAt,position:offsetSec}=planPlayback({transport:t,serverNow:serverNow(),contextNow:ac.currentTime,outputLatency:outputLatency(),correctionMs:trim});
 clearSource(ctxAt);
 if(offsetSec>=buffer.duration){scheduledKey=key;return}
 const next=ac.createBufferSource();next.buffer=buffer;next.connect(gain);
 next.start(ctxAt,offsetSec);source=next;scheduledKey=key;scheduledAt=wallAt;scheduledPosition=offsetSec;scheduledContext=ctxAt;
 next.onended=()=>{if(source===next)source=null};
}
$('local-volume').oninput=()=>{localVolume=Number($('local-volume').value);setGain()};
$('trim').oninput=()=>{$('trim-value').textContent=$('trim').value+' ms'};
$('trim').onchange=()=>{trim=Number($('trim').value);applyTransport(true)};
function drawClock(){
 if(state&&me){
  const t=state.transport,n=serverNow();
  const pos=transportPosition(t,n,state.duration),running=t.playing&&n>=t.at,remaining=Math.max(0,t.at-n);
  const label=t.playing?(running?'PLAYING':'STARTING'):t.position?'PAUSED':'STOPPED';
  if(me.role==='conductor'){
   $('clock').textContent=fmt(pos);$('total').textContent='/ '+fmt(state.duration);
   $('transport-badge').textContent=label;$('transport-badge').classList.toggle('is-ready',running);
   $('countdown').textContent=t.playing&&remaining>0?Math.ceil(remaining/1000)+'…':'';
   $('progress').style.width=100*pos/state.duration+'%';
   if(document.activeElement!==$('seek'))$('seek').value=pos;
   $('play').disabled=!online||t.playing||!state.members.some(m=>m.role==='speaker'&&m.connected&&m.ready&&m.assignment);
  }else{
   $('speaker-clock').textContent=fmt(pos);$('speaker-countdown').textContent=t.playing?(remaining>0?'Starting in '+Math.ceil(remaining/1000)+'…':'Playing with the orchestra'):'Waiting for conductor';
   $('speaker-progress').style.width=100*pos/state.duration+'%';
   $('speaker-orb').classList.toggle('playing',running&&enabled&&!!member()?.ready);
   const beat=(pos*state.bpm/60)%1;
   $('speaker-orb').style.transform=running?'scale('+(1+.045*(1-beat))+')':'';
  }
 }
 requestAnimationFrame(drawClock);
}
requestAnimationFrame(drawClock);
setInterval(()=>{if(me){synchronize();if(enabled&&me.role==='speaker'&&state?.transport.playing&&source&&ac?.state==='running'){
 // A device audio clock may drift from wall time. Re-anchor only when error is
 // material, avoiding constant audible rescheduling.
 const expected=state.transport.position+(serverNow()-state.transport.at)/1000;
 const effective=scheduledPosition+(ac.currentTime-scheduledContext)-outputLatency()+trim/1000;
 if(Math.abs(expected-effective)>.085&&serverNow()>scheduledAt+1500)applyTransport(true);
}}},12000);
$('play').onclick=()=>action('play');$('pause').onclick=()=>action('pause');$('stop').onclick=()=>action('stop');
$('seek').onchange=()=>action('seek',{position:Number($('seek').value)});
$('master').oninput=()=>$('master-out').textContent=Math.round(Number($('master').value)*100)+'%';
$('master').onchange=()=>action('master',{value:Number($('master').value)});
$('bpm').onchange=()=>action('bpm',{value:Number($('bpm').value)});
$('auto-assign').onclick=()=>action('autoAssign');
$('rehearsal').onclick=()=>{if(state.mode==='rehearsal'||confirm('Return to silent rehearsal and remove uploaded stems from this room?'))action('rehearsal')};
$('add-parts').onclick=()=>$('files').click();
$('files').onchange=async()=>{
 const files=[...$('files').files];$('files').value='';if(!files.length)return;
 if(!confirm('Only upload instrument stems you own or have permission to share with this orchestra. Continue?'))return;
 $('add-parts').disabled=true;
 for(const file of files){
  try{
   if(file.size>12*1024*1024)throw Error(file.name+' is over 12 MB.');
   const C=window.AudioContext||window.webkitAudioContext;const context=new C();
   let decoded;try{decoded=await context.decodeAudioData(await file.arrayBuffer())}finally{await context.close()}
   const name=file.name.replace(/\.[^.]+$/,'');
   await api(roomApi('upload'),{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream','X-Duration':String(decoded.duration),'X-Name':encodeURIComponent(name)},body:file});
  }catch(e){say(file.name+': '+e.message);break}
 }
 if(state)renderHost();
};
$('copy').onclick=async()=>{
 const link=location.origin+'/?room='+me.code;
 try{await navigator.clipboard.writeText(link);say('Invite copied. Share it with your orchestra.')}
 catch{window.prompt('Copy this invite URL:',link)}
};
$('leave').onclick=()=>{events?.close();stopAudio();try{sessionStorage.removeItem('syncphony:'+me.code)}catch{}location.assign('/')};
window.addEventListener('pagehide',()=>{events?.close();stopAudio()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&enabled){synchronize();applyTransport(true)}});
const saved=qs.get('room')&&getStored(qs.get('room').toUpperCase());
if(saved){me=saved;api(roomApi('state')).then(openRoom).catch(()=>{me=null;say('Previous session expired; join the room again.')})}
