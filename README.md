# Flight Grid Extender

Expands the Google Flights price calendar — natively a 7×7 window — into a
**30×30 departure-by-return fare matrix**, so a month of departure dates can be
compared against a month of return dates at a glance.

![The 30×30 price grid in light mode](demo/screenshots/light.png)

> Unofficial. Not affiliated with, endorsed by, or sponsored by Google.

## What it does

A **Show 30 days** button is added to the price-insights dialog. Pressing it
replays the page's own calendar request 30 times, one per return date, and renders
the results as one grid:

- **30 × 30 fares** fetched in parallel, assembled in roughly a second.
- **Cheapest** fare marked with the native sparkle; the most expensive decile
  tinted red.
- **Heatmap** toggle: percentile-ranked colour scale across the whole grid.
- **Keyboard navigation**: arrows move between fares, `Home`/`End` jump to the
  row edges, `Enter` selects, `Esc` closes. Focus is trapped in the dialog while
  it is open.
- **Click-through**: clicking any price re-runs Google's search for that exact
  departure/return pair.
- Light and dark themes, matched to the page by sampling its own surfaces.

| Dark | Heatmap |
| --- | --- |
| ![Dark mode](demo/screenshots/dark.png) | ![Heatmap](demo/screenshots/heatmap.png) |

Cells below the diagonal are not round trips (you cannot return before you
depart), so the grid is a triangle by construction.

## How it works

Google Flights fetches the price calendar with a `batchexecute` RPC called
`GetCalendarGrid`, whose `f.req` payload ends with
`[departureRange, returnRange]`. Widening the grid is therefore a matter of
replaying that request with different ranges.

```
content.js  (isolated world)            injected.js  (page world)
────────────────────────────            ──────────────────────────
watch for the dialog                    patch fetch + XHR
inject the button                       capture the GetCalendarGrid template
mount the overlay                       ─────────────────────────────
bridge: status / fetch / cancel   ⇄     replay 1 RPC per return date
        postMessage                     parse length-prefixed wrb.fr records
```

- One request per return date, each spanning every departure up to that date
  (hence the triangular result and 30 requests for a 30×30 grid).
- Concurrency is bounded, empty rows are retried with jittered backoff, and the
  whole fan-out is abortable: closing the panel cancels in-flight requests.
- Requests only ever go to the `www.google.com` origin the user is already on,
  reusing the page's own captured headers and `at` token.

## Repository layout

| Path | Role |
| --- | --- |
| `src/core/` | Pure logic: dates, RPC encoding, response parsing, concurrency, pricing, `tfs` handling |
| `src/content/` | Isolated-world UI: bridge, overlay, styles, theme |
| `src/injected/` | Page-world agent: capture and replay |
| `tests/` | Vitest suites (unit, integration, jsdom DOM) |
| `e2e/` | Playwright test that loads the packed extension into Chromium |
| `demo/` | Visual harness for design work and screenshots |
| `scripts/` | Build, preview, screenshot, benchmark |
| `dist/` | Build output — the unpacked extension |

## Development

```sh
npm install
npm run build        # dist/ (load this in the browser)
npm run dev          # rebuild on change
npm test             # 164 unit / integration / DOM tests
npm run e2e          # loads dist/ into Chromium against a fake Flights page
npm run lint
npm run verify       # lint + test + build + e2e
```

**Load the extension:** `chrome://extensions` → Developer mode → *Load unpacked* →
select `dist/`.

**Firefox:** `about:debugging` → *This Firefox* → *Load Temporary Add-on* → pick
`dist/manifest.json`.

**Design work:** `npm run preview` serves the harness at
`http://localhost:4173/?auto`; `npm run screenshot` regenerates the images above.

## Testing

| Suite | Covers |
| --- | --- |
| `tests/unit` | Date math across DST and leap days, `wrb.fr` parsing, `f.req` round-tripping, concurrency pool and cancellation, price classification, `tfs` protobuf rewriting |
| `tests/integration` | The full fetch fan-out against a fake transport: retries, HTTP errors, aborts, request headers, grid shape |
| `tests/dom` | Overlay structure, 900-cell hydration, tri-state pricing, crosshair, keyboard and focus behaviour, error states, teardown |
| `e2e` | The packed build in Chromium: capture → 30 replays → rendered grid, and Escape handling |

## Performance notes

Measured with `npm run bench` on a 30×30 grid (900 cells):

| Metric | Result |
| --- | --- |
| Build + hydrate | ~25 ms |
| Hover crosshair | 0.06 ms/event |
| Event listeners | 3 delegated (one per event type) instead of 1,800 per-cell |

The table is built once and hydrated in place rather than re-rendered, and the
crosshair only touches the ~60 elements it painted.

## Privacy

Collects and transmits **no** user data. No analytics, no tracking, no remote
code, no `eval`. The extension only issues the same requests to `google.com` that
the page already makes. See [PRIVACY.md](PRIVACY.md).

## Limitations

- The price-insights dialog must exist for the button to appear; a locale whose
  dialog label differs from `Price insights` will not get one.
- Google can change the RPC payload at any time. `parseTemplateBody` rejects
  anything it does not recognise rather than guessing.
- The response parser targets the compact `rt=c` framing.

## Licence

MIT — see [LICENSE](LICENSE).
