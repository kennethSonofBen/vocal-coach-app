import { describe, expect, it } from 'vitest';
import { describePitch, frequencyToMidi, midiToFrequency, midiToNoteName } from './notes.ts';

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

describe('AC9: frequencyToMidi returns a fractional MIDI number', () => {
  it('440 → 69, 261.63 → 60 (±0.001), 880 → 81', () => {
    expect(frequencyToMidi(440)).toBe(69);
    expect(Math.abs(frequencyToMidi(261.63) - 60)).toBeLessThanOrEqual(0.001);
    expect(frequencyToMidi(880)).toBe(81);
  });

  it('is fractional between notes: a quarter tone above A4 is 69.5', () => {
    expect(frequencyToMidi(440 * 2 ** (50 / 1200))).toBeCloseTo(69.5, 9);
    expect(frequencyToMidi(220)).toBeCloseTo(57, 9);
  });
});

describe('AC10: describePitch names the nearest note and whole cents in [-50, 49]', () => {
  it('spec examples', () => {
    expect(describePitch(440)).toEqual({ noteName: 'A4', cents: 0 });
    expect(describePitch(446)).toEqual({ noteName: 'A4', cents: 23 });
    expect(describePitch(435)).toEqual({ noteName: 'A4', cents: -20 });
    expect(describePitch(277.18)).toEqual({ noteName: 'C#4', cents: 0 });
    expect(describePitch(440 * 2 ** (60 / 1200))).toEqual({ noteName: 'A#4', cents: -40 });
  });

  it('ties at exactly ±50 cents round up to the higher note', () => {
    expect(describePitch(440 * 2 ** (50 / 1200))).toEqual({ noteName: 'A#4', cents: -50 });
    expect(describePitch(440 * 2 ** (-50 / 1200))).toEqual({ noteName: 'A4', cents: -50 });
  });

  it('49.6 cents above a note rounds to the note above at -50, never to +50', () => {
    expect(describePitch(440 * 2 ** (49.6 / 1200))).toEqual({ noteName: 'A#4', cents: -50 });
    expect(describePitch(440 * 2 ** (49.4 / 1200))).toEqual({ noteName: 'A4', cents: 49 });
  });

  it('crosses octave boundaries correctly (B3 + 60 cents → C4 -40)', () => {
    // B3 is MIDI 59
    expect(describePitch(440 * 2 ** ((59 - 69) / 12 + 60 / 1200))).toEqual({
      noteName: 'C4',
      cents: -40,
    });
  });

  it('covers the detector range: cents is always an integer in [-50, 49]', () => {
    for (let hz = 65; hz <= 1100; hz *= 1.0013) {
      const { noteName, cents } = describePitch(hz);
      expect(Number.isInteger(cents)).toBe(true);
      expect(cents).toBeGreaterThanOrEqual(-50);
      expect(cents).toBeLessThanOrEqual(49);
      expect(noteName).toMatch(/^[A-G]#?[1-6]$/);
    }
  });
});
