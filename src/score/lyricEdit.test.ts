// VC-041: the lyric editor's pure rules, as tables. Worked examples use two-parts.musicxml
// (part P1 "Soprano", voice 1, verse 1) and small inline documents.
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from './parseMusicXml.ts';
import {
  applyLyricEdits,
  defaultPartIndex,
  defaultVerse,
  defaultVoice,
  deriveSyllabic,
  displayValue,
  isEmptyValue,
  parseValue,
  readLyricChains,
  shiftValues,
  slotLyric,
  type LyricEdit,
  type LyricPart,
} from './lyricEdit.ts';
import { readMusicXmlFile, serializeMusicXml } from './musicXmlFile.ts';

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const fixtureDoc = () => parse(fixture);

/** A one-part score (id P1) whose measures hold the given markup. */
const scoreOf = (...measures: string[]) =>
  parse(`<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list>
  <part id="P1">${measures.map((m, i) => `<measure number="${i + 1}">${m}</measure>`).join('')}</part>
</score-partwise>`);

/**
 * A quarter note: `pitch` is step, optional alter and octave ("C4", "B-14" for B♭4); `extra`
 * goes after `<voice>` (ties, lyrics, …), `before` before `<pitch>`.
 */
const note = (pitch: string, extra = '', { voice = '1', before = '' } = {}) => {
  const [, step, alter, octave] = /^([A-G])(-?\d)?(\d)$/.exec(pitch)!;
  return `<note>${before}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice>${extra}</note>`;
};
const lyric = (text: string, syllabic?: string, verse?: string) =>
  `<lyric${verse ? ` number="${verse}"` : ''}>${syllabic ? `<syllabic>${syllabic}</syllabic>` : ''}<text>${text}</text></lyric>`;

const slotNames = (part: LyricPart, voice = '1') =>
  part.voices
    .find((v) => v.voice === voice)!
    .slots.map((s) => `Bar ${s.bar}, note ${s.position}, ${s.pitch}`);

/** Display values of a voice's slots for a verse. */
const values = (doc: Document, verse = '1', partIndex = 0, voice = '1') =>
  readLyricChains(doc)
    [partIndex].voices.find((v) => v.voice === voice)!
    .slots.map((s) => displayValue(slotLyric(s, verse)));

const edit = (slot: number, value: string, more: Partial<LyricEdit> = {}): LyricEdit => ({
  partId: 'P1',
  voice: '1',
  verse: '1',
  slot,
  value,
  ...more,
});

/** The `<lyric>` markup of each note of a part, in document order ('' for a note without one). */
const lyricMarkup = (doc: Document, partId = 'P1') =>
  Array.from(doc.querySelectorAll(`part[id="${partId}"] note`)).map((n) =>
    Array.from(n.children)
      .filter((c) => c.localName === 'lyric')
      .map((c) => new XMLSerializer().serializeToString(c))
      .join(''),
  );

