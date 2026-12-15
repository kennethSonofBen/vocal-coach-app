// Pitch detection with YIN (de Cheveigné & Kawahara, 2002). Pure: a frame of samples in, a pitch out.

export interface PitchOptions {
  /** Lowest frequency reported, in Hz. Also sets the longest lag searched. */
  minFrequency?: number;
  /** Highest frequency reported, in Hz. */
  maxFrequency?: number;
  /** YIN threshold on the cumulative mean normalised difference. */
  threshold?: number;
  /** Frames with an RMS (DC removed) below this count as silence. */
  minRms?: number;
}

export interface PitchResult {
  frequency: number;
  /** 0–1; 1 means perfectly periodic. */
  clarity: number;
}

export const PITCH_DEFAULTS: Required<PitchOptions> = {
  minFrequency: 65,
  maxFrequency: 1100,
  threshold: 0.15,
  minRms: 0.01,
};

/** Fewest samples `detectPitch` accepts at `sampleRate`: two periods of `minFrequency`. */
export function minFrameLength(sampleRate: number, minFrequency = PITCH_DEFAULTS.minFrequency) {
  return 2 * Math.ceil(sampleRate / minFrequency);
}

function rms(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i];
  const mean = sum / frame.length;
  let sq = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i] - mean;
    sq += v * v;
  }
  return Math.sqrt(sq / frame.length);
}

/**
 * Detects the fundamental frequency of `frame`, or `null` for silence, noise or a pitch outside
 * `[minFrequency, maxFrequency]`. Throws a `RangeError` if the frame is shorter than two periods
 * of `minFrequency`.
 */
export function detectPitch(
  frame: Float32Array,
  sampleRate: number,
  options: PitchOptions = {},
): PitchResult | null {
  const { minFrequency, maxFrequency, threshold, minRms } = { ...PITCH_DEFAULTS, ...options };
  const maxLag = Math.ceil(sampleRate / minFrequency);
  const needed = 2 * maxLag;
  if (frame.length < needed) {
    throw new RangeError(
      `Frame of ${frame.length} samples is too short; need at least ${needed} at ${sampleRate} Hz`,
    );
  }
  if (rms(frame) < minRms) return null;

  // Difference function d(τ) for τ = 1 … maxLag, then the cumulative mean normalised d'(τ).
  const window = frame.length - maxLag;
  const cmnd = new Float32Array(maxLag + 2);
  cmnd[0] = 1;
  let runningSum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let d = 0;
    for (let j = 0; j < window; j++) {
      const diff = frame[j] - frame[j + lag];
      d += diff * diff;
    }
    runningSum += d;
    cmnd[lag] = runningSum > 0 ? (d * lag) / runningSum : 1;
  }

  // First lag from 2 that drops below the threshold, then walk down to its local minimum.
  // Starting at 2 (not at sampleRate / maxFrequency) lets a too-high tone be rejected below
  // instead of being reported as a sub-harmonic.
  let lag = -1;
  for (let t = 2; t <= maxLag; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxLag && cmnd[t + 1] < cmnd[t]) t++;
      lag = t;
      break;
    }
  }
  if (lag < 0) return null;

  // Parabolic interpolation around the minimum for a sub-sample lag.
  let refined = lag;
  if (lag + 1 <= maxLag) {
    const a = cmnd[lag - 1];
    const b = cmnd[lag];
    const c = cmnd[lag + 1];
    const denom = a - 2 * b + c;
    if (denom > 0) refined = lag + (a - c) / (2 * denom);
  }

  const frequency = sampleRate / refined;
  if (frequency < minFrequency || frequency > maxFrequency) return null;
  const clarity = Math.min(1, Math.max(0, 1 - cmnd[lag]));
  return { frequency, clarity };
}
