// VC-052: the lyric editor's lines are the app's practised parts. Expected values are the
// spec's worked examples (docs/specs/VC-052.md).
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import {
  defaultLine,
  joinNames,
  readLyricLines,
  type LinePart,
  type LyricLine,
} from './lyricLines.ts';
import { readMusicXmlFile } from './musicXmlFile.ts';
import { parseMusicXmlDocument } from './parseMusicXml.ts';
import { shareLyrics } from './shareLyrics.ts';
import { splitVoiceParts } from './splitVoices.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return readMusicXmlFile(new Uint8Array(fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl'))).doc;
};
const docOf = (xml: string) => readMusicXmlFile(strToU8(xml)).doc;

const linesOf = (parts: LinePart[], name: string): LyricLine[] =>
  parts.find((p) => p.name === name)!.lines;
const lineOf = (parts: LinePart[], name: string, voice?: string): LyricLine => {
  const lines = linesOf(parts, name);
  return voice === undefined ? lines[0] : lines.find((l) => l.voice === voice)!;
};
const labels = (line: LyricLine) =>
  line.fields.map((f) => `Bar ${f.bar}, note ${f.position}, ${f.pitch}`);
/** The verse's borrowed values, '' for fields that borrow nothing. */
const borrowed = (line: LyricLine, verse: string) =>
  line.fields.map((f) => f.borrowed.get(verse)?.value ?? '');
const donors = (line: LyricLine, verse: string) => [
  ...new Set(line.fields.flatMap((f) => f.borrowed.get(verse)?.from ?? [])),
];

describe('VC-052 readLyricLines: parts', () => {
  it.each([
    ['two-parts', () => docOf(twoPartsXml), ['Soprano', 'Tenor']],
    ['hymn-shared', () => docOf(hymnXml), ['Soprano', 'Alto', 'Tenor', 'Bass']],
    ['Hark', readHark, ['Soprano', 'Alto', 'Tenor', 'Bass']],
  ] as const)('%s: one entry per app part, same ids and names', async (_, load, names) => {
    const doc = await load();
    const parts = readLyricLines(doc);
    const app = splitVoiceParts(shareLyrics(parseMusicXmlDocument(doc))).parts;
    expect(parts.map((p) => p.name)).toEqual(names);
    expect(parts.map((p) => [p.id, p.name])).toEqual(app.map((p) => [p.id, p.name]));
  });

  it('numbers names that repeat, as Edit notes does', () => {
    const xml = twoPartsXml.replace(
      '<part-name>Tenor</part-name>',
      '<part-name>Soprano</part-name>',
    );
    expect(readLyricLines(docOf(xml)).map((p) => p.name)).toEqual(['Soprano (1)', 'Soprano (2)']);
  });

  it('one line per voice: split halves have one, two-parts Tenor has voices 1 and 2', async () => {
    const hark = readLyricLines(await readHark());
    expect(hark.map((p) => p.lines.map((l) => l.voice))).toEqual([['1'], ['2'], ['1'], ['2']]);
    const two = readLyricLines(docOf(twoPartsXml));
    expect(two.map((p) => p.lines.map((l) => l.voice))).toEqual([['1'], ['1', '2']]);
  });
});

