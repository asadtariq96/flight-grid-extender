// Content-script side of the bridge to the page-world script.
//
// The page world is the only context that can see Google's own requests, so all
// fetching happens there and results cross back over postMessage. This class owns
// correlation ids, per-request timeouts, progress fan-in and abort.

const REQUEST = 'request';
const REPLY = 'reply';
const PROGRESS = 'progress';

export class BridgeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

export class Bridge {
  /**
   * @param {object} [options]
   * @param {Window} [options.win]
   * @param {number} [options.timeout] hard ceiling per request, ms
   * @param {number} [options.stallTimeout] give up if no progress for this long
   */
  constructor({ win = window, timeout = 180_000, stallTimeout = 45_000 } = {}) {
    this.win = win;
    this.timeout = timeout;
    this.stallTimeout = stallTimeout;
    this.pending = new Map();
    this.seq = 0;
    this.ready = false;

    this.onMessage = this.onMessage.bind(this);
    this.win.addEventListener('message', this.onMessage);
  }

  onMessage(event) {
    if (event.source !== this.win) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || !message.__gfe) return;

    const entry = this.pending.get(message.id);
    if (!entry) return;

    if (message.__gfe === PROGRESS) {
      this.touch(entry);
      entry.onProgress?.({
        completed: message.completed ?? 0,
        total: message.total ?? 0,
      });
      return;
    }

    if (message.__gfe !== REPLY) return;
    this.settle(message.id);
    if (message.ok) entry.resolve(message);
    else entry.reject(new BridgeError(message.error || 'Page script failed', message.code || 'error'));
  }

  touch(entry) {
    clearTimeout(entry.stall);
    entry.stall = setTimeout(() => {
      this.settle(entry.id);
      entry.reject(new BridgeError('The page stopped responding', 'stalled'));
    }, this.stallTimeout);
  }

  settle(id) {
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    clearTimeout(entry.stall);
    entry.signal?.removeEventListener?.('abort', entry.onAbort);
    this.pending.delete(id);
  }

  /**
   * Send one request to the page world.
   * @param {string} action
   * @param {object} [payload]
   * @param {{onProgress?: (p: {completed: number, total: number}) => void, signal?: AbortSignal, timeout?: number}} [options]
   */
  request(action, payload = {}, { onProgress, signal, timeout = this.timeout } = {}) {
    const id = `${Date.now().toString(36)}-${(this.seq += 1)}`;

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new BridgeError('Cancelled', 'aborted'));
        return;
      }

      const entry = {
        id,
        resolve,
        reject,
        onProgress,
        signal,
        timer: null,
        stall: null,
        onAbort: null,
      };

      entry.timer = setTimeout(() => {
        this.settle(id);
        this.post({ __gfe: REQUEST, id, action: 'cancel' });
        reject(new BridgeError('Timed out waiting for prices', 'timeout'));
      }, timeout);

      entry.stall = setTimeout(() => {
        this.settle(id);
        reject(new BridgeError('The page stopped responding', 'stalled'));
      }, this.stallTimeout);

      entry.onAbort = () => {
        this.settle(id);
        this.post({ __gfe: REQUEST, id, action: 'cancel' });
        reject(new BridgeError('Cancelled', 'aborted'));
      };
      signal?.addEventListener?.('abort', entry.onAbort, { once: true });

      this.pending.set(id, entry);
      this.post({ __gfe: REQUEST, id, action, ...payload });
    });
  }

  post(message) {
    this.win.postMessage(message, this.win.location?.origin || '*');
  }

  /** Cheap liveness check, used to decide whether the page script needs injecting. */
  async ping(timeout = 800) {
    try {
      const reply = await this.request('status', {}, { timeout });
      this.ready = true;
      return reply;
    } catch {
      this.ready = false;
      return null;
    }
  }

  dispose() {
    this.win.removeEventListener('message', this.onMessage);
    for (const id of [...this.pending.keys()]) this.settle(id);
  }
}
