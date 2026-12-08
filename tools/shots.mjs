// Batch screenshots in one browser: node tools/shots.mjs out-dir name=url [name=url ...]
import { chromium } from '@playwright/test';
const [outDir, ...pairs] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/503|TUNNEL|Failed to load resource/.test(m.text())) console.log('[console]', m.text().slice(0, 200)); });
for (const pair of pairs) {
  const i = pair.indexOf('=');
  const name = pair.slice(0, i);
  const url = pair.slice(i + 1);
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log('shot', name);
}
await browser.close();
