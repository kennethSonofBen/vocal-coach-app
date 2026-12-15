import type { Note, Part } from '../score/types.ts';
import { midiToFrequency } from './notes.ts';
import { quarterToSeconds, type TempoMap } from './tempoMap.ts';

export interface ScheduledNote {
  midi: number;
  frequency: number;
  /** Seconds from `fromQuarter` at the given rate. */
  startSec: number;
  endSec: number;
  /** Index in `part.notes`. */
  noteIndex: number;
}

export interface ScheduleOptions {
  fromQuarter: number;
  rate: number;
  /** End of the run: notes starting at or after it are skipped, notes crossing it are cut. */
  toQuarter?: number;
}

/** Longest silence left at the end of a note so repeated notes are heard separately. */
export const NOTE_GAP_SEC = 0.05;
/** The gap is at most this fraction of the note's length. */
export const NOTE_GAP_FRACTION = 0.1;

/**
 * Turns notes into start/end times in seconds relative to `fromQuarter`, sorted by start.
 * Notes ending at or before `fromQuarter` are skipped; a note sounding across it is clipped.
 * With `toQuarter`, notes starting at or after it are skipped and notes crossing it are cut there.
 */
export function scheduleNotes(
  notes: Note[],
  map: TempoMap,
  { fromQuarter, rate, toQuarter = Infinity }: ScheduleOptions,
): ScheduledNote[] {
  const origin = quarterToSeconds(map, fromQuarter, rate);
  const scheduled: ScheduledNote[] = [];
  notes.forEach((note, noteIndex) => {
    const endQuarter = Math.min(note.startQuarter + note.durationQuarter, toQuarter);
    if (note.durationQuarter <= 0 || note.startQuarter >= toQuarter) return;
    if (endQuarter <= fromQuarter) return;
    const writtenStart = quarterToSeconds(map, note.startQuarter, rate);
    const writtenEnd = quarterToSeconds(map, endQuarter, rate);
    const gap = Math.min(NOTE_GAP_SEC, NOTE_GAP_FRACTION * (writtenEnd - writtenStart));
    const startSec = Math.max(writtenStart, origin) - origin;
    const endSec = writtenEnd - origin - gap;
    if (endSec <= startSec) return;
    scheduled.push({
      midi: note.midi,
      frequency: midiToFrequency(note.midi),
      startSec,
      endSec,
      noteIndex,
    });
  });
  // Array.prototype.sort is stable, so notes with the same start keep their score order.
  return scheduled.sort((a, b) => a.startSec - b.startSec);
}

/** Quarter where the last note of the part ends (0 for no notes). */
export function playbackEndQuarter<P extends Pick<Part, 'notes'>>(part: P): number {
  return part.notes.reduce((end, n) => Math.max(end, n.startQuarter + n.durationQuarter), 0);
}
