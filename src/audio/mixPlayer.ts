import { lyricSyllables } from '../score/lyrics.ts';
import type { Note, Score } from '../score/types.ts';
import { partVoices, selectNotes } from '../score/voices.ts';
import type {
  AudioContextLike,
  AudioNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
  PartPlayer,
} from './partPlayer.ts';
import { positionAt, type PlaybackAnchor } from './playbackClock.ts';
import { playbackEndQuarter, scheduleNotes, type ScheduledNote } from './schedule.ts';
import { buildTempoMap, quarterToSeconds } from './tempoMap.ts';
import {
  ACCOMPANIMENT_PEAK_GAIN,
  ACCOMPANIMENT_WAVEFORM,
  ATTACK_SEC,
  DEFAULT_ACCOMPANIMENT_GAIN,
  FORMANTS,
  MASTER_GAIN,
  PEAK_GAIN,
  RELEASE_SEC,
  VIBRATO_DELAY_SEC,
  VIBRATO_DEPTH_CENTS,
  VIBRATO_FADE_SEC,
  VIBRATO_RATE_HZ,
  VOICE_WAVEFORM,
  VOWEL_FORMANT_HZ,
} from './voiceTone.ts';
import { vowelChanges, vowelTimeline, type VowelChanges } from './vowels.ts';

/** Time between `play()` and the first note, so the first note is not clipped. */
export const LEAD_SEC = 0.1;

/** Default ramp of `setTrackGain`, so slider moves make no zipper noise. */
export const DEFAULT_GAIN_RAMP_SEC = 0.05;

/** Extra time after the last release before the nodes of a natural end are disconnected. */
const DRAIN_MARGIN_SEC = 0.05;

/** Id of the user's own track. */
export const MINE_TRACK_ID = 'mine';

/** One track of the mix: the user's part (`mine`), another voice of it, or another part. */
export interface MixTrack {
  id: string;
  label: string;
  mine: boolean;
}

export interface MixTrackNotes extends MixTrack {
  notes: Note[];
}

export interface MixPlayerOptions {
  /** Initial gain (0–1) per track id. */
  gains?: Record<string, number>;
  /** Initial gain (0–1) of every track except `'mine'`; `gains` wins for the ids it names. */
  accompanimentGain?: number;
}

export interface MixPlayer extends PartPlayer {
  tracks(): MixTrack[];
  /** Ramps the track's gain to `gain` (clamped to 0–1) over `rampSec` while playing; stores it
   * for the next `play()` otherwise. Unknown ids and non-finite gains are ignored. */
  setTrackGain(id: string, gain: number, rampSec?: number): void;
  /** Target gain of the track (`undefined` for an unknown id). */
  getTrackGain(id: string): number | undefined;
  /** `setTrackGain` on every track except `'mine'`. */
  setAccompanimentGain(gain: number, rampSec?: number): void;
  /** Whether the user's part sings the lyric vowels (on when created) or a plain "ah" (VC-028).
   * While playing, a change restarts from the current position, like `setRate`. */
  setSingVowels(on: boolean): void;
}

/**
 * Tracks of the mix, in order: the user's part (or its selected voice), then each other voice of
 * the part when `voice` is set, then each other part that has notes.
 */
export function mixTracks(score: Score, partId: string, voice?: string): MixTrackNotes[] {
  const part = score.parts.find((p) => p.id === partId);
  const mine: MixTrackNotes = {
    id: MINE_TRACK_ID,
    label: part ? (voice === undefined ? part.name : `${part.name}, voice ${voice}`) : partId,
    mine: true,
    notes: part ? selectNotes(part, voice) : [],
  };
  const tracks = [mine];
  if (part && voice !== undefined) {
    for (const info of partVoices(part)) {
      if (info.voice === voice) continue;
      tracks.push({
        id: `${part.id}#${info.voice}`,
        label: `${part.name}, voice ${info.voice}`,
        mine: false,
        notes: selectNotes(part, info.voice),
      });
    }
  }
  for (const other of score.parts) {
    if (other.id === partId || other.notes.length === 0) continue;
    tracks.push({ id: other.id, label: other.name, mine: false, notes: other.notes });
  }
  return tracks;
}

const clampGain = (gain: number) => Math.min(1, Math.max(0, gain));

