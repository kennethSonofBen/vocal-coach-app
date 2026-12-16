// VC-028: vowel of each lyric syllable, the vowel timeline and the vowel changes of a run.
import { describe, expect, it } from 'vitest';
import { lyricSyllables, type Syllable } from '../score/lyrics.ts';
import twoPartsXml from '../score/fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from '../score/parseMusicXml.ts';
import { splitVoiceParts } from '../score/splitVoices.ts';
import { unrollScore } from '../score/unroll.ts';
import { selectNotes } from '../score/voices.ts';
import { buildTempoMap } from './tempoMap.ts';
import { FORMANTS, VOWEL_FORMANT_HZ, VOWEL_GLIDE_SEC, type Vowel } from './voiceTone.ts';
import { syllableVowel, vowelChanges, vowelTimeline, type VowelEntry } from './vowels.ts';

describe('VC-028 vowel table', () => {
  it('has the five alto vowels and the glide time', () => {
    expect(VOWEL_FORMANT_HZ).toEqual({
      ah: [800, 1150, 2900],
      eh: [400, 1600, 2700],
      ee: [350, 1700, 2700],
      oh: [450, 800, 2830],
      oo: [325, 700, 2530],
    });
    expect(VOWEL_GLIDE_SEC).toBe(0.03);
  });

  it('"ah" equals the FORMANTS frequencies', () => {
    expect([...VOWEL_FORMANT_HZ.ah]).toEqual(FORMANTS.map((f) => f.frequency));
  });
});

