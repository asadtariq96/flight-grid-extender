import { describe, expect, it } from 'vitest';
import {
  b64urlToBin,
  binToB64url,
  buildUrlForDates,
  rewriteTfs,
  selectionFromHref,
} from '../../src/core/tfs.js';

/** Field 2, length 10, framed exactly as Google writes the dates. */
const framed = (first, second, extra = '\x08\x01') =>
  binToB64url(`${extra}\x12\x0a${first}\x12\x0a${second}\x18\x02`);

describe('base64url codec', () => {
  it('round-trips binary data', () => {
    const input = '\x00\x01\x12\x0a2026-03-14';
    expect(b64urlToBin(binToB64url(input))).toBe(input);
  });

  it('accepts unpadded url-safe input', () => {
    expect(b64urlToBin(binToB64url('hello'))).toBe('hello');
  });
});

describe('rewriteTfs', () => {
  it('replaces both framed dates', () => {
    const tfs = framed('2026-03-14', '2026-03-21');
    const next = rewriteTfs(tfs, '2026-04-01', '2026-04-10');
    expect(b64urlToBin(next)).toContain('2026-04-01');
    expect(b64urlToBin(next)).toContain('2026-04-10');
    expect(b64urlToBin(next)).not.toContain('2026-03-14');
  });

  it('preserves the surrounding protobuf bytes', () => {
    const tfs = framed('2026-03-14', '2026-03-21');
    const before = b64urlToBin(tfs);
    const after = b64urlToBin(rewriteTfs(tfs, '2026-04-01', '2026-04-10'));
    expect(after.length).toBe(before.length);
    expect(after.startsWith('\x08\x01\x12\x0a')).toBe(true);
    expect(after.endsWith('\x18\x02')).toBe(true);
  });

  it('falls back to bare dates when the framing is absent', () => {
    const tfs = binToB64url('prefix-2026-03-14-mid-2026-03-21');
    const next = rewriteTfs(tfs, '2026-05-01', '2026-05-08');
    expect(b64urlToBin(next)).toBe('prefix-2026-05-01-mid-2026-05-08');
  });

  it('returns null when there is nothing to replace', () => {
    expect(rewriteTfs(binToB64url('no dates here'), '2026-04-01', '2026-04-10')).toBeNull();
    expect(rewriteTfs('', '2026-04-01', '2026-04-10')).toBeNull();
    expect(rewriteTfs(null, '2026-04-01', '2026-04-10')).toBeNull();
  });

  it('returns null on undecodable input rather than throwing', () => {
    expect(rewriteTfs('!!!not-base64!!!', '2026-04-01', '2026-04-10')).toBeNull();
  });
});

describe('selectionFromHref', () => {
  it('reads the current date pair', () => {
    const tfs = framed('2026-03-14', '2026-03-21');
    expect(selectionFromHref(`https://www.google.com/travel/flights?tfs=${tfs}`)).toEqual({
      departure: '2026-03-14',
      returnDate: '2026-03-21',
    });
  });

  it('returns null without a tfs parameter', () => {
    expect(selectionFromHref('https://www.google.com/travel/flights?q=hel')).toBeNull();
  });

  it('returns null when the blob holds fewer than two dates', () => {
    const tfs = binToB64url('\x12\x0a2026-03-14');
    expect(selectionFromHref(`https://www.google.com/travel/flights?tfs=${tfs}`)).toBeNull();
  });

  it('returns null on a malformed url', () => {
    expect(selectionFromHref('not a url')).toBeNull();
  });
});

describe('buildUrlForDates', () => {
  it('keeps every other query parameter', () => {
    const tfs = framed('2026-03-14', '2026-03-21');
    const href = `https://www.google.com/travel/flights?tfs=${tfs}&hl=en&curr=EUR`;
    const next = new URL(buildUrlForDates(href, '2026-04-01', '2026-04-10'));
    expect(next.searchParams.get('hl')).toBe('en');
    expect(next.searchParams.get('curr')).toBe('EUR');
    expect(b64urlToBin(next.searchParams.get('tfs'))).toContain('2026-04-01');
  });

  it('returns null when the url has no tfs', () => {
    expect(buildUrlForDates('https://www.google.com/travel/flights', '2026-04-01', '2026-04-10')).toBeNull();
  });

  it('returns null for a malformed url', () => {
    expect(buildUrlForDates('nope', '2026-04-01', '2026-04-10')).toBeNull();
  });
});
