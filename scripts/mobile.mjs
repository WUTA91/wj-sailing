import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--no-sandbox','--autoplay-policy=no-user-gesture-required'] });
async function run(name, W, H, mobile) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, userAgent: mobile ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36' : undefined });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('favicon')) errs.push(m.text().slice(0, 200)); });
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__fushan && !document.getElementById('menu').classList.contains('hidden'), { timeout: 90000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `shots/mob-${name}-menu.png` });
  console.log(name, 'touch', await page.evaluate(() => ({ touch: document.body.classList.contains('touch'), coarse: matchMedia('(pointer: coarse)').matches, vw: innerWidth, vh: innerHeight })));
  if (mobile) await page.tap('#btn-sail'); else await page.click('#btn-sail');
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `shots/mob-${name}-sail.png` });
  await page.evaluate(() => { const g = window.__fushan; g.physics.resetAt(12, 220, 0.15, 2.4); g.cameraRig.snap(); for (let i = 0; i < 160; i++) { g.simTime += 1/60; g.update(1/60); } g.cameraRig.snap(); for (let i = 0; i < 20; i++) { g.simTime += 1/60; g.update(1/60); } });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `shots/mob-${name}-open.png` });
  console.log(name, 'errs', errs.slice(0, 4).join(' | ') || 'none');
  await ctx.close();
}
await run('land', 844, 390, true);
await run('port', 390, 844, true);
await run('small', 667, 375, true);
await browser.close();
