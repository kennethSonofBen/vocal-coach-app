// Generated test signals for pitch detection (no microphone in automated runs).

export const FRAME = 2048;

/** A sine at `frequency` Hz, plus an optional DC offset. */
export function sine(
  frequency: number,
  sampleRate: number,
  { amplitude = 0.5, length = FRAME, dc = 0 } = {},
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = dc + amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return out;
}

/** Sum of harmonics of `fundamental`; `amplitudes[n - 1]` is the amplitude of harmonic n. */
export function harmonics(
  fundamental: number,
  sampleRate: number,
  amplitudes: number[],
  length = FRAME,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  amplitudes.forEach((amp, k) => {
    const f = fundamental * (k + 1);
    for (let i = 0; i < length; i++) out[i] += amp * Math.sin((2 * Math.PI * f * i) / sampleRate);
  });
  return out;
}

/** Deterministic white noise in [-amplitude, amplitude] from a seeded PRNG (mulberry32). */
export function noise(seed: number, { amplitude = 0.5, length = FRAME } = {}) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = amplitude * (2 * next() - 1);
  return out;
}

/** Signed distance from `expected` to `actual` in cents. */
export function centsOff(actual: number, expected: number) {
  return 1200 * Math.log2(actual / expected);
}

/**
 * A decaying sine burst added onto `base` (copied): starts at `startSec`, lasts `lengthSec`,
 * amplitude `amplitude × exp(-t / decaySec)`. Built on `noise` for a floor: pass
 * `noise(seed, { amplitude, length })` as `base`.
 */
export function burst(
  base: Float32Array<ArrayBuffer>,
  sampleRate: number,
  {
    startSec,
    frequency = 440,
    amplitude = 0.5,
    decaySec = 0.04,
    lengthSec = 0.12,
  }: {
    startSec: number;
    frequency?: number;
    amplitude?: number;
    decaySec?: number;
    lengthSec?: number;
  },
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(base);
  const start = Math.round(startSec * sampleRate);
  const length = Math.round(lengthSec * sampleRate);
  for (let i = 0; i < length && start + i < out.length; i++) {
    if (start + i < 0) continue;
    const t = i / sampleRate;
    out[start + i] += amplitude * Math.exp(-t / decaySec) * Math.sin(2 * Math.PI * frequency * t);
  }
  return out;
}
