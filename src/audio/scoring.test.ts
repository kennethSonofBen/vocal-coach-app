import { describe, expect, it } from 'vitest';
import type { Note } from '../score/types.ts';
import {
  buildTargets,
  createRunScorer,
  isOnPitch,
  latencySeconds,
  type ScoringTarget,
} from './scoring.ts';
import { buildTempoMap } from './tempoMap.ts';

const note = (midi: number, startQuarter: number, durationQuarter: number, voice = '1'): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice,
  staff: 1,
  chord: false,
  lyrics: [],
});

const map120 = buildTempoMap([{ startQuarter: 0, bpm: 120 }]);
const at = (cents: number, midi = 69) => 440 * 2 ** ((midi - 69 + cents / 100) / 12);

describe('buildTargets', () => {
  it('monophonic: one target per note, rests make none, zero durations ignored', () => {
    const targets = buildTargets(
      [note(60, 0, 1), note(62, 1, 1), note(64, 3, 1), note(65, 5, 0)],
      map120,
      { rate: 1 },
    );
    expect(targets.map((t) => [t.startQuarter, t.endQuarter, t.midis])).toEqual([
      [0, 1, [60]],
      [1, 2, [62]],
      [3, 4, [64]],
    ]);
  });

  it('a chord gives one target with sorted, deduplicated MIDI numbers', () => {
    const targets = buildTargets(
      [note(67, 0, 2), note(60, 0, 2), note(64, 0, 2), note(60, 0, 2)],
      map120,
      { rate: 1 },
    );
    expect(targets).toHaveLength(1);
    expect(targets[0].midis).toEqual([60, 64, 67]);
  });

  it('two voices are split at every onset; a held note counts in every slice', () => {
    const targets = buildTargets(
      [note(72, 0, 2, '1'), note(69, 0, 1, '2'), note(67, 1, 1, '2')],
      map120,
      { rate: 1 },
    );
    expect(targets.map((t) => [t.startQuarter, t.endQuarter, t.midis])).toEqual([
      [0, 1, [69, 72]],
      [1, 2, [67, 72]],
    ]);
  });

  it('judged window: settle and release, capped, and at another rate', () => {
    const [quarter] = buildTargets([note(69, 0, 1)], map120, { rate: 1 });
    expect(quarter.judgeFromQuarter).toBeCloseTo(0.3);
    expect(quarter.judgeToQuarter).toBeCloseTo(0.9);
    const [eighth] = buildTargets([note(69, 0, 0.5)], map120, { rate: 1 });
    expect(eighth.judgeFromQuarter).toBeCloseTo(0.15);
    expect(eighth.judgeToQuarter).toBeCloseTo(0.45);
    const [slow] = buildTargets([note(69, 0, 1)], map120, { rate: 0.5 });
    expect(slow.judgeFromQuarter).toBeCloseTo(0.15);
    expect(slow.judgeToQuarter).toBeCloseTo(0.95);
  });

  it('fromQuarter excludes targets starting before it', () => {
    const targets = buildTargets([note(60, 0, 1), note(62, 1, 1), note(64, 2, 1)], map120, {
      rate: 1,
      fromQuarter: 2,
    });
    expect(targets.map((t) => t.startQuarter)).toEqual([2]);
  });
});

describe('isOnPitch', () => {
  it('matches within ±50 cents of any sounding note', () => {
    expect(isOnPitch(440, [69])).toBe(true);
    expect(isOnPitch(at(49), [69])).toBe(true);
    expect(isOnPitch(at(51), [69])).toBe(false);
    expect(isOnPitch(880, [69])).toBe(false);
    expect(isOnPitch(440, [60, 69])).toBe(true);
    expect(isOnPitch(null, [69])).toBe(false);
  });
});

/** One target, A4, judged over quarters [1, 2); the full note spans [0, 3). */
const target: ScoringTarget = {
  startQuarter: 0,
  endQuarter: 3,
  judgeFromQuarter: 1,
  judgeToQuarter: 2,
  midis: [69],
};

/** Feeds `frequencies` evenly across the judged window of `target`, then one frame past it. */
function scoreOne(frequencies: (number | null)[]) {
  const scorer = createRunScorer([target]);
  frequencies.forEach((f, i) => scorer.add(1 + i / frequencies.length, f));
  return scorer.add(2.5, null);
}

const repeat = <T>(value: T, n: number): T[] => Array.from({ length: n }, () => value);

