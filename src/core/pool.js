// Bounded-concurrency task runner with cooperative cancellation.
//
// The v1.1 fetch loop fired 14 requests through a hand-rolled runner that had no
// abort support and no per-item result reporting, so a single rejection could
// take down a whole worker lane silently and a closed panel kept hitting Google.

export class AbortError extends Error {
  constructor(message = 'The operation was aborted') {
    super(message);
    this.name = 'AbortError';
  }
}

export function isAbortError(error) {
  return error instanceof AbortError || error?.name === 'AbortError';
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw new AbortError();
}

/**
 * Run `worker` over `items` with at most `limit` tasks in flight.
 *
 * Failures are captured per item instead of rejecting the batch, so a caller can
 * retry only the holes. Aborting the signal stops scheduling immediately and
 * rejects with `AbortError`.
 *
 * @returns {Promise<Array<{ok: true, value: unknown} | {ok: false, error: Error}>>}
 */
export async function runPool(items, { limit = 8, signal, worker, onError } = {}) {
  const results = new Array(items.length);
  let cursor = 0;

  const lanes = Math.max(1, Math.min(limit, items.length));
  const runners = [];

  for (let lane = 0; lane < lanes; lane += 1) {
    runners.push(
      (async () => {
        for (;;) {
          throwIfAborted(signal);
          const index = cursor;
          cursor += 1;
          if (index >= items.length) return;

          try {
            results[index] = { ok: true, value: await worker(items[index], index) };
          } catch (error) {
            if (isAbortError(error)) throw error;
            results[index] = { ok: false, error };
            onError?.(error, items[index], index);
          }
        }
      })(),
    );
  }

  await Promise.all(runners);
  return results;
}

/** Like `runPool`, but rejects on the first failure. */
export async function mapPool(items, options) {
  const results = await runPool(items, options);
  const failed = results.find((result) => !result.ok);
  if (failed) throw failed.error;
  return results.map((result) => result.value);
}

/** Abortable sleep — used for retry backoff. */
export function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new AbortError());
    }
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

/**
 * Add jitter so a burst of retries from many tabs doesn't land in lockstep.
 * Full jitter: uniform in [0, cap].
 */
export function jitter(cap, random = Math.random) {
  return Math.floor(random() * cap);
}
