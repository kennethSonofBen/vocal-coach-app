import { useState, useSyncExternalStore } from 'react';
import type { RunResult } from '../../audio/scoring.ts';
import type { ScoringController } from './scoringController.ts';

export interface ScoringPanelProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot'>;
  /** The latency adjustment held by the parent; the input starts from it (default 0). */
  userOffsetMs?: number;
  /** Called with the latency adjustment in ms whenever the input changes. */
  onUserOffsetMsChange?: (ms: number) => void;
}

const MIN_OFFSET_MS = -200;
const MAX_OFFSET_MS = 500;
const OFFSET_STEP_MS = 10;

/** End-of-run summary text. */
function summaryText(result: RunResult): string {
  if (result.scorable === 0) return 'No notes scored. Was the microphone on?';
  const prefix = result.completed ? 'Run complete' : 'Run stopped';
  return `${prefix}: ${result.hits} of ${result.scorable} notes hit (${Math.round(result.ratio * 100)}%)`;
}

/** Live hit/miss feedback while a part plays, and a summary after each run. */
export function ScoringPanel({
  controller,
  userOffsetMs = 0,
  onUserOffsetMsChange,
}: ScoringPanelProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  // Local text, so partial input such as "-" can be typed.
  const [offset, setOffset] = useState(() => String(userOffsetMs));

  const handleOffset = (value: string) => {
    setOffset(value);
    const ms = Number(value);
    if (value.trim() === '' || !Number.isFinite(ms)) return;
    onUserOffsetMsChange?.(Math.min(MAX_OFFSET_MS, Math.max(MIN_OFFSET_MS, ms)));
  };

  return (
    <section aria-label="Scoring">
      {snapshot.running ? (
        <>
          <p>{`Hits: ${snapshot.hits} of ${snapshot.judged}`}</p>
          {snapshot.live && (
            <p data-live={snapshot.live}>{snapshot.live === 'on' ? 'On pitch' : 'Off pitch'}</p>
          )}
          {snapshot.last && <p>{`Last note: ${snapshot.last === 'hit' ? 'Hit' : 'Miss'}`}</p>}
        </>
      ) : (
        !snapshot.summary && <p>Play with the microphone on to be scored.</p>
      )}
      <div aria-live="polite">
        {!snapshot.running && snapshot.summary && <p>{summaryText(snapshot.summary)}</p>}
      </div>
      <label>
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
    </section>
  );
}