describe('slots', () => {
  it('two-parts.musicxml P1: chords once, no rest, grace or tie stop', () => {
    const [soprano] = readLyricChains(fixtureDoc());
    expect(soprano).toMatchObject({ id: 'P1', name: 'Soprano' });
    expect(soprano.voices.map((v) => v.voice)).toEqual(['1']);
    expect(slotNames(soprano)).toEqual([
      'Bar 0, note 1, G4',
      'Bar 1, note 1, C5',
      'Bar 1, note 2, E5',
      'Bar 1, note 3, G5',
      'Bar 2, note 1, F♯4',
    ]);
    // E5 and its chord C5 make one slot.
    expect(soprano.voices[0].slots[2].notes).toHaveLength(2);
  });

  it('lists written parts in part-list order with their voices', () => {
    const parts = readLyricChains(fixtureDoc());
    expect(parts.map((p) => [p.id, p.name, p.voices.map((v) => v.voice)])).toEqual([
      ['P1', 'Soprano', ['1']],
      ['P2', 'Tenor', ['1', '2']],
    ]);
    expect(slotNames(parts[1], '2')).toEqual(['Bar 1, note 1, A4']);
  });

  it.each([
    ['a pitched note', note('C4'), 1],
    ['a rest', '<note><rest/><duration>1</duration><voice>1</voice></note>', 0],
    ['a grace note', note('C4', '', { before: '<grace/>' }), 0],
    ['a cue note', note('C4', '', { before: '<cue/>' }), 0],
    ['an unpitched note', '<note><unpitched/><duration>1</duration><voice>1</voice></note>', 0],
    ['a tie stop', note('C4', '<tie type="stop"/>'), 0],
    ['a tie stop that starts again', note('C4', '<tie type="stop"/><tie type="start"/>'), 0],
    ['a tie start', note('C4', '<tie type="start"/>'), 1],
    [
      'a note with only <tied type="stop"> notation',
      note('C4', '<notations><tied type="stop"/></notations>'),
      1,
    ],
    [
      'a chord of three',
      note('C4') + note('E4', '', { before: '<chord/>' }) + note('G4', '', { before: '<chord/>' }),
      1,
    ],
    [
      'a chord after a rest',
      '<note><rest/><duration>1</duration><voice>1</voice></note>' +
        note('E4', '', { before: '<chord/>' }),
      0,
    ],
  ])('%s gives %i slot(s)', (_, markup, count) => {
    const [part] = readLyricChains(scoreOf(markup));
    expect(part.voices[0]?.slots.length ?? 0).toBe(count);
  });

  it('names pitches with ♯/♭ and counts positions per bar and voice', () => {
    const doc = scoreOf(
      note('B-14') + note('C14', '', { voice: '2' }) + note('D4'),
      note('E4', '', { voice: '2' }) + note('F4'),
    );
    const [part] = readLyricChains(doc);
    expect(slotNames(part, '1')).toEqual([
      'Bar 1, note 1, B♭4',
      'Bar 1, note 2, D4',
      'Bar 2, note 1, F4',
    ]);
    expect(slotNames(part, '2')).toEqual(['Bar 1, note 1, C♯4', 'Bar 2, note 1, E4']);
  });

  it('a voice without <voice> is voice 1; a measure without number uses its position', () => {
    const doc = parse(`<score-partwise><part-list><score-part id="P1"/></part-list>
      <part id="P1"><measure><note><pitch><step>A</step><octave>4</octave></pitch></note></measure></part></score-partwise>`);
    const [part] = readLyricChains(doc);
    expect(part.name).toBe('Part 1');
    expect(slotNames(part)).toEqual(['Bar 1, note 1, A4']);
  });

  it('a part-list entry without a <part> has no voices', () => {
    const doc = parse(
      `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list></score-partwise>`,
    );
    expect(readLyricChains(doc)).toEqual([{ id: 'P1', name: 'A', voices: [] }]);
  });
});

describe('verses and defaults', () => {
  it('lists verses numerically, 1 when there are none', () => {
    const doc = scoreOf(
      note('C4', lyric('a', undefined, '10') + lyric('b', undefined, '2')) + note('D4', lyric('c')),
      note('E4', lyric('d', undefined, '3'), { voice: '2' }),
      note('F4', '', { voice: '3' }),
    );
    const [part] = readLyricChains(doc);
    expect(part.voices.map((v) => [v.voice, v.verses, v.lyricCount])).toEqual([
      ['1', ['1', '2', '10'], 3],
      ['2', ['3'], 1],
      ['3', ['1'], 0],
    ]);
  });

  it('ignores lyrics without text', () => {
    const doc = scoreOf(note('C4', '<lyric number="2"><extend/></lyric>'));
    expect(readLyricChains(doc)[0].voices[0].verses).toEqual(['1']);
  });

  it.each([
    ['the first part with a lyric', [[0], [2]], 1],
    ['the first part when none has a lyric', [[0], [0]], 0],
  ])('part: %s', (_, counts, expected) => {
    const parts = counts.map((voiceCounts, i) => ({
      id: `P${i}`,
      name: '',
      voices: voiceCounts.map((lyricCount, j) => ({
        voice: String(j + 1),
        slots: [],
        verses: ['1'],
        lyricCount,
      })),
    }));
    expect(defaultPartIndex(parts)).toBe(expected);
  });

  it.each([
    ['the voice with the most lyrics', [1, 5, 2], '2'],
    ['ties: the lowest voice number', [3, 3, 1], '1'],
  ])('voice: %s', (_, counts, expected) => {
    const part = {
      id: 'P1',
      name: '',
      voices: counts.map((lyricCount, j) => ({
        voice: String(j + 1),
        slots: [],
        verses: ['1'],
        lyricCount,
      })),
    };
    expect(defaultVoice(part)?.voice).toBe(expected);
  });

  it.each([
    [['1', '2'], '1'],
    [['2', '3'], '2'],
  ])('verse of %j is %s', (verses, expected) => {
    expect(defaultVerse({ voice: '1', slots: [], verses, lyricCount: 0 })).toBe(expected);
  });

  it('two-parts defaults: Soprano, voice 1, verse 1', () => {
    const parts = readLyricChains(fixtureDoc());
    const part = parts[defaultPartIndex(parts)];
    expect(part.id).toBe('P1');
    expect(defaultVerse(defaultVoice(part))).toBe('1');
  });
});

