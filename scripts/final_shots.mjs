import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const W = 1440, H = 900;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--no-sandbox','--autoplay-policy=no-user-gesture-required','--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errs = [];
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('favicon')) errs.push(m.text().slice(0,200)); });
page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan && !document.getElementById('menu').classList.contains('hidden'), { timeout: 90000 });
await page.waitForTimeout(2200);
await page.screenshot({ path: 'shots/final-menu.png' });
await page.click('#btn-sail'); await page.waitForTimeout(1900);
await page.screenshot({ path: 'shots/final-start.png' });
const step = async (n) => page.evaluate((n) => { const g = window.__fushan; for (let i = 0; i < n; i++) { g.simTime += 1/60; g.update(1/60); } g.cameraRig.snap(); for (let i = 0; i < 18; i++) { g.simTime += 1/60; g.update(1/60); } }, n);
const sailWith = async (preset, twa, speed, frames) => {
  await page.evaluate((preset) => { const g = window.__fushan; g.settings.sea.presetId = preset; const card = document.querySelector(`.sea-card[data-preset="${preset}"]`); if (card) card.click(); }, preset);
  await page.evaluate(({twa, speed}) => { const g = window.__fushan; g.physics.resetAt(12, 235, (180 - (g.settings.sea.windFromDeg + twa)) * Math.PI / 180, speed); g.cameraRig.snap(); }, {twa, speed});
  await step(frames);
};
await sailWith('classic', 122, 2.4, 250); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/final-classic-chase.png' });
// Photo-mode cinematic close + drone
await page.evaluate(() => { const g = window.__fushan; g.togglePhoto(); g.cameraRig.setMode('close', true); g.cameraRig.snap(); });
await step(30); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/final-classic-close.png' });
await page.evaluate(() => { const g = window.__fushan; g.cameraRig.setMode('drone', true); g.cameraRig.snap(); });
await step(30); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/final-classic-drone.png' });
await page.evaluate(() => { const g = window.__fushan; g.togglePhoto(); g.cameraRig.setMode('chase', true); g.cameraRig.snap(); });
await page.waitForTimeout(300);
// Gale
await page.evaluate(() => { document.getElementById('btn-hud-env').click(); }); await page.waitForTimeout(300);
await page.click('.sea-card[data-preset="gale"]'); await page.waitForTimeout(300); await page.click('#btn-sea-close');
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(15, 250, (180 - (g.settings.sea.windFromDeg + 118)) * Math.PI / 180, 2.8); g.cameraRig.snap(); });
await step(280); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/final-gale.png' });
console.log('gale', await page.evaluate(() => { const g = window.__fushan; return { kn: +(g.physics.debug.sog*1.944).toFixed(1), heel: +(g.physics.state.roll*57.3).toFixed(0), x: +g.physics.state.x.toFixed(0), z: +g.physics.state.z.toFixed(0) }; }));
// Gentle
await page.evaluate(() => { document.getElementById('btn-hud-env').click(); }); await page.waitForTimeout(300);
await page.click('.sea-card[data-preset="gentle"]'); await page.waitForTimeout(300); await page.click('#btn-sea-close');
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(4, 230, (180 - (g.settings.sea.windFromDeg + 138)) * Math.PI / 180, 2.2); g.cameraRig.snap(); });
await step(260); await page.waitForTimeout(600); await page.screenshot({ path: 'shots/final-gentle.png' });
console.log('errors:', errs.slice(0,6).join(' | ') || 'none');
await browser.close();
