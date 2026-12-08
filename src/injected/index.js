// Page-world agent: captures Google's calendar request, replays it at scale.
//
// Runs in the page's own JS context (injected as a <script> so it can patch
// window.fetch/XMLHttpRequest), and therefore must not touch the extension APIs.

import { fetchGrid } from '../core/fetchGrid.js';
import { currencyFromHeaders, parseTemplateBody } from '../core/rpc.js';

// Matched anywhere in the URL: the RPC name appears as a path segment on some
// builds and only as an `rpcids=` query value on others. v1.1 required a leading
// slash, which silently captured nothing.
const RPC_MARKER = 'GetCalendarGrid';
const INSTALL_FLAG = '__gfePageAgent';

if (!window[INSTALL_FLAG]) {
  window[INSTALL_FLAG] = true;
  install();
}

function install() {
  const originalFetch = window.fetch.bind(window);
  const controllers = new Map();

  let template = null; // { url, headers, body }
  let decoded = null; // cached parseTemplateBody(template.body)

  // ── Capture ────────────────────────────────────────────────────────────────

  function normaliseBody(body) {
    if (body == null) return '';
    if (typeof body === 'string') return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      const params = new URLSearchParams();
      for (const [name, value] of body.entries()) params.append(name, value);
      return params.toString();
    }
    try {
      return String(body);
    } catch {
      return '';
    }
  }

  function capture(url, headers, rawBody) {
    const body = normaliseBody(rawBody);
    if (!body.includes('f.req')) return; // not the calendar payload

    const collected = {};
    if (headers) {
      if (typeof headers.forEach === 'function') {
        headers.forEach((value, name) => {
          collected[name.toLowerCase()] = value;
        });
      } else {
        for (const name of Object.keys(headers)) collected[name.toLowerCase()] = headers[name];
      }
    }

    try {
      template = { url: new URL(url, location.origin).href, headers: collected, body };
      decoded = null;
    } catch {
      /* ignore malformed URLs */
    }
  }

  window.fetch = function patchedFetch(input, init) {
    try {
      const url = typeof input === 'string' ? input : input && input.url;
      if (url && url.includes(RPC_MARKER)) {
        if (init && init.body != null) {
          capture(url, init.headers, init.body);
        } else if (input && typeof input.clone === 'function') {
          input
            .clone()
            .text()
            .then((text) => capture(url, input.headers, text))
            .catch(() => {});
        }
      }
    } catch {
      /* never break the host page */
    }
    return originalFetch(input, init);
  };

  const xhrProto = XMLHttpRequest.prototype;
  const originalOpen = xhrProto.open;
  const originalSend = xhrProto.send;
  const originalSetHeader = xhrProto.setRequestHeader;

  xhrProto.open = function patchedOpen(method, url) {
    this.__gfeUrl = url;
    this.__gfeHeaders = {};
    return originalOpen.apply(this, arguments);
  };

  xhrProto.setRequestHeader = function patchedSetHeader(name, value) {
    try {
      if (this.__gfeHeaders) this.__gfeHeaders[name.toLowerCase()] = value;
    } catch {
      /* ignore */
    }
    return originalSetHeader.apply(this, arguments);
  };

  xhrProto.send = function patchedSend(body) {
    try {
      if (this.__gfeUrl && String(this.__gfeUrl).includes(RPC_MARKER) && body) {
        capture(this.__gfeUrl, this.__gfeHeaders, body);
      }
    } catch {
      /* ignore */
    }
    return originalSend.apply(this, arguments);
  };

  // ── Request handling ───────────────────────────────────────────────────────

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const message = event.data;
    if (!message || message.__gfe !== 'request') return;

    if (message.action === 'status') {
      reply(message.id, { ok: true, ...describeTemplate() });
      return;
    }

    if (message.action === 'fetch') {
      const controller = new AbortController();
      controllers.set(message.id, controller);
      runFetch(message, controller.signal)
        .then((payload) => reply(message.id, { ok: true, ...payload }))
        .catch((error) =>
          reply(message.id, {
            ok: false,
            error: error?.message || String(error),
            code: error?.code || error?.name || 'error',
          }),
        )
        .finally(() => controllers.delete(message.id));
      return;
    }

    if (message.action === 'cancel') {
      controllers.get(message.id)?.abort();
      controllers.delete(message.id);
    }
  });

  function describeTemplate() {
    if (!template) return { hasTemplate: false };
    if (!decoded) {
      try {
        decoded = parseTemplateBody(template.body);
      } catch {
        decoded = null;
      }
    }
    return {
      hasTemplate: Boolean(decoded),
      departureStart: decoded?.departureRange?.[0] || null,
      returnStart: decoded?.returnRange?.[0] || null,
      currency: currencyFromHeaders(template.headers),
    };
  }

  async function runFetch(message, signal) {
    const days = Number(message.days) || 30;
    const progress = (payload) =>
      window.postMessage({ __gfe: 'progress', id: message.id, ...payload }, location.origin);

    const result = await fetchGrid({
      template,
      days,
      fetchImpl: originalFetch,
      signal,
      concurrency: 10,
      retries: 2,
      onProgress: progress,
    });

    return {
      cells: result.cells,
      currency: result.currency,
      departureStart: result.departureStart,
      returnStart: result.returnStart,
      failed: result.failed,
      requested: result.requested,
    };
  }

  function reply(id, payload) {
    window.postMessage({ __gfe: 'reply', id, ...payload }, location.origin);
  }
}
