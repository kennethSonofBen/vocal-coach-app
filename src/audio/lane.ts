// Geometry of the pitch lane (VC-022): target notes as bars and the sung pitch as a line, in a
// fixed 800 × 280 viewBox. Pure: no React, no DOM.
import type { Measure, Note } from '../score/types.ts';
import { midiToNoteName } from './notes.ts';
import type { ScoringTarget } from './scoring.ts';

export const LANE_WIDTH = 800;
export const LANE_HEIGHT = 280;
/** Top and bottom of the band the notes are drawn in. */
export const PLOT_TOP = 20;
export const PLOT_BOTTOM = 240;
/** Bottom of the area lines (playhead, barlines) and clamped points may use. */
export const PLOT_LIMIT = 250;
/** Vertical centre of the bar labels. */
export const BAR_LABEL_Y = 264;
/** Where the playhead sits, as a fraction of the width. */
export const PLAYHEAD = 470 / 800;

export interface LaneRange {
  low: number;
  high: number;
}

export interface LaneWindow {
  from: number;
  to: number;
}

export type LaneMode = 'scroll' | 'page';

export type BarStatus = 'hit' | 'miss' | 'upcoming' | 'unscored';

export interface LaneBar {
  startQuarter: number;
  endQuarter: number;
  midi: number;
  status: BarStatus;
}

/** One sung pitch: latency-corrected score position and fractional MIDI (null: no pitch). */
export interface TracePoint {
  quarter: number;
  midi: number | null;
}

const MIN_SPAN = 12;
const DEFAULT_WIDTH = 10;
const MAX_TRACE_GAP = 0.5;
const LIVE_TOLERANCE = 0.5;
const LABEL_MIN_GAP = 16;

/** Pitch span shown: two semitones of margin, widened to at least an octave. */
export function laneRange(midis: number[]): LaneRange {
  if (midis.length === 0) return { low: 60, high: 72 };
  let low = Math.min(...midis) - 2;
  let high = Math.max(...midis) + 2;
  let below = true;
  while (high - low < MIN_SPAN) {
    if (below) low--;
    else high++;
    below = !below;
  }
  return { low, high };
}

/** Visible width in quarters: 2.5 of the most common bar length. */
export function laneWidth(measures: Pick<Measure, 'durationQuarter'>[]): number {
  const counts = new Map<number, number>();
  for (const { durationQuarter } of measures) {
    counts.set(durationQuarter, (counts.get(durationQuarter) ?? 0) + 1);
  }
  // Map keeps insertion order, so a strict `>` leaves ties with the length that occurs first.
  let best: number | undefined;
  let bestCount = 0;
  for (const [duration, count] of counts) {
    if (count > bestCount) {
      best = duration;
      bestCount = count;
    }
  }
  return best === undefined ? DEFAULT_WIDTH : 2.5 * best;
}

/** The visible span of quarters for the playhead at `position`. */
export function laneWindow(position: number, mode: LaneMode, width: number): LaneWindow {
  const lead = PLAYHEAD * width;
  let from: number;
  if (mode === 'scroll') {
    from = position - lead;
  } else {
    const step = width - lead;
    from = Math.floor(position / step) * step - lead;
  }
  return { from, to: from + width };
}

export function laneX(quarter: number, { from, to }: LaneWindow): number {
  return ((quarter - from) / (to - from)) * LANE_WIDTH;
}

export function laneY(midi: number, { low, high }: LaneRange): number {
  const y = PLOT_TOP + ((high - midi) * (PLOT_BOTTOM - PLOT_TOP)) / (high - low);
  return Math.min(PLOT_LIMIT, Math.max(0, y));
}

export interface LaneBarsOptions {
  /** Quarter of the newest trace point (-Infinity when none). */
  heardUpTo: number;
  running: boolean;
}

