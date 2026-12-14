import { midiToNoteName } from '../audio/notes.ts';
import type { Part } from './types.ts';

/** Lowest and highest sounding MIDI note of a part, or `undefined` if it has no notes. */
export function partRange(part: Part): { low: number; high: number } | undefined {
  if (part.notes.length === 0) return undefined;
  const midis = part.notes.map((n) => n.midi);
  return { low: Math.min(...midis), high: Math.max(...midis) };
}

/** Label for the part picker, e.g. "Soprano: 24 notes, C4–G5" or "Bass: no notes". */
export function partLabel(part: Part): string {
  const range = partRange(part);
  if (!range) return `${part.name}: no notes`;
  const count = part.notes.length;
  const notes = `${count} ${count === 1 ? 'note' : 'notes'}`;
  return `${part.name}: ${notes}, ${midiToNoteName(range.low)}–${midiToNoteName(range.high)}`;
}
