// Renders the visual harness to PNGs so the design can be reviewed (and diffed)
// without opening a live Google Flights search.

import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'demo/screenshots');

await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

for (const theme of ['light', 'dark']) {
  await page.goto(`file://${path.join(root, 'demo/index.html')}?auto&theme=${theme}`);
  await page.waitForSelector('#gfe-panel');
  await page.waitForTimeout(500); // let the entrance animation settle
  await page.screenshot({ path: path.join(out, `${theme}.png`) });
  console.log(`  demo/screenshots/${theme}.png`);
}

// Heatmap variant, for the store listing.
await page.goto(`file://${path.join(root, 'demo/index.html')}?auto`);
await page.click('.gfe-toggle');
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(out, 'heatmap.png') });
console.log('  demo/screenshots/heatmap.png');

await browser.close();