describe('display value', () => {
  it('two-parts P1 verse 1', () => {
    expect(values(fixtureDoc())).toEqual(['Hal-', 'le-', 'lu', 'ja', '']);
  });

  it.each([
    ['single', lyric('a', 'single'), 'a'],
    ['begin', lyric('a', 'begin'), 'a-'],
    ['middle', lyric('a', 'middle'), 'a-'],
    ['end', lyric('a', 'end'), 'a'],
    ['no syllabic', lyric('a'), 'a'],
    [
      'elision: texts joined with a space',
      '<lyric><text>a</text><elision/><syllabic>begin</syllabic><text>b</text></lyric>',
      'a b-',
    ],
    ['another verse only', lyric('a', 'single', '2'), ''],
    ['no lyric', '', ''],
  ])('%s', (_, markup, expected) => {
    expect(values(scoreOf(note('C4', markup)))).toEqual([expected]);
  });

  it('a missing number is verse 1', () => {
    expect(values(scoreOf(note('C4', '<lyric number=""><text>x</text></lyric>')))).toEqual(['x']);
  });

  it('a chord reads the first of its notes with a lyric for the verse', () => {
    const doc = scoreOf(
      note('C4', lyric('one', undefined, '2')) +
        note('E4', lyric('two', 'begin'), { before: '<chord/>' }) +
        note('G4', lyric('three'), { before: '<chord/>' }),
    );
    expect(values(doc, '1')).toEqual(['two-']);
    expect(values(doc, '2')).toEqual(['one']);
  });
});

describe('parseValue', () => {
  it.each([
    ['ja', { text: 'ja', continues: false }],
    ['  ja  ', { text: 'ja', continues: false }],
    ['le-', { text: 'le', continues: true }],
    ['le--', { text: 'le', continues: true }],
    ['le - ', { text: 'le', continues: true }],
    ['-ald', { text: 'ald', continues: false }],
    ['-ald-', { text: 'ald', continues: true }],
    ['two words', { text: 'two words', continues: false }],
    ['Härk & <x>', { text: 'Härk & <x>', continues: false }],
    ['', undefined],
    ['   ', undefined],
    ['-', undefined],
    ['--', undefined],
  ])('%j', (value, expected) => {
    expect(parseValue(value)).toEqual(expected);
  });
});

describe('deriveSyllabic', () => {
  it.each([
    [[false], ['single']],
    [[true], ['begin']],
    [
      [true, false],
      ['begin', 'end'],
    ],
    [
      [true, true, false],
      ['begin', 'middle', 'end'],
    ],
    [
      [false, false],
      ['single', 'single'],
    ],
    [
      [true, true],
      ['begin', 'middle'],
    ],
    [
      [false, true, false, false],
      ['single', 'begin', 'end', 'single'],
    ],
    [[], []],
  ])('%j → %j', (continues, expected) => {
    expect(deriveSyllabic(continues)).toEqual(expected);
  });
});

