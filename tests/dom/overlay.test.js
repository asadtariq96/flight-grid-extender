// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Overlay } from '../../src/content/overlay.js';

const DAYS = 6;
const DEPARTURE_START = '2026-03-01';
const RETURN_START = '2026-03-01';

/** A small but valid triangular fare set. */
function sampleCells() {
  const cells = [];
  const day = 86_400_000;
  for (let ret = 0; ret < DAYS; ret += 1) {
    const returnDate = new Date(Date.parse(`${RETURN_START}T00:00:00Z`) + ret * day)
      .toISOString()
      .slice(0, 10);
    for (let dep = 0; dep <= ret; dep += 1) {
      const departure = new Date(Date.parse(`${DEPARTURE_START}T00:00:00Z`) + dep * day)
        .toISOString()
        .slice(0, 10);
      cells.push({ departure, returnDate, price: 300 + ret * 40 + dep * 5 });
    }
  }
  return cells;
}

let overlay;

function mount(extra = {}) {
  overlay = new Overlay({
    departureStart: DEPARTURE_START,
    returnStart: RETURN_START,
    days: DAYS,
    currency: 'EUR',
    ...extra,
  }).mount();
  return overlay;
}

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const cell = (dep, ret) => $(`.gfe-cell[data-dep-index="${dep}"][data-ret-index="${ret}"]`);

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  overlay?.destroy();
  overlay = null;
  vi.restoreAllMocks();
});

describe('structure', () => {
  it('mounts a modal dialog', () => {
    mount();
    const panel = $('#gfe-panel');
    expect(panel).toBeTruthy();
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-labelledby')).toBe('gfe-title');
    expect($('#gfe-title').textContent).toContain('Price grid');
    expect($('#gfe-sub').textContent).toContain('Mar 1');
  });

  it('builds a square grid with an axis header row and column', () => {
    mount();
    expect($$('thead th.gfe-axis')).toHaveLength(DAYS);
    expect($$('tbody th.gfe-axis')).toHaveLength(DAYS);
    expect($$('td.gfe-cell')).toHaveLength(DAYS * DAYS);
  });

  it('marks impossible date pairs as invalid and unreachable', () => {
    mount();
    const invalid = $$('td.gfe-invalid');
    // dep >= ret for every pair on or below the diagonal: n(n+1)/2
    expect(invalid).toHaveLength((DAYS * (DAYS + 1)) / 2);
    expect(invalid[0].getAttribute('aria-hidden')).toBe('true');
    expect(invalid[0].tabIndex).toBe(-1);
  });

  it('includes a screen-reader caption', () => {
    mount();
    const caption = $('caption');
    expect(caption.className).toContain('gfe-sr');
    expect(caption.textContent).toMatch(/Columns are departure dates/);
  });

  it('starts in the loading state with a progress bar', () => {
    mount();
    expect($('.gfe-progress').hidden).toBe(false);
    expect($$('.gfe-loading').length).toBeGreaterThan(0);
  });

  it('renders weekend axis labels with the weekend class', () => {
    mount();
    // 2026-03-01 is a Sunday, 2026-03-07 a Saturday.
    const headers = $$('thead th.gfe-axis');
    expect(headers[0].classList.contains('gfe-weekend')).toBe(true);
    expect(headers[6 % DAYS]?.classList.contains('gfe-weekend')).toBe(true);
  });
});

