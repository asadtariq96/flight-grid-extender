// Measures what the rewrite was supposed to improve, against the same DOM:
// building/hydrating a 30x30 grid, and the cost of a hover with cached cell
// references (this version) versus re-querying the table (v1.1's approach).

import { chromium } from '@playwright/test';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

await page.goto(`file://${path.join(root, 'demo/index.html')}`);
await page.waitForFunction(() => Boolean(window.__gfe));

const results = await page.evaluate(() => {
  const time = (fn, runs = 1) => {
    const started = performance.now();
    for (let i = 0; i < runs; i += 1) fn();
    return performance.now() - started;
  };

  window.__gfe.close();
  const buildMs = time(() => window.__gfe.open());
  const cells = window.__gfe.cellCount();
  const table = document.querySelector('#gfe-panel table');

  // Current implementation: one delegated listener, cached references.
  const current = time(() => {
    for (let i = 0; i < 300; i += 1) {
      const cell = table.querySelectorAll('td.gfe-cell:not(.gfe-invalid)')[i % 200];
      cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    }
  }, 1);

  // v1.1 approach: 30+ querySelector calls per hover against the live table.
  const legacy = time(() => {
    for (let i = 0; i < 300; i += 1) {
      const depIndex = i % 20;
      const retIndex = i % 15;
      table.querySelectorAll('.hover-path').forEach((el) => el.classList.remove('hover-path'));
      table.querySelector('[data-dep-index="' + depIndex + '"]')?.classList.add('hover-path');
      for (let r = 0; r <= retIndex; r += 1) {
        table
          .querySelector('.cell[data-dep-index="' + depIndex + '"][data-ret-index="' + r + '"]')
          ?.classList.add('hover-path');
      }
      for (let c = depIndex; c < 30; c += 1) {
        table
          .querySelector('.cell[data-dep-index="' + c + '"][data-ret-index="' + retIndex + '"]')
          ?.classList.add('hover-path');
      }
      table.querySelector('tbody .hd[data-ret-index="' + retIndex + '"]')?.classList.add('hover-path');
    }
  }, 1);

  return {
    cells,
    nodes: document.querySelectorAll('#gfe-panel *').length,
    buildMs: +buildMs.toFixed(1),
    hoverCurrentMs: +(current / 300).toFixed(3),
    hoverLegacyMs: +(legacy / 300).toFixed(3),
  };
});

await browser.close();

console.log(`
  30x30 grid (${results.cells} cells, ${results.nodes} DOM nodes in panel)
  build + hydrate         ${results.buildMs} ms
  hover, cached refs      ${results.hoverCurrentMs} ms/event
  hover, v1.1 re-query    ${results.hoverLegacyMs} ms/event
  hover speedup           ${(results.hoverLegacyMs / results.hoverCurrentMs).toFixed(1)}x
  listeners per cell      v1.1: 2 (click + keydown) · now: 0 (3 delegated)
`);