describe('applyLyricEdits on two-parts.musicxml', () => {
  it('le- → le writes end on C5 and single on E5, and leaves G4 and G5 alone', () => {
    const doc = fixtureDoc();
    const before = lyricMarkup(doc);
    applyLyricEdits(doc, [edit(1, 'le')]);
    const after = lyricMarkup(doc);
    expect(values(doc)).toEqual(['Hal-', 'le', 'lu', 'ja', '']);
    // Notes of P1 in order: G4, C5, rest, grace D5, E5, chord C5, G5, G5 (tie stop), F♯4.
    expect(after[1]).toBe('<lyric number="1"><syllabic>end</syllabic><text>le</text></lyric>');
    expect(after[4]).toBe('<lyric number="1"><syllabic>single</syllabic><text>lu</text></lyric>');
    expect(after[0]).toBe(before[0]);
    expect(after[6]).toBe(before[6]);
    const parsed = parseMusicXml(serializeMusicXml(doc)).parts[0].notes;
    expect(parsed.find((n) => n.midi === 72 && !n.chord)?.lyrics).toEqual([
      { verse: '1', text: 'le', syllabic: 'end' },
    ]);
  });

  it('typing Ah on the empty F♯4 after ja- makes ja begin and Ah end', () => {
    const doc = fixtureDoc();
    applyLyricEdits(doc, [edit(3, 'ja-'), edit(4, 'Ah')]);
    expect(values(doc)).toEqual(['Hal-', 'le-', 'lu', 'ja-', 'Ah']);
    expect(lyricMarkup(doc)[8]).toBe(
      '<lyric number="1"><syllabic>end</syllabic><text>Ah</text></lyric>',
    );
  });

  it('a field equal to its display value is no change; the document stays the same', () => {
    const doc = fixtureDoc();
    const before = serializeMusicXml(doc);
    applyLyricEdits(doc, [edit(0, 'Hal-'), edit(4, ''), edit(1, 'le-', { verse: '1' })]);
    expect(serializeMusicXml(doc)).toBe(before);
  });

  it('chains with no changed field are not touched, even with inconsistent syllabics', () => {
    // Verse 2 has a lone `end` (inconsistent); only verse 1 changes.
    const doc = scoreOf(
      note('C4', lyric('a', 'single') + lyric('x', 'end', '2')) + note('D4', lyric('b')),
    );
    applyLyricEdits(doc, [edit(1, 'c'), edit(0, 'x', { verse: '2' })]);
    expect(lyricMarkup(doc)).toEqual([
      '<lyric><syllabic>single</syllabic><text>a</text></lyric><lyric number="2"><syllabic>end</syllabic><text>x</text></lyric>',
      '<lyric><syllabic>single</syllabic><text>c</text></lyric>',
    ]);
  });

  it('ignores edits for unknown parts, voices or slots', () => {
    const doc = fixtureDoc();
    const before = serializeMusicXml(doc);
    applyLyricEdits(doc, [
      edit(0, 'x', { partId: 'P9' }),
      edit(0, 'x', { voice: '7' }),
      edit(99, 'x'),
    ]);
    expect(serializeMusicXml(doc)).toBe(before);
  });
});

describe('applyLyricEdits: syllabic along the chain', () => {
  it.each([
    [
      'a missing syllabic counts as single (not rewritten)',
      [lyric('a'), lyric('b')],
      [[1, 'c']],
      ['<lyric><text>a</text></lyric>', 'single:c'],
    ],
    [
      'joining two words',
      [lyric('a', 'single'), lyric('b', 'single')],
      [[0, 'a-']],
      ['begin:a', 'end:b'],
    ],
    [
      'splitting a word',
      [lyric('a', 'begin'), lyric('b', 'middle'), lyric('c', 'end')],
      [[1, 'b']],
      ['begin:a', 'end:b', 'single:c'],
    ],
    [
      'slots without a lyric are skipped',
      [lyric('a', 'single'), '', lyric('c', 'single')],
      [[0, 'a-']],
      ['begin:a', '', 'end:c'],
    ],
    [
      'removing a middle syllable',
      [lyric('a', 'begin'), lyric('b', 'middle'), lyric('c', 'end')],
      [[1, '']],
      ['begin:a', '', 'end:c'],
    ],
    ['- alone removes', [lyric('a', 'single')], [[0, '-']], ['']],
    [
      'a trailing hyphen on the last lyric makes begin',
      [lyric('a', 'single')],
      [[0, 'a-']],
      ['begin:a'],
    ],
  ])('%s', (_, lyrics, edits, expected) => {
    const doc = scoreOf(lyrics.map((l, i) => note(['C4', 'D4', 'E4', 'F4'][i], l)).join(''));
    applyLyricEdits(
      doc,
      edits.map(([slot, value]) => edit(slot as number, value as string)),
    );
    const short = (markup: string) => {
      const m = /^<lyric><syllabic>(\w+)<\/syllabic><text>([^<]*)<\/text><\/lyric>$/.exec(markup);
      return m ? `${m[1]}:${m[2]}` : markup;
    };
    expect(lyricMarkup(doc).map(short)).toEqual(expected);
  });
});

