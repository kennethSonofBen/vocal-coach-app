import {
  ADVANCE_THRESHOLD,
  nextStepText,
  PROGRESSION_STAGES,
  type Progress,
} from './progression.ts';

export interface ProgressionPanelProps {
  /** Progressive mode is on. */
  enabled: boolean;
  /** The selection has accompaniment tracks to bring in. */
  available: boolean;
  progress: Progress;
  onToggle: (enabled: boolean) => void;
  onReset: () => void;
}

const percent = (ratio: number) => Math.round(ratio * 100);

/** Progressive accompaniment: the mode checkbox, the current stage and what is needed next. */
export function ProgressionPanel({
  enabled,
  available,
  progress,
  onToggle,
  onReset,
}: ProgressionPanelProps) {
  const stage = PROGRESSION_STAGES[progress.stage] ?? PROGRESSION_STAGES[0];
  const muted = stage.minePercent === 0;
  return (
    <section aria-label="Progression">
      <label>
        <input
          type="checkbox"
          checked={enabled && available}
          disabled={!available}
          onChange={(e) => onToggle(e.target.checked)}
        />{' '}
        Progressive accompaniment
      </label>
      {!available && <p>Progressive accompaniment needs a score with other parts.</p>}
      {available && enabled && (
        <>
          <p>
            {`Stage ${progress.stage + 1} of ${PROGRESSION_STAGES.length}: accompaniment ${stage.accompanimentPercent}%${muted ? ', your part muted' : ''}`}
          </p>
          <p>{nextStepText(progress)}</p>
          {progress.lastRatio !== undefined && (
            <p>{`Last run: ${percent(progress.lastRatio)}% (need ${percent(ADVANCE_THRESHOLD)}%)`}</p>
          )}
          <button type="button" onClick={onReset}>
            Start over
          </button>
        </>
      )}
    </section>
  );
}
