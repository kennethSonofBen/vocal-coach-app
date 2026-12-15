import type { Score } from '../score/types.ts';
import { createMixPlayer } from './mixPlayer.ts';

export { LEAD_SEC } from './mixPlayer.ts';

// Minimal Web Audio types, so tests can pass a fake context. A real AudioContext fits them.
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): unknown;
  disconnect(): void;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly destination: AudioNodeLike;
  createOscillator(): OscillatorNodeLike;
  createGain(): GainNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  resume(): Promise<void>;
}

export interface PartPlayer {
  /** Plays from `fromQuarter`, or resumes after `pause()`, or starts at 0. With `toQuarter`
   * (after the start, finite), the run ends there instead of at the end of the part; the range
   * end is kept by resume and `setRate`, and cleared by `stop()` and `play(from)` without it. */
  play(fromQuarter?: number, toQuarter?: number): void;
  pause(): void;
  stop(): void;
  setRate(rate: number): void;
  positionQuarter(): number;
  /** Score quarter at AudioContext time `contextTime`; `undefined` when not playing, during the
   * lead-in before the first note, or past the end of the part. */
  positionAtTime(contextTime: number): number | undefined;
  isPlaying(): boolean;
  isPaused(): boolean;
  /** Called once when playback reaches the end of the part (or of the range) by itself. */
  onEnded?: () => void;
}

/**
 * Plays one part of a score with Web Audio: all its voices, or only `voice` when given (chord
 * notes within the played voices included). A mix player with only the user's track.
 */
export function createPartPlayer(
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
): PartPlayer {
  return createMixPlayer(ctx, score, partId, voice, { soloMine: true });
}