describe('VC-028 syllableVowel rules', () => {
  it.each([
    ['_', undefined],
    ['-', undefined],
    ['1.', undefined],
    ['', undefined],
    ['GLO', 'oh'],
    ['Glória', 'oh'],
    ['“Sing,”', 'ee'],
  ] as const)('1. normalise: %j → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });

  it.each([
    ...['be', 'he', 'me', 'we', 'she'].map((w) => [w, 'ee'] as const),
    ...['to', 'do', 'who', 'you', 'your', 'through', 'two'].map((w) => [w, 'oo'] as const),
    ...['i', 'my', 'by', 'thy', 'why', 'now', 'how'].map((w) => [w, 'ah'] as const),
    ['earth', 'eh'],
    ['We', 'ee'],
  ] as const)('2. word list: %s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });

  it.each(['high', 'night', 'light', 'sighs'])('3. "igh": %s → ah', (text) => {
    expect(syllableVowel(text)).toBe('ah');
  });

  it.each([
    ['time', 'ee'], // tim
    ['peace', 'ee'], // peac
    ['love', 'oh'], // lov
    ['le', 'eh'], // unchanged
    ['the', 'eh'], // unchanged
    ['tree', 'ee'], // vowel before the e: unchanged
  ] as const)('4. silent final e: %s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });

  it.each([
    ['ry', 'ee'], // y is a vowel after the first letter
    ['glo', 'oh'],
    ['yes', 'eh'], // y as first letter is a consonant
    ['hm', undefined],
    ['strength', 'eh'],
  ] as const)('5. nucleus: %s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });

  it.each([
    ['seen', 'ee'],
    ['sea', 'ee'],
    ['lie', 'ee'],
    ['vein', 'ee'],
    ['moon', 'oo'],
    ['blue', 'oo'],
    ['suit', 'oo'],
    ['boat', 'oh'],
    ['doe', 'oh'],
    ['coin', 'oh'],
    ['joy', 'oh'],
    ['rain', 'eh'],
    ['day', 'eh'],
    ['they', 'eh'],
    ['laud', 'ah'],
    ['out', 'ah'],
    ['a', 'ah'],
    ['e', 'eh'],
    ['in', 'ee'],
    ['on', 'oh'],
    ['us', 'oo'],
    ['Ky', 'ee'],
  ] as const)('6. map the nucleus: %s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });
});

describe('VC-028 syllableVowel examples', () => {
  it.each([
    // two-parts
    ['Hal', 'ah'],
    ['le', 'eh'],
    ['lu', 'oo'],
    ['ja', 'ah'],
    // satb-two-staves
    ['Glo', 'oh'],
    ['ry', 'ee'],
    ['be', 'ee'],
    ['to', 'oo'],
    ['God', 'oh'],
    ['on', 'oh'],
    ['high', 'ah'],
    ['now', 'ah'],
    // hymn-shared-lyrics
    ['Sing', 'ee'],
    ['Hear', 'ee'],
    ['we', 'ee'],
    ['the', 'eh'],
    ['bells', 'eh'],
    ['Peace', 'ee'],
    ['ring', 'ee'],
    ['ing', 'ee'],
    ['earth', 'eh'],
    ['out', 'ah'],
    // others
    ['Glória', 'oh'],
    ['Ky', 'ee'],
    ['ri', 'ee'],
    ['e', 'eh'],
    ['they', 'eh'],
    ['boat', 'oh'],
    ['rain', 'eh'],
  ] as const)('%s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });

  it.each([
    ['come', 'oh'], // sung "uh"
    ['heart', 'ee'], // sung "ah"
    ['key', 'eh'], // sung "ee"
    ['soul', 'ah'], // sung "oh"
  ] as const)('known miss: %s → %s', (text, vowel) => {
    expect(syllableVowel(text)).toBe(vowel);
  });
});

const syl = (text: string, startQuarter: number): Syllable => ({
  text,
  startQuarter,
  endQuarter: startQuarter + 1,
  measureIndex: 0,
  wordStart: true,
});

describe('VC-028 vowelTimeline', () => {
  it('two-parts Soprano', () => {
    const score = unrollScore(splitVoiceParts(parseMusicXml(twoPartsXml)));
    const part = score.parts.find((p) => p.name === 'Soprano')!;
    const syllables = lyricSyllables(selectNotes(part), score.measures);
    expect(vowelTimeline(syllables)).toEqual([
      { startQuarter: 0, vowel: 'ah' },
      { startQuarter: 1, vowel: 'eh' },
      { startQuarter: 3, vowel: 'oo' },
      { startQuarter: 4, vowel: 'ah' },
    ]);
  });

  it('skips syllables without a vowel and repeated vowels', () => {
    expect(
      vowelTimeline([syl('Glo', 0), syl('_', 1), syl('ry', 2), syl('be', 3), syl('to', 4)]),
    ).toEqual([
      { startQuarter: 0, vowel: 'oh' },
      { startQuarter: 2, vowel: 'ee' },
      { startQuarter: 4, vowel: 'oo' },
    ]);
  });

  it('is empty for no syllables', () => {
    expect(vowelTimeline([])).toEqual([]);
  });
});

describe('VC-028 vowelChanges', () => {
  const map = buildTempoMap([{ startQuarter: 0, bpm: 60 }]);
  const entry = (startQuarter: number, vowel: Vowel): VowelEntry => ({ startQuarter, vowel });
  const timeline = [entry(0, 'ah'), entry(1, 'eh'), entry(3, 'oo'), entry(4, 'ah')];
  const brief = (r: ReturnType<typeof vowelChanges>) => ({
    initial: r.initial,
    changes: r.changes.map((c) => [c.sec, c.vowel]),
  });

  it('from 0 to 9 at rate 1', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 0, toQuarter: 9, rate: 1 });
    expect(brief(r)).toEqual({
      initial: 'ah',
      changes: [
        [1, 'eh'],
        [3, 'oo'],
        [4, 'ah'],
      ],
    });
    expect(r.changes.map((c) => c.glideSec)).toEqual([0.03, 0.03, 0.03]);
  });

  it('from 1.5: starts at eh', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 1.5, toQuarter: 9, rate: 1 });
    expect(brief(r)).toEqual({
      initial: 'eh',
      changes: [
        [1.5, 'oo'],
        [2.5, 'ah'],
      ],
    });
  });

  it('from 3: the start equals an entry', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 3, toQuarter: 9, rate: 1 });
    expect(brief(r)).toEqual({ initial: 'oo', changes: [[1, 'ah']] });
  });

  it('from 0 to 3.5: only changes before the end', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 0, toQuarter: 3.5, rate: 1 });
    expect(brief(r).changes).toEqual([
      [1, 'eh'],
      [3, 'oo'],
    ]);
  });

  it('a change at the end is not scheduled', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 0, toQuarter: 3, rate: 1 });
    expect(brief(r).changes).toEqual([[1, 'eh']]);
  });

  it('from 0 at rate 0.5', () => {
    const r = vowelChanges(timeline, map, { fromQuarter: 0, toQuarter: 9, rate: 0.5 });
    expect(r.changes.map((c) => c.sec)).toEqual([2, 6, 8]);
  });

  it('shortens the glide to half the gap to the next change', () => {
    const close = [entry(0, 'ah'), entry(1, 'eh'), entry(1.01, 'oo')];
    const r = vowelChanges(close, map, { fromQuarter: 0, toQuarter: 9, rate: 1 });
    expect(r.changes).toHaveLength(2);
    expect(r.changes[0].sec).toBeCloseTo(1, 9);
    expect(r.changes[0].glideSec).toBeCloseTo(0.005, 9);
    expect(r.changes[1].sec).toBeCloseTo(1.01, 9);
    expect(r.changes[1].glideSec).toBe(0.03);
  });

  it('starts at ah before the first entry, and with an empty timeline', () => {
    const late = [entry(2, 'ee')];
    expect(vowelChanges(late, map, { fromQuarter: 0, toQuarter: 9, rate: 1 })).toEqual({
      initial: 'ah',
      changes: [{ sec: 2, glideSec: 0.03, vowel: 'ee' }],
    });
    expect(vowelChanges([], map, { fromQuarter: 0, toQuarter: 9, rate: 1 })).toEqual({
      initial: 'ah',
      changes: [],
    });
  });
});
