/** MIDI note number of A4, the tuning reference. */
export const A4_MIDI = 69;
/** Frequency of A4 in Hz. */
export const A4_FREQUENCY = 440;

/** Converts a MIDI note number to its frequency in Hz (12-tone equal temperament, A4 = 440 Hz). */
export function midiToFrequency(midi: number): number {
  return A4_FREQUENCY * 2 ** ((midi - A4_MIDI) / 12);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Converts a MIDI note number to a note name with sharps, e.g. 60 → "C4", 61 → "C#4". */
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pitchClass = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[pitchClass]}${octave}`;
}

/** Converts a frequency in Hz to a fractional MIDI number, e.g. 440 → 69, 466.16 → 70. */
export function frequencyToMidi(hz: number): number {
  return A4_MIDI + 12 * Math.log2(hz / A4_FREQUENCY);
}

export interface PitchDescription {
  /** Nearest note with sharps, e.g. "A#4". */
  noteName: string;
  /** Whole cents from that note, in [-50, 49]; exactly +50 belongs to the note above. */
  cents: number;
}

/** Nearest note name and the offset from it in whole cents, e.g. 446 Hz → A4, +23. */
export function describePitch(hz: number): PitchDescription {
  const totalCents = Math.round(frequencyToMidi(hz) * 100);
  const midi = Math.round(totalCents / 100); // .5 rounds up: ties go to the higher note
  return { noteName: midiToNoteName(midi), cents: totalCents - midi * 100 };
}
