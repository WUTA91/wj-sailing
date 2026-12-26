import { chromium } from 'playwright-core';
import fs from 'fs';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--no-sandbox'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan, { timeout: 90000 }).catch(() => {});
const out = await page.evaluate(async () => {
  const tex = await import('/src/game/boats/boatTextures.ts');
  const specs = await import('/src/game/boats/specs.ts');
  const res = {};
  for (const id of ['optimist', 'topper', 'ilca6', 'ilca7']) {
    const t = tex.makeSailTexture(specs.BOATS[id]);
    res[id] = t.image.toDataURL('image/png');
  }
  const decal = tex.makeHullDecalTexture(specs.BOATS.optimist);
  res.decalOp = decal.image.toDataURL('image/png');
  return res;
});
fs.mkdirSync('godot/textures', { recursive: true });
for (const [k, v] of Object.entries(out)) {
  const buf = Buffer.from(v.split(',')[1], 'base64');
  const name = k === 'decalOp' ? 'op_decal.png' : `sail_${k}.png`;
  fs.writeFileSync(`godot/textures/${name}`, buf);
  console.log(name, buf.length);
}
await browser.close();
