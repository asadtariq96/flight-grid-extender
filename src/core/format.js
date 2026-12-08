// Price formatting.
//
// The v1.1 build shipped a six-entry symbol table, so anything outside
// EUR/USD/GBP/JPY/PKR/INR rendered as "SEK 1,240". Intl knows every ISO code
// and every locale's digit grouping, so use it and keep the table only as a
// last-resort fallback for engines without a currency database.

const FALLBACK_SYMBOLS = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  JPY: '¥',
  PKR: '₨',
  INR: '₹',
  SEK: 'kr',
  NOK: 'kr',
  DKK: 'kr',
  PLN: 'zł',
  CZK: 'Kč',
  CHF: 'CHF',
};

const ISO_CURRENCY = /^[A-Z]{3}$/;

/**
 * Build a price formatter for one currency.
 * Never throws: an unusable currency degrades to plain grouped digits.
 */
export function makePriceFormatter(currency, locale) {
  const code =
    typeof currency === 'string' && ISO_CURRENCY.test(currency.trim().toUpperCase())
      ? currency.trim().toUpperCase()
      : null;

  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

  if (!code) {
    return {
      currency: null,
      symbol: '',
      format: (value) => plain.format(value),
      formatPlain: (value) => plain.format(value),
    };
  }

  for (const currencyDisplay of ['narrowSymbol', 'symbol']) {
    try {
      const nf = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: code,
        currencyDisplay,
        maximumFractionDigits: 0,
        minimumFractionDigits: 0,
      });
      const parts = nf.formatToParts(1234);
      const symbolPart = parts.find((p) => p.type === 'currency');
      return {
        currency: code,
        symbol: symbolPart ? symbolPart.value : code,
        format: (value) => nf.format(value),
        formatPlain: (value) => plain.format(value),
      };
    } catch {
      // Unknown currency code for this engine — try the next display mode.
    }
  }

  return {
    currency: code,
    symbol: FALLBACK_SYMBOLS[code] || `${code} `,
    format: (value) => `${FALLBACK_SYMBOLS[code] || `${code} `}${plain.format(value)}`,
    formatPlain: (value) => plain.format(value),
  };
}

/** Grouped integer, for counts and averages. */
export function formatCount(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
}

/** "12%" — used for the relative-savings line. */
export function formatPercent(fraction) {
  if (!Number.isFinite(fraction)) return '';
  return new Intl.NumberFormat(undefined, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(fraction);
}
