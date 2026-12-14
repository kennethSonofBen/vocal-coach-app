import { describe, expect, it } from 'vitest';
import { buildTempoMap, quarterToSeconds, secondsToQuarter } from './tempoMap.ts';

const twoMarks = buildTempoMap([
  { startQuarter: 0, bpm: 60 },
  { startQuarter: 4, bpm: 120 },
]);
const sixty = buildTempoMap([{ startQuarter: 0, bpm: 60 }]);

describe('AC tempo map: default tempo', () => {
  it('buildTempoMap([]) uses 120 BPM everywhere', () => {
    const map = buildTempoMap([]);
    expect(quarterToSeconds(map, 4)).toBe(2);
    expect(quarterToSeconds(map, 0)).toBe(0);
    expect(quarterToSeconds(map, 100)).toBe(50);
  });
});

describe('AC tempo map: tempo changes', () => {
  it('60 then 120 BPM at quarter 4: q4 = 4 s, q6 = 5 s', () => {
    expect(quarterToSeconds(twoMarks, 4)).toBe(4);
    expect(quarterToSeconds(twoMarks, 6)).toBe(5);
    expect(quarterToSeconds(twoMarks, 2)).toBe(2);
  });
});

describe('AC tempo map: before the first mark', () => {
  it("the first mark's BPM applies before it, seconds counted from quarter 0", () => {
    const late = buildTempoMap([{ startQuarter: 2, bpm: 60 }]);
    expect(quarterToSeconds(late, 2)).toBe(2);
    expect(quarterToSeconds(late, 0)).toBe(0);
    expect(quarterToSeconds(late, 1)).toBe(1);
  });
});

describe('AC tempo map: invalid marks', () => {
  it('falls back to 120 BPM when every mark is invalid', () => {
    const invalid = buildTempoMap([
      { startQuarter: 0, bpm: 0 },
      { startQuarter: 1, bpm: NaN },
      { startQuarter: 2, bpm: -5 },
      { startQuarter: 3, bpm: Infinity },
    ]);
    expect(quarterToSeconds(invalid, 4)).toBe(2);
  });

  it('ignores invalid marks between valid ones', () => {
    const mixed = buildTempoMap([
      { startQuarter: 0, bpm: NaN },
      { startQuarter: 0, bpm: 60 },
      { startQuarter: 4, bpm: 0 },
      { startQuarter: 6, bpm: -Infinity },
    ]);
    // 60 BPM throughout: the later invalid marks change nothing.
    expect(quarterToSeconds(mixed, 8)).toBe(8);
    expect(secondsToQuarter(mixed, 8)).toBe(8);
  });
});

describe('AC tempo map: secondsToQuarter is the inverse', () => {
  it('secondsToQuarter(map, 5) === 6 for the two-mark map', () => {
    expect(secondsToQuarter(twoMarks, 5)).toBe(6);
    expect(secondsToQuarter(twoMarks, 0)).toBe(0);
  });

  it.each([0, 1.5, 4, 7.25])('round-trips q = %s within 1e-9 (rates 1, 0.5, 2)', (q) => {
    for (const rate of [1, 0.5, 2]) {
      const back = secondsToQuarter(twoMarks, quarterToSeconds(twoMarks, q, rate), rate);
      expect(Math.abs(back - q)).toBeLessThan(1e-9);
    }
  });
});

describe('AC tempo map: rate', () => {
  it('rate 0.5 doubles and rate 2 halves the seconds; default is 1', () => {
    expect(quarterToSeconds(sixty, 4, 0.5)).toBe(8);
    expect(quarterToSeconds(sixty, 4, 2)).toBe(2);
    expect(quarterToSeconds(sixty, 4)).toBe(4);
    expect(quarterToSeconds(twoMarks, 6, 0.5)).toBe(10);
  });

  it('secondsToQuarter applies the rate the other way', () => {
    expect(secondsToQuarter(sixty, 8, 0.5)).toBe(4);
    expect(secondsToQuarter(sixty, 2, 2)).toBe(4);
    expect(secondsToQuarter(twoMarks, 10, 0.5)).toBe(6);
  });
});
