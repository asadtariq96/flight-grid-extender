// Content-script entry point: own the button, own the overlay, drive the fetch.
//
// v1.1 re-scanned the element tree for every DOM mutation and rebuilt the whole
// 900-cell table on each open. This version coalesces scans to one per frame,
// mounts a skeleton grid immediately, and hydrates it in place.

import { Bridge, BridgeError } from './bridge.js';
import { Overlay } from './overlay.js';
import { buildUrlForDates, selectionFromHref } from '../core/tfs.js';

const DAYS = 30;
const BUTTON_ID = 'gfe-btn';
const DIALOG_SELECTOR = '[aria-label="Price insights"]';

const ext = typeof browser !== 'undefined' ? browser : globalThis.chrome;

const bridge = new Bridge();
let running = false;

// ── Page-world agent ────────────────────────────────────────────────────────
// The agent is injected as a <script> so it lands in the page context. Ping
// first: if something already answered, don't inject twice.

function ensurePageAgent() {
  // Inject first, wait second. Waiting for a liveness ping before injecting cost
  // ~600ms of startup, which was long enough for the page's first calendar call
  // to fire with nothing listening — the extension then had no request template.
  if (!document.querySelector('script[data-gfe-agent]')) {
    try {
      const script = document.createElement('script');
      script.src = ext.runtime.getURL('injected.js');
      script.dataset.gfeAgent = 'true';
      (document.head || document.documentElement).appendChild(script);
    } catch (error) {
      console.warn('[GFE] could not inject page agent', error);
      return Promise.resolve(false);
    }
  }
  // The element stays in the DOM as the "already injected" marker.
  return bridge.ping(2000).then(Boolean);
}

// ── Button injection ────────────────────────────────────────────────────────

function stripNativeHooks(root) {
  const elements = [root, ...root.querySelectorAll('*')];
  for (const element of elements) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name;
      if (
        name === 'id' ||
        name === 'jsaction' ||
        name === 'jscontroller' ||
        name === 'jsname' ||
        name.startsWith('data-')
      ) {
        element.removeAttribute(name);
      }
    }
  }
}

/**
 * Clone one of Google's own footer buttons so the new control inherits the
 * dialog's typography, spacing, hover state and theme — then re-label it.
 */
function createButton(anchor) {
  const button = anchor.cloneNode(true);
  button.type = 'button';
  button.removeAttribute('aria-label');
  stripNativeHooks(button);
  button.id = BUTTON_ID;

  const label =
    [...button.querySelectorAll('*')]
      .reverse()
      .find(
        (element) =>
          element.children.length === 0 && element.textContent.trim() === anchor.textContent.trim(),
      ) || null;

  const setLabel = (text) => {
    if (label) label.textContent = text;
    else button.textContent = text;
    button.setAttribute('aria-label', text);
  };

  button.setLabel = setLabel;
  return button;
}

function findCancelButton(dialog) {
  const buttons = [...dialog.querySelectorAll('button')];
  return buttons.find((button) => button.textContent.trim() === 'Cancel') || null;
}

function injectButton(dialog) {
  if (!dialog || dialog.querySelector(`#${BUTTON_ID}`)) return;

  const cancel = findCancelButton(dialog);
  if (!cancel) return;

  const button = createButton(cancel);
  button.setLabel('Show 30 days');
  button.addEventListener('click', () => run(button));
  cancel.parentElement?.insertBefore(button, cancel);
}

// ── Watching ────────────────────────────────────────────────────────────────

let scanQueued = false;

function scan() {
  scanQueued = false;
  if (running) return;
  const dialog = document.querySelector(DIALOG_SELECTOR);
  if (dialog) injectButton(dialog);
}

function scheduleScan() {
  if (scanQueued) return;
  scanQueued = true;
  (window.requestAnimationFrame || setTimeout)(scan);
}

function startWatching() {
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-label'],
  });
  scheduleScan();
}

/**
 * A click can land before the page has made its own calendar call (the dialog
 * opens immediately, the grid a moment later). Wait briefly for the capture
 * rather than demanding the user scroll on their first attempt.
 */
async function waitForTemplate(setLabel, timeout = 6000) {
  const deadline = Date.now() + timeout;
  let waited = false;
  while (Date.now() < deadline) {
    const status = await bridge.request('status');
    if (status?.hasTemplate) return status;
    if (!waited) {
      setLabel('Waiting for the calendar…');
      waited = true;
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return null;
}

// ── Run ─────────────────────────────────────────────────────────────────────

const ERROR_COPY = {
  'no-template':
    'Scroll the price calendar once so the extension can capture a request, then press the button again.',
  timeout:
    'Google did not answer in time. This usually means the calendar request was throttled — try again.',
  stalled: 'The page stopped responding. Reload the tab and try again.',
  empty: 'Google returned no fares for this search. Try a different date range or currency.',
};

function describe(error) {
  if (error instanceof BridgeError) {
    return { title: 'Could not load the grid', detail: ERROR_COPY[error.code] || error.message };
  }
  return { title: 'Something went wrong', detail: error?.message || String(error) };
}

function makeOverlay({ departureStart, returnStart, currency, controller, button, error }) {
  return new Overlay({
    departureStart,
    returnStart,
    days: departureStart ? DAYS : 0,
    currency,
    error,
    selection: selectionFromHref(location.href),
    onClose: () => controller?.abort(),
    onRetry: () => run(button),
    onSelect: (departure, returnDate) => {
      const next = buildUrlForDates(location.href, departure, returnDate);
      if (next) location.href = next;
    },
  }).mount();
}

async function run(button) {
  if (running) return;
  running = true;
  button.disabled = true;
  const setLabel = (text) => button.setLabel?.(text);
  let overlay = null;
  const controller = new AbortController();

  try {
    setLabel('Connecting…');
    if (!(await ensurePageAgent())) throw new BridgeError('Page agent unavailable', 'no-agent');

    const status = await waitForTemplate(setLabel);
    if (!status) {
      throw new BridgeError(ERROR_COPY['no-template'], 'no-template');
    }

    // Show the skeleton grid straight away when we already know the date range.
    if (status.departureStart && status.returnStart) {
      overlay = makeOverlay({
        departureStart: status.departureStart,
        returnStart: status.returnStart,
        currency: status.currency,
        controller,
        button,
      });
    }

    setLabel('Fetching 0%');
    const result = await bridge.request(
      'fetch',
      { days: DAYS },
      {
        signal: controller.signal,
        onProgress: ({ completed, total }) => {
          overlay?.setProgress(completed, total);
          const percent = total ? Math.round((completed / total) * 100) : 0;
          setLabel(`Fetching ${percent}%`);
        },
      },
    );

    if (!overlay) {
      overlay = makeOverlay({
        departureStart: result.departureStart,
        returnStart: result.returnStart,
        currency: result.currency,
        controller,
        button,
      });
    }
    overlay.setData(result.cells);
  } catch (error) {
    if (error instanceof BridgeError && error.code === 'aborted') return;
    const { title, detail } = describe(error);
    console.warn('[GFE]', error);
    if (overlay) overlay.setError({ title, detail, retryable: true });
    else makeOverlay({ controller, button, error: { title, detail } });
  } finally {
    running = false;
    button.disabled = false;
    setLabel('Show 30 days');
  }
}

ensurePageAgent();
startWatching();