describe('VC-052 readLyricLines: fields', () => {
  it('Hark field counts: Soprano 75, Alto 72, Tenor 70, Bass 72', async () => {
    const parts = readLyricLines(await readHark());
    expect(parts.map((p) => p.lines[0].fields.length)).toEqual([75, 72, 70, 72]);
  });

  it('fields are deduplicated slots', async () => {
    for (const part of readLyricLines(await readHark())) {
      const refs = part.lines[0].fields.map((f) => JSON.stringify(f.ref));
      expect(new Set(refs).size).toBe(refs.length);
    }
  });

  it('Hark Tenor starts on P2 voice 1 slot 0, a chord slot shared with Bass (F3)', async () => {
    const parts = readLyricLines(await readHark());
    const tenor = lineOf(parts, 'Tenor');
    const bass = lineOf(parts, 'Bass');
    expect(labels(tenor).slice(0, 4)).toEqual([
      'Bar 1, note 1, A3',
      'Bar 1, note 2, A3',
      'Bar 1, note 3, A3',
      'Bar 1, note 4, G3',
    ]);
    expect(tenor.fields[0].ref).toEqual({ partId: 'P2', voice: '1', slot: 0 });
    expect(labels(bass)[0]).toBe('Bar 1, note 1, F3');
    expect(bass.fields[0].ref).toEqual(tenor.fields[0].ref);
  });

  it('two-parts keeps VC-041 labels exactly', () => {
    const parts = readLyricLines(docOf(twoPartsXml));
    expect(labels(lineOf(parts, 'Soprano'))).toEqual([
      'Bar 0, note 1, G4',
      'Bar 1, note 1, C5',
      'Bar 1, note 2, E5',
      'Bar 1, note 3, G5',
      'Bar 2, note 1, F♯4',
    ]);
    expect(labels(lineOf(parts, 'Tenor', '1'))).toEqual([
      'Bar 0, note 1, G4',
      'Bar 1, note 1, C5',
      'Bar 1, note 2, E5',
      'Bar 2, note 1, D5',
    ]);
    expect(labels(lineOf(parts, 'Tenor', '2'))).toEqual(['Bar 1, note 1, A4']);
    expect(lineOf(parts, 'Tenor', '2').fields[0].ref).toEqual({
      partId: 'P2',
      voice: '2',
      slot: 0,
    });
  });
});

describe('VC-052 readLyricLines: borrowed syllables and verses', () => {
  it('hymn-shared Tenor borrows verses 1 and 2 from Alto', () => {
    const tenor = lineOf(readLyricLines(docOf(hymnXml)), 'Tenor');
    expect(borrowed(tenor, '1')).toEqual(['Sing', 'we', 'now', 'Peace on', 'earth']);
    expect(borrowed(tenor, '2')).toEqual(['Hear', 'the', 'bells', 'ringing', 'out']);
    expect(donors(tenor, '1')).toEqual(['Alto']);
    expect(donors(tenor, '2')).toEqual(['Alto']);
    expect(tenor.verses).toEqual(['1', '2']);
  });

  it('Hark Tenor verse 4: the joined "power," where "po-" was (VC-053)', async () => {
    const tenor = lineOf(readLyricLines(await readHark()), 'Tenor');
    const verse4 = borrowed(tenor, '4');
    expect(verse4[34]).toBe('power,');
    expect(verse4).not.toContain('po-');
    expect(tenor.lyricCount).toBe(277);
  });

  it('Hark Bass verse 1: syllables in fields that had none; 20 more over five verses (VC-053)', async () => {
    const bass = lineOf(readLyricLines(await readHark()), 'Bass');
    const verse1 = borrowed(bass, '1');
    expect([3, 17, 25, 53].map((i) => verse1[i])).toEqual(['ald', 'and', 'ners', 'in']);
    // 257 before VC-053: four new borrowed syllables per verse.
    expect(bass.lyricCount).toBe(277);
  });

  it('hymn-shared Soprano: own Peace, borrowed Sing we now on earth, C5 neither', () => {
    const soprano = lineOf(readLyricLines(docOf(hymnXml)), 'Soprano');
    const byLabel = new Map(
      soprano.fields.map((f) => [`Bar ${f.bar}, note ${f.position}, ${f.pitch}`, f]),
    );
    expect(byLabel.get('Bar 2, note 1, E5')!.borrowed.has('1')).toBe(false);
    expect(byLabel.get('Bar 1, note 3, C5')!.borrowed.has('1')).toBe(false);
    expect(borrowed(soprano, '1').filter((v) => v !== '')).toEqual([
      'Sing',
      'we',
      'now',
      'on',
      'earth',
    ]);
    expect(donors(soprano, '1')).toEqual(['Alto']);
  });

  it('Hark Tenor verse 1: 65 of 70 fields borrowed from Alto, first Hark! The her- ald', async () => {
    const tenor = lineOf(readLyricLines(await readHark()), 'Tenor');
    expect(borrowed(tenor, '1').filter((v) => v !== '')).toHaveLength(65);
    expect(borrowed(tenor, '1').slice(0, 4)).toEqual(['Hark!', 'The', 'her-', 'ald']);
    expect(donors(tenor, '1')).toEqual(['Alto']);
  });

  it('satb-two-staves: Alto borrows from Soprano, Bass from Tenor', () => {
    const parts = readLyricLines(docOf(satbXml));
    expect(donors(lineOf(parts, 'Alto'), '1')).toEqual(['Soprano']);
    expect(donors(lineOf(parts, 'Bass'), '1')).toEqual(['Tenor']);
    expect(donors(lineOf(parts, 'Soprano'), '1')).toEqual([]);
  });

  it('a line with no lyric has verses ["1"]', () => {
    expect(lineOf(readLyricLines(docOf(twoPartsXml)), 'Tenor', '1').verses).toEqual(['1']);
  });
});

