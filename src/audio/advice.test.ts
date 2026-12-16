import { describe, expect, it } from 'vitest';
import type { Note } from '../score/types.ts';
import {
  ADVICE_TEMPLATES,
  adviseRun,
  analyseRun,
  fillAdvice,
  type AdviceId,
  type TargetAnalysis,
} from './advice.ts';
import type { TracePoint } from './lane.ts';
import { midiToFrequency } from './notes.ts';
import type { RunReport } from './runSummary.ts';
import { buildTargets, createRunScorer } from './scoring.ts';
import { buildTempoMap, quarterToSeconds, secondsToQuarter } from './tempoMap.ts';

/** 120 bpm: 1 quarter = 0.5 s. */
const map = buildTempoMap([]);

const note = (midi: number, startQuarter: number, durationQuarter: number): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** Back-to-back notes of one length, in quarters. */
const sequence = (midis: number[], durationQuarter: number) =>
  midis.map((m, i) => note(m, i * durationQuarter, durationQuarter));

const C4_TO_C5 = [60, 62, 64, 65, 67, 69, 71, 72];
const FOUR_A4 = sequence([69, 69, 69, 69], 1);
const ARPEGGIO = [60, 64, 67, 72];

type Sung = (targetIndex: number, secondsIntoNote: number) => number | null;

interface SingOptions {
  /** Stops the run (finish(false)) once this many notes are judged. */
  stopAfterJudged?: number;
}

/**
 * Generates a run: one frame every 10 ms over the targets, at `sung(i, s)` cents from the
 * target's first midi (null: no pitch, also between targets), scored by `createRunScorer`.
 */
function sing(notes: Note[], sung: Sung, { stopAfterJudged }: SingOptions = {}): RunReport {
  const rate = 1;
  const targets = buildTargets(notes, map, { rate });
  const scorer = createRunScorer(targets);
  const trace: TracePoint[] = [];
  const endSec = quarterToSeconds(map, targets[targets.length - 1].endQuarter, rate);
  let judged = 0;
  let stopped = false;
  for (let k = 0; k / 100 < endSec; k++) {
    const t = k / 100;
    const quarter = secondsToQuarter(map, t, rate);
    const i = targets.findIndex((x) => x.startQuarter <= quarter && quarter < x.endQuarter);
    const cents = i < 0 ? null : sung(i, t - quarterToSeconds(map, targets[i].startQuarter, rate));
    const midi = cents === null ? null : targets[i].midis[0] + cents / 100;
    trace.push({ quarter, midi });
    judged += scorer.add(quarter, midi === null ? null : midiToFrequency(midi)).length;
    if (stopAfterJudged !== undefined && judged >= stopAfterJudged) {
      stopped = true;
      break;
    }
  }
  const result = scorer.finish(!stopped);
  return { result, targets, fromQuarter: 0, performance: { trace, map, rate } };
}

/** Cents of the previous note's pitch, measured from note `i` of `midis`. */
const previousPitch = (midis: number[], i: number) => (midis[i - 1] - midis[i]) * 100;

/** Holds the previous pitch (silence before the first note) for `holdSec` on `lateNotes`. */
const lateOn =
  (midis: number[], lateNotes: number[], holdSec: number): Sung =>
  (i, s) => {
    if (!lateNotes.includes(i) || s >= holdSec - 1e-6) return 0;
    return i === 0 ? null : previousPitch(midis, i);
  };

const ids = (report: RunReport) => adviseRun(report).map((a) => a.id);
const analysed = (report: RunReport): TargetAnalysis[] => analyseRun(report)!.targets;

