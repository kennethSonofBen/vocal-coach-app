import { describe, expect, it } from 'vitest';
import {
  barLines,
  laneBars,
  laneRange,
  laneWidth,
  laneWindow,
  laneX,
  laneY,
  liveBarIndex,
  pitchLabels,
  previewBars,
  traceSegments,
  type LaneBar,
} from './lane.ts';
import type { ScoringTarget } from './scoring.ts';

describe('laneRange', () => {
  it.each([
    [[69], { low: 63, high: 75 }],
    [[60, 64], { low: 56, high: 68 }],
    [[48, 72], { low: 46, high: 74 }],
    [[], { low: 60, high: 72 }],
  ])('%j → %j', (midis, range) => {
    expect(laneRange(midis)).toEqual(range);
  });
});

describe('laneWidth', () => {
  const bars = (...durations: number[]) =>
    durations.map((durationQuarter) => ({ durationQuarter }));
  it.each([
    [[4, 4, 4, 4], 10],
    [[1, 3, 3, 3], 7.5],
    [[], 10],
    [[3, 4], 7.5], // tie: the first one
    [[3, 4, 4, 3], 7.5], // tie: first to occur, not first to reach the count
  ])('%j → %d', (durations, width) => {
    expect(laneWidth(bars(...durations))).toBe(width);
  });
});

describe('laneWindow', () => {
  it.each([
    [10, 'scroll', 4.125, 14.125],
    [0, 'page', -5.875, 4.125],
    [4, 'page', -5.875, 4.125],
    [4.125, 'page', -1.75, 8.25],
  ] as const)('%d in %s mode → %d..%d', (position, mode, from, to) => {
    const w = laneWindow(position, mode, 10);
    expect(w.from).toBeCloseTo(from, 9);
    expect(w.to).toBeCloseTo(to, 9);
  });
});

describe('laneX and laneY', () => {
  it('maps the window onto 0..800', () => {
    const w = { from: 2, to: 12 };
    expect(laneX(2, w)).toBe(0);
    expect(laneX(12, w)).toBe(800);
    expect(laneX(7, w)).toBe(400);
  });

  it.each([
    [75, 20],
    [69, 130],
    [63, 240],
    [90, 0],
    [40, 250],
    [69.5, 120.83333333333333],
  ])('midi %d → y %d', (midi, y) => {
    expect(laneY(midi, { low: 63, high: 75 })).toBeCloseTo(y, 9);
  });
});

const target = (start: number, end: number, midis: number[]): ScoringTarget => ({
  startQuarter: start,
  endQuarter: end,
  judgeFromQuarter: start + 0.15,
  judgeToQuarter: end - 0.05,
  midis,
});

describe('laneBars', () => {
  const targets = [target(0, 1, [69]), target(1, 2, [64, 69]), target(2, 3, [69])];

  it('one bar per pitch; hit and miss from judgements', () => {
    const bars = laneBars(
      targets,
      new Map([
        [0, true],
        [1, false],
      ]),
      { heardUpTo: 1.5, running: true },
    );
    expect(bars).toEqual([
      { startQuarter: 0, endQuarter: 1, midi: 69, status: 'hit' },
      { startQuarter: 1, endQuarter: 2, midi: 64, status: 'miss' },
      { startQuarter: 1, endQuarter: 2, midi: 69, status: 'miss' },
      { startQuarter: 2, endQuarter: 3, midi: 69, status: 'upcoming' },
    ]);
  });

  it('unjudged targets are unscored once heard past, or when not running', () => {
    const running = laneBars(targets, new Map(), { heardUpTo: 2.5, running: true });
    expect(running.map((b) => b.status)).toEqual(['unscored', 'unscored', 'unscored', 'upcoming']);
    const stopped = laneBars(targets, new Map(), { heardUpTo: -Infinity, running: false });
    expect(stopped.every((b) => b.status === 'unscored')).toBe(true);
  });
});

describe('previewBars', () => {
  it('one upcoming bar per sounding note', () => {
    const notes = [
      { midi: 69, startQuarter: 0, durationQuarter: 1 },
      { midi: 70, startQuarter: 1, durationQuarter: 0 },
      { midi: 71, startQuarter: 1, durationQuarter: 2 },
    ];
    expect(previewBars(notes)).toEqual([
      { startQuarter: 0, endQuarter: 1, midi: 69, status: 'upcoming' },
      { startQuarter: 1, endQuarter: 3, midi: 71, status: 'upcoming' },
    ]);
  });
});