describe('createRunScorer', () => {
  it.each([
    ['10 on-pitch frames', repeat(440, 10), true],
    ['5 on / 5 off', [...repeat(440, 5), ...repeat(at(100), 5)], true],
    ['4 on / 6 off', [...repeat(440, 4), ...repeat(at(100), 6)], false],
    ['10 silent frames', repeat(null, 10), false],
    ['30 cents sharp', repeat(at(30), 10), true],
    ['60 cents flat', repeat(at(-60), 10), false],
  ])('%s', (_, frequencies, hit) => {
    const [judgement] = scoreOne(frequencies);
    expect(judgement).toMatchObject({ targetIndex: 0, hit, frames: 10 });
  });

  it('frames in the settle window are ignored', () => {
    const scorer = createRunScorer([target]);
    for (let q = 0; q < 1; q += 0.1) scorer.add(q, 440);
    for (let q = 1; q < 2; q += 0.1) scorer.add(q, null);
    expect(scorer.add(2, null)).toEqual([
      { targetIndex: 0, hit: false, onPitchFrames: 0, frames: 10 },
    ]);
  });

  it('returns each judgement once, in order, when its window ends', () => {
    const second = { ...target, startQuarter: 3, judgeFromQuarter: 4, judgeToQuarter: 5 };
    const scorer = createRunScorer([target, second]);
    expect(scorer.add(1.5, 440)).toEqual([]);
    expect(scorer.add(4.5, 440).map((j) => j.targetIndex)).toEqual([0]);
    expect(scorer.add(4.6, 440)).toEqual([]);
    expect(scorer.add(6, 440).map((j) => j.targetIndex)).toEqual([1]);
  });

  it('live() reports the latest frame inside a window', () => {
    const scorer = createRunScorer([target]);
    expect(scorer.live()).toBeUndefined();
    scorer.add(1.2, 440);
    expect(scorer.live()).toEqual({ targetIndex: 0, onPitch: true });
    scorer.add(1.3, null);
    expect(scorer.live()).toEqual({ targetIndex: 0, onPitch: false });
    scorer.add(2.5, 440);
    expect(scorer.live()).toBeUndefined();
  });

  const five = Array.from({ length: 5 }, (_, i) => ({
    startQuarter: i,
    endQuarter: i + 1,
    judgeFromQuarter: i + 0.2,
    judgeToQuarter: i + 0.8,
    midis: [69],
  }));

  it('finish(true): 4 sung, 1 silent → 4 of 5', () => {
    const scorer = createRunScorer(five);
    for (let i = 0; i < 5; i++) scorer.add(i + 0.5, i === 2 ? null : 440);
    expect(scorer.finish(true)).toMatchObject({
      hits: 4,
      scorable: 5,
      ratio: 0.8,
      completed: true,
    });
  });

  it('a target with no frames is not scorable; 0 scorable gives ratio 0', () => {
    const scorer = createRunScorer(five);
    scorer.add(0.5, 440);
    expect(scorer.finish(true)).toMatchObject({ hits: 1, scorable: 1, ratio: 1 });
    expect(createRunScorer(five).finish(true)).toMatchObject({ hits: 0, scorable: 0, ratio: 0 });
  });

  it('finish(false) drops targets whose window had not ended', () => {
    const scorer = createRunScorer(five);
    scorer.add(0.5, 440);
    scorer.add(1.5, 440); // window [1.2, 1.8) still open
    const result = scorer.finish(false);
    expect(result).toMatchObject({ hits: 1, scorable: 1, completed: false });
    expect(result.judgements.map((j) => j.targetIndex)).toEqual([0]);
  });
});

describe('latencySeconds', () => {
  const window = 2048 / 48000;
  it('uses outputLatency, then baseLatency, plus half a window and the user offset', () => {
    const base = { analysisWindowSec: window, userOffsetMs: 0 };
    expect(latencySeconds({ ...base, outputLatency: 0.04, baseLatency: 0.01 })).toBeCloseTo(
      0.06133,
      4,
    );
    expect(latencySeconds({ ...base, baseLatency: 0.01 })).toBeCloseTo(0.03133, 4);
    expect(latencySeconds({ ...base, userOffsetMs: 100 })).toBeCloseTo(0.12133, 4);
  });

  it('treats non-finite or negative latencies as absent', () => {
    const base = { analysisWindowSec: 0, userOffsetMs: 0 };
    expect(latencySeconds({ ...base, outputLatency: NaN, baseLatency: 0.01 })).toBeCloseTo(0.01);
    expect(latencySeconds({ ...base, outputLatency: -1, baseLatency: Infinity })).toBe(0);
  });
});