describe('VC-029 advice: worked examples', () => {
  it('E1: four A4 quarters on pitch → clean', () => {
    const report = sing(FOUR_A4, () => 0);
    expect(report.result).toMatchObject({ hits: 4, scorable: 4 });
    expect(ids(report)).toEqual(['clean']);
  });

  it('E2: four A4 quarters at +39 cents → sharp', () => {
    const report = sing(FOUR_A4, () => 39);
    expect(report.result.hits).toBe(4);
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['sharp']);
    expect(advice[0].text).toMatch(/^Your notes were 39 cents sharp on average\. /);
  });

  it('E3: scale in half notes, A4–C5 at −35 cents → high-flat, not flat', () => {
    const report = sing(sequence(C4_TO_C5, 2), (i) => (i >= 5 ? -35 : 0));
    const targets = analysed(report);
    const mean = targets.reduce((s, t) => s + t.centsMedian!, 0) / targets.length;
    expect(Math.round(mean)).toBe(-13);
    expect(targets.every((t) => t.steadiness === undefined)).toBe(true);
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['high-flat']);
    expect(advice[0].text).toMatch(/^High notes \(from A4 up\) were 35 cents flat\. /);
  });

  it('E4: previous pitch held for 0.25 s on D4, G4 and B4 → late', () => {
    const report = sing(sequence(C4_TO_C5, 1), lateOn(C4_TO_C5, [1, 4, 6], 0.25));
    expect(report.result).toMatchObject({ hits: 8, scorable: 8 });
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['late']);
    expect(advice[0].text).toMatch(/^3 of 8 notes started late\. /);
  });

  it('E5: every note 0.25 s late → latency, no late tip', () => {
    const report = sing(sequence(C4_TO_C5, 1), lateOn(C4_TO_C5, [0, 1, 2, 3, 4, 5, 6, 7], 0.25));
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['latency']);
    expect(advice[0].text).toContain('about 250 ms late.');
  });

  it('E6: whole notes gliding 0 → −80 cents → flat and long-sag', () => {
    const report = sing(sequence(ARPEGGIO, 4), (_, s) => -40 * s);
    expect(report.result).toMatchObject({ hits: 4, scorable: 4 });
    for (const t of analysed(report)) {
      expect(t.steadiness!.kind).toBe('sag');
      expect(Math.round(t.steadiness!.drift)).toBe(-36);
    }
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['flat', 'long-sag']);
    expect(advice[0].text).toContain('42 cents flat');
    expect(advice[1].text).toMatch(/^4 of 4 long notes sagged flat\. /);
  });

  it('E7: 5.5 Hz vibrato of ±45 cents is steady → clean', () => {
    const report = sing(sequence(ARPEGGIO, 4), (_, s) => 45 * Math.sin(2 * Math.PI * 5.5 * s));
    for (const t of analysed(report)) {
      expect(t.steadiness!.kind).toBe('steady');
      expect(t.steadiness!.spread).toBeCloseTo(32, -0.5);
    }
    expect(ids(report)).toEqual(['clean']);
  });

  it('E8: 5.5 Hz vibrato of ±90 cents → long-wobble', () => {
    const report = sing(sequence(ARPEGGIO, 4), (_, s) => 90 * Math.sin(2 * Math.PI * 5.5 * s));
    expect(report.result).toMatchObject({ hits: 0, scorable: 4 });
    for (const t of analysed(report)) {
      expect(t.steadiness!.kind).toBe('wobble');
      expect(Math.abs(t.steadiness!.drift)).toBeLessThan(30);
      expect(t.steadiness!.spread).toBeCloseTo(64, -0.5);
    }
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['long-wobble']);
    expect(advice[0].text).toMatch(/^4 of 4 long notes wobbled\. /);
  });

  it('E9: stopped after 3 judgements → too-short', () => {
    const report = sing(FOUR_A4, () => 0, { stopAfterJudged: 3 });
    expect(report.result).toMatchObject({ scorable: 3, completed: false });
    expect(ids(report)).toEqual(['too-short']);
  });

  it('E10: notes 3–4 a whole tone sharp → no-pattern', () => {
    const report = sing(FOUR_A4, (i) => (i >= 2 ? 200 : 0));
    expect(report.result).toMatchObject({ hits: 2, scorable: 4 });
    expect(analysed(report).filter((t) => t.centsMedian !== undefined)).toHaveLength(2);
    expect(ids(report)).toEqual(['no-pattern']);
  });

  it('E11: a report without performance → undefined analysis, no advice', () => {
    const report: RunReport = { ...sing(FOUR_A4, () => 0) };
    delete report.performance;
    expect(analyseRun(report)).toBeUndefined();
    expect(adviseRun(report)).toEqual([]);
  });
});

