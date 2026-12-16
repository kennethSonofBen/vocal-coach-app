import { describePitch } from '../../audio/notes.ts';

export interface PitchText {
  /** e.g. "A4 +23 cents", "A4 -20 cents", "A4 0 cents". */
  note: string;
  /** e.g. "446.0 Hz". */
  frequency: string;
}

/** The text the pitch panel shows for a detected frequency. */
export function formatPitch(hz: number): PitchText {
  const { noteName, cents } = describePitch(hz);
  const sign = cents > 0 ? '+' : '';
  return { note: `${noteName} ${sign}${cents} cents`, frequency: `${hz.toFixed(1)} Hz` };
}

const ZONE_WORDS = { flat: 'flat', 'in-tune': 'on pitch', sharp: 'sharp' } as const;

/** Full screen's line under the big note (VC-038), e.g. "+6 cents · on pitch", "-20 cents · flat". */
export function centsZoneText(cents: number, zone: keyof typeof ZONE_WORDS): string {
  const sign = cents > 0 ? '+' : '';
  return `${sign}${cents} cents · ${ZONE_WORDS[zone]}`;
}
