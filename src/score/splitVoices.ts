import type { Note, Part, Score } from './types.ts';
import { partVoices, selectNotes } from './voices.ts';

/** Each of the two voices needs more than this share of the part's notes for the part to split. */
export const MIN_VOICE_SHARE = 0.2;

/** Number of distinct voices a part needs to be split. */
const SPLIT_VOICE_COUNT = 2;

const SATB_NAMES = ['Soprano', 'Alto', 'Tenor', 'Bass'] as const;

const GENERIC_NAME = /^(voice|voice \d+|part|part \d+|staff \d+|p\d+)$/i;

/** True for names that say nothing about the singer, e.g. "", "Voice", "Part 2", "P1". */
export function isGenericPartName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed === '' || GENERIC_NAME.test(trimmed);
}

const VOICE_TOKENS: Record<string, string> = {
  s: 'Soprano',
  sop: 'Soprano',
  soprano: 'Soprano',
  a: 'Alto',
  alt: 'Alto',
  alto: 'Alto',
  t: 'Tenor',
  ten: 'Tenor',
  tenor: 'Tenor',
  b: 'Bass',
  bass: 'Bass',
};

const TOKEN_SEPARATOR = /(?:[\s./&,+]|\band\b)+/i;

/** The two voice names of a paired part name like "S. A." or "Tenor/Bass", else `undefined`. */
export function pairedVoiceNames(name: string): [string, string] | undefined {
  const tokens = name.split(TOKEN_SEPARATOR).filter((t) => t !== '');
  if (tokens.length !== 2) return undefined;
  const names = tokens.map((t) => VOICE_TOKENS[t.toLowerCase()]);
  if (names[0] === undefined || names[1] === undefined) return undefined;
  return [names[0], names[1]];
}

/** The voices of `part` as [upper, lower] when it splits, else `undefined`. */
export function splitVoicesOf(part: Part): [string, string] | undefined {
  const voices = partVoices(part);
  if (voices.length !== SPLIT_VOICE_COUNT) return undefined;
  const staff = part.notes[0].staff;
  if (!part.notes.every((n) => n.staff === staff)) return undefined;
  const total = part.notes.length;
  if (voices.some((v) => v.noteCount <= MIN_VOICE_SHARE * total)) return undefined;
  const upper = voices.find((v) => v.position === 'upper');
  const lower = voices.find((v) => v.position === 'lower');
  if (!upper || !lower) return undefined;
  return [upper.voice, lower.voice];
}

/** A hymn staff needs at least this share of its primary-voice onsets to be two-note chords. */
export const MIN_CHORD_SHARE = 0.5;

/** A hymn staff needs at least this share of its notes in voices other than the primary one. */
export const MIN_OTHER_VOICE_SHARE = 0.05;

const sounding = (notes: Note[]) => notes.filter((n) => n.durationQuarter > 0);

const meanOf = (notes: Note[]) => notes.reduce((sum, n) => sum + n.midi, 0) / notes.length;

/** The voice with the most notes (on a tie the first in `partVoices` order), or `undefined`. */
function primaryVoice(notes: Note[]): string | undefined {
  let best: { voice: string; noteCount: number } | undefined;
  for (const v of partVoices({ notes })) if (!best || v.noteCount > best.noteCount) best = v;
  return best?.voice;
}

/** Notes grouped by `startQuarter`, groups in onset order, notes in input order. */
function onsets<T extends { note: Note }>(items: T[]): T[][] {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const group = groups.get(item.note.startQuarter);
    if (group) group.push(item);
    else groups.set(item.note.startQuarter, [item]);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, group]) => group);
}

/**
 * True when the part is one staff of two singers written partly as two-note chords in one voice
 * (Audiveris' shared stems) and partly as a second voice (separate stems), as in hymns.
 */
export function isHymnStaff(part: Part): boolean {
  const notes = sounding(part.notes);
  if (notes.length === 0) return false;
  if (!notes.every((n) => n.staff === notes[0].staff)) return false;
  if (partVoices({ notes }).length < 2) return false;
  const primary = primaryVoice(notes);
  const groups = onsets(notes.filter((n) => n.voice === primary).map((note) => ({ note })));
  if (groups.some((g) => g.length > 2)) return false;
  const chords = groups.filter((g) => g.length === 2).length;
  if (chords < MIN_CHORD_SHARE * groups.length) return false;
  const others = notes.filter((n) => n.voice !== primary).length;
  return others >= MIN_OTHER_VOICE_SHARE * notes.length;
}

