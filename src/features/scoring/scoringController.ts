// Connects mic readings and the part player to a run scorer, outside React. The panel reads it
// with useSyncExternalStore, so only it re-renders, and only when the shown values change.
import type { TracePoint } from '../../audio/lane.ts';
import { frequencyToMidi } from '../../audio/notes.ts';
import type { RunReport } from '../../audio/runSummary.ts';
import type { PartPlayer } from '../../audio/partPlayer.ts';
import {
  buildTargets,
  createRunScorer,
  latencySeconds,
  type LatencyInputs,
  type RunResult,
  type RunScorer,
  type ScoringTarget,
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
  /** The last finished run's report (VC-023), set with `summary` (`report.result === summary`).
   * Dropped by `startRun` and `clearReport`. */
  report?: RunReport;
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

/** What the pitch lane (VC-022) draws for the current or last run. Kept outside the snapshot,
 * so the scoring panel does not re-render per reading. */
export interface LaneData {
  targets: ScoringTarget[];
  /** Target index → hit. */
  judgements: ReadonlyMap<number, boolean>;
  /** Sung pitch, oldest first, at most 16 quarters behind the newest point. */
  trace: TracePoint[];
  fromQuarter: number;
  running: boolean;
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
  /** Lane data of the current or last run; undefined before the first run and after
   * `clearLane`. The same object is returned for one run (its contents change). */
  getLane(): LaneData | undefined;
  /** The playhead: the running run's player position, with no latency correction. */
  positionAtTime(contextTime: number): number | undefined;
  /** Drops the lane data and notifies subscribers (the snapshot is unchanged). */
  clearLane(): void;
  /** Drops the run report and notifies subscribers; `summary` and the lane are kept. Does
   * nothing without a report. */
  clearReport(): void;
}

interface Run {
  player: Pick<PartPlayer, 'positionAtTime'>;
  scorer: RunScorer;
  targets: ScoringTarget[];
  fromQuarter: number;
  toQuarter?: number;
  /** Every reading of the run, never pruned (VC-029). */
  trace: TracePoint[];
  map: TempoMap;
  rate: number;
}

interface MutableLane extends LaneData {
  judgements: Map<number, boolean>;
}

/** Trace points further behind the newest one are dropped. */
export const TRACE_KEEP_QUARTERS = 16;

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
  a.report === b.report &&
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
  let lane: MutableLane | undefined;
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
    const { targets, fromQuarter, toQuarter, trace, map, rate } = run;
    run = undefined;
    if (lane) {
      for (const j of result.judgements) lane.judgements.set(j.targetIndex, j.hit);
      lane.running = false;
    }
    update({
      hits: result.hits,
      judged: result.scorable,
      last: snapshot.last,
      summary: result,
      report: {
        result,
        targets,
        fromQuarter,
        toQuarter,
        performance: { trace, map, rate },
      },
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
      run = {
        player,
        scorer: createRunScorer(targets),
        targets,
        fromQuarter,
        toQuarter,
        trace: [],
        map,
        rate,
      };
      lane = { targets, judgements: new Map(), trace: [], fromQuarter, running: true };
      update({ hits: 0, judged: 0, running: true });
    },
    addReading(reading, contextTime) {
      if (!run) return;
      const quarter = run.player.positionAtTime(contextTime - currentLatency());
      if (quarter === undefined) return;
      const point = { quarter, midi: reading ? frequencyToMidi(reading.frequency) : null };
      run.trace.push(point);
      if (lane) {
        lane.trace.push(point);
        const oldest = quarter - TRACE_KEEP_QUARTERS;
        if (lane.trace.some((p) => p.quarter < oldest)) {
          lane.trace = lane.trace.filter((p) => p.quarter >= oldest);
        }
      }
      const judgements = run.scorer.add(quarter, reading?.frequency ?? null);
      const live = run.scorer.live();
      let { hits, judged, last } = snapshot;
      for (const judgement of judgements) {
        lane?.judgements.set(judgement.targetIndex, judgement.hit);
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
    getLane: () => lane,
    positionAtTime: (contextTime) => run?.player.positionAtTime(contextTime),
    clearLane() {
      if (!lane) return;
      lane = undefined;
      // The snapshot doesn't change, so the lane and lyrics need their own notification.
      for (const listener of [...listeners]) listener();
    },
    clearReport() {
      if (!snapshot.report) return;
      const next = { ...snapshot };
      delete next.report;
      update(next);
    },
  };
}