describe('applyLyricEdits: writing a lyric', () => {
  it('replaces syllabic, text and elision with one syllabic and one text first; keeps other children and attributes', () => {
    const doc = scoreOf(
      note(
        'C4',
        '<lyric number="1" default-y="-80" name="v"><text>a</text><elision>‿</elision><syllabic>single</syllabic><text>b</text><extend/><end-line/></lyric>',
      ),
    );
    applyLyricEdits(doc, [edit(0, 'new')]);
    expect(lyricMarkup(doc)).toEqual([
      '<lyric number="1" default-y="-80" name="v"><syllabic>single</syllabic><text>new</text><extend/><end-line/></lyric>',
    ]);
  });

  it('writes on the chord note the lyric was read from', () => {
    const doc = scoreOf(note('C4') + note('E4', lyric('a', 'single'), { before: '<chord/>' }));
    applyLyricEdits(doc, [edit(0, 'b')]);
    expect(lyricMarkup(doc)).toEqual([
      '',
      '<lyric><syllabic>single</syllabic><text>b</text></lyric>',
    ]);
  });

  it.each([
    [
      'after lower verses and before higher ones',
      lyric('one', 'single', '1') + lyric('three', 'single', '3'),
      ['1', '2', '3'],
    ],
    ['after lower verses (numerically: 2 before 10)', lyric('ten', 'single', '10'), ['2', '10']],
    [
      'before <play> and <listen> when there are no lyrics',
      '<play/><listen/>',
      ['2', 'play', 'listen'],
    ],
    ['last otherwise', '<notations/>', ['notations', '2']],
  ])('a new lyric goes %s', (_, extra, order) => {
    const doc = scoreOf(note('C4', extra));
    applyLyricEdits(doc, [edit(0, 'two', { verse: '2' })]);
    const n = doc.querySelector('note')!;
    const tail = Array.from(n.children)
      .slice(Array.from(n.children).findIndex((c) => c.localName === 'voice') + 1)
      .map((c) => (c.localName === 'lyric' ? c.getAttribute('number') : c.localName));
    expect(tail).toEqual(order);
    expect(new XMLSerializer().serializeToString(n.querySelector('lyric[number="2"]')!)).toBe(
      '<lyric number="2"><syllabic>single</syllabic><text>two</text></lyric>',
    );
  });

  it('a new lyric on a chord goes on its first note', () => {
    const doc = scoreOf(note('C4') + note('E4', '', { before: '<chord/>' }));
    applyLyricEdits(doc, [edit(0, 'x')]);
    expect(lyricMarkup(doc)).toEqual([
      '<lyric number="1"><syllabic>single</syllabic><text>x</text></lyric>',
      '',
    ]);
  });

  it('removing a chord slot’s lyric removes it from every note of the chord, keeping other verses', () => {
    const doc = scoreOf(
      note('C4', lyric('a') + lyric('v2', undefined, '2')) +
        note('E4', lyric('b'), { before: '<chord/>' }),
    );
    applyLyricEdits(doc, [edit(0, '')]);
    expect(lyricMarkup(doc)).toEqual(['<lyric number="2"><text>v2</text></lyric>', '']);
  });

  it('creates elements in the root namespace', () => {
    const doc = parse(`<score-partwise xmlns="urn:test"><part-list><score-part id="P1"/></part-list>
      <part id="P1"><measure number="1">${note('C4')}</measure></part></score-partwise>`);
    applyLyricEdits(doc, [edit(0, 'x')]);
    const created = doc.getElementsByTagNameNS('urn:test', 'lyric')[0];
    expect(created).toBeDefined();
    expect(created.firstElementChild?.namespaceURI).toBe('urn:test');
  });

  it('escapes &, <, quotes and non-ASCII letters, and reads them back unchanged', () => {
    const doc = fixtureDoc();
    applyLyricEdits(doc, [edit(3, 'Härk & <x> "q"')]);
    const xml = serializeMusicXml(doc);
    expect(xml).toContain('Härk &amp; &lt;x&gt; "q"');
    expect(values(parse(xml))).toEqual(['Hal-', 'le-', 'lu', 'Härk & <x> "q"', '']);
  });

  it('edits in several parts, voices and verses at once', () => {
    const doc = fixtureDoc();
    applyLyricEdits(doc, [
      edit(4, 'end'),
      edit(0, 'x', { partId: 'P2', voice: '2' }),
      edit(0, 'y-', { partId: 'P2', verse: '2' }),
      edit(1, 'z', { partId: 'P2', verse: '2' }),
    ]);
    expect(values(doc)).toEqual(['Hal-', 'le-', 'lu', 'ja', 'end']);
    expect(values(doc, '1', 1, '2')).toEqual(['x']);
    expect(values(doc, '2', 1, '1')).toEqual(['y-', 'z', '', '']);
  });
});

