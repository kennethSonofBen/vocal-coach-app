import { describe, expect, it } from 'vitest';
import { centsOff, harmonics, noise, sine } from '../test/signals.ts';
import { detectPitch } from './pitch.ts';

const RATES = [44100, 48000];
const NOTES: [string, number][] = [
  ['C2', 65.41],
  ['E2', 82.41],
  ['A2', 110],
  ['A3', 220],
  ['C4', 261.63],
  ['A4', 440],
  ['A5', 880],
  ['C6', 1046.5],
];

const expectWithin5Cents = (result: ReturnType<typeof detectPitch>, expected: number) => {
  expect(result).not.toBeNull();
  expect(Math.abs(centsOff(result!.frequency, expected))).toBeLessThanOrEqual(5);
};

describe('AC1: detectPitch signature, defaults and clarity range', () => {
  it('returns { frequency, clarity } with clarity in [0, 1]', () => {
    const result = detectPitch(sine(440, 48000), 48000);
    expect(result).toEqual({ frequency: expect.any(Number), clarity: expect.any(Number) });
    expect(result!.clarity).toBeGreaterThanOrEqual(0);
    expect(result!.clarity).toBeLessThanOrEqual(1);
  });

  it('keeps clarity in [0, 1] for harmonic-rich signals too', () => {
    const result = detectPitch(harmonics(220, 44100, [0.5, 1, 0.5]), 44100);
    expect(result!.clarity).toBeGreaterThanOrEqual(0);
    expect(result!.clarity).toBeLessThanOrEqual(1);
  });

  it('default minFrequency is 65: 65.41 Hz is found, 60 Hz is not', () => {
    expect(detectPitch(sine(65.41, 48000), 48000)).not.toBeNull();
    expect(detectPitch(sine(60, 48000), 48000)).toBeNull();
  });

  it('default maxFrequency is 1100: 1046.5 Hz is found, 1200 Hz is not', () => {
    expect(detectPitch(sine(1046.5, 48000), 48000)).not.toBeNull();
    expect(detectPitch(sine(1200, 48000), 48000)).toBeNull();
  });

  it('default minRms is 0.01: a sine with RMS 0.02 is found, one with RMS 0.005 is not', () => {
    // RMS of a sine = amplitude / sqrt(2)
    expect(detectPitch(sine(440, 48000, { amplitude: 0.02 * Math.SQRT2 }), 48000)).not.toBeNull();
    expect(detectPitch(sine(440, 48000, { amplitude: 0.005 * Math.SQRT2 }), 48000)).toBeNull();
  });

  it('honours options overriding the defaults', () => {
    expect(detectPitch(sine(440, 48000), 48000, { maxFrequency: 400 })).toBeNull();
    expect(detectPitch(sine(220, 48000), 48000, { minFrequency: 300 })).toBeNull();
    expect(detectPitch(sine(440, 48000, { amplitude: 0.05 }), 48000, { minRms: 0.1 })).toBeNull();
    expectWithin5Cents(
      detectPitch(sine(440, 48000, { amplitude: 0.005 }), 48000, { minRms: 0.001 }),
      440,
    );
  });

  it('does not modify the input frame', () => {
    const frame = sine(440, 48000);
    const copy = frame.slice();
    detectPitch(frame, 48000);
    expect(frame).toEqual(copy);
  });
});

describe('AC2: pure sines C2–C6 at 44.1 and 48 kHz within ±5 cents, clarity ≥ 0.9', () => {
  for (const rate of RATES) {
    for (const [name, f] of NOTES) {
      it(`${name} (${f} Hz) at ${rate} Hz`, () => {
        const result = detectPitch(sine(f, rate, { amplitude: 0.5 }), rate);
        expectWithin5Cents(result, f);
        expect(result!.clarity).toBeGreaterThanOrEqual(0.9);
        expect(result!.clarity).toBeLessThanOrEqual(1);
      });
    }
  }
});

