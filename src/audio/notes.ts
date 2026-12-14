/** MIDI note number of A4, the tuning reference. */
export const A4_MIDI = 69;
/** Frequency of A4 in Hz. */
export const A4_FREQUENCY = 440;

/** Converts a MIDI note number to its frequency in Hz (12-tone equal temperament, A4 = 440 Hz). */
export function midiToFrequency(midi: number): number {
  return A4_FREQUENCY * 2 ** ((midi - A4_MIDI) / 12);
}
