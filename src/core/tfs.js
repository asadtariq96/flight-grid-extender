// The `tfs` URL parameter, which is a base64url-encoded protobuf holding the
// search dates. Native grid cells rewrite it in place and navigate; so do we.
//
// Dates are stored as fixed 10-character strings framed by protobuf
// field-2/length-10 bytes (`\x12\x0a`), which is why they can be swapped without
// re-encoding the length prefixes around them.

const DATE_PATTERN = /\d{4}-\d{2}-\d{2}/g;

export function b64urlToBin(value) {
  let normalised = String(value).replace(/-/g, '+').replace(/_/g, '/');
  while (normalised.length % 4) normalised += '=';
  return atob(normalised);
}

export function binToB64url(binary) {
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Replace the departure/return dates inside a `tfs` value.
 * @returns {string|null} null when the blob has no dates to replace.
 */
export function rewriteTfs(tfs, departure, returnDate) {
  if (!tfs) return null;
  let binary;
  try {
    binary = b64urlToBin(tfs);
  } catch {
    return null;
  }

  const framed = /\x12\x0a(\d{4}-\d{2}-\d{2})/g;
  const replacements = [departure, returnDate];
  let count = 0;
  let output;

  if ((binary.match(framed) || []).length >= 2) {
    output = binary.replace(framed, (match) => {
      const next = replacements[count];
      count += 1;
      return next ? `\x12\x0a${next}` : match;
    });
  } else {
    output = binary.replace(DATE_PATTERN, (match) => {
      const next = replacements[count];
      count += 1;
      return next || match;
    });
  }

  if (!count) return null;
  try {
    return binToB64url(output);
  } catch {
    return null;
  }
}

/** Dates currently selected in a Flights URL, if any. */
export function selectionFromHref(href) {
  try {
    const tfs = new URL(href).searchParams.get('tfs');
    if (!tfs) return null;
    const matches = b64urlToBin(tfs).match(DATE_PATTERN);
    if (!matches || matches.length < 2) return null;
    return { departure: matches[0], returnDate: matches[1] };
  } catch {
    return null;
  }
}

/** Build the URL to navigate to for a chosen date pair, or null. */
export function buildUrlForDates(href, departure, returnDate) {
  try {
    const url = new URL(href);
    const tfs = url.searchParams.get('tfs');
    const next = rewriteTfs(tfs, departure, returnDate);
    if (!next) return null;
    url.searchParams.set('tfs', next);
    return url.href;
  } catch {
    return null;
  }
}
