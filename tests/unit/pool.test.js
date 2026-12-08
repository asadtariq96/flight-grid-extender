import { describe, expect, it, vi } from 'vitest';
import { AbortError, delay, isAbortError, jitter, mapPool, runPool } from '../../src/core/pool.js';

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe('runPool', () => {
  it('processes every item exactly once', async () => {
    const seen = [];
    const results = await runPool([1, 2, 3, 4, 5], {
      limit: 2,
      worker: async (item) => {
        seen.push(item);
        return item * 2;
      },
    });
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(results.map((r) => r.value)).toEqual([2, 4, 6, 8, 10]);
  });

  it('never exceeds the concurrency limit', async () => {
    let inFlight = 0;
    let peak = 0;
    await runPool(
      Array.from({ length: 20 }, (_, i) => i),
      {
        limit: 4,
        worker: async () => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await tick(5);
          inFlight -= 1;
        },
      },
    );
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  it('clamps the limit to the item count', async () => {
    let peak = 0;
    let inFlight = 0;
    await runPool([1, 2], {
      limit: 50,
      worker: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await tick(2);
        inFlight -= 1;
      },
    });
    expect(peak).toBe(2);
  });

  it('keeps results in input order regardless of completion order', async () => {
    const results = await runPool([30, 10, 20], {
      limit: 3,
      worker: async (ms) => {
        await tick(ms / 10);
        return ms;
      },
    });
    expect(results.map((r) => r.value)).toEqual([30, 10, 20]);
  });

  it('captures failures per item instead of rejecting the batch', async () => {
    const onError = vi.fn();
    const results = await runPool([1, 2, 3], {
      limit: 2,
      worker: async (item) => {
        if (item === 2) throw new Error('boom');
        return item;
      },
      onError,
    });
    expect(results[0]).toEqual({ ok: true, value: 1 });
    expect(results[1].ok).toBe(false);
    expect(results[1].error.message).toBe('boom');
    expect(results[2]).toEqual({ ok: true, value: 3 });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('keeps draining the queue after a failure', async () => {
    const done = [];
    await runPool([1, 2, 3, 4], {
      limit: 1,
      worker: async (item) => {
        if (item === 2) throw new Error('boom');
        done.push(item);
      },
    });
    expect(done).toEqual([1, 3, 4]);
  });

  it('aborts immediately, rejecting with AbortError', async () => {
    const controller = new AbortController();
    const started = [];
    const promise = runPool(
      Array.from({ length: 50 }, (_, i) => i),
      {
        limit: 2,
        signal: controller.signal,
        worker: async (item) => {
          started.push(item);
          await tick(5);
        },
      },
    );
    await tick(7);
    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(AbortError);
    expect(started.length).toBeLessThan(50);
  });

  it('rejects straight away when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runPool([1, 2], { signal: controller.signal, worker: async () => {} }),
    ).rejects.toBeInstanceOf(AbortError);
  });

  it('handles an empty input', async () => {
    expect(await runPool([], { worker: async () => {} })).toEqual([]);
  });
});

describe('mapPool', () => {
  it('returns ordered values', async () => {
    await expect(mapPool([1, 2, 3], { worker: async (n) => n + 1 })).resolves.toEqual([2, 3, 4]);
  });

  it('rejects on the first failure', async () => {
    await expect(
      mapPool([1, 2], {
        worker: async (n) => {
          if (n === 2) throw new Error('nope');
          return n;
        },
      }),
    ).rejects.toThrow('nope');
  });
});

describe('delay', () => {
  it('waits', async () => {
    const start = Date.now();
    await delay(20);
    expect(Date.now() - start).toBeGreaterThanOrEqual(15);
  });

  it('rejects when aborted mid-flight', async () => {
    const controller = new AbortController();
    const promise = delay(500, controller.signal);
    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(AbortError);
  });

  it('rejects when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(delay(10, controller.signal)).rejects.toBeInstanceOf(AbortError);
  });
});

describe('isAbortError', () => {
  it('recognises abort-shaped errors', () => {
    expect(isAbortError(new AbortError())).toBe(true);
    expect(isAbortError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
  });
});

describe('jitter', () => {
  it('stays within the cap', () => {
    for (let i = 0; i < 100; i += 1) {
      const value = jitter(250);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(250);
    }
  });

  it('uses the supplied random source', () => {
    expect(jitter(100, () => 0.5)).toBe(50);
  });
});
