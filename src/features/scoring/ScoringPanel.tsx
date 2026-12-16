import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  loopLabel,
  noteTitle,
  stripLabel,
  summarizeRun,
  type BarSpan,
  type RunSummary,
} from '../../audio/runSummary.ts';
import type { RunResult } from '../../audio/scoring.ts';
import { hitPercent } from '../../components/meters.ts';
import type { Measure } from '../../score/types.ts';
import type { ScoringController } from './scoringController.ts';

export interface ScoringPanelProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot'>;
  /** The latency adjustment held by the parent; the input starts from it (default 0). */
  userOffsetMs?: number;
  /** Called with the latency adjustment in ms whenever the input changes. */
  onUserOffsetMsChange?: (ms: number) => void;
  /** Extra settings (VC-024: latency calibration), the last item of the settings row. */
  children?: ReactNode;
  /** The score's performed measures, for the bar numbers of the run summary (VC-023). */
  measures?: readonly Measure[];
  /** The "Loop bar(s) …" shortcut: called with the missed bars' printed numbers. */
  onLoopBars?: (range: BarSpan) => void;
}

const NO_MEASURES: readonly Measure[] = [];
/** Above this many notes the strip cells lose their gaps. */
const DENSE_STRIP_NOTES = 48;

const MIN_OFFSET_MS = -200;
const MAX_OFFSET_MS = 500;
const OFFSET_STEP_MS = 10;

/** End-of-run summary text. */
function summaryText(result: RunResult): string {
  if (result.scorable === 0) return 'No notes scored. Was the microphone on?';
  const prefix = result.completed ? 'Run complete' : 'Run stopped';
  return `${prefix}: ${result.hits} of ${result.scorable} notes hit (${Math.round(result.ratio * 100)}%)`;
}

/** The run summary (VC-023): big percent, note-by-note strip and the loop shortcut row. */
function RunSummaryBlock({
  summary,
  onLoopBars,
}: {
  summary: RunSummary;
  onLoopBars?: (range: BarSpan) => void;
}) {
  const { missedBars } = summary;
  return (
    <div className="run-summary">
      <p className="run-summary__percent" aria-hidden="true">
        {`${summary.percent}%`}
        <span className="run-summary__unit"> hit</span>
      </p>
      <div
        className="run-strip"
        role="img"
        aria-label={stripLabel(summary)}
        data-dense={summary.notes.length > DENSE_STRIP_NOTES ? 'true' : undefined}
      >
        {summary.notes.map((note) => (
          <span
            key={note.targetIndex}
            className="run-strip__note"
            aria-hidden="true"
            data-status={note.status}
            data-bar={note.bar}
            title={noteTitle(note)}
          />
        ))}
      </div>
      <div className="run-summary__action">
        {missedBars && onLoopBars ? (
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => onLoopBars(missedBars)}
          >
            {loopLabel(missedBars)}
          </button>
        ) : (
          summary.counts.miss === 0 && <p className="muted">No missed bars</p>
        )}
      </div>
    </div>
  );
}

/** Live hit/miss feedback while a part plays, and a summary after each run. */
export function ScoringPanel({
  controller,
  userOffsetMs = 0,
  onUserOffsetMsChange,
  children,
  measures = NO_MEASURES,
  onLoopBars,
}: ScoringPanelProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const { report } = snapshot;
  const runSummary = useMemo(
    () => (report ? summarizeRun(report, measures) : undefined),
    [report, measures],
  );
  const showSummary =
    !snapshot.running &&
    snapshot.summary !== undefined &&
    runSummary !== undefined &&
    snapshot.summary.scorable > 0;
  // Local text, so partial input such as "-" can be typed.
  const [offset, setOffset] = useState(() => String(userOffsetMs));
  // A new value from outside (a measurement, or the clamped value) replaces the text, unless the
  // text already means that number; partial input is kept while the prop stays the same.
  const [shownProp, setShownProp] = useState(userOffsetMs);
  if (shownProp !== userOffsetMs) {
    setShownProp(userOffsetMs);
    if (offset.trim() === '' || Number(offset) !== userOffsetMs) setOffset(String(userOffsetMs));
  }

  const handleOffset = (value: string) => {
    setOffset(value);
    const ms = Number(value);
    if (value.trim() === '' || !Number.isFinite(ms)) return;
    onUserOffsetMsChange?.(Math.min(MAX_OFFSET_MS, Math.max(MIN_OFFSET_MS, ms)));
  };

  return (
    <section aria-label="Scoring" className="card scoring-card">
      <h2 className="card__title">This run</h2>
      {/* Reserved to the running layout, so idle, running and summary states keep one height
          (VC-025). The live slot is always there while running; the pill inside comes and goes. */}
      <div className="scoring-card__status">
        {snapshot.running ? (
          <>
            <p className="scoring-card__hits">{`Hits: ${snapshot.hits} of ${snapshot.judged}`}</p>
            <div className="progress-bar" aria-hidden="true">
              <div
                className="progress-bar__fill"
                style={{ width: `${hitPercent(snapshot.hits, snapshot.judged)}%` }}
              />
            </div>
            <div className="scoring-card__live">
              {snapshot.live && (
                <p
                  data-live={snapshot.live}
                  className={snapshot.live === 'on' ? 'pill pill--on' : 'pill pill--off'}
                >
                  {snapshot.live === 'on' ? 'On pitch' : 'Off pitch'}
                </p>
              )}
            </div>
          </>
        ) : showSummary ? (
          <RunSummaryBlock summary={runSummary} onLoopBars={onLoopBars} />
        ) : (
          !snapshot.summary && <p className="muted">Play with the microphone on to be scored.</p>
        )}
      </div>
      <div className="card__settings">
        <div className="scoring-card__run-line">
          {snapshot.running && snapshot.last && (
            <p>{`Last note: ${snapshot.last === 'hit' ? 'Hit' : 'Miss'}`}</p>
          )}
          <div aria-live="polite">
            {!snapshot.running && snapshot.summary && <p>{summaryText(snapshot.summary)}</p>}
          </div>
        </div>
        <label className="field">
          Latency adjustment (ms){' '}
          <input
            type="number"
            min={MIN_OFFSET_MS}
            max={MAX_OFFSET_MS}
            step={OFFSET_STEP_MS}
            value={offset}
            onChange={(e) => handleOffset(e.target.value)}
          />
        </label>
        {children}
      </div>
    </section>
  );
}