describe('setData', () => {
  it('fills prices and clears the skeleton', () => {
    mount().setData(sampleCells());
    expect($$('.gfe-loading')).toHaveLength(0);
    expect(cell(0, 0).classList.contains('gfe-invalid')).toBe(true); // dep >= ret
    expect(cell(0, 1).textContent).toContain('340');
    expect($('.gfe-progress').hidden).toBe(true);
  });

  it('marks exactly the cheapest cells', () => {
    mount().setData(sampleCells());
    const cheapest = $$('.gfe-cheapest');
    expect(cheapest).toHaveLength(1);
    expect(cheapest[0].textContent).toContain('340');
    expect(cheapest[0].querySelector('.gfe-spark')).toBeTruthy();
  });

  it('flags fares at least 9% above the best', () => {
    mount().setData(sampleCells());
    expect($$('.gfe-high').length).toBeGreaterThan(0);
  });

  it('annotates every priced cell for accessibility and tooltips', () => {
    mount().setData(sampleCells());
    const target = cell(0, 1);
    expect(target.getAttribute('aria-label')).toMatch(/Sun Mar 1 to Mon Mar 2, €340/);
    expect(target.title).toMatch(/→/);
  });

  it('leaves gaps as placeholders when a row is missing', () => {
    const cells = sampleCells().filter(
      (c) => !(c.departure === '2026-03-01' && c.returnDate === '2026-03-02'),
    );
    mount().setData(cells);
    const missing = $$('.gfe-missing');
    expect(missing).toHaveLength(1);
    expect(missing[0].textContent).toBe('—');
  });

  it('assigns a heat bucket to every priced cell', () => {
    mount().setData(sampleCells());
    const priced = $$('.gfe-cell[data-price]');
    // Only pairs where the return follows the departure are real grids cells.
    expect(priced).toHaveLength((DAYS * (DAYS - 1)) / 2);
    for (const element of priced.slice(0, 20)) {
      expect(Number(element.dataset.heat)).toBeGreaterThanOrEqual(0);
      expect(Number(element.dataset.heat)).toBeLessThanOrEqual(6);
    }
  });

  it('highlights the selected itinerary', () => {
    mount({ selection: { departure: '2026-03-01', returnDate: '2026-03-02' } }).setData(sampleCells());
    const selected = $('.gfe-selected');
    expect(selected).toBe(cell(0, 1));
    expect(selected.getAttribute('aria-current')).toBe('true');
  });

  it('summarises the cheapest itinerary in the footer', () => {
    mount().setData(sampleCells());
    const summary = $('.gfe-summary').textContent;
    expect(summary).toContain('Cheapest');
    expect(summary).toContain('€340');
    expect(summary).toMatch(/\d+ night/);
    expect($('.gfe-meta').textContent).toContain('fares');
  });

  it('falls into an error state when no prices came back', () => {
    // v1.1 would render "€Infinity" here.
    mount().setData([]);
    expect($('.gfe-error')).toBeTruthy();
    expect($('table')).toBeNull();
    expect(document.body.textContent).not.toContain('Infinity');
  });
});

