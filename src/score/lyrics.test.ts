import { describe, expect, it } from 'vitest';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import {
  currentSyllable,
  INITIAL_LYRIC_VIEW,
  LINE_MAX_BARS,
  LINE_MAX_CHARS,
  lyricLines,
  lyricSyllables,
  lyricView,
  shownLine,
  syllableState,
  viewState,
  type LyricLine,
  type Syllable,
} from './lyrics.ts';
import { loadScoreFile } from './loadScoreFile.ts';
import { shareLyrics } from './shareLyrics.ts';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from './parseMusicXml.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Lyric, Measure, Note, Score } from './types.ts';
import { unrollScore } from './unroll.ts';
import { selectNotes } from './voices.ts';

/** The performed score as ScorePicker builds it: voices split, then unrolled. */
const performed = (xml: string): Score => unrollScore(splitVoiceParts(parseMusicXml(xml)));

function partSyllables(xml: string, name: string) {
  const score = performed(xml);
  const part = score.parts.find((p) => p.name === name)!;
  return lyricSyllables(selectNotes(part), score.measures);
}

const lineTexts = (lines: LyricLine[], syllables: Syllable[]) =>
  lines.map((line) =>
    line.words.map((word) => word.map((i) => syllables[i].text).join('')).join(' '),
  );

const note = (startQuarter: number, lyrics: Lyric[], extra: Partial<Note> = {}): Note => ({
  midi: 60,
  startQuarter,
  durationQuarter: 1,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics,
  ...extra,
});

const measure = (index: number, pass?: number): Measure => ({
  index,
  number: String(index + 1),
  startQuarter: index * 4,
  durationQuarter: 4,
  ...(pass === undefined ? {} : { pass }),
});

/** A syllable for line tests: one per quarter, in measure `measureIndex`. */
const syl = (text: string, startQuarter: number, wordStart = true, measureIndex = 0): Syllable => ({
  text,
  startQuarter,
  endQuarter: startQuarter + 1,
  measureIndex,
  wordStart,
});

const twoParts = partSyllables(twoPartsXml, 'Soprano');
const satb = partSyllables(satbXml, 'Soprano');

