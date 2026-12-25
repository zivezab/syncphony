import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {splitMidi} from './public/midi-import.js';
import {DEFAULT_LIGHT,updateLight} from './public/concert-light.js';
import {sampleCatalog,getSample} from './public/sample-library.js';

const MAX_FILE=12*1024*1024, MAX_ROOM=48*1024*1024, MAX_TOTAL=128*1024*1024;
const MAX_SPEAKERS=40, MAX_ROOMS=30, ROOM_TTL=30*60*1000;
const PALETTE=['#A78BFA','#38BDF8','#FBBF24','#34D399','#F472B6','#FB7185','#60A5FA','#C4B5FD'];
const demoNames=['Strings','Brass','Keys','Percussion'];
const staticDir=fileURLToPath(new URL('./public/',import.meta.url));
const rooms=new Map();
const now=()=>Date.now();
let totalBytes=0, uploadsInFlight=0;
const token=()=>randomBytes(24).toString('base64url');
const clean=(value,max=40)=>typeof value==='string'?value.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,max):'';
const clamp=(a,lo,hi)=>Math.max(lo,Math.min(hi,a));
const demoTracks=()=>demoNames.map((name,i)=>({id:'demo'+i,name,color:PALETTE[i],duration:120,demo:true,volume:1,muted:false}));
const error=(status,message)=>Object.assign(new Error(message),{status});

