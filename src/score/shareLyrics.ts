// Lyric sharing between hymn voices (VC-030): a voice of a two-voice staff with few or no words
// borrows them from the other voice on its staff, else from the staff above, matched to its own
// notes by onset time. Works on the written score, before `splitVoiceParts` and `unrollScore`:
// the voices are the halves of `staffHalves` (VC-019 voices or VC-032 chord halves), and borrowed
// lyrics go on the written notes the halves are copied from. Pure: no React, no DOM.
import { staffHalfSources, type SourcedNote } from './splitVoices.ts';
import type { Lyric, Measure, Note, Score } from './types.ts';

/** A voice borrows when it has fewer than this share of the donor's syllables. */
export const SHARE_RATIO = 0.25;
/** A donor needs at least this many syllables. */
export const MIN_DONOR_SYLLABLES = 4;

interface VoiceNotes {
  /** Sounding notes of the voice, by `startQuarter`, then note order. */
  notes: Note[];
  /** The written note each of `notes` comes from. */
  sources: Map<Note, Note>;
  /** Syllable count from the voice's own lyrics. */
  count: number;
}

const isSounding = (n: Note) => n.durationQuarter > 0;

/** Number of distinct start times among sounding notes that carry at least one lyric. */
function syllableCount(notes: Note[]): number {
  const starts = new Set<number>();
  for (const n of notes) if (isSounding(n) && n.lyrics.length > 0) starts.add(n.startQuarter);
  return starts.size;
}

function voiceNotes(half: SourcedNote[]): VoiceNotes {
  const own = half.map((x) => x.note);
  // Array.prototype.sort is stable, so equal starts keep note order.
  const sounding = own.filter(isSounding).sort((a, b) => a.startQuarter - b.startQuarter);
  const sources = new Map(half.map((x) => [x.note, x.source]));
  return { notes: sounding, sources, count: syllableCount(own) };
}

const borrows = (receiver: VoiceNotes, donor: VoiceNotes) =>
  donor.count >= MIN_DONOR_SYLLABLES && receiver.count < SHARE_RATIO * donor.count;

/** Verse numbers of the notes' lyrics, in order of first appearance. */
function versesOf(notes: Note[]): string[] {
  const verses = new Set<string>();
  for (const n of notes) for (const l of n.lyrics) verses.add(l.verse);
  return [...verses];
}

const measureEnd = (measures: Measure[], note: Note) => {
  const m = measures[note.measureIndex];
  return m ? m.startQuarter + m.durationQuarter : Infinity;
};

/** A lyric `shareLyrics` adds to a written note, and the staff half it is borrowed from. */
export interface LyricLoan {
  /** The written note (of `score.parts`) that gets the lyric. */
  target: Note;
  lyric: Lyric;
  /** The donor: its written part's index, and its half of that part (0 = upper, 1 = lower). */
  donor: { partIndex: number; half: 0 | 1 };
}

/**
 * Adds the donor's syllables to `loans` for the receiver's notes: per verse, each syllable goes
 * to the receiver's first note starting in `[onset, min(next onset, measure end))`, unless that
 * note has its own lyric of the verse.
 */
function matchLyrics(
  receiver: VoiceNotes,
  donor: VoiceNotes,
  from: LyricLoan['donor'],
  measures: Measure[],
  loans: LyricLoan[],
): void {
  for (const verse of versesOf(donor.notes)) {
    const syllables: { note: Note; lyric: Lyric }[] = [];
    for (const note of donor.notes) {
      const lyric = note.lyrics.find((l) => l.verse === verse);
      if (!lyric) continue;
      if (syllables.at(-1)?.note.startQuarter === note.startQuarter) continue;
      syllables.push({ note, lyric });
    }
    syllables.forEach(({ note, lyric }, i) => {
      const start = note.startQuarter;
      const end = Math.min(
        syllables[i + 1]?.note.startQuarter ?? Infinity,
        measureEnd(measures, note),
      );
      const found = receiver.notes.find((n) => n.startQuarter >= start && n.startQuarter < end);
      if (!found || found.lyrics.some((l) => l.verse === verse)) return;
      // A note given to both halves has one source: add the verse to it once.
      const target = receiver.sources.get(found) ?? found;
      if (loans.some((l) => l.target === target && l.lyric.verse === verse)) return;
      const copy: Lyric = { verse: lyric.verse, text: lyric.text };
      if (lyric.syllabic !== undefined) copy.syllabic = lyric.syllabic;
      loans.push({ target, lyric: copy, donor: from });
    });
  }
}

/**
 * The lyrics `shareLyrics` adds (VC-052): a voice of a splitting part (see `staffHalves`) with
 * few or no words borrows them from the other voice of its part, else from the richer voice of
 * the splitting part directly above. In the order they are added.
 */
export function lyricLoans(score: Score): LyricLoan[] {
  const voices = score.parts.map((part) => staffHalfSources(part)?.map(voiceNotes));

  const loans: LyricLoan[] = [];
  voices.forEach((pair, i) => {
    if (!pair) return;
    const above = voices[i - 1];
    const aboveHalf: 0 | 1 | undefined = above && (above[1].count > above[0].count ? 1 : 0);
    pair.forEach((receiver, k) => {
      const candidates: { voice: VoiceNotes | undefined; from: LyricLoan['donor'] }[] = [
        { voice: pair[1 - k], from: { partIndex: i, half: (1 - k) as 0 | 1 } },
        {
          voice: above && aboveHalf !== undefined ? above[aboveHalf] : undefined,
          from: { partIndex: i - 1, half: aboveHalf ?? 0 },
        },
      ];
      const donor = candidates.find((d) => d.voice !== undefined && borrows(receiver, d.voice));
      if (donor) matchLyrics(receiver, donor.voice!, donor.from, score.measures, loans);
    });
  });
  return loans;
}

/**
 * Lets a voice of a splitting part (see `staffHalves`) with few or no words borrow them from the
 * other voice of its part, else from the richer voice of the splitting part directly above (see
 * `lyricLoans`). Returns the same object when no voice borrows; otherwise only the notes that
 * gain lyrics (and their parts) are new objects.
 */
export function shareLyrics(score: Score): Score {
  const added = new Map<Note, Lyric[]>();
  for (const { target, lyric } of lyricLoans(score)) {
    const list = added.get(target);
    if (list) list.push(lyric);
    else added.set(target, [lyric]);
  }
  if (added.size === 0) return score;

  const parts = score.parts.map((part) => {
    if (!part.notes.some((n) => added.has(n))) return part;
    const notes = part.notes.map((n) => {
      const extra = added.get(n);
      return extra ? { ...n, lyrics: [...n.lyrics, ...extra] } : n;
    });
    return { ...part, notes };
  });
  return { ...score, parts };
}
