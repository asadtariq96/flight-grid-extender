import { describe, expect, it } from 'vitest';
import {
  cheapestCells,
  classifyPrice,
  gridExtent,
  heatRank,
  keyOf,
  median,
  normaliseCells,
  summarize,
} from '../../src/core/grid.js';

const cell = (departure, returnDate, price) => ({ departure, returnDate, price });

describe('normaliseCells', () => {
  it('drops impossible and broken pairs', () => {
    const map = normaliseCells([
      cell('2026-03-01', '2026-03-08', 412), // valid
      cell('2026-03-08', '2026-03-08', 300), // same day
      cell('2026-03-09', '2026-03-02', 300), // reversed
      cell('nope', '2026-03-08', 300), // bad date
      cell('2026-03-01', '2026-03-08', Number.NaN), // not a number
      cell('2026-03-01', '2026-03-08', 0), // free is not a fare
      cell('2026-03-01', '2026-03-08', -5), // negative
      null,
    ]);
    expect(map.size).toBe(1);
    expect(map.get('2026-03-01|2026-03-08')).toBe(412);
  });

  it('keeps the cheapest fare when a pair repeats', () => {
    const map = normaliseCells([
      cell('2026-03-01', '2026-03-08', 500),
      cell('2026-03-01', '2026-03-08', 380),
      cell('2026-03-01', '2026-03-08', 450),
    ]);
    expect(map.get(keyOf('2026-03-01', '2026-03-08'))).toBe(380);
  });

  it('handles empty input', () => {
    expect(normaliseCells(null).size).toBe(0);
    expect(normaliseCells([]).size).toBe(0);
  });
});

describe('median', () => {
  it('handles odd and even lengths', () => {
    expect(median([1, 2, 3])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('summarize', () => {
  it('computes the usual statistics', () => {
    const stats = summarize([cell('2026-03-01', '2026-03-08', 100), cell('2026-03-02', '2026-03-09', 300)]);
    expect(stats).toMatchObject({ count: 2, min: 100, max: 300, average: 200, median: 200 });
  });

  it('returns null for an empty set instead of Infinity', () => {
    // v1.1 used Math.min() over an empty array and rendered "€Infinity".
    expect(summarize([])).toBeNull();
    expect(summarize(null)).toBeNull();
    expect(summarize([cell('2026-03-01', '2026-03-08', Number.NaN)])).toBeNull();
  });

  it('reports a 90th percentile that never exceeds the maximum', () => {
    const stats = summarize(
      Array.from({ length: 10 }, (_, i) => cell('2026-03-01', '2026-03-08', (i + 1) * 100)),
    );
    expect(stats.p90).toBeLessThanOrEqual(stats.max);
    expect(stats.p90).toBeGreaterThanOrEqual(stats.median);
  });
});

describe('cheapestCells', () => {
  it('returns every tie', () => {
    const cells = [
      cell('2026-03-01', '2026-03-08', 300),
      cell('2026-03-02', '2026-03-09', 300),
      cell('2026-03-03', '2026-03-10', 400),
    ];
    expect(cheapestCells(cells)).toHaveLength(2);
  });

  it('returns nothing when there are no prices', () => {
    expect(cheapestCells([])).toEqual([]);
  });
});

describe('classifyPrice', () => {
  const stats = summarize([cell('2026-03-01', '2026-03-08', 400), cell('2026-03-02', '2026-03-09', 800)]);

  it('marks the minimum as cheapest', () => {
    expect(classifyPrice(400, stats)).toBe('cheapest');
  });

  it('calls out only the top decile as high', () => {
    const wide = summarize(
      Array.from({ length: 10 }, (_, i) => cell('2026-03-01', '2026-03-08', 100 + i * 50)),
    );
    expect(classifyPrice(wide.min, wide)).toBe('cheapest');
    expect(classifyPrice(wide.p90, wide)).toBe('high');
    expect(classifyPrice(wide.p90 - 1, wide)).toBe('normal');
  });

  it('never marks a flat price set as high', () => {
    const flat = summarize([cell('2026-03-01', '2026-03-08', 400), cell('2026-03-02', '2026-03-09', 400)]);
    expect(classifyPrice(400, flat)).toBe('cheapest');
  });

  it('never marks anything when there are no stats', () => {
    expect(classifyPrice(400, null)).toBe('normal');
  });
});

describe('heatRank', () => {
  const sorted = [200, 300, 400, 500, 600];

  it('is 0 at the cheapest and 1 at the priciest', () => {
    expect(heatRank(200, sorted)).toBe(0);
    expect(heatRank(600, sorted)).toBe(1);
  });

  it('ranks evenly regardless of the price gaps', () => {
    expect(heatRank(400, sorted)).toBe(0.5);
    // A single cheap outlier must not compress the rest of the scale.
    const outliers = [200, 500, 510, 520, 530, 540];
    expect(heatRank(530, outliers)).toBeGreaterThan(0.7);
  });

  it('handles ties without collapsing the range', () => {
    const ties = [300, 300, 300, 600];
    expect(heatRank(300, ties)).toBe(0);
    expect(heatRank(600, ties)).toBe(1);
  });

  it('is safe for empty or single-value sets', () => {
    expect(heatRank(400, [])).toBe(0);
    expect(heatRank(400, [400])).toBe(0);
    expect(heatRank(400, null)).toBe(0);
  });
});

describe('gridExtent', () => {
  it('counts distinct dates with a fallback to the requested size', () => {
    expect(gridExtent([], 30)).toEqual({ days: 30, departures: 30, returns: 30 });
    expect(
      gridExtent([cell('2026-03-01', '2026-03-08', 100), cell('2026-03-02', '2026-03-09', 100)], 30),
    ).toEqual({ days: 30, departures: 2, returns: 2 });
  });
});
