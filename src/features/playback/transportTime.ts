import { quarterToSeconds, type TempoMap } from '../../audio/tempoMap.ts';
import type { Measure } from '../../score/types.ts';

export interface RangeTimes {
  /** Seconds played since the range start, at `rate`. */
  elapsedSec: number;
  /** Seconds the whole range takes at `rate`. */
  totalSec: number;
  /** `elapsedSec / totalSec`, 0 for an empty range. */
  fraction: number;
}

/**
 * Elapsed and total time of the range `fromQuarter`..`toQuarter` at tempo `rate` (VC-038).
 * `position` is clamped to the range; `undefined` means stopped (elapsed 0).
 */
export function rangeTimes(
  map: TempoMap,
  rate: number,
  fromQuarter: number,
  toQuarter: number,
  position: number | undefined,
): RangeTimes {
  const start = quarterToSeconds(map, fromQuarter, rate);
  const totalSec = Math.max(0, quarterToSeconds(map, toQuarter, rate) - start);
  const at =
    position === undefined ? fromQuarter : Math.min(toQuarter, Math.max(fromQuarter, position));
  const elapsedSec = Math.min(totalSec, Math.max(0, quarterToSeconds(map, at, rate) - start));
  return { elapsedSec, totalSec, fraction: totalSec > 0 ? elapsedSec / totalSec : 0 };
}

/** `m:ss`, whole seconds rounded down; negative or not finite → `0:00`. */
export function formatClock(sec: number): string {
  const whole = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const minutes = Math.floor(whole / 60);
  const seconds = whole % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Full screen's loop status: "Loop bars F–T", "Loop whole piece" or "Loop off" (VC-038). An
 * empty field shows the first or last bar number. */
export function loopText(
  loop: boolean,
  fromBar: string,
  toBar: string,
  measures: readonly Measure[],
): string {
  if (!loop) return 'Loop off';
  const from = fromBar.trim();
  const to = toBar.trim();
  if (from === '' && to === '') return 'Loop whole piece';
  const first = measures[0]?.number ?? '';
  const last = measures.at(-1)?.number ?? '';
  return `Loop bars ${from || first}–${to || last}`;
}