// Additional acceptance-criterion tests (test-writer). Names start with the criterion they cover.
describe('VC-011 AC targets: buildTargets', () => {
  it('AC targets: returns full ScoringTarget objects sorted by start, whatever the input order', () => {
    const targets = buildTargets([note(64, 2, 1), note(60, 0, 1), note(62, 1, 1)], map120, {
      rate: 1,
    });
    expect(targets.map((t) => t.startQuarter)).toEqual([0, 1, 2]);
    expect(Object.keys(targets[0]).sort()).toEqual(
      ['endQuarter', 'judgeFromQuarter', 'judgeToQuarter', 'midis', 'startQuarter'].sort(),
    );
    expect(targets[1]).toMatchObject({ startQuarter: 1, endQuarter: 2, midis: [62] });
  });

  it('AC targets: notes with zero or negative duration are ignored; no notes → no targets', () => {
    expect(buildTargets([note(60, 0, 0), note(62, 1, -1)], map120, { rate: 1 })).toEqual([]);
    expect(buildTargets([], map120, { rate: 1 })).toEqual([]);
  });

  it('AC monophonic: a rest between notes makes no target, and the note before ends at its own end', () => {
    // C4 [0,1), rest [1,2), D4 [2,3)
    const targets = buildTargets([note(60, 0, 1), note(62, 2, 1)], map120, { rate: 1 });
    expect(targets.map((t) => [t.startQuarter, t.endQuarter, t.midis])).toEqual([
      [0, 1, [60]],
      [2, 3, [62]],
    ]);
  });

  it('AC judged window: explicit settle/release options are honoured', () => {
    // 120 BPM: 1 quarter = 0.5 s. settle 0.1 s = 0.2 q (under 30% cap), release 0 s.
    const [t] = buildTargets([note(69, 0, 1)], map120, { rate: 1, settleSec: 0.1, releaseSec: 0 });
    expect(t.judgeFromQuarter).toBeCloseTo(0.2);
    expect(t.judgeToQuarter).toBeCloseTo(1);
  });

  it('AC judged window: windows of a later note are offset by its start', () => {
    const [, second] = buildTargets([note(69, 0, 1), note(69, 1, 1)], map120, { rate: 1 });
    expect(second.judgeFromQuarter).toBeCloseTo(1.3);
    expect(second.judgeToQuarter).toBeCloseTo(1.9);
  });

  it('AC fromQuarter: a target starting exactly at fromQuarter is kept', () => {
    const targets = buildTargets([note(60, 1, 1), note(62, 2, 2), note(64, 4, 1)], map120, {
      rate: 1,
      fromQuarter: 2,
    });
    expect(targets.map((t) => [t.startQuarter, t.midis])).toEqual([
      [2, [62]],
      [4, [64]],
    ]);
  });
});

describe('VC-011 AC pitch match: isOnPitch', () => {
  it('AC pitch match: exactly the spec examples', () => {
    expect(isOnPitch(440, [69])).toBe(true);
    expect(isOnPitch(440 * 2 ** (49 / 1200), [69])).toBe(true);
    expect(isOnPitch(440 * 2 ** (51 / 1200), [69])).toBe(false);
    expect(isOnPitch(440 * 2 ** (-49 / 1200), [69])).toBe(true);
    expect(isOnPitch(440 * 2 ** (-51 / 1200), [69])).toBe(false);
    expect(isOnPitch(220, [69])).toBe(false);
  });

  it('AC pitch match: empty midis or nonsense frequencies are never on pitch', () => {
    expect(isOnPitch(440, [])).toBe(false);
    expect(isOnPitch(0, [69])).toBe(false);
    expect(isOnPitch(-440, [69])).toBe(false);
    expect(isOnPitch(NaN, [69])).toBe(false);
  });

  it('AC pitch match: a custom tolerance is respected', () => {
    expect(isOnPitch(at(30), [69], 20)).toBe(false);
    expect(isOnPitch(at(15), [69], 20)).toBe(true);
  });
});

