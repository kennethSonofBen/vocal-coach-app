// VC-044: the details editor's pure rules, as tables. Worked examples use the real fixtures
// (two-parts, Hark, satb-two-staves) and small inline documents.
import { describe, expect, it } from 'vitest';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import fixture from './fixtures/two-parts.musicxml?raw';
import {
  applyDetailEdits,
  bpmChange,
  collapseSpaces,
  isValidBpm,
  listedNames,
  nameValue,
  perMinuteFor,
  readScoreDetails,
  tempoLabels,
  type DetailEdits,
} from './detailsEdit.ts';
import { loadScoreFile } from './loadScoreFile.ts';
import { readMusicXmlFile, serializeMusicXml, writeMusicXmlFile } from './musicXmlFile.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import { shareLyrics } from './shareLyrics.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Score } from './types.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readFixture = async (path: string) => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync(path));
};
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const TWO_PARTS_MXL = 'e2e/fixtures/two-parts.mxl';

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

/** A one-part score whose part-list entry and first measure hold the given markup. */
const doc = (scorePart: string, measure = '<note><rest/><duration>4</duration></note>') =>
  parse(`<score-partwise version="4.0">
  <part-list><score-part id="P1">${scorePart}</score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${measure}</measure></part>
</score-partwise>`);

/** A tempo direction with a metronome of `unit` (and dots) at `perMinute`. */
const direction = (tempo: number, unit = 'quarter', perMinute = String(tempo), extra = '') =>
  `<direction placement="above"><direction-type><metronome><beat-unit>${unit}</beat-unit>${extra}<per-minute>${perMinute}</per-minute></metronome></direction-type><sound tempo="${tempo}"/></direction>`;
const rest = (d = 1) => `<note><rest/><duration>${d}</duration></note>`;

const scorePart = (d: Document, i = 0) => d.getElementsByTagName('score-part')[i];
const xmlOf = (el: Element) => new XMLSerializer().serializeToString(el);

const noEdits = (): DetailEdits => ({ names: [], tempos: [] });

const loadBytes = (bytes: Uint8Array, name: string) =>
  loadScoreFile(new File([bytes as BlobPart], name));

/** "id=name | …" of the listed parts, as `prepare` lists them. */
const listed = (score: Score) =>
  splitVoiceParts(shareLyrics(score))
    .parts.map((p) => `${p.id}=${p.name}`)
    .join(' | ');

describe('name display and parsing', () => {
  it.each([
    ['Soprano', 'Soprano'],
    ['  Soprano  I ', 'Soprano I'],
    ['S.\n\tA.', 'S. A.'],
  ])('collapseSpaces(%j) is %j', (text, shown) => {
    expect(collapseSpaces(text)).toBe(shown);
  });

  it('shows the parser name with whitespace runs as one space', () => {
    const d = doc('<part-name>  Alto \n  Two </part-name>');
    expect(readScoreDetails(d).parts).toEqual([{ id: 'P1', name: 'Alto Two' }]);
  });

  it.each([
    ['blank keeps the shown name', '', 'Voice', 'Voice'],
    ['spaces only keep the shown name', '   ', 'Voice', 'Voice'],
    ['the same value', 'Voice', 'Voice', 'Voice'],
    ['collapsed and trimmed', '  S.   A. ', 'Voice', 'S. A.'],
    ['a new name', 'Tenor', 'Voice', 'Tenor'],
  ])('nameValue: %s', (_, typed, shown, value) => {
    expect(nameValue(typed, shown)).toBe(value);
  });

  it('falls back to the abbreviation, then to Part k', () => {
    expect(readScoreDetails(doc('<part-abbreviation>Sop.</part-abbreviation>')).parts[0].name).toBe(
      'Sop.',
    );
    expect(readScoreDetails(doc('')).parts[0].name).toBe('Part 1');
  });
});

