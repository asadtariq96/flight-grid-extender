// End-to-end: loads the built extension into Chromium and drives a stand-in
// Google Flights page. This is the only test that exercises all three contexts
// together (content script, page-world agent, overlay) through the real
// postMessage bridge.

import { chromium, expect, test as base } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DIST = path.resolve(import.meta.dirname, '../dist');
const ORIGIN = 'https://www.google.com';
const FLIGHTS_URL = `${ORIGIN}/travel/flights?tfs=CBwQAhoeEgoyMDI2LTAzLTAxagcIARIDSEVMEgoyMDI2LTAzLTE1&hl=en&curr=EUR`;

const iso = (base, days) => {
  const date = new Date(`${base}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const priceCell = (departure, returnDate, price) => [departure, returnDate, [[null, price]]];

/** Build a `batchexecute` body from a list of cells, the way Google frames it. */
function batchBody(cells) {
  const payload = [null, cells];
  const record = JSON.stringify([
    ['wrb.fr', 'GetCalendarGrid', JSON.stringify(payload), null, null, null, 'generic'],
  ]);
  return `)]}'\n\n${record}\n28\n[["di",42]]\n25\n`;
}

/** Parse the `f.req` the extension replays, to answer with the matching row. */
function rangesFromBody(postData) {
  const params = new URLSearchParams(postData || '');
  const fReq = params.get('f.req');
  if (!fReq) return null;
  const outer = JSON.parse(fReq);
  const inner = JSON.parse(outer[1]);
  return { departureRange: inner.at(-2), returnRange: inner.at(-1) };
}

const PAGE_HTML = (departureStart) => `<!doctype html>
<html><head><meta charset="utf-8"><title>Flights</title>
<style>
  body { font-family: Roboto, Arial, sans-serif; background:#fff; margin:0; padding:40px; }
  [aria-label="Price insights"] { border:1px solid #dadce0; border-radius:12px; padding:24px; max-width:520px; }
  button { font:inherit; border:1px solid #dadce0; background:#fff; border-radius:999px; padding:8px 18px; cursor:pointer; }
  .row { display:flex; gap:8px; justify-content:flex-end; margin-top:16px; }
</style></head>
<body>
  <div aria-label="Price insights">
    <h2>Price insights</h2>
    <p>Prices are typical for these dates.</p>
    <div class="row"><button type="button">Cancel</button></div>
  </div>
  <script>
    window.WIZ_global_data = { SNlM0e: 'e2e-token' };
    document.addEventListener('DOMContentLoaded', () => {
      // Wait for the page-world agent to install before emitting a captureable call.
      setTimeout(() => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGrid&rt=c');
        xhr.setRequestHeader('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
        xhr.setRequestHeader('x-same-domain', '1');
        xhr.setRequestHeader('x-goog-ext-259736195-jspb', '["fi","fi","EUR",2]');
        const inner = [null, { search: 'HEL' }, [${JSON.stringify(departureStart)}, ${JSON.stringify(iso(departureStart, 29))}],
          [${JSON.stringify(departureStart)}, ${JSON.stringify(iso(departureStart, 29))}]];
        const body = new URLSearchParams();
        body.set('f.req', JSON.stringify([null, JSON.stringify(inner)]));
        body.set('at', 'e2e-token');
        xhr.send(body.toString());
      }, 300);
    });
  </script>
</body></html>`;

let context;
let userDataDir;

base.describe('Flight Grid Extender (packed build)', () => {
  base.beforeAll(async () => {
    userDataDir = await mkdtemp(path.join(tmpdir(), 'gfe-e2e-'));
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
  });

  base.afterAll(async () => {
    await context?.close();
    if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
  });

  base('builds the 30x30 grid from replayed RPCs', async () => {
    const page = await context.newPage();
    const departureStart = '2026-03-01';
    const seen = [];

    await page.route(`${ORIGIN}/**`, async (route) => {
      const request = route.request();
      const url = request.url();

      if (url.includes('/travel/flights')) {
        return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE_HTML(departureStart) });
      }

      if (url.includes('batchexecute')) {
        const ranges = rangesFromBody(request.postData());
        // Replays always carry a fresh `_reqid`; the page's original call does not.
        if (new URL(url).searchParams.has('_reqid')) seen.push(ranges);
        if (!ranges) return route.fulfill({ status: 400, body: 'no f.req' });

        const [depStart, depEnd] = ranges.departureRange;
        const [retStart] = ranges.returnRange;
        const cells = [];
        for (let day = 0; day < 40; day += 1) {
          const departure = iso(depStart, day);
          if (departure > depEnd) break;
          cells.push(priceCell(departure, retStart, 300 + day * 7));
        }
        return route.fulfill({ status: 200, contentType: 'text/plain', body: batchBody(cells) });
      }

      return route.fulfill({ status: 404, body: 'not found' });
    });

    await page.goto(FLIGHTS_URL);

    // The content script clones one of the dialog's own buttons.
    const button = page.locator('#gfe-btn');
    await expect(button).toHaveAttribute('aria-label', 'Show 30 days');

    // The page emits its own calendar call shortly after load; wait for it so the
    // agent has a template to replay (this is what a real scroll would produce).
    await page.waitForRequest((request) => request.url().includes('batchexecute'), { timeout: 15_000 });
    seen.length = 0; // ignore the page's own call; count only replays

    await button.click();
    await expect(page.locator('#gfe-panel')).toBeVisible({ timeout: 30_000 });

    // 30x30 grid, triangular: every pair where the return follows the departure.
    await expect(page.locator('#gfe-panel td[data-price]')).toHaveCount((30 * 29) / 2, { timeout: 30_000 });

    // The replayed calls must have asked for 30 distinct return dates.
    expect(seen.length).toBe(30);
    const returns = new Set(seen.map((r) => r.returnRange[0]));
    expect(returns.size).toBe(30);

    // Cheapest fare is present and marked.
    await expect(page.locator('#gfe-panel .gfe-cheapest').first()).toBeVisible();

    // Footer summarises the result.
    await expect(page.locator('.gfe-summary')).toContainText('Cheapest');
  });

  base('closes on Escape and stays closed', async () => {
    const page = await context.newPage();
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = route.request().url();
      if (url.includes('/travel/flights')) {
        return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE_HTML('2026-04-01') });
      }
      if (url.includes('batchexecute')) {
        const ranges = rangesFromBody(route.request().postData());
        const cells = ranges ? [priceCell(ranges.departureRange[0], ranges.returnRange[0], 250)] : [];
        return route.fulfill({ status: 200, contentType: 'text/plain', body: batchBody(cells) });
      }
      return route.fulfill({ status: 404, body: '' });
    });

    await page.goto(FLIGHTS_URL.replace('2026-03-01', '2026-04-01'));
    await page.locator('#gfe-btn').click();
    await expect(page.locator('#gfe-panel')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#gfe-panel')).toHaveCount(0);
  });
});
