import type { Measure } from '../score/types.ts';
import { quarterToSeconds, secondsToQuarter, type TempoMap } from './tempoMap.ts';

/** "At AudioContext time `contextTime`, the score was at `quarter`, playing at `rate`." */
export interface PlaybackAnchor {
  contextTime: number;
  quarter: number;
  rate: number;
}

/**
 * Score position in quarters at AudioContext time `contextTime`. This is the single playback
 * clock: always derived from the audio clock, never from wall time or animation frames.
 */
export function positionAt(anchor: PlaybackAnchor, map: TempoMap, contextTime: number): number {
  if (contextTime <= anchor.contextTime) return anchor.quarter;
  const anchorSec = quarterToSeconds(map, anchor.quarter, anchor.rate);
  return secondsToQuarter(map, anchorSec + (contextTime - anchor.contextTime), anchor.rate);
}

/** Index of the last measure starting at or before `quarter` (0 before the first one). */
export function measureIndexAt(measures: readonly Measure[], quarter: number): number {
  let index = 0;
  for (let i = 0; i < measures.length; i++) {
    if (measures[i].startQuarter > quarter) break;
    index = i;
  }
  return index;
}