describe('VC-011 AC run scorer: add / frames / judgements', () => {
  /** Two A4 targets: judged [0.2, 0.8) and [2.2, 2.8); a rest [1, 2) between them. */
  const two: ScoringTarget[] = [
    { startQuarter: 0, endQuarter: 1, judgeFromQuarter: 0.2, judgeToQuarter: 0.8, midis: [69] },
    { startQuarter: 2, endQuarter: 3, judgeFromQuarter: 2.2, judgeToQuarter: 2.8, midis: [69] },
  ];

  it('AC add: frames in onset, release and rest regions are ignored', () => {
    const scorer = createRunScorer(two);
    scorer.add(0.1, null); // onset settle of target 0: ignored
    scorer.add(0.5, 440); // judged
    scorer.add(0.9, null); // release trim: ignored (also finalises target 0)
    scorer.add(1.5, null); // rest
    const result = scorer.finish(true);
    expect(result.judgements).toEqual([{ targetIndex: 0, hit: true, onPitchFrames: 1, frames: 1 }]);
  });

  it('AC add: a judgement becomes final exactly when quarter reaches judgeToQuarter', () => {
    const scorer = createRunScorer(two);
    scorer.add(0.5, 440);
    expect(scorer.add(0.79, 440)).toEqual([]);
    expect(scorer.add(0.8, 440)).toEqual([
      { targetIndex: 0, hit: true, onPitchFrames: 2, frames: 2 },
    ]);
  });

  it('AC add: a judgement is returned once only, even when later frames fall in its window', () => {
    const scorer = createRunScorer(two);
    scorer.add(0.5, null);
    expect(scorer.add(1, null)).toHaveLength(1);
    // out-of-order frame back inside the already-judged window: ignored
    expect(scorer.add(0.5, 440)).toEqual([]);
    expect(scorer.add(3, null)).toEqual([]); // target 1 has no frames → no judgement
    expect(scorer.finish(true).judgements).toEqual([
      { targetIndex: 0, hit: false, onPitchFrames: 0, frames: 1 },
    ]);
  });

  it('AC hit rule: on-pitch during settle only, silent in the judged window → miss', () => {
    const [t] = buildTargets([note(69, 0, 1)], map120, { rate: 1 }); // judged [0.3, 0.9)
    const scorer = createRunScorer([t]);
    for (let q = 0; q < 0.3; q += 0.02) scorer.add(q, 440);
    for (let q = 0.3; q < 0.9; q += 0.02) scorer.add(q, null);
    const [j] = scorer.add(1, null);
    expect(j).toMatchObject({ hit: false, onPitchFrames: 0 });
    expect(j.frames).toBeGreaterThan(0);
  });

  it('AC hit rule: hitRatio option changes the threshold', () => {
    const scorer = createRunScorer([target], { hitRatio: 0.8 });
    for (let i = 0; i < 10; i++) scorer.add(1 + i / 10, i < 7 ? 440 : null);
    expect(scorer.add(2, null)[0]).toMatchObject({ hit: false, onPitchFrames: 7, frames: 10 });
  });

  it('AC hit rule: toleranceCents option changes what counts as on pitch', () => {
    const scorer = createRunScorer([target], { toleranceCents: 20 });
    for (let i = 0; i < 10; i++) scorer.add(1 + i / 10, at(30));
    expect(scorer.add(2, null)[0]).toMatchObject({ hit: false, onPitchFrames: 0 });
  });

  it('AC hit rule: a chord target is hit by singing any of its notes', () => {
    const chord = { ...target, midis: [60, 64, 69] };
    const scorer = createRunScorer([chord]);
    for (let i = 0; i < 10; i++) scorer.add(1 + i / 10, at(0, 64));
    expect(scorer.add(2, null)[0]).toMatchObject({ hit: true });
  });

  it('AC unscorable: a zero-frame target between two sung ones is neither a hit nor counted', () => {
    const three: ScoringTarget[] = [0, 1, 2].map((i) => ({
      startQuarter: i,
      endQuarter: i + 1,
      judgeFromQuarter: i + 0.2,
      judgeToQuarter: i + 0.8,
      midis: [69],
    }));
    const scorer = createRunScorer(three);
    scorer.add(0.5, 440);
    scorer.add(2.5, 440); // nothing during target 1 (e.g. tab throttled)
    const result = scorer.finish(true);
    expect(result).toMatchObject({ hits: 2, scorable: 2, ratio: 1 });
    expect(result.judgements.map((j) => j.targetIndex)).toEqual([0, 2]);
  });

  it('AC live: undefined after a frame in a release trim or rest', () => {
    const scorer = createRunScorer(two);
    scorer.add(0.5, 440);
    expect(scorer.live()).toEqual({ targetIndex: 0, onPitch: true });
    scorer.add(0.85, 440); // release trim
    expect(scorer.live()).toBeUndefined();
    scorer.add(2.5, at(100));
    expect(scorer.live()).toEqual({ targetIndex: 1, onPitch: false });
    scorer.add(1.5, 440); // (late) frame in the rest
    expect(scorer.live()).toBeUndefined();
  });
});