// VC-042: moving a verse's syllables one note earlier or later.
describe('isEmptyValue', () => {
  it.each([
    ['', true],
    ['   ', true],
    ['-', true],
    [' -- ', true],
    ['a', false],
    ['a-', false],
    ['-a', false],
  ])('%j → %s', (value, empty) => {
    expect(isEmptyValue(value)).toBe(empty);
  });
});

describe('shiftValues', () => {
  const TWO_PARTS = ['Hal-', 'le-', 'lu', 'ja', ''];
  it.each<[string, string[], number, -1 | 1, string[] | undefined]>([
    ['two-parts later from 1 (C5)', TWO_PARTS, 1, 1, ['Hal-', '', 'le-', 'lu', 'ja']],
    ['two-parts later from 0 (G4)', TWO_PARTS, 0, 1, ['', 'Hal-', 'le-', 'lu', 'ja']],
    ['two-parts later from 3 (G5)', TWO_PARTS, 3, 1, ['Hal-', 'le-', 'lu', '', 'ja']],
    ['two-parts earlier from 1: previous slot filled', TWO_PARTS, 1, -1, undefined],
    ['two-parts earlier from 0: first slot', TWO_PARTS, 0, -1, undefined],
    ['two-parts earlier from 4: previous slot filled', TWO_PARTS, 4, -1, undefined],
    ['two-parts later from 4: nothing to move', TWO_PARTS, 4, 1, undefined],
    ['later: last slot filled', ['a', 'b', 'c'], 0, 1, undefined],
    ['later: nothing to move from k on', ['a', '', ''], 1, 1, undefined],
    ['earlier: nothing to move from k on', ['', 'a', '', ''], 2, -1, undefined],
    ['earlier from 2', ['a', '', 'b-', 'c'], 2, -1, ['a', 'b-', 'c', '']],
    ['later keeps gaps (melisma)', ['a-', '', 'b', ''], 0, 1, ['', 'a-', '', 'b']],
    ['earlier keeps gaps', ['', 'a-', '', 'b'], 1, -1, ['a-', '', 'b', '']],
    ['values move verbatim', [' x -', ' -y', ''], 0, 1, ['', ' x -', ' -y']],
    ['- alone counts as empty (last slot)', ['a', 'b', '-'], 0, 1, ['', 'a', 'b']],
    ['- alone counts as empty (previous slot)', ['-', 'a'], 1, -1, ['a', '']],
    ['- alone is nothing to move', ['a', '-', ' '], 1, 1, undefined],
    ['out of range', ['a', ''], 2, 1, undefined],
    ['empty chain', [], 0, 1, undefined],
  ])('%s', (_name, values, from, direction, expected) => {
    expect(shiftValues(values, from, direction)).toEqual(expected);
  });

  it('later from 1 then earlier from 2 gives the original values back', () => {
    const later = shiftValues(TWO_PARTS, 1, 1)!;
    expect(shiftValues(later, 2, -1)).toEqual(TWO_PARTS);
  });

  it('does not change its input', () => {
    const values = [...TWO_PARTS];
    shiftValues(values, 1, 1);
    expect(values).toEqual(TWO_PARTS);
  });
});

