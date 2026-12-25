// Small room settings + pure time-based color math. No audio is analyzed or generated.
export const DEFAULT_LIGHT=Object.freeze({enabled:false,effect:'breathe',palette:'aurora',brightness:.65,color:'#a78bfa'});
export const LIGHT_EFFECTS=Object.freeze({steady:'Steady glow',breathe:'Glowing / breathing',wave:'Flowing colors',blink:'Gentle blink'});
export const LIGHT_PALETTES=Object.freeze({
 aurora:['#8155de','#38c6c7','#527ee7'],
 sunset:['#ef7758','#f7ba56','#cf5db1'],
 ice:['#65def7','#527ee7','#9fa9ff'],
 neon:['#b45aef','#36dbc4','#f16eae'],
 christmas:['#df514c','#38a871','#d5ac52'],
 section:null,custom:null
});
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const hex=/^#[0-9a-f]{6}$/i;
export function updateLight(old=DEFAULT_LIGHT,patch={}){
 const next={...old};
 for(const key of ['enabled','effect','palette','brightness','color']){
  if(!Object.hasOwn(patch,key))continue;
  const v=patch[key];
  if(key==='enabled'&&typeof v==='boolean')next.enabled=v;
  else if(key==='effect'&&typeof v==='string'&&Object.hasOwn(LIGHT_EFFECTS,v))next.effect=v;
  else if(key==='palette'&&typeof v==='string'&&Object.hasOwn(LIGHT_PALETTES,v))next.palette=v;
  else if(key==='brightness'&&Number.isFinite(v))next.brightness=clamp(v,.1,1);
  else if(key==='color'&&typeof v==='string'&&hex.test(v))next.color=v.toLowerCase();
  else throw Error('Invalid concert light '+key+'.');
 }
 return next;
}
const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
const blend=(a,b,p)=>a.map((v,i)=>v+(b[i]-v)*p);
const toCss=c=>'rgb('+c.map(v=>Math.round(clamp(v,0,255))).join(',')+')';
export function lightFrame(settings,position,bpm,partColor='#a78bfa',reducedMotion=false,localDim=1){
 const s=settings||DEFAULT_LIGHT;
 const t=Math.max(0,Number.isFinite(position)?position:0);
 const tempo=clamp(Number.isFinite(bpm)?bpm:120,30,240);
 const colors=s.palette==='section'?[hex.test(partColor)?partColor:'#a78bfa']:s.palette==='custom'?[hex.test(s.color)?s.color:DEFAULT_LIGHT.color]:LIGHT_PALETTES[s.palette]||LIGHT_PALETTES.aurora;
 let color=rgb(colors[0]),level=.85;
 // No strobe: each breath is at least four seconds, shallow, and continuous.
 const period=Math.max(4,8*60/tempo);
 if(!reducedMotion&&s.effect==='breathe')level=.79+.11*Math.cos(2*Math.PI*t/period);
 // Soft blink: a gradual dip and rise, at most once every four seconds, never blackout/strobe.
 if(!reducedMotion&&s.effect==='blink')level=.60+.25*Math.cos(2*Math.PI*t/Math.max(4,period));
 if(!reducedMotion&&s.effect==='wave'){
  const cycle=Math.max(12,24*60/tempo),phase=t/cycle*colors.length,index=Math.floor(phase)%colors.length,f=phase-Math.floor(phase);
  color=blend(rgb(colors[index]),rgb(colors[(index+1)%colors.length]),f*f*(3-2*f));
  level=.85;
  if(colors.length===1)level=.79+.11*Math.cos(2*Math.PI*t/period);
 }
 // The controls adjust screen color intensity, not OS brightness or a camera LED.
 const intensity=clamp(s.brightness,.1,1)*clamp(localDim,.2,1)*level;
 const base=blend([16,13,28],color,intensity);
 return {center:toCss(base),edge:toCss(blend([10,9,20],base,.62)),accent:toCss(blend([120,115,143],color,.55))};
}
export function isLightActive({settings,transport,serverNow,duration,ready,connected,allowed=true}){
 return !!(settings?.enabled&&transport?.playing&&serverNow>=transport.at&&transport.position+(serverNow-transport.at)/1000<duration&&ready&&connected&&allowed);
}
export function createConcertLight(onUpdate){
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
 const get=id=>document.getElementById(id);
 const panel=el('section','panel concert-panel');panel.id='concert-panel';
 panel.append(el('div','eyebrow','STAGE LIGHTING'),el('h2','','Concert lights'));
 const intro=el('p','fine','Turn every ready speaker screen into a coordinated ambient light. Effects follow the shared playback timeline and visual beat BPM.');
 panel.append(intro);
 const enable=el('input');enable.type='checkbox';enable.id='concert-enable';
 const enableLabel=el('label','concert-switch');enableLabel.append(enable,el('span','','Enable concert lights'));
 panel.append(enableLabel);
 const controls=el('div','concert-controls');
 function field(labelText,input){const label=el('label','concert-field',labelText);label.append(input);controls.append(label);return label}
 function select(id,options){const n=el('select');n.id=id;for(const [k,v] of Object.entries(options))n.append(new Option(v,k));return n}
 const effect=select('concert-effect',LIGHT_EFFECTS);field('Effect',effect);
 const palette=select('concert-palette',{aurora:'Aurora',sunset:'Sunset',ice:'Ice blue',neon:'Neon',christmas:'Christmas',section:'Per instrument',custom:'Custom color'});field('Palette',palette);
 const color=el('input');color.type='color';color.id='concert-color';const colorLabel=field('Custom color',color);
 const intensity=el('input');intensity.type='range';intensity.id='concert-brightness';intensity.min='10';intensity.max='100';intensity.step='5';
 const amount=el('output','','65%');amount.id='concert-brightness-value';const bright=field('Light intensity',intensity);bright.append(amount);
 panel.append(controls);
 const preview=el('div','concert-preview');preview.id='concert-preview';preview.append(el('span','','LIVE PREVIEW'),el('strong','','Lighting follows the music'));
 const note=el('p','fine','Smooth effects only; gentle blink is deliberately slow. Speakers can dim or hide their own lights without affecting audio.');
 panel.append(preview,note);
 get('conductor').insertBefore(panel,get('conductor').children[1]);
 const local=el('div','concert-local');
 const allow=el('input');allow.type='checkbox';allow.id='concert-allow';allow.checked=true;
 try{allow.checked=localStorage.getItem('syncphony-light-allow')!=='0'}catch{}
 const allowLabel=el('label','concert-switch');allowLabel.append(allow,el('span','','Show concert lights on my device'));
 const localIntensity=el('input');localIntensity.type='range';localIntensity.min='20';localIntensity.max='100';localIntensity.step='5';localIntensity.value='100';localIntensity.id='concert-local-dim';
 try{const saved=localStorage.getItem('syncphony-light-dim');if(saved!==null&&Number.isFinite(Number(saved)))localIntensity.value=String(clamp(Number(saved),20,100))}catch{}
 const localLabel=el('label','concert-field','My light intensity');localLabel.append(localIntensity);
 const status=el('p','fine','Waiting for the conductor to enable concert lights.');
 local.append(allowLabel,localLabel,status);
 const speakerPanel=get('speaker').querySelector('section');speakerPanel.append(local);
 const overlay=el('div','concert-screen');overlay.id='concert-screen';overlay.hidden=true;overlay.setAttribute('aria-label','Synchronized concert lighting');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');
 const shimmer=el('div','concert-halo');shimmer.setAttribute('aria-hidden','true');
 const info=el('div','concert-now');const mark=el('span','concert-live','●  LIVE CONCERT');const section=el('strong','','Orchestra');const time=el('span','concert-time','0:00');info.append(mark,section,time);
 const foot=el('div','concert-footer');const dim=el('button','concert-button','Dim light');dim.type='button';const hide=el('button','concert-button','Hide lights');hide.type='button';foot.append(dim,hide);
 overlay.append(shimmer,info,foot);document.body.append(overlay);
 const css=el('style');css.textContent=`
.concert-panel{margin:0 0 18px;padding:20px}.concert-panel h2{margin:4px 0}.concert-switch{display:flex;gap:10px;align-items:center;margin:14px 0;font-weight:650;color:var(--text)}.concert-switch input{accent-color:#ac92ff;width:19px;height:19px;flex:none}.concert-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}.concert-field{display:flex;flex-direction:column;gap:6px;color:var(--muted);font-size:13px;font-weight:600;min-width:0}.concert-field select{width:100%;background:#10111e;border:1px solid #3a3851;color:var(--text);border-radius:9px;padding:8px;min-width:0}.concert-field input[type=color]{width:100%;height:39px;background:#10111e;border:1px solid #3a3851;border-radius:9px;padding:3px}.concert-field input[type=range]{width:100%;accent-color:#ad92ff}.concert-field output{color:var(--text);font-size:12px}.concert-preview{min-height:90px;border-radius:14px;border:1px solid #ffffff24;display:flex;flex-direction:column;justify-content:center;padding:16px;margin:16px 0 6px;background:var(--light-center,#29203f);color:white;transition:background-color .35s linear;position:relative;overflow:hidden}.concert-preview span{font-size:10px;font-weight:800;letter-spacing:.18em}.concert-preview strong{font-size:18px}.concert-local{margin-top:18px;border-top:1px solid #37344a;padding-top:12px;text-align:left}.concert-local .concert-switch{font-size:14px}.concert-local .fine{margin:6px 0}
.concert-screen{position:fixed;inset:0;z-index:1000;background:var(--light-center,#262033);color:#fff;overflow:hidden;isolation:isolate;transition:background-color .35s linear;display:flex;align-items:center;justify-content:center;font-family:inherit}.concert-screen[hidden]{display:none!important}.concert-halo{position:absolute;inset:0;z-index:-1;background:radial-gradient(ellipse at 50% 38%,transparent 5%,var(--light-edge,#181127) 95%);opacity:.75;transition:background-color .35s}.concert-now{text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;padding:22px 26px;background:#080913a6;border:1px solid #ffffff23;border-radius:24px;box-shadow:0 12px 50px #0002;max-width:86vw}.concert-live{font-size:11px;font-weight:750;letter-spacing:.22em;color:#fff}.concert-now strong{font-size:clamp(22px,7vw,50px);line-height:1.1;overflow-wrap:anywhere}.concert-time{font-variant-numeric:tabular-nums;font-size:16px;opacity:.85}.concert-footer{position:absolute;bottom:max(22px,env(safe-area-inset-bottom,0px));left:10px;right:10px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap}.concert-button{color:white;background:#111320bd;border:1px solid #ffffff55;padding:11px 18px;border-radius:30px;font-weight:650;font-size:13px}.concert-button:focus-visible{outline:3px solid white}.concert-screen .concert-button:hover{background:#141521e0}
@media(max-width:480px){.concert-controls{grid-template-columns:1fr}.concert-panel{padding:16px}.concert-preview{min-height:78px}}@media(prefers-reduced-motion:reduce){.concert-screen,.concert-preview,.concert-halo{transition:none!important}}
`;document.head.append(css);
 function saveLocal(){try{localStorage.setItem('syncphony-light-allow',allow.checked?'1':'0');localStorage.setItem('syncphony-light-dim',localIntensity.value)}catch{}}
 allow.onchange=saveLocal;localIntensity.onchange=saveLocal;
 dim.onclick=()=>{const n=Number(localIntensity.value);localIntensity.value=String(n>50?50:n>20?20:100);saveLocal();dim.textContent=n<=20?'Dim light':'Dim more'};
 function setVisible(active){
  if(active===!overlay.hidden)return;overlay.hidden=!active;get('room').inert=active;document.querySelector('header').inert=active;
  if(active)hide.focus({preventScroll:true});else if(document.activeElement===hide||document.activeElement===dim)allow.focus({preventScroll:true});
 }
 hide.onclick=()=>{allow.checked=false;saveLocal();setVisible(false)};
 overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){hide.click();e.preventDefault()}});
 enable.onchange=()=>onUpdate({enabled:enable.checked});effect.onchange=()=>onUpdate({effect:effect.value});palette.onchange=()=>onUpdate({palette:palette.value});color.onchange=()=>onUpdate({color:color.value});
 intensity.oninput=()=>{amount.textContent=intensity.value+'%'};intensity.onchange=()=>onUpdate({brightness:Number(intensity.value)/100});
 let settings=DEFAULT_LIGHT,lastDraw=0;
 const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 function sync(state,host){
  settings=state.light||DEFAULT_LIGHT;
  if(host){enable.checked=settings.enabled;effect.value=settings.effect;palette.value=settings.palette;color.value=settings.color;if(document.activeElement!==intensity){intensity.value=String(Math.round(settings.brightness*100));amount.textContent=intensity.value+'%'}colorLabel.hidden=settings.palette!=='custom';}
  else status.textContent=settings.enabled?'Concert lights enabled by conductor. They appear when you are ready and the performance starts.':'Waiting for the conductor to enable concert lights.';
 }
 function paint(target,frame){target.style.setProperty('--light-center',frame.center);target.style.setProperty('--light-edge',frame.edge);target.style.setProperty('--light-accent',frame.accent)}
 function draw({state,host,position,serverNow,ready,connected,partColor,partName,clock}){
  if(!host){
   const active=isLightActive({settings,transport:state.transport,serverNow,duration:state.duration,ready,connected,allowed:allow.checked});
   if(!active){setVisible(false);return}
   if(overlay.hidden){lastDraw=0;setVisible(true)}
   section.textContent=partName||'Orchestra';time.textContent=clock;
  }
  if(serverNow-lastDraw<95)return;lastDraw=serverNow;
  if(host){
   // A stopped host preview uses a local visual-only clock so settings can be previewed.
   const t=state.transport.playing?position:performance.now()/1000;
   paint(preview,lightFrame(settings,t,state.bpm,state.parts[0]?.color,motion.matches));
  }else paint(overlay,lightFrame(settings,position,state.bpm,partColor,motion.matches,Number(localIntensity.value)/100));
 }
 return {sync,draw};
}
