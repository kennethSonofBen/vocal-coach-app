import { describe, expect, it } from 'vitest';
import type { Measure } from '../score/types.ts';
import { measureIndexAt, positionAt } from './playbackClock.ts';
import { buildTempoMap } from './tempoMap.ts';

const map = buildTempoMap([
  { startQuarter: 0, bpm: 60 },
  { startQuarter: 4, bpm: 120 },
]);

describe('AC clock: positionAt', () => {
  it('anchor (10 s, q4, rate 1) is at quarter 6 one second later', () => {
    expect(positionAt({ contextTime: 10, quarter: 4, rate: 1 }, map, 11)).toBe(6);
  });

  it('with rate 0.5 it is at quarter 5', () => {
    expect(positionAt({ contextTime: 10, quarter: 4, rate: 0.5 }, map, 11)).toBe(5);
  });

  it('returns anchor.quarter at and before anchor.contextTime', () => {
    const anchor = { contextTime: 10, quarter: 4, rate: 1 };
    expect(positionAt(anchor, map, 10)).toBe(4);
    expect(positionAt(anchor, map, 9)).toBe(4);
    expect(positionAt(anchor, map, 0)).toBe(4);
  });

  it('follows a tempo change after the anchor', () => {
    // From q2: 2 s at 60 BPM reach q4, then 1 s at 120 BPM adds 2 quarters.
    expect(positionAt({ contextTime: 0, quarter: 2, rate: 1 }, map, 3)).toBeCloseTo(6, 9);
  });
});

describe('AC clock: measureIndexAt', () => {
  const m = (startQuarter: number, index: number): Measure => ({
    index,
    number: String(index + 1),
    startQuarter,
    durationQuarter: 4,
  });
  const measures = [m(1, 0), m(5, 1), m(9, 2)];

  it('returns the last measure whose startQuarter <= quarter', () => {
    expect(measureIndexAt(measures, 1)).toBe(0);
    expect(measureIndexAt(measures, 4.99)).toBe(0);
    expect(measureIndexAt(measures, 5)).toBe(1);
    expect(measureIndexAt(measures, 9)).toBe(2);
  });

  it('returns 0 before the first measure and the last index after the end', () => {
    expect(measureIndexAt(measures, 0)).toBe(0);
    expect(measureIndexAt(measures, -3)).toBe(0);
    expect(measureIndexAt(measures, 100)).toBe(2);
  });

  it('returns 0 for no measures', () => {
    expect(measureIndexAt([], 3)).toBe(0);
  });
});
