// Progressive accompaniment (VC-013): pure stage logic. Each completed run with at least 80% of
// the notes hit raises the accompaniment one stage; the last stage mutes the user's own part.
import type { RunResult } from '../../audio/scoring.ts';

export interface ProgressionStage {
  /** Volume of the user's own guide part, in percent. */
  minePercent: number;
  /** Volume of every other track, in percent. */
  accompanimentPercent: number;
}

export const PROGRESSION_STAGES: readonly ProgressionStage[] = [
  { minePercent: 100, accompanimentPercent: 0 },
  { minePercent: 100, accompanimentPercent: 25 },
  { minePercent: 100, accompanimentPercent: 50 },
  { minePercent: 100, accompanimentPercent: 100 },
  { minePercent: 0, accompanimentPercent: 100 },
];

/** Hit ratio a completed run needs to advance one stage. */
export const ADVANCE_THRESHOLD = 0.8;

/** Ramp used when stage gains are applied to a player. */
export const PROGRESSION_RAMP_SEC = 1;

export interface Progress {
  /** Index into `PROGRESSION_STAGES` (0-based; shown as stage 1..5). */
  stage: number;
  /** Ratio of the last completed, scored run. */
  lastRatio?: number;
}

const LAST_STAGE = PROGRESSION_STAGES.length - 1;

export function initialProgress(): Progress {
  return { stage: 0 };
}

/** Applies a finished run. Stopped runs and runs with nothing scorable are ignored. */
export function applyRun(
  progress: Progress,
  result: Pick<RunResult, 'completed' | 'scorable' | 'ratio'>,
): { progress: Progress; advanced: boolean } {
  if (!result.completed || result.scorable <= 0) {
    return { progress: { ...progress }, advanced: false };
  }
  const advanced = result.ratio >= ADVANCE_THRESHOLD && progress.stage < LAST_STAGE;
  return {
    progress: { stage: advanced ? progress.stage + 1 : progress.stage, lastRatio: result.ratio },
    advanced,
  };
}

const clampStage = (stage: number) =>
  Number.isFinite(stage) ? Math.min(LAST_STAGE, Math.max(0, Math.trunc(stage))) : 0;

/** Gains (0–1) of the user's part and of the accompaniment at `stage` (clamped). */
export function stageGains(stage: number): { mine: number; accompaniment: number } {
  const { minePercent, accompanimentPercent } = PROGRESSION_STAGES[clampStage(stage)];
  return { mine: minePercent / 100, accompaniment: accompanimentPercent / 100 };
}

/** The "what's needed" line for the current stage. */
export function nextStepText(progress: Progress): string {
  const stage = clampStage(progress.stage);
  if (stage === LAST_STAGE) {
    return 'Final stage: your part is muted. Sing with the accompaniment only.';
  }
  const next = PROGRESSION_STAGES[stage + 1];
  const goal =
    next.minePercent === 0
      ? 'mute your part'
      : `raise the accompaniment to ${next.accompanimentPercent}%`;
  return `Hit at least ${Math.round(ADVANCE_THRESHOLD * 100)}% of your notes in a complete run to ${goal}.`;
}
