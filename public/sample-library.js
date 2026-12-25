// Three original miniature arrangements composed for SYNCphony.
// No borrowed melodies or recordings; the sound is rendered from the included MIDI scores.
// General MIDI programs are zero-based. Beats are quarter-note units, including 3/4.
const PPQ=480;
const tick=b=>Math.round(b*PPQ);
const u16=n=>[(n>>8)&255,n&255];
const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
const ascii=s=>[...s].map(c=>c.charCodeAt(0));
function vlq(n){let a=[n&127];for(n>>=7;n;n>>=7)a.unshift((n&127)|128);return a}
function chunk(events,end){
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let last=0;const out=[];
 for(const [at,,data] of events){out.push(...vlq(at-last),...data);last=at}
 out.push(...vlq(Math.max(0,end-last)),255,47,0);
 return [...ascii('MTrk'),...u32(out.length),...out];
}
function midi({tempo,beats,parts}){
 const end=tick(beats),micro=Math.round(60000000/tempo);
 const tracks=[chunk([[0,0,[255,81,3,(micro>>16)&255,(micro>>8)&255,micro&255]]],end)];
 for(const part of parts){
  const ch=part.ch,events=[[0,0,[0xc0|ch,part.program]],[0,1,[0xb0|ch,7,part.volume||88]]];
  const name=ascii(part.name);events.push([0,0,[255,3,name.length,...name]]);
  for(const [start,length,note,velocity=78] of part.notes){
   events.push([tick(start),3,[0x90|ch,note,velocity]],[tick(start+length),2,[0x80|ch,note,0]]);
  }
  tracks.push(chunk(events,end));
 }
 return Uint8Array.from([...ascii('MThd'),...u32(6),...u16(1),...u16(tracks.length),...u16(PPQ),...tracks.flat()]);
}
const part=(ch,program,name,volume=90)=>({ch,program,name,volume,notes:[]});
const add=(p,start,len,pitch,vel=78)=>p.notes.push([start,len,pitch,vel]);
const chord=(p,start,len,pitches,vel=50)=>pitches.forEach(n=>add(p,start,len,n,vel));
function score1(){
 const lead=part(0,8,'Celesta',94),piano=part(1,0,'Piano',72),strings=part(2,48,'Strings',58),bass=part(3,32,'Acoustic bass',82),bells=part(9,0,'Festive percussion',60);
 const chords=[[50,54,57,61],[47,50,54,57],[52,55,59,62],[45,52,55,61],[54,57,61,64],[43,50,54,59],[52,55,59,62],[45,52,55,61],[50,54,57,61],[43,50,54,59],[47,50,54,57],[45,52,55,61],[52,55,59,62],[43,50,54,59],[45,52,55,61],[50,54,57,62]];
 const melody=[
 [[0,.8,74],[1,.45,78],[1.5,.9,76],[2.75,.65,81],[3.5,.42,78]],
 [[0,1.25,77],[1.5,.5,74],[2,1.2,71],[3.5,.4,73]],
 [[0,.75,76],[1,.75,79],[2,.45,81],[2.5,1.3,83]],
 [[0,1.25,81],[1.5,.5,78],[2,.8,76],[3,.9,73]],
 [[0,.75,78],[1,.5,81],[1.5,.65,85],[2.5,1.1,81]],
 [[0,1.1,79],[1.5,.45,78],[2,.9,74],[3.25,.6,71]],
 [[0,.8,76],[1,.5,79],[1.5,.9,83],[2.75,1.15,81]],
 [[0,1.5,76],[2,.75,73],[3,.65,69]],
 [[0,.75,74],[1,.5,78],[1.5,.75,81],[2.5,1.25,86]],
 [[0,1.2,83],[1.5,.5,81],[2,.8,79],[3,.8,74]],
 [[0,.8,77],[1,.5,74],[1.5,.8,78],[2.75,1.1,83]],
 [[0,1.2,81],[1.5,.45,76],[2,.8,78],[3,.75,73]],
 [[0,.75,76],[1,.75,79],[2,.75,83],[3,.6,86]],
 [[0,1.2,83],[1.5,.45,79],[2,.8,78],[3,.75,74]],
 [[0,.75,76],[1,.5,73],[1.5,.8,69],[2.75,1,73]],
 [[0,2.7,74],[3,.8,78]]
 ];
 chords.forEach((c,i)=>{
  const b=i*4;
  for(const [start,dur,n] of melody[i])add(lead,b+start,dur,n,82+(i%3)*3);
  for(let j=0;j<8;j++)add(piano,b+j*.5,.36,c[[0,2,1,3,2,1,3,2][j]]+12,j%2?58:67);
  chord(strings,b+.08,3.82,c.map(n=>n+12),43);
  add(bass,b,.85,c[0]-12,78);add(bass,b+2,.7,c[2]-12,68);
  if(i<15){add(bells,b+1.5,.12,54,43);add(bells,b+3.5,.12,81,50);if(i%2===0)add(bells,b,.12,37,50)}
 });
 return {tempo:112,beats:64,parts:[lead,piano,strings,bass,bells]};
}
function score2(){
 const lead=part(0,73,'Flute',86),harp=part(1,46,'Harp',75),choir=part(2,52,'Choir',65),cello=part(3,42,'Cello',70);
 const chords=[[48,55,59,64],[45,52,55,60],[53,57,60,64],[55,59,62,65],[52,55,59,62],[53,57,60,64],[50,53,57,60],[55,59,62,65],[48,55,59,64],[50,53,57,60],[55,59,62,65],[48,55,60,64]];
 const melody=[
 [[0,1.3,72],[1.5,1.35,76]],[[0,.7,79],[1,1.75,77]],[[0,1.4,74],[1.5,1.3,76]],[[0,.75,71],[1,1.85,67]],
 [[0,1,72],[1.25,.5,74],[2,.85,79]],[[0,1.45,81],[1.5,1.3,76]],[[0,.8,77],[1,1.8,74]],[[0,1.2,71],[1.5,1.35,74]],
 [[0,.75,76],[1,1.7,79]],[[0,1.25,77],[1.5,1.3,72]],[[0,.75,74],[1,.7,71],[2,.85,67]],[[0,2.8,72]]
 ];
 chords.forEach((c,i)=>{
  const b=i*3;for(const [a,d,n] of melody[i])add(lead,b+a,d,n,69);
  for(let j=0;j<6;j++)add(harp,b+j*.5,.43,c[[0,1,2,3,1,2][j]]+12,52+(j%2)*8);
  chord(choir,b+.05,2.88,c.map((n,j)=>n+(j<2?12:0)),42);
  add(cello,b,2.9,c[0]-12,62);
 });
 return {tempo:86,beats:36,parts:[lead,harp,choir,cello]};
}
function score3(){
 const lead=part(0,81,'Synth lead',81),keys=part(1,4,'Electric piano',76),pad=part(2,89,'Warm pad',62),bass=part(3,38,'Synth bass',88),drums=part(9,0,'Drums',78);
 const chords=[[45,52,55,60],[41,48,52,57],[48,55,59,64],[43,50,53,59],[45,52,55,60],[41,48,52,57],[50,53,57,60],[52,56,59,62],[45,52,55,60],[41,48,52,57],[48,55,59,64],[43,50,53,59],[50,53,57,60],[41,48,52,57],[52,56,59,62],[45,52,57,60]];
 const riffs=[
 [[.5,.35,72],[1.25,.6,76],[2.5,.4,79],[3.25,.55,77]],
 [[0,.55,76],[1,.45,72],[2.5,.7,69]],[[.5,.5,74],[1.5,.4,76],[2.25,.9,79]],[[.25,.4,77],[1.25,.45,74],[2.5,.9,71]],
 [[0,.4,72],[.75,.45,76],[1.75,.65,81],[3,.55,79]],[[.5,.7,77],[2,.45,72],[3,.75,69]],[[.25,.55,74],[1.5,.45,77],[2.75,.75,81]],[[0,.75,80],[1.5,.5,76],[2.75,1,71]],
 [[.5,.35,72],[1.25,.6,76],[2.5,.4,79],[3.25,.55,84]],
 [[0,.8,81],[1.5,.45,77],[2.5,.7,76]],[[.5,.5,74],[1.5,.4,79],[2.25,.9,83]],[[.25,.4,81],[1.25,.45,77],[2.5,.9,74]],
 [[0,.6,74],[1,.45,77],[2.5,.75,81]],[[.5,.7,81],[2,.45,77],[3,.6,72]],[[0,.65,76],[1.5,.55,80],[2.75,.8,71]],[[0,2.6,69]]
 ];
 chords.forEach((c,i)=>{
  const b=i*4;
  for(const [a,d,n] of riffs[i])add(lead,b+a,d,n,77);
  for(const at of [.5,1.5,2.5,3.5])chord(keys,b+at,.22,c.slice(1).map(n=>n+12),62);
  chord(pad,b,3.8,c.map(n=>n+12),40);
  for(const [a,n] of [[0,c[0]-12],[.75,c[0]-12],[1.5,c[2]-12],[2,c[0]-12],[3,c[0]-12],[3.5,c[1]-12]])add(bass,b+a,.3,n,78);
  if(i<15){for(const t of [0,2])add(drums,b+t,.1,36,96);for(const t of [1,3])add(drums,b+t,.1,38,75);for(let j=0;j<8;j++)add(drums,b+j*.5,.08,j%2?46:42,j%2?50:36)}
 });
 return {tempo:120,beats:64,parts:[lead,keys,pad,bass,drums]};
}
const definitions=[
 {id:'snowlight',title:'Snowlight Stroll',theme:'Festive Christmas',icon:'❄',description:'Celesta, piano, strings, bass and sparkling percussion.',score:score1},
 {id:'winter-lanterns',title:'Winter Lanterns',theme:'Winter choir',icon:'✦',description:'Warm choir, flute, harp and cello in a gentle winter waltz.',score:score2},
 {id:'midnight-sparkle',title:'Midnight Sparkle',theme:'DJ / party',icon:'◉',description:'Synth lead, electric piano, bass, pad and a dance groove.',score:score3}
];
const cache=definitions.map(d=>{const s=d.score();return {...d,bytes:midi(s),tempo:s.tempo,duration:s.beats*60/s.tempo,channels:s.parts.map(p=>({channel:p.ch,name:p.name}))}});
export const sampleCatalog=cache.map(({id,title,theme,icon,description,tempo,duration,channels})=>({id,title,theme,icon,description,tempo,duration,channels:channels.length}));
export function getSample(id){return cache.find(s=>s.id===id)}
