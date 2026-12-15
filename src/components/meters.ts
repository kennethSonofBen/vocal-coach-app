// Pure helpers for the visual meters (VC-021): the tuning meter in the pitch card and the
// hit-rate bar in the scoring card.

export type TuningZone = 'flat' | 'in-tune' | 'sharp';

export interface TuningMeter {
  /** Marker position from the left edge, 0..100 (50 is in tune). */
  percent: number;
  zone: TuningZone;
}

/** Cents within this distance of the note count as in tune. */
export const IN_TUNE_CENTS = 10;

/** Marker position and zone for a pitch `cents` away from the nearest note. */
export function tuningMeter(cents: number): TuningMeter {
  if (!Number.isFinite(cents)) return { percent: 50, zone: 'in-tune' };
  const percent = Math.min(100, Math.max(0, 50 + cents));
  const zone: TuningZone =
    cents < -IN_TUNE_CENTS ? 'flat' : cents > IN_TUNE_CENTS ? 'sharp' : 'in-tune';
  return { percent, zone };
}

/** Hits as a whole percentage of the judged notes; 0 when nothing was judged. */
export function hitPercent(hits: number, judged: number): number {
  if (judged <= 0) return 0;
  return Math.round((hits / judged) * 100);
}
