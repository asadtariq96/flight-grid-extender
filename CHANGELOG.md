# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] — 2026-12-09

A rebuild of the internals around the same idea. The extension is now a bundled
project with a test suite rather than two hand-edited scripts in the repo root.

### Fixed

- **No request template was ever captured when the RPC name appeared only as a
  query value.** The matcher required `/GetCalendarGrid`, but the live URL carries
  it as `rpcids=GetCalendarGrid`, so capture silently never happened.
- **Startup race.** The page-world agent was injected only after a 600 ms liveness
  ping timed out, which was long enough for the page's first calendar call to fire
  unseen. The agent is now injected immediately.
- **`€Infinity` in the footer.** `Math.min()` over an empty result set was rendered
  as a price; an empty response now shows an actionable error instead.
- **30 s timeout vs 30 requests.** The bridge gave up after 30 s regardless of
  progress. Timeouts are now per-request with a stall watchdog refreshed by
  progress events.
- **Retries skipped partial rows.** Only fully empty rows were retried; rows that
  returned HTTP or network errors now retry too, with jittered backoff.
- **Currency formatting was limited to six hardcoded symbols**, so anything else
  rendered as `SEK 1,240`. Formatting now goes through `Intl.NumberFormat`.
- **Floating-point tier bug.** `min * 1.09` evaluates to `436.00000000000006` at
  `min = 400`, misclassifying fares that were exactly 9% higher.

### Changed

- **Price tiers are percentile-based.** Marking everything 9% above the cheapest as
  "high" painted nearly the whole 30-day grid red. Only the most expensive decile
  is flagged now.
- **Heatmap uses percentile ranking** rather than a linear scale, so a single cheap
  outlier no longer compresses the entire grid into the red end.
- **Impossible date pairs are transparent** instead of hatched, so the grid reads as
  a triangle.
- The overlay is a proper `role="dialog"`: focus trap, roving tabindex, arrow-key
  navigation, `aria-current` on the selection, and a screen-reader caption.
- Closing the panel aborts in-flight requests. Previously they continued.
- Clicking the button before the page's calendar call had fired now waits up to six
  seconds for the capture instead of erroring immediately.

### Added

- Heatmap toggle, weekday/weekend header emphasis, and a summary line reporting the
  cheapest fare, its date pair, night count, and how far below average it sits.
- Bundled build (`esbuild`) producing `dist/` for Chrome and Firefox.
- 164 tests: unit, integration, and jsdom DOM suites, plus a Playwright e2e test
  that loads the packed extension and drives a stand-in Flights page.
- Visual harness (`demo/`) with screenshots, a benchmark script, ESLint/Prettier
  configuration, and CI.

### Performance

- 900-cell grid builds and hydrates in ~25 ms.
- Hover crosshair: 3 delegated listeners instead of 1,800 per-cell handlers.
- Crosshair clearing touches only the ~60 painted elements instead of all 900 cells.

## [1.1.0] — 2026-06-22

- Native Google Flights 30×30 price matrix.

## [1.0.0]

- Initial release.