describe('AC3: harmonic-rich signals, no octave errors', () => {
  const saw = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => 1 / n);
  const voice = [0.5, 1.0, 0.5];
  for (const rate of RATES) {
    for (const f of [110, 220, 440]) {
      it(`(a) sawtooth-like harmonics 1–8 at ${f} Hz, ${rate} Hz`, () => {
        expectWithin5Cents(detectPitch(harmonics(f, rate, saw), rate), f);
      });
      it(`(b) voice-like mix with a strong 2nd harmonic at ${f} Hz, ${rate} Hz`, () => {
        expectWithin5Cents(detectPitch(harmonics(f, rate, voice), rate), f);
      });
    }
  }
});

describe('AC4: independent of level and DC offset', () => {
  it('440 Hz at amplitude 0.05', () => {
    expectWithin5Cents(detectPitch(sine(440, 48000, { amplitude: 0.05 }), 48000), 440);
  });
  it('440 Hz at amplitude 1.0', () => {
    expectWithin5Cents(detectPitch(sine(440, 48000, { amplitude: 1 }), 48000), 440);
  });
  it('440 Hz with +0.3 DC offset', () => {
    expectWithin5Cents(detectPitch(sine(440, 48000, { dc: 0.3 }), 48000), 440);
  });
  it('a quiet sine on a large DC offset is still gated as quiet (RMS ignores DC)', () => {
    expect(detectPitch(sine(440, 48000, { amplitude: 0.001, dc: 0.5 }), 48000)).toBeNull();
  });
});

describe('AC5: silence and very quiet input → null', () => {
  for (const rate of RATES) {
    it(`all zeros at ${rate} Hz`, () => {
      expect(detectPitch(new Float32Array(2048), rate)).toBeNull();
    });
    it(`440 Hz at amplitude 0.001 at ${rate} Hz`, () => {
      expect(detectPitch(sine(440, rate, { amplitude: 0.001 }), rate)).toBeNull();
    });
  }
  it('a constant non-zero (DC only) frame', () => {
    expect(detectPitch(new Float32Array(2048).fill(0.4), 48000)).toBeNull();
  });
});

describe('AC6: white noise → null', () => {
  for (const seed of [1, 42, 1234, 99999]) {
    it(`seeded noise (seed ${seed}), amplitude 0.5`, () => {
      const frame = noise(seed, { amplitude: 0.5 });
      expect(detectPitch(frame, 48000)).toBeNull();
      expect(detectPitch(frame, 44100)).toBeNull();
    });
  }
  it('the noise generator is deterministic', () => {
    expect(noise(7)).toEqual(noise(7));
  });
});

describe('AC7: out of range → null', () => {
  for (const rate of RATES) {
    it(`40 Hz sine at ${rate} Hz`, () => {
      expect(detectPitch(sine(40, rate), rate)).toBeNull();
    });
    it(`2000 Hz sine at ${rate} Hz is not reported as its 1000 Hz sub-harmonic`, () => {
      expect(detectPitch(sine(2000, rate), rate)).toBeNull();
    });
  }
});

describe('AC8: frames shorter than 2 * ceil(sampleRate / minFrequency) throw RangeError', () => {
  it('1024 samples at 48000 Hz', () => {
    expect(() => detectPitch(new Float32Array(1024), 48000)).toThrow(RangeError);
  });
  it('an empty frame', () => {
    expect(() => detectPitch(new Float32Array(0), 48000)).toThrow(RangeError);
  });
  it('one sample short of the minimum, at both rates; the exact minimum is accepted', () => {
    for (const rate of RATES) {
      const min = 2 * Math.ceil(rate / 65);
      expect(() => detectPitch(new Float32Array(min - 1), rate)).toThrow(RangeError);
      expect(() => detectPitch(new Float32Array(min), rate)).not.toThrow();
    }
  });
  it('throws even for a silent short frame (length is checked before the RMS gate)', () => {
    expect(() => detectPitch(sine(440, 48000, { length: 1024 }), 48000)).toThrow(RangeError);
  });
  it('the minimum follows minFrequency from options', () => {
    // minFrequency 200 at 48 kHz needs 2 * 240 = 480 samples
    expect(() => detectPitch(new Float32Array(479), 48000, { minFrequency: 200 })).toThrow(
      RangeError,
    );
    expectWithin5Cents(
      detectPitch(sine(440, 48000, { length: 480 }), 48000, { minFrequency: 200 }),
      440,
    );
  });
});
