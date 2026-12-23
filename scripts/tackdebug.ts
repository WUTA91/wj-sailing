import { BOATS } from '../src/game/boats/specs';
import { SailingPhysics, compassHeadingToYaw, headingCompassDeg } from '../src/game/physics';
import { WindField } from '../src/game/environment';
import { WaveField } from '../src/game/waves';
const spec = BOATS.ilca7; const p = new SailingPhysics(spec);
const wf = new WindField(); const waves = new WaveField({ windSpeed: 6.8, windFromDeg: 42, swellM: 0.5, seaState: 0.55, swellFromDeg: 160 });
const base=42; p.resetAt(40,250,compassHeadingToYaw(base+50),2.4);
const dt=1/120; let t=0;
for(let i=0;i<12*120;i++){ const wind=wf.sample(p.state.x,p.state.z,t); p.step(dt,{steer:0,trim:0,crew:0,autoTrim:true,autoCrew:true,tackRequested:false},{wind,currentEast:0.05,currentSouth:0.035,time:t,waveField:waves}); t+=dt; }
console.log('before', headingCompassDeg(p.state.yaw).toFixed(1), 'speed', p.debug.sog.toFixed(2), 'awa', p.debug.awaDeg.toFixed(0), 'side', p.state.sailSide, 'fs approx', p.debug.apparentRelDeg.toFixed(0));
for(let i=0;i<8*120;i++){ const wind=wf.sample(p.state.x,p.state.z,t); p.step(dt,{steer:0,trim:0,crew:0,autoTrim:true,autoCrew:true,tackRequested:i===0},{wind,currentEast:0.05,currentSouth:0.035,time:t,waveField:waves}); t+=dt;
 if(i%30===0) console.log('t+'+((i+1)*dt).toFixed(2),'hdg',headingCompassDeg(p.state.yaw).toFixed(1),'spd',p.debug.sog.toFixed(2),'awa',p.debug.awaDeg.toFixed(0),'side',p.state.sailSide,'assist',p.state.assistActive,'flip',p.state.assistFlipped,'dir',p.state.assistDir,'steer',p.state.steerSmoothed.toFixed(2),'yawRate',p.state.yawRate.toFixed(2),'heel',(p.state.roll*57.3).toFixed(0),'fsRel',p.debug.apparentRelDeg.toFixed(0)); }
