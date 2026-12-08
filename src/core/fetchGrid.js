// The fan-out: one signed RPC per return date, assembled into a grid.
//
// This is the part that used to live inside the page-world script, where it could
// only be tested by hand against live Google Flights. Isolating it behind an
// injected `fetchImpl` makes the whole strategy testable with fake transports.

import { addDays, isISODate } from './dates.js';
import { delay, isAbortError, runPool } from './pool.js';
import { parseBatchResponse } from './parse.js';
import { buildBody, buildRequestUrl, currencyFromHeaders, parseTemplateBody } from './rpc.js';

/** One RPC per return date, each covering every departure up to that date. */
export function buildPlan({ departureStart, returnStart, days }) {
  const departureEnd = addDays(departureStart, days - 1);
  const plan = [];
  for (let index = 0; index < days; index += 1) {
    const returnDate = addDays(returnStart, index);
    const clampedEnd = returnDate < departureEnd ? returnDate : departureEnd;
    if (clampedEnd < departureStart) continue; // return precedes every departure
    plan.push({
      index,
      returnDate,
      departureRange: [departureStart, clampedEnd],
      returnRange: [returnDate, returnDate],
    });
  }
  return plan;
}

export class GridFetchError extends Error {
  constructor(message, code, cause) {
    super(message);
    this.name = 'GridFetchError';
    this.code = code;
    this.cause = cause;
  }
}

/**
 * Fetch every cell of a `days` × `days` departure-by-return matrix.
 *
 * @param {object} options
 * @param {{url: string, headers: Record<string,string>, body: string}} options.template
 * @param {number} options.days
 * @param {(url: string, init: RequestInit) => Promise<Response>} options.fetchImpl
 * @param {AbortSignal} [options.signal]
 * @param {number} [options.concurrency]
 * @param {number} [options.retries] extra attempts per empty row
 * @param {(progress: {completed: number, total: number}) => void} [options.onProgress]
 */
export async function fetchGrid({
  template,
  days,
  fetchImpl,
  signal,
  concurrency = 10,
  retries = 2,
  onProgress,
  atToken,
}) {
  if (!template) throw new GridFetchError('No captured calendar request yet', 'no-template');

  let decoded;
  try {
    decoded = parseTemplateBody(template.body);
  } catch (error) {
    throw new GridFetchError(error.message, error.code || 'bad-template', error);
  }

  const departureStart = decoded.departureRange[0];
  const returnStart = decoded.returnRange[0];
  if (!isISODate(departureStart) || !isISODate(returnStart)) {
    throw new GridFetchError('Template has unusable date ranges', 'bad-template');
  }

  const plan = buildPlan({ departureStart, returnStart, days });
  const at = atToken || decoded.at || '';

  const headers = { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' };
  for (const [name, value] of Object.entries(template.headers || {})) {
    if (name.startsWith('x-goog') || name === 'x-same-domain') headers[name] = value;
  }

  let completed = 0;
  let failed = 0;

  let results;
  try {
    results = await runPool(plan, {
      limit: concurrency,
      signal,
      worker: async (step) => {
        let cells = [];
        for (let attempt = 0; attempt <= retries; attempt += 1) {
          if (attempt > 0) {
            // Empty rows usually mean throttling, not "no flights" — back off.
            await delay(200 * attempt + Math.floor(Math.random() * 120), signal);
          }
          const body = buildBody(decoded, {
            departureRange: step.departureRange,
            returnRange: step.returnRange,
            at,
          });
          const url = buildRequestUrl(template.url);
          let response;
          try {
            response = await fetchImpl(url, {
              method: 'POST',
              headers,
              body,
              credentials: 'include',
              signal,
            });
          } catch (error) {
            if (isAbortError(error)) throw error;
            continue;
          }
          if (!response.ok) continue;
          const text = await response.text();
          cells = parseBatchResponse(text);
          if (cells.length) break;
        }
        completed += 1;
        if (!cells.length) failed += 1;
        onProgress?.({ completed, total: plan.length });
        return cells;
      },
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw new GridFetchError('Cancelled', 'aborted', error);
    throw error;
  }

  if (signal?.aborted) throw new GridFetchError('Cancelled', 'aborted');

  const cells = [];
  for (const result of results) {
    if (result.ok) cells.push(...result.value);
    else if (isAbortError(result.error)) throw result.error;
  }

  if (!cells.length) {
    throw new GridFetchError(
      'Google returned no prices. Scroll the calendar once so the extension can capture a request, then retry.',
      'empty',
    );
  }

  return {
    cells,
    currency: currencyFromHeaders(template.headers),
    departureStart,
    returnStart,
    requested: plan.length,
    failed,
  };
}
