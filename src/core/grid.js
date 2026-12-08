// Turning raw cells into the numbers the grid needs.
//
// Kept free of DOM so the interesting logic (cheapest cell, outlier detection,
// heatmap normalisation) is directly testable.

import { isValidTrip } from './dates.js';

export const keyOf = (departure, returnDate) => `${departure}|${returnDate}`;

/** Drop malformed and impossible pairs; keep the cheapest fare per pair. */
export function normaliseCells(cells) {
  const byPair = new Map();
  for (const cell of cells || []) {
    const { departure, returnDate, price } = cell || {};
    if (!isValidTrip(departure, returnDate)) continue;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    const key = keyOf(departure, returnDate);
    const existing = byPair.get(key);
    if (existing === undefined || price < existing) byPair.set(key, price);
  }
  return byPair;
}

export function median(sortedValues) {
  if (!sortedValues.length) return null;
  const mid = Math.floor(sortedValues.length / 2);
  return sortedValues.length % 2 ? sortedValues[mid] : (sortedValues[mid - 1] + sortedValues[mid]) / 2;
}

/**
 * Price statistics for a result set.
 * Returns `null` for an empty set — callers must handle "no prices" rather than
 * receiving `Infinity` from a bare `Math.min()` over nothing.
 */
export function summarize(cells) {
  const prices = (cells || [])
    .map((cell) => cell?.price)
    .filter((price) => typeof price === 'number' && Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);

  if (!prices.length) return null;

  const total = prices.reduce((sum, price) => sum + price, 0);
  return {
    count: prices.length,
    min: prices[0],
    max: prices[prices.length - 1],
    average: total / prices.length,
    median: median(prices),
    p90: prices[Math.min(prices.length - 1, Math.floor(prices.length * 0.9))],
  };
}

/** Every cell tied for the cheapest fare. */
export function cheapestCells(cells, stats = summarize(cells)) {
  if (!stats) return [];
  return (cells || []).filter((cell) => cell?.price === stats.min);
}

/**
 * Bucket a fare against the rest of the grid.
 *
 * `cheapest` earns the sparkle and green fill. `high` is deliberately
 * percentile-based: a 30-day matrix spans a wide range, so a fixed multiple of
 * the minimum (v1.1 used 1.09x) painted nearly every cell red and told the user
 * nothing. Only the most expensive decile is called out.
 */
export function classifyPrice(price, stats) {
  if (!stats || typeof price !== 'number') return 'normal';
  if (price === stats.min) return 'cheapest';
  if (stats.p90 > stats.min && price >= stats.p90) return 'high';
  return 'normal';
}

/**
 * Percentile rank of a price within the result set, 0..1.
 *
 * The heatmap uses rank rather than a linear `(price - min) / range` scale: one
 * cheap outlier on a linear scale pushes every other cell into the red end, which
 * is exactly what the first revision did. Ranking spreads colour evenly no matter
 * how the fares are distributed.
 */
export function heatRank(price, sortedPrices) {
  if (!Array.isArray(sortedPrices) || !sortedPrices.length || typeof price !== 'number') return 0;
  if (sortedPrices.length === 1) return 0;
  let low = 0;
  let high = sortedPrices.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sortedPrices[mid] < price) low = mid + 1;
    else high = mid;
  }
  return low / (sortedPrices.length - 1);
}

/** Rows/columns present in the data, used to size the table. */
export function gridExtent(cells, days) {
  const departures = [];
  const returns = [];
  for (const cell of cells || []) {
    if (cell?.departure) departures.push(cell.departure);
    if (cell?.returnDate) returns.push(cell.returnDate);
  }
  return {
    days,
    departures: departures.length ? new Set(departures).size : days,
    returns: returns.length ? new Set(returns).size : days,
  };
}
