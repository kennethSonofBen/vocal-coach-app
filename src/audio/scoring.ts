// Scoring a sung run against the notes of a part. Pure: notes and readings in, judgements out.
import type { Note } from '../score/types.ts';
import { frequencyToMidi } from './notes.ts';
import { quarterToSeconds, secondsToQuarter, type TempoMap } from './tempoMap.ts';

/** One "onset slice" of a part: the notes sounding from one onset to the next. */
export interface ScoringTarget {
  startQuarter: number;
  endQuarter: number;
  /** Frames from here (after the onset settle time)… */
  judgeFromQuarter: number;
  /** …up to here (before the release trim) are judged. */
  judgeToQuarter: number;
  /** MIDI numbers sounding in the slice, sorted, no duplicates. */
  midis: number[];
}

export interface BuildTargetsOptions {
  rate: number;
  fromQuarter?: number;
  /** End of the run: onsets at or after it are dropped and target ends are cut to it. */
  toQuarter?: number;
  /** Ignored time after the onset, in seconds (at most 30% of the target). */
  settleSec?: number;
  /** Ignored time before the end, in seconds (at most 10% of the target). */
  releaseSec?: number;
}

const SETTLE_MAX_FRACTION = 0.3;
const RELEASE_MAX_FRACTION = 0.1;

/**
 * Splits `notes` at every distinct onset. Each slice ends at the next onset or when the last
 * note sounding at its start ends, so rests make no target and a held note counts in every slice.
 */
export function buildTargets(
  notes: Note[],
  map: TempoMap,
  {
    rate,
    fromQuarter = 0,
    toQuarter = Infinity,
    settleSec = 0.15,
    releaseSec = 0.05,
  }: BuildTargetsOptions,
): ScoringTarget[] {
  const sounding = notes.filter((n) => n.durationQuarter > 0);
  const onsets = [...new Set(sounding.map((n) => n.startQuarter))].sort((a, b) => a - b);
  const targets: ScoringTarget[] = [];
  onsets.forEach((start, i) => {
    if (start < fromQuarter || start >= toQuarter) return;
    const atStart = sounding.filter(
      (n) => n.startQuarter <= start && start < n.startQuarter + n.durationQuarter,
    );
    if (atStart.length === 0) return;
    const lastEnd = Math.max(...atStart.map((n) => n.startQuarter + n.durationQuarter));
    const end = Math.min(onsets[i + 1] ?? Infinity, lastEnd, toQuarter);
    const startSec = quarterToSeconds(map, start, rate);
    const endSec = quarterToSeconds(map, end, rate);
    const duration = endSec - startSec;
    const settle = Math.min(settleSec, SETTLE_MAX_FRACTION * duration);
    const release = Math.min(releaseSec, RELEASE_MAX_FRACTION * duration);
    targets.push({
      startQuarter: start,
      endQuarter: end,
      judgeFromQuarter: secondsToQuarter(map, startSec + settle, rate),
      judgeToQuarter: secondsToQuarter(map, endSec - release, rate),
      midis: [...new Set(atStart.map((n) => n.midi))].sort((a, b) => a - b),
    });
  });
  return targets;
}

/** True if `frequency` is within `toleranceCents` of any of `midis`. Octave errors are misses. */
export function isOnPitch(frequency: number | null, midis: number[], toleranceCents = 50): boolean {
  if (frequency === null || !Number.isFinite(frequency) || frequency <= 0) return false;
  const sung = frequencyToMidi(frequency);
  return midis.some((midi) => Math.abs(sung - midi) * 100 <= toleranceCents);
}

export interface TargetJudgement {
  targetIndex: number;
  hit: boolean;
  onPitchFrames: number;
  frames: number;
}

export interface RunResult {
  hits: number;
  /** Targets with at least one analysed frame. */
  scorable: number;
  /** `hits / scorable`, 0 when nothing was scorable. */
  ratio: number;
  /** True when the part played to its end. */
  completed: boolean;
  judgements: TargetJudgement[];
}