describe('BPM validation', () => {
  it.each([
    ['19', false],
    ['20', true],
    ['400', true],
    ['401', false],
    ['72.5', true],
    ['72.555', false],
    ['abc', false],
    ['', false],
    [' 72 ', true],
    ['1000', false],
    ['-72', false],
  ])('%j is valid: %s (mark shown as 80)', (typed, valid) => {
    expect(isValidBpm(typed, '80')).toBe(valid);
  });

  it('accepts the unchanged value, and blank when there is no mark', () => {
    expect(isValidBpm('80', '80')).toBe(true);
    expect(isValidBpm(' 80 ', '80')).toBe(true);
    expect(isValidBpm('', '')).toBe(true);
    expect(isValidBpm('', '80')).toBe(false);
    // An unchanged out-of-range value read from the file stays saveable.
    expect(isValidBpm('500', '500')).toBe(true);
  });

  it.each([
    ['80', '80', undefined],
    ['72', '80', 72],
    ['72.50', '80', 72.5],
    ['19', '80', undefined],
    ['', '', undefined],
    ['60', '', 60],
  ])('bpmChange(%j, shown %j) is %j', (typed, shown, change) => {
    expect(bpmChange(typed, shown)).toBe(change);
  });
});

describe('tempo field labels', () => {
  it.each([
    [['1'], ['BPM from bar 1']],
    [
      ['0', '5'],
      ['BPM from bar 0', 'BPM from bar 5'],
    ],
    [
      ['3', '3', '4', '3'],
      ['BPM from bar 3', 'BPM from bar 3 (2)', 'BPM from bar 4', 'BPM from bar 3 (3)'],
    ],
  ])('%j → %j', (bars, labels) => {
    expect(tempoLabels(bars)).toEqual(labels);
  });

  it('names two marks in one bar of a document', () => {
    const d = doc('<part-name>X</part-name>', direction(80) + rest(2) + direction(90) + rest(2));
    const { marks } = readScoreDetails(d);
    expect(marks.map((m) => [m.label, m.startQuarter, m.bpm])).toEqual([
      ['BPM from bar 1', 0, 80],
      ['BPM from bar 1 (2)', 2, 90],
    ]);
  });

  it('labels the fixtures as the spec says', async () => {
    expect(readScoreDetails(parse(fixture)).marks.map((m) => [m.label, m.bpm])).toEqual([
      ['BPM from bar 0', 80],
    ]);
    const hark = readMusicXmlFile(await readFixture(HARK)).doc;
    expect(
      readScoreDetails(hark).marks.map((m) => [m.label, m.startQuarter, m.bpm, m.sounds.length]),
    ).toEqual([['BPM from bar 1', 1, 100, 1]]);
    const satb = readScoreDetails(parse(satbXml)).marks;
    expect(satb.map((m) => [m.label, m.bpm, m.sounds.length])).toEqual([
      ['BPM from bar 1', 240, 2],
    ]);
    expect(readScoreDetails(parse(hymnXml)).marks.map((m) => m.sounds.length)).toEqual([2]);
  });

  it('gives no mark and a field for the first bar when there is no tempo', () => {
    const details = readScoreDetails(doc('<part-name>X</part-name>'));
    expect(details.marks).toEqual([]);
    expect(details.newMarkLabel).toBe('BPM from bar 1');
  });
});

describe('perMinuteFor', () => {
  it.each([
    [72, 'quarter', 0, 72],
    [120, 'half', 0, 60],
    [100, 'quarter', 1, 66.67],
    [120, 'eighth', 0, 240],
    [60, 'whole', 0, 15],
    [60, '16th', 0, 240],
    [90, 'half', 1, 30],
    [72, 'breve', 0, undefined],
  ])('%d BPM in %s with %d dots → %j', (bpm, unit, dots, value) => {
    expect(perMinuteFor(bpm, unit, dots)).toBe(value);
  });
});

describe('listedNames', () => {
  const names = (score: Score, typed: string[]) =>
    listedNames(score, typed).map((l) => `Listed as ${l.join(' and ')}`);

  it('two-parts: single-voice parts keep their names', () => {
    const score = parseMusicXml(fixture);
    expect(names(score, ['Soprano', 'Tenor'])).toEqual(['Listed as Soprano', 'Listed as Tenor']);
  });

  it.each([
    [
      ['Voice', 'Voice'],
      ['Listed as Soprano and Alto', 'Listed as Tenor and Bass'],
    ],
    [
      ['S. A.', 'Voice'],
      ['Listed as Soprano and Alto', 'Listed as Part 2 (upper) and Part 2 (lower)'],
    ],
    [
      ['S. A.', 'T. B.'],
      ['Listed as Soprano and Alto', 'Listed as Tenor and Bass'],
    ],
    [
      ['Women', 'Men'],
      ['Listed as Women (upper) and Women (lower)', 'Listed as Men (upper) and Men (lower)'],
    ],
  ])('Hark named %j', async (typed, expected) => {
    const score = readScoreDetails(readMusicXmlFile(await readFixture(HARK)).doc).score;
    expect(names(score, typed)).toEqual(expected);
  });

  it('satb-two-staves, part 2 named Men', () => {
    const score = parseMusicXml(satbXml);
    expect(names(score, ['Voice', 'Men'])).toEqual([
      'Listed as Part 1 (upper) and Part 1 (lower)',
      'Listed as Men (upper) and Men (lower)',
    ]);
  });
});

