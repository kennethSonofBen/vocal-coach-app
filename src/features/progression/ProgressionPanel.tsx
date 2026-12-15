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
    <section aria-label="Progression" className="card progression-card">
      <h2 className="card__title">Progressive mode</h2>
      <label className="switch">
        <input
          type="checkbox"
          className="switch__input"
          checked={enabled && available}
          disabled={!available}
          onChange={(e) => onToggle(e.target.checked)}
        />{' '}
        Progressive accompaniment
      </label>
      {!available && (
        <p className="muted">Progressive accompaniment needs a score with other parts.</p>
      )}
      {available && enabled && (
        <>
          <div className="stage-bar" aria-hidden="true">
            {PROGRESSION_STAGES.map((_, i) => (
              <span
                key={i}
                className={
                  i <= progress.stage
                    ? 'stage-bar__segment stage-bar__segment--done'
                    : 'stage-bar__segment'
                }
              />
            ))}
          </div>
          <p className="progression-card__stage">
            {`Stage ${progress.stage + 1} of ${PROGRESSION_STAGES.length}: accompaniment ${stage.accompanimentPercent}%${muted ? ', your part muted' : ''}`}
          </p>
          <p className="progression-card__next">{nextStepText(progress)}</p>
          {/* Always rendered while the mode is on, empty before the first run (VC-025). */}
          <p className="progression-card__last-run">
            {progress.lastRatio !== undefined &&
              `Last run: ${percent(progress.lastRatio)}% (need ${percent(ADVANCE_THRESHOLD)}%)`}
          </p>
          <button type="button" className="btn btn--secondary" onClick={onReset}>
            Start over
          </button>
        </>
      )}
    </section>
  );
}