/** A note of a half, with the written note it was copied from. */
export interface SourcedNote {
  note: Note;
  source: Note;
}

interface Placed {
  source: Note;
  /** Index in `part.notes`. */
  index: number;
  primary: boolean;
  lyrics: Note['lyrics'];
  /** The written note `lyrics` come from, when not `source` (chord halves). */
  lyricSource?: Note;
}

const soundsAt = (n: Note, t: number) =>
  n.startQuarter <= t && t < n.startQuarter + n.durationQuarter;

/** Sorts a half by start and keeps one line: same-onset duplicates dropped, overlaps shortened. */
function oneLine(half: Placed[], voice: string): SourcedNote[] {
  const sorted = [...half].sort(
    (a, b) =>
      a.source.startQuarter - b.source.startQuarter ||
      Number(b.primary) - Number(a.primary) ||
      a.index - b.index,
  );
  const kept = sorted.filter(
    (p, i) => i === 0 || p.source.startQuarter !== sorted[i - 1].source.startQuarter,
  );
  return kept.map((p, i) => {
    const next = kept[i + 1];
    const end = p.source.startQuarter + p.source.durationQuarter;
    const durationQuarter =
      next && next.source.startQuarter < end
        ? next.source.startQuarter - p.source.startQuarter
        : p.source.durationQuarter;
    const note: Note = {
      ...p.source,
      durationQuarter,
      voice,
      chord: false,
      lyrics: [...p.lyrics],
    };
    return { note, source: p.lyricSource ?? p.source };
  });
}

/** `hymnHalves`, each note paired with its source note. */
function hymnSourcedHalves(part: Part): [SourcedNote[], SourcedNote[]] | undefined {
  if (!isHymnStaff(part)) return undefined;
  // Grace (zero-length) notes are dropped, as in `isHymnStaff`: they would form false onsets and
  // chords, and have no time of their own to sing.
  const indexed = part.notes
    .map((source, index) => ({ note: source, index }))
    .filter(({ note }) => note.durationQuarter > 0);
  const primary = primaryVoice(indexed.map((x) => x.note));
  const upper: Placed[] = [];
  const lower: Placed[] = [];

  const primaryNotes = indexed.filter((x) => x.note.voice === primary);
  const primaryMean = meanOf(primaryNotes.map((x) => x.note));
  const secondary = indexed.filter((x) => x.note.voice !== primary);
  const voiceMeans = new Map<string, number>();
  for (const v of new Set(secondary.map((x) => x.note.voice))) {
    voiceMeans.set(v, meanOf(secondary.filter((x) => x.note.voice === v).map((x) => x.note)));
  }
  for (const { note, index } of secondary) {
    const goesLower =
      note.stem === 'down' ||
      (note.stem === undefined && (voiceMeans.get(note.voice) ?? 0) < primaryMean);
    (goesLower ? lower : upper).push({ source: note, index, primary: false, lyrics: note.lyrics });
  }

  const singles: { note: Note; index: number }[] = [];
  for (const group of onsets(primaryNotes)) {
    if (group.length === 1) {
      singles.push(group[0]);
      continue;
    }
    // Both halves sing the lyrics of the first chord note that has any, and name that note as
    // their source, so lyrics added to it (VC-030 borrowing) reach both halves on the next split.
    const lyricSource = (group.find((x) => x.note.lyrics.length > 0) ?? group[0]).note;
    const lyrics = lyricSource.lyrics;
    const [high, low] = [...group].sort((a, b) => b.note.midi - a.note.midi || a.index - b.index);
    upper.push({ source: high.note, index: high.index, primary: true, lyrics, lyricSource });
    lower.push({ source: low.note, index: low.index, primary: true, lyrics, lyricSource });
  }
  for (const { note, index } of singles) {
    const t = note.startQuarter;
    const upperSounds = upper.some((p) => soundsAt(p.source, t));
    const lowerSounds = lower.some((p) => soundsAt(p.source, t));
    const placed: Placed = { source: note, index, primary: true, lyrics: note.lyrics };
    if (!upperSounds && !lowerSounds) {
      upper.push(placed);
      lower.push(placed);
    } else if (upperSounds && !lowerSounds) {
      lower.push(placed);
    } else {
      upper.push(placed);
    }
  }

  return [oneLine(upper, '1'), oneLine(lower, '2')];
}

