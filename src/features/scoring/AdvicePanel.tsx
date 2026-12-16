import { useMemo, useSyncExternalStore } from 'react';
import { adviseRun } from '../../audio/advice.ts';
import type { ScoringController } from './scoringController.ts';

export interface AdvicePanelProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot'>;
}

/** Up to two tips on the last run (VC-029). Selects only the report, so it re-renders at run
 * end, run start and `clearReport`, not per reading. Not a region: a plain card. */
export function AdvicePanel({ controller }: AdvicePanelProps) {
  const report = useSyncExternalStore(controller.subscribe, () => controller.getSnapshot().report);
  const advice = useMemo(() => (report ? adviseRun(report) : []), [report]);
  return (
    <div className="card advice-card">
      <h2 className="card__title">Advice</h2>
      {/* Reserved to six lines in every state, so nothing below or beside it moves. */}
      <div className="advice-card__body">
        {advice.length > 0 ? (
          <ul className="advice-list">
            {advice.map((a) => (
              <li key={a.id} data-advice={a.id}>
                {a.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Advice on your singing appears here after a run.</p>
        )}
      </div>
    </div>
  );
}
