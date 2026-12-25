import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import {planPlayback,transportPosition} from '../public/timing.js';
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
  assert.equal((await post(root(c.code)+'/action',{op:'play'},c.token)).status,200);
  const snapshots=await Promise.all(people.map(async p=>(await (await get(c.code,'state',p.token)).json()).transport));
  assert.ok(snapshots.every(t=>t.playing&&t.at===snapshots[0].at&&t.version===snapshots[0].version));
  assert.ok(snapshots[0].at>Date.now());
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
