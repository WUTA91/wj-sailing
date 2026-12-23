import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const url = process.env.URL || 'http://localhost:5173/';
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan && document.getElementById('menu') && !document.getElementById('menu').classList.contains('hidden'), { timeout: 90000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: `shots/v2-menu-${W}x${H}.png` });
if (process.env.SAIL !== '0') {
  await page.click('#btn-sail');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `shots/v2-start-${W}x${H}.png` });
  // Teleport to open water and step physics deterministically.
  await page.evaluate(() => {
    const g = window.__fushan;
    g.physics.resetAt(12, 190, 0, 2.4);
    g.cameraRig.snap();
    for (let i = 0; i < 300; i++) { g.simTime += 1 / 60; g.update(1 / 60); }
    g.cameraRig.snap();
    for (let i = 0; i < 20; i++) { g.simTime += 1 / 60; g.update(1 / 60); }
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `shots/v3-open-chase-${W}x${H}.png` });
  console.log('state', await page.evaluate(() => { const g = window.__fushan; return { x: g.physics.state.x, z: g.physics.state.z, speedKn: g.physics.debug.sog * 1.94384, heel: g.physics.state.roll * 57.3, fps: g.resolvedQuality }; }));
  // Photo-mode beauty shots with different cameras.
  await page.evaluate(() => { const g = window.__fushan; window.__fushan.togglePhoto(); g.cameraRig.setMode('close', true); g.cameraRig.snap(); for (let i = 0; i < 12; i++) { g.simTime += 1 / 60; g.update(1 / 60); } });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `shots/v3-open-close-${W}x${H}.png` });
  await page.evaluate(() => { const g = window.__fushan; g.cameraRig.setMode('drone', true); g.cameraRig.snap(); for (let i = 0; i < 12; i++) { g.simTime += 1 / 60; g.update(1 / 60); } });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `shots/v3-open-drone-${W}x${H}.png` });
  await page.evaluate(() => { const g = window.__fushan; g.cameraRig.setMode('helm', true); g.cameraRig.snap(); for (let i = 0; i < 40; i++) { g.simTime += 1 / 60; g.update(1 / 60); } });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `shots/v3-open-helm-${W}x${H}.png` });
}
console.log('errors:', logs.slice(0, 12).join('\n') || 'none');
await browser.close();
