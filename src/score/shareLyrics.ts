// Lyric sharing between hymn voices (VC-030): a voice of a two-voice staff with few or no words
// borrows them from the other voice on its staff, else from the staff above, matched to its own
// notes by onset time. Works on the written score, before `splitVoiceParts` and `unrollScore`:
// the voices are the halves of `staffHalves` (VC-019 voices or VC-032 chord halves), and borrowed
// lyrics go on the written notes the halves are copied from. No donor syllable is lost (VC-053):
// one with no receiver note starting under it joins the receiver note sounding then, so a note
// may get several syllables as one lyric ("for a"). Pure: no React, no DOM.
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

/** The syllable ends a word: a space follows it when it is joined with the next. */
const endsWord = (l: Lyric) =>
  l.syllabic === undefined || l.syllabic === 'single' || l.syllabic === 'end';

/**
 * One lyric from the syllables a receiver note gets in a verse (VC-053), in donor order: the
 * texts with one space after a syllable that ends a word and nothing inside a word. Its
 * `syllabic` says whether the first syllable continues a word (`middle`/`end`) and whether the
 * last leaves it open (`begin`/`middle`). A single syllable is copied as it is (`syllabic` only
 * when it has one).
 */
export function joinSyllables(lyrics: Lyric[]): Lyric {
  const [first] = lyrics;
  if (lyrics.length === 1) {
    const copy: Lyric = { verse: first.verse, text: first.text };
    if (first.syllabic !== undefined) copy.syllabic = first.syllabic;
    return copy;
  }
  const last = lyrics[lyrics.length - 1];
  const text = lyrics.map((l, i) => (i < lyrics.length - 1 && endsWord(l) ? `${l.text} ` : l.text));
  const continues = first.syllabic === 'middle' || first.syllabic === 'end';
  const open = last.syllabic === 'begin' || last.syllabic === 'middle';
  const syllabic = continues ? (open ? 'middle' : 'end') : open ? 'begin' : 'single';
  return { verse: first.verse, text: text.join(''), syllabic };
}

/**
 * The receiver note that gets the syllable sung at `start` (VC-053): the first note starting in
 * `[start, end)` (VC-030); else the note with the latest start before `start` (the note sounding
 * then, or the last one before a rest); else, before the receiver's first note, that first note.
 * Of notes starting together (a chord), the first.
 */
function hostNote(notes: Note[], start: number, end: number): Note | undefined {
  const exact = notes.find((n) => n.startQuarter >= start && n.startQuarter < end);
  if (exact) return exact;
  // `notes` are sorted by start: the latest start before `start` is the last one below it.
  let latest: number | undefined;
  for (const n of notes) if (n.startQuarter < start) latest = n.startQuarter;
  if (latest === undefined) return notes[0];
  return notes.find((n) => n.startQuarter === latest);
}

/**
 * Adds the donor's syllables to `loans` for the receiver's notes. Per verse, each syllable gets a
 * host note (see `hostNote`); the syllables of a host become one lyric (`joinSyllables`), unless
 * the host has its own lyric of the verse. A written note shared by both halves gets the verse
 * once (the first loan stands).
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
    // Map keeps insertion order: hosts in the order of their first syllable.
    const hosts = new Map<Note, Lyric[]>();
    syllables.forEach(({ note, lyric }, i) => {
      const start = note.startQuarter;
      const end = Math.min(
        syllables[i + 1]?.note.startQuarter ?? Infinity,
        measureEnd(measures, note),
      );
      const host = hostNote(receiver.notes, start, end);
      if (!host) return;
      const list = hosts.get(host);
      if (list) list.push(lyric);
      else hosts.set(host, [lyric]);
    });
    for (const [host, lyrics] of hosts) {
      if (host.lyrics.some((l) => l.verse === verse)) continue;
      // A note given to both halves has one source: add the verse to it once.
      const target = receiver.sources.get(host) ?? host;
      if (loans.some((l) => l.target === target && l.lyric.verse === verse)) continue;
      loans.push({ target, lyric: joinSyllables(lyrics), donor: from });
    }
  }
}

/**
 * The lyrics `shareLyrics` adds (VC-052): a voice of a splitting part (see `staffHalves`) with
 * few or no words borrows them from the other voice of its part, else from the richer voice of
 * the splitting part directly above. One loan per target note and verse, carrying all the
 * syllables it gets joined (VC-053), in the order of each target's first syllable.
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
