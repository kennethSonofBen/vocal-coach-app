// One latency calibration run (VC-024), outside React: plays the clicks, records the mic from an
// analyser once per animation frame, then measures the delay. The UI reads it with
// useSyncExternalStore; subscribers hear only state changes, never one per frame.
import {
  calibrationClicks,
  CLICK_COUNT,
  createRecording,
  detectOnsets,
  MATCH_WINDOW,
  MEASURED_FROM,
  measureLatency,
  offsetFromDelay,
  writeFrame,
} from '../../audio/latencyCalibration.ts';
import type { AudioContextLike } from '../../audio/partPlayer.ts';
import { contextLatencySeconds } from '../../audio/scoring.ts';
import type { PitchAudioContextLike } from '../pitch/usePitch.ts';

export type CalibrationState =
  | { kind: 'idle' }
  | { kind: 'running'; heard: number }
  | { kind: 'done'; delayMs: number; offsetMs: number }
  | { kind: 'failed'; reason: 'too-few' | 'uneven' };

export type CalibrationResult = Extract<CalibrationState, { kind: 'done' | 'failed' }>;

/** The parts of an AudioContext a calibration uses; a real one and `FakeAudioContext` fit. */
export type CalibrationContext = Pick<
  AudioContextLike,
  'currentTime' | 'destination' | 'createOscillator' | 'createGain'
> &
  Pick<PitchAudioContextLike, 'sampleRate' | 'createMediaStreamSource' | 'createAnalyser'> & {
    readonly outputLatency?: number;
    readonly baseLatency?: number;
  };

export interface CalibrationSessionOptions {
  ctx: CalibrationContext;
  stream: MediaStream;
  /** Called once when the measurement ends (not on cancel). */
  onEnd?: (result: CalibrationResult) => void;
}

export interface CalibrationSession {
  start(): void;
  /** Stops the clicks and the recording and returns to idle. Does nothing once ended. */
  cancel(): void;
  getState(): CalibrationState;
  subscribe(listener: () => void): () => void;
}

/** Time from `start()` to the first (count-in) click. */
export const LEAD_IN_SEC = 0.5;
export const CLICK_FREQUENCY = 1000;
export const CLICK_GAIN = 0.3;
const CLICK_RAMP_SEC = 0.03;
const CLICK_STOP_SEC = 0.04;
export const CALIBRATION_FFT_SIZE = 8192;
/** Recorded after the last click's match window. */
const TAIL_SEC = 0.1;

const IDLE: CalibrationState = { kind: 'idle' };

export function createCalibrationSession({
  ctx,
  stream,
  onEnd,
}: CalibrationSessionOptions): CalibrationSession {
  let state: CalibrationState = IDLE;
  const listeners = new Set<() => void>();
  let teardown: (() => void) | undefined;

  const setState = (next: CalibrationState) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    start() {
      if (state.kind === 'running') return;
      const startTime = ctx.currentTime;
      const clicks = calibrationClicks(startTime + LEAD_IN_SEC);
      const oscillators = clicks.map((t) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = CLICK_FREQUENCY;
        gain.gain.value = 0;
        gain.gain.setValueAtTime(CLICK_GAIN, t);
        gain.gain.linearRampToValueAtTime(0, t + CLICK_RAMP_SEC);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + CLICK_STOP_SEC);
        return { osc, gain, stopAt: t + CLICK_STOP_SEC };
      });

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = CALIBRATION_FFT_SIZE;
      source.connect(analyser as never);
      const buffer = new Float32Array(analyser.fftSize);
      const endTime = clicks[CLICK_COUNT - 1] + MATCH_WINDOW[1] + TAIL_SEC;
      const recording = createRecording(startTime, endTime - startTime, ctx.sampleRate);
      const measured = clicks.slice(MEASURED_FROM);
      const heardAt = (time: number) => measured.filter((t) => t <= time).length;

      let frame = 0;
      const disconnectInput = () => {
        cancelAnimationFrame(frame);
        source.disconnect();
        analyser.disconnect();
      };
      teardown = () => {
        disconnectInput();
        const now = ctx.currentTime;
        for (const { osc, gain, stopAt } of oscillators) {
          if (stopAt > now) osc.stop(now);
          osc.disconnect();
          gain.disconnect();
        }
      };

      const read = () => {
        const now = ctx.currentTime;
        analyser.getFloatTimeDomainData(buffer);
        writeFrame(recording, buffer, now);
        if (now > endTime) {
          disconnectInput();
          teardown = undefined;
          const measurement = measureLatency(clicks, detectOnsets(recording));
          const result: CalibrationResult =
            measurement.kind === 'ok'
              ? {
                  kind: 'done',
                  delayMs: Math.round(measurement.delaySec * 1000),
                  offsetMs: offsetFromDelay(
                    measurement.delaySec,
                    contextLatencySeconds({
                      outputLatency: ctx.outputLatency,
                      baseLatency: ctx.baseLatency,
                    }),
                  ),
                }
              : { kind: 'failed', reason: measurement.kind };
          setState(result);
          onEnd?.(result);
          return;
        }
        const heard = heardAt(now);
        if (state.kind === 'running' && state.heard !== heard) setState({ kind: 'running', heard });
        frame = requestAnimationFrame(read);
      };
      frame = requestAnimationFrame(read);
      setState({ kind: 'running', heard: heardAt(ctx.currentTime) });
    },
    cancel() {
      if (!teardown) return;
      teardown();
      teardown = undefined;
      setState(IDLE);
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
