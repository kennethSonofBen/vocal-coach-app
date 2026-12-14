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
