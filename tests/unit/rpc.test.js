import { describe, expect, it } from 'vitest';
import {
  buildBody,
  buildFReq,
  buildRequestUrl,
  currencyFromHeaders,
  endpointFromUrl,
  parseTemplateBody,
  resolveAtToken,
  TemplateError,
} from '../../src/core/rpc.js';
import { makeBody, makeTemplate } from '../helpers/fixtures.js';

describe('parseTemplateBody', () => {
  it('extracts both date ranges and the at token', () => {
    const decoded = parseTemplateBody(
      makeBody({
        departureStart: '2026-03-01',
        departureEnd: '2026-03-14',
        returnStart: '2026-03-01',
        returnEnd: '2026-03-14',
      }),
    );
    expect(decoded.departureRange).toEqual(['2026-03-01', '2026-03-14']);
    expect(decoded.returnRange).toEqual(['2026-03-01', '2026-03-14']);
    expect(decoded.at).toBe('AF1Qip-at-token');
  });

  it('keeps the envelope for replay', () => {
    const decoded = parseTemplateBody(makeBody());
    expect(Array.isArray(decoded.outer)).toBe(true);
    expect(typeof decoded.outer[1]).toBe('string');
    expect(Array.isArray(decoded.inner)).toBe(true);
  });

  it('reports a missing f.req', () => {
    expect(() => parseTemplateBody('hl=en')).toThrow(TemplateError);
    try {
      parseTemplateBody('hl=en');
    } catch (error) {
      expect(error.code).toBe('missing-freq');
    }
  });

  it('reports a non-JSON f.req', () => {
    expect(() => parseTemplateBody('f.req=%7Bnope')).toThrow(/not JSON/);
  });

  it('reports an envelope without a string payload', () => {
    expect(() => parseTemplateBody(`f.req=${encodeURIComponent(JSON.stringify([null, 42]))}`)).toThrow(
      /envelope/,
    );
  });

  it('rejects payloads that do not end in two date ranges', () => {
    const inner = [null, { not: 'ranges' }];
    const body = `f.req=${encodeURIComponent(JSON.stringify([null, JSON.stringify(inner)]))}`;
    expect(() => parseTemplateBody(body)).toThrow(/two date ranges/);
  });

  it('rejects reversed ranges', () => {
    const inner = [null, ['2026-03-14', '2026-03-01'], ['2026-03-01', '2026-03-14']];
    const body = `f.req=${encodeURIComponent(JSON.stringify([null, JSON.stringify(inner)]))}`;
    expect(() => parseTemplateBody(body)).toThrow(TemplateError);
  });

  it('rejects a payload that is too short', () => {
    const body = `f.req=${encodeURIComponent(JSON.stringify([null, JSON.stringify([null])]))}`;
    expect(() => parseTemplateBody(body)).toThrow();
  });
});

describe('buildFReq / buildBody', () => {
  const template = parseTemplateBody(makeBody());

  it('swaps only the trailing ranges', () => {
    const next = JSON.parse(
      buildFReq(template.outer, template.inner, ['2026-04-01', '2026-04-10'], ['2026-04-15', '2026-04-15']),
    );
    const inner = JSON.parse(next[1]);
    expect(inner.at(-2)).toEqual(['2026-04-01', '2026-04-10']);
    expect(inner.at(-1)).toEqual(['2026-04-15', '2026-04-15']);
    expect(inner.slice(0, -2)).toEqual(template.inner.slice(0, -2));
  });

  it('preserves unrelated form fields and overrides the at token', () => {
    const body = buildBody(template, {
      departureRange: ['2026-04-01', '2026-04-10'],
      returnRange: ['2026-04-15', '2026-04-15'],
      at: 'new-token',
    });
    const params = new URLSearchParams(body);
    expect(params.get('hl')).toBe('en-GB');
    expect(params.get('gl')).toBe('FI');
    expect(params.get('at')).toBe('new-token');
  });

  it('keeps the original at token when none is supplied', () => {
    const body = buildBody(template, {
      departureRange: ['2026-04-01', '2026-04-10'],
      returnRange: ['2026-04-15', '2026-04-15'],
    });
    expect(new URLSearchParams(body).get('at')).toBe('AF1Qip-at-token');
  });

  it('does not mutate the captured template', () => {
    const before = JSON.stringify(template.inner);
    buildBody(template, {
      departureRange: ['2026-04-01', '2026-04-02'],
      returnRange: ['2026-04-03', '2026-04-03'],
    });
    expect(JSON.stringify(template.inner)).toBe(before);
  });
});

describe('currencyFromHeaders', () => {
  it('reads the currency at index 2', () => {
    expect(currencyFromHeaders({ 'x-goog-ext-259736195-jspb': '["fi","fi","EUR",2]' })).toBe('EUR');
  });

  it('returns null for missing or junk headers', () => {
    expect(currencyFromHeaders({})).toBeNull();
    expect(currencyFromHeaders(null)).toBeNull();
    expect(currencyFromHeaders({ 'x-goog-ext-259736195-jspb': 'not json' })).toBeNull();
    expect(currencyFromHeaders({ 'x-goog-ext-259736195-jspb': '["fi","fi"]' })).toBeNull();
    expect(currencyFromHeaders({ 'x-goog-ext-259736195-jspb': '["fi","fi","EURO",2]' })).toBeNull();
  });
});

describe('buildRequestUrl', () => {
  it('replaces the volatile request id and asks for compact framing', () => {
    const url = buildRequestUrl(makeTemplate().url, 555000);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('_reqid')).toBe('555000');
    expect(parsed.searchParams.get('rt')).toBe('c');
    expect(parsed.searchParams.get('rpcids')).toBe('GetCalendarGrid');
  });

  it('drops pre-existing request ids so they cannot accumulate', () => {
    const parsed = new URL(buildRequestUrl('https://x.test/a?_reqid=1&_reqid=2&rt=json&keep=1', 7));
    expect(parsed.searchParams.getAll('_reqid')).toEqual(['7']);
    expect(parsed.searchParams.get('rt')).toBe('c');
    expect(parsed.searchParams.get('keep')).toBe('1');
  });

  it('endpointFromUrl is idempotent', () => {
    const once = endpointFromUrl('https://x.test/a?_reqid=1&rt=c&z=1').href;
    expect(endpointFromUrl(once).href).toBe(once);
  });
});

describe('resolveAtToken', () => {
  it('prefers the captured token', () => {
    expect(resolveAtToken({ at: 'cap' }, { WIZ_global_data: { SNlM0e: 'glob' } })).toBe('cap');
  });

  it('falls back to the page global', () => {
    expect(resolveAtToken({ at: '' }, { WIZ_global_data: { SNlM0e: 'glob' } })).toBe('glob');
  });

  it('returns an empty string when nothing is available', () => {
    expect(resolveAtToken({ at: null }, undefined)).toBe('');
  });
});
