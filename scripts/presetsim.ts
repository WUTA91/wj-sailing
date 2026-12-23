import { BOATS, BOAT_ORDER } from '../src/game/boats/specs';
import { SailingPhysics, compassHeadingToYaw } from '../src/game/physics';
import { WindField, SEA_PRESETS } from '../src/game/environment';
import { WaveField } from '../src/game/waves';
const DT=1/120;
for (const pid of ['gentle','classic','seabreeze','gale']) {
  const preset = SEA_PRESETS.find(p=>p.id===pid)!;
  console.log('\n==', preset.name, 'wind', preset.windSpeed, 'dir', preset.windFromDeg, 'swell', preset.swellM, 'sea', preset.seaState);
  for (const id of BOAT_ORDER) {
    const spec=BOATS[id]; const wf=new WindField(); wf.setParams({baseSpeed:preset.windSpeed,baseFromDeg:preset.windFromDeg,gustiness:preset.gustiness,shiftiness:preset.shiftiness});
    const waves=new WaveField({windSpeed:preset.windSpeed,windFromDeg:preset.windFromDeg,swellM:preset.swellM,seaState:preset.seaState,swellFromDeg:preset.swellFromDeg});
    const row=[];
    for (const twa of [50, 95, 135]) {
      const p=new SailingPhysics(spec); const heading=preset.windFromDeg+twa;
      p.resetAt(0,0,compassHeadingToYaw(heading),2.0);
      let t=0, maxHeel=0, acc=0, n=0, minSpd=9, maxSpd=0;
      for(let i=0;i<45*120;i++){ const wind=wf.sample(p.state.x,p.state.z,t); p.step(DT,{steer:0,trim:0,crew:0,autoTrim:true,autoCrew:true,tackRequested:false},{wind,currentEast:0.05,currentSouth:0.035,time:t,waveField:waves}); t+=DT;
        if(i>120*15){ maxHeel=Math.max(maxHeel, Math.abs(p.state.roll+p.state.waveRoll)); acc+=p.debug.sog; n++; minSpd=Math.min(minSpd,p.debug.sog); maxSpd=Math.max(maxSpd,p.debug.sog);} }
      row.push(`TWA${twa}: ${(acc/n*1.944).toFixed(1)}kn (${(minSpd*1.944).toFixed(1)}-${(maxSpd*1.944).toFixed(1)}) heel avg ${((p.state.roll)*57.3).toFixed(0)}° max ${(maxHeel*57.3).toFixed(0)}°`);
    }
    console.log(` ${spec.name.padEnd(8)} ${row.join(' | ')}`);
  }
}
