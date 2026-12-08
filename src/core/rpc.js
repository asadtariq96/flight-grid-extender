// Reading and rebuilding the calendar RPC request.
//
// Google Flights asks for the price calendar with a `f.req` form field whose
// inner payload ends with `[departureRange, returnRange]`. Widening the grid
// is therefore cheap in principle: keep the captured request verbatim and swap
// those two trailing ranges.

import { isISODate } from './dates.js';

const ISO_CURRENCY = /^[A-Z]{3}$/;

export class TemplateError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'TemplateError';
    this.code = code;
  }
}

function isDateRange(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isISODate(value[0]) &&
    isISODate(value[1]) &&
    value[0] <= value[1]
  );
}

/**
 * Decode the captured `f.req` body into its parts.
 *
 * @param {string} body URL-encoded request body from the page's own call.
 * @returns {{outer: unknown[], inner: unknown[], departureRange: string[],
 *            returnRange: string[], at: string|null, params: URLSearchParams}}
 */
export function parseTemplateBody(body) {
  const params = new URLSearchParams(body);
  const fReq = params.get('f.req');
  if (!fReq) throw new TemplateError('captured request has no f.req', 'missing-freq');

  let outer;
  try {
    outer = JSON.parse(fReq);
  } catch {
    throw new TemplateError('f.req is not JSON', 'bad-freq');
  }
  if (!Array.isArray(outer) || typeof outer[1] !== 'string') {
    throw new TemplateError('unexpected f.req envelope', 'bad-envelope');
  }

  let inner;
  try {
    inner = JSON.parse(outer[1]);
  } catch {
    throw new TemplateError('f.req payload is not JSON', 'bad-payload');
  }
  if (!Array.isArray(inner) || inner.length < 2) {
    throw new TemplateError('unexpected f.req payload', 'bad-payload-shape');
  }

  const departureRange = inner[inner.length - 2];
  const returnRange = inner[inner.length - 1];
  if (!isDateRange(departureRange) || !isDateRange(returnRange)) {
    throw new TemplateError('payload does not end in two date ranges', 'unexpected-payload');
  }

  return {
    outer,
    inner,
    departureRange,
    returnRange,
    at: params.get('at'),
    params,
  };
}

/** Serialise the `f.req` field for a replacement pair of ranges. */
export function buildFReq(outer, inner, departureRange, returnRange) {
  const next = inner.slice();
  next[next.length - 2] = departureRange;
  next[next.length - 1] = returnRange;
  return JSON.stringify([outer[0] ?? null, JSON.stringify(next)]);
}

/**
 * Rebuild the request body with new ranges, preserving every other field
 * (`at`, `hl`, `gl`, …) exactly as the page sent it.
 */
export function buildBody(template, { departureRange, returnRange, at }) {
  const params = new URLSearchParams(template.params);
  params.set('f.req', buildFReq(template.outer, template.inner, departureRange, returnRange));
  if (at) params.set('at', at);
  return params.toString();
}

/**
 * Currency implied by the page's request headers, when present.
 * The value lives at index 2 of the `x-goog-ext-259736195-jspb` JSON header.
 */
export function currencyFromHeaders(headers) {
  if (!headers) return null;
  const raw = headers['x-goog-ext-259736195-jspb'];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const code = Array.isArray(parsed) ? parsed[2] : null;
    return typeof code === 'string' && ISO_CURRENCY.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Strip volatile URL params and return the endpoint we should replay against. */
export function endpointFromUrl(url) {
  const parsed = new URL(url);
  parsed.searchParams.delete('_reqid');
  parsed.searchParams.delete('rt');
  return parsed;
}

/**
 * Request URL for one replay. `_reqid` must look plausible and vary per call;
 * Google is unimpressed by repeated identifiers. `rt=c` asks for the compact
 * (unbatched) response framing we parse.
 */
export function buildRequestUrl(url, requestId) {
  const parsed = endpointFromUrl(url);
  const id = requestId ?? Math.floor(100000 + Math.random() * 900000);
  parsed.searchParams.set('_reqid', String(id));
  parsed.searchParams.set('rt', 'c');
  return parsed.href;
}

/** `at` token from the body, falling back to the page's global if absent. */
export function resolveAtToken(template, globalObject) {
  if (template.at) return template.at;
  const shared = globalObject?.WIZ_global_data;
  return typeof shared?.SNlM0e === 'string' ? shared.SNlM0e : '';
}
