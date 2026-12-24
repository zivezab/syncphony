// Shared-clock scheduling helpers. Audio itself is always decoded from
// conductor-supplied files; these functions only calculate transport timings.
export function transportPosition(t,serverTime,duration=Infinity){
 return Math.min(duration,Math.max(0,t.position+(t.playing ? Math.max(0,serverTime-t.at)/1000 : 0)));
}
export function planPlayback({transport,serverNow,contextNow,outputLatency=0,correctionMs=0}){
 const adjusted=outputLatency-correctionMs/1000;
 // Respect a future conductor timestamp; late joiners start at the correct
 // offset rather than waiting for the next piece or replaying the beginning.
 const wallAt=Math.max(transport.at,serverNow+Math.max(140,(adjusted+.06)*1000));
 return {
  wallAt,
  contextAt:contextNow+Math.max(.025,(wallAt-serverNow)/1000-adjusted),
  position:transport.position+Math.max(0,(wallAt-transport.at)/1000)
 };
}
