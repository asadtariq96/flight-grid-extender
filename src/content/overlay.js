// The results overlay.
//
// Rewritten from a single 170-line function into a small state machine
// (loading → ready | error) whose table is built once and hydrated in place, so
// there is no reflow when the prices land and no O(cells) DOM queries on hover.

import {
  formatFullDate,
  formatMonthDay,
  formatWeekday,
  isWeekend,
  isoRange,
  tripLength,
} from '../core/dates.js';
import { formatCount, formatPercent, makePriceFormatter } from '../core/format.js';
import { cheapestCells, classifyPrice, heatRank, keyOf, normaliseCells, summarize } from '../core/grid.js';
import { injectStyles } from './styles.js';
import { THEMES, detectTheme } from './theme.js';

const SPARKLE_PATH =
  'M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

const toKebab = (value) => value.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export class Overlay {
  /**
   * @param {object} options
   * @param {string} options.departureStart first departure date (ISO)
   * @param {string} options.returnStart first return date (ISO)
   * @param {number} options.days grid width/height
   * @param {string|null} [options.currency] ISO currency code
   * @param {{departure: string, returnDate: string}|null} [options.selection]
   * @param {string} [options.theme] 'light' | 'dark'
   * @param {Document} [options.doc]
   * @param {(departure: string, returnDate: string) => void} [options.onSelect]
   * @param {() => void} [options.onClose]
   * @param {() => void} [options.onRetry]
   */
  constructor({
    departureStart = '',
    returnStart = '',
    days = 0,
    error = null,
    currency = null,
    selection = null,
    theme = null,
    doc = document,
    win = null,
    locale = undefined,
    onSelect = null,
    onClose = null,
    onRetry = null,
  }) {
    this.doc = doc;
    this.win = win || doc.defaultView;
    this.days = days;
    this.currency = currency;
    this.selection = selection;
    this.themeName = theme || detectTheme(doc, this.win);
    this.theme = THEMES[this.themeName] || THEMES.light;
    this.onSelect = onSelect;
    this.onClose = onClose;
    this.onRetry = onRetry;
    this.locale = locale;
    this.formatter = makePriceFormatter(currency, locale);

    this.initialError = error;
    this.departures = days > 0 ? isoRange(departureStart, days) : [];
    this.returnDates = days > 0 ? isoRange(returnStart, days) : [];

    this.prices = new Map();
    this.stats = null;
    this.state = 'loading';
    this.heatmap = false;

    this.cells = []; // cells[retIndex][depIndex]
    this.highlighted = []; // [element, className] pairs currently painted
    this.columnHeaders = [];
    this.rowHeaders = [];
    this.active = { depIndex: 0, retIndex: 0 };

    this.handleKeydown = this.handleKeydown.bind(this);
    this.handleTableClick = this.handleTableClick.bind(this);
    this.handleTableKey = this.handleTableKey.bind(this);
    this.handlePointerOver = this.handlePointerOver.bind(this);
    this.handlePointerOut = this.handlePointerOut.bind(this);
    this.handleBackdrop = this.handleBackdrop.bind(this);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  mount(parent = this.doc.body) {
    injectStyles(this.doc);
    if (this.root) return this;

    const backdrop = this.doc.createElement('div');
    backdrop.id = 'gfe-backdrop';
    backdrop.style.background = this.theme.overlay;
    backdrop.addEventListener('click', this.handleBackdrop);

    const panel = this.doc.createElement('div');
    panel.id = 'gfe-panel';
    panel.tabIndex = -1;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'gfe-title');
    panel.setAttribute('aria-describedby', 'gfe-sub');
    for (const [key, value] of Object.entries(this.theme)) {
      if (key === 'heat') {
        value.forEach((colour, index) => panel.style.setProperty(`--heat-${index}`, colour));
      } else if (typeof value === 'string') {
        panel.style.setProperty(`--${toKebab(key)}`, value);
      }
    }

    panel.append(this.buildHeader(), this.buildProgress(), this.buildBody(), this.buildFooter());

    this.root = this.doc.createDocumentFragment();
    this.root.append(backdrop, panel);
    this.backdrop = backdrop;
    this.panel = panel;
    parent.append(this.root);

    this.doc.addEventListener('keydown', this.handleKeydown);
    if (this.initialError) this.setError({ retryable: true, ...this.initialError });
    panel.focus();
    return this;
  }

  destroy() {
    this.doc.removeEventListener('keydown', this.handleKeydown);
    this.backdrop?.removeEventListener('click', this.handleBackdrop);
    this.panel?.remove();
    this.backdrop?.remove();
    this.panel = null;
    this.backdrop = null;
    this.root = null;
  }

  close() {
    if (this.state === 'closed') return;
    this.state = 'closed';
    this.destroy();
    this.onClose?.();
  }

  // ── State transitions ──────────────────────────────────────────────────────

  setProgress(completed, total) {
    if (this.state !== 'loading' || !this.progressFill) return;
    const ratio = total ? completed / total : 0;
    this.progressFill.style.width = `${Math.round(ratio * 100)}%`;
    this.progress.setAttribute('aria-valuenow', String(completed));
    this.meta.textContent = `Fetching ${completed} / ${total} dates…`;
  }

  setData(cells) {
    if (this.state === 'closed') return;
    const normalised = normaliseCells(cells);
    this.stats = summarize(
      [...normalised].map(([key, price]) => {
        const [departure, returnDate] = key.split('|');
        return { departure, returnDate, price };
      }),
    );

    if (!this.stats) {
      this.setError({
        title: 'No prices came back',
        detail:
          'Google accepted the requests but returned no fares. Open the calendar once (scroll until it shows prices), then retry.',
        retryable: true,
      });
      return;
    }

    this.prices = normalised;
    this.sortedPrices = [...normalised.values()].sort((a, b) => a - b);
    this.state = 'ready';
    this.progress.hidden = true;
    this.panel.classList.remove('gfe-loading-grid');
    this.fillCells();
    this.renderSummary();
    this.meta.textContent = `${formatCount(this.stats.count)} fares · ${this.days} × ${this.days}`;
    this.focusFirstCell();
  }

  setError({ title, detail, retryable = true }) {
    if (this.state === 'closed') return;
    this.state = 'error';
    this.progress.hidden = true;

    const banner = this.doc.createElement('div');
    banner.className = 'gfe-error';
    banner.setAttribute('role', 'alert');

    const heading = this.doc.createElement('strong');
    heading.textContent = title;
    const body = this.doc.createElement('span');
    body.textContent = detail;
    banner.append(heading, body);

    const actions = this.doc.createElement('div');
    actions.className = 'gfe-actions';
    if (retryable && this.onRetry) {
      const retry = this.doc.createElement('button');
      retry.className = 'gfe-primary';
      retry.type = 'button';
      retry.textContent = 'Try again';
      retry.addEventListener('click', () => {
        this.close();
        this.onRetry();
      });
      actions.appendChild(retry);
    }
    const dismiss = this.doc.createElement('button');
    dismiss.className = 'gfe-toggle';
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.addEventListener('click', () => this.close());
    actions.appendChild(dismiss);
    banner.appendChild(actions);

    this.table?.remove();
    this.bodyEl?.appendChild(banner);
    this.meta.textContent = '';
    this.primary?.focus?.();
  }

  // ── Construction ───────────────────────────────────────────────────────────

  buildHeader() {
    const header = this.doc.createElement('div');
    header.className = 'gfe-head';

    const titles = this.doc.createElement('div');
    titles.className = 'gfe-titles';
    const title = this.doc.createElement('h2');
    title.className = 'gfe-title';
    title.id = 'gfe-title';
    title.append(this.doc.createTextNode('Price grid'));
    if (this.days > 0) {
      const badge = this.doc.createElement('span');
      badge.className = 'gfe-badge';
      badge.textContent = `${this.days} × ${this.days}`;
      title.appendChild(badge);
    }

    const sub = this.doc.createElement('p');
    sub.className = 'gfe-sub';
    sub.id = 'gfe-sub';
    if (this.days > 0) {
      sub.append(
        this.doc.createTextNode('Departure across, return down · '),
        this.emphasis(`${formatMonthDay(this.departures[0])} – ${formatMonthDay(this.departures.at(-1))}`),
      );
    } else {
      sub.textContent = this.initialError ? 'The grid could not be built' : '';
    }
    titles.append(title, sub);

    const tools = this.doc.createElement('div');
    tools.className = 'gfe-tools';
    tools.append(this.chip('cheap', 'Cheapest'), this.chip('high', 'Most expensive 10%'));

    const heatToggle = this.doc.createElement('button');
    heatToggle.type = 'button';
    heatToggle.className = 'gfe-toggle';
    heatToggle.textContent = 'Heatmap';
    heatToggle.setAttribute('aria-pressed', 'false');
    heatToggle.addEventListener('click', () => {
      this.heatmap = !this.heatmap;
      heatToggle.setAttribute('aria-pressed', String(this.heatmap));
      this.panel.classList.toggle('gfe-heat', this.heatmap);
    });

    const close = this.doc.createElement('button');
    close.type = 'button';
    close.className = 'gfe-close';
    close.setAttribute('aria-label', 'Close price grid');
    close.textContent = '✕';
    close.addEventListener('click', () => this.close());

    tools.append(heatToggle, close);
    header.append(titles, tools);
    this.closeButton = close;
    this.heatToggle = heatToggle;
    return header;
  }

  chip(kind, label) {
    const chip = this.doc.createElement('span');
    chip.className = 'gfe-chip';
    const dot = this.doc.createElement('span');
    dot.className = `gfe-dot ${kind}`;
    chip.append(dot, this.doc.createTextNode(label));
    return chip;
  }

  buildProgress() {
    const progress = this.doc.createElement('div');
    progress.className = 'gfe-progress';
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.setAttribute('aria-valuenow', '0');
    progress.setAttribute('aria-label', 'Loading dates');
    const fill = this.doc.createElement('div');
    fill.className = 'gfe-progress-fill';
    progress.appendChild(fill);
    this.progress = progress;
    this.progressFill = fill;
    return progress;
  }

  buildBody() {
    const body = this.doc.createElement('div');
    body.className = 'gfe-body';
    this.bodyEl = body;
    if (this.days <= 0) return body;

    const table = this.doc.createElement('table');
    table.className = 'gfe-table';

    const caption = this.doc.createElement('caption');
    caption.className = 'gfe-sr';
    caption.textContent =
      `Round-trip fares from ${formatFullDate(this.departures[0])} to ${formatFullDate(this.departures.at(-1))}. ` +
      'Columns are departure dates, rows are return dates. Use arrow keys to move, Enter to select.';
    table.appendChild(caption);

    const thead = this.doc.createElement('thead');
    const headRow = this.doc.createElement('tr');
    const corner = this.doc.createElement('th');
    corner.className = 'gfe-corner';
    corner.scope = 'col';
    corner.textContent = 'Return ↓';
    headRow.appendChild(corner);

    this.departures.forEach((iso, depIndex) => {
      const th = this.doc.createElement('th');
      th.className = 'gfe-axis';
      if (isWeekend(iso)) th.classList.add('gfe-weekend');
      th.scope = 'col';
      th.dataset.depIndex = String(depIndex);
      const weekday = this.doc.createElement('div');
      weekday.className = 'gfe-wd';
      weekday.textContent = formatWeekday(iso);
      const monthDay = this.doc.createElement('div');
      monthDay.className = 'gfe-md';
      monthDay.textContent = formatMonthDay(iso);
      th.append(weekday, monthDay);
      this.columnHeaders[depIndex] = th;
      headRow.appendChild(th);
    });

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = this.doc.createElement('tbody');
    this.returnDates.forEach((iso, retIndex) => {
      const row = this.doc.createElement('tr');
      const th = this.doc.createElement('th');
      th.className = 'gfe-axis';
      if (isWeekend(iso)) th.classList.add('gfe-weekend');
      th.scope = 'row';
      th.dataset.retIndex = String(retIndex);
      const weekday = this.doc.createElement('div');
      weekday.className = 'gfe-wd';
      weekday.textContent = formatWeekday(iso);
      const monthDay = this.doc.createElement('div');
      monthDay.className = 'gfe-md';
      monthDay.textContent = formatMonthDay(iso);
      th.append(weekday, monthDay);
      this.rowHeaders[retIndex] = th;
      row.appendChild(th);

      const rowCells = [];
      this.departures.forEach((depIso, depIndex) => {
        const cell = this.doc.createElement('td');
        cell.className = 'gfe-cell gfe-loading';
        cell.dataset.depIndex = String(depIndex);
        cell.dataset.retIndex = String(retIndex);
        cell.tabIndex = -1;
        if (depIso >= iso) {
          // Returning before (or the same day as) departing is not a trip.
          cell.className = 'gfe-cell gfe-invalid';
          cell.setAttribute('aria-hidden', 'true');
        }
        rowCells[depIndex] = cell;
        row.appendChild(cell);
      });
      this.cells[retIndex] = rowCells;
      tbody.appendChild(row);
    });

    table.appendChild(tbody);

    table.addEventListener('click', this.handleTableClick);
    table.addEventListener('keydown', this.handleTableKey);
    table.addEventListener('mouseover', this.handlePointerOver);
    table.addEventListener('mouseout', this.handlePointerOut);

    this.table = table;
    this.bodyEl = body;
    body.appendChild(table);
    return body;
  }

  buildFooter() {
    const footer = this.doc.createElement('div');
    footer.className = 'gfe-foot';

    const summary = this.doc.createElement('div');
    summary.className = 'gfe-summary';
    summary.textContent = 'Fetching prices…';

    const meta = this.doc.createElement('div');
    meta.className = 'gfe-meta';

    const primary = this.doc.createElement('button');
    primary.type = 'button';
    primary.className = 'gfe-primary';
    primary.textContent = 'Done';
    primary.addEventListener('click', () => this.close());

    footer.append(summary, meta, primary);
    this.summary = summary;
    this.meta = meta;
    this.primary = primary;
    return footer;
  }

  // ── Filling ────────────────────────────────────────────────────────────────

  fillCells() {
    const { stats } = this;
    for (let retIndex = 0; retIndex < this.returnDates.length; retIndex += 1) {
      const returnDate = this.returnDates[retIndex];
      for (let depIndex = 0; depIndex < this.departures.length; depIndex += 1) {
        const departure = this.departures[depIndex];
        const cell = this.cells[retIndex][depIndex];
        if (!cell || cell.classList.contains('gfe-invalid')) continue;

        cell.classList.remove('gfe-loading');
        const price = this.prices.get(keyOf(departure, returnDate));

        if (price === undefined) {
          cell.classList.add('gfe-missing');
          cell.textContent = '—';
          cell.removeAttribute('aria-label');
          continue;
        }

        const tier = classifyPrice(price, stats);
        const level = heatRank(price, this.sortedPrices);
        const bucket = Math.min(6, Math.max(0, Math.floor(level * 7)));
        cell.dataset.heat = String(bucket);
        cell.dataset.price = String(price);
        cell.classList.toggle('gfe-cheapest', tier === 'cheapest');
        cell.classList.toggle('gfe-high', tier === 'high');
        cell.textContent = '';

        if (tier === 'cheapest') {
          const spark = this.doc.createElement('span');
          spark.className = 'gfe-spark';
          spark.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true"><path d="${SPARKLE_PATH}"></path></svg>`;
          cell.appendChild(spark);
        }

        const label = this.doc.createElement('span');
        label.textContent = this.formatter.format(price);
        cell.appendChild(label);
        cell.setAttribute(
          'aria-label',
          `${formatFullDate(departure)} to ${formatFullDate(returnDate)}, ${this.formatter.format(price)}`,
        );
        cell.title = `${formatFullDate(departure)} → ${formatFullDate(returnDate)} · ${this.formatter.format(price)}`;
        cell.classList.add('gfe-clickable');

        if (
          this.selection &&
          this.selection.departure === departure &&
          this.selection.returnDate === returnDate
        ) {
          cell.classList.add('gfe-selected');
          cell.setAttribute('aria-current', 'true');
          this.active = { depIndex, retIndex };
        }
      }
    }
  }

  renderSummary() {
    const cheapest = cheapestCells(
      [...this.prices].map(([key, price]) => {
        const [departure, returnDate] = key.split('|');
        return { departure, returnDate, price };
      }),
      this.stats,
    )[0];

    const parts = [];
    if (cheapest) {
      const nights = tripLength(cheapest.departure, cheapest.returnDate);
      parts.push('Cheapest ');
      const best = this.doc.createElement('b');
      best.className = 'gfe-best';
      best.textContent = this.formatter.format(cheapest.price);
      parts.push(best);
      parts.push(
        ` · ${formatFullDate(cheapest.departure)} → ${formatFullDate(cheapest.returnDate)}` +
          ` · ${nights} ${nights === 1 ? 'night' : 'nights'}`,
      );
      const saving = this.stats.average - cheapest.price;
      if (saving > 0 && this.stats.average > 0) {
        parts.push(` · ${formatPercent(saving / this.stats.average)} below average`);
      }
    }

    this.summary.textContent = '';
    for (const part of parts) {
      this.summary.append(typeof part === 'string' ? this.doc.createTextNode(part) : part);
    }
  }

  // ── Interaction ────────────────────────────────────────────────────────────

  handleBackdrop(event) {
    if (event.target === this.backdrop) this.close();
  }

  handleKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key !== 'Tab' || !this.panel) return;

    const focusable = this.focusables();
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    const active = this.doc.activeElement;

    if (event.shiftKey && (active === first || !this.panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  focusables() {
    return [...this.panel.querySelectorAll(FOCUSABLE)].filter(
      (element) =>
        !element.hasAttribute('disabled') &&
        !element.hidden &&
        element.tabIndex >= 0 &&
        element.getAttribute('aria-hidden') !== 'true',
    );
  }

  cellAt(depIndex, retIndex) {
    return this.cells[retIndex]?.[depIndex] || null;
  }

  isSelectable(cell) {
    return (
      Boolean(cell) && !cell.classList.contains('gfe-invalid') && !cell.classList.contains('gfe-missing')
    );
  }

  focusFirstCell() {
    const start = this.active;
    const cell = this.cellAt(start.depIndex, start.retIndex);
    if (cell && this.isSelectable(cell)) {
      this.setActive(start.depIndex, start.retIndex);
      return;
    }
    for (let retIndex = 0; retIndex < this.cells.length; retIndex += 1) {
      for (let depIndex = 0; depIndex < this.cells[retIndex].length; depIndex += 1) {
        if (this.isSelectable(this.cells[retIndex][depIndex])) {
          this.setActive(depIndex, retIndex);
          return;
        }
      }
    }
  }

  setActive(depIndex, retIndex) {
    const previous = this.cellAt(this.active.depIndex, this.active.retIndex);
    if (previous) previous.tabIndex = -1;
    this.active = { depIndex, retIndex };
    const next = this.cellAt(depIndex, retIndex);
    if (next) next.tabIndex = 0;
  }

  handleTableKey(event) {
    const cell = event.target.closest?.('.gfe-cell');
    if (!cell) return;
    const depIndex = Number(cell.dataset.depIndex);
    const retIndex = Number(cell.dataset.retIndex);
    if (Number.isNaN(depIndex) || Number.isNaN(retIndex)) return;

    const moves = {
      ArrowRight: [1, 0],
      ArrowLeft: [-1, 0],
      ArrowDown: [0, 1],
      ArrowUp: [0, -1],
    };

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.select(depIndex, retIndex);
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      this.moveToEdge(retIndex, event.key === 'Home' ? 1 : -1);
      return;
    }

    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    this.moveTo(depIndex, retIndex, move[0], move[1]);
  }

  /**
   * Step in a direction until a priced cell is found, so arrow keys never land
   * on the empty triangle below the diagonal.
   */
  moveTo(depIndex, retIndex, deltaDep, deltaRet) {
    let dep = depIndex + deltaDep;
    let ret = retIndex + deltaRet;
    while (dep >= 0 && dep < this.departures.length && ret >= 0 && ret < this.returnDates.length) {
      const cell = this.cellAt(dep, ret);
      if (cell && this.isSelectable(cell)) {
        this.setActive(dep, ret);
        cell.focus();
        return;
      }
      dep += deltaDep;
      ret += deltaRet;
    }
  }

  /** Home/End: first or last priced cell in the current row. */
  moveToEdge(retIndex, direction) {
    const start = direction > 0 ? 0 : this.departures.length - 1;
    const boundary = direction > 0 ? this.departures.length : -1;
    for (let dep = start; dep !== boundary; dep += direction) {
      const cell = this.cellAt(dep, retIndex);
      if (cell && this.isSelectable(cell)) {
        this.setActive(dep, retIndex);
        cell.focus();
        return;
      }
    }
  }

  select(depIndex, retIndex) {
    const cell = this.cellAt(depIndex, retIndex);
    if (!this.isSelectable(cell)) return;
    const departure = this.departures[depIndex];
    const returnDate = this.returnDates[retIndex];
    this.onSelect?.(departure, returnDate);
    this.close();
  }

  handleTableClick(event) {
    const cell = event.target.closest?.('.gfe-cell');
    if (!cell || !this.table.contains(cell)) return;
    this.select(Number(cell.dataset.depIndex), Number(cell.dataset.retIndex));
  }

  handlePointerOver(event) {
    const cell = event.target.closest?.('.gfe-cell');
    if (!cell || cell.classList.contains('gfe-invalid')) return;
    const depIndex = Number(cell.dataset.depIndex);
    const retIndex = Number(cell.dataset.retIndex);
    if (Number.isNaN(depIndex) || Number.isNaN(retIndex)) return;
    this.highlight(depIndex, retIndex);
  }

  handlePointerOut(event) {
    if (event.relatedTarget && this.table.contains(event.relatedTarget)) return;
    this.clearHighlight();
  }

  /**
   * Crosshair on the hovered column + row, using cached references (no queries).
   * Only the elements actually touched are recorded, so clearing costs O(60)
   * rather than walking all 900 cells on every pointer move.
   */
  highlight(depIndex, retIndex) {
    this.clearHighlight();

    const touched = [];
    const paint = (element, className) => {
      if (!element) return;
      element.classList.add(className);
      touched.push([element, className]);
    };

    paint(this.columnHeaders[depIndex], 'gfe-col-hl');
    paint(this.rowHeaders[retIndex], 'gfe-row-hl');
    for (const row of this.cells) paint(row[depIndex], 'gfe-col-hl');
    for (const cell of this.cells[retIndex] || []) paint(cell, 'gfe-row-hl');
    paint(this.cellAt(depIndex, retIndex), 'gfe-crosshair');

    this.highlighted = touched;
  }

  clearHighlight() {
    for (const [element, className] of this.highlighted || []) {
      element.classList.remove(className);
    }
    this.highlighted = [];
  }

  emphasis(text) {
    const element = this.doc.createElement('b');
    element.textContent = text;
    return element;
  }
}
