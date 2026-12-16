// Breath points of a part (VC-039): breath marks and caesuras, rests, lyric punctuation, and a
// phrase-end guess when a stretch is too long without any. Pure: no React, no DOM.
import { quarterToSeconds, type TempoMap } from '../audio/tempoMap.ts';
import type { Syllable } from './lyrics.ts';
import type { Measure, Note } from './types.ts';

export type BreathSource = 'mark' | 'rest' | 'punctuation' | 'phrase';

export interface BreathPoint {
  /** Start of the breath: the end of the last note (rest), or the start of the time taken from it. */
  fromQuarter: number;
  /** Where singing resumes: the start of the next sounding note. */
  toQuarter: number;
  source: BreathSource;
  /** Index in `syllables` of the syllable sung just before the breath, or -1. */
  afterSyllable: number;
  /** The cue shows for cueFromQuarter <= position < cueToQuarter: "Breathe next" during the beat
   * before `fromQuarter`, then "Breathe" during the breath itself (see `breathCuePhase`). */
  cueFromQuarter: number;
  cueToQuarter: number;
}

/** Shortest gap that counts as a rest, in quarters. */
export const MIN_REST_QUARTERS = 0.25;
/** Time taken from the note before a breath, in quarters. */
export const STEAL_QUARTERS = 0.5;
/** Singing needed (seconds at score tempo) before a comma breath is kept. */
export const COMMA_MIN_SECONDS = 3;
/** Longest stretch (seconds at score tempo) before the phrase fallback runs. */
export const PHRASE_MAX_SECONDS = 7;
/** Share of a stretch kept clear at each end by the phrase fallback. */
export const PHRASE_EDGE = 0.2;