describe('writing a name', () => {
  const rename = (d: Document, name: string) => {
    applyDetailEdits(d, { names: [{ part: 0, name }], tempos: [] });
    return xmlOf(scorePart(d));
  };

  it('sets an existing part-name and keeps its attributes and the abbreviation', () => {
    const d = doc(
      '<part-name print-object="yes">Voice</part-name><part-abbreviation>V.</part-abbreviation>',
    );
    expect(rename(d, 'S. A.')).toBe(
      '<score-part id="P1"><part-name print-object="yes">S. A.</part-name><part-abbreviation>V.</part-abbreviation></score-part>',
    );
  });

  it('creates a missing part-name after identification and part-link', () => {
    const d = doc(
      '<identification><creator>x</creator></identification><part-link xlink:href="a" xmlns:xlink="http://www.w3.org/1999/xlink"/><part-abbreviation>V.</part-abbreviation>',
    );
    expect(rename(d, 'Alto')).toMatch(
      /<part-link [^>]*\/><part-name>Alto<\/part-name><part-abbreviation>V.<\/part-abbreviation>/,
    );
  });

  it('creates a missing part-name as the first child otherwise', () => {
    const d = doc('<part-abbreviation>V.</part-abbreviation>');
    expect(rename(d, 'Alto')).toBe(
      '<score-part id="P1"><part-name>Alto</part-name><part-abbreviation>V.</part-abbreviation></score-part>',
    );
  });

  it('removes a part-name-display', () => {
    const d = doc(
      '<part-name>Voice</part-name><part-name-display><display-text>Voice</display-text></part-name-display><part-abbreviation>V.</part-abbreviation>',
    );
    expect(rename(d, 'Bass')).toBe(
      '<score-part id="P1"><part-name>Bass</part-name><part-abbreviation>V.</part-abbreviation></score-part>',
    );
  });

  it('uses the root namespace for a new element', () => {
    const d = parse(
      '<score-partwise xmlns="urn:x"><part-list><score-part id="P1"/></part-list><part id="P1"><measure/></part></score-partwise>',
    );
    applyDetailEdits(d, { names: [{ part: 0, name: 'A' }], tempos: [] });
    expect(scorePart(d).firstElementChild?.namespaceURI).toBe('urn:x');
  });
});

describe('writing a mark', () => {
  const setMark = (d: Document, bpm: number, mark = 0) =>
    applyDetailEdits(d, { names: [], tempos: [{ mark, bpm }] });

  it('two-parts 80 → 72 sets the sound and the per-minute', () => {
    const d = parse(fixture);
    setMark(d, 72);
    const out = serializeMusicXml(d);
    expect(out).toContain('<sound tempo="72"/>');
    expect(out).toContain('<per-minute>72</per-minute>');
    expect(out).not.toContain('tempo="80"');
  });

  it.each([
    ['a half-note metronome', direction(100, 'half', '50'), 120, '60'],
    ['a dotted quarter', direction(90, 'quarter', '60', '<beat-unit-dot/>'), 100, '66.67'],
    ['a text per-minute (left alone)', direction(90, 'quarter', 'c. 90'), 100, 'c. 90'],
    [
      'two beat units (left alone)',
      '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit>half</beat-unit><per-minute>60</per-minute></metronome></direction-type><sound tempo="90"/></direction>',
      100,
      '60',
    ],
  ])('%s', (_, dir, bpm, perMinute) => {
    const d = doc('<part-name>X</part-name>', dir + rest(4));
    setMark(d, bpm);
    expect(d.getElementsByTagName('sound')[0].getAttribute('tempo')).toBe(String(bpm));
    expect(d.getElementsByTagName('per-minute')[0].textContent).toBe(perMinute);
  });

  it('rewrites the sound in both parts at one position (satb-two-staves)', () => {
    const d = parse(satbXml);
    setMark(d, 120);
    const sounds = Array.from(d.getElementsByTagName('sound'));
    expect(sounds.map((s) => s.getAttribute('tempo'))).toEqual(['120', '120']);
    expect(Array.from(d.getElementsByTagName('per-minute')).map((p) => p.textContent)).toEqual([
      '120',
      '120',
    ]);
  });

  it('leaves a second mark untouched', () => {
    const d = doc('<part-name>X</part-name>', direction(80) + rest(2) + direction(90) + rest(2));
    setMark(d, 70, 1);
    const tempos = Array.from(d.getElementsByTagName('sound')).map((s) => s.getAttribute('tempo'));
    expect(tempos).toEqual(['80', '70']);
    expect(Array.from(d.getElementsByTagName('per-minute')).map((p) => p.textContent)).toEqual([
      '80',
      '70',
    ]);
  });

  it('sets a sound outside a direction', () => {
    const d = doc('<part-name>X</part-name>', `<sound tempo="80"/>${rest(4)}`);
    setMark(d, 72.5);
    expect(d.getElementsByTagName('sound')[0].getAttribute('tempo')).toBe('72.5');
    expect(parseMusicXml(serializeMusicXml(d)).tempos).toEqual([{ startQuarter: 0, bpm: 72.5 }]);
  });
});