describe('VC-011 AC finish', () => {
  const five: ScoringTarget[] = Array.from({ length: 5 }, (_, i) => ({
    startQuarter: i,
    endQuarter: i + 1,
    judgeFromQuarter: i + 0.2,
    judgeToQuarter: i + 0.8,
    midis: [69],
  }));

  it('AC finish: spec example (5 targets, 4 sung, 1 silent) with many frames each', () => {
    const scorer = createRunScorer(five);
    for (let i = 0; i < 5; i++) {
      for (let k = 0; k < 10; k++) scorer.add(i + 0.2 + k * 0.05, i === 3 ? null : 440);
    }
    const result = scorer.finish(true);
    expect(result).toMatchObject({ hits: 4, scorable: 5, ratio: 0.8, completed: true });
    expect(result.judgements.map((j) => [j.targetIndex, j.hit])).toEqual([
      [0, true],
      [1, true],
      [2, true],
      [3, false],
      [4, true],
    ]);
  });

  it('AC finish: completed=true judges the last target even though its window has not ended', () => {
    const scorer = createRunScorer(five);
    scorer.add(4.5, 440);
    expect(scorer.finish(true)).toMatchObject({ hits: 1, scorable: 1, ratio: 1 });
  });

  it('AC finish: completed=false keeps a target whose window ended exactly at the last quarter', () => {
    const scorer = createRunScorer(five);
    scorer.add(0.5, 440);
    scorer.add(1.5, null);
    scorer.add(1.8, null); // == judgeToQuarter of target 1
    scorer.add(2.5, 440); // window [2.2, 2.8) still open → dropped
    const result = scorer.finish(false);
    expect(result).toMatchObject({ hits: 1, scorable: 2, ratio: 0.5, completed: false });
    expect(result.judgements.map((j) => j.targetIndex)).toEqual([0, 1]);
  });

  it('AC finish: ratio is 0 when nothing is scorable, for stopped runs too', () => {
    expect(createRunScorer(five).finish(false)).toEqual({
      hits: 0,
      scorable: 0,
      ratio: 0,
      completed: false,
      judgements: [],
    });
    expect(createRunScorer([]).finish(true)).toMatchObject({ hits: 0, scorable: 0, ratio: 0 });
  });
});

describe('VC-011 AC latency: latencySeconds', () => {
  const analysisWindowSec = 2048 / 48000;
  it('AC latency: spec examples', () => {
    expect(
      latencySeconds({
        outputLatency: 0.04,
        baseLatency: 0.01,
        analysisWindowSec,
        userOffsetMs: 0,
      }),
    ).toBeCloseTo(0.04 + 0.02133, 4);
    expect(latencySeconds({ baseLatency: 0.01, analysisWindowSec, userOffsetMs: 0 })).toBeCloseTo(
      0.01 + 0.02133,
      4,
    );
    expect(latencySeconds({ analysisWindowSec, userOffsetMs: 100 })).toBeCloseTo(0.12133, 4);
  });

  it('AC latency: a negative user offset is subtracted; outputLatency 0 is used, not skipped', () => {
    expect(
      latencySeconds({
        outputLatency: 0,
        baseLatency: 0.5,
        analysisWindowSec: 0,
        userOffsetMs: -50,
      }),
    ).toBeCloseTo(-0.05);
  });

  it('AC latency: a negative outputLatency falls back to baseLatency', () => {
    expect(
      latencySeconds({
        outputLatency: -0.1,
        baseLatency: 0.01,
        analysisWindowSec: 0,
        userOffsetMs: 0,
      }),
    ).toBeCloseTo(0.01);
  });
});

describe('VC-014 buildTargets: toQuarter', () => {
  it('a range of one 4-note bar gives 4 targets', () => {
    const notes = Array.from({ length: 12 }, (_, i) => note(60 + i, i, 1));
    const targets = buildTargets(notes, map120, { rate: 1, fromQuarter: 4, toQuarter: 8 });
    expect(targets.map((t) => t.startQuarter)).toEqual([4, 5, 6, 7]);
  });

  it('cuts target ends to toQuarter', () => {
    const targets = buildTargets([note(60, 0, 4)], map120, { rate: 1, toQuarter: 2 });
    expect(targets).toHaveLength(1);
    expect(targets[0].endQuarter).toBe(2);
    expect(targets[0].judgeToQuarter).toBeLessThan(2);
  });
});
