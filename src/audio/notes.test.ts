import { describe, expect, it } from 'vitest';
import { midiToFrequency } from './notes.ts';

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