function json(res,data,status=200) {
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));
}
async function body(req,limit=8192){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>limit)throw error(413,'Upload exceeds the limit.');chunks.push(chunk)}
 return Buffer.concat(chunks,size);
}
async function data(req){try{return JSON.parse((await body(req)).toString()||'{}')}catch(e){if(e.status)throw e;throw error(400,'Invalid request.');}}
function newCode(){let code;do{code=randomBytes(4).toString('hex').toUpperCase()}while(rooms.has(code));return code;}
function makeMember(name,role){return {id:randomUUID(),key:token(),name:clean(name,24)||(role==='conductor'?'Conductor':'Performer'),role,assignment:null,ready:false,paReady:false,connected:false,volume:1,localVolume:1,lastSeen:now(),streams:new Set()}}
function trackView(track){const {bytes,mime,...safe}=track;return safe}
function length(room){return Math.max(1,...room.parts.map(p=>p.duration))}
function position(room,time=now()){const t=room.transport;return clamp(t.position+(t.playing?Math.max(0,time-t.at)/1000:0),0,length(room))}
function snapshot(room){
 return {code:room.code,hostId:room.hostId,mode:room.mode,parts:room.parts.map(trackView),members:[...room.members.values()].map(({id,name,role,assignment,ready,paReady,connected,volume,localVolume,latency})=>({id,name,role,assignment,ready,paReady,connected,volume,localVolume,latency})),transport:room.transport,master:room.master,duration:length(room),bpm:room.bpm,light:room.light,routing:room.routing,balance:room.balance,pa:room.pa,sampleId:room.sampleId,samples:sampleCatalog,serverNow:now(),revision:room.revision};
}
function notify(room){room.revision++;room.lastSeen=now();const event='data: '+JSON.stringify(snapshot(room))+'\n\n';for(const member of room.members.values())for(const res of member.streams){try{if(res.writableLength>262144){res.end();continue}res.write(event)}catch{}}}
function selectedPart(room){return room.parts.find(p=>p.id===room.routing.partId)||room.parts[0]||null}
function choosePart(room){
 if(!room.parts.length)return null;
 if(room.routing.mode==='unison')return selectedPart(room)?.id||null;
 const counts=new Map(room.parts.map(p=>[p.id,0]));
 for(const m of room.members.values())if(m.role==='speaker'&&m.connected&&m.assignment)counts.set(m.assignment,(counts.get(m.assignment)||0)+1);
 // Count reserved assignments when none are connected, so simultaneous joins still distribute evenly.
 if(![...room.members.values()].some(m=>m.role==='speaker'&&m.connected))for(const m of room.members.values())if(m.role==='speaker'&&m.assignment)counts.set(m.assignment,(counts.get(m.assignment)||0)+1);
 return room.parts.reduce((a,b)=>counts.get(a.id)<=counts.get(b.id)?a:b).id
}
function rebalance(room){
 if(room.routing.mode==='unison')room.routing.partId=selectedPart(room)?.id||null;
 let i=0;const speakers=[...room.members.values()].filter(m=>m.role==='speaker').sort((a,b)=>Number(b.connected)-Number(a.connected));
 for(const member of speakers){
  const assign=room.parts.length?(room.routing.mode==='unison'?room.routing.partId:room.parts[i++%room.parts.length].id):null;
  if(assign!==member.assignment){member.assignment=assign;member.ready=false}
 }
}
function stopPA(room){
 room.pa={...room.pa,active:false,muted:true,version:room.pa.version+1};
 for(const m of room.members.values())m.paReady=false;
}
function authenticate(req,room,url){const key=req.headers.authorization?.replace(/^Bearer /,'')||url.searchParams.get('token');const member=[...room.members.values()].find(m=>m.key===key);if(!member)throw error(401,'Join this room first.');member.lastSeen=now();room.lastSeen=now();return member}
function requireHost(member,room){if(member.id!==room.hostId)throw error(403,'Only the conductor can do that.')}
function session(room,m){return {code:room.code,token:m.key,id:m.id,role:m.role,state:snapshot(room)}}
function stopState(room,p=0){room.transport={playing:false,position:p,at:now(),version:room.transport.version+1}}
function changeMode(room,mode){for(const p of room.parts)if(p.bytes){totalBytes-=p.bytes.length;room.bytes-=p.bytes.length}room.parts=mode==='rehearsal'?demoTracks():[];room.mode=mode;room.sampleId=null;stopState(room);rebalance(room)}
function loadSample(room,id,routeMode=room.routing.mode,retainPosition=0){
 const sample=getSample(id);if(!sample)throw error(404,'Sample arrangement not found.');
 const parsed=splitMidi(sample.bytes,routeMode==='unison'?1:8);
 const size=parsed.reduce((n,p)=>n+p.bytes.length,0);
 if(size>MAX_ROOM||totalBytes-room.bytes+size>MAX_TOTAL)throw error(413,'Room or server audio memory limit reached.');
 changeMode(room,'audio');
 room.sampleId=id;room.bpm=sample.tempo;
 const imported=parsed.map((p,i)=>({id:randomUUID(),name:routeMode==='unison'?'Full ensemble mix':sample.channels.find(c=>c.channel===p.channels[0])?.name||p.name,color:PALETTE[i],duration:p.duration,demo:false,format:'midi',volume:1,muted:false,bytes:Buffer.from(p.bytes),mime:'audio/midi'}));
 room.parts.push(...imported);room.bytes+=size;totalBytes+=size;
 room.routing={mode:routeMode,partId:routeMode==='unison'?imported[0]?.id||null:null};
 stopState(room,Math.min(retainPosition,length(room)));rebalance(room);
}
function cleanupRoom(room){for(const m of room.members.values())for(const r of m.streams)r.end();totalBytes-=room.bytes;rooms.delete(room.code)}
function tick(){
 const time=now();
 for(const room of rooms.values()){
  if(![...room.members.values()].some(m=>m.connected)&&time-room.lastSeen>ROOM_TTL){cleanupRoom(room);continue}
  let changed=false;
  for(const [id,m] of room.members)if(m.role==='speaker'&&!m.connected&&time-m.lastSeen>120000){room.members.delete(id);changed=true}
  if(room.transport.playing&&position(room,time)>=length(room)){stopState(room,length(room));changed=true}
  if(changed)notify(room);
  for(const m of room.members.values())for(const res of m.streams)try{res.write(': keep-alive\n\n')}catch{}
 }
}
const timer=setInterval(tick,1000);timer.unref();
const rate=new Map();
function rateLimit(req,limit=120){const key=req.socket.remoteAddress||'unknown',t=now(),entry=rate.get(key);if(!entry||t-entry.start>60000)rate.set(key,{start:t,count:1});else if(++entry.count>limit)throw error(429,'Too many requests. Try again shortly.')}
setInterval(()=>{for(const [k,v] of rate)if(now()-v.start>120000)rate.delete(k)},60000).unref();

