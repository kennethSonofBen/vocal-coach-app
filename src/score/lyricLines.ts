// VC-052: the lyric editor's lines are the parts the singer practises (after `shareLyrics` and
// `splitVoiceParts`), each field a written lyric slot (VC-041) that the line's notes come from,
// with the syllables the line borrows from another voice (VC-030). Pure: DOM reads only.
import { noteOf } from './laneEdit.ts';
import {
  compareNumbers,
  readLyricChains,
  slotLyric,
  slotsByNote,
  type LyricSlot,
} from './lyricEdit.ts';
import { parseMusicXmlDocument } from './parseMusicXml.ts';
import { readPitchParts } from './pitchEdit.ts';
import { lyricLoans, shareLyrics } from './shareLyrics.ts';
import { halfPartNames, splitVoiceParts } from './splitVoices.ts';
import type { Lyric, Note } from './types.ts';
import { partVoices, selectNotes } from './voices.ts';

/** The written chain a field edits: `LyricEdit`'s part, voice and slot index. */
export interface FieldRef {
  partId: string;
  voice: string;
  slot: number;
}

/** A syllable a field shows from another voice, and that voice's app part name. */
export interface BorrowedSyllable {
  value: string;
  from: string;
}

export interface LyricField {
  ref: FieldRef;
  slot: LyricSlot;
  /** Printed bar number. */
  bar: string;
  /** 1-based position among the line's fields in the bar. */
  position: number;
  /** Written pitch of the line's own note in the slot (the slot's first note for a chord). */
  pitch: string;
  /** Borrowed syllables, by verse, for verses the slot has no lyric of its own. */
  borrowed: Map<string, BorrowedSyllable>;
}

export interface LyricLine {
  voice: string;
  fields: LyricField[];
  /** Own and borrowed verses, numerically sorted; `['1']` when there are none. */
  verses: string[];
  /** Own lyrics (as VC-041 counts them) plus borrowed syllables. */
  lyricCount: number;
}

export interface LinePart {
  /** The app's part id (as in the part list). */
  id: string;
  /** The app's part name, with " (k)" when several parts share it. */
  name: string;
  lines: LyricLine[];
}

/** The field's text for a borrowed lyric, as `displayValue`: text plus `-` when it continues. */
const loanValue = (lyric: Lyric) =>
  lyric.text + (lyric.syllabic === 'begin' || lyric.syllabic === 'middle' ? '-' : '');

const slotLyricText = (lyric: Element) =>
  Array.from(lyric.children)
    .filter((c) => c.localName === 'text')
    .map((t) => t.textContent ?? '')
    .join('');

const ownLyricCount = (slot: LyricSlot) =>
  slot.notes.reduce(
    (sum, note) =>
      sum +
      Array.from(note.children).filter((c) => c.localName === 'lyric' && slotLyricText(c) !== '')
        .length,
    0,
  );

const ownVerses = (slot: LyricSlot) =>
  slot.notes.flatMap((note) =>
    Array.from(note.children)
      .filter((c) => c.localName === 'lyric' && slotLyricText(c) !== '')
      .map((c) => c.getAttribute('number') || '1'),
  );

const compareNotes = (a: Note, b: Note) => a.startQuarter - b.startQuarter || b.midi - a.midi;

/** Adds " (1)", " (2)" … to names that repeat, as Edit notes does. */
function numberRepeats(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    if (names.filter((n) => n === name).length < 2) return name;
    const k = (seen.get(name) ?? 0) + 1;
    seen.set(name, k);
    return `${name} (${k})`;
  });
}

