import { describe, expect, it } from 'vitest';
import { formatCount, formatPercent, makePriceFormatter } from '../../src/core/format.js';

describe('makePriceFormatter', () => {
  it('formats EUR with a narrow symbol', () => {
    const formatter = makePriceFormatter('EUR', 'en-GB');
    expect(formatter.format(412)).toBe('€412');
    expect(formatter.currency).toBe('EUR');
  });

  it('formats USD and GBP', () => {
    expect(makePriceFormatter('USD', 'en-US').format(1299)).toBe('$1,299');
    expect(makePriceFormatter('GBP', 'en-GB').format(870)).toBe('£870');
  });

  it('supports currencies the old symbol table did not know', () => {
    const formatter = makePriceFormatter('SEK', 'sv-SE');
    expect(formatter.format(1240)).toContain('1');
    expect(formatter.symbol.length).toBeGreaterThan(0);
    expect(formatter.format(1240)).not.toContain('SEK 1');
  });

  it('groups thousands according to the locale', () => {
    expect(makePriceFormatter('EUR', 'en-GB').format(12345)).toBe('€12,345');
    expect(makePriceFormatter('EUR', 'de-DE').format(12345).replace(/\s/g, ' ')).toBe('12.345 €');
  });

  it('normalises lowercase and padded codes', () => {
    expect(makePriceFormatter('eur').currency).toBe('EUR');
    expect(makePriceFormatter(' usd ').currency).toBe('USD');
  });

  it('degrades to plain digits for unknown or missing currencies', () => {
    const unknown = makePriceFormatter('ZZZ', 'en-GB');
    expect(unknown.format(420)).toContain('420');
    expect(unknown.currency).toBe('ZZZ');

    const none = makePriceFormatter(null, 'en-GB');
    expect(none.currency).toBeNull();
    expect(none.format(4200)).toBe('4,200');
  });

  it('rounds away cents', () => {
    expect(makePriceFormatter('EUR', 'en-GB').format(412.75)).toBe('€413');
  });
});

describe('formatPercent', () => {
  it('renders whole percents', () => {
    expect(formatPercent(0.126)).toBe('13%');
    expect(formatPercent(0)).toBe('0%');
  });

  it('returns empty string for non-finite input', () => {
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe('');
    expect(formatPercent(Number.NaN)).toBe('');
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(912)).toBe('912');
    expect(formatCount(12345)).toBe('12,345');
  });
});
