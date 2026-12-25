// Speech-only microphone capture, 16 kHz mono PCM, 100 ms frames.
// The audio output is intentionally silent: never monitor the microphone locally.
class PACapture extends AudioWorkletProcessor {
 constructor(){super();this.phase=0;this.sum=0;this.count=0;this.frame=new Int16Array(1600);this.index=0}
 process(inputs){
  const audio=inputs[0]?.[0];if(!audio)return true;
  for(const x of audio){
   this.sum+=x;this.count++;this.phase+=16000;
   if(this.phase>=sampleRate){
    this.phase-=sampleRate;
    const sample=Math.max(-1,Math.min(1,this.sum/this.count));this.sum=0;this.count=0;
    this.frame[this.index++]=Math.round(sample<0?sample*32768:sample*32767);
    if(this.index===this.frame.length){const bytes=this.frame.buffer;this.port.postMessage(bytes,[bytes]);this.frame=new Int16Array(1600);this.index=0}
   }
  }
  return true;
 }
}
registerProcessor('pa-capture',PACapture);
