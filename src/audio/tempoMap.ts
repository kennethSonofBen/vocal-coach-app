import type { TempoMark } from '../score/types.ts';

/** Tempo used when a score has no (valid) tempo marks. */
export const DEFAULT_BPM = 120;

export interface TempoSegment {
  /** Quarter where this tempo starts. The first segment always starts at 0. */
  startQuarter: number;
  bpm: number;
  /** Seconds from quarter 0 to `startQuarter`, at rate 1. */
  startSec: number;
}

export interface TempoMap {
  /** Sorted by `startQuarter` (and so by `startSec`); never empty. */
  segments: TempoSegment[];
}

const isValidBpm = (bpm: number) => Number.isFinite(bpm) && bpm > 0;

/**
 * Precomputes tempo segments. Marks with an invalid BPM are ignored; before the first mark,
 * the first mark's BPM applies; with no marks, `DEFAULT_BPM` applies everywhere.
 */
export function buildTempoMap(tempos: TempoMark[]): TempoMap {
  const marks = tempos
    .filter((t) => isValidBpm(t.bpm) && Number.isFinite(t.startQuarter))
    .sort((a, b) => a.startQuarter - b.startQuarter);
  const segments: TempoSegment[] = [
    { startQuarter: 0, bpm: marks[0]?.bpm ?? DEFAULT_BPM, startSec: 0 },
  ];
  for (const mark of marks) {
    const last = segments[segments.length - 1];
    const start = Math.max(0, mark.startQuarter);
    if (start <= last.startQuarter) {
      // Same position as the previous segment: the later mark wins.
      last.bpm = mark.bpm;
      continue;
    }
    const startSec = last.startSec + ((start - last.startQuarter) * 60) / last.bpm;
    segments.push({ startQuarter: start, bpm: mark.bpm, startSec });
  }
  return { segments };
}

function lastSegment(map: TempoMap, isBefore: (s: TempoSegment) => boolean): TempoSegment {
  let found = map.segments[0];
  for (const segment of map.segments) {
    if (!isBefore(segment)) break;
    found = segment;
  }
  return found;
}

/** Seconds from quarter 0 to `quarter`, played at tempo `rate` (2 = twice as fast). */
export function quarterToSeconds(map: TempoMap, quarter: number, rate = 1): number {
  const segment = lastSegment(map, (s) => s.startQuarter <= quarter);
  const seconds = segment.startSec + ((quarter - segment.startQuarter) * 60) / segment.bpm;
  return seconds / rate;
}

/** Inverse of `quarterToSeconds`: the quarter reached `seconds` after quarter 0 at `rate`. */
export function secondsToQuarter(map: TempoMap, seconds: number, rate = 1): number {
  const atRate1 = seconds * rate;
  const segment = lastSegment(map, (s) => s.startSec <= atRate1);
  return segment.startQuarter + ((atRate1 - segment.startSec) * segment.bpm) / 60;
}
