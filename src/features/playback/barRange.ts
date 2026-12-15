import type { Measure } from '../../score/types.ts';

export type BarRange =
  { ok: true; fromQuarter: number; toQuarter: number } | { ok: false; error: string };

/**
 * Resolves printed bar numbers (`from`, `to`, trimmed, exact match with `measure.number`) to a
 * quarter range of the performed `measures`. The start is the first measure numbered `from`;
 * the end is the first measure numbered `to` at or after it. Empty `from` is the start of the
 * score, empty `to` its end.
 */
export function resolveBarRange(measures: readonly Measure[], from: string, to: string): BarRange {
  const fromBar = from.trim();
  const toBar = to.trim();
  if (measures.length === 0) return { ok: true, fromQuarter: 0, toQuarter: 0 };

  let startIndex = 0;
  if (fromBar !== '') {
    startIndex = measures.findIndex((m) => m.number === fromBar);
    if (startIndex < 0) return { ok: false, error: `Bar ${fromBar} is not in this score.` };
  }

  let endIndex = measures.length - 1;
  if (toBar !== '') {
    if (!measures.some((m) => m.number === toBar)) {
      return { ok: false, error: `Bar ${toBar} is not in this score.` };
    }
    endIndex = measures.findIndex((m, i) => i >= startIndex && m.number === toBar);
    if (endIndex < 0) {
      return { ok: false, error: `Bar ${toBar} does not come after bar ${fromBar}.` };
    }
  }

  const start = measures[startIndex];
  const end = measures[endIndex];
  return {
    ok: true,
    fromQuarter: start.startQuarter,
    toQuarter: end.startQuarter + end.durationQuarter,
  };
}
