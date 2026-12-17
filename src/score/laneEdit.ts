// VC-046: editing pitches in the pitch lane. Pure rules over VC-043's pitch reading: a semitone
// move spelled by the key, pinning the notes the singer didn't touch, and tracing the drawn notes
// back to the written file. See docs/specs/VC-046.md.

import { pitchToMidi } from './parseMusicXml.ts';
import {
  editKey,
  keyAlter,
  pitchName,
  resolvePitches,
  samePitch,
  STEPS,
  MAX_OCTAVE,
  MIN_OCTAVE,
  type PitchEdits,
  type PitchNote,
  type PitchPart,
  type PitchValue,
  type ResolvedNote,
} from './pitchEdit.ts';
import type { Note } from './types.ts';

/** A semitone up (1) or down (-1). */
export type Direction = 1 | -1;

const midiOf = ({ step, octave, alter }: PitchValue) => pitchToMidi(step, octave, alter);

/** Lowest and highest MIDI numbers written as naturals in octaves 0-8 (C0 and B8). */
const LOWEST = pitchToMidi('C', MIN_OCTAVE);
const HIGHEST = pitchToMidi('B', MAX_OCTAVE);

/**
 * The spelling of the pitch one semitone up or down from `current`, with alter -1…1 in octaves
 * 0-8: the one diatonic in the key at the note, else the natural, else a sharp going up or a
 * flat going down. Undefined when the new pitch lies outside C0…B8.
 */
export function spellSemitone(
  note: Pick<PitchNote, 'fifths'>,
  current: PitchValue,
  dir: Direction,
): PitchValue | undefined {
  const target = midiOf(current) + dir;
  if (target < LOWEST || target > HIGHEST) return undefined;
  const candidates: PitchValue[] = [];
  for (let octave = MIN_OCTAVE; octave <= MAX_OCTAVE; octave++) {
    for (const step of STEPS) {
      for (const alter of [-1, 0, 1]) {
        if (pitchToMidi(step, octave, alter) === target) candidates.push({ step, alter, octave });
      }
    }
  }
  return (
    candidates.find((p) => keyAlter(note.fifths, p.step) === p.alter) ??
    candidates.find((p) => p.alter === 0) ??
    candidates.find((p) => p.alter === dir)
  );
}

/** Same sounding pitch for every note: an edit that only respells a note is no change. */
const pitchesEqual = (a: ResolvedNote[], b: ResolvedNote[]) =>
  a.every((r, i) => midiOf(r.pitch) === midiOf(b[i].pitch));

/**
 * The edits after moving the part's note `noteIndex` a semitone. Every other note whose
 * resolved pitch the move would change is pinned to its pitch from before (an explicit edit),
 * then every edit of the part whose removal changes no resolved pitch is dropped, in note index
 * order. Pitches are compared by MIDI there, so an edit left only respelling a note (F♯4 up to
 * G4, then down to G♭4) is dropped and Up then Down leaves no edits. Returns `edits` itself when
 * the note can't move.
 */
export function moveSemitone(
  part: PitchPart,
  edits: PitchEdits,
  noteIndex: number,
  dir: Direction,
): PitchEdits {
  const note = part.notes[noteIndex];
  const before = resolvePitches(part, edits);
  const next = spellSemitone(note, before[noteIndex].pitch, dir);
  if (!next) return edits;

  const result = new Map(edits);
  result.set(editKey(part.index, noteIndex), { ...next });
  // Pin until stable: a pinned note can't change another, but loop to be sure.
  for (let round = 0; round < part.notes.length + 1; round++) {
    const after = resolvePitches(part, result);
    const moved = part.notes.filter(
      (n) =>
        n.index !== noteIndex &&
        n.tieFrom === undefined &&
        !samePitch(after[n.index].pitch, before[n.index].pitch),
    );
    if (moved.length === 0) break;
    for (const n of moved) result.set(editKey(part.index, n.index), { ...before[n.index].pitch });
  }

  for (const n of part.notes) {
    const key = editKey(part.index, n.index);
    const edit = result.get(key);
    if (!edit) continue;
    const kept = resolvePitches(part, result);
    result.delete(key);
    if (!pitchesEqual(resolvePitches(part, result), kept)) result.set(key, edit);
  }
  return result;
}

