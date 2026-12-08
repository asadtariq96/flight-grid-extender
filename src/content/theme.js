// Theme detection and tokens.
//
// The overlay has to look native in both of Google's themes, so instead of
// hardcoding one palette we sample the page's own surfaces and pick the matching
// token set. Pure colour math lives here so it can be unit tested.

const RGB = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/;

/** Parse `rgb()` / `rgba()` into `{r, g, b, a}` or null. */
export function parseRgb(value) {
  const match = RGB.exec(String(value || ''));
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

/** WCAG relative luminance, 0 (black) .. 1 (white). */
export function relativeLuminance({ r, g, b }) {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** `"rgb(32, 33, 36)"` -> `"dark"`. Anything transparent or unparseable -> null. */
export function themeFromColor(value) {
  const rgb = parseRgb(value);
  if (!rgb) return null;
  if (rgb.a < 0.5) return null; // a transparent surface tells us nothing
  return relativeLuminance(rgb) < 0.35 ? 'dark' : 'light';
}

export const THEMES = {
  light: {
    panel: '#ffffff',
    elevated: '#ffffff',
    border: '#dadce0',
    text: '#202124',
    dim: '#5f6368',
    faint: '#80868b',
    line: '#e8eaed',
    header: '#f8f9fa',
    headerText: '#3c4043',
    hover: '#f1f3f4',
    band: '#e8f0fe',
    cheapest: '#137333',
    cheapestBg: '#e6f4ea',
    high: '#c5221f',
    highBg: '#fce8e6',
    highBorder: '#f6aea9',
    accent: '#1a73e8',
    onAccent: '#ffffff',
    selected: '#1a73e8',
    shadow: '0 1px 3px rgba(60,64,67,.30), 0 8px 28px rgba(60,64,67,.22)',
    overlay: 'rgba(32,33,36,.55)',
    skeleton: '#eef0f2',
    heat: ['#dff0e3', '#eaf5ea', '#f4f7ef', '#fafaf4', '#fdf1ec', '#fbe2da', '#f8d3c8'],
  },
  dark: {
    panel: '#202124',
    elevated: '#292a2d',
    border: '#3c4043',
    text: '#e8eaed',
    dim: '#9aa0a6',
    faint: '#80868b',
    line: '#3c4043',
    header: '#28292c',
    headerText: '#bdc1c6',
    hover: '#303134',
    band: '#1f2733',
    cheapest: '#81c995',
    cheapestBg: 'rgba(129,201,149,.16)',
    high: '#f28b82',
    highBg: 'rgba(242,139,130,.12)',
    highBorder: 'rgba(242,139,130,.35)',
    accent: '#8ab4f8',
    onAccent: '#202124',
    selected: '#8ab4f8',
    shadow: '0 1px 3px rgba(0,0,0,.6), 0 8px 28px rgba(0,0,0,.5)',
    overlay: 'rgba(0,0,0,.62)',
    skeleton: '#2c2d30',
    heat: [
      'rgba(129,201,149,.22)',
      'rgba(129,201,149,.14)',
      'rgba(129,201,149,.07)',
      'rgba(255,255,255,.02)',
      'rgba(242,139,130,.10)',
      'rgba(242,139,130,.17)',
      'rgba(242,139,130,.25)',
    ],
  },
};

/**
 * Pick a theme by sampling the page, falling back to the OS preference.
 * @param {Document} doc
 * @param {Window} win
 */
export function detectTheme(doc, win = doc.defaultView) {
  const candidates = [doc.querySelector('[aria-label="Price insights"]'), doc.body, doc.documentElement];
  for (const element of candidates) {
    if (!element || !win?.getComputedStyle) continue;
    const theme = themeFromColor(win.getComputedStyle(element).backgroundColor);
    if (theme) return theme;
  }
  const prefersDark = win?.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
  return prefersDark ? 'dark' : 'light';
}
