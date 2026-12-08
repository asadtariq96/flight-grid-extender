import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOfWeek,
  diffDays,
  formatFullDate,
  formatMonthDay,
  formatWeekday,
  isISODate,
  isWeekend,
  isValidTrip,
  isoRange,
  parseISO,
  toISO,
  tripLength,
} from '../../src/core/dates.js';

describe('isISODate', () => {
  it('accepts real calendar dates', () => {
    expect(isISODate('2026-03-14')).toBe(true);
    expect(isISODate('2024-02-29')).toBe(true); // leap day
    expect(isISODate('2026-12-31')).toBe(true);
  });

  it('rejects impossible or malformed dates', () => {
    for (const bad of [
      '2026-02-31',
      '2026-13-01',
      '2026-00-10',
      '2026-1-1',
      '',
      '2026-03-14T00:00:00Z',
      null,
      42,
      undefined,
    ]) {
      expect(isISODate(bad), String(bad)).toBe(false);
    }
  });
});

describe('parseISO / toISO', () => {
  it('round-trips', () => {
    expect(toISO(parseISO('2026-03-14'))).toBe('2026-03-14');
  });

  it('parses as UTC midnight, not local midnight', () => {
    const date = parseISO('2026-03-14');
    expect(date.getUTCHours()).toBe(0);
    expect(date.getUTCDate()).toBe(14);
  });

  it('throws on invalid input', () => {
    expect(() => parseISO('not-a-date')).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('handles leap days', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
  });

  it('is stable across a DST transition', () => {
    // 2026-03-29 is the EU spring-forward; naive local math would drift.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
  });

  it('supports zero and large offsets', () => {
    expect(addDays('2026-06-01', 0)).toBe('2026-06-01');
    expect(addDays('2026-06-01', 365)).toBe('2027-06-01');
  });
});

describe('dayOfWeek / isWeekend', () => {
  it('knows a Saturday', () => {
    expect(dayOfWeek('2026-03-14')).toBe(6);
    expect(isWeekend('2026-03-14')).toBe(true);
    expect(isWeekend('2026-03-15')).toBe(true); // Sunday
    expect(isWeekend('2026-03-16')).toBe(false); // Monday
  });
});

describe('isoRange', () => {
  it('produces n consecutive dates', () => {
    const range = isoRange('2026-03-01', 3);
    expect(range).toEqual(['2026-03-01', '2026-03-02', '2026-03-03']);
  });

  it('handles zero', () => {
    expect(isoRange('2026-03-01', 0)).toEqual([]);
  });
});

describe('isValidTrip', () => {
  it('requires the return to follow the departure', () => {
    expect(isValidTrip('2026-03-01', '2026-03-08')).toBe(true);
    expect(isValidTrip('2026-03-08', '2026-03-08')).toBe(false);
    expect(isValidTrip('2026-03-08', '2026-03-01')).toBe(false);
  });

  it('rejects malformed input', () => {
    expect(isValidTrip('2026-03-01', 'nope')).toBe(false);
  });
});

describe('formatting', () => {
  it('formats compact and long dates', () => {
    expect(formatMonthDay('2026-03-05')).toBe('Mar 5');
    expect(formatWeekday('2026-03-05')).toBe('Thu');
    expect(formatFullDate('2026-03-05')).toBe('Thu Mar 5');
  });

  it('counts nights', () => {
    expect(tripLength('2026-03-01', '2026-03-08')).toBe(7);
  });
});