describe('liveBarIndex', () => {
  const bars: LaneBar[] = [
    { startQuarter: 0, endQuarter: 1, midi: 69, status: 'hit' },
    { startQuarter: 1, endQuarter: 2, midi: 69, status: 'upcoming' },
  ];
  it.each([
    [undefined, -1],
    [{ quarter: 1.5, midi: null }, -1],
    [{ quarter: 1.5, midi: 69.4 }, 1],
    [{ quarter: 1.5, midi: 69.5 }, 1],
    [{ quarter: 1.5, midi: 69.6 }, -1],
    [{ quarter: 1.5, midi: 57 }, -1], // octave error
    [{ quarter: 0.5, midi: 69 }, -1], // not upcoming
    [{ quarter: 2, midi: 69 }, -1], // end is exclusive
  ])('%j → %d', (newest, index) => {
    expect(liveBarIndex(bars, newest)).toBe(index);
  });
});

describe('traceSegments', () => {
  const range = { low: 63, high: 75 };
  const window = { from: 0, to: 8 }; // 100 per quarter
  const p = (quarter: number, midi: number | null) => ({ quarter, midi });

  it('maps points with laneX and laneY', () => {
    expect(traceSegments([p(1, 75), p(1.25, 69)], window, range, 4)).toEqual(['100,20 125,130']);
  });

  it('splits at nulls, gaps over 0.5 and jumps back; drops short segments', () => {
    const trace = [
      p(1, 69),
      p(1.125, 69),
      p(1.25, null),
      p(1.375, 69),
      p(1.5, 69),
      p(2.125, 69), // gap 0.625
      p(2.25, 69),
      p(1.75, 69), // backwards
      p(1.875, 69),
      p(2, null),
      p(2.5, 69), // alone
    ];
    expect(traceSegments(trace, window, range, 4)).toEqual([
      '100,130 112.5,130',
      '137.5,130 150,130',
      '212.5,130 225,130',
      '175,130 187.5,130',
    ]);
  });

  it('ignores points after the position', () => {
    expect(traceSegments([p(1, 69), p(1.25, 69), p(1.5, 69)], window, range, 1.25)).toEqual([
      '100,130 125,130',
    ]);
  });

  it('keeps one point before the window, and none after it', () => {
    const trace = [p(-1, 69), p(-0.75, 69), p(-0.25, 69), p(0.25, 69), p(7.75, 69), p(8.25, 69)];
    expect(traceSegments(trace, window, range, 9)).toEqual(['-25,130 25,130']);
    expect(traceSegments([p(7.5, 69), p(7.75, 69), p(8.25, 69)], window, range, 9)).toEqual([
      '750,130 775,130',
    ]);
  });
});

describe('pitchLabels', () => {
  it('keeps the mockup labels, high to low, with ♯', () => {
    expect(pitchLabels([64, 66, 67, 69, 71, 72, 72], { low: 62, high: 74 })).toEqual([
      { midi: 72, y: expect.closeTo(56.667), text: 'C5' },
      { midi: 71, y: expect.closeTo(75), text: 'B4' },
      { midi: 69, y: expect.closeTo(111.667), text: 'A4' },
      { midi: 67, y: expect.closeTo(148.333), text: 'G4' },
      { midi: 66, y: expect.closeTo(166.667), text: 'F♯4' },
      { midi: 64, y: expect.closeTo(203.333), text: 'E4' },
    ]);
  });

  it('skips labels closer than 16 to the last one kept', () => {
    const labels = pitchLabels([72, 71, 70, 69], { low: 46, high: 74 });
    expect(labels.map((l) => l.midi)).toEqual([72, 69]);
  });
});

describe('barLines', () => {
  it('a line for each measure starting inside the window, with the printed number', () => {
    const measures = [
      { number: '0', startQuarter: 0 },
      { number: '1', startQuarter: 1 },
      { number: '2', startQuarter: 5 },
      { number: '3', startQuarter: 9 },
    ];
    expect(barLines(measures, { from: 1, to: 9 })).toEqual([
      { x: 0, text: 'Bar 1' },
      { x: 400, text: 'Bar 2' },
    ]);
  });
});