describe('lyricSyllables', () => {
  it('two-parts Soprano: grace and chord notes add nothing, the tie and a rest extend or end', () => {
    expect(twoParts.map((s) => [s.text, s.startQuarter, s.endQuarter, s.wordStart])).toEqual([
      ['Hal', 0, 1, true],
      ['le', 1, 2, false],
      ['lu', 3, 4, false],
      ['ja', 4, 9, true],
    ]);
  });

  it('satb Soprano: eight single syllables over two bars', () => {
    expect(satb.map((s) => s.text)).toEqual(['Glo', 'ry', 'be', 'to', 'God', 'on', 'high', 'now']);
    expect(satb.map((s) => s.measureIndex)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(satb.every((s) => s.wordStart)).toBe(true);
  });

  it('a part without lyrics gives []', () => {
    expect(partSyllables(twoPartsXml, 'Tenor')).toEqual([]);
    expect(lyricSyllables([], [])).toEqual([]);
  });

  it.each([
    [1, 'one'],
    [2, 'two'],
    [3, 'two'],
    [undefined, 'one'],
  ])('verse per pass: pass %s sings "%s"', (pass, text) => {
    const lyrics: Lyric[] = [
      { verse: '1', text: 'one' },
      { verse: '2', text: 'two' },
    ];
    expect(lyricSyllables([note(0, lyrics)], [measure(0, pass)])[0].text).toBe(text);
  });

  describe('VC-054: never a later verse', () => {
    const text = (lyrics: Lyric[], pass?: number) =>
      lyricSyllables([note(0, lyrics)], [measure(0, pass)])[0]?.text;

    it('"tle": a note with only a verse 2 lyric gives no syllable on pass 1', () => {
      expect(text([{ verse: '2', text: 'tle' }], 1)).toBeUndefined();
      expect(text([{ verse: '2', text: 'tle' }])).toBeUndefined();
      const notes = [
        note(0, [{ verse: '1', text: 'Away' }]),
        note(1, [{ verse: '2', text: 'tle' }]),
        note(2, [{ verse: '1', text: 'in' }]),
      ];
      const syllables = lyricSyllables(notes, [measure(0, 1)]);
      expect(syllables.map((s) => s.text)).toEqual(['Away', 'in']);
      expect(lineTexts(lyricLines(syllables), syllables)).toEqual(['Away in']);
    });

    it('refrain: a verse 1 lyric still shows on pass 2; verse 2 wins over it there', () => {
      expect(text([{ verse: '1', text: 'Glo' }], 2)).toBe('Glo');
      expect(
        text(
          [
            { verse: '1', text: 'one' },
            { verse: '2', text: 'two' },
          ],
          2,
        ),
      ).toBe('two');
    });

    it('falls back to the highest earlier verse', () => {
      const oneTwo: Lyric[] = [
        { verse: '1', text: 'one' },
        { verse: '2', text: 'two' },
      ];
      expect(text(oneTwo, 3)).toBe('two');
      const oneThree: Lyric[] = [
        { verse: '1', text: 'one' },
        { verse: '3', text: 'three' },
      ];
      expect(text(oneThree, 2)).toBe('one');
      expect(text(oneThree, 4)).toBe('three');
      expect(text([...oneThree].reverse(), 4)).toBe('three');
    });

    it('a verse label that is not a positive integer counts as verse 1', () => {
      for (const verse of ['', 'chorus', '0', '-2', '1.5']) {
        expect(text([{ verse, text: 'x' }], 1)).toBe('x');
        expect(text([{ verse, text: 'x' }], 3)).toBe('x');
        expect(
          text(
            [
              { verse, text: 'x' },
              { verse: '2', text: 'two' },
            ],
            2,
          ),
        ).toBe('two');
      }
    });

    it('a tie between two lyrics of the same verse: the first wins', () => {
      expect(
        text(
          [
            { verse: '1', text: 'a' },
            { verse: '1', text: 'b' },
          ],
          1,
        ),
      ).toBe('a');
    });
  });

  it('verse per pass across a repeat: each pass picks its own verse', () => {
    const lyrics: Lyric[] = [
      { verse: '1', text: 'one' },
      { verse: '2', text: 'two' },
    ];
    const notes = [note(0, lyrics), note(4, lyrics, { measureIndex: 1 })];
    expect(lyricSyllables(notes, [measure(0, 1), measure(1, 2)]).map((s) => s.text)).toEqual([
      'one',
      'two',
    ]);
  });

  it('grace notes (duration 0) and notes without lyrics give no syllable', () => {
    const notes = [
      note(0, [{ verse: '1', text: 'grace' }], { durationQuarter: 0 }),
      note(0, []),
      note(1, [{ verse: '1', text: 'sung' }]),
    ];
    const result = lyricSyllables(notes, [measure(0)]);
    expect(result.map((s) => s.text)).toEqual(['sung']);
  });

  it('chords and voices: one syllable per start, the first note with a lyric wins', () => {
    const notes = [
      note(0, [], { voice: '1' }),
      note(0, [{ verse: '1', text: 'a' }], { voice: '2' }),
      note(0, [{ verse: '1', text: 'b' }], { voice: '1', chord: true }),
      note(1, [{ verse: '1', text: 'c' }], { voice: '1' }),
      note(1, [{ verse: '1', text: 'd' }], { voice: '2' }),
    ];
    expect(lyricSyllables(notes, [measure(0)]).map((s) => s.text)).toEqual(['a', 'c']);
  });

  it('sorts by start, stably', () => {
    const notes = [note(2, [{ verse: '1', text: 'c' }]), note(0, [{ verse: '1', text: 'a' }])];
    expect(lyricSyllables(notes, [measure(0)]).map((s) => s.text)).toEqual(['a', 'c']);
  });

  it.each<[Lyric['syllabic'][], boolean[]]>([
    [
      ['single', 'single'],
      [true, true],
    ],
    [
      [undefined, undefined],
      [true, true],
    ],
    [
      ['begin', 'middle', 'end'],
      [true, false, false],
    ],
    [
      ['middle', 'end'],
      [true, false],
    ], // a middle with no open word starts one
    [
      ['end', 'begin'],
      [true, true],
    ],
    [
      ['begin', 'end', 'end'],
      [true, false, true],
    ],
  ])('wordStart for %j is %j', (syllabics, starts) => {
    const notes = syllabics.map((syllabic, i) => note(i, [{ verse: '1', text: 'x', syllabic }]));
    expect(lyricSyllables(notes, [measure(0)]).map((s) => s.wordStart)).toEqual(starts);
  });

  it('a melisma extends a syllable to the next one; a rest ends it', () => {
    const notes = [
      note(0, [{ verse: '1', text: 'a' }]),
      note(1, []),
      note(2, [], { durationQuarter: 0.5 }),
      note(4, [{ verse: '1', text: 'b' }]),
    ];
    expect(lyricSyllables(notes, [measure(0), measure(1)]).map((s) => s.endQuarter)).toEqual([
      2.5, 5,
    ]);
  });
});

describe('lyricLines', () => {
  it('the constants', () => {
    expect([LINE_MAX_BARS, LINE_MAX_CHARS]).toEqual([2, 24]);
  });

  it('two-parts Soprano: one line, "Hallelu ja"', () => {
    const lines = lyricLines(twoParts);
    expect(lines).toEqual([{ words: [[0, 1, 2], [3]] }]);
    expect(lineTexts(lines, twoParts)).toEqual(['Hallelu ja']);
  });

  it('satb Soprano: a 24-character line, then "now"', () => {
    const lines = lyricLines(satb);
    expect(lineTexts(lines, satb)).toEqual(['Glo ry be to God on high', 'now']);
    expect(lineTexts(lines, satb)[0]).toHaveLength(24);
  });

  it('a word two bars after the line start begins a new line', () => {
    const syllables = [syl('a', 0, true, 0), syl('b', 4, true, 1), syl('c', 8, true, 2)];
    expect(lineTexts(lyricLines(syllables), syllables)).toEqual(['a b', 'c']);
  });

  it('the bar limit counts from the line start, not the previous word', () => {
    const syllables = [
      syl('a', 0, true, 0),
      syl('b', 4, true, 1),
      syl('c', 8, true, 2),
      syl('d', 12, true, 3),
      syl('e', 16, true, 4),
    ];
    expect(lineTexts(lyricLines(syllables), syllables)).toEqual(['a b', 'c d', 'e']);
  });

  it('a word over 24 characters gets a line of its own', () => {
    const long = 'Supercalifragilisticexpialidocious';
    const syllables = [syl('a', 0), syl(long, 1), syl('b', 2)];
    expect(lineTexts(lyricLines(syllables), syllables)).toEqual(['a', long, 'b']);
  });

  it('syllables of a word stay together on one line', () => {
    const syllables = [
      syl('aaaaaaaaaaaaaaaaaaaa', 0), // 20 characters
      syl('bb', 1),
      syl('cc', 2, false), // "bbcc" would make 25
    ];
    expect(lyricLines(syllables)).toEqual([{ words: [[0]] }, { words: [[1, 2]] }]);
  });

  it('no syllables, no lines', () => {
    expect(lyricLines([])).toEqual([]);
  });
});

describe('currentSyllable', () => {
  it.each([
    [0, 0],
    [1.5, 1],
    [2.5, -1],
    [4, 3],
    [8.9, 3],
    [9, -1],
    [-1, -1],
  ])('two-parts Soprano at %s → %s', (position, index) => {
    expect(currentSyllable(twoParts, position)).toBe(index);
  });
});

describe('shownLine', () => {
  const lines = lyricLines(satb);
  it.each([
    [-2, 0],
    [0, 0],
    [6.5, 0],
    [7, 1],
    [20, 1],
  ])('satb Soprano at %s → line %s', (position, line) => {
    expect(shownLine(lines, satb, position)).toBe(line);
  });

  it('between syllables, the next syllable’s line', () => {
    const syllables = [syl('a', 0, true, 0), syl('b', 8, true, 2)];
    expect(shownLine(lyricLines(syllables), syllables, 3)).toBe(1);
  });
});

describe('syllableState', () => {
  it.each<[number, number, boolean, string]>([
    [0, 0, true, 'current'],
    [0, 0, false, 'upcoming'],
    [1, 0, true, 'upcoming'],
    [0, 1.5, true, 'sung'],
    [1, 1.5, true, 'current'],
    [1, 2.5, true, 'sung'], // in the rest, "le" is sung
    [2, 2.5, true, 'upcoming'],
    [3, 9, false, 'sung'],
    [3, 5, false, 'upcoming'], // a run ended inside "ja": not current, not sung
  ])('two-parts Soprano: syllable %s at %s (running %s) is %s', (i, position, running, state) => {
    expect(syllableState(twoParts, i, position, running)).toBe(state);
  });
});

describe('lyricView and viewState', () => {
  const lines = lyricLines(satb);
  it('before any run: line 0, nothing sung or current', () => {
    expect(INITIAL_LYRIC_VIEW).toEqual({ shownLine: 0, currentSyllable: -1, lastSung: -1 });
  });

  it.each([0, 0.5, 2.5, 6.9, 7, 7.5, 8, 9])(
    'matches syllableState at %s, running or not',
    (position) => {
      const view = lyricView(lines, satb, position);
      for (const running of [true, false]) {
        expect(satb.map((_, i) => viewState(view, i, running))).toEqual(
          satb.map((_, i) => syllableState(satb, i, position, running)),
        );
      }
    },
  );

  it('two frames inside one syllable give the same view', () => {
    expect(lyricView(lines, satb, 2.1)).toEqual(lyricView(lines, satb, 2.9));
  });
});

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const loadHark = async (): Promise<Score> => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  const bytes = fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl');
  const score = await loadScoreFile(new File([bytes as BlobPart], 'hark-herald-scan.mxl'));
  return unrollScore(splitVoiceParts(shareLyrics(score)));
};

describe('VC-054: Hark fixture', () => {
  it('Tenor line 2 has no verse 3 "Sun"; Alto has no verse 4 "wer,"', async () => {
    const score = await loadHark();
    const lines = (name: string) => {
      const part = score.parts.find((p) => p.name === name)!;
      const syllables = lyricSyllables(part.notes, score.measures);
      return lineTexts(lyricLines(syllables), syllables);
    };
    const tenor = lines('Tenor');
    expect(tenor[1]).toBe('sing, ”G10ry');
    const alto = lines('Alto');
    expect(alto).toContain('ye nations rise,');
    expect(alto.join(' / ')).not.toContain('wer,');
  });
});