/** The practised lines of a MusicXML document, part by part as the app lists them. */
export function readLyricLines(doc: Document): LinePart[] {
  const written = parseMusicXmlDocument(doc);
  const shared = shareLyrics(written);
  const parts = splitVoiceParts(shared).parts;
  const pitchParts = readPitchParts(doc);
  const slots = slotsByNote(readLyricChains(doc));
  const slotOf = (note: Note) => {
    const element = noteOf(pitchParts, note)?.element;
    return element ? slots.get(element) : undefined;
  };

  // Borrowed syllables per slot and verse, with the donor's app part name.
  const halfNames = halfPartNames(shared);
  const borrowedBySlot = new Map<LyricSlot, Map<string, BorrowedSyllable>>();
  for (const { target, lyric, donor } of lyricLoans(written)) {
    const found = slotOf(target);
    if (!found || slotLyric(found.slot, lyric.verse)) continue;
    const from =
      halfNames[donor.partIndex]?.[donor.half] ?? written.parts[donor.partIndex]?.name ?? '';
    const byVerse = borrowedBySlot.get(found.slot) ?? new Map<string, BorrowedSyllable>();
    borrowedBySlot.set(found.slot, byVerse);
    if (!byVerse.has(lyric.verse)) byVerse.set(lyric.verse, { value: loanValue(lyric), from });
  }

  const names = numberRepeats(parts.map((p) => p.name));
  return parts.map((part, i) => ({
    id: part.id,
    name: names[i],
    lines: partVoices(part).map(({ voice }) => {
      const notes = [...selectNotes(part, voice)].sort(compareNotes);
      const fields: LyricField[] = [];
      /** How many of the line's notes each slot holds: a chord is labelled by its first note. */
      const count = new Map<LyricSlot, number>();
      for (const note of notes) {
        const found = slotOf(note);
        if (!found) continue;
        const seen = count.get(found.slot) ?? 0;
        count.set(found.slot, seen + 1);
        if (seen > 0) continue;
        fields.push({
          ref: { partId: found.partId, voice: found.voice, slot: found.slot.index },
          slot: found.slot,
          bar: found.slot.bar,
          position: 0,
          pitch: found.pitch,
          borrowed: borrowedBySlot.get(found.slot) ?? new Map(),
        });
      }
      const inBar = new Map<number, number>();
      for (const field of fields) {
        const k = (inBar.get(field.slot.measureIndex) ?? 0) + 1;
        inBar.set(field.slot.measureIndex, k);
        field.position = k;
        if ((count.get(field.slot) ?? 0) > 1) field.pitch = field.slot.pitch;
      }
      const verses = new Set<string>();
      let lyricCount = 0;
      for (const field of fields) {
        for (const v of ownVerses(field.slot)) verses.add(v);
        for (const v of field.borrowed.keys()) verses.add(v);
        lyricCount += ownLyricCount(field.slot) + field.borrowed.size;
      }
      return {
        voice,
        fields,
        verses: verses.size > 0 ? [...verses].sort(compareNumbers) : ['1'],
        lyricCount,
      };
    }),
  }));
}

/** Where the editor opens: a part index and one of its line's voices. */
export interface LineChoice {
  partIndex: number;
  voice: string | undefined;
}

/** The line with the most lyrics (ties: the first, i.e. lowest voice), if the part has any. */
export function defaultLineVoice(part: LinePart | undefined): string | undefined {
  let best: LyricLine | undefined;
  for (const line of part?.lines ?? []) if (!best || line.lyricCount > best.lyricCount) best = line;
  return best?.voice;
}

/**
 * The line the editor opens on: the practised part and voice; for a practised part with no
 * voice (or one it doesn't have), its line with most lyrics; with no practised part (or an
 * unknown one), the first part with any lyric (else the first part) and its line with most.
 */
export function defaultLine(parts: LinePart[], partId?: string, voice?: string): LineChoice {
  const practised = partId === undefined ? -1 : parts.findIndex((p) => p.id === partId);
  if (practised >= 0) {
    const part = parts[practised];
    const known = voice !== undefined && part.lines.some((l) => l.voice === voice);
    return { partIndex: practised, voice: known ? voice : defaultLineVoice(part) };
  }
  const withLyrics = parts.findIndex((p) => p.lines.some((l) => l.lyricCount > 0));
  const partIndex = withLyrics >= 0 ? withLyrics : 0;
  return { partIndex, voice: defaultLineVoice(parts[partIndex]) };
}

/** Donor names for the hint: "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
