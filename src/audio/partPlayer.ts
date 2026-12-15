import type { Score } from '../score/types.ts';
import { selectNotes } from '../score/voices.ts';
import { positionAt, type PlaybackAnchor } from './playbackClock.ts';
import { playbackEndQuarter, scheduleNotes, type ScheduledNote } from './schedule.ts';
import { buildTempoMap, quarterToSeconds } from './tempoMap.ts';
import {
  ATTACK_SEC,
  FORMANTS,
  MASTER_GAIN,
  PEAK_GAIN,
  RELEASE_SEC,
  VIBRATO_DELAY_SEC,
  VIBRATO_DEPTH_CENTS,
  VIBRATO_FADE_SEC,
  VIBRATO_RATE_HZ,
  VOICE_WAVEFORM,
} from './voiceTone.ts';

// Minimal Web Audio types, so tests can pass a fake context. A real AudioContext fits them.
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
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
  /** Plays from `fromQuarter`, or resumes after `pause()`, or starts at 0. */
  play(fromQuarter?: number): void;
  pause(): void;
  stop(): void;
  setRate(rate: number): void;
  positionQuarter(): number;
  /** Score quarter at AudioContext time `contextTime`; `undefined` when not playing, during the
   * lead-in before the first note, or past the end of the part. */
  positionAtTime(contextTime: number): number | undefined;
  isPlaying(): boolean;
  isPaused(): boolean;
  /** Called once when playback reaches the end of the part by itself. */
  onEnded?: () => void;
}

/** Time between `play()` and the first note, so the first note is not clipped. */
export const LEAD_SEC = 0.1;

interface Voice {
  nodes: AudioNodeLike[];
  sources: OscillatorNodeLike[];
  stopAt: number;
}

/** Builds the sound of one note: sawtooth + delayed vibrato + gain envelope, into `output`. */
function startVoice(
  ctx: AudioContextLike,
  note: ScheduledNote,
  startAt: number,
  output: AudioNodeLike,
): Voice {
  const start = startAt + note.startSec;
  const end = startAt + note.endSec;
  const stopAt = end + RELEASE_SEC;

  const osc = ctx.createOscillator();
  osc.type = VOICE_WAVEFORM;
  osc.frequency.value = note.frequency;

  const envelope = ctx.createGain();
  envelope.gain.value = 0;
  envelope.gain.setValueAtTime(0, start);
  const attackEnd = start + Math.min(ATTACK_SEC, (end - start) / 2);
  envelope.gain.linearRampToValueAtTime(PEAK_GAIN, attackEnd);
  envelope.gain.setValueAtTime(PEAK_GAIN, end);
  envelope.gain.linearRampToValueAtTime(0, stopAt);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = VIBRATO_RATE_HZ;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  depth.gain.setValueAtTime(0, start);
  depth.gain.setValueAtTime(0, start + VIBRATO_DELAY_SEC);
  depth.gain.linearRampToValueAtTime(
    VIBRATO_DEPTH_CENTS,
    start + VIBRATO_DELAY_SEC + VIBRATO_FADE_SEC,
  );

  lfo.connect(depth);
  depth.connect(osc.detune);
  osc.connect(envelope);
  envelope.connect(output);

  for (const source of [osc, lfo]) {
    source.start(start);
    source.stop(stopAt);
  }
  return { nodes: [osc, envelope, lfo, depth], sources: [osc, lfo], stopAt };
}

/** Shared "ah" formant filter bank and master gain. Returns its input and all its nodes. */
function createVoiceChain(ctx: AudioContextLike): { input: AudioNodeLike; nodes: AudioNodeLike[] } {
  const input = ctx.createGain();
  const master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  const nodes: AudioNodeLike[] = [input, master];
  for (const formant of FORMANTS) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = formant.frequency;
    filter.Q.value = formant.q;
    const gain = ctx.createGain();
    gain.gain.value = formant.gain;
    input.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    nodes.push(filter, gain);
  }
  master.connect(ctx.destination);
  return { input, nodes };
}

/**
 * Plays one part of a score with Web Audio: all its voices, or only `voice` when given (chord
 * notes within the played voices included).
 */
export function createPartPlayer(
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
): PartPlayer {
  const part = score.parts.find((p) => p.id === partId);
  const notes = part ? selectNotes(part, voice) : [];
  const map = buildTempoMap(score.tempos);
  const endQuarter = playbackEndQuarter({ notes });

  let rate = 1;
  let anchor: PlaybackAnchor | undefined; // set while playing
  let pausedQuarter: number | undefined; // set while paused
  let voices: Voice[] = [];
  let chainNodes: AudioNodeLike[] = [];
  let endTimer: ReturnType<typeof setTimeout> | undefined;

  const silence = () => {
    clearTimeout(endTimer);
    endTimer = undefined;
    const now = ctx.currentTime;
    for (const voice of voices) {
      if (voice.stopAt > now) for (const source of voice.sources) source.stop(now);
      for (const node of voice.nodes) node.disconnect();
    }
    for (const node of chainNodes) node.disconnect();
    voices = [];
    chainNodes = [];
    anchor = undefined;
  };

  const currentPosition = () => {
    if (anchor) return Math.min(positionAt(anchor, map, ctx.currentTime), endQuarter);
    return pausedQuarter ?? 0;
  };

  const checkEnd = () => {
    endTimer = undefined;
    if (!anchor) return;
    const position = positionAt(anchor, map, ctx.currentTime);
    if (position >= endQuarter) {
      silence();
      pausedQuarter = undefined;
      player.onEnded?.();
      return;
    }
    armEndTimer(position);
  };

  const armEndTimer = (from: number) => {
    // The timer only triggers the check; the audio clock decides.
    const remaining = quarterToSeconds(map, endQuarter, rate) - quarterToSeconds(map, from, rate);
    const lead = anchor ? Math.max(0, anchor.contextTime - ctx.currentTime) : 0;
    endTimer = setTimeout(checkEnd, (remaining + lead) * 1000 + 20);
  };

  const startFrom = (fromQuarter: number) => {
    silence();
    pausedQuarter = undefined;
    const startAt = ctx.currentTime + LEAD_SEC;
    anchor = { contextTime: startAt, quarter: fromQuarter, rate };
    const chain = createVoiceChain(ctx);
    chainNodes = chain.nodes;
    voices = scheduleNotes(notes, map, { fromQuarter, rate }).map((note) =>
      startVoice(ctx, note, startAt, chain.input),
    );
    armEndTimer(fromQuarter);
  };

  const player: PartPlayer = {
    play(fromQuarter) {
      if (fromQuarter === undefined && anchor) return; // already playing
      void Promise.resolve(ctx.resume()).catch(() => {});
      startFrom(fromQuarter ?? pausedQuarter ?? 0);
    },
    pause() {
      if (!anchor) return;
      const position = currentPosition();
      silence();
      pausedQuarter = position;
    },
    stop() {
      if (!anchor && pausedQuarter === undefined) return;
      silence();
      pausedQuarter = undefined;
    },
    setRate(newRate) {
      if (!Number.isFinite(newRate) || newRate <= 0) return;
      if (!anchor) {
        rate = newRate;
        return;
      }
      const position = currentPosition();
      rate = newRate;
      startFrom(position);
    },
    positionQuarter: currentPosition,
    positionAtTime(contextTime) {
      if (!anchor || contextTime < anchor.contextTime) return undefined;
      const position = positionAt(anchor, map, contextTime);
      return position > endQuarter ? undefined : position;
    },
    isPlaying: () => anchor !== undefined,
    isPaused: () => pausedQuarter !== undefined,
  };
  return player;
}
