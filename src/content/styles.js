// Stylesheet for the overlay, injected once per page.
//
// Everything is scoped under `#gfe-panel` / `#gfe-backdrop` and inherits theme
// tokens as custom properties, so the same CSS serves light and dark.

export const STYLE_ID = 'gfe-style';

export const CSS = `
#gfe-backdrop {
  position: fixed; inset: 0; z-index: 2147483646;
  animation: gfe-fade .16s ease both;
}

#gfe-panel {
  position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
  z-index: 2147483647;
  display: flex; flex-direction: column;
  width: max-content; max-width: min(96vw, 1400px); max-height: 90vh;
  padding: 0;
  background: var(--panel); color: var(--text);
  border: 1px solid var(--border); border-radius: 14px;
  box-shadow: var(--shadow);
  font-family: 'Google Sans', Roboto, 'Helvetica Neue', Arial, sans-serif;
  font-size: 14px; line-height: 1.4;
  animation: gfe-rise .18s cubic-bezier(.2, .8, .3, 1) both;
  overflow: hidden;
}
#gfe-panel * { box-sizing: border-box; }
#gfe-panel .gfe-sr {
  position: absolute; width: 1px; height: 1px; margin: -1px;
  padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}

@keyframes gfe-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes gfe-rise {
  from { opacity: 0; transform: translate(-50%, -48%) scale(.985) }
  to   { opacity: 1; transform: translate(-50%, -50%) scale(1) }
}
@media (prefers-reduced-motion: reduce) {
  #gfe-panel, #gfe-backdrop, #gfe-progress-fill { animation: none !important; transition: none !important; }
}

/* ── Header ─────────────────────────────────────────────────────────────── */
#gfe-panel .gfe-head {
  display: flex; align-items: flex-start; gap: 20px;
  padding: 18px 20px 14px; border-bottom: 1px solid var(--line);
  background: var(--elevated);
}
#gfe-panel .gfe-titles { flex: 1 1 auto; min-width: 0; }
#gfe-panel .gfe-title {
  margin: 0; font-size: 17px; font-weight: 500; letter-spacing: -.01em;
  color: var(--text); display: flex; align-items: baseline; gap: 10px;
}
#gfe-panel .gfe-badge {
  font-size: 11px; font-weight: 500; letter-spacing: .04em; text-transform: uppercase;
  color: var(--dim); border: 1px solid var(--border); border-radius: 999px; padding: 2px 8px;
}
#gfe-panel .gfe-sub { margin: 4px 0 0; font-size: 12.5px; color: var(--dim); }
#gfe-panel .gfe-sub b { color: var(--text); font-weight: 500; }

#gfe-panel .gfe-tools { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
#gfe-panel .gfe-chip {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 12px; color: var(--dim); white-space: nowrap;
}
#gfe-panel .gfe-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
#gfe-panel .gfe-dot.cheap { background: var(--cheapest); }
#gfe-panel .gfe-dot.high { background: var(--high); }

#gfe-panel .gfe-toggle,
#gfe-panel .gfe-close {
  font: inherit; font-size: 12.5px; cursor: pointer;
  border: 1px solid var(--border); background: transparent; color: var(--dim);
  border-radius: 999px; padding: 5px 11px; transition: background .12s, color .12s;
}
#gfe-panel .gfe-toggle:hover,
#gfe-panel .gfe-close:hover { background: var(--hover); color: var(--text); }
#gfe-panel .gfe-toggle[aria-pressed='true'] {
  background: var(--band); color: var(--accent); border-color: var(--accent);
}
#gfe-panel .gfe-close { padding: 5px 9px; font-size: 14px; line-height: 1; }
#gfe-panel :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* ── Progress ───────────────────────────────────────────────────────────── */
#gfe-panel .gfe-progress {
  height: 3px; background: var(--line); overflow: hidden; flex: 0 0 auto;
}
#gfe-panel .gfe-progress-fill {
  height: 100%; width: 0%; background: var(--accent);
  transition: width .25s ease;
}
#gfe-panel .gfe-progress[hidden] { display: none; }

/* ── Table ──────────────────────────────────────────────────────────────── */
#gfe-panel .gfe-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 0 0 0; }
#gfe-panel .gfe-body::-webkit-scrollbar { width: 12px; height: 12px; }
#gfe-panel .gfe-body::-webkit-scrollbar-thumb {
  background: var(--border); border-radius: 8px; border: 3px solid var(--panel);
}

#gfe-panel table.gfe-table {
  border-collapse: separate; border-spacing: 0;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
#gfe-panel .gfe-table caption { caption-side: top; }

#gfe-panel .gfe-table th,
#gfe-panel .gfe-table td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
#gfe-panel .gfe-table thead th { border-top: 1px solid var(--line); }
#gfe-panel .gfe-table tr > :first-child { border-left: 1px solid var(--line); }

#gfe-panel .gfe-axis {
  position: sticky; z-index: 2; background: var(--header);
  color: var(--headerText); font-weight: 400; text-align: center;
  font-size: 12px; padding: 7px 10px; line-height: 1.25;
}
#gfe-panel thead .gfe-axis { top: 0; }
#gfe-panel tbody .gfe-axis { left: 0; z-index: 1; min-width: 84px; }
#gfe-panel .gfe-axis .gfe-wd { color: var(--faint); font-size: 11px; }
#gfe-panel .gfe-axis .gfe-md { color: var(--text); font-weight: 500; font-size: 12.5px; }
#gfe-panel .gfe-axis.gfe-weekend .gfe-md { color: var(--faint); }

#gfe-panel thead th.gfe-corner {
  position: sticky; top: 0; left: 0; z-index: 3;
  background: var(--header); color: var(--faint);
  font-size: 10.5px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase;
  text-align: left; padding: 7px 10px; min-width: 84px;
}

#gfe-panel .gfe-cell {
  padding: 9px 12px; text-align: center; background: var(--panel);
  color: var(--text); font-size: 13px; cursor: pointer;
  transition: background .1s ease;
}
#gfe-panel .gfe-cell.gfe-row-hl { background: var(--hover); }
#gfe-panel .gfe-cell.gfe-col-hl { background: var(--hover); }
#gfe-panel .gfe-cell.gfe-crosshair { box-shadow: inset 0 0 0 1px var(--border); }
#gfe-panel .gfe-cell:hover { background: var(--band); }

#gfe-panel .gfe-cell.gfe-cheapest { background: var(--cheapest-bg); color: var(--cheapest); font-weight: 500; }
#gfe-panel .gfe-cell.gfe-high { color: var(--high); }
#gfe-panel .gfe-cell.gfe-selected {
  background: var(--selected) !important; color: var(--on-accent) !important;
  font-weight: 500; box-shadow: inset 0 0 0 2px var(--selected);
}
#gfe-panel .gfe-cell.gfe-selected .gfe-spark { fill: var(--on-accent); }

#gfe-panel .gfe-cell.gfe-missing {
  color: var(--faint); cursor: default; font-size: 12px;
}
/* Below the diagonal there is no trip to price. Let the panel show through so the
   grid reads as a clean triangle instead of a hatched block. */
#gfe-panel .gfe-cell.gfe-invalid {
  background: transparent; border-color: transparent; color: transparent;
  cursor: default; box-shadow: none;
}

#gfe-panel .gfe-spark { vertical-align: -1px; margin-right: 3px; fill: currentColor; }

/* Heatmap: bucket classes are applied per cell, colours come from the theme. */
#gfe-panel.gfe-heat .gfe-cell[data-heat='0'] { background: var(--heat-0); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='1'] { background: var(--heat-1); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='2'] { background: var(--heat-2); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='3'] { background: var(--heat-3); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='4'] { background: var(--heat-4); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='5'] { background: var(--heat-5); }
#gfe-panel.gfe-heat .gfe-cell[data-heat='6'] { background: var(--heat-6); }
#gfe-panel.gfe-heat .gfe-cell.gfe-cheapest { background: var(--cheapest-bg); }
#gfe-panel.gfe-heat .gfe-cell.gfe-high { color: var(--text); }

/* Skeleton shimmer while the RPC fan-out is in flight. */
#gfe-panel .gfe-cell.gfe-loading {
  background: linear-gradient(90deg, var(--skeleton) 25%, var(--line) 37%, var(--skeleton) 63%);
  background-size: 400% 100%;
  animation: gfe-shimmer 1.4s ease infinite;
  color: transparent; cursor: progress;
}
@keyframes gfe-shimmer { from { background-position: 100% 0 } to { background-position: 0 0 } }

/* ── Footer ─────────────────────────────────────────────────────────────── */
#gfe-panel .gfe-foot {
  display: flex; align-items: center; gap: 16px;
  padding: 12px 20px; border-top: 1px solid var(--line);
  background: var(--elevated); flex: 0 0 auto; font-size: 12.5px; color: var(--dim);
}
#gfe-panel .gfe-summary { flex: 1 1 auto; min-width: 0; }
#gfe-panel .gfe-summary b { color: var(--text); font-weight: 500; }
#gfe-panel .gfe-summary .gfe-best { color: var(--cheapest); font-weight: 500; }
#gfe-panel .gfe-meta { flex: 0 0 auto; color: var(--faint); font-size: 12px; }
#gfe-panel .gfe-primary {
  font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
  border: none; border-radius: 8px; padding: 8px 16px;
  background: var(--accent); color: var(--on-accent);
}
#gfe-panel .gfe-primary:hover { filter: brightness(1.06); }

/* ── Error ──────────────────────────────────────────────────────────────── */
#gfe-panel .gfe-error {
  margin: 16px 20px; padding: 14px 16px; border-radius: 10px;
  background: var(--high-bg); border: 1px solid var(--high-border); color: var(--text);
  font-size: 13px; line-height: 1.5;
}
#gfe-panel .gfe-error strong { display: block; margin-bottom: 4px; color: var(--high); }
#gfe-panel .gfe-error .gfe-actions { margin-top: 10px; display: flex; gap: 8px; }

@media (max-width: 720px) {
  #gfe-panel { max-width: 98vw; max-height: 94vh; border-radius: 10px; }
  #gfe-panel .gfe-cell { padding: 7px 9px; font-size: 12px; }
  #gfe-panel .gfe-head { padding: 14px 14px 12px; }
  #gfe-panel .gfe-foot { padding: 10px 14px; }
}
`;

export function injectStyles(doc = document) {
  const existing = doc.getElementById(STYLE_ID);
  if (existing) return existing;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (doc.head || doc.documentElement).appendChild(style);
  return style;
}
