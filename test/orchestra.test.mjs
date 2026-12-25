import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import {planPlayback,transportPosition} from '../public/timing.js';
import {DEFAULT_LIGHT,updateLight,lightFrame,isLightActive} from '../public/concert-light.js';
import {channelBalanceFactor} from '../public/studio.js';
process.env.NODE_ENV='test';
const {app}=await import('../server.mjs');
let base;
before(async()=>{await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));base='http://127.0.0.1:'+app.address().port});
after(async()=>{app.closeAllConnections();await new Promise(resolve=>app.close(resolve))});
async function post(p,d,t){const r=await fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})},body:JSON.stringify(d)});return {status:r.status,data:await r.json()}}
async function get(room,p,t){return fetch(base+'/api/rooms/'+room+'/'+p,{headers:{Authorization:'Bearer '+t}})}
const root=r=>'/api/rooms/'+r;
async function connect(u){const controller=new AbortController();const resp=await fetch(base+root(u.code)+'/events?token='+u.token,{signal:controller.signal});assert.equal(resp.status,200);const reader=resp.body.getReader();await reader.read();return ()=>controller.abort()}
test('room ownership, 12 speakers, balanced assignment and synchronized transport',async()=>{
 const c=(await post('/api/rooms',{name:'Conductor'})).data;
 assert.equal(c.role,'conductor');const closeC=await connect(c);
 const people=[],closes=[];
 try{
  for(let i=0;i<12;i++)people.push((await post(root(c.code)+'/join',{name:'Phone '+i})).data);
  for(const p of people)closes.push(await connect(p));
  const s=await (await get(c.code,'state',c.token)).json();
  assert.equal(s.members.length,13);assert.equal(s.members.filter(m=>m.role==='conductor').length,1);
  for(const p of s.parts)assert.equal(s.members.filter(m=>m.assignment===p.id).length,3);
  assert.equal((await post(root(c.code)+'/action',{op:'play'},people[0].token)).status,403);
  assert.equal((await post(root(c.code)+'/action',{op:'play'},c.token)).status,409);
  for(const p of people){const m=s.members.find(m=>m.id===p.id);assert.equal((await post(root(c.code)+'/action',{op:'ready',assignment:m.assignment,ready:true},p.token)).status,200)}
  const startRequestAt=Date.now();
  assert.equal((await post(root(c.code)+'/action',{op:'play'},c.token)).status,200);
  const snapshots=await Promise.all(people.map(async p=>(await (await get(c.code,'state',p.token)).json()).transport));
  assert.ok(snapshots.every(t=>t.playing&&t.at===snapshots[0].at&&t.version===snapshots[0].version));
  // The start is scheduled in the future relative to the request, not to the
  // time all 12 follow-up HTTP responses finish on a heavily loaded machine.
  assert.ok(snapshots[0].at>=startRequestAt+2000);
  const late=(await post(root(c.code)+'/join',{name:'Late speaker'})).data;assert.equal(late.state.transport.at,snapshots[0].at);
  assert.equal((await post(root(c.code)+'/action',{op:'speaker',id:people[0].id,assignment:'demo2'},c.token)).status,409);
  assert.equal((await post(root(c.code)+'/action',{op:'pause'},c.token)).status,200);
  assert.equal((await post(root(c.code)+'/action',{op:'speaker',id:people[0].id,assignment:'demo2'},c.token)).status,200);
  const check=await (await get(c.code,'state',people[0].token)).json();assert.equal(check.members.find(m=>m.id===people[0].id).ready,false);
 }finally{closes.forEach(f=>f());closeC()}
});
test('conductor-only upload, room isolation and assigned file access',async()=>{
 const c=(await post('/api/rooms',{name:'Host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'A'})).data,b=(await post(root(c.code)+'/join',{name:'B'})).data;
 // Non-audio dummy test bytes only. No music or sound is generated.
 const upload=async(t,name)=>fetch(base+root(c.code)+'/upload',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/octet-stream','X-Duration':'10','X-Name':name},body:Buffer.from('TEST_BYTES_NOT_AUDIO')});
 assert.equal((await upload(a.token,'Part')).status,403);
 const p1=(await (await upload(c.token,'Instrument1')).json()).part;
 const p2=(await (await upload(c.token,'Instrument2')).json()).part;
 const snapshot=await (await get(c.code,'state',c.token)).json();assert.equal(snapshot.mode,'audio');assert.equal(snapshot.parts.length,2);
 assert.equal(snapshot.members.find(m=>m.id===a.id).assignment,p1.id);
 assert.equal(snapshot.members.find(m=>m.id===b.id).assignment,p2.id);
 assert.equal((await get(c.code,'audio/'+p1.id,a.token)).status,200);
 assert.equal((await get(c.code,'audio/'+p2.id,a.token)).status,403);
 const other=(await post('/api/rooms',{name:'Another host'})).data;
 assert.equal((await get(c.code,'audio/'+p1.id,other.token)).status,401);
 assert.equal((await get(c.code,'state','invalid')).status,401);
 assert.equal((await post(root(c.code)+'/action',{op:'part',id:p1.id,muted:true},a.token)).status,403);
 assert.equal((await post(root(c.code)+'/action',{op:'part',id:p1.id,muted:true},c.token)).status,200);
});
test('40-seat limit is enforced even on concurrent joins',async()=>{
 const c=(await post('/api/rooms',{name:'Big orchestra'})).data;
 const people=await Promise.all(Array.from({length:45},(_,i)=>post(root(c.code)+'/join',{name:'Speaker '+i})));
 assert.equal(people.filter(x=>x.status===201).length,40);assert.equal(people.filter(x=>x.status===409).length,5);
 const s=await (await get(c.code,'state',c.token)).json();
 assert.equal(s.members.filter(m=>m.role==='speaker').length,40);
 for(const p of s.parts)assert.equal(s.members.filter(m=>m.assignment===p.id).length,10);
 assert.equal((await post(root(c.code)+'/join',{name:'Overflow'})).status,409);
});
test('different network arrivals schedule the same audible start after latency compensation',()=>{
 const transport={at:12000,position:0,playing:true};
 const a=planPlayback({transport,serverNow:10000,contextNow:5,outputLatency:.04});
 const b=planPlayback({transport,serverNow:10500,contextNow:90,outputLatency:.11});
 assert.equal(a.wallAt,b.wallAt);assert.equal(a.position,b.position);
 assert.ok(Math.abs((a.contextAt-5)*1000+40+10000-12000)<1e-7);
 assert.ok(Math.abs((b.contextAt-90)*1000+110+10500-12000)<1e-7);
});
test('late speaker joins at current song position, not the beginning',()=>{
 const transport={at:10000,position:13,playing:true};
 const p=planPlayback({transport,serverNow:15000,contextNow:2,outputLatency:.05});
 assert.ok(Math.abs(p.position-18.14)<1e-7);assert.equal(transportPosition(transport,15000),18);
});
test('paused and future transports hold position and do not exceed track duration',()=>{
 assert.equal(transportPosition({at:98765,position:12,playing:false},100000),12);
 assert.equal(transportPosition({at:12000,position:6,playing:true},11000),6);
 assert.equal(transportPosition({at:10000,position:10,playing:true},90000,12),12);
});

test('MIDI upload automatically distributes channels with original timing and restricted access',async()=>{
 const c=(await post('/api/rooms',{name:'MIDI host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'Speaker A'})).data;
 const b=(await post(root(c.code)+'/join',{name:'Speaker B'})).data;
 // Two isolated simultaneous test notes (no melody, song, or audio rendering).
 // Type 0, 96 PPQ, channel 1 and 2, tempo 500000, note-off after 96 ticks.
 const events=Buffer.from([0,255,81,3,7,161,32,0,192,0,0,193,40,0,144,60,1,0,145,60,1,96,128,60,0,0,129,60,0,0,255,47,0]);
 const header=Buffer.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,events.length]);
 const bytes=Buffer.concat([header,events]);
 const upload=token=>fetch(base+root(c.code)+'/upload-midi',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'audio/midi'},body:bytes});
 assert.equal((await upload(a.token)).status,403);
 const resp=await upload(c.token);assert.equal(resp.status,201);
 const {parts}=await resp.json();assert.equal(parts.length,2);
 assert.ok(parts.every(p=>p.format==='midi'&&p.duration===1.5));
 assert.match(parts[0].name,/Piano/);assert.match(parts[1].name,/Strings/);
 const s=await (await get(c.code,'state',c.token)).json();
 assert.equal(s.parts.length,2);
 assert.equal(s.members.find(m=>m.id===a.id).assignment,parts[0].id);
 assert.equal(s.members.find(m=>m.id===b.id).assignment,parts[1].id);
 const reply=await get(c.code,'audio/'+parts[0].id,a.token);
 assert.equal(reply.status,200);assert.equal(reply.headers.get('content-type'),'audio/midi');
 const delivered=Buffer.from(await reply.arrayBuffer());
 assert.ok(delivered.includes(Buffer.from([144,60,1])));
 assert.ok(!delivered.includes(Buffer.from([145,60,1])));
 assert.ok(delivered.includes(Buffer.from([96,128,60,0])));
 assert.equal((await get(c.code,'audio/'+parts[1].id,a.token)).status,403);
 const bad=await fetch(base+root(c.code)+'/upload-midi',{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'audio/midi'},body:'not MIDI'});
 assert.equal(bad.status,400);
 assert.equal((await (await get(c.code,'state',c.token)).json()).parts.length,2);
});

test('MIDI soundbank and renderer are served, including WASM policy',async()=>{
 for(const f of ['/midi-render.js','/fluidsynth.js','/js-synthesizer.js','/TimGM6mb.sf2','/MIDI-LICENSES.txt']){
  const r=await fetch(base+f);assert.equal(r.status,200);assert.ok((await r.arrayBuffer()).byteLength>0);
  assert.match(r.headers.get('content-security-policy'),/wasm-unsafe-eval/);
 }
});


test('concert lighting is conductor-controlled, room-local and safe to update during transport',async()=>{
 const host=(await post('/api/rooms',{name:'Light host'})).data;
 const a=(await post(root(host.code)+'/join',{name:'A'})).data;
 const b=(await post(root(host.code)+'/join',{name:'B'})).data;
 const other=(await post('/api/rooms',{name:'Different room'})).data;
 const update=(u,d)=>post(root(host.code)+'/action',{op:'light',...d},u.token);
 assert.deepEqual(host.state.light,DEFAULT_LIGHT);
 assert.equal((await update(a,{enabled:true})).status,403);
 assert.equal((await update(host,{enabled:true,effect:'wave',palette:'sunset',brightness:.8})).status,200);
 const snapshots=await Promise.all([a,b].map(async u=>(await (await get(host.code,'state',u.token)).json()).light));
 assert.deepEqual(snapshots[0],snapshots[1]);assert.equal(snapshots[0].effect,'wave');
 assert.deepEqual((await (await get(other.code,'state',other.token)).json()).light,DEFAULT_LIGHT);
 assert.equal((await update(host,{effect:'strobe'})).status,400);
 assert.equal((await update(host,{palette:'custom',color:'invalid'})).status,400);
 assert.deepEqual((await (await get(host.code,'state',a.token)).json()).light,snapshots[0]);
 const closes=await Promise.all([a,b].map(connect));
 try{
  for(const u of [a,b])assert.equal((await post(root(host.code)+'/action',{op:'ready',assignment:u.state.members.find(m=>m.id===u.id).assignment,ready:true},u.token)).status,200);
  assert.equal((await post(root(host.code)+'/action',{op:'play'},host.token)).status,200);
  const before=(await (await get(host.code,'state',a.token)).json()).transport;
  assert.equal((await update(host,{palette:'custom',color:'#22aaff',brightness:.35})).status,200);
  const after=(await (await get(host.code,'state',b.token)).json());
  assert.deepEqual(after.transport,before);
  assert.equal(after.light.color,'#22aaff');
 }finally{closes.forEach(f=>f())}
});
test('light frames share the music clock, respect individual dim and reduced motion',()=>{
 const s=updateLight(DEFAULT_LIGHT,{enabled:true,effect:'wave',palette:'sunset'});
 const t={at:12000,position:4,playing:true};
 const pos=transportPosition(t,16000,120);
 const a=lightFrame(s,pos,120,'#123456'),b=lightFrame(s,pos,120,'#abcdef');
 assert.deepEqual(a,b);assert.notDeepEqual(a,lightFrame(s,pos+3,120));
 assert.notDeepEqual(a,lightFrame(s,pos,120,'#123456',false,.2));
 assert.deepEqual(lightFrame(s,1,120,'#123456',true),lightFrame(s,42,120,'#123456',true));
 const byPart=updateLight(s,{palette:'section',effect:'steady'});
 assert.notDeepEqual(lightFrame(byPart,pos,120,'#123456'),lightFrame(byPart,pos,120,'#abcdef'));
 const args={settings:s,transport:t,serverNow:16000,duration:120,ready:true,connected:true};
 assert.equal(isLightActive(args),true);
 for(const patch of [{ready:false},{connected:false},{allowed:false},{serverNow:11999},{serverNow:200000},{transport:{...t,playing:false}},{settings:DEFAULT_LIGHT}])assert.equal(isLightActive({...args,...patch}),false);
 assert.equal(updateLight(s,{brightness:2}).brightness,1);
 assert.equal(updateLight(s,{brightness:-1}).brightness,.1);
});

test('DJ presets distribute different parts or share a single channel, including new joins',async()=>{
 const c=(await post('/api/rooms',{name:'DJ'})).data;
 const a=(await post(root(c.code)+'/join',{name:'A'})).data;
 const b=(await post(root(c.code)+'/join',{name:'B'})).data;
 const op=(u,d)=>post(root(c.code)+'/action',d,u.token);
 assert.equal((await op(a,{op:'routing',mode:'unison',partId:'demo2'})).status,403);
 assert.equal((await op(c,{op:'routing',mode:'unison',partId:'demo2'})).status,200);
 const late=(await post(root(c.code)+'/join',{name:'Late'})).data;
 let state=(await (await get(c.code,'state',c.token)).json());
 assert.equal(state.routing.mode,'unison');
 assert.ok(state.members.filter(m=>m.role==='speaker').every(m=>m.assignment==='demo2'));
 assert.equal((await op(c,{op:'speaker',id:a.id,assignment:'demo0'})).status,409);
 assert.equal((await op(c,{op:'routing',mode:'split'})).status,200);
 state=await (await get(c.code,'state',late.token)).json();
 assert.equal(new Set(state.members.filter(m=>m.role==='speaker').map(m=>m.assignment)).size,3);
 assert.equal((await op(c,{op:'routing',mode:'bad'})).status,400);
});

test('PA mode stops music, restricts live signals and mute controls, and ends on conductor disconnect',async()=>{
 const c=(await post('/api/rooms',{name:'PA host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'Listener'})).data;
 const b=(await post(root(c.code)+'/join',{name:'Other listener'})).data;
 const closeHost=await connect(c),closeA=await connect(a),closeB=await connect(b);
 const act=(u,d)=>post(root(c.code)+'/action',d,u.token);
 const sig=(u,d)=>post(root(c.code)+'/signal',d,u.token);
 try{
  assert.equal((await act(a,{op:'paStart'})).status,403);
  let s=await (await get(c.code,'state',c.token)).json();
  assert.equal((await act(a,{op:'ready',assignment:s.members.find(m=>m.id===a.id).assignment,ready:true})).status,200);
  assert.equal((await act(c,{op:'play'})).status,200);
  assert.equal((await act(c,{op:'paStart'})).status,200);
  s=await (await get(c.code,'state',c.token)).json();
  assert.equal(s.transport.playing,false);assert.equal(s.pa.active,true);
  assert.equal((await act(c,{op:'play'})).status,409);
  assert.equal((await act(a,{op:'paReady',version:s.pa.version,ready:true})).status,200);
  const offer={to:a.id,version:s.pa.version,kind:'offer',callId:'test-call-0001',payload:{type:'offer',sdp:'v=0'}};
  assert.equal((await sig(c,offer)).status,200);
  assert.equal((await sig(c,{...offer,to:b.id})).status,403);
  assert.equal((await sig(a,{...offer,to:b.id})).status,403);
  assert.equal((await sig(a,{...offer,to:c.id,kind:'answer',payload:{type:'answer',sdp:'v=0'}})).status,200);
  assert.equal((await act(a,{op:'paMute',muted:true})).status,403);
  assert.equal((await act(c,{op:'paMute',muted:true})).status,200);
  assert.equal((await act(c,{op:'paLevel',level:.2})).status,200);
  s=await (await get(c.code,'state',a.token)).json();assert.equal(s.pa.muted,true);assert.equal(s.pa.level,.2);
  closeHost();
  for(let i=0;i<30;i++){s=await (await get(c.code,'state',a.token)).json();if(!s.pa.active)break;await new Promise(r=>setTimeout(r,20))}
  assert.equal(s.pa.active,false);
  assert.equal((await sig(a,{...offer,to:c.id})).status,409);
 }finally{closeHost();closeA();closeB()}
});

test('original starter songs load as independent channels or a full ensemble mix',async()=>{
 const c=(await post('/api/rooms',{name:'Sample host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'Speaker'})).data;
 const act=(u,d)=>post(root(c.code)+'/action',d,u.token);
 assert.equal(c.state.samples.length,3);
 assert.equal((await act(a,{op:'sample',id:'snowlight'})).status,403);
 assert.equal((await act(c,{op:'sample',id:'snowlight'})).status,200);
 let s=await (await get(c.code,'state',c.token)).json();
 assert.equal(s.parts.length,5);assert.equal(s.sampleId,'snowlight');assert.equal(s.bpm,112);
 assert.ok(s.parts.every(p=>p.format==='midi'&&p.duration>30));
 assert.equal((await act(c,{op:'routing',mode:'unison'})).status,200);
 s=await (await get(c.code,'state',c.token)).json();
 assert.equal(s.parts.length,1);assert.equal(s.parts[0].name,'Full ensemble mix');assert.equal(s.members.find(m=>m.id===a.id).assignment,s.parts[0].id);
 assert.equal((await act(c,{op:'sample',id:'winter-lanterns'})).status,200);
 assert.equal((await act(c,{op:'routing',mode:'split'})).status,200);
 s=await (await get(c.code,'state',c.token)).json();assert.equal(s.parts.length,4);assert.equal(s.bpm,86);
 assert.equal((await act(c,{op:'sample',id:'missing'})).status,404);
 assert.equal((await (await get(c.code,'state',c.token)).json()).sampleId,'winter-lanterns');
});

test('compatibility relay accepts silence-only microphone frames from conductor and sends timed events to ready listeners',async()=>{
 const c=(await post('/api/rooms',{name:'Relay host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'Listener'})).data;
 const close=await connect(c),controller=new AbortController();
 const response=await fetch(base+root(c.code)+'/events?token='+a.token,{signal:controller.signal});
 const reader=response.body.getReader();await reader.read();
 try{
  assert.equal((await post(root(c.code)+'/action',{op:'paStart',connection:'relay'},c.token)).status,200);
  let s=await (await get(c.code,'state',c.token)).json();assert.equal(s.pa.connection,'relay');
  assert.equal((await post(root(c.code)+'/action',{op:'paReady',version:s.pa.version,ready:true},a.token)).status,200);
  const frame=token=>fetch(base+root(c.code)+'/pa-audio',{method:'POST',headers:{Authorization:'Bearer '+token,'X-PA-Version':String(s.pa.version),'Content-Type':'application/octet-stream'},body:Buffer.alloc(3200)});
  assert.equal((await frame(a.token)).status,403);assert.equal((await frame(c.token)).status,200);
  let message='';
  for(let i=0;i<6&&!message.includes('event: pa-audio');i++)message+=new TextDecoder().decode((await reader.read()).value);
  const match=message.match(/event: pa-audio\ndata: (.+)\n/);assert.ok(match);
  const audio=JSON.parse(match[1]);assert.equal(audio.version,s.pa.version);assert.ok(audio.at>=Date.now());assert.equal(Buffer.from(audio.pcm,'base64').length,3200);
  assert.equal((await post(root(c.code)+'/action',{op:'paStop'},c.token)).status,200);
  assert.equal((await frame(c.token)).status,409);
 }finally{close();controller.abort()}
});

test('in-app volume changes update auto-balance without reassigning channels',async()=>{
 const c=(await post('/api/rooms',{name:'Balance host'})).data;
 const a=(await post(root(c.code)+'/join',{name:'A'})).data;
 const b=(await post(root(c.code)+'/join',{name:'B'})).data;
 const act=(u,d)=>post(root(c.code)+'/action',d,u.token);
 assert.equal((await act(c,{op:'routing',mode:'unison',partId:'demo1'})).status,200);
 assert.equal((await act(a,{op:'balance',enabled:true})).status,403);
 assert.equal((await act(c,{op:'balance',enabled:true})).status,200);
 assert.equal((await act(a,{op:'localVolume',value:.4})).status,200);
 const s=await (await get(c.code,'state',c.token)).json();
 assert.equal(s.balance,true);assert.equal(s.members.find(m=>m.id===a.id).localVolume,.4);
 assert.equal(s.members.find(m=>m.id===a.id).assignment,'demo1');assert.equal(s.members.find(m=>m.id===b.id).assignment,'demo1');
 const ready=s.members.map(m=>({...m,ready:true,connected:true}));
 assert.ok(Math.abs(channelBalanceFactor(ready,'demo1',a.id,.4)-1/1.4)<.00001);
 assert.equal(channelBalanceFactor(ready,'demo1',a.id,0),1);
});
