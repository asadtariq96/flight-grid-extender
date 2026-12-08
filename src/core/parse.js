// Decoding of Google's `batchexecute` responses.
//
// The transport is the RPC equivalent of a CSV: an optional XSSI guard line,
// then newline-delimited JSON records where the row of interest is
// `["wrb.fr", "GetCalendarGrid", "<json string>", ...]`. Everything here is
// deliberately defensive — one malformed record must not lose the whole grid.

import { isISODate } from './dates.js';

const XSSI_GUARD = /^\)\]\}'[^\n]*\n/;

/** Strip the anti-JSON-hijack prefix Google prepends to batch responses. */
export function stripXssi(text) {
  return String(text).replace(XSSI_GUARD, '');
}

/** A cell is `[departure, return, [[_, price], ...]]`. */
export function isPriceCell(value) {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    isISODate(value[0]) &&
    isISODate(value[1]) &&
    Array.isArray(value[2])
  );
}

/** Pull the numeric fare out of `cell[2]`, tolerating one level of nesting. */
export function extractPrice(cell) {
  const slot = cell?.[2];
  if (typeof slot === 'number' && Number.isFinite(slot)) return slot;
  const group = slot?.[0];
  if (Array.isArray(group)) {
    const nested = group[1];
    if (typeof nested === 'number' && Number.isFinite(nested)) return nested;
    const first = group[0];
    if (typeof first === 'number' && Number.isFinite(first)) return first;
    return null;
  }
  if (typeof group === 'number' && Number.isFinite(group)) return group;
  return null;
}

/**
 * Walk a decoded `wrb.fr` payload and collect every well-formed price cell.
 *
 * The payload shape has varied across builds: sometimes `payload[1]` is a single
 * cell, sometimes a list of them. Accept both.
 */
export function collectCells(payload) {
  if (!Array.isArray(payload)) return [];

  const bucket = payload[1];
  const candidates = isPriceCell(bucket) ? [bucket] : Array.isArray(bucket) ? bucket : [];

  const cells = [];
  for (const candidate of candidates) {
    if (!isPriceCell(candidate)) continue;
    const price = extractPrice(candidate);
    if (price === null) continue;
    cells.push({ departure: candidate[0], returnDate: candidate[1], price });
  }
  return cells;
}

/** Decode one `wrb.fr` record's JSON string; returns `[]` when unusable. */
export function parseRecord(record) {
  let row;
  try {
    row = JSON.parse(record);
  } catch {
    return [];
  }
  if (!Array.isArray(row)) return [];

  const cells = [];
  for (const entry of row) {
    if (!Array.isArray(entry) || entry[0] !== 'wrb.fr') continue;
    const encoded = entry[2];
    if (typeof encoded !== 'string') continue;
    let payload;
    try {
      payload = JSON.parse(encoded);
    } catch {
      continue;
    }
    cells.push(...collectCells(payload));
  }
  return cells;
}

/**
 * Parse a full batch response body into price cells.
 * Records that fail to parse are skipped rather than aborting the response.
 */
export function parseBatchResponse(text) {
  const body = stripXssi(text);
  const cells = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes('wrb.fr')) continue;
    cells.push(...parseRecord(trimmed));
  }
  return cells;
}