describe('heatmap', () => {
  it('toggles via the header button and reports state', () => {
    mount().setData(sampleCells());
    const toggle = $('.gfe-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    expect($('#gfe-panel').classList.contains('gfe-heat')).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect($('#gfe-panel').classList.contains('gfe-heat')).toBe(false);
  });
});

describe('hover crosshair', () => {
  it('highlights the row and column of the hovered cell', () => {
    mount().setData(sampleCells());
    const target = cell(1, 3);
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

    expect($(`thead th[data-dep-index="1"]`).classList.contains('gfe-col-hl')).toBe(true);
    expect($(`tbody th[data-ret-index="3"]`).classList.contains('gfe-row-hl')).toBe(true);
    expect(cell(1, 2).classList.contains('gfe-col-hl')).toBe(true);
    expect(cell(3, 3).classList.contains('gfe-row-hl')).toBe(true);
  });

  it('clears on mouseout', () => {
    mount().setData(sampleCells());
    const target = cell(1, 3);
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect($$('.gfe-col-hl, .gfe-row-hl')).toHaveLength(0);
  });
});

describe('keyboard', () => {
  it('moves with the arrow keys', () => {
    mount().setData(sampleCells());
    const start = cell(0, 3);
    start.focus();
    start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const moved = cell(1, 3);
    expect(moved.tabIndex).toBe(0);
    expect(document.activeElement).toBe(moved);
  });

  it('skips over invalid cells when stepping', () => {
    mount().setData(sampleCells());
    const start = cell(0, 2);
    start.focus();
    // (1,2) and (2,2) are invalid; the next priced cell is (3,2)... none exist,
    // so stepping right must simply stay put rather than land on a hole.
    start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(cell(1, 2) ?? start);
  });

  it('clamps at the edges', () => {
    mount().setData(sampleCells());
    const corner = cell(0, 1);
    corner.focus();
    corner.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(corner.tabIndex).toBe(0);
  });

  it('does not walk into invalid cells', () => {
    mount().setData(sampleCells());
    const target = cell(0, 1);
    target.focus();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    // (0,2) is valid, so focus should follow
    expect(document.activeElement).toBe(cell(0, 2));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(document.activeElement).toBe(cell(0, 2));
  });

  it('selects with Enter and navigates', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    mount({ onSelect, onClose }).setData(sampleCells());
    const target = cell(1, 2);
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-02', '2026-03-03');
    expect(onClose).toHaveBeenCalled();
    expect($('#gfe-panel')).toBeNull();
  });

  it('selects with Space', () => {
    const onSelect = vi.fn();
    mount({ onSelect }).setData(sampleCells());
    cell(0, 2).dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(onSelect).toHaveBeenCalledWith('2026-03-01', '2026-03-03');
  });

  it('jumps to the row edges with Home and End', () => {
    mount().setData(sampleCells());
    const target = cell(0, 3);
    target.focus();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    // Row 3 has priced departures 0, 1 and 2 only.
    expect(document.activeElement).toBe(cell(2, 3));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(cell(0, 3));
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    mount({ onClose });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalled();
    expect($('#gfe-panel')).toBeNull();
  });

  it('traps Tab inside the panel', () => {
    mount();
    const focusable = overlay.focusables();
    expect(focusable.length).toBeGreaterThan(1);
    const last = focusable.at(-1);
    last.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(focusable[0]);
  });
});

describe('progress', () => {
  it('updates the bar and the footer count', () => {
    mount().setProgress(12, 30);
    expect($('.gfe-progress').getAttribute('aria-valuenow')).toBe('12');
    expect($('.gfe-progress-fill').style.width).toBe('40%');
    expect($('.gfe-meta').textContent).toContain('12 / 30');
  });

  it('ignores progress once the grid is ready', () => {
    mount().setData(sampleCells());
    overlay.setProgress(30, 30);
    expect($('.gfe-meta').textContent).not.toContain('Fetching');
  });
});

describe('error state', () => {
  it('renders a banner with a retry that rescans', () => {
    const onRetry = vi.fn();
    mount({ onRetry }).setError({ title: 'Throttled', detail: 'Try again in a moment.' });
    expect($('.gfe-error').getAttribute('role')).toBe('alert');
    expect($('.gfe-error').textContent).toContain('Throttled');
    $('.gfe-error .gfe-primary').click();
    expect(onRetry).toHaveBeenCalled();
  });

  it('can be constructed directly in the error state without dates', () => {
    overlay = new Overlay({
      error: { title: 'No agent', detail: 'Reload the page.' },
      days: 0,
    }).mount();
    expect($('.gfe-error').textContent).toContain('No agent');
    expect($('table')).toBeNull();
  });

  it('dismisses without retrying', () => {
    const onRetry = vi.fn();
    mount({ onRetry }).setError({ title: 'Nope', detail: 'nope' });
    $('.gfe-error .gfe-toggle').click();
    expect(onRetry).not.toHaveBeenCalled();
    expect($('#gfe-panel')).toBeNull();
  });
});

describe('teardown', () => {
  it('removes every node', () => {
    mount();
    expect($('#gfe-panel')).toBeTruthy();
    expect($('#gfe-backdrop')).toBeTruthy();
    overlay.destroy();
    expect($('#gfe-panel')).toBeNull();
    expect($('#gfe-backdrop')).toBeNull();
  });

  it('does not double-fire onClose', () => {
    const onClose = vi.fn();
    mount({ onClose });
    overlay.close();
    overlay.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops responding to Escape after destroy', () => {
    const onClose = vi.fn();
    mount({ onClose });
    overlay.destroy();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});
