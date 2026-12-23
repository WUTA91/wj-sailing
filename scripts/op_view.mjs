import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const W = 1280, H = 800;
const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=1'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 150000 });
await page.waitForTimeout(600);
await page.click('#btn-boats');
await page.waitForTimeout(400);
await page.click('.boat-card[data-id="optimist"]');
await page.waitForTimeout(900);
await page.click('#bd-sail-btn');
await page.waitForTimeout(1500);
const step = async (n) => page.evaluate((n) => { const g = window.__fushan; for (let i = 0; i < n; i++) { g.simTime += 1 / 60; g.update(1 / 60); } g.cameraRig.snap(); for (let i = 0; i < 14; i++) { g.simTime += 1 / 60; g.update(1 / 60); } }, n);
const reset = async (off) => {
  await page.evaluate((off) => {
    const g = window.__fushan;
    g.physics.resetAt(20, 236, (180 - (g.settings.sea.windFromDeg + off)) * Math.PI / 180, 2.6);
    g.cameraRig.snap();
  }, off);
  await step(220);
};
await reset(122);
await page.waitForTimeout(400);
await page.screenshot({ path: 'shots/op2-chase.png' });
console.log('state', await page.evaluate(() => { const g = window.__fushan; return { spec: g.spec.id, kn: +(g.physics.debug.sog * 1.944).toFixed(1), heel: +(g.physics.state.roll * 57.3).toFixed(0), boom: +(g.physics.state.boomSigned * 57.3).toFixed(0), yaw: +(g.physics.state.yaw * 57.3).toFixed(0) }; }));
await page.evaluate(() => { const g = window.__fushan; if (!g.ui.photoMode) g.togglePhoto(); g.cameraRig.setMode('close', true); });
const shotOrbit = async (name, oy, op, o = {}) => {
  await page.evaluate(({ oy, op, o }) => {
    const g = window.__fushan;
    if (o.chaseH !== undefined) { g.spec.camera.chaseHeight = o.chaseH; }
    if (o.chaseD !== undefined) { g.spec.camera.chaseDistance = o.chaseD; }
    g.cameraRig.setMode(o.mode || 'close', false);
    g.cameraRig.zoom = o.zoom || 1;
    g.cameraRig.orbitYaw = oy;
    g.cameraRig.orbitPitch = op;
    g.cameraRig.snap();
    for (let i = 0; i < 8; i++) { g.simTime += 1 / 60; g.update(1 / 60); }
  }, { oy, op, o });
  await page.waitForTimeout(450);
  await page.screenshot({ path: `shots/${name}.png` });
};
// Low, eye-level beam shots (temporarily flatten the close-cam rig).
await shotOrbit('op2-beam-a', 1.0708, 0.03, { chaseH: 1.05, chaseD: 6.2 });
await shotOrbit('op2-beam-b', -2.0708, 0.03, { chaseH: 1.05, chaseD: 6.2 });
// Sailing closer to the wind so the boom sits nearer the centreline.
await page.evaluate(() => { const g = window.__fushan; g.ui.togglePhoto(); });
await reset(92);
console.log('reach', await page.evaluate(() => { const g = window.__fushan; return { kn: +(g.physics.debug.sog * 1.944).toFixed(1), heel: +(g.physics.state.roll * 57.3).toFixed(0), boom: +(g.physics.state.boomSigned * 57.3).toFixed(0), awa: Math.round(g.physics.debug.awaDeg) }; }));
await page.evaluate(() => { const g = window.__fushan; if (!g.ui.photoMode) g.togglePhoto(); });
await shotOrbit('op2-reach-beam-a', 1.0708, 0.02, { chaseH: 0.95, chaseD: 6.0 });
await shotOrbit('op2-reach-beam-b', -2.0708, 0.02, { chaseH: 0.95, chaseD: 6.0 });
await shotOrbit('op2-reach-q1', -3.6, 0.06, { chaseH: 1.2, chaseD: 5.6 });
await shotOrbit('op2-reach-q2', 2.3, 0.08, { chaseH: 1.2, chaseD: 5.6 });
await shotOrbit('op2-close-a', 0.0, 0.06, {});
await shotOrbit('op2-astern', -0.55, 0.12, {});
await shotOrbit('op2-drone', 0.3, 0.05, { mode: 'drone', chaseH: 2.8, chaseD: 6.4 });
await shotOrbit('op2-helm', 0.0, 0.0, { mode: 'helm' });
console.log('errors:', errs.filter((e) => !e.includes('favicon')).slice(0, 10).join('\n') || 'none');
await browser.close();