export interface LiveFrame {
  targetIndex: number;
  onPitch: boolean;
}

export interface RunScorer {
  /** Records a frame at score position `quarter`; returns the judgements that became final. */
  add(quarter: number, frequency: number | null): TargetJudgement[];
  /** The most recent frame, if it fell inside a judged window. */
  live(): LiveFrame | undefined;
  finish(completed: boolean): RunResult;
}

export interface RunScorerOptions {
  toleranceCents?: number;
  hitRatio?: number;
}

/** Judges each target as hit or missed from the frames recorded in its judged window. */
export function createRunScorer(
  targets: ScoringTarget[],
  { toleranceCents = 50, hitRatio = 0.5 }: RunScorerOptions = {},
): RunScorer {
  const frames = targets.map(() => 0);
  const onPitchFrames = targets.map(() => 0);
  const judgements: TargetJudgement[] = [];
  let nextToJudge = 0; // targets before this index are final
  let latest: LiveFrame | undefined;
  let result: RunResult | undefined;

  /** Finalises targets up to (excluding) `until`; returns the new judgements. */
  const judgeUpTo = (until: (target: ScoringTarget) => boolean): TargetJudgement[] => {
    const added: TargetJudgement[] = [];
    while (nextToJudge < targets.length && until(targets[nextToJudge])) {
      const i = nextToJudge++;
      if (frames[i] === 0) continue; // not scorable
      const judgement = {
        targetIndex: i,
        hit: onPitchFrames[i] / frames[i] >= hitRatio,
        onPitchFrames: onPitchFrames[i],
        frames: frames[i],
      };
      judgements.push(judgement);
      added.push(judgement);
    }
    return added;
  };

  return {
    add(quarter, frequency) {
      if (result) return [];
      latest = undefined;
      const index = targets.findIndex(
        (t) => t.judgeFromQuarter <= quarter && quarter < t.judgeToQuarter,
      );
      if (index >= nextToJudge) {
        const onPitch = isOnPitch(frequency, targets[index].midis, toleranceCents);
        frames[index]++;
        if (onPitch) onPitchFrames[index]++;
        latest = { targetIndex: index, onPitch };
      }
      return judgeUpTo((t) => t.judgeToQuarter <= quarter);
    },
    live: () => latest,
    finish(completed) {
      if (result) return result;
      if (completed) judgeUpTo(() => true);
      const hits = judgements.filter((j) => j.hit).length;
      const scorable = judgements.length;
      result = {
        hits,
        scorable,
        ratio: scorable === 0 ? 0 : hits / scorable,
        completed,
        judgements: [...judgements],
      };
      return result;
    },
  };
}

export interface LatencyInputs {
  /** `AudioContext.outputLatency`, in seconds, if the browser reports it. */
  outputLatency?: number;
  /** `AudioContext.baseLatency`, the fallback. */
  baseLatency?: number;
  /** Length of one analysed mic frame, in seconds. */
  analysisWindowSec: number;
  /** The user's adjustment, in milliseconds. */
  userOffsetMs: number;
}

const usable = (seconds: number | undefined) =>
  seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;

/** The context's own latency: `outputLatency` if usable, else `baseLatency`, else 0. */
export function contextLatencySeconds({
  outputLatency,
  baseLatency,
}: Pick<LatencyInputs, 'outputLatency' | 'baseLatency'>): number {
  return usable(outputLatency) ?? usable(baseLatency) ?? 0;
}

/** How long before a reading's context time the analysed sound was sung, in seconds. */
export function latencySeconds({
  outputLatency,
  baseLatency,
  analysisWindowSec,
  userOffsetMs,
}: LatencyInputs): number {
  const context = contextLatencySeconds({ outputLatency, baseLatency });
  return context + analysisWindowSec / 2 + userOffsetMs / 1000;
}
