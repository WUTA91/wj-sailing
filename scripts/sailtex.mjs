import { chromium } from 'playwright-core';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1560, height: 640 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => logs.push('ERR ' + e.message));
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__fushan, { timeout: 90000 }).catch(() => {});
const only = process.env.ONLY || '';
const info = await page.evaluate(async (only) => {
  const tex = await import('/src/game/boats/boatTextures.ts');
  const specs = await import('/src/game/boats/specs.ts');
  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;background:#3b4a55;display:flex;gap:10px;padding:10px;align-items:flex-start';
  const out = [];
  for (const id of specs.BOAT_ORDER) {
    if (only && id !== only) continue;
    const t = tex.makeSailTexture(specs.BOATS[id]);
    const src = t.image;
    const c = document.createElement('canvas');
    const scale = 0.36;
    c.width = src.width * scale; c.height = src.height * scale;
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    c.style.cssText = 'display:block;background:#fff';
    const wrap = document.createElement('div');
    wrap.appendChild(c);
    const lab = document.createElement('div');
    lab.textContent = id; lab.style.cssText = 'color:#fff;font:600 16px sans-serif;margin-top:6px';
    wrap.appendChild(lab);
    document.body.appendChild(wrap);
    // also export a detail crop for close inspection
    if (only) {
      const raw = document.createElement('canvas'); raw.width = src.width; raw.height = src.height;
      raw.getContext('2d').drawImage(src, 0, 0);
      raw.style.cssText = 'display:block;width:520px;height:780px;margin-left:14px';
      document.body.appendChild(raw);
    }
    out.push(id + ' ' + src.width + 'x' + src.height);
  }
  return out;
}, only);
console.log(info.join(' | '));
await page.waitForTimeout(600);
await page.screenshot({ path: only ? `shots/sailtex-${only}.png` : 'shots/sailtex-all.png', fullPage: false });
console.log('logs:', logs.slice(0, 6).join('\n') || 'none');
await browser.close();
