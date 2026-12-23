import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const W = 1440, H = 900;
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--no-sandbox','--autoplay-policy=no-user-gesture-required','--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 150000 });
await page.waitForTimeout(1500);
const shot = async (name) => { await page.screenshot({ path: `shots/f-${name}.png` }); };
const step = async (n) => page.evaluate((n) => { const g = window.__fushan; for (let i = 0; i < n; i++) { g.simTime += 1 / 60; g.update(1 / 60); } g.cameraRig.snap(); for (let i = 0; i < 10; i++) { g.simTime += 1 / 60; g.update(1 / 60); } }, n);

// Boat drawer
await page.click('#btn-boats'); await page.waitForTimeout(800); await shot('boats-ilca7');
await page.click('.boat-card[data-id="optimist"]'); await page.waitForTimeout(1000); await shot('boats-op');
await page.click('#bd-close-btn'); await page.waitForTimeout(400);
// Sea drawer in menu
await page.click('#btn-sea'); await page.waitForTimeout(800); await shot('sea-drawer');
await page.click('.sea-card[data-preset="gale"]'); await page.waitForTimeout(1500); await shot('menu-gale');
await page.click('.sea-card[data-preset="classic"]'); await page.waitForTimeout(800);
await page.click('#btn-sea-close'); await page.waitForTimeout(300);

// Sail with ILCA7 (select again)
await page.click('#btn-boats'); await page.waitForTimeout(400);
await page.click('.boat-card[data-id="ilca7"]'); await page.waitForTimeout(700);
await page.click('#bd-sail-btn'); await page.waitForTimeout(1800); await shot('start');
console.log('after start', await page.evaluate(() => { const g = window.__fushan; return { mode: g.mode, spec: g.spec.id, z: +g.physics.state.z.toFixed(1), speed: +(g.physics.debug.sog*1.94).toFixed(2) }; }));

// Open water, classic
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(12, 210, 0, 2.4); g.cameraRig.snap(); });
await step(240); await shot('open-classic');

// Gale via HUD drawer
await page.click('#btn-hud-env'); await page.waitForTimeout(400); await page.click('.sea-card[data-preset="gale"]'); await page.waitForTimeout(400); await page.click('#btn-sea-close'); await page.waitForTimeout(300);
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(12, 210, (180 - (g.settings.sea.windFromDeg + 122)) * Math.PI / 180, 2.8); g.cameraRig.snap(); });
await step(300); await page.waitForTimeout(600); await shot('open-gale');
console.log('gale', await page.evaluate(() => { const g = window.__fushan; return { speed: +(g.physics.debug.sog*1.94).toFixed(1), heel: +(g.physics.state.roll*57.3).toFixed(1), tws: +g.physics.debug.tws.toFixed(1) }; }));

// Gentle
await page.click('#btn-hud-env'); await page.waitForTimeout(300); await page.click('.sea-card[data-preset="gentle"]'); await page.waitForTimeout(300); await page.click('#btn-sea-close');
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(12, 210, 0, 2.0); g.cameraRig.snap(); });
await step(280); await page.waitForTimeout(500); await shot('open-gentle');
console.log('gentle', await page.evaluate(() => { const g = window.__fushan; return { speed: +(g.physics.debug.sog*1.94).toFixed(1), heel: +(g.physics.state.roll*57.3).toFixed(1), tws: +g.physics.debug.tws.toFixed(1) }; }));

// Back to classic for camera checks
await page.click('#btn-hud-env'); await page.waitForTimeout(300); await page.click('.sea-card[data-preset="classic"]'); await page.waitForTimeout(300); await page.click('#btn-sea-close');
await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(12, 210, 0.18, 2.6); g.cameraRig.snap(); });
await step(160);
for (const [mode, label] of [['close','close'], ['helm','helm'], ['drone','drone']]) {
  await page.evaluate((mode) => { const g = window.__fushan; g.cameraRig.setMode(mode, true); g.cameraRig.snap(); for (let i = 0; i < 8; i++) { g.simTime += 1/60; g.update(1/60); } }, mode);
  await page.waitForTimeout(700); await shot(`cam-${label}`);
}
await page.evaluate(() => { const g = window.__fushan; g.cameraRig.setMode('chase', true); g.cameraRig.snap(); });

// Upwind + tack assist (keyboard Space)
await page.evaluate(() => { const g = window.__fushan; const rad = Math.PI/180; g.physics.resetAt(40, 250, (180 - (g.settings.sea.windFromDeg + 50)) * rad, 2.4); g.cameraRig.snap(); });
await step(200); await shot('upwind'); console.log('upwind', await page.evaluate(() => { const g = window.__fushan; return { hdg: Math.round((180 - g.physics.state.yaw*180/Math.PI + 360) % 360), awa: Math.round(g.physics.debug.awaDeg), speed: +(g.physics.debug.sog*1.94).toFixed(1), side: g.physics.state.sailSide }; }));
await page.keyboard.press('Space'); await page.waitForTimeout(100);
await page.evaluate(() => { const g = window.__fushan; for (let i = 0; i < 420; i++) { g.simTime += 1/60; g.update(1/60); } g.cameraRig.snap(); });
await page.waitForTimeout(500); await shot('upwind-after-tack'); console.log('after tack', await page.evaluate(() => { const g = window.__fushan; return { hdg: Math.round((180 - g.physics.state.yaw*180/Math.PI + 360) % 360), awa: Math.round(g.physics.debug.awaDeg), speed: +(g.physics.debug.sog*1.94).toFixed(1), side: g.physics.state.sailSide, assist: g.physics.state.assistActive, tackPending: g.tackPending }; }));

// Manual trim and crew toggles
await page.click('#chip-trim'); await page.click('#chip-crew'); await page.waitForTimeout(500); await shot('manual-ui');
console.log('assist flags', await page.evaluate(() => { const g = window.__fushan; return { autoTrim: g.ui.autoTrim, autoCrew: g.ui.autoCrew, bodyManual: document.body.classList.contains('manual-crew') }; }));
await page.click('#chip-trim'); await page.click('#chip-crew');

// Pause + guide
await page.keyboard.press('Escape'); await page.waitForTimeout(500); await shot('pause');
await page.click('#btn-pause-guide'); await page.waitForTimeout(900); await shot('guide');
await page.click('#btn-guide-ok'); await page.waitForTimeout(300);
console.log('paused after guide', await page.evaluate(() => ({ pu: window.__fushan.paused, pauseOpen: window.__fushan.ui.pauseOpen })));
await page.keyboard.press('Escape'); await page.waitForTimeout(400);
console.log('paused after esc', await page.evaluate(() => ({ pu: window.__fushan.paused, pauseOpen: window.__fushan.ui.pauseOpen })));
console.log('errors:', errs.filter(e => !e.includes('favicon')).slice(0, 10).join('\n') || 'none');
await browser.close();
