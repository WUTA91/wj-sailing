import { WindField, SEA_PRESETS } from '../src/game/environment';
const wf = new WindField();
for (const p of SEA_PRESETS) {
  wf.setParams({ baseSpeed: p.windSpeed, baseFromDeg: p.windFromDeg, gustiness: p.gustiness, shiftiness: p.shiftiness });
  let min = 9, max = 0, sum = 0, n = 0, gustFrac = 0, maxShift = 0;
  for (let t = 0; t < 600; t += 0.5) {
    for (let k = 0; k < 4; k++) {
      const w = wf.sample(-300 + k * 220, 100 + k * 180, t);
      min = Math.min(min, w.gustRatio); max = Math.max(max, w.gustRatio); sum += w.gustRatio; n++;
      if (w.inGust) gustFrac++;
      maxShift = Math.max(maxShift, Math.abs(w.shiftDeg));
    }
  }
  const a = wf.sample(0, 100, 50), b = wf.sample(180, 300, 50);
  console.log(p.id.padEnd(9), 'gust min', min.toFixed(2), 'max', max.toFixed(2), 'mean', (sum / n).toFixed(3), 'gust%', Math.round((gustFrac / n) * 100), 'maxShift', maxShift.toFixed(1), '| spatial diff@t50', (a.gustRatio - b.gustRatio).toFixed(3), 'speed', a.speed.toFixed(1), b.speed.toFixed(1));
}
