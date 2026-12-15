// Mic latency calibration (VC-024): a click track answered by the singer. Pure: click times,
// a recording stitched from analyser frames, onset detection and the delay maths.

export const CLICK_INTERVAL_SEC = 0.75;
export const CLICK_COUNT = 10;
/** The first clicks are a count-in and are not measured. */
export const MEASURED_FROM = 2;
export const MEASURED_COUNT = CLICK_COUNT - MEASURED_FROM;
/** An onset in `[t + MATCH_WINDOW[0], t + MATCH_WINDOW[1])` answers the click at `t`. */
export const MATCH_WINDOW = [-0.25, 0.45] as const;
export const MIN_MATCHED = 5;
/** Largest median absolute deviation of the matched delays, in seconds. */
export const MAX_MAD_SEC = 0.03;

export const MIN_OFFSET_MS = -200;
export const MAX_OFFSET_MS = 500;

const BLOCK_SEC = 0.0025;
const ARM_SEC = 0.04;
const FLOOR_PERCENTILE = 0.2;
const FLOOR_FACTOR = 4;
const MIN_THRESHOLD = 0.01;

/** The click times in context seconds, count-in included. */
export function calibrationClicks(startTime: number): number[] {
  return Array.from({ length: CLICK_COUNT }, (_, i) => startTime + i * CLICK_INTERVAL_SEC);
}

/** Mic samples on the context timeline: index `i` is at `startTime + i / sampleRate`. */
export interface Recording {
  startTime: number;
  sampleRate: number;
  samples: Float32Array<ArrayBuffer>;
  /** 1 where a frame has written the sample. */
  covered: Uint8Array<ArrayBuffer>;
}

export function createRecording(
  startTime: number,
  durationSec: number,
  sampleRate: number,
): Recording {
  const length = Math.max(0, Math.round(durationSec * sampleRate));
  return {
    startTime,
    sampleRate,
    samples: new Float32Array(length),
    covered: new Uint8Array(length),
  };
}

/** Writes an analyser frame whose last sample is at `endTime` (the time it was read). */
export function writeFrame(recording: Recording, frame: ArrayLike<number>, endTime: number) {
  const { samples, covered, startTime, sampleRate } = recording;
  const end = Math.round((endTime - startTime) * sampleRate);
  const first = end - frame.length;
  const from = Math.max(0, first);
  const to = Math.min(samples.length, end);
  for (let i = from; i < to; i++) {
    samples[i] = frame[i - first];
    covered[i] = 1;
  }
}

/** Onset times (context seconds) of sounds that start after at least 40 ms of quiet. */
export function detectOnsets(recording: Recording): number[] {
  const { samples, covered, sampleRate, startTime } = recording;
  const block = Math.max(1, Math.round(BLOCK_SEC * sampleRate));
  const count = Math.floor(samples.length / block);
  const rms = new Float64Array(count);
  const full = new Uint8Array(count);
  const levels: number[] = [];
  for (let b = 0; b < count; b++) {
    let sum = 0;
    let all = 1;
    for (let i = b * block; i < (b + 1) * block; i++) {
      if (!covered[i]) all = 0;
      sum += samples[i] * samples[i];
    }
    full[b] = all;
    rms[b] = Math.sqrt(sum / block);
    if (all) levels.push(rms[b]);
  }
  if (levels.length === 0) return [];
  levels.sort((a, b) => a - b);
  const floor = levels[Math.floor(FLOOR_PERCENTILE * (levels.length - 1))];
  const threshold = Math.max(FLOOR_FACTOR * floor, MIN_THRESHOLD);
  const armAfter = ARM_SEC * sampleRate - 1e-9;

  const onsets: number[] = [];
  let quiet = 0; // samples of consecutive covered blocks below the threshold
  let armed = false;
  for (let b = 0; b < count; b++) {
    if (!full[b]) {
      armed = false;
      quiet = 0;
      continue;
    }
    if (rms[b] < threshold) {
      quiet += block;
      if (quiet >= armAfter) armed = true;
      continue;
    }
    quiet = 0;
    if (!armed) continue;
    armed = false;
    let onset = b * block;
    for (let i = b * block; i < (b + 1) * block; i++) {
      if (Math.abs(samples[i]) >= threshold) {
        onset = i;
        break;
      }
    }
    onsets.push(startTime + onset / sampleRate);
  }
  return onsets;
}

export type LatencyMeasurement =
  | { kind: 'ok'; delaySec: number; matched: number }
  | { kind: 'too-few'; matched: number }
  | { kind: 'uneven'; matched: number };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Pairs each measured click with its first answering onset; the delay is their median. */
export function measureLatency(clicks: number[], onsets: number[]): LatencyMeasurement {
  const delays: number[] = [];
  for (const t of clicks.slice(MEASURED_FROM)) {
    const onset = onsets.find((o) => o >= t + MATCH_WINDOW[0] && o < t + MATCH_WINDOW[1]);
    if (onset !== undefined) delays.push(onset - t);
  }
  const matched = delays.length;
  if (matched < MIN_MATCHED) return { kind: 'too-few', matched };
  const delaySec = median(delays);
  const mad = median(delays.map((d) => Math.abs(d - delaySec)));
  if (mad > MAX_MAD_SEC) return { kind: 'uneven', matched };
  return { kind: 'ok', delaySec, matched };
}

/** The latency adjustment (ms, step 10, clamped) that makes scoring use the measured delay. */
export function offsetFromDelay(delaySec: number, contextLatencySec: number): number {
  const ms = Math.round(((delaySec - contextLatencySec) * 1000) / 10) * 10;
  return Math.min(MAX_OFFSET_MS, Math.max(MIN_OFFSET_MS, ms)) || 0;
}