describe('shiftValues saved with applyLyricEdits on two-parts.musicxml', () => {
  /** Applies a shift of P1 voice 1 verse 1 as edits for every slot, as the dialog does. */
  const saveShift = (from: number, direction: -1 | 1) => {
    const doc = fixtureDoc();
    const shifted = shiftValues(values(doc), from, direction)!;
    applyLyricEdits(
      doc,
      shifted.map((value, slot) => edit(slot, value)),
    );
    return doc;
  };
  /** Verse-1 lyric of each P1 slot as `text:syllabic`, '' without one. */
  const savedLyrics = (doc: Document) =>
    readLyricChains(doc)[0].voices[0].slots.map((s) => {
      const lyric = slotLyric(s, '1');
      if (!lyric) return '';
      const get = (name: string) =>
        Array.from(lyric.children).find((c) => c.localName === name)?.textContent;
      return `${get('text')}:${get('syllabic')}`;
    });

  it('later from 1 (C5)', () => {
    const doc = saveShift(1, 1);
    expect(savedLyrics(doc)).toEqual(['Hal:begin', '', 'le:middle', 'lu:end', 'ja:single']);
    // F♯4 gets a new, bare <lyric number="1">.
    const fsharp = readLyricChains(doc)[0].voices[0].slots[4].notes[0];
    expect(fsharp.querySelector('lyric')!.getAttribute('number')).toBe('1');
    expect(fsharp.querySelectorAll('lyric')).toHaveLength(1);
  });

  it('later from 0 (G4)', () => {
    expect(savedLyrics(saveShift(0, 1))).toEqual([
      '',
      'Hal:begin',
      'le:middle',
      'lu:end',
      'ja:single',
    ]);
  });

  it('later from 3 (G5) leaves G4, C5 and E5 untouched', () => {
    const before = lyricMarkup(fixtureDoc());
    const doc = saveShift(3, 1);
    expect(savedLyrics(doc)).toEqual(['Hal:begin', 'le:middle', 'lu:end', '', 'ja:single']);
    const after = lyricMarkup(doc);
    // P1 notes in document order: G4, grace D5, C5, E5, G5, tie-stop G5, F♯4 (first three slots).
    const p1Notes = Array.from(doc.querySelectorAll('part[id="P1"] note'));
    const slotNotes = readLyricChains(doc)[0].voices[0].slots.map((s) =>
      p1Notes.indexOf(s.notes[0]),
    );
    for (const i of slotNotes.slice(0, 3)) expect(after[i]).toBe(before[i]);
  });

  it('leaves part P2 untouched', () => {
    expect(lyricMarkup(saveShift(1, 1), 'P2')).toEqual(lyricMarkup(fixtureDoc(), 'P2'));
  });
});

describe('shiftValues on hark-herald-scan.mxl (P1, voice 1)', () => {
  // The app's tsconfig has no Node types; Vitest runs in Node from the project root.
  const NODE_FS = 'node:fs';
  const harkVoice = async () => {
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
      readFileSync: (path: string) => Uint8Array;
    };
    const bytes = new Uint8Array(fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl'));
    const doc = readMusicXmlFile(bytes).doc;
    const voice = readLyricChains(doc)[0].voices.find((v) => v.voice === '1')!;
    const name = (i: number) => {
      const s = voice.slots[i];
      return `Bar ${s.bar}, note ${s.position}, ${s.pitch}`;
    };
    const verse = (v: string) => voice.slots.map((s) => displayValue(slotLyric(s, v)));
    return { voice, name, verse };
  };

  it('has 75 slots', async () => {
    const { voice, name } = await harkVoice();
    expect(voice.slots).toHaveLength(75);
    expect(name(1)).toBe('Bar 1, note 2, C4');
    expect(name(61)).toBe('Bar 17, note 1, D5');
    expect(name(74)).toBe('Bar 20, note 3, C4');
  });

  it('verse 1: later is not possible from any slot; earlier from 1 is', async () => {
    const { verse } = await harkVoice();
    const values = verse('1');
    expect(values[74]).toBe('King!”');
    for (let k = 0; k < values.length; k++) expect(shiftValues(values, k, 1)).toBeUndefined();
    const earlier = shiftValues(values, 1, -1)!;
    expect(earlier.slice(0, 4)).toEqual(['The', 'her-', 'ald', 'an-']);
    expect(earlier).toEqual([...values.slice(1), '']);
  });

  it('verse 2: later from 1 empties slot 1 and fills slot 61', async () => {
    const { verse } = await harkVoice();
    const values = verse('2');
    expect(values.slice(61).every(isEmptyValue)).toBe(true);
    const later = shiftValues(values, 1, 1)!;
    expect(later[0]).toBe(values[0]);
    expect(later[1]).toBe('');
    expect(later.slice(2, 4)).toEqual(['by', 'high-']);
    expect(later[61]).toBe('el.');
    expect(later).toEqual([values[0], '', ...values.slice(1, 74)]);
  });
});