/** Initial gain of every track id: defaults, then `accompanimentGain`, then `gains`. */
export function initialGains(
  tracks: readonly MixTrack[],
  options: MixPlayerOptions = {},
): Record<string, number> {
  const gains: Record<string, number> = {};
  const accompaniment =
    options.accompanimentGain !== undefined && Number.isFinite(options.accompanimentGain)
      ? clampGain(options.accompanimentGain)
      : DEFAULT_ACCOMPANIMENT_GAIN;
  for (const track of tracks) gains[track.id] = track.mine ? 1 : accompaniment;
  for (const [id, gain] of Object.entries(options.gains ?? {})) {
    if (id in gains && Number.isFinite(gain)) gains[id] = clampGain(gain);
  }
  return gains;
}

interface Voice {
  nodes: AudioNodeLike[];
  sources: OscillatorNodeLike[];
  stopAt: number;
}

/** Attack/release envelope gain of one note, from `start` to `end`, silent at `stopAt`. */
function createEnvelope(
  ctx: AudioContextLike,
  peak: number,
  start: number,
  end: number,
  stopAt: number,
): GainNodeLike {
  const envelope = ctx.createGain();
  envelope.gain.value = 0;
  envelope.gain.setValueAtTime(0, start);
  const attackEnd = start + Math.min(ATTACK_SEC, (end - start) / 2);
  envelope.gain.linearRampToValueAtTime(peak, attackEnd);
  envelope.gain.setValueAtTime(peak, end);
  envelope.gain.linearRampToValueAtTime(0, stopAt);
  return envelope;
}

/** Builds the sound of one of the user's notes: sawtooth + delayed vibrato + envelope. */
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
  const envelope = createEnvelope(ctx, PEAK_GAIN, start, end, stopAt);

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

/** Builds the sound of one accompaniment note: a plain triangle with an envelope. */
function startAccompanimentNote(
  ctx: AudioContextLike,
  note: ScheduledNote,
  startAt: number,
  output: AudioNodeLike,
): Voice {
  const start = startAt + note.startSec;
  const end = startAt + note.endSec;
  const stopAt = end + RELEASE_SEC;

  const osc = ctx.createOscillator();
  osc.type = ACCOMPANIMENT_WAVEFORM;
  osc.frequency.value = note.frequency;
  const envelope = createEnvelope(ctx, ACCOMPANIMENT_PEAK_GAIN, start, end, stopAt);
  osc.connect(envelope);
  envelope.connect(output);
  osc.start(start);
  osc.stop(stopAt);
  return { nodes: [osc, envelope], sources: [osc], stopAt };
}

/** Shared formant filter bank into `output`, starting at `vowels.initial` and gliding to each
 * vowel change of the run (VC-028). Returns its input and all its nodes. */
function createVoiceChain(
  ctx: AudioContextLike,
  output: AudioNodeLike,
  vowels: VowelChanges,
  startAt: number,
): { input: AudioNodeLike; nodes: AudioNodeLike[] } {
  const input = ctx.createGain();
  const nodes: AudioNodeLike[] = [input];
  FORMANTS.forEach((formant, i) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    let previous = VOWEL_FORMANT_HZ[vowels.initial][i];
    filter.frequency.value = previous;
    for (const change of vowels.changes) {
      const next = VOWEL_FORMANT_HZ[change.vowel][i];
      filter.frequency.setValueAtTime(previous, startAt + change.sec);
      filter.frequency.linearRampToValueAtTime(next, startAt + change.sec + change.glideSec);
      previous = next;
    }
    filter.Q.value = formant.q;
    const gain = ctx.createGain();
    gain.gain.value = formant.gain;
    input.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    nodes.push(filter, gain);
  });
  return { input, nodes };
}

/** Gain of a track: a linear ramp from `from` at `rampStart` to `target` at `rampEnd`. */
interface GainState {
  target: number;
  from: number;
  rampStart: number;
  rampEnd: number;
}

/** Value of a gain state at `time`. */
function gainAt(state: GainState, time: number): number {
  if (time >= state.rampEnd) return state.target;
  if (time <= state.rampStart) return state.from;
  const t = (time - state.rampStart) / (state.rampEnd - state.rampStart);
  return state.from + (state.target - state.from) * t;
}

interface Sounding {
  voices: Voice[];
  nodes: AudioNodeLike[];
}

