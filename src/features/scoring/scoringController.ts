// Connects mic readings and the part player to a run scorer, outside React. The panel reads it
// with useSyncExternalStore, so only it re-renders, and only when the shown values change.
import type { PartPlayer } from '../../audio/partPlayer.ts';
import {
  buildTargets,
  createRunScorer,
  latencySeconds,
  type LatencyInputs,
  type RunResult,
  type RunScorer,
} from '../../audio/scoring.ts';
import type { TempoMap } from '../../audio/tempoMap.ts';
import type { Note } from '../../score/types.ts';

export interface ScoringSnapshot {
  hits: number;
  judged: number;
  /** Whether the latest frame inside a judged window was on pitch. */
  live?: 'on' | 'off';
  /** The latest judged note of this run. */
  last?: 'hit' | 'miss';
  /** The result of the last finished run, kept until the next run starts. */
  summary?: RunResult;
  running: boolean;
}

export interface StartRunOptions {
  player: Pick<PartPlayer, 'positionAtTime'>;
  notes: Note[];
  map: TempoMap;
  rate: number;
  fromQuarter: number;
  /** End of a bar range (VC-014); undefined scores to the end of the part. */
  toQuarter?: number;
}

export interface ScoringControllerOptions {
  /** Context latencies and analysis window, read at each reading. */
  getLatencyInputs: () => Omit<LatencyInputs, 'userOffsetMs'>;
  /** The user's latency adjustment, read at each reading. */
  getUserOffsetMs: () => number;
  onRunEnd?: (result: RunResult) => void;
}

export interface ScoringController {
  startRun(options: StartRunOptions): void;
  addReading(reading: { frequency: number } | null, contextTime: number): void;
  /** `false` finishes at once; `true` (natural end) finishes after a short grace period, so
   * readings still in flight (latency) count. */
  endRun(completed: boolean): void;
  /** Finishes a run in its grace period at once. Does nothing if no run is pending. */
  flush(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): ScoringSnapshot;
}

interface Run {
  player: Pick<PartPlayer, 'positionAtTime'>;
  scorer: RunScorer;
}

/** Extra time after the latency before a naturally ended run finishes. */
export const RUN_END_MARGIN_SEC = 0.1;
/** Upper bound of the grace period after a natural end. */
export const MAX_RUN_END_GRACE_SEC = 1;

const INITIAL: ScoringSnapshot = { hits: 0, judged: 0, running: false };

const sameSnapshot = (a: ScoringSnapshot, b: ScoringSnapshot) =>
  a.hits === b.hits &&
  a.judged === b.judged &&
  a.live === b.live &&
  a.last === b.last &&
  a.summary === b.summary &&
  a.running === b.running;

export function createScoringController({
  getLatencyInputs,
  getUserOffsetMs,
  onRunEnd,
}: ScoringControllerOptions): ScoringController {
  let run: Run | undefined;
  /** Set while a naturally ended run waits for its grace period. */
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let snapshot = INITIAL;
  const listeners = new Set<() => void>();

  const update = (next: ScoringSnapshot) => {
    if (sameSnapshot(snapshot, next)) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  const currentLatency = () =>
    latencySeconds({ ...getLatencyInputs(), userOffsetMs: getUserOffsetMs() });

  const finishRun = (completed: boolean) => {
    clearTimeout(pendingTimer);
    pendingTimer = undefined;
    if (!run) return;
    const result = run.scorer.finish(completed);
    run = undefined;
    update({
      hits: result.hits,
      judged: result.scorable,
      last: snapshot.last,
      summary: result,
      running: false,
    });
    onRunEnd?.(result);
  };

  const flush = () => {
    if (pendingTimer !== undefined) finishRun(true);
  };

  return {
    startRun({ player, notes, map, rate, fromQuarter, toQuarter }) {
      flush();
      const targets = buildTargets(notes, map, { rate, fromQuarter, toQuarter });
      run = { player, scorer: createRunScorer(targets) };
      update({ hits: 0, judged: 0, running: true });
    },
    addReading(reading, contextTime) {
      if (!run) return;
      const quarter = run.player.positionAtTime(contextTime - currentLatency());
      if (quarter === undefined) return;
      const judgements = run.scorer.add(quarter, reading?.frequency ?? null);
      const live = run.scorer.live();
      let { hits, judged, last } = snapshot;
      for (const judgement of judgements) {
        judged++;
        if (judgement.hit) hits++;
        last = judgement.hit ? 'hit' : 'miss';
      }
      update({
        ...snapshot,
        hits,
        judged,
        last,
        live: live ? (live.onPitch ? 'on' : 'off') : undefined,
      });
    },
    endRun(completed) {
      if (pendingTimer !== undefined) {
        // Already ended by itself: a later stop only cuts the grace period short.
        if (!completed) flush();
        return;
      }
      if (!run) return;
      if (!completed) {
        finishRun(false);
        return;
      }
      const graceSec = Math.min(
        MAX_RUN_END_GRACE_SEC,
        Math.max(0, currentLatency()) + RUN_END_MARGIN_SEC,
      );
      pendingTimer = setTimeout(() => finishRun(true), graceSec * 1000);
    },
    flush,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
  };
}
