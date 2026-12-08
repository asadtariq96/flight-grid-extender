// Visual harness: mounts the real Overlay against generated fares.
//
// Used for design review and for the screenshots in the README; the extension
// itself never loads this file.

import { Overlay } from '../src/content/overlay.js';
import { addDays } from '../src/core/dates.js';

const DAYS = 30;
const DEPARTURE_START = '2026-03-01';

/** Plausible-looking fares: weekday cheaper, weekends pricier, a couple of dips. */
function mockCells() {
  const cells = [];
  for (let ret = 0; ret < DAYS; ret += 1) {
    const returnDate = addDays(DEPARTURE_START, ret);
    for (let dep = 0; dep < ret; dep += 1) {
      const departure = addDays(DEPARTURE_START, dep);
      const weekday = new Date(`${departure}T00:00:00Z`).getUTCDay();
      const weekendLoad = weekday === 5 || weekday === 6 || weekday === 0 ? 85 : 0;
      const nights = ret - dep;
      const stayPenalty = nights < 3 ? 60 : nights > 14 ? 40 : 0;
      const noise = ((dep * 37 + ret * 53) % 120) - 60;
      const sweetSpot = dep >= 9 && dep <= 13 && nights >= 5 && nights <= 8 ? -140 : 0;
      cells.push({
        departure,
        returnDate,
        price: Math.max(149, Math.round(420 + weekendLoad + stayPenalty + noise + sweetSpot)),
      });
    }
  }
  return cells;
}

const params = new URLSearchParams(location.search);
let overlay = null;
let theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.body.classList.toggle('dark', theme === 'dark');

function open() {
  overlay?.close();
  overlay = new Overlay({
    departureStart: DEPARTURE_START,
    returnStart: DEPARTURE_START,
    days: DAYS,
    currency: 'EUR',
    theme,
    selection: { departure: addDays(DEPARTURE_START, 10), returnDate: addDays(DEPARTURE_START, 17) },
    onClose: () => {
      overlay = null;
    },
  }).mount();

  overlay.setData(mockCells());
}

document.getElementById('open').addEventListener('click', open);
document.getElementById('theme').addEventListener('click', () => {
  theme = theme === 'light' ? 'dark' : 'light';
  document.body.classList.toggle('dark', theme === 'dark');
  open();
});

// Auto-mount so headless screenshots need no interaction.
// Exposed for the benchmark harness only.
window.__gfe = {
  open,
  close: () => overlay?.close(),
  cellCount: () => document.querySelectorAll('#gfe-panel td').length,
};

if (params.has('auto')) open();
