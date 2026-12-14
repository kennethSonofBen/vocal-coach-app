import { describe, expect, it } from 'vitest';
import { midiToFrequency, midiToNoteName } from './notes.ts';

describe('midiToFrequency', () => {
  it('maps A4 (69) to 440 Hz', () => {
    expect(midiToFrequency(69)).toBe(440);
  });

  it('maps A5 (81) to 880 Hz', () => {
    expect(midiToFrequency(81)).toBe(880);
  });

  it('maps middle C (60) to about 261.63 Hz', () => {
    expect(midiToFrequency(60)).toBeCloseTo(261.63, 2);
  });
});

describe('midiToNoteName', () => {
  it('names notes with sharps and octave numbers', () => {
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(61)).toBe('C#4');
    expect(midiToNoteName(69)).toBe('A4');
    expect(midiToNoteName(59)).toBe('B3');
  });

  it('crosses octave boundaries at C and covers the MIDI range ends', () => {
    expect(midiToNoteName(71)).toBe('B4');
    expect(midiToNoteName(72)).toBe('C5');
    expect(midiToNoteName(70)).toBe('A#4');
    expect(midiToNoteName(0)).toBe('C-1');
    expect(midiToNoteName(127)).toBe('G9');
  });
});
