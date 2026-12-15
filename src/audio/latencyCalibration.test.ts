import { describe, expect, it } from 'vitest';
import { burst, noise, sine } from '../test/signals.ts';
import {
  calibrationClicks,
  createRecording,
  detectOnsets,
  measureLatency,
  MEASURED_FROM,
  offsetFromDelay,
  writeFrame,
} from './latencyCalibration.ts';

describe('calibrationClicks', () => {
  it('returns 10 clicks 0.75 s apart from the start, the first 2 a count-in', () => {
    const clicks = calibrationClicks(3);
    expect(clicks).toHaveLength(10);
    clicks.forEach((t, i) => expect(t).toBeCloseTo(3 + i * 0.75, 10));
    expect(MEASURED_FROM).toBe(2);
  });
});

describe('createRecording / writeFrame', () => {
  const SR = 48000;
  const N = 8192;
  const HOP = 800;
  /** A 2 s sine plus seeded noise. */
  const signal = () => {
    const s = sine(330, SR, { amplitude: 0.3, length: 2 * SR });
    const n = noise(7, { amplitude: 0.05, length: 2 * SR });
    return s.map((v, i) => v + n[i]);
  };

  it('puts each frame where it was read; gaps and the start before the first frame stay uncovered', () => {
    const original = signal();
    const start = 10; // context time of sample 0
    const rec = createRecording(start, 2, SR);
    expect(rec.samples).toHaveLength(2 * SR);
    const expectedCovered = new Uint8Array(2 * SR);
    const frames: { frame: Float32Array; end: number }[] = [];
    // The first frame covers [800, 8992): the start before it is not covered.
    for (let end = N + HOP; end <= 2 * SR + N; end += HOP) {
      const first = end - N;
      // Frames touching 0.8..1.2 s are left out.
      if (end > 0.8 * SR && first < 1.2 * SR) continue;
      const frame = new Float32Array(N);
      for (let k = 0; k < N; k++) frame[k] = first + k < original.length ? original[first + k] : 9;
      frames.push({ frame, end });
      for (let i = Math.max(0, first); i < Math.min(2 * SR, end); i++) expectedCovered[i] = 1;
    }
    for (const { frame, end } of frames) writeFrame(rec, frame, start + end / SR);

    expect([...rec.covered]).toEqual([...expectedCovered]);
    for (let i = 0; i < original.length; i++) {
      if (rec.covered[i]) expect(rec.samples[i]).toBe(original[i]);
    }
    expect(rec.covered.subarray(0, HOP).every((c) => c === 0)).toBe(true);
    expect(rec.covered.subarray(0.8 * SR, 1.2 * SR).every((c) => c === 0)).toBe(true);
    expect(rec.covered[HOP]).toBe(1);

    const samples = rec.samples.slice();
    const covered = rec.covered.slice();
    writeFrame(rec, frames[3].frame, start + frames[3].end / SR);
    expect(rec.samples).toEqual(samples);
    expect(rec.covered).toEqual(covered);
  });

  it('ignores the parts of a frame outside the recording', () => {
    const rec = createRecording(0, 0.01, 1000); // 10 samples
    writeFrame(rec, [1, 2, 3, 4, 5], 0.002); // samples -3..1
    expect([...rec.samples.subarray(0, 3)]).toEqual([4, 5, 0]);
    writeFrame(rec, [1, 2, 3, 4, 5], 0.012); // samples 7..11
    expect([...rec.samples.subarray(7)]).toEqual([1, 2, 3]);
    expect([...rec.covered]).toEqual([1, 1, 0, 0, 0, 0, 0, 1, 1, 1]);
  });
});

