// Generated mic input for latency calibration tests (VC-024): a noise floor plus a burst a fixed
// delay after each click, on the context timeline of a session started at `startTime`.
import type { FakeAnalyser, FakeAudioContext } from './fakeAudioContext.ts';
import { burst, noise } from './signals.ts';

const FFT = 8192;

export interface ClickAnswers {
  /** Sets the analyser's signal (by default the newest one, the calibration analyser) to the
   * 8192 samples ending at the context's current time. */
  feed(ctx: FakeAudioContext, analyser?: FakeAnalyser): void;
}

/** Answers `delaySec` after each of the 10 clicks (`startTime + 0.5 + i × 0.75`), or
 * `delaySec[i]` after click i; level 0 is a silent mic (noise floor only). */
export function clickAnswers(
  startTime: number,
  delaySec: number | number[],
  { level = 0.5, sampleRate = 48000 } = {},
): ClickAnswers {
  const pad = FFT;
  const from = startTime - pad / sampleRate; // context time of sample 0
  let samples = noise(3, { amplitude: 0.005, length: pad + 10 * sampleRate });
  if (level > 0) {
    for (let i = 0; i < 10; i++) {
      const delay = typeof delaySec === 'number' ? delaySec : delaySec[i];
      const startSec = startTime + 0.5 + i * 0.75 + delay - from;
      samples = burst(samples, sampleRate, { startSec, amplitude: level });
    }
  }
  return {
    feed(ctx, analyser = ctx.analysers.at(-1)) {
      if (!analyser) return;
      const end = Math.round((ctx.currentTime - from) * sampleRate);
      analyser.signal = samples.subarray(Math.max(0, end - FFT), end);
    },
  };
}