describe('VC-029 analyseRun metrics', () => {
  it('centsMedian ignores frames more than 100 cents off; undefined below 3 frames', () => {
    // 0.15–0.45 s window: frames before 0.3 s are an octave off, after it +10 cents.
    const report = sing(FOUR_A4, (i, s) => (i === 0 ? (s < 0.3 ? 1200 : 10) : i === 1 ? null : 0));
    const [first, second, third] = analysed(report);
    expect(first.centsMedian).toBeCloseTo(10);
    expect(second.centsMedian).toBeUndefined();
    expect(third.centsMedian).toBeCloseTo(0);
  });

  it('midi: the chord note nearest the median sung pitch', () => {
    const chord = [note(60, 0, 2), { ...note(67, 0, 2), chord: true }];
    const report = sing(chord, () => 690); // sung G4 − 10 cents, 690 cents above C4
    const [target] = analysed(report);
    expect(target.midi).toBe(67);
    expect(target.centsMedian).toBeCloseTo(-10);
  });

  it('entryDelaySec: not for a held repeated pitch; yes after a gap, a new pitch or first', () => {
    const notes = [note(69, 0, 1), note(69, 1, 1), note(69, 3, 1), note(71, 4, 1)];
    const report = sing(notes, () => 0);
    expect(analysed(report).map((t) => t.entryDelaySec)).toEqual([0, undefined, 0, 0]);
  });

  it('entryDelaySec: not for notes shorter than 0.3 s, undefined when never reached', () => {
    const notes = [note(69, 0, 0.5), note(71, 0.5, 0.6), note(72, 1.1, 1)];
    const report = sing(notes, (i) => (i === 2 ? 300 : 0));
    const delays = analysed(report).map((t) => t.entryDelaySec);
    expect(delays[0]).toBeUndefined(); // 0.25 s
    expect(delays[1]).toBeCloseTo(0); // 0.3 s
    expect(delays[2]).toBeUndefined(); // never within 50 cents
  });
});

