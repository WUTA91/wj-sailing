import { BOATS, BOAT_ORDER } from '../src/game/boats/specs';
import { SailingPhysics, compassHeadingToYaw, headingCompassDeg } from '../src/game/physics';
import { WindField, type WindSample } from '../src/game/environment';
import { WaveField } from '../src/game/waves';

const DT = 1 / 120;

function steadyWind(speed: number, fromDeg: number): WindSample {
  const r = (fromDeg * Math.PI) / 180;
  return {
    speed,
    fromDeg,
    flowX: -Math.sin(r),
    flowZ: Math.cos(r),
    gustRatio: 1,
    inGust: false,
    shiftDeg: 0,
  };
}

function runCourse(spec: any, tws: number, windFrom: number, twa: number, seconds: number, waves?: WaveField) {
  const p = new SailingPhysics(spec);
  const heading = windFrom + twa;
  p.resetAt(0, 0, compassHeadingToYaw(heading), 0.4);
  const envWind = steadyWind(tws, windFrom);
  const env = { wind: envWind, currentEast: 0, currentSouth: 0, time: 0, waveField: waves };
  const input = { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false };
  let maxHeel = 0;
  for (let i = 0; i < seconds / DT; i++) {
    env.time = i * DT;
    p.step(DT, input, env);
    maxHeel = Math.max(maxHeel, Math.abs(p.state.roll + p.state.waveRoll));
  }
  return {
    speedKn: p.debug.sog * 1.94384,
    stwKn: p.debug.stw * 1.94384,
    heelDeg: ((p.state.roll + p.state.waveRoll) * 180) / Math.PI,
    maxHeelDeg: (maxHeel * 180) / Math.PI,
    leeway: p.debug.leeway,
    awa: p.debug.awaDeg,
    alpha: p.debug.alphaDeg,
    boom: p.debug.boomDeg,
    heading: headingCompassDeg(p.state.yaw),
    luff: p.debug.luffing,
  };
}

console.log('=== Polar check (TWS 6.8 m/s, steady, no waves, 40s) ===');
for (const id of BOAT_ORDER) {
  const spec = BOATS[id];
  console.log(`\n${spec.name}  S=${spec.sailArea} m2  mass=${spec.physics.mass} kg`);
  for (const twa of [40, 50, 65, 90, 120, 150, 170]) {
    const r = runCourse(spec, 6.8, 20, twa, 40);
    console.log(
      `  TWA ${String(twa).padStart(3)}  SOG ${r.speedKn.toFixed(2)} kn  heel ${r.heelDeg.toFixed(1)}° (max ${r.maxHeelDeg.toFixed(1)}°)  leeway ${r.leeway.toFixed(2)} m/s  AWA ${r.awa.toFixed(0)}°  alpha ${r.alpha.toFixed(0)}°  boom ${r.boom.toFixed(0)}°`,
    );
  }
}

console.log('\n=== Wind strength sweep at TWA 90° ===');
for (const tws of [4.2, 6.8, 8.6, 11.2, 13.5]) {
  const row = BOAT_ORDER.map((id) => `${BOATS[id].name}:${runCourse(BOATS[id], tws, 20, 90, 40).speedKn.toFixed(1)}kn/${runCourse(BOATS[id], tws, 20, 90, 40).heelDeg.toFixed(0)}°`);
  console.log(`  TWS ${tws.toFixed(1)} m/s: ${row.join('  ')}`);
}

console.log('\n=== Upwind VMG (TWS 6.8, TWA 45°) ===');
for (const id of BOAT_ORDER) {
  const r = runCourse(BOATS[id], 6.8, 20, 45, 60);
  const vmg = r.speedKn * Math.cos((45 * Math.PI) / 180);
  console.log(`  ${BOATS[id].name}: boat speed ${r.speedKn.toFixed(2)} kn, VMG ${vmg.toFixed(2)} kn, heel ${r.heelDeg.toFixed(1)}°`);
}

