import { describe, expect, it, vi } from 'vitest';
import { buildPlan, fetchGrid, GridFetchError } from '../../src/core/fetchGrid.js';
import { AbortError } from '../../src/core/pool.js';
import { makeTemplate, makeWrbResponse, priceCell } from '../helpers/fixtures.js';

const DAYS = 5;

/** A transport that answers each row with every departure up to the return date. */
function rowTransport({ emptyFirst = 0, status = 200, delayMs = 0 } = {}) {
  const attempts = new Map();
  const calls = [];

  const impl = async (url, init) => {
    const params = new URLSearchParams(init.body);
    const inner = JSON.parse(JSON.parse(params.get('f.req'))[1]);
    const [depStart, depEnd] = inner.at(-2);
    const [retStart] = inner.at(-1);

    const key = `${depStart}:${depEnd}:${retStart}`;
    const attempt = (attempts.get(key) || 0) + 1;
    attempts.set(key, attempt);
    calls.push({ url, body: init.body, headers: init.headers, attempt });

    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (attempt <= emptyFirst) return { ok: true, status: 200, text: async () => ")]}'\n[]\n" };
    if (status !== 200) return { ok: false, status, text: async () => '' };

    const cells = [];
    const day = 86_400_000;
    for (let t = Date.parse(`${depStart}T00:00:00Z`); t <= Date.parse(`${depEnd}T00:00:00Z`); t += day) {
      const iso = new Date(t).toISOString().slice(0, 10);
      cells.push(priceCell(iso, retStart, 300 + cells.length * 10));
    }
    return { ok: true, status: 200, text: async () => makeWrbResponse(cells) };
  };

  return { impl, attempts, calls };
}

describe('buildPlan', () => {
  it('creates one step per return date', () => {
    const plan = buildPlan({ departureStart: '2026-03-01', returnStart: '2026-03-01', days: 4 });
    expect(plan).toHaveLength(4);
    expect(plan.map((step) => step.returnDate)).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
    ]);
  });

  it('clamps each departure window to the end of the departure range', () => {
    const plan = buildPlan({ departureStart: '2026-03-01', returnStart: '2026-03-10', days: 3 });
    // The whole departure window closes on 03-03, well before these returns.
    expect(plan[0].departureRange).toEqual(['2026-03-01', '2026-03-03']);
    expect(plan[2].departureRange).toEqual(['2026-03-01', '2026-03-03']);
  });

  it('clamps to the return date when it lands inside the departure window', () => {
    const plan = buildPlan({ departureStart: '2026-03-01', returnStart: '2026-03-02', days: 10 });
    expect(plan[0].returnDate).toBe('2026-03-02');
    expect(plan[0].departureRange).toEqual(['2026-03-01', '2026-03-02']);
  });

  it('skips rows that would return before every departure', () => {
    // Return window starts two days before the departure window.
    const plan = buildPlan({ departureStart: '2026-03-05', returnStart: '2026-03-03', days: 4 });
    expect(plan.every((step) => step.departureRange[1] >= '2026-03-05')).toBe(true);
    expect(plan).toHaveLength(2);
  });
});