const CLOSING = /[’'"”)\]»]+$/u;
const OPENING = /^[‘'"“([«¡¿]+/u;
const STRONG = /[.;:!?…]$/u;
const WEAK = /[,—–]$/u;

/** The kind of punctuation a lyric ends in, after closing quotes and brackets. */
export function punctuation(text: string): 'strong' | 'weak' | undefined {
  const bare = text.replace(CLOSING, '');
  if (STRONG.test(bare)) return 'strong';
  if (WEAK.test(bare)) return 'weak';
  return undefined;
}

/** A capitalised word that may start a line: not "I" (or "I’m", "I'll"). */
export function capitalised(text: string): boolean {
  const bare = text.replace(OPENING, '');
  return /^\p{Lu}/u.test(bare) && !/^I(?!\p{L})/u.test(bare);
}

/** The measure containing `quarter` (the last one starting at or before it). */
function measureAt(measures: Measure[], quarter: number): Measure | undefined {
  let found: Measure | undefined;
  for (const m of measures) {
    if (m.startQuarter <= quarter) found = m;
    else break;
  }
  return found;
}

/** One beat in quarters at `quarter`: 4 / beatType, ×3 in compound metres, 1 without a time. */
export function beatAt(measures: Measure[], quarter: number): number {
  const time = measureAt(measures, quarter)?.timeSignature;
  if (!time || !(time.beatType > 0)) return 1;
  const beat = 4 / time.beatType;
  return time.beatType >= 8 && [6, 9, 12].includes(time.beats) ? beat * 3 : beat;
}

interface Boundary {
  onset: number;
  nextOnset: number;
  /** min(end, nextOnset): where the breath ends at the latest. */
  at: number;
  /** nextOnset − end. */
  gap: number;
  afterSyllable: number;
  wordEnd: boolean;
  lineStart: boolean;
  /** Length of the syllable (or note) before the boundary, in quarters. */
  previousLength: number;
  /** Ends a syllable with weak punctuation that was dropped by the comma spacing. */
  droppedWeak: boolean;
  source?: BreathSource;
}

/** The breath span (from, to) at a boundary. */
function span(b: Boundary): { from: number; to: number } {
  if (b.gap >= MIN_REST_QUARTERS) return { from: b.nextOnset - b.gap, to: b.nextOnset };
  return { from: b.at - Math.min(STEAL_QUARTERS, (b.at - b.onset) / 2), to: b.at };
}

/** Phrase candidates' order: line start, dropped comma, longer syllable, nearer the middle, earlier. */
function better(a: Boundary, b: Boundary, mid: number): boolean {
  if (a.lineStart !== b.lineStart) return a.lineStart;
  if (a.droppedWeak !== b.droppedWeak) return a.droppedWeak;
  if (a.previousLength !== b.previousLength) return a.previousLength > b.previousLength;
  const da = Math.abs(a.at - mid);
  const db = Math.abs(b.at - mid);
  if (da !== db) return da < db;
  return a.at < b.at;
}

/** The breath points of a part's notes, in score order (see docs/specs/VC-039.md). */
export function breathPoints(
  notes: Note[],
  measures: Measure[],
  syllables: Syllable[],
  map: TempoMap,
): BreathPoint[] {
  const sounding = notes.filter((n) => n.durationQuarter > 0);
  if (sounding.length === 0) return [];
  const seconds = (q: number) => quarterToSeconds(map, q);
  const onsets = [...new Set(sounding.map((n) => n.startQuarter))].sort((a, b) => a - b);
  const endOf = (n: Note) => n.startQuarter + n.durationQuarter;

  // end_i: the latest end of all notes starting at or before onset i.
  const ends: number[] = [];
  let latest = -Infinity;
  const byStart = [...sounding].sort((a, b) => a.startQuarter - b.startQuarter);
  let k = 0;
  for (const onset of onsets) {
    while (k < byStart.length && byStart[k].startQuarter <= onset)
      latest = Math.max(latest, endOf(byStart[k++]));
    ends.push(latest);
  }

  const boundaries: Boundary[] = [];
  let syllable = -1;
  for (let i = 0; i + 1 < onsets.length; i++) {
    const onset = onsets[i];
    const nextOnset = onsets[i + 1];
    while (syllable + 1 < syllables.length && syllables[syllable + 1].startQuarter <= onset) {
      syllable++;
    }
    const next = syllables[syllable + 1];
    const nextHere = next !== undefined && next.startQuarter === nextOnset;
    const wordEnd = syllables.length === 0 || (nextHere && next.wordStart);
    const bar = measureAt(measures, nextOnset);
    const lineStart =
      nextHere &&
      next.wordStart &&
      capitalised(next.text) &&
      (bar === undefined || nextOnset > bar.startQuarter);
    const previous = syllables[syllable];
    const previousLength =
      syllables.length > 0 && previous
        ? previous.endQuarter - previous.startQuarter
        : Math.max(
            ...sounding.filter((n) => n.startQuarter === onset).map((n) => n.durationQuarter),
          );
    boundaries.push({
      onset,
      nextOnset,
      at: Math.min(ends[i], nextOnset),
      gap: nextOnset - ends[i],
      afterSyllable: syllable,
      wordEnd,
      lineStart,
      previousLength,
      droppedWeak: false,
    });
  }

  // 1. Marks: the first boundary at or after the marked note's end.
  for (const note of sounding) {
    if (!note.breathAfter) continue;
    const b = boundaries.find((b) => b.nextOnset >= endOf(note));
    if (b) b.source = 'mark';
  }

  // 2.–3. Rests and punctuation, with the comma spacing, in score order.
  let resumed = onsets[0];
  for (const b of boundaries) {
    if (!b.source && b.gap >= MIN_REST_QUARTERS) b.source = 'rest';
    if (!b.source && b.afterSyllable >= 0) {
      const next = syllables[b.afterSyllable + 1];
      const kind =
        next !== undefined && next.startQuarter === b.nextOnset
          ? punctuation(syllables[b.afterSyllable].text)
          : undefined;
      if (kind === 'strong') b.source = 'punctuation';
      if (kind === 'weak') {
        if (seconds(b.at) - seconds(resumed) >= COMMA_MIN_SECONDS) b.source = 'punctuation';
        else b.droppedWeak = true;
      }
    }
    if (b.source) resumed = span(b).to;
  }

  // 4. Phrase fallback over every stretch that is too long.
  const fill = (start: number, end: number) => {
    if (seconds(end) - seconds(start) <= PHRASE_MAX_SECONDS) return;
    const candidates = boundaries.filter(
      (b) => !b.source && b.wordEnd && b.at > start && b.at < end,
    );
    if (candidates.length === 0) return;
    const edge = (end - start) * PHRASE_EDGE;
    const inside = candidates.filter((b) => b.at - start >= edge && end - b.at >= edge);
    const pool = inside.length > 0 ? inside : candidates;
    const mid = (start + end) / 2;
    const best = pool.reduce((a, b) => (better(b, a, mid) ? b : a));
    best.source = 'phrase';
    fill(start, best.at);
    fill(span(best).to, end);
  };
  const kept = boundaries.filter((b) => b.source);
  const lastEnd = ends[ends.length - 1];
  let start = onsets[0];
  for (const b of kept) {
    fill(start, b.at);
    start = span(b).to;
  }
  fill(start, lastEnd);

  return boundaries
    .filter((b) => b.source)
    .map((b) => {
      const { from, to } = span(b);
      const beat = beatAt(measures, from);
      return {
        fromQuarter: from,
        toQuarter: to,
        source: b.source!,
        afterSyllable: b.afterSyllable,
        cueFromQuarter: from - beat,
        // The breath itself, as far as the tint goes (two beats into a long rest).
        cueToQuarter: Math.min(to, from + 2 * beat),
      };
    });
}

/** Index of the first breath whose cue window holds `position`, or -1. */
export function breathCue(points: BreathPoint[], position: number): number {
  return points.findIndex((p) => p.cueFromQuarter <= position && position < p.cueToQuarter);
}

/** Which cue shows at `position`: the breath's index, and `next` during the beat before it or
 * `now` during the breath itself. Undefined outside every cue window. */
export function breathCuePhase(
  points: BreathPoint[],
  position: number,
): { index: number; phase: 'next' | 'now' } | undefined {
  const index = breathCue(points, position);
  if (index < 0) return undefined;
  return { index, phase: position < points[index].fromQuarter ? 'next' : 'now' };
}

/** One beat at the breath, in quarters (the cue starts one beat before it). */
export const breathBeat = (p: BreathPoint) => p.fromQuarter - p.cueFromQuarter;

/** Where the breath's tint ends: at most two beats into it, so long rests aren't fully tinted. */
export const breathTintEnd = (p: BreathPoint) =>
  Math.min(p.toQuarter, p.fromQuarter + 2 * breathBeat(p));

/**
 * The notes with the breaths cut out (VC-039 fix): each note sounding across a breath's
 * `fromQuarter` ends there, so a breath taken from a note is a real gap in the lane, the scoring
 * and the guide voice. Breaths in a rest already sit in a gap and change nothing. Returns `notes`
 * itself when no note changes.
 */
export function breathNotes(notes: Note[], points: BreathPoint[]): Note[] {
  if (points.length === 0) return notes;
  let changed = false;
  const result = notes.map((note) => {
    const end = note.startQuarter + note.durationQuarter;
    let cut = end;
    for (const p of points) {
      if (note.startQuarter < p.fromQuarter && p.fromQuarter < cut) cut = p.fromQuarter;
    }
    if (cut === end) return note;
    changed = true;
    return { ...note, durationQuarter: cut - note.startQuarter };
  });
  return changed ? result : notes;
}
