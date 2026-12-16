// Settings of the synthesized "ah" voice used for playback. Tune these by ear.

/** One formant of the "ah" vowel: a bandpass filter and the gain of its output. */
export interface Formant {
  frequency: number;
  q: number;
  gain: number;
}

/** Formants of an "ah" vowel, summed with decreasing gain. */
export const FORMANTS: readonly Formant[] = [
  { frequency: 800, q: 6, gain: 1 },
  { frequency: 1150, q: 8, gain: 0.5 },
  { frequency: 2900, q: 12, gain: 0.25 },
];

/** Waveform of each note's main oscillator (rich in harmonics for the formants to shape). */
export const VOICE_WAVEFORM: OscillatorType = 'sawtooth';

/** Note envelope. */
export const ATTACK_SEC = 0.04;
export const RELEASE_SEC = 0.08;
export const PEAK_GAIN = 0.25;

/** Gain of the shared output after the formant filters. */
export const MASTER_GAIN = 1;

/** Vibrato: an LFO on the oscillator's `detune`, faded in after a delay so short notes stay steady. */
export const VIBRATO_RATE_HZ = 5.5;
export const VIBRATO_DEPTH_CENTS = 15;
export const VIBRATO_DELAY_SEC = 0.25;
export const VIBRATO_FADE_SEC = 0.3;

/** Accompaniment (the other parts): a soft plain tone, no vibrato and no formants, so the user's
 * own part (the "ah" voice) stays easy to pick out. Uses the same attack and release as above. */
export const ACCOMPANIMENT_WAVEFORM: OscillatorType = 'triangle';
export const ACCOMPANIMENT_PEAK_GAIN = 0.25;

/** Initial volume of every accompaniment track (0–1); the user's own track starts at 1. */
export const DEFAULT_ACCOMPANIMENT_GAIN = 0.5;

/** The five sung vowels of the user's voice (VC-028). */
export type Vowel = 'ah' | 'eh' | 'ee' | 'oh' | 'oo';

/** Formant frequencies (Hz) of each vowel, alto values; "ah" equals `FORMANTS`. Q and gain per
 * formant stay as in `FORMANTS` for every vowel. */
export const VOWEL_FORMANT_HZ: Record<Vowel, readonly [number, number, number]> = {
  ah: [800, 1150, 2900],
  eh: [400, 1600, 2700],
  ee: [350, 1700, 2700],
  oh: [450, 800, 2830],
  oo: [325, 700, 2530],
};

/** Time the formants glide from one vowel to the next. */
export const VOWEL_GLIDE_SEC = 0.03;