console.log('\n=== Tack assist test: ILCA 7, TWA 45°, trigger at t=25s ===');
{
  const spec = BOATS.ilca7;
  const p = new SailingPhysics(spec);
  const heading = 20 + 45;
  p.resetAt(0, 0, compassHeadingToYaw(heading), 2.5);
  const env = { wind: steadyWind(6.8, 20), currentEast: 0, currentSouth: 0, time: 0 };
  const input = { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false };
  let triggered = false;
  let triggerTime = 0;
  let completedTime = 0;
  let origin = { x: p.state.x, z: p.state.z };
  for (let i = 0; i < 55 / DT; i++) {
    env.time = i * DT;
    if (!triggered && env.time >= 22) {
      input.tackRequested = true;
      triggered = true;
      triggerTime = env.time;
      origin = { x: p.state.x, z: p.state.z };
    } else input.tackRequested = false;
    p.step(DT, input, env);
    if (triggered && !completedTime && !p.state.assistActive && env.time > triggerTime + 0.5) {
      completedTime = env.time;
      console.log(`  assist finished in ${(completedTime - triggerTime).toFixed(2)} s; heading=${headingCompassDeg(p.state.yaw).toFixed(1)}° yawRate=${p.state.yawRate.toFixed(2)} speed=${p.debug.sog.toFixed(2)}m/s`);
    }
    if (triggered && !input.tackRequested && i % 480 === 0) {
      console.log(`  t+${(env.time - triggerTime).toFixed(1)}s yaw=${headingCompassDeg(p.state.yaw).toFixed(1)}° speed=${p.debug.sog.toFixed(2)}m/s heel=${((p.state.roll * 180) / Math.PI).toFixed(1)}° AWA=${p.debug.awaDeg.toFixed(0)}° side=${p.state.sailSide} active=${p.state.assistActive}`);
    }
  }
  const dx = p.state.x - origin.x;
  const dz = p.state.z - origin.z;
  // Upwind is toward the wind source (bearing 20°): vector = (sin20, -cos20).
  const vmg = (dx * Math.sin((20 * Math.PI) / 180) + dz * -Math.cos((20 * Math.PI) / 180)) / (env.time - triggerTime);
  console.log(`  net upwind VMG over run: ${(vmg * 1.94384).toFixed(2)} kn`);
}

console.log('\n=== Gusty wind + waves + current: 90s dynamic run, ILCA 7 broad reach ===');
{
  const wf = new WindField();
  const wave = new WaveField({
    windSpeed: 6.8,
    windFromDeg: 20,
    swellM: 0.5,
    seaState: 0.55,
    swellFromDeg: 160,
  });
  const p = new SailingPhysics(BOATS.ilca7);
  p.resetAt(0, 0, compassHeadingToYaw(20 + 135), 0.6);
  const input = { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false };
  const hist: string[] = [];
  let maxHeave = 0;
  let maxSpeed = 0;
  for (let i = 0; i < 90 / DT; i++) {
    const t = i * DT;
    const w = wf.sample(p.state.x, p.state.z, t);
    const env = { wind: w, currentEast: 0.08, currentSouth: 0.04, time: t, waveField: wave };
    p.step(DT, input, env);
    maxHeave = Math.max(maxHeave, Math.abs(p.state.heave));
    maxSpeed = Math.max(maxSpeed, p.debug.sog);
    if (i % (10 * 120) === 0) {
      hist.push(`t=${t.toFixed(0)}s speed=${p.debug.sog.toFixed(2)}m/s heel=${(((p.state.roll + p.state.waveRoll) * 180) / Math.PI).toFixed(1)}° TWS=${w.speed.toFixed(1)}`);
    }
  }
  console.log(hist.join('\n'));
  console.log(`max heave ${maxHeave.toFixed(2)} m, max speed ${(maxSpeed * 1.94384).toFixed(1)} kn, final pos (${p.state.x.toFixed(0)}, ${p.state.z.toFixed(0)})`);
}

console.log('\n=== No-go zone recovery: ILCA 7 pointed 10° off wind, stop, then bear away ===');
{
  const p = new SailingPhysics(BOATS.ilca7);
  p.resetAt(0, 0, compassHeadingToYaw(25), 0.1);
  const env = { wind: steadyWind(6.8, 20), currentEast: 0, currentSouth: 0, time: 0 };
  const input = { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false };
  for (let i = 0; i < 12 / DT; i++) {
    env.time = i * DT;
    input.steer = 0;
    p.step(DT, input, env);
  }
  console.log(`  after 12s in irons: speed=${p.debug.sog.toFixed(2)}m/s AWA=${p.debug.awaDeg.toFixed(0)}° boom=${p.debug.boomDeg.toFixed(0)}° luff=${p.debug.luffing.toFixed(2)}`);
  input.steer = -1;
  for (let i = 0; i < 8 / DT; i++) {
    env.time = 12 + i * DT;
    p.step(DT, input, env);
  }
  console.log(`  after 8s bearing away: heading=${headingCompassDeg(p.state.yaw).toFixed(0)}° speed=${p.debug.sog.toFixed(2)}m/s AWA=${p.debug.awaDeg.toFixed(0)}°`);
}
