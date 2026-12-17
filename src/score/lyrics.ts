// Lyrics of a part (VC-027): syllables in performed order, grouped into words and lines, and
// lookups for "where are we" at a playhead position. Pure: no React, no DOM.
import type { Lyric, Measure, Note } from './types.ts';

export interface Syllable {
  text: string;
  startQuarter: number;
  /** End of the last sounding note before the next syllable (melismas and ties extend it). */
  endQuarter: number;
  measureIndex: number;
  /** The syllable starts a word. */
  wordStart: boolean;
}

export interface LyricLine {
  /** Words of the line, each a list of syllable indices. */
  words: number[][];
}

/** A line covers at most this many bars. */
export const LINE_MAX_BARS = 2;
/** A line's text (syllables joined, words separated by one space) is at most this long. */
export const LINE_MAX_CHARS = 24;

export type SyllableState = 'sung' | 'current' | 'upcoming';

/** A lyric's verse number: its label when that is a positive integer, else 1. */
function verseNumber(lyric: Lyric): number {
  const n = Number(lyric.verse);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/**
 * The lyric sung on `note` on its measure's repeat pass (VC-054): the lyric of that verse, else
 * the one of the highest earlier verse (a refrain written once), else none (only later verses).
 * On a tie the first lyric wins.
 */
function lyricFor(note: Note, measures: Measure[]): Lyric | undefined {
  const pass = measures[note.measureIndex]?.pass ?? 1;
  let best: Lyric | undefined;
  let bestVerse = 0;
  for (const l of note.lyrics) {
    const v = verseNumber(l);
    if (v === pass) return l;
    if (v < pass && v > bestVerse) {
      best = l;
      bestVerse = v;
    }
  }
  return best;
}

/** The syllables of `notes`, one per start time at most, sorted by start. */
export function lyricSyllables(notes: Note[], measures: Measure[]): Syllable[] {
  const sounding = notes.filter((n) => n.durationQuarter > 0);
  const byStart = new Map<number, { note: Note; lyric: Lyric }>();
  for (const note of sounding) {
    if (byStart.has(note.startQuarter)) continue;
    const lyric = lyricFor(note, measures);
    if (lyric) byStart.set(note.startQuarter, { note, lyric });
  }
  const found = [...byStart.values()].sort((a, b) => a.note.startQuarter - b.note.startQuarter);

  let open = false;
  return found.map(({ note, lyric }, i) => {
    const start = note.startQuarter;
    const nextStart = found[i + 1]?.note.startQuarter ?? Infinity;
    let end = start + note.durationQuarter;
    for (const n of sounding) {
      if (n.startQuarter >= start && n.startQuarter < nextStart) {
        end = Math.max(end, n.startQuarter + n.durationQuarter);
      }
    }
    const syllabic = lyric.syllabic;
    const continues = syllabic === 'middle' || syllabic === 'end';
    const wordStart = !continues || !open;
    open = syllabic === 'begin' || syllabic === 'middle';
    return {
      text: lyric.text,
      startQuarter: start,
      endQuarter: end,
      measureIndex: note.measureIndex,
      wordStart,
    };
  });
}

/** Syllables grouped into words, and words packed into lines of at most two bars and 24 characters. */
export function lyricLines(syllables: Syllable[]): LyricLine[] {
  const words: number[][] = [];
  syllables.forEach((s, i) => {
    if (s.wordStart || words.length === 0) words.push([i]);
    else words[words.length - 1].push(i);
  });

  const lines: LyricLine[] = [];
  let line: LyricLine | undefined;
  let firstMeasure = 0;
  let length = 0;
  for (const word of words) {
    const wordLength = word.reduce((sum, i) => sum + syllables[i].text.length, 0);
    const measure = syllables[word[0]].measureIndex;
    if (
      !line ||
      measure - firstMeasure >= LINE_MAX_BARS ||
      length + 1 + wordLength > LINE_MAX_CHARS
    ) {
      line = { words: [word] };
      lines.push(line);
      firstMeasure = measure;
      length = wordLength;
    } else {
      line.words.push(word);
      length += 1 + wordLength;
    }
  }
  return lines;
}

/** Index of the syllable sounding at `position`, or -1 (before, between or after syllables). */
export function currentSyllable(syllables: Syllable[], position: number): number {
  return syllables.findIndex((s) => s.startQuarter <= position && position < s.endQuarter);
}

const lineOf = (lines: LyricLine[], syllable: number) =>
  lines.findIndex((line) => line.words.some((word) => word.includes(syllable)));

/** The line to show at `position`: the current syllable's, else the next syllable's, else the last. */
export function shownLine(lines: LyricLine[], syllables: Syllable[], position: number): number {
  const current = currentSyllable(syllables, position);
  if (current >= 0) return lineOf(lines, current);
  const next = syllables.findIndex((s) => s.startQuarter > position);
  if (next >= 0) return lineOf(lines, next);
  return Math.max(0, lines.length - 1);
}

/** How syllable `i` is shown at `position`. */
export function syllableState(
  syllables: Syllable[],
  i: number,
  position: number,
  running: boolean,
): SyllableState {
  const current = currentSyllable(syllables, position);
  if (running && i === current) return 'current';
  if (syllables[i].endQuarter <= position || (current >= 0 && i < current)) return 'sung';
  return 'upcoming';
}

/** What the lyrics show at a position: all a view needs to re-render only on change. */
export interface LyricView {
  shownLine: number;
  /** The syllable sounding at the position (whether or not a run is running), or -1. */
  currentSyllable: number;
  /** The highest syllable index that is sung, or -1. */
  lastSung: number;
}

export const INITIAL_LYRIC_VIEW: LyricView = { shownLine: 0, currentSyllable: -1, lastSung: -1 };

export function lyricView(lines: LyricLine[], syllables: Syllable[], position: number): LyricView {
  let lastSung = -1;
  for (let i = syllables.length - 1; i >= 0; i--) {
    if (syllableState(syllables, i, position, false) === 'sung') {
      lastSung = i;
      break;
    }
  }
  return {
    shownLine: shownLine(lines, syllables, position),
    currentSyllable: currentSyllable(syllables, position),
    lastSung,
  };
}

export const sameLyricView = (a: LyricView, b: LyricView) =>
  a.shownLine === b.shownLine &&
  a.currentSyllable === b.currentSyllable &&
  a.lastSung === b.lastSung;

/** How syllable `i` is shown for a stored view: the same as `syllableState` at the view's position. */
export function viewState(view: LyricView, i: number, running: boolean): SyllableState {
  if (running && i === view.currentSyllable) return 'current';
  return i <= view.lastSung ? 'sung' : 'upcoming';
}
