import { describe, expect, it } from 'vitest';
import { resolveBarRange } from '../features/playback/barRange.ts';
import type { Measure } from '../score/types.ts';
import {
  loopLabel,
  noteTitle,
  stripLabel,
  summarizeRun,
  type RunReport,
  type RunSummary,
} from './runSummary.ts';
import type { RunResult, ScoringTarget } from './scoring.ts';

const measure = (index: number, number: string, startQuarter: number): Measure => ({
  index,
  number,
  startQuarter,
  durationQuarter: 4,
});

/** four-a4: one bar "1", four A4 quarters. */
const fourA4Measures = [measure(0, '1', 0)];
/** repeat-a4 performed: bars 1, 2, 1, 2, four A4 quarters each. */
const repeatA4Measures = [
  measure(0, '1', 0),
  measure(1, '2', 4),
  measure(2, '1', 8),
  measure(3, '2', 12),
];

const target = (startQuarter: number): ScoringTarget => ({
  startQuarter,
  endQuarter: startQuarter + 1,
  judgeFromQuarter: startQuarter + 0.1,
  judgeToQuarter: startQuarter + 0.9,
  midis: [69],
});

/** A report over `count` A4 quarter targets; `judged` lists [targetIndex, hit] in order. */
function report(count: number, judged: [number, boolean][], completed = true): RunReport {
  const hits = judged.filter(([, hit]) => hit).length;
  const result: RunResult = {
    hits,
    scorable: judged.length,
    ratio: judged.length === 0 ? 0 : hits / judged.length,
    completed,
    judgements: judged.map(([targetIndex, hit]) => ({
      targetIndex,
      hit,
      onPitchFrames: hit ? 10 : 0,
      frames: 10,
    })),
  };
  return {
    result,
    targets: Array.from({ length: count }, (_, i) => target(i)),
    fromQuarter: 0,
  };
}

const all = (count: number, hit: boolean): [number, boolean][] =>
  Array.from({ length: count }, (_, i) => [i, hit]);

