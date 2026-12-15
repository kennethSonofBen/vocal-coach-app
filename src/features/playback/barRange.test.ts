import { describe, expect, it } from 'vitest';
import type { Measure } from '../../score/types.ts';
import { resolveBarRange } from './barRange.ts';

/** Performed measures of 4 quarters each, numbered as given. */
const measures = (...numbers: string[]): Measure[] =>
  numbers.map((number, index) => ({
    index,
    number,
    startQuarter: index * 4,
    durationQuarter: 4,
  }));

describe('resolveBarRange', () => {
  const plain = measures('0', '1', '2', '12a');

  it.each([
    ['', '', 0, 16],
    ['1', '', 4, 16],
    ['', '1', 0, 8],
    ['2', '2', 8, 12],
    [' 12a ', ' 12a', 12, 16],
    ['0', '1', 0, 8],
  ])('from %j to %j → %d..%d', (from, to, fromQuarter, toQuarter) => {
    expect(resolveBarRange(plain, from, to)).toEqual({ ok: true, fromQuarter, toQuarter });
  });

  describe('repeats (performed 1 2 3 2 3 4)', () => {
    const repeated = measures('1', '2', '3', '2', '3', '4');
    it('from 2 to 3 takes the first pass', () => {
      expect(resolveBarRange(repeated, '2', '3')).toEqual({
        ok: true,
        fromQuarter: 4,
        toQuarter: 12,
      });
    });
    it('from 3 to 2 ends at the bar 2 after it', () => {
      expect(resolveBarRange(repeated, '3', '2')).toEqual({
        ok: true,
        fromQuarter: 8,
        toQuarter: 16,
      });
    });
    it('from 4 to 2 is an error', () => {
      expect(resolveBarRange(repeated, '4', '2')).toEqual({
        ok: false,
        error: 'Bar 2 does not come after bar 4.',
      });
    });
  });

  it('reports unknown bars', () => {
    expect(resolveBarRange(plain, '99', '')).toEqual({
      ok: false,
      error: 'Bar 99 is not in this score.',
    });
    expect(resolveBarRange(plain, '', '99')).toEqual({
      ok: false,
      error: 'Bar 99 is not in this score.',
    });
  });

  it('reports an end before the start', () => {
    const bars = measures(...Array.from({ length: 24 }, (_, i) => String(i + 1)));
    expect(resolveBarRange(bars, '17', '16')).toEqual({
      ok: false,
      error: 'Bar 16 does not come after bar 17.',
    });
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-014 AC resolveBarRange edge cases', () => {
  const plain = measures('1', '2', '3');

  it('whitespace-only inputs count as empty (whole score)', () => {
    expect(resolveBarRange(plain, '  ', '\t')).toEqual({ ok: true, fromQuarter: 0, toQuarter: 12 });
  });

  it('matches printed numbers exactly (no numeric coercion)', () => {
    expect(resolveBarRange(plain, '01', '')).toEqual({
      ok: false,
      error: 'Bar 01 is not in this score.',
    });
  });

  it('an unknown To bar with a valid From is "not in this score"', () => {
    expect(resolveBarRange(plain, '2', '99')).toEqual({
      ok: false,
      error: 'Bar 99 is not in this score.',
    });
  });

  it('uses the measure duration for the end (irregular bar lengths)', () => {
    const irregular: Measure[] = [
      { index: 0, number: '0', startQuarter: 0, durationQuarter: 1 },
      { index: 1, number: '1', startQuarter: 1, durationQuarter: 3 },
      { index: 2, number: '2', startQuarter: 4, durationQuarter: 4 },
    ];
    expect(resolveBarRange(irregular, '0', '1')).toEqual({
      ok: true,
      fromQuarter: 0,
      toQuarter: 4,
    });
  });

  it('repeats: To only ends at the first occurrence; From only starts at the first', () => {
    const repeated = measures('1', '2', '3', '2', '3', '4');
    expect(resolveBarRange(repeated, '', '2')).toEqual({ ok: true, fromQuarter: 0, toQuarter: 8 });
    expect(resolveBarRange(repeated, '3', '')).toEqual({ ok: true, fromQuarter: 8, toQuarter: 24 });
    expect(resolveBarRange(repeated, '2', '2')).toEqual({ ok: true, fromQuarter: 4, toQuarter: 8 });
  });
});
