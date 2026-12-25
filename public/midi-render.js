// Decode a user-uploaded, assigned MIDI part using the bundled General MIDI instrument soundbank.
let enginePromise, soundfontPromise;
const delay=()=>new Promise(resolve=>setTimeout(resolve,0));
const loadScript=src=>new Promise((resolve,reject)=>{
 const script=document.createElement('script');script.src=src;
 script.onload=resolve;script.onerror=()=>reject(Error('Unable to load MIDI engine.'));document.head.append(script);
});
async function getEngine(){
 if(!enginePromise)enginePromise=(async()=>{
  if(!globalThis.Module)await loadScript('/fluidsynth.js');
  if(!globalThis.JSSynth)await loadScript('/js-synthesizer.js');
  await globalThis.JSSynth.waitForReady();
  return globalThis.JSSynth;
 })().catch(e=>{enginePromise=null;throw e});
 return enginePromise;
}
async function getSoundfont(){
 if(!soundfontPromise)soundfontPromise=fetch('/TimGM6mb.sf2').then(r=>{if(!r.ok)throw Error('Unable to load instrument sounds.');return r.arrayBuffer()}).catch(e=>{soundfontPromise=null;throw e});
 return soundfontPromise;
}
export async function renderMidi(context,bytes,duration,isCurrent=()=>true,progress=()=>{}){
 if(!Number.isFinite(duration)||duration<.05||duration>600)throw Error('Invalid MIDI duration.');
 const rate=22050,frames=Math.ceil(rate*duration);
 const [engine,sf]=await Promise.all([getEngine(),getSoundfont()]);
 if(!isCurrent())return null;
 const synth=new engine.Synthesizer();
 try{
  synth.init(rate,{initialGain:.35,polyphony:96,reverbActive:false,chorusActive:false});
  await synth.loadSFont(sf);
  await synth.addSMFDataToPlayer(bytes);
  await synth.playPlayer();
  const output=context.createBuffer(1,frames,rate),pcm=output.getChannelData(0);
  const block=4096,left=new Float32Array(block),right=new Float32Array(block);
  for(let i=0;i<frames;i+=block){
   if(!isCurrent())return null;
   synth.render([left,right]);
   const end=Math.min(block,frames-i);
   for(let j=0;j<end;j++)pcm[i+j]=(left[j]+right[j])*.5;
   if(i%(block*8)===0){progress(Math.round(i/frames*100));await delay()}
  }
  progress(100);
  return output;
 }finally{synth.close()}
}
