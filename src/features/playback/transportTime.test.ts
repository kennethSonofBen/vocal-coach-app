import { describe, expect, it } from 'vitest';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Measure } from '../../score/types.ts';
import { formatClock, loopText, rangeTimes } from './transportTime.ts';

describe('rangeTimes', () => {
  const flat = buildTempoMap([]); // 120 bpm
  const changing = buildTempoMap([
    { startQuarter: 0, bpm: 60 },
    { startQuarter: 4, bpm: 120 },
  ]);

  it.each([
    ['120 bpm, 0-16, rate 1, at 4', flat, 1, 0, 16, 4, 2, 8, 0.25],
    ['120 bpm, 0-16, rate 0.5, at 4', flat, 0.5, 0, 16, 4, 4, 16, 0.25],
    ['120 bpm, 0-16, stopped', flat, 1, 0, 16, undefined, 0, 8, 0],
    ['60 then 120 bpm, 2-8, at 6', changing, 1, 2, 8, 6, 3, 4, 0.75],
    ['60 then 120 bpm, 2-8, before the range', changing, 1, 2, 8, 1, 0, 4, 0],
    ['60 then 120 bpm, 2-8, after the range', changing, 1, 2, 8, 9, 4, 4, 1],
    ['an empty range', flat, 1, 4, 4, 4, 0, 0, 0],
  ] as const)('%s', (_, map, rate, from, to, position, elapsedSec, totalSec, fraction) => {
    const times = rangeTimes(map, rate, from, to, position);
    expect(times.elapsedSec).toBeCloseTo(elapsedSec, 9);
    expect(times.totalSec).toBeCloseTo(totalSec, 9);
    expect(times.fraction).toBeCloseTo(fraction, 9);
  });
});

describe('formatClock', () => {
  it.each([
    [0, '0:00'],
    [59.9, '0:59'],
    [60, '1:00'],
    [4523, '75:23'],
    [-3, '0:00'],
    [Number.NaN, '0:00'],
    [Number.POSITIVE_INFINITY, '0:00'],
  ])('%d → %s', (sec, text) => {
    expect(formatClock(sec)).toBe(text);
  });
});

describe('loopText', () => {
  const measures: Measure[] = ['1', '2', '3', '4', '5', '6'].map((number, index) => ({
    index,
    number,
    startQuarter: index * 4,
    durationQuarter: 4,
  }));

  it.each([
    [false, '3', '6', 'Loop off'],
    [false, '', '', 'Loop off'],
    [true, '', '', 'Loop whole piece'],
    [true, ' ', '', 'Loop whole piece'],
    [true, '3', '6', 'Loop bars 3–6'],
    [true, '3', '', 'Loop bars 3–6'],
    [true, '', '4', 'Loop bars 1–4'],
  ])('loop %s, from %j, to %j → %s', (loop, from, to, text) => {
    expect(loopText(loop, from, to, measures)).toBe(text);
  });
});