describe('VC-029 thresholds at their boundaries', () => {
  it.each([
    [-20, ['flat']],
    [-19, ['clean']],
    [20, ['sharp']],
    [19, ['clean']],
  ])('overall mean of %i cents → %j', (cents, expected) => {
    expect(ids(sing(FOUR_A4, () => cents))).toEqual(expected);
  });

  it.each([
    [0.2, ['late']],
    [0.19, ['clean']],
  ])('an entry delay of %f s is late at 0.2 s', (hold, expected) => {
    expect(ids(sing(sequence(C4_TO_C5, 1), lateOn(C4_TO_C5, [1, 4, 6], hold)))).toEqual(expected);
  });

  const FIVE = [60, 62, 64, 65, 67];
  it('latency at 80% of the measured entries (4 of 5), late below (3 of 5)', () => {
    const four = adviseRun(sing(sequence(FIVE, 1), lateOn(FIVE, [1, 2, 3, 4], 0.25)));
    expect(four.map((a) => a.id)).toEqual(['latency']);
    expect(four[0].text).toContain('about 250 ms late.');
    const three = adviseRun(sing(sequence(FIVE, 1), lateOn(FIVE, [1, 2, 3], 0.25)));
    expect(three.map((a) => a.id)).toEqual(['late']);
    expect(three[0].text).toMatch(/^3 of 5 notes/);
  });

  it('latency needs a median delay of 0.2 s', () => {
    const all = [0, 1, 2, 3, 4];
    expect(ids(sing(sequence(FIVE, 1), lateOn(FIVE, all, 0.2)))).toEqual(['latency']);
    expect(ids(sing(sequence(FIVE, 1), lateOn(FIVE, all, 0.19)))).toEqual(['clean']);
  });

  const TEN = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76];
  it('late at 30% of the measured entries (3 of 10), not below (2 of 10)', () => {
    const three = adviseRun(sing(sequence(TEN, 1), lateOn(TEN, [1, 4, 7], 0.25)));
    expect(three.map((a) => a.id)).toEqual(['late']);
    expect(three[0].text).toMatch(/^3 of 10 notes/);
    expect(ids(sing(sequence(TEN, 1), lateOn(TEN, [1, 4], 0.25)))).toEqual(['clean']);
  });

  it('long notes need a judged window of 1.0 s', () => {
    // settle 0.15 s + release 0.05 s: 1.2 s notes have 1.0 s windows, 1.18 s ones 0.98 s.
    const glide: Sung = (_, s) => -40 * s;
    const atLimit = analysed(sing(sequence([60, 64], 2.4), glide));
    expect(atLimit.every((t) => t.steadiness !== undefined)).toBe(true);
    const below = analysed(sing(sequence([60, 64], 2.36), glide));
    expect(below.every((t) => t.steadiness === undefined)).toBe(true);
  });

  it.each([
    [-30, 'sag'],
    [-29, 'steady'],
    [30, 'rise'],
    [29, 'steady'],
  ])('a step of %i cents mid-window drifts → %s', (step, kind) => {
    // Whole notes: window 0.15–1.95 s, middle at 1.05 s.
    const [target] = analysed(sing(sequence([60], 4), (_, s) => (s < 1.05 - 1e-6 ? 0 : step)));
    expect(target.steadiness!.drift).toBeCloseTo(step);
    expect(target.steadiness!.kind).toBe(kind);
  });

  it.each([
    [50, 'wobble'],
    [49, 'steady'],
  ])('alternating ±%i cents (spread %i) → %s', (cents, kind) => {
    const targets = buildTargets(sequence([60], 4), map, { rate: 1 });
    const [{ judgeFromQuarter: from, judgeToQuarter: to }] = targets;
    const step = (to - from) / 40;
    // 20 frames per half, 10 at +cents and 10 at −cents in each: medians 0, no drift.
    const trace = Array.from({ length: 40 }, (_, j) => ({
      quarter: from + (j + 0.5) * step,
      midi: 60 + (j % 2 === 0 ? cents : -cents) / 100,
    }));
    const report: RunReport = {
      result: { hits: 0, scorable: 1, ratio: 0, completed: true, judgements: [] },
      targets,
      fromQuarter: 0,
      performance: { trace, map, rate: 1 },
    };
    const [target] = analysed(report);
    expect(target.steadiness!.drift).toBeCloseTo(0);
    expect(target.steadiness!.spread).toBeCloseTo(cents);
    expect(target.steadiness!.kind).toBe(kind);
  });

  it('high-sharp: A4–C5 at +35 cents, others on pitch → high-sharp, not sharp', () => {
    const advice = adviseRun(sing(sequence(C4_TO_C5, 2), (i) => (i >= 5 ? 35 : 0)));
    expect(advice.map((a) => a.id)).toEqual(['high-sharp']);
    expect(advice[0].text).toMatch(/^High notes \(from A4 up\) were 35 cents sharp\. /);
  });

  it('high notes need to be 20 cents beyond the others: every note at −25 → flat only', () => {
    expect(ids(sing(sequence(C4_TO_C5, 2), () => -25))).toEqual(['flat']);
  });

  it.each([
    [-20, ['high-flat']],
    [-19, ['clean']],
  ])('A4–C5 at %i cents, others on pitch → %j', (cents, expected) => {
    expect(ids(sing(sequence(C4_TO_C5, 2), (i) => (i >= 5 ? cents : 0)))).toEqual(expected);
  });

  it('whole notes gliding 0 → +80 cents → sharp and long-rise', () => {
    const report = sing(sequence(ARPEGGIO, 4), (_, s) => 40 * s);
    expect(analysed(report).every((t) => t.steadiness?.kind === 'rise')).toBe(true);
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['sharp', 'long-rise']);
    expect(advice[1].text).toMatch(/^4 of 4 long notes crept sharp\. /);
  });

  it('2 sagging and 2 wobbling long notes → long-sag (ties go to sag)', () => {
    // Sag glides +42 → −38 cents (median near 0); wobble is ±90 cents of 5.5 Hz vibrato.
    const report = sing(sequence(ARPEGGIO, 4), (i, s) =>
      i < 2 ? 42 - 40 * s : 90 * Math.sin(2 * Math.PI * 5.5 * s),
    );
    const kinds = analysed(report).map((t) => t.steadiness?.kind);
    expect(kinds).toEqual(['sag', 'sag', 'wobble', 'wobble']);
    const advice = adviseRun(report);
    expect(advice.map((a) => a.id)).toEqual(['long-sag']);
    expect(advice[0].text).toMatch(/^4 of 4 long notes sagged flat\. /);
  });

  it('caps advice at two tips (high-flat, flat and long-sag fire; the first two are kept)', () => {
    // Low notes glide 0 → −80 cents; A4, B4 and C5 glide −30 → −100.
    const report = sing(sequence(C4_TO_C5, 4), (i, s) => (i >= 5 ? -30 - 35 * s : -40 * s));
    const targets = analysed(report);
    expect(targets.every((t) => t.steadiness?.kind === 'sag')).toBe(true);
    expect(ids(report)).toEqual(['high-flat', 'flat']);
  });

  it('returns no advice when nothing was scored', () => {
    const sung = sing(FOUR_A4, () => 0);
    // Stopped before the first judged window: no frame was scored.
    const result = createRunScorer(sung.targets).finish(false);
    expect(result.scorable).toBe(0);
    expect(adviseRun({ ...sung, result })).toEqual([]);
  });
});

describe('VC-029 advice texts', () => {
  it.each(Object.keys(ADVICE_TEMPLATES) as AdviceId[])('%s fits in 110 characters', (id) => {
    const text = fillAdvice(ADVICE_TEMPLATES[id], {
      ms: 9999,
      c: 9999,
      n: 9999,
      m: 9999,
      note: 'C#4',
    });
    expect(text).not.toMatch(/[{}]/);
    expect(text.length).toBeLessThanOrEqual(110);
  });
});