describe('fetchGrid', () => {
  it('fetches every row and returns the assembled cells', async () => {
    const transport = rowTransport();
    const progress = vi.fn();
    const result = await fetchGrid({
      template: makeTemplate(),
      days: DAYS,
      fetchImpl: transport.impl,
      onProgress: progress,
    });

    expect(transport.calls).toHaveLength(DAYS);
    // Triangular grid: row n has n + 1 departure dates.
    expect(result.cells).toHaveLength((DAYS * (DAYS + 1)) / 2);
    expect(result.departureStart).toBe('2026-03-01');
    expect(result.returnStart).toBe('2026-03-01');
    expect(result.failed).toBe(0);
    expect(progress).toHaveBeenCalledTimes(DAYS);
    expect(progress).toHaveBeenLastCalledWith({ completed: DAYS, total: DAYS });
  });

  it('forwards the signed headers and the at token', async () => {
    const transport = rowTransport();
    await fetchGrid({ template: makeTemplate(), days: 2, fetchImpl: transport.impl });

    const { headers, body, url } = transport.calls[0];
    expect(headers['x-goog-ext-259736195-jspb']).toBeDefined();
    expect(headers['x-same-domain']).toBe('1');
    expect(headers['content-type']).toContain('application/x-www-form-urlencoded');
    expect(headers['user-agent']).toBeUndefined(); // never forwards the browser UA
    expect(new URLSearchParams(body).get('at')).toBe('AF1Qip-at-token');
    expect(new URL(url).searchParams.get('rt')).toBe('c');
    expect(new URL(url).searchParams.get('_reqid')).toBeTruthy();
  });

  it('retries rows that come back empty', async () => {
    const transport = rowTransport({ emptyFirst: 1 });
    const result = await fetchGrid({
      template: makeTemplate(),
      days: 2,
      fetchImpl: transport.impl,
      retries: 2,
    });
    expect(result.cells.length).toBeGreaterThan(0);
    const attempts = [...transport.attempts.values()];
    expect(attempts.every((count) => count >= 2)).toBe(true);
  });

  it('retries on HTTP errors', async () => {
    let calls = 0;
    const impl = async () => {
      calls += 1;
      return calls === 1
        ? { ok: false, status: 500, text: async () => '' }
        : {
            ok: true,
            status: 200,
            text: async () => makeWrbResponse([priceCell('2026-03-01', '2026-03-02', 100)]),
          };
    };
    const result = await fetchGrid({ template: makeTemplate(), days: 1, fetchImpl: impl, retries: 2 });
    expect(result.cells).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it('throws a typed error when nothing comes back', async () => {
    const empty = async () => ({ ok: true, status: 200, text: async () => ")]}'\n[]\n" });
    await expect(
      fetchGrid({ template: makeTemplate(), days: 2, fetchImpl: empty, retries: 0 }),
    ).rejects.toMatchObject({ name: 'GridFetchError', code: 'empty' });
  });

  it('rejects without a template', async () => {
    await expect(fetchGrid({ template: null, days: 2, fetchImpl: async () => {} })).rejects.toMatchObject({
      code: 'no-template',
    });
  });

  it('rejects on a template it cannot decode', async () => {
    const template = { ...makeTemplate(), body: 'f.req=%7Bbad' };
    await expect(fetchGrid({ template, days: 2, fetchImpl: async () => {} })).rejects.toBeInstanceOf(
      GridFetchError,
    );
  });

  it('stops after the signal aborts', async () => {
    const transport = rowTransport({ delayMs: 20 });
    const controller = new AbortController();
    const promise = fetchGrid({
      template: makeTemplate(),
      days: 30,
      fetchImpl: transport.impl,
      signal: controller.signal,
      concurrency: 2,
    });
    setTimeout(() => controller.abort(), 60);
    await expect(promise).rejects.toMatchObject({ code: 'aborted' });
    expect(transport.calls.length).toBeLessThan(30);
  });

  it('honours the concurrency limit', async () => {
    let inFlight = 0;
    let peak = 0;
    const impl = async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return {
        ok: true,
        status: 200,
        text: async () => makeWrbResponse([priceCell('2026-03-01', '2026-03-08', 100)]),
      };
    };
    await fetchGrid({ template: makeTemplate(), days: 12, fetchImpl: impl, concurrency: 3 });
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('treats a network throw as a retryable row failure', async () => {
    let calls = 0;
    const impl = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('network down');
      return {
        ok: true,
        status: 200,
        text: async () => makeWrbResponse([priceCell('2026-03-01', '2026-03-02', 100)]),
      };
    };
    const result = await fetchGrid({ template: makeTemplate(), days: 1, fetchImpl: impl, retries: 1 });
    expect(result.cells).toHaveLength(1);
  });

  it('normalises an AbortError raised inside the transport', async () => {
    const impl = async () => {
      throw new AbortError();
    };
    await expect(
      fetchGrid({ template: makeTemplate(), days: 2, fetchImpl: impl, retries: 0 }),
    ).rejects.toMatchObject({ code: 'aborted', cause: expect.any(AbortError) });
  });
});
