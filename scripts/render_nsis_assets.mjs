import { chromium } from 'playwright-core';
import fs from 'fs';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const jobs = [
  ['build/nsis/sidebar.html', 'build/nsis/sidebar.png', 164, 314],
  ['build/nsis/sidebar.html', 'build/nsis/uninstallerSidebar.png', 164, 314],
  ['build/nsis/header.html', 'build/nsis/header.png', 150, 57],
];
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--force-device-scale-factor=1'] });
for (const [src, out, w, h] of jobs) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/' + src);
  await page.waitForTimeout(250);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
  console.log('rendered', out);
}
await browser.close();
