// The latency adjustment, saved in the browser (VC-024) so it holds across sessions.
import { MAX_OFFSET_MS, MIN_OFFSET_MS } from '../../audio/latencyCalibration.ts';

export const LATENCY_OFFSET_KEY = 'vocal-coach.latencyOffsetMs';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** The saved adjustment in ms, clamped to -200..500; 0 when missing, invalid or unreadable. */
export function loadLatencyOffset(storage: StorageLike = localStorage): number {
  try {
    const raw = storage.getItem(LATENCY_OFFSET_KEY);
    if (raw === null || raw.trim() === '') return 0;
    const ms = Number(raw);
    if (!Number.isFinite(ms)) return 0;
    return Math.min(MAX_OFFSET_MS, Math.max(MIN_OFFSET_MS, ms));
  } catch {
    return 0;
  }
}

/** Saves the adjustment; errors (private mode, quota) are ignored. */
export function saveLatencyOffset(ms: number, storage: StorageLike = localStorage) {
  try {
    storage.setItem(LATENCY_OFFSET_KEY, String(ms));
  } catch {
    // Not saved; the value still applies for this session.
  }
}