/**
 * The notes of a hymn staff (see `isHymnStaff`) as [upper, lower] single lines, else `undefined`.
 * Chords are split by pitch, other voices go by stem (else mean pitch), and single chord-voice
 * notes go to the half that is silent (both when neither sounds). Notes are new objects.
 */
export function hymnHalves(part: Part): [Note[], Note[]] | undefined {
  return hymnSourcedHalves(part)?.map((half) => half.map((x) => x.note)) as
    [Note[], Note[]] | undefined;
}

interface StaffSplit {
  halves: [SourcedNote[], SourcedNote[]];
  /** Id suffixes of the two halves. */
  suffixes: [string, string];
}

function staffSplit(part: Part): StaffSplit | undefined {
  const hymn = hymnSourcedHalves(part);
  if (hymn) return { halves: hymn, suffixes: ['upper', 'lower'] };
  const voices = splitVoicesOf(part);
  if (!voices) return undefined;
  const half = (voice: string) => selectNotes(part, voice).map((note) => ({ note, source: note }));
  return { halves: [half(voices[0]), half(voices[1])], suffixes: voices };
}

/** `staffHalves`, each note paired with the written note it comes from (itself for VC-019). */
export function staffHalfSources(part: Part): [SourcedNote[], SourcedNote[]] | undefined {
  return staffSplit(part)?.halves;
}

/**
 * The two singers of a staff as [upper, lower]: the chord split (`hymnHalves`), else the VC-019
 * voices (`splitVoicesOf`), else `undefined`.
 */
export function staffHalves(part: Part): [Note[], Note[]] | undefined {
  return staffHalfSources(part)?.map((half) => half.map((x) => x.note)) as
    [Note[], Note[]] | undefined;
}

const meanMidi = (part: Part) => part.notes.reduce((sum, n) => sum + n.midi, 0) / part.notes.length;

/** True when `splitVoiceParts` names the halves Soprano, Alto, Tenor, Bass. */
function isSatb(score: Score, splits: (StaffSplit | undefined)[]): boolean {
  return (
    score.parts.length === 2 &&
    splits.every((s) => s !== undefined) &&
    score.parts.every((p) => isGenericPartName(p.name)) &&
    meanMidi(score.parts[0]) >= meanMidi(score.parts[1])
  );
}

function namesOfHalves(
  score: Score,
  splits: (StaffSplit | undefined)[],
): ([string, string] | undefined)[] {
  const satb = isSatb(score, splits);
  return score.parts.map((part, index): [string, string] | undefined => {
    if (!splits[index]) return undefined;
    if (satb) return [SATB_NAMES[index * 2], SATB_NAMES[index * 2 + 1]];
    const paired = pairedVoiceNames(part.name);
    if (paired) return paired;
    const base = isGenericPartName(part.name) ? `Part ${index + 1}` : part.name;
    return [`${base} (upper)`, `${base} (lower)`];
  });
}

/**
 * VC-052: per written part, the names `splitVoiceParts` gives its [upper, lower] halves, or
 * `undefined` when the part doesn't split.
 */
export function halfPartNames(score: Score): ([string, string] | undefined)[] {
  return namesOfHalves(score, score.parts.map(staffSplit));
}

/**
 * Replaces each part that holds two singers on one staff (see `staffHalves`) by two parts, the
 * upper one first. Returns the same object when no part splits.
 */
export function splitVoiceParts(score: Score): Score {
  const splits = score.parts.map(staffSplit);
  if (splits.every((s) => s === undefined)) return score;
  const halfNames = namesOfHalves(score, splits);

  const usedIds = new Set(score.parts.filter((_, i) => !splits[i]).map((p) => p.id));
  const uniqueId = (wanted: string): string => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}~${n}`;
    usedIds.add(id);
    return id;
  };

  const parts = score.parts.flatMap((part, index): Part[] => {
    const split = splits[index];
    const names = halfNames[index];
    if (!split || !names) return [part];
    return split.halves.map((half, k) => ({
      id: uniqueId(`${part.id}~${split.suffixes[k]}`),
      name: names[k],
      notes: half.map((x) => x.note),
    }));
  });

  return { ...score, parts };
}
