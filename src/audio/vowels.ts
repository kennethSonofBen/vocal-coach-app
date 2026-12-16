// Vowel of each lyric syllable (VC-028): spelling rules, a vowel timeline per part and the
// vowel changes of one playback run. Pure: no Web Audio, no React.
import type { Syllable } from '../score/lyrics.ts';
import { quarterToSeconds, type TempoMap } from './tempoMap.ts';
import { VOWEL_GLIDE_SEC, type Vowel } from './voiceTone.ts';

const WORDS: Record<string, Vowel> = {};
const addWords = (vowel: Vowel, words: string) => {
  for (const word of words.split(' ')) WORDS[word] = vowel;
};
addWords('ee', 'be he me we she');
addWords('oo', 'to do who you your through two');
addWords('ah', 'i my by thy why now how');
addWords('eh', 'earth');

const PAIRS: Record<string, Vowel> = {
  ee: 'ee',
  ea: 'ee',
  ie: 'ee',
  ei: 'ee',
  oo: 'oo',
  ue: 'oo',
  ui: 'oo',
  oa: 'oh',
  oe: 'oh',
  oi: 'oh',
  oy: 'oh',
  ai: 'eh',
  ay: 'eh',
  ey: 'eh',
  au: 'ah',
  ou: 'ah',
};

const SINGLES: Record<string, Vowel> = { a: 'ah', e: 'eh', i: 'ee', o: 'oh', u: 'oo', y: 'ee' };

const VOWEL_LETTERS = 'aeiouy';

/** Lowercase `a`-`z` only, accents removed. */
const normalise = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** The vowel sung on a lyric syllable, from its spelling; `undefined` when it has none. */
export function syllableVowel(text: string): Vowel | undefined {
  let s = normalise(text);
  if (s === '') return undefined;
  if (s in WORDS) return WORDS[s];
  if (s.includes('igh')) return 'ah';

  // Silent final e: consonant + e at the end, with another vowel letter before it.
  const n = s.length;
  if (
    n >= 3 &&
    s[n - 1] === 'e' &&
    !VOWEL_LETTERS.includes(s[n - 2]) &&
    [...s.slice(0, n - 2)].some((c) => VOWEL_LETTERS.includes(c))
  ) {
    s = s.slice(0, n - 1);
  }

  // Nucleus: the first run of vowel letters; `y` counts unless it is the first letter.
  const isVowel = (i: number) => 'aeiou'.includes(s[i]) || (s[i] === 'y' && i > 0);
  let start = 0;
  while (start < s.length && !isVowel(start)) start++;
  if (start === s.length) return undefined;
  let end = start;
  while (end < s.length && isVowel(end)) end++;
  const nucleus = s.slice(start, end);

  return PAIRS[nucleus.slice(0, 2)] ?? SINGLES[nucleus[0]];
}

export interface VowelEntry {
  startQuarter: number;
  vowel: Vowel;
}

/** Vowel changes of a part: one entry per syllable whose vowel differs from the previous one. */
export function vowelTimeline(syllables: Syllable[]): VowelEntry[] {
  const timeline: VowelEntry[] = [];
  for (const syllable of syllables) {
    const vowel = syllableVowel(syllable.text);
    if (vowel === undefined || vowel === timeline[timeline.length - 1]?.vowel) continue;
    timeline.push({ startQuarter: syllable.startQuarter, vowel });
  }
  return timeline;
}

export interface VowelChange {
  /** Seconds from the run's start. */
  sec: number;
  glideSec: number;
  vowel: Vowel;
}

export interface VowelChanges {
  initial: Vowel;
  changes: VowelChange[];
}

/** The vowel at a run's start and the changes inside it (`fromQuarter` < start < `toQuarter`). */
export function vowelChanges(
  timeline: VowelEntry[],
  map: TempoMap,
  { fromQuarter, toQuarter, rate }: { fromQuarter: number; toQuarter: number; rate: number },
): VowelChanges {
  let initial: Vowel = 'ah';
  for (const entry of timeline) if (entry.startQuarter <= fromQuarter) initial = entry.vowel;
  const fromSec = quarterToSeconds(map, fromQuarter, rate);
  const inside = timeline
    .filter((e) => fromQuarter < e.startQuarter && e.startQuarter < toQuarter)
    .map((e) => ({ sec: quarterToSeconds(map, e.startQuarter, rate) - fromSec, vowel: e.vowel }));
  const changes = inside.map((c, i) => {
    const next = inside[i + 1];
    const glideSec = next ? Math.min(VOWEL_GLIDE_SEC, (next.sec - c.sec) / 2) : VOWEL_GLIDE_SEC;
    return { sec: c.sec, glideSec, vowel: c.vowel };
  });
  return { initial, changes };
}
