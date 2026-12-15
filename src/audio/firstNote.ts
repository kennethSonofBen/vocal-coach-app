import type { Note } from '../score/types.ts';

/**
 * The note that sounds first at or after `fromQuarter` (and starting before `toQuarter`, when
 * given), matching what `scheduleNotes` plays: a note sounding across `fromQuarter` counts.
 * Ties go to the earliest note in array order, so a chord's main note wins. `undefined` when no
 * note sounds in the range.
 */
export function firstNote(
  notes: readonly Note[],
  fromQuarter: number,
  toQuarter?: number,
): Note | undefined {
  let best: Note | undefined;
  let bestStart = Infinity;
  for (const note of notes) {
    if (note.durationQuarter <= 0) continue;
    if (note.startQuarter + note.durationQuarter <= fromQuarter) continue;
    if (toQuarter !== undefined && note.startQuarter >= toQuarter) continue;
    const start = Math.max(note.startQuarter, fromQuarter);
    if (start < bestStart) {
      best = note;
      bestStart = start;
    }
  }
  return best;
}