describe('detectOnsets', () => {
  const SR = 48000;
  const STARTS = Array.from({ length: 8 }, (_, i) => 1 + i * 0.75);
  /** 7 s: a 0.005 noise floor plus decaying 440 Hz bursts. */
  const bursts = (starts: number[]) => {
    let s = noise(1, { amplitude: 0.005, length: 7 * SR });
    for (const startSec of starts) s = burst(s, SR, { startSec });
    return s;
  };
  const fullRecording = (samples: Float32Array, startTime = 0) => {
    const rec = createRecording(startTime, samples.length / SR, SR);
    writeFrame(rec, samples, startTime + samples.length / SR);
    return rec;
  };

  it('finds 8 bursts within ±3 ms of their start', () => {
    const onsets = detectOnsets(fullRecording(bursts(STARTS)));
    expect(onsets).toHaveLength(8);
    onsets.forEach((o, i) => expect(Math.abs(o - STARTS[i])).toBeLessThanOrEqual(0.003));
  });

  it('returns context times', () => {
    const onsets = detectOnsets(fullRecording(bursts(STARTS), 20));
    expect(onsets).toHaveLength(8);
    onsets.forEach((o, i) => expect(Math.abs(o - 20 - STARTS[i])).toBeLessThanOrEqual(0.003));
  });

  it('does not report a burst that starts inside an uncovered gap', () => {
    const samples = bursts(STARTS);
    const rec = createRecording(0, 7, SR);
    // Everything but 3.20..3.30 s: the burst at 3.25 s starts in the gap.
    writeFrame(rec, samples.subarray(0, 3.2 * SR), 3.2);
    writeFrame(rec, samples.subarray(3.3 * SR), 7);
    const onsets = detectOnsets(rec);
    expect(onsets).toHaveLength(7);
    expect(onsets.some((o) => Math.abs(o - 3.25) < 0.2)).toBe(false);
  });

  it('returns [] for silence and for an empty recording', () => {
    expect(detectOnsets(fullRecording(new Float32Array(2 * SR)))).toEqual([]);
    expect(detectOnsets(createRecording(0, 1, SR))).toEqual([]);
  });

  it('a sound with no quiet before it is not an onset', () => {
    const loud = sine(440, SR, { amplitude: 0.5, length: SR });
    expect(detectOnsets(fullRecording(loud))).toEqual([]);
  });
});

describe('measureLatency', () => {
  const clicks = calibrationClicks(1);
  const measured = clicks.slice(MEASURED_FROM);
  const answers = (delaysMs: number[]) => measured.map((t, i) => t + delaysMs[i] / 1000);

  it('all 8 at +150 ms → ok, 0.150', () => {
    const result = measureLatency(clicks, answers(Array(8).fill(150)));
    expect(result.kind).toBe('ok');
    expect(result.matched).toBe(8);
    if (result.kind === 'ok') expect(result.delaySec).toBeCloseTo(0.15, 9);
  });

  it('the median ignores an outlier', () => {
    const result = measureLatency(clicks, answers([140, 160, 150, 145, 155, 150, 300, 150]));
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.delaySec).toBeCloseTo(0.15, 9);
  });

  it('singing early gives a negative delay', () => {
    const result = measureLatency(clicks, answers(Array(8).fill(-40)));
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.delaySec).toBeCloseTo(-0.04, 9);
  });

  it('only 4 matched → too-few', () => {
    const onsets = answers(Array(8).fill(150)).slice(0, 4);
    expect(measureLatency(clicks, onsets)).toEqual({ kind: 'too-few', matched: 4 });
  });

  it('a wide spread → uneven', () => {
    expect(measureLatency(clicks, answers([50, 250, 60, 240, 70, 230, 80, 220]))).toEqual({
      kind: 'uneven',
      matched: 8,
    });
  });

  it('ignores onsets near the count-in clicks and takes the first onset per click', () => {
    const onsets = [clicks[0] + 0.15, clicks[1] + 0.15, ...answers(Array(8).fill(100))]
      .flatMap((o) => [o, o + 0.05])
      .sort((a, b) => a - b);
    const result = measureLatency(clicks, onsets);
    expect(result.kind).toBe('ok');
    expect(result.matched).toBe(8);
    if (result.kind === 'ok') expect(result.delaySec).toBeCloseTo(0.1, 9);
  });

  it('pairs only onsets inside [t - 0.25, t + 0.45)', () => {
    const outside = measured.map((t, i) => (i < 4 ? t + 0.45 : t - 0.251));
    expect(measureLatency(clicks, outside).matched).toBe(0);
    const edge = measured.map((t) => t - 0.25);
    expect(measureLatency(clicks, edge).matched).toBe(8);
  });
});

describe('offsetFromDelay', () => {
  it.each([
    [0.15, 0.03, 120],
    [0.15, 0, 150],
    [0.004, 0.03, -30],
    [0.9, 0, 500],
    [-0.4, 0, -200],
    [0.03, 0.03, 0],
  ])('(%s, %s) → %s', (delay, context, expected) => {
    expect(offsetFromDelay(delay, context)).toBe(expected);
  });
});