/** One bar per target and pitch, with its status. `judgements` maps a target index to `hit`. */
export function laneBars(
  targets: ScoringTarget[],
  judgements: ReadonlyMap<number, boolean>,
  { heardUpTo, running }: LaneBarsOptions,
): LaneBar[] {
  return targets.flatMap((target, index) => {
    const hit = judgements.get(index);
    const status: BarStatus =
      hit !== undefined
        ? hit
          ? 'hit'
          : 'miss'
        : running && target.judgeToQuarter > heardUpTo
          ? 'upcoming'
          : 'unscored';
    return target.midis.map((midi) => ({
      startQuarter: target.startQuarter,
      endQuarter: target.endQuarter,
      midi,
      status,
    }));
  });
}

/** The part's notes as upcoming bars, shown before the first run. */
export function previewBars(notes: Pick<Note, 'midi' | 'startQuarter' | 'durationQuarter'>[]) {
  return notes
    .filter((n) => n.durationQuarter > 0)
    .map((n): LaneBar => ({
      startQuarter: n.startQuarter,
      endQuarter: n.startQuarter + n.durationQuarter,
      midi: n.midi,
      status: 'upcoming',
    }));
}

/** Index of the upcoming bar the newest point sings on pitch (a display hint), or -1. */
export function liveBarIndex(bars: LaneBar[], newest: TracePoint | undefined): number {
  if (!newest || newest.midi === null) return -1;
  const midi = newest.midi;
  return bars.findIndex(
    (bar) =>
      bar.status === 'upcoming' &&
      bar.startQuarter <= newest.quarter &&
      newest.quarter < bar.endQuarter &&
      Math.abs(midi - bar.midi) <= LIVE_TOLERANCE,
  );
}

/** The trace up to `position` as polyline point strings, split at silences, gaps and jumps back. */
export function traceSegments(
  trace: TracePoint[],
  window: LaneWindow,
  range: LaneRange,
  position: number,
): string[] {
  const segments: { quarter: number; midi: number }[][] = [];
  let current: { quarter: number; midi: number }[] = [];
  let previous: TracePoint | undefined;
  for (const point of trace) {
    if (point.quarter > position) {
      previous = point;
      continue;
    }
    const breaks =
      point.midi === null ||
      (previous !== undefined &&
        (previous.midi === null ||
          point.quarter - previous.quarter > MAX_TRACE_GAP ||
          point.quarter < previous.quarter));
    if (breaks && current.length > 0) {
      segments.push(current);
      current = [];
    }
    if (point.midi !== null) current.push({ quarter: point.quarter, midi: point.midi });
    previous = point;
  }
  if (current.length > 0) segments.push(current);

  return segments
    .map((segment) => {
      const first = segment.findIndex((p) => p.quarter >= window.from);
      if (first === -1) return [];
      const kept = segment.slice(Math.max(0, first - 1)).filter((p) => p.quarter <= window.to);
      return kept;
    })
    .filter((segment) => segment.length >= 2)
    .map((segment) =>
      segment.map((p) => `${laneX(p.quarter, window)},${laneY(p.midi, range)}`).join(' '),
    );
}

export interface PitchLabel {
  midi: number;
  y: number;
  text: string;
}

/** Labels for the distinct pitches, high to low, skipping any closer than 16 to the last. */
export function pitchLabels(midis: number[], range: LaneRange): PitchLabel[] {
  const distinct = [...new Set(midis)].sort((a, b) => b - a);
  const labels: PitchLabel[] = [];
  for (const midi of distinct) {
    const y = laneY(midi, range);
    const last = labels.at(-1);
    if (last && y - last.y < LABEL_MIN_GAP) continue;
    labels.push({ midi, y, text: midiToNoteName(midi).replace('#', '♯') });
  }
  return labels;
}

export interface BarLine {
  x: number;
  text: string;
}

/** A barline and label for each measure that starts inside the window. */
export function barLines(
  measures: Pick<Measure, 'number' | 'startQuarter'>[],
  window: LaneWindow,
): BarLine[] {
  return measures
    .filter((m) => window.from <= m.startQuarter && m.startQuarter < window.to)
    .map((m) => ({ x: laneX(m.startQuarter, window), text: `Bar ${m.number}` }));
}