describe('inserting a mark when there is none', () => {
  it('goes before the first note, after attributes', () => {
    const d = doc('<part-name>X</part-name>');
    applyDetailEdits(d, { names: [], tempos: [{ mark: 0, bpm: 60 }] });
    const measure = xmlOf(d.getElementsByTagName('measure')[0]);
    expect(measure).toBe(
      '<measure number="1"><attributes><divisions>1</divisions></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome></direction-type><sound tempo="60"/></direction><note><rest/><duration>4</duration></note></measure>',
    );
    expect(parseMusicXml(serializeMusicXml(d)).tempos).toEqual([{ startQuarter: 0, bpm: 60 }]);
  });

  it('goes last in an empty measure, in the root namespace', () => {
    const d = parse(
      '<score-partwise xmlns="urn:x"><part-list><score-part id="P1"><part-name>X</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes/></measure></part></score-partwise>',
    );
    applyDetailEdits(d, { names: [], tempos: [{ mark: 0, bpm: 90 }] });
    const last = d.getElementsByTagName('measure')[0].lastElementChild!;
    expect(last.localName).toBe('direction');
    expect(last.namespaceURI).toBe('urn:x');
    expect(last.getElementsByTagName('sound')[0].namespaceURI).toBe('urn:x');
  });
});

describe('round trips', () => {
  const roundTrip = async (path: string, edits: DetailEdits) => {
    const bytes = await readFixture(path);
    const source = readMusicXmlFile(bytes);
    applyDetailEdits(source.doc, edits);
    return loadBytes(writeMusicXmlFile(source, source.doc), path.split('/').pop()!);
  };
  const named: DetailEdits['names'] = [
    { part: 0, name: 'S. A.' },
    { part: 1, name: 'T. B.' },
  ];

  it('two-parts: S. A. / T. B. and BPM 72', async () => {
    const score = await roundTrip(TWO_PARTS_MXL, { names: named, tempos: [{ mark: 0, bpm: 72 }] });
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 72 }]);
    expect(listed(score)).toBe('P1=S. A. | P2=T. B.');
  });

  it('Hark: S. A. / T. B. and BPM 72', async () => {
    const score = await roundTrip(HARK, { names: named, tempos: [{ mark: 0, bpm: 72 }] });
    expect(score.tempos).toEqual([{ startQuarter: 1, bpm: 72 }]);
    expect(listed(score)).toBe('P1~upper=Soprano | P1~lower=Alto | P2~upper=Tenor | P2~lower=Bass');
  });

  it('satb-two-staves: BPM 120 in both parts', () => {
    const d = parse(satbXml);
    applyDetailEdits(d, { names: [], tempos: [{ mark: 0, bpm: 120 }] });
    expect(parseMusicXml(serializeMusicXml(d)).tempos).toEqual([{ startQuarter: 0, bpm: 120 }]);
  });

  it.each([HARK, TWO_PARTS_MXL])('%s: no edits re-read equal to the original', async (path) => {
    const original = await loadBytes(await readFixture(path), path.split('/').pop()!);
    expect(await roundTrip(path, noEdits())).toEqual(original);
  });
});
