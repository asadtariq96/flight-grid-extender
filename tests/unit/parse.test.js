import { describe, expect, it } from 'vitest';
import {
  collectCells,
  extractPrice,
  isPriceCell,
  parseBatchResponse,
  parseRecord,
  stripXssi,
} from '../../src/core/parse.js';
import { makeWrbResponse, priceCell } from '../helpers/fixtures.js';

describe('stripXssi', () => {
  it('removes the guard line', () => {
    expect(stripXssi(')]}\'\n[["a"]]')).toBe('[["a"]]');
    expect(stripXssi(")]}'\n\n")).toBe('\n');
  });

  it('leaves unguarded bodies alone', () => {
    expect(stripXssi('[]')).toBe('[]');
  });
});

describe('isPriceCell / extractPrice', () => {
  it('recognises a well-formed cell', () => {
    expect(isPriceCell(priceCell('2026-03-01', '2026-03-08', 412))).toBe(true);
  });

  it('rejects cells without valid dates or a price array', () => {
    expect(isPriceCell(['2026-03-01', 'nope', [[null, 1]]])).toBe(false);
    expect(isPriceCell(['2026-03-01', '2026-03-08'])).toBe(false);
    expect(isPriceCell(null)).toBe(false);
  });

  it('reads the fare from the nested pair', () => {
    expect(extractPrice(priceCell('2026-03-01', '2026-03-08', 412))).toBe(412);
  });

  it('tolerates a flat fare', () => {
    expect(extractPrice(['2026-03-01', '2026-03-08', [412]])).toBe(412);
    expect(extractPrice(['2026-03-01', '2026-03-08', 412])).toBe(412);
  });

  it('returns null when there is no number', () => {
    expect(extractPrice(['2026-03-01', '2026-03-08', [[null, 'cheap']]])).toBeNull();
    expect(extractPrice(null)).toBeNull();
  });
});

describe('collectCells', () => {
  it('reads a payload whose second slot is a single cell', () => {
    const payload = [null, priceCell('2026-03-01', '2026-03-08', 412)];
    expect(collectCells(payload)).toEqual([
      { departure: '2026-03-01', returnDate: '2026-03-08', price: 412 },
    ]);
  });

  it('reads a payload whose second slot is a list of cells', () => {
    const payload = [
      null,
      [priceCell('2026-03-01', '2026-03-08', 412), priceCell('2026-03-02', '2026-03-09', 388)],
    ];
    expect(collectCells(payload)).toHaveLength(2);
  });

  it('skips malformed entries inside a list', () => {
    const payload = [null, [[], null, 'x', priceCell('2026-03-01', '2026-03-08', 412)]];
    expect(collectCells(payload)).toHaveLength(1);
  });

  it('returns nothing for garbage', () => {
    expect(collectCells(null)).toEqual([]);
    expect(collectCells([])).toEqual([]);
    expect(collectCells([1, 2, 3])).toEqual([]);
  });
});

describe('parseRecord', () => {
  it('ignores records that are not wrb.fr', () => {
    expect(parseRecord(JSON.stringify([['di', 42]]))).toEqual([]);
  });

  it('ignores malformed JSON', () => {
    expect(parseRecord('{ not json')).toEqual([]);
  });

  it('ignores a wrb.fr record whose payload is not JSON', () => {
    expect(parseRecord(JSON.stringify([['wrb.fr', 'GetCalendarGrid', 'nope']]))).toEqual([]);
  });
});

describe('parseBatchResponse', () => {
  it('parses a realistic batchexecute body end to end', () => {
    const text = makeWrbResponse([
      priceCell('2026-03-01', '2026-03-08', 412),
      priceCell('2026-03-02', '2026-03-09', 388),
    ]);
    const cells = parseBatchResponse(text);
    expect(cells).toEqual([
      { departure: '2026-03-01', returnDate: '2026-03-08', price: 412 },
      { departure: '2026-03-02', returnDate: '2026-03-09', price: 388 },
    ]);
  });

  it('handles the single-cell payload shape', () => {
    const text = makeWrbResponse([priceCell('2026-03-01', '2026-03-08', 412)], { shape: 'single' });
    expect(parseBatchResponse(text)).toHaveLength(1);
  });

  it('survives an unguarded body', () => {
    const text = makeWrbResponse([priceCell('2026-03-01', '2026-03-08', 412)], { guard: false });
    expect(parseBatchResponse(text)).toHaveLength(1);
  });

  it('keeps good records when a neighbouring record is corrupt', () => {
    const good = JSON.stringify([
      ['wrb.fr', 'GetCalendarGrid', JSON.stringify([null, priceCell('2026-03-01', '2026-03-08', 412)])],
    ]);
    const text = `)]}'\n${good}\n{{ broken }}\n${good}\n`;
    expect(parseBatchResponse(text)).toHaveLength(2);
  });

  it('returns an empty array for empty or unrelated bodies', () => {
    expect(parseBatchResponse('')).toEqual([]);
    expect(parseBatchResponse(")]}'\n[['di',1]]\n")).toEqual([]);
  });
});