interface InternalOptions extends MixPlayerOptions {
  /** Only the user's track (no accompaniment): used by `createPartPlayer`. */
  soloMine?: boolean;
}

/**
 * Plays the user's part (all its voices, or only `voice`) together with the rest of the score,
 * from one anchor, with one gain per track.
 */
export function createMixPlayer(
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
  options: InternalOptions = {},
): MixPlayer {
  const allTracks = mixTracks(score, partId, voice);
  const trackList = options.soloMine ? allTracks.filter((t) => t.mine) : allTracks;
  const map = buildTempoMap(score.tempos);
  const endQuarter = Math.max(0, ...trackList.map((t) => playbackEndQuarter(t)));
  const mineNotes = trackList.find((t) => t.mine)?.notes ?? [];
  const timeline = vowelTimeline(lyricSyllables(mineNotes, score.measures));
  let singVowels = true;

  const gainStates = new Map<string, GainState>(
    Object.entries(initialGains(trackList, options)).map(([id, target]) => [
      id,
      { target, from: target, rampStart: -Infinity, rampEnd: -Infinity },
    ]),
  );
  const trackGains = new Map<string, GainNodeLike>(); // set while playing

  let rate = 1;
  // End quarter of the current run: the part end, or an earlier range end (VC-014). Kept by
  // pause/resume and rate changes, and after a natural end until the next play or stop.
  let runEnd = endQuarter;
  let anchor: PlaybackAnchor | undefined; // set while playing
  // The anchor of a run that ended by itself, so late readings can still be mapped (VC-013).
  let endedAnchor: PlaybackAnchor | undefined;
  let pausedQuarter: number | undefined; // set while paused
  let sounding: Sounding = { voices: [], nodes: [] };
  let draining: Sounding[] = []; // after a natural end, until the last release is over
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let drainTimer: ReturnType<typeof setTimeout> | undefined;

  const disconnect = (s: Sounding) => {
    for (const v of s.voices) for (const node of v.nodes) node.disconnect();
    for (const node of s.nodes) node.disconnect();
  };

  /** Stops everything at once (Stop, Pause, rate change, new play). */
  const silence = () => {
    clearTimeout(endTimer);
    endTimer = undefined;
    clearTimeout(drainTimer);
    drainTimer = undefined;
    const now = ctx.currentTime;
    for (const s of [...draining, sounding]) {
      for (const v of s.voices) {
        if (v.stopAt > now) for (const source of v.sources) source.stop(now);
      }
      disconnect(s);
    }
    draining = [];
    sounding = { voices: [], nodes: [] };
    trackGains.clear();
    anchor = undefined;
    endedAnchor = undefined;
  };

  /** Natural end: lets the last releases ring out, then disconnects. */
  const finish = () => {
    clearTimeout(endTimer);
    endTimer = undefined;
    endedAnchor = anchor;
    anchor = undefined;
    pausedQuarter = undefined;
    trackGains.clear();
    const lastStop = Math.max(0, ...sounding.voices.map((v) => v.stopAt));
    draining.push(sounding);
    sounding = { voices: [], nodes: [] };
    clearTimeout(drainTimer);
    const waitSec = Math.max(RELEASE_SEC, lastStop - ctx.currentTime) + DRAIN_MARGIN_SEC;
    drainTimer = setTimeout(() => {
      drainTimer = undefined;
      for (const s of draining) disconnect(s);
      draining = [];
    }, waitSec * 1000);
    player.onEnded?.();
  };

  const currentPosition = () => {
    if (anchor) return Math.min(positionAt(anchor, map, ctx.currentTime), runEnd);
    return pausedQuarter ?? 0;
  };

  const checkEnd = () => {
    endTimer = undefined;
    if (!anchor) return;
    const position = positionAt(anchor, map, ctx.currentTime);
    if (position >= runEnd) {
      finish();
      return;
    }
    armEndTimer(position);
  };

  const armEndTimer = (from: number) => {
    // The timer only triggers the check; the audio clock decides.
    const remaining = quarterToSeconds(map, runEnd, rate) - quarterToSeconds(map, from, rate);
    const lead = anchor ? Math.max(0, anchor.contextTime - ctx.currentTime) : 0;
    endTimer = setTimeout(checkEnd, (remaining + lead) * 1000 + 20);
  };

  /** Sets a new track gain node to the track's current gain, continuing a running ramp. */
  const initTrackGain = (gain: GainNodeLike, state: GainState, now: number) => {
    const value = gainAt(state, now);
    gain.gain.value = value;
    if (now < state.rampEnd) {
      gain.gain.setValueAtTime(value, now);
      gain.gain.linearRampToValueAtTime(state.target, state.rampEnd);
    }
  };

  const startFrom = (fromQuarter: number) => {
    silence();
    pausedQuarter = undefined;
    const now = ctx.currentTime;
    const startAt = now + LEAD_SEC;
    anchor = { contextTime: startAt, quarter: fromQuarter, rate };

    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
    const nodes: AudioNodeLike[] = [master];
    const voices: Voice[] = [];
    for (const track of trackList) {
      const gain = ctx.createGain();
      initTrackGain(gain, gainStates.get(track.id)!, now);
      gain.connect(master);
      nodes.push(gain);
      trackGains.set(track.id, gain);
      let input: AudioNodeLike = gain;
      if (track.mine) {
        const vowels: VowelChanges = singVowels
          ? vowelChanges(timeline, map, { fromQuarter, toQuarter: runEnd, rate })
          : { initial: 'ah', changes: [] };
        const chain = createVoiceChain(ctx, gain, vowels, startAt);
        nodes.push(...chain.nodes);
        input = chain.input;
      }
      const start = track.mine ? startVoice : startAccompanimentNote;
      for (const note of scheduleNotes(track.notes, map, {
        fromQuarter,
        rate,
        toQuarter: runEnd,
      })) {
        voices.push(start(ctx, note, startAt, input));
      }
    }
    sounding = { voices, nodes };
    armEndTimer(fromQuarter);
  };

  const setTrackGain = (id: string, gain: number, rampSec = DEFAULT_GAIN_RAMP_SEC) => {
    const state = gainStates.get(id);
    if (!state || !Number.isFinite(gain)) return;
    const target = clampGain(gain);
    const node = trackGains.get(id);
    if (!node) {
      gainStates.set(id, { target, from: target, rampStart: -Infinity, rampEnd: -Infinity });
      return;
    }
    const ramp = Number.isFinite(rampSec) ? Math.max(0, rampSec) : DEFAULT_GAIN_RAMP_SEC;
    const now = ctx.currentTime;
    const value = gainAt(state, now);
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(value, now);
    node.gain.linearRampToValueAtTime(target, now + ramp);
    gainStates.set(id, { target, from: value, rampStart: now, rampEnd: now + ramp });
  };

  const player: MixPlayer = {
    play(fromQuarter, toQuarter) {
      if (fromQuarter === undefined && anchor) return; // already playing
      void Promise.resolve(ctx.resume()).catch(() => {});
      const resuming = fromQuarter === undefined && pausedQuarter !== undefined;
      const from = fromQuarter ?? pausedQuarter ?? 0;
      if (toQuarter !== undefined && Number.isFinite(toQuarter) && toQuarter > from) {
        runEnd = Math.min(toQuarter, endQuarter);
      } else if (!resuming) {
        runEnd = endQuarter;
      }
      startFrom(from);
    },
    pause() {
      if (!anchor) return;
      const position = currentPosition();
      silence();
      pausedQuarter = position;
    },
    stop() {
      endedAnchor = undefined;
      runEnd = endQuarter;
      if (!anchor && pausedQuarter === undefined && draining.length === 0) return;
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
      // After a natural end, times from the finished run still map (until play/stop).
      const from = anchor ?? endedAnchor;
      if (!from || contextTime < from.contextTime) return undefined;
      const position = positionAt(from, map, contextTime);
      return position > runEnd ? undefined : position;
    },
    isPlaying: () => anchor !== undefined,
    isPaused: () => pausedQuarter !== undefined,
    tracks: () => trackList.map(({ id, label, mine }) => ({ id, label, mine })),
    setTrackGain,
    getTrackGain: (id) => gainStates.get(id)?.target,
    setAccompanimentGain(gain, rampSec) {
      for (const track of trackList) if (!track.mine) setTrackGain(track.id, gain, rampSec);
    },
    setSingVowels(on) {
      if (on === singVowels) return;
      singVowels = on;
      if (anchor && timeline.length > 0) startFrom(currentPosition());
    },
  };
  return player;
}