describe('summarizeRun', () => {
  const cases: {
    name: string;
    report: RunReport;
    measures: Measure[];
    expected: Partial<RunSummary>;
    statuses?: string[];
  }[] = [
    {
      name: 'four-a4, all missed',
      report: report(4, all(4, false)),
      measures: fourA4Measures,
      expected: {
        percent: 0,
        counts: { hit: 0, miss: 4, unscored: 0 },
        missedBars: { from: '1', to: '1' },
      },
      statuses: ['miss', 'miss', 'miss', 'miss'],
    },
    {
      name: 'four-a4, all hit',
      report: report(4, all(4, true)),
      measures: fourA4Measures,
      expected: { percent: 100, counts: { hit: 4, miss: 0, unscored: 0 }, missedBars: undefined },
      statuses: ['hit', 'hit', 'hit', 'hit'],
    },
    {
      name: 'four-a4, stopped after hit, miss',
      report: report(
        4,
        [
          [0, true],
          [1, false],
        ],
        false,
      ),
      measures: fourA4Measures,
      expected: {
        percent: 50,
        hits: 1,
        scorable: 2,
        completed: false,
        counts: { hit: 1, miss: 1, unscored: 2 },
        missedBars: { from: '1', to: '1' },
      },
      statuses: ['hit', 'miss', 'unscored', 'unscored'],
    },
    {
      name: 'repeat-a4, misses at 5 and 9',
      report: report(
        16,
        all(16, true).map(([i]) => [i, i !== 5 && i !== 9]),
      ),
      measures: repeatA4Measures,
      expected: { counts: { hit: 14, miss: 2, unscored: 0 }, missedBars: { from: '2', to: '1' } },
    },
    {
      name: 'repeat-a4, a miss at 13 only',
      report: report(
        16,
        all(16, true).map(([i]) => [i, i !== 13]),
      ),
      measures: repeatA4Measures,
      expected: { missedBars: { from: '2', to: '2' } },
    },
    {
      name: 'no measures: no bars, no missed range',
      report: report(4, all(4, false)),
      measures: [],
      expected: { percent: 0, missedBars: undefined },
    },
  ];

  it.each(cases)('$name', ({ report: r, measures, expected, statuses }) => {
    const summary = summarizeRun(r, measures);
    expect(summary).toMatchObject(expected);
    if ('missedBars' in expected && expected.missedBars === undefined) {
      expect(summary.missedBars).toBeUndefined();
    }
    expect(summary.notes).toHaveLength(r.targets.length);
    if (statuses) expect(summary.notes.map((n) => n.status)).toEqual(statuses);
  });

  it('copies hits, scorable and completed and lists notes in target order with their bars', () => {
    const summary = summarizeRun(report(16, all(16, true)), repeatA4Measures);
    expect(summary).toMatchObject({ hits: 16, scorable: 16, completed: true, percent: 100 });
    expect(summary.notes[0]).toEqual({
      targetIndex: 0,
      startQuarter: 0,
      midis: [69],
      bar: '1',
      status: 'hit',
    });
    expect(summary.notes.map((n) => n.bar)).toEqual(
      ['1', '2', '1', '2'].flatMap((b) => [b, b, b, b]),
    );
    expect(summarizeRun(report(4, []), []).notes[0].bar).toBeUndefined();
  });

  it.each([
    { misses: [5, 9], range: { fromQuarter: 4, toQuarter: 12 } },
    { misses: [13], range: { fromQuarter: 4, toQuarter: 8 } },
  ])(
    'repeat-a4: the missed range resolves to quarters covering misses $misses',
    ({ misses, range }) => {
      const summary = summarizeRun(
        report(
          16,
          all(16, true).map(([i]) => [i, !misses.includes(i)]),
        ),
        repeatA4Measures,
      );
      const { from, to } = summary.missedBars!;
      const resolved = resolveBarRange(repeatA4Measures, from, to);
      expect(resolved).toEqual({ ok: true, ...range });
      if (!resolved.ok) return;
      for (const i of misses) {
        // The missed start itself, or (for a repeated bar number) the same beat in that bar's
        // first occurrence, which is what a typed number resolves to (VC-014).
        const { startQuarter, bar } = summary.notes[i];
        const first = repeatA4Measures.find((m) => m.number === bar)!;
        const inRange = (q: number) => q >= resolved.fromQuarter && q < resolved.toQuarter;
        const sameBeat = first.startQuarter + (startQuarter - measureStart(startQuarter));
        expect(inRange(startQuarter) || inRange(sameBeat)).toBe(true);
      }
      if (misses.length > 1) {
        // Both performed starts lie in the range here.
        for (const i of misses) {
          expect(summary.notes[i].startQuarter).toBeGreaterThanOrEqual(resolved.fromQuarter);
          expect(summary.notes[i].startQuarter).toBeLessThan(resolved.toQuarter);
        }
      }
    },
  );
});

/** Start of the performed repeat-a4 measure holding `quarter`. */
const measureStart = (quarter: number) => Math.floor(quarter / 4) * 4;

describe('labels', () => {
  it('stripLabel without and with unscored notes', () => {
    expect(stripLabel(summarizeRun(report(4, all(4, false)), fourA4Measures))).toBe(
      'Note by note: 0 hit, 4 missed',
    );
    expect(
      stripLabel(
        summarizeRun(
          report(4, [
            [0, true],
            [1, false],
          ]),
          fourA4Measures,
        ),
      ),
    ).toBe('Note by note: 1 hit, 1 missed, 2 not scored');
  });

  it('loopLabel for one bar and a span', () => {
    expect(loopLabel({ from: '1', to: '1' })).toBe('Loop bar 1');
    expect(loopLabel({ from: '2', to: '1' })).toBe('Loop bars 2–1');
  });

  it('noteTitle names the bar, the notes and the status', () => {
    const [a, b, c] = summarizeRun(
      report(4, [
        [0, true],
        [1, false],
      ]),
      fourA4Measures,
    ).notes;
    expect(noteTitle(a)).toBe('Bar 1: A4, hit');
    expect(noteTitle(b)).toBe('Bar 1: A4, missed');
    expect(noteTitle(c)).toBe('Bar 1: A4, not scored');
    expect(noteTitle({ ...a, bar: undefined, midis: [60, 64] })).toBe('C4 E4, hit');
  });
});