describe('VC-052 defaultLine', () => {
  it('the practised part and voice', async () => {
    const two = readLyricLines(docOf(twoPartsXml));
    expect(defaultLine(two, 'P2', '2')).toEqual({ partIndex: 1, voice: '2' });
    const hark = readLyricLines(await readHark());
    expect(defaultLine(hark, 'P2~upper')).toEqual({ partIndex: 2, voice: '1' });
  });

  it('a practised part with no voice opens its line with most lyrics (ties: lowest voice)', () => {
    const two = readLyricLines(docOf(twoPartsXml));
    expect(defaultLine(two, 'P2')).toEqual({ partIndex: 1, voice: '1' });
    const xml = twoPartsXml.replace(
      '<type>whole</type>\n        <stem>down</stem>',
      '<type>whole</type>\n        <stem>down</stem><lyric number="1"><text>ah</text></lyric>',
    );
    expect(defaultLine(readLyricLines(docOf(xml)), 'P2')).toEqual({ partIndex: 1, voice: '2' });
  });

  it('a voice the part does not have falls back to its line with most lyrics', () => {
    const two = readLyricLines(docOf(twoPartsXml));
    expect(defaultLine(two, 'P2', '7')).toEqual({ partIndex: 1, voice: '1' });
  });

  it('no or an unknown practised part: the first part with a lyric, else the first', () => {
    const two = readLyricLines(docOf(twoPartsXml));
    expect(defaultLine(two)).toEqual({ partIndex: 0, voice: '1' });
    expect(defaultLine(two, 'P9')).toEqual({ partIndex: 0, voice: '1' });
    const bare = twoPartsXml.replace(/<lyric number="1">.*?<\/lyric>/g, '');
    const xml = bare.replace(
      '<type>whole</type>\n        <stem>down</stem>',
      '<type>whole</type>\n        <stem>down</stem><lyric number="1"><text>ah</text></lyric>',
    );
    expect(defaultLine(readLyricLines(docOf(xml)))).toEqual({ partIndex: 1, voice: '2' });
    expect(defaultLine(readLyricLines(docOf(bare)))).toEqual({ partIndex: 0, voice: '1' });
  });
});

describe('VC-052 joinNames', () => {
  it('joins donor names with "and"', () => {
    expect(joinNames(['Alto'])).toBe('Alto');
    expect(joinNames(['Alto', 'Soprano'])).toBe('Alto and Soprano');
    expect(joinNames(['Alto', 'Soprano', 'Tenor'])).toBe('Alto, Soprano and Tenor');
  });
});
