// Calendar-date helpers.
//
// Every date in this extension is a plain `YYYY-MM-DD` string keyed to UTC, never
// a local `Date`, because a grid cell must mean the same calendar day for a user
// in Helsinki and a user in Karachi.

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const MS_PER_DAY = 86_400_000;

/** True for a well-formed, real `YYYY-MM-DD` (rejects 2026-02-31). */
export function isISODate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** `YYYY-MM-DD` -> Date at UTC midnight. Throws on malformed input. */
export function parseISO(iso) {
  if (!isISODate(iso)) throw new RangeError(`Invalid ISO date: ${iso}`);
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Date -> `YYYY-MM-DD`. */
export function toISO(date) {
  return date.toISOString().slice(0, 10);
}

/** Shift an ISO date by `days` (negative shifts backwards). DST-proof. */
export function addDays(iso, days) {
  const date = parseISO(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toISO(date);
}

/** Whole days between two ISO dates (`b - a`). */
export function diffDays(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / MS_PER_DAY);
}

/** Day of week, 0 = Sunday. */
export function dayOfWeek(iso) {
  return parseISO(iso).getUTCDay();
}

export function isWeekend(iso) {
  const day = dayOfWeek(iso);
  return day === 0 || day === 6;
}

/** `n` consecutive ISO dates starting at `start`. */
export function isoRange(start, n) {
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) out[i] = addDays(start, i);
  return out;
}

/** A round trip must return strictly after it departs. */
export function isValidTrip(departure, returnDate) {
  return isISODate(departure) && isISODate(returnDate) && returnDate > departure;
}

/** "Mar 14" */
export function formatMonthDay(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}`;
}

/** "Sat" */
export function formatWeekday(iso) {
  return WEEKDAYS_SHORT[dayOfWeek(iso)];
}

/** "Sat Mar 14" */
export function formatFullDate(iso) {
  return `${formatWeekday(iso)} ${formatMonthDay(iso)}`;
}

/** Night count for a round trip, e.g. 7. */
export function tripLength(departure, returnDate) {
  return diffDays(departure, returnDate);
}
