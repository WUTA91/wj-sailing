import { BOATS } from '../src/game/boats/specs';
import { SailingPhysics } from '../src/game/physics';
import { WindField } from '../src/game/environment';

const DT = 1 / 120;
const p = new SailingPhysics(BOATS.optimist);
p.resetAt(1.2, -1.0, 0.803, 0.0);
const wf = new WindField();
let t = 0;
const N = Math.round(4.1667 / DT);
for (let i = 0; i < N; i++) {
  const wind = wf.sample(p.state.x, p.state.z, t);
  p.step(DT, { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false }, { wind, currentEast: 0, currentSouth: 0, time: t });
  t += DT;
}
const d = p.debug;
const kn = (d.sog * 1.943844);
const hdg = ((180 - (p.state.yaw * 180) / Math.PI) % 360 + 360) % 360;
console.log(`web   t=4.167 kn=${kn.toFixed(2)} hdg=${hdg.toFixed(1)} awa=${d.awaDeg.toFixed(1)} boom=${d.boomDeg.toFixed(1)} roll=${(p.state.roll * 57.2958).toFixed(1)} hel=${(p.state.roll * 57.2958).toFixed(1)} tws=${d.tws.toFixed(2)} twd=${d.twd.toFixed(1)}`);
