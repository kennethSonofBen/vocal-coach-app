// VC-052: `halfPartNames` gives the names `splitVoiceParts` gives the halves of each part.
import { describe, expect, it } from 'vitest';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from './parseMusicXml.ts';
import { halfPartNames, splitVoiceParts } from './splitVoices.ts';
import type { Note, Part, Score } from './types.ts';

const run = (midi: number, voice: string, count: number): Note[] =>
  Array.from({ length: count }, (_, i) => ({
    midi,
    startQuarter: i,
    durationQuarter: 1,
    measureIndex: 0,
    voice,
    staff: 1,
    chord: false,
    lyrics: [],
  }));
const duo = (id: string, name: string, high = 72, low = 69): Part => ({
  id,
  name,
  notes: [...run(high, '1', 4), ...run(low, '2', 4)],
});
const solo = (id: string, name: string): Part => ({ id, name, notes: run(69, '1', 4) });
const makeScore = (...parts: Part[]): Score => ({
  parts,
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }],
  tempos: [],
});

/** The split parts' names, from `halfPartNames`, in `splitVoiceParts` order. */
const flat = (score: Score) =>
  halfPartNames(score).flatMap((names, i) => names ?? [score.parts[i].name]);

describe('VC-052 halfPartNames', () => {
  it('SATB: two generic parts that both split', () => {
    const score = parseMusicXml(satbXml);
    expect(halfPartNames(score)).toEqual([
      ['Soprano', 'Alto'],
      ['Tenor', 'Bass'],
    ]);
  });

  it('paired names: "S. A." and "T. B."', () => {
    expect(halfPartNames(parseMusicXml(hymnXml))).toEqual([
      ['Soprano', 'Alto'],
      ['Tenor', 'Bass'],
    ]);
  });

  it('generic fallback: "<name> (upper)", or "Part k (…)" for a generic name', () => {
    expect(halfPartNames(parseMusicXml(twoVoicesXml))).toEqual([
      ['Choir (upper)', 'Choir (lower)'],
    ]);
    expect(halfPartNames(makeScore(duo('P1', 'Voice'), solo('P2', 'Voice')))).toEqual([
      ['Part 1 (upper)', 'Part 1 (lower)'],
      undefined,
    ]);
  });

  it('undefined for parts that do not split', () => {
    expect(halfPartNames(parseMusicXml(twoPartsXml))).toEqual([undefined, undefined]);
  });

  it('matches the names splitVoiceParts gives', () => {
    for (const score of [
      parseMusicXml(satbXml),
      parseMusicXml(hymnXml),
      parseMusicXml(twoVoicesXml),
      parseMusicXml(twoPartsXml),
      makeScore(duo('P1', 'Voice'), solo('P2', 'Voice')),
      makeScore(duo('P1', 'Voice'), duo('P2', 'Men', 52, 48)),
    ]) {
      expect(flat(score)).toEqual(splitVoiceParts(score).parts.map((p) => p.name));
    }
  });
});