/** The listed note a drawn note comes from, if its `fileRef` resolves. */
export function noteOf(parts: PitchPart[], note: Pick<Note, 'fileRef'>): PitchNote | undefined {
  const ref = note.fileRef;
  return ref ? parts[ref.partIndex]?.notes[ref.noteIndex] : undefined;
}

/**
 * The drawn notes with their MIDI after the edits (same order and length). Each note moves by
 * the semitones its written note moved, so every pass of a repeated bar moves. Returns `notes`
 * itself when there are no edits.
 */
export function editedNotes<T extends Pick<Note, 'midi' | 'fileRef'>>(
  notes: T[],
  parts: PitchPart[],
  edits: PitchEdits,
): T[] {
  if (edits.size === 0) return notes;
  const resolved = new Map<number, ResolvedNote[]>();
  const resolvedOf = (part: PitchPart) => {
    let r = resolved.get(part.index);
    if (!r) {
      r = resolvePitches(part, edits);
      resolved.set(part.index, r);
    }
    return r;
  };
  return notes.map((note) => {
    const written = noteOf(parts, note);
    if (!written || !note.fileRef) return note;
    const part = parts[note.fileRef.partIndex];
    const delta = midiOf(resolvedOf(part)[written.index].pitch) - midiOf(written.original);
    return delta === 0 ? note : { ...note, midi: note.midi + delta };
  });
}

/**
 * True when every drawn note traces to a listed note that is not a tie stop, whose written pitch
 * plus the part's transposition is the drawn MIDI.
 */
export function checkTrace(notes: Pick<Note, 'midi' | 'fileRef'>[], parts: PitchPart[]): boolean {
  return notes.every((note) => {
    const written = noteOf(parts, note);
    if (!written || written.tieFrom !== undefined) return false;
    const part = parts[note.fileRef!.partIndex];
    return midiOf(written.original) + part.transpose === note.midi;
  });
}

/**
 * The name the lane shows for a written pitch: sounding octave for a part transposed by whole
 * octaves ("G3" for a tenor's written G4), else the written name followed by " written".
 */
export function laneNoteName(pitch: PitchValue, transpose: number): string {
  if (transpose % 12 === 0) return pitchName({ ...pitch, octave: pitch.octave + transpose / 12 });
  return `${pitchName(pitch)} written`;
}

/** The lane's selectable notes: the sounding notes, by start, then in the given order. */
export function laneOrder<T extends Pick<Note, 'startQuarter' | 'durationQuarter'>>(
  notes: T[],
): T[] {
  return notes
    .filter((n) => n.durationQuarter > 0)
    .map((note, i) => ({ note, i }))
    .sort((a, b) => a.note.startQuarter - b.note.startQuarter || a.i - b.i)
    .map(({ note }) => note);
}

/** "No notes changed", "1 note changed" or "N notes changed" (VC-043's strings). */
export const changedText = (count: number) =>
  count === 0 ? 'No notes changed' : count === 1 ? '1 note changed' : `${count} notes changed`;

/** The info line for a selected note: "Bar 2: F4, was F♯4" ("was" only when it changed). */
export function noteInfo(part: PitchPart, edits: PitchEdits, noteIndex: number): string {
  const note = part.notes[noteIndex];
  const pitch = resolvePitches(part, edits)[noteIndex].pitch;
  const bar = part.bars[note.measureIndex]?.number ?? String(note.measureIndex + 1);
  const name = laneNoteName(pitch, part.transpose);
  const was = samePitch(pitch, note.original)
    ? ''
    : `, was ${laneNoteName(note.original, part.transpose)}`;
  return `Bar ${bar}: ${name}${was}`;
}

/** Whether a move of the note can act (a spelling exists in octaves 0-8). */
export function canMove(
  part: PitchPart,
  edits: PitchEdits,
  noteIndex: number,
  dir: Direction,
): boolean {
  const pitch = resolvePitches(part, edits)[noteIndex].pitch;
  return spellSemitone(part.notes[noteIndex], pitch, dir) !== undefined;
}
