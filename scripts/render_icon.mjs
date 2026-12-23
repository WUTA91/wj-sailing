import { chromium } from 'playwright-core';
import fs from 'fs';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const svg = fs.readFileSync('build/icon.svg', 'utf8');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
await page.screenshot({ path: 'build/icon-1024.png', omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
await browser.close();
