import { useSyncExternalStore } from 'react';
import { hitPercent } from '../../components/meters.ts';
import type { ScoringController } from '../scoring/scoringController.ts';

export interface HitSoFarProps {
  controller: Pick<ScoringController, 'subscribe' | 'getSnapshot'>;
}

/** Full screen's "Hit so far NN%" (VC-038): the run's hit rate, or "–" before anything is judged.
 * Mounted only in full screen, so the normal page has no extra subscription. */
export function HitSoFar({ controller }: HitSoFarProps) {
  const { hits, judged } = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return (
    <span className="fs-top__hit">
      Hit so far{' '}
      <span className="fs-top__value fs-top__hit-value">
        {judged > 0 ? `${hitPercent(hits, judged)}%` : '–'}
      </span>
    </span>
  );
}