const app=http.createServer(async (req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),method=req.method;
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  if(url.pathname==='/health')return json(res,{ok:true,game:'syncphony',rooms:rooms.size,maxSpeakers:MAX_SPEAKERS});
  if(url.pathname==='/api/time')return json(res,{serverNow:now()});
  if(url.pathname==='/api/rooms'&&method==='POST'){
   rateLimit(req,500);if(rooms.size>=MAX_ROOMS)throw error(503,'The server is full. Try again later.');
   const d=await data(req);if(rooms.size>=MAX_ROOMS)throw error(503,'The server is full. Try again later.');const m=makeMember(d.name,'conductor');
   const room={code:newCode(),hostId:m.id,members:new Map([[m.id,m]]),mode:'rehearsal',parts:demoTracks(),transport:{playing:false,position:0,at:now(),version:0},master:1,bpm:120,sampleId:null,light:{...DEFAULT_LIGHT},routing:{mode:'split',partId:null},balance:false,pa:{active:false,muted:true,level:.65,version:0,connection:'direct'},relayAt:0,relaySeq:0,bytes:0,revision:0,lastSeen:now()};
   rooms.set(room.code,room);return json(res,session(room,m),201);
  }
  const match=url.pathname.match(/^\/api\/rooms\/([A-F0-9]{8})(?:\/(.*))?$/i);
  if(match){
   const room=rooms.get(match[1].toUpperCase());if(!room)throw error(404,'Room not found or expired.');const route=match[2]||'';
   if(route==='join'&&method==='POST'){
    rateLimit(req,500);if(room.members.size>=MAX_SPEAKERS+1)throw error(409,'The orchestra is full.');
    const d=await data(req);if(!rooms.has(room.code))throw error(404,'Room expired.');if(room.members.size>=MAX_SPEAKERS+1)throw error(409,'The orchestra is full.');const m=makeMember(d.name,'speaker');m.assignment=choosePart(room);room.members.set(m.id,m);notify(room);return json(res,session(room,m),201);
   }
   const member=authenticate(req,room,url);
   if(route==='state'&&method==='GET')return json(res,snapshot(room));
   if(route==='events'&&method==='GET'){
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
    member.streams.add(res);member.connected=true;notify(room);
    res.on('close',()=>{member.streams.delete(res);if(!member.streams.size){member.connected=false;member.ready=false;member.paReady=false;member.lastSeen=now();if(member.role==='conductor'&&room.pa.active)stopPA(room);notify(room)}});return;
   }
   if(route.startsWith('audio/')&&method==='GET'){
    const id=route.slice(6),p=room.parts.find(p=>p.id===id);
    if(!p?.bytes)throw error(404,'This part has no uploaded audio.');
    if(member.role!=='conductor'&&member.assignment!==id)throw error(403,'This audio is not assigned to you.');
    res.writeHead(200,{'Content-Type':p.mime,'Content-Length':p.bytes.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return res.end(p.bytes);
   }
   if(route==='upload-midi'&&method==='POST'){
    requireHost(member,room);
    if(room.transport.playing)throw error(409,'Stop playback before changing parts.');
    if(uploadsInFlight>=4)throw error(429,'Please wait for current uploads to finish.');
    const limit=1024*1024;
    if(Number(req.headers['content-length'])>limit)throw error(413,'MIDI files must be under 1 MiB.');
    let bytes;uploadsInFlight++;try{bytes=await body(req,limit)}finally{uploadsInFlight--}
    if(!rooms.has(room.code)||room.transport.playing)throw error(409,'The room changed; try again.');
    const slots=8-room.parts.filter(p=>!p.demo).length;
    if(slots<1)throw error(409,'Remove a part first (maximum eight).');
    let decoded;try{decoded=splitMidi(bytes,slots)}catch(e){throw error(400,e.message||'Invalid MIDI file.')}
    const size=decoded.reduce((n,p)=>n+p.bytes.length,0);
    if(room.bytes+size>MAX_ROOM||totalBytes+size>MAX_TOTAL)throw error(413,'Room or server audio memory limit reached.');
    if(room.mode==='rehearsal')changeMode(room,'audio');
    const imported=decoded.map((p,i)=>({id:randomUUID(),name:clean(p.name,32),color:PALETTE[room.parts.length+i],duration:p.duration,demo:false,format:'midi',volume:1,muted:false,bytes:Buffer.from(p.bytes),mime:'audio/midi'}));
    room.sampleId=null;room.parts.push(...imported);room.bytes+=size;totalBytes+=size;stopState(room);rebalance(room);notify(room);
    return json(res,{parts:imported.map(trackView)},201);
   }
   if(route==='upload'&&method==='POST'){
    requireHost(member,room);if(room.transport.playing)throw error(409,'Stop playback before changing parts.');
    if(room.parts.filter(p=>!p.demo).length>=8)throw error(400,'A maximum of eight parts is supported.');
    const mime=String(req.headers['content-type']||'').split(';')[0].toLowerCase();
    if(!['audio/wav','audio/x-wav','audio/wave','audio/mpeg','audio/mp4','audio/aac','audio/ogg','audio/webm','audio/flac','audio/x-flac','application/octet-stream'].includes(mime))throw error(415,'Choose an audio file.');
    const duration=Number(req.headers['x-duration']);if(!Number.isFinite(duration)||duration<.05||duration>600)throw error(400,'Parts must be between 0.05 seconds and 10 minutes.');
    let name;try{name=clean(decodeURIComponent(String(req.headers['x-name']||'')),32)}catch{throw error(400,'Invalid part name.')}
    if(uploadsInFlight>=4)throw error(429,'Please wait for the current uploads to finish.');
    if(Number(req.headers['content-length'])>MAX_FILE)throw error(413,'Upload exceeds the limit.');
    let bytes;uploadsInFlight++;try{bytes=await body(req,MAX_FILE)}finally{uploadsInFlight--}
    if(bytes.length<8)throw error(400,'Audio file is empty.');
    if(room.transport.playing)throw error(409,'Stop playback before changing parts.');
    if(!rooms.has(room.code)||room.parts.filter(p=>!p.demo).length>=8)throw error(409,'The room changed; try again.');
    if(room.bytes+bytes.length>MAX_ROOM||totalBytes+bytes.length>MAX_TOTAL)throw error(413,'Room or server audio memory limit reached.');
    if(room.mode==='rehearsal')changeMode(room,'audio');
    const p={id:randomUUID(),name:name||'Part '+(room.parts.length+1),color:PALETTE[room.parts.length],duration,demo:false,volume:1,muted:false,bytes,mime};
    room.sampleId=null;room.parts.push(p);room.bytes+=bytes.length;totalBytes+=bytes.length;stopState(room);rebalance(room);notify(room);return json(res,{part:trackView(p)},201);
   }
   if(route==='pa-audio'&&method==='POST'){
    requireHost(member,room);rateLimit(req,2400);
    const version=Number(req.headers['x-pa-version']);
    if(!room.pa.active||room.pa.connection!=='relay'||version!==room.pa.version)throw error(409,'Live PA session changed.');
    const pcm=await body(req,3200);
    if(pcm.length!==3200)throw error(400,'Invalid voice frame.');
    if(!room.pa.active||room.pa.connection!=='relay'||version!==room.pa.version)throw error(409,'Live PA session changed.');
    if(room.pa.muted)return json(res,{ok:true});
    const wall=now();if(!room.relayAt||room.relayAt<wall+180||room.relayAt>wall+700)room.relayAt=wall+420;
    const at=room.relayAt;room.relayAt+=100;const seq=room.relaySeq++;
    const event='event: pa-audio\n'+'data: '+JSON.stringify({version,at,seq,pcm:pcm.toString('base64')})+'\n\n';
    for(const m of room.members.values())if(m.role==='speaker'&&m.connected&&m.paReady)for(const res of m.streams)if(res.writableLength<65536)res.write(event);
    return json(res,{ok:true});
   }
   if(route==='signal'&&method==='POST'){
    rateLimit(req,2400);const d=await data(req);
    if(!room.pa.active||room.pa.connection!=='direct'||d.version!==room.pa.version)throw error(409,'Live PA session changed.');
    const to=room.members.get(d.to);
    if(!member.connected||!to?.connected||member.id===to.id||!['offer','answer','candidate'].includes(d.kind)||typeof d.callId!=='string'||!(/^[a-zA-Z0-9-]{8,80}$/).test(d.callId))throw error(400,'Invalid signal.');
    if(!((member.role==='conductor'&&to.role==='speaker'&&to.paReady)||(member.role==='speaker'&&member.paReady&&to.role==='conductor')))throw error(403,'Signal is not permitted.');
    if((d.kind==='offer'&&member.role!=='conductor')||(d.kind==='answer'&&member.role!=='speaker'))throw error(403,'Signal is not permitted.');
    if(!d.payload||typeof d.payload!=='object'||Array.isArray(d.payload))throw error(400,'Invalid signal payload.');
    if(d.kind==='offer'||d.kind==='answer'){
     if(d.payload.type!==d.kind||typeof d.payload.sdp!=='string'||d.payload.sdp.length>6500)throw error(400,'Invalid audio negotiation.');
    }else if(typeof d.payload.candidate!=='string'||d.payload.candidate.length>1500)throw error(400,'Invalid connection candidate.');
    const signal='event: signal\n'+'data: '+JSON.stringify({from:member.id,version:d.version,callId:d.callId,kind:d.kind,payload:d.payload})+'\n\n';
    for(const res of to.streams){if(res.writableLength<262144)res.write(signal)}
    return json(res,{ok:true});
   }
   if(route==='action'&&method==='POST'){
    rateLimit(req,1200);const d=await data(req), op=d.op;
    if(op==='ready'){
     if(member.role!=='speaker')throw error(403,'Only speakers can report readiness.');
     if(d.assignment!==member.assignment)throw error(409,'Your assignment changed.');member.ready=!!d.ready&&!!member.assignment;member.latency=Number.isFinite(d.latency)?clamp(d.latency,0,5000):undefined;notify(room);return json(res,{ok:true});
    }
    if(op==='localVolume'){
     if(member.role!=='speaker'||!Number.isFinite(d.value))throw error(400,'Invalid local speaker volume.');member.localVolume=clamp(d.value,0,1);notify(room);return json(res,{ok:true});
    }
    if(op==='paReady'){
     if(member.role!=='speaker')throw error(403,'Only speakers can enable PA sound.');
     if(!room.pa.active||d.version!==room.pa.version)throw error(409,'Live PA is not active.');
     if(d.ready&&room.pa.connection==='relay'&&!member.paReady&&[...room.members.values()].filter(m=>m.connected&&m.paReady).length>=12)throw error(409,'Compatibility relay supports up to 12 speakers. Use direct mode for more.');
     member.paReady=!!d.ready;notify(room);return json(res,{ok:true});
    }
    requireHost(member,room);
    if(op==='play'){
     if(room.pa.active)throw error(409,'Stop the live microphone before playing music.');
     if(room.transport.playing)throw error(409,'Already playing.');
     if(!room.parts.length)throw error(409,'Add an audio part or use silent rehearsal.');
     const ready=[...room.members.values()].filter(m=>m.role==='speaker'&&m.connected&&m.ready&&m.assignment);
     if(!ready.length)throw error(409,'At least one speaker must join and enable audio or rehearsal.');
     let p=position(room);if(p>=length(room))p=0;room.transport={playing:true,position:p,at:now()+2200,version:room.transport.version+1};
    }else if(op==='pause'){
     if(room.transport.playing){const at=now()+350;room.transport={playing:false,position:position(room,at),at,version:room.transport.version+1}}
    }else if(op==='stop'){stopState(room)}
    else if(op==='seek'){
     if(!Number.isFinite(d.position))throw error(400,'Invalid position.');
     const playing=room.transport.playing,p=clamp(d.position,0,length(room));
     room.transport={playing:playing&&p<length(room),position:p,at:now()+(playing?1000:0),version:room.transport.version+1};
    }else if(op==='master'&&Number.isFinite(d.value))room.master=clamp(d.value,0,1);
    else if(op==='bpm'&&Number.isFinite(d.value))room.bpm=clamp(Math.round(d.value),30,240);
    else if(op==='balance'&&typeof d.enabled==='boolean')room.balance=d.enabled;
    else if(op==='routing'){
     if(room.transport.playing||room.pa.active)throw error(409,'Pause music or stop the microphone before changing routing.');
     if(d.mode!=='split'&&d.mode!=='unison')throw error(400,'Unknown playback mode.');
     if(d.mode==='unison'&&d.partId!=null&&!room.parts.some(p=>p.id===d.partId))throw error(400,'Unknown music part.');
     if(room.sampleId&&d.mode!==room.routing.mode)loadSample(room,room.sampleId,d.mode,position(room));
     else {room.routing={mode:d.mode,partId:d.mode==='unison'?(d.partId||room.parts[0]?.id||null):null};rebalance(room)}
    }else if(op==='sample'){
     if(room.transport.playing||room.pa.active)throw error(409,'Pause or stop the performance before loading a sample.');
     loadSample(room,d.id);
    }else if(op==='paStart'){
     if(room.pa.active)throw error(409,'Microphone already live.');
     if(!member.connected)throw error(409,'Conductor must be connected.');
     const connection=d.connection||'direct';if(!['direct','relay'].includes(connection))throw error(400,'Unknown PA connection mode.');
     stopState(room,position(room));room.pa={...room.pa,active:true,muted:false,version:room.pa.version+1,connection};room.relayAt=0;room.relaySeq=0;
     for(const m of room.members.values())m.paReady=false;
    }else if(op==='paStop'){if(room.pa.active)stopPA(room)}
    else if(op==='paMute'&&typeof d.muted==='boolean'){if(!room.pa.active)throw error(409,'Live PA is not active.');room.pa.muted=d.muted}
    else if(op==='paLevel'&&Number.isFinite(d.level)){room.pa.level=clamp(d.level,0,1)}
    else if(op==='light'){
     try{room.light=updateLight(room.light,d)}catch(e){throw error(400,e.message)}
    }else if(op==='part'){
     const p=room.parts.find(p=>p.id===d.id);if(!p)throw error(404,'Part not found.');
     if(typeof d.muted==='boolean')p.muted=d.muted;if(Number.isFinite(d.volume))p.volume=clamp(d.volume,0,1);
    }else if(op==='speaker'){
     const m=room.members.get(d.id);if(!m||m.role!=='speaker')throw error(404,'Speaker not found.');
     if(Number.isFinite(d.volume))m.volume=clamp(d.volume,0,1);
     if(Object.hasOwn(d,'assignment')){
      if(room.transport.playing||room.pa.active||room.routing.mode==='unison')throw error(409,'Pause playback and select Orchestra mode before changing individual assignments.');
      if(d.assignment!==null&&!room.parts.some(p=>p.id===d.assignment))throw error(400,'Unknown part.');
      m.assignment=d.assignment;m.ready=false;
     }
    }else if(op==='autoAssign'){
     if(room.transport.playing)throw error(409,'Pause playback before auto-assigning.');rebalance(room);
    }else if(op==='rehearsal'){
     if(room.transport.playing)throw error(409,'Stop playback first.');
     if(room.mode!=='rehearsal')changeMode(room,'rehearsal');
    }else if(op==='remove'){
     if(room.transport.playing)throw error(409,'Stop playback first.');if(room.mode!=='audio')throw error(400,'Only uploaded parts can be removed.');
     const index=room.parts.findIndex(p=>p.id===d.id);if(index<0)throw error(404,'Part not found.');
     const [p]=room.parts.splice(index,1);room.sampleId=null;room.bytes-=p.bytes.length;totalBytes-=p.bytes.length;stopState(room);rebalance(room);
    }else throw error(400,'Unknown or invalid control.');
    notify(room);return json(res,{ok:true});
   }
   throw error(404,'Unknown room endpoint.');
  }
  if(method==='GET'){
   const files={'/':'index.html','/app.js':'app.js','/timing.js':'timing.js','/concert-light.js':'concert-light.js','/studio.js':'studio.js','/pa-capture.js':'pa-capture.js','/style.css':'style.css','/midi-render.js':'midi-render.js','/fluidsynth.js':'fluidsynth.js','/js-synthesizer.js':'js-synthesizer.js','/TimGM6mb.sf2':'TimGM6mb.sf2','/MIDI-LICENSES.txt':'MIDI-LICENSES.txt'};
   const f=files[url.pathname];if(f){const ext=path.extname(f);const content=await readFile(path.join(staticDir,f));res.writeHead(200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.sf2':'application/octet-stream','.txt':'text/plain; charset=utf-8'}[ext],'Cache-Control':f==='TimGM6mb.sf2'||f==='fluidsynth.js'||f==='js-synthesizer.js'?'public, max-age=86400':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'"});return res.end(content)}
  }
  throw error(404,'Not found.');
 }catch(e){if(!res.headersSent)json(res,{error:e.status?e.message:'Server error.'},e.status||500);else res.end();if(!e.status)console.error(e)}
});
if(process.env.NODE_ENV!=='test')app.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('SYNCphony listening'));
export {app,rooms};
