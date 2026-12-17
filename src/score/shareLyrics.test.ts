// VC-030 acceptance tests for `shareLyrics` (docs/specs/VC-030.md). Expected values are written
// out by hand from the spec's rules and worked examples.
import { describe, expect, it } from 'vitest';
import fourA4Xml from '../../e2e/fixtures/four-a4.musicxml?raw';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { loadScoreFile } from './loadScoreFile.ts';
import { lyricLines, lyricSyllables } from './lyrics.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import {
  joinSyllables,
  lyricLoans,
  MIN_DONOR_SYLLABLES,
  SHARE_RATIO,
  shareLyrics,
} from './shareLyrics.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Lyric, Measure, Note, Part, Score } from './types.ts';
import { unrollScore } from './unroll.ts';

const HIGH = 72;
const LOW = 64;

const note = (
  voice: string,
  startQuarter: number,
  durationQuarter = 1,
  lyrics: Lyric[] = [],
  extra: Partial<Note> = {},
): Note => ({
  midi: voice === '1' ? HIGH : LOW,
  startQuarter,
  durationQuarter,
  measureIndex: Math.floor(startQuarter / 4),
  voice,
  staff: 1,
  chord: false,
  lyrics,
  ...extra,
});

const v1 = (text: string, syllabic: Lyric['syllabic'] = 'single'): Lyric => ({
  verse: '1',
  text,
  syllabic,
});
const v2 = (text: string): Lyric => ({ verse: '2', text, syllabic: 'single' });

/** `count` quarters of `voice` from 0, the first `words.length` carrying `words` (verse 1). */
const quarters = (voice: string, count: number, words: string[] = []): Note[] =>
  Array.from({ length: count }, (_, i) =>
    note(voice, i, 1, i < words.length ? [v1(words[i])] : []),
  );

const words = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`);

const part = (id: string, notes: Note[], name = 'Voice'): Part => ({ id, name, notes });

const measures = (count: number): Measure[] =>
  Array.from({ length: count }, (_, i) => ({
    index: i,
    number: String(i + 1),
    startQuarter: i * 4,
    durationQuarter: 4,
  }));

const makeScore = (parts: Part[], bars = 2): Score => ({
  parts,
  measures: measures(bars),
  tempos: [{ startQuarter: 0, bpm: 120 }],
});

/** "text@start" for each verse-`verse` lyric on the voice's notes. */
const lyricsOf = (p: Part, voice: string, verse = '1') =>
  p.notes
    .filter((n) => n.voice === voice)
    .flatMap((n) =>
      n.lyrics.filter((l) => l.verse === verse).map((l) => `${l.text}@${n.startQuarter}`),
    );

/** Donor voice 2 with 8 quarter syllables d0..d7 over two bars, receiver voice 1 with `notes`. */
const withDonor = (receiver: Note[]) =>
  makeScore([part('P1', [...receiver, ...quarters('2', 8, words('d', 8))])]);

// ---------------------------------------------------------------------------

describe('VC-030 constants', () => {
  it('SHARE_RATIO is 0.25 and MIN_DONOR_SYLLABLES is 4', () => {
    expect(SHARE_RATIO).toBe(0.25);
    expect(MIN_DONOR_SYLLABLES).toBe(4);
  });
});

describe('VC-030 AC trigger', () => {
  it.each([
    // [donor syllables, receiver syllables, borrows]
    [8, 0, true],
    [8, 1, true], // 1 < 2
    [8, 2, false], // 2 = 0.25 x 8
    [12, 2, true], // 2 < 3
    [12, 3, false], // 3 = 0.25 x 12
    [4, 0, true], // the minimum donor
    [3, 0, false], // below the minimum
  ])('donor %i, receiver %i: borrows %s', (donor, receiver, expected) => {
    const s = makeScore(
      [
        part('P1', [
          ...quarters('1', 12, words('r', receiver)),
          ...quarters('2', 12, words('d', donor)),
        ]),
      ],
      3,
    );
    const out = shareLyrics(s);
    if (expected) {
      expect(out).not.toBe(s);
      expect(lyricsOf(out.parts[0], '1').slice(receiver)).toContain(`d${receiver}@${receiver}`);
    } else {
      expect(out).toBe(s);
    }
  });

  it('counts distinct onsets: a chord with two lyrics, extra verses and silent notes count once', () => {
    // Donor onsets with lyrics: 0 (chord, both lyric'd), 1 (two verses), 2; a zero-length note at
    // 3 with a lyric does not count. So the count is 3 < 4 and nothing is borrowed.
    const donor = [
      note('2', 0, 1, [v1('a')]),
      note('2', 0, 1, [v1('a')], { chord: true }),
      note('2', 1, 1, [v1('b'), v2('B')]),
      note('2', 2, 1, [v1('c')]),
      note('2', 3, 0, [v1('d')]),
    ];
    const s = makeScore([part('P1', [...quarters('1', 4), ...donor])], 1);
    expect(shareLyrics(s)).toBe(s);
  });

  it('voices with close counts (different words) are left alone', () => {
    const s = makeScore([
      part('P1', [...quarters('1', 8, words('x', 8)), ...quarters('2', 8, words('y', 4))]),
    ]);
    expect(shareLyrics(s)).toBe(s);
  });
});

describe('VC-030 AC candidate order', () => {
  const t = (out: Score, p: number, voice: string) => lyricsOf(out.parts[p], voice).join(' ');

  it('the other voice on the same staff comes first', () => {
    const s = makeScore([
      part('P1', [...quarters('1', 8, words('s', 8)), ...quarters('2', 8)]),
      part('P2', [...quarters('1', 8, words('t', 8)), ...quarters('2', 8)]),
    ]);
    const out = shareLyrics(s);
    expect(t(out, 0, '2')).toBe('s0@0 s1@1 s2@2 s3@3 s4@4 s5@5 s6@6 s7@7');
    expect(t(out, 1, '2')).toBe('t0@0 t1@1 t2@2 t3@3 t4@4 t5@5 t6@6 t7@7');
  });

  it('then the staff above, when the same staff has fewer than 4', () => {
    const s = makeScore([
      part('P1', [...quarters('1', 8, words('s', 8)), ...quarters('2', 8)]),
      part('P2', [...quarters('1', 8, words('t', 3)), ...quarters('2', 8)]),
    ]);
    const out = shareLyrics(s);
    // Bass: Tenor has 3 < 4, so the Soprano lends.
    expect(t(out, 1, '2')).toBe('s0@0 s1@1 s2@2 s3@3 s4@4 s5@5 s6@6 s7@7');
    // Tenor: Bass has 0; Soprano 8, and 3 >= 2, so the Tenor keeps its own words only.
    expect(t(out, 1, '1')).toBe('t0@0 t1@1 t2@2');
  });

  it('then the staff above, when the same staff fails the ratio', () => {
    // Tenor 2, Bass 6: 2 >= 1.5, so not from the Bass; Soprano 12: 2 < 3, so from the Soprano.
    const s = makeScore(
      [
        part('P1', [...quarters('1', 12, words('s', 12)), ...quarters('2', 12)]),
        part('P2', [...quarters('1', 12, words('t', 2)), ...quarters('2', 12, words('b', 6))]),
      ],
      3,
    );
    const out = shareLyrics(s);
    expect(t(out, 1, '1')).toBe('t0@0 t1@1 s2@2 s3@3 s4@4 s5@5 s6@6 s7@7 s8@8 s9@9 s10@10 s11@11');
  });

  it('the richer voice above lends, by its own words only', () => {
    // Soprano holds long notes: the Alto's syllables under them join them (VC-053); the Tenor
    // still borrows from the Alto (own count 8 vs 0), so it gets all eight.
    const s = makeScore([
      part('P1', [
        note('1', 0, 2),
        note('1', 2, 2),
        note('1', 4, 4),
        ...quarters('2', 8, words('a', 8)),
      ]),
      part('P2', [...quarters('1', 8), ...quarters('2', 8)]),
    ]);
    const out = shareLyrics(s);
    expect(t(out, 0, '1')).toBe('a0 a1@0 a2 a3@2 a4 a5 a6 a7@4');
    expect(t(out, 1, '1')).toBe('a0@0 a1@1 a2@2 a3@3 a4@4 a5@5 a6@6 a7@7');
  });

  it('on equal counts above, the upper voice lends', () => {
    const s = makeScore([
      part('P1', [...quarters('1', 8, words('s', 4)), ...quarters('2', 8, words('a', 4))]),
      part('P2', [...quarters('1', 8), ...quarters('2', 8)]),
    ]);
    const out = shareLyrics(s);
    expect(t(out, 0, '1')).toBe('s0@0 s1@1 s2@2 s3@3');
    expect(t(out, 0, '2')).toBe('a0@0 a1@1 a2@2 a3@3');
    expect(t(out, 1, '1')).toBe('s0@0 s1@1 s2@2 s3@3');
    expect(t(out, 1, '2')).toBe('s0@0 s1@1 s2@2 s3@3');
  });
});

describe('VC-030 AC only splitting parts take part', () => {
  it.each([
    [
      'a single-voice part below a hymn staff',
      [
        part('P1', [...quarters('1', 8, words('s', 8)), ...quarters('2', 8, words('a', 8))]),
        part('P2', quarters('1', 8)),
      ],
    ],
    [
      'an open score with one voice per staff',
      [part('P1', quarters('1', 8, words('s', 8))), part('P2', quarters('1', 8))],
    ],
    [
      'a piano-style part on two staves',
      [
        part('P1', [
          ...quarters('1', 8, words('s', 8)),
          ...quarters('2', 8).map((n) => ({ ...n, staff: 2 })),
        ]),
      ],
    ],
    [
      'a hymn staff below a single-voice part with words',
      [
        part('P1', quarters('1', 8, words('s', 8))),
        part('P2', [...quarters('1', 8), ...quarters('2', 8)]),
      ],
    ],
    [
      'a stray second voice (does not split)',
      [part('P1', [...quarters('1', 8, words('s', 8)), note('2', 0)])],
    ],
  ])('%s: unchanged', (_, parts) => {
    const s = makeScore(parts);
    expect(shareLyrics(s)).toBe(s);
  });
});

describe('VC-030 AC matching by onset', () => {
  const got = (receiver: Note[]) => lyricsOf(shareLyrics(withDonor(receiver)).parts[0], '1');

  it('same rhythm: each note gets the syllable at its onset', () => {
    expect(got(quarters('1', 8))).toEqual(words('d', 8).map((w, i) => `${w}@${i}`));
  });

  it('a rest: the syllable joins the note before it (VC-053)', () => {
    const r = quarters('1', 8).filter((n) => n.startQuarter !== 1);
    expect(got(r)).toEqual(['d0 d1@0', 'd2@2', 'd3@3', 'd4@4', 'd5@5', 'd6@6', 'd7@7']);
  });

  it('a late entry inside the window gets the syllable', () => {
    const r = [note('1', 0.5, 0.5), ...quarters('1', 8).slice(1)];
    expect(got(r)).toEqual(['d0@0.5', 'd1@1', 'd2@2', 'd3@3', 'd4@4', 'd5@5', 'd6@6', 'd7@7']);
  });

  it('a (tied) note held through the window: the syllable joins it (VC-053)', () => {
    const r = [note('1', 0, 2), ...quarters('1', 8).slice(2)];
    expect(got(r)).toEqual(['d0 d1@0', 'd2@2', 'd3@3', 'd4@4', 'd5@5', 'd6@6', 'd7@7']);
  });

  it('a melisma in the receiver: the extra notes get nothing', () => {
    const r = [note('1', 0, 0.5), note('1', 0.5, 0.5), ...quarters('1', 8).slice(1)];
    expect(got(r)).toEqual(words('d', 8).map((w, i) => `${w}@${i}`));
    const out = shareLyrics(withDonor(r));
    expect(out.parts[0].notes[1].lyrics).toEqual([]);
  });

  it('a chord in the receiver: only its first note gets the syllable', () => {
    const r = [...quarters('1', 8), note('1', 0, 1, [], { chord: true, midi: HIGH + 4 })];
    const out = shareLyrics(withDonor(r));
    expect(out.parts[0].notes[0].lyrics).toEqual([v1('d0')]);
    expect(out.parts[0].notes[8].lyrics).toEqual([]);
  });

  it('the window ends at the bar line', () => {
    // Donor: d0..d3 in bar 1, nothing at 4 and 5, d6 at 6. Receiver rests at 3 and sings at 4.
    // Without the bar-line bound, d3 would land on 4; it joins the note sounding before the
    // rest instead (VC-053).
    const donor = [
      ...quarters('2', 4, words('d', 4)),
      note('2', 4, 2),
      note('2', 6, 1, [v1('d6')]),
      note('2', 7, 1, [v1('d7')]),
    ];
    const receiver = [...quarters('1', 3), note('1', 4, 2), note('1', 6), note('1', 7)];
    const out = shareLyrics(makeScore([part('P1', [...receiver, ...donor])]));
    expect(lyricsOf(out.parts[0], '1')).toEqual(['d0@0', 'd1@1', 'd2 d3@2', 'd6@6', 'd7@7']);
  });

  it('own words win per verse; a borrowed lyric is a copy appended after the own ones', () => {
    // 12 donor syllables in verses 1 and 2; the receiver (2 own: 2 < 3) has its own verse 1 at
    // 0 and both verses at 1.
    const donor = quarters('2', 12).map((n, i) => ({ ...n, lyrics: [v1(`d${i}`), v2(`D${i}`)] }));
    const receiver = [
      note('1', 0, 1, [v1('own')]),
      note('1', 1, 1, [v1('x'), v2('X')]),
      ...quarters('1', 12).slice(2),
    ];
    const s = makeScore([part('P1', [...receiver, ...donor])], 3);
    const out = shareLyrics(s);
    const notes = out.parts[0].notes;
    // verse 2 borrowed where verse 1 is own
    expect(notes[0].lyrics).toEqual([v1('own'), v2('D0')]);
    // both own: nothing added, the same note object
    expect(notes[1]).toBe(receiver[1]);
    expect(notes[2].lyrics).toEqual([v1('d2'), v2('D2')]);
    expect(notes[2].lyrics[0]).not.toBe(donor[2].lyrics[0]);
  });

  it('copies syllabic, and leaves it out when the donor has none', () => {
    const donor = quarters('2', 4).map((n, i) => ({
      ...n,
      lyrics: [i === 0 ? { verse: '1', text: 'Hal' } : v1(`x${i}`, 'begin')],
    }));
    const out = shareLyrics(makeScore([part('P1', [...quarters('1', 4), ...donor])], 1));
    expect(out.parts[0].notes[0].lyrics).toEqual([{ verse: '1', text: 'Hal' }]);
    expect(out.parts[0].notes[0].lyrics[0]).not.toHaveProperty('syllabic');
    expect(out.parts[0].notes[1].lyrics).toEqual([v1('x1', 'begin')]);
  });
});

describe('VC-030 AC immutability', () => {
  it('never mutates the input; only notes that gain lyrics (and their parts) are new', () => {
    const lower = part('P2', [
      ...quarters('1', 8, words('t', 8)),
      ...quarters('2', 8, words('b', 8)),
    ]);
    const receiver = quarters('1', 8).filter((n) => n.startQuarter !== 3);
    const s = makeScore([part('P1', [...receiver, ...quarters('2', 8, words('d', 8))]), lower]);
    const before = structuredClone(s);
    const out = shareLyrics(s);
    expect(s).toEqual(before);
    expect(out).not.toBe(s);
    expect(out.measures).toBe(s.measures);
    expect(out.parts[1]).toBe(lower);
    out.parts[0].notes.forEach((n, i) => {
      if (n.voice === '2') expect(n).toBe(s.parts[0].notes[i]);
      else expect(n).not.toBe(s.parts[0].notes[i]);
    });
  });

  it('returns the same object when nothing changes', () => {
    const s = makeScore([part('P1', [...quarters('1', 8), ...quarters('2', 8)])]);
    expect(shareLyrics(s)).toBe(s);
  });
});

// ---------------------------------------------------------------------------
// Fixtures

const parse = (xml: string) => parseMusicXml(xml);
const performed = (xml: string) => unrollScore(splitVoiceParts(shareLyrics(parse(xml))));
const syllablesOf = (s: Score, name: string) => {
  const p = s.parts.find((q) => q.name === name);
  if (!p) throw new Error(`no part ${name}`);
  return lyricSyllables(p.notes, s.measures);
};
const at = (s: Score, name: string) =>
  syllablesOf(s, name)
    .map((y) => `${y.text}@${y.startQuarter}`)
    .join(' ');

describe('VC-030 hymn fixture', () => {
  it('parses and splits into Soprano, Alto, Tenor and Bass with the spec rhythms', () => {
    const split = splitVoiceParts(parse(hymnXml));
    expect(split.parts.map((p) => p.name)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    const rhythm = (i: number) =>
      split.parts[i].notes.map((n) => `${n.startQuarter}+${n.durationQuarter}`).join(' ');
    expect(rhythm(0)).toBe('0+1 1+0.5 1.5+0.5 2+2 4+1 5+1 6+2');
    expect(rhythm(1)).toBe('0+1 1+1 2+2 4+1 5+1 6+2');
    expect(rhythm(2)).toBe('0.5+0.5 1+1 2+2 4+2 6+2');
    expect(rhythm(3)).toBe('0+1 1+1 2+2 4+1 5+1 6+2');
    expect(split.parts[2].notes.every((n) => n.lyrics.length === 0)).toBe(true);
    expect(split.parts[3].notes.every((n) => n.lyrics.length === 0)).toBe(true);
    expect(lyricsOf(split.parts[0], '1')).toEqual(['Peace@4']);
    const s = parse(hymnXml);
    expect(s.tempos[0].bpm).toBe(120);
    expect(unrollScore(s).measures).toHaveLength(4);
  });

  it('worked examples: syllables of each part in the performed score', () => {
    const s = performed(hymnXml);
    const all =
      'Sing@0 we@1 now@2 Peace@4 on@5 earth@6 Hear@8 the@9 bells@10 ring@12 ing@13 out@14';
    expect(at(s, 'Soprano')).toBe(all);
    expect(at(s, 'Alto')).toBe(all);
    expect(at(s, 'Tenor')).toBe(
      'Sing@0.5 we@1 now@2 Peace on@4 earth@6 Hear@8.5 the@9 bells@10 ringing@12 out@14',
    );
    expect(at(s, 'Bass')).toBe(all);
  });

  it('Soprano: "we" runs over the melisma; Tenor: "Peace on" runs from 4 to 6', () => {
    const s = performed(hymnXml);
    const we = syllablesOf(s, 'Soprano')[1];
    expect([we.startQuarter, we.endQuarter]).toEqual([1, 2]);
    const peace = syllablesOf(s, 'Tenor')[3];
    expect([peace.text, peace.startQuarter, peace.endQuarter]).toEqual(['Peace on', 4, 6]);
  });

  it('the Soprano keeps its own "Peace" and borrows verse 2 "ring" on the same note', () => {
    const shared = shareLyrics(parse(hymnXml));
    const first = shared.parts[0].notes.find((n) => n.voice === '1' && n.startQuarter === 4);
    expect(first?.lyrics).toEqual([
      { verse: '1', text: 'Peace', syllabic: 'single' },
      { verse: '2', text: 'ring', syllabic: 'begin' },
    ]);
  });

  it('Tenor lines', () => {
    const s = performed(hymnXml);
    const syllables = syllablesOf(s, 'Tenor');
    const lines = lyricLines(syllables).map((line) =>
      line.words.map((w) => w.map((i) => syllables[i].text).join('')).join(' '),
    );
    expect(lines).toEqual(['Sing we now Peace on', 'earth Hear the bells', 'ringing out']);
  });
});

describe('VC-030 other fixtures', () => {
  it('satb-two-staves: Alto and Bass gain words, Soprano and Tenor are unchanged', () => {
    const plain = splitVoiceParts(parse(satbXml));
    const shared = splitVoiceParts(shareLyrics(parse(satbXml)));
    const texts = (name: string) =>
      syllablesOf(shared, name)
        .map((y) => y.text)
        .join(' ');
    expect(texts('Alto')).toBe('Glo ry be to God on high now');
    expect(texts('Bass')).toBe('Glo ry be to God on high now');
    for (const i of [0, 2]) {
      expect(shared.parts[i].notes).toHaveLength(plain.parts[i].notes.length);
      shared.parts[i].notes.forEach((n, k) => expect(n).toEqual(plain.parts[i].notes[k]));
    }
    // Bass gets them at the Tenor's onsets
    expect(at(shared, 'Bass')).toBe(at(shared, 'Tenor'));
  });

  it.each([
    ['two-parts', twoPartsXml],
    ['two-voices', twoVoicesXml],
    ['four-a4', fourA4Xml],
  ])('%s comes back unchanged', (_, xml) => {
    const s = parse(xml);
    expect(shareLyrics(s)).toBe(s);
  });
});

// ---------------------------------------------------------------------------
// VC-053: borrowed lyrics never drop a word (docs/specs/VC-053.md)

const syl = (text: string, syllabic?: Lyric['syllabic']): Lyric =>
  syllabic === undefined ? { verse: '1', text } : { verse: '1', text, syllabic };

describe('VC-053 joinSyllables', () => {
  it.each([
    // [syllables, text, syllabic]
    [[syl('for'), syl('a')], 'for a', 'single'],
    [[syl('glo', 'begin'), syl('ry', 'end')], 'glory', 'single'],
    [[syl('glo', 'begin'), syl('ri', 'middle')], 'glori', 'begin'],
    [[syl('ri', 'middle'), syl('a', 'end')], 'ria', 'end'],
    [[syl('ri', 'middle'), syl('ous', 'middle')], 'rious', 'middle'],
    [
      [syl('Hal'), syl('le', 'begin'), syl('lu', 'middle'), syl('jah', 'end')],
      'Hal lelujah',
      'single',
    ],
  ] as const)('%j → %s (%s)', (lyrics, text, syllabic) => {
    expect(joinSyllables([...lyrics])).toEqual({ verse: '1', text, syllabic });
  });

  it('a single syllable is copied exactly, with syllabic only when it has one', () => {
    const one = syl('Hal');
    expect(joinSyllables([one])).toEqual({ verse: '1', text: 'Hal' });
    expect(joinSyllables([one])).not.toHaveProperty('syllabic');
    expect(joinSyllables([one])).not.toBe(one);
    expect(joinSyllables([syl('x', 'begin')])).toEqual(syl('x', 'begin'));
  });
});

describe('VC-053 worked examples', () => {
  /** Donor (voice 2): d0 and d1 on eighths at 0 and 0.5, then d2..d8 on quarters 1-7. */
  const eighthsThenQuarters = () => [
    note('2', 0, 0.5, [v1('d0')]),
    note('2', 0.5, 0.5, [v1('d1')]),
    ...Array.from({ length: 7 }, (_, i) => note('2', i + 1, 1, [v1(`d${i + 2}`)])),
  ];
  /** Receiver (voice 1) quarters 0-7, donor (voice 2) `head` then quarters w3..w7 with words. */
  const rich = (head: Note[], from = 3) =>
    makeScore([
      part('P1', [
        ...quarters('1', 8),
        ...head,
        ...Array.from({ length: 8 - from }, (_, i) => note('2', from + i, 1, [v1(`w${from + i}`)])),
      ]),
    ]);
  const receiverLyrics = (out: Score) =>
    out.parts[0].notes.filter((n) => n.voice === '1').flatMap((n) => n.lyrics);
  const trackerWords = (out: Score) => {
    const p = splitVoiceParts(out).parts[0];
    const syllables = lyricSyllables(p.notes, out.measures);
    return lyricLines(syllables).flatMap((line) =>
      line.words.map((w) => w.map((i) => syllables[i].text).join('')),
    );
  };

  it('crib for a bed: "for" and "a" on two eighths join the receiver note at 1', () => {
    const out = shareLyrics(
      rich([
        note('2', 0, 1, [v1('crib')]),
        note('2', 1, 0.5, [v1('for')]),
        note('2', 1.5, 0.5, [v1('a')]),
        note('2', 2, 1, [v1('bed')]),
      ]),
    );
    expect(lyricsOf(out.parts[0], '1')).toEqual([
      'crib@0',
      'for a@1',
      'bed@2',
      'w3@3',
      'w4@4',
      'w5@5',
      'w6@6',
      'w7@7',
    ]);
    expect(receiverLyrics(out)[1]).toEqual(v1('for a'));
  });

  it('glory: glo- and -ry on eighths join one quarter; the tracker reads "glory to"', () => {
    const out = shareLyrics(
      rich(
        [
          note('2', 0, 0.5, [v1('glo', 'begin')]),
          note('2', 0.5, 0.5, [v1('ry', 'end')]),
          note('2', 1, 1, [v1('to')]),
        ],
        2,
      ),
    );
    expect(lyricsOf(out.parts[0], '1').slice(0, 2)).toEqual(['glory@0', 'to@1']);
    expect(receiverLyrics(out)[0]).toEqual(v1('glory', 'single'));
    expect(trackerWords(out).slice(0, 2)).toEqual(['glory', 'to']);
  });

  it('gloria: glo- ri- join as "glori-" (begin), "a" (end) follows; one word "gloria"', () => {
    const out = shareLyrics(
      rich(
        [
          note('2', 0, 0.5, [v1('glo', 'begin')]),
          note('2', 0.5, 0.5, [v1('ri', 'middle')]),
          note('2', 1, 1, [v1('a', 'end')]),
        ],
        2,
      ),
    );
    expect(receiverLyrics(out).slice(0, 2)).toEqual([v1('glori', 'begin'), v1('a', 'end')]);
    expect(trackerWords(out)[0]).toBe('gloria');
  });

  it('before the first note: the syllable joins the first note, ahead of its own', () => {
    const r = quarters('1', 8).slice(1);
    expect(lyricsOf(shareLyrics(withDonor(r)).parts[0], '1')).toEqual([
      'd0 d1@1',
      'd2@2',
      'd3@3',
      'd4@4',
      'd5@5',
      'd6@6',
      'd7@7',
    ]);
  });

  it('a receiver chord: its first note gets both syllables, the second nothing', () => {
    const chord = note('1', 0, 1, [], { chord: true, midi: HIGH + 4 });
    const donor = eighthsThenQuarters();
    const out = shareLyrics(makeScore([part('P1', [...quarters('1', 8), chord, ...donor])]));
    expect(out.parts[0].notes[0].lyrics).toEqual([v1('d0 d1')]);
    expect(out.parts[0].notes[8].lyrics).toEqual([]);
  });

  it('own words win over joined syllables; an own lyric of another verse only does not', () => {
    const donor = eighthsThenQuarters();
    const withOwn = (own: Lyric) =>
      shareLyrics(
        makeScore([part('P1', [note('1', 0, 1, [own]), ...quarters('1', 8).slice(1), ...donor])]),
      ).parts[0].notes;
    const sameVerse = withOwn(v1('own'));
    expect(sameVerse[0].lyrics).toEqual([v1('own')]);
    expect(sameVerse[1].lyrics).toEqual([v1('d2')]);
    const otherVerse = withOwn(v2('own'));
    expect(otherVerse[0].lyrics).toEqual([v2('own'), v1('d0 d1')]);
  });

  it('a rest of any length: its syllables join the note before it, across the bar line', () => {
    const r = [...quarters('1', 2), note('1', 6), note('1', 7)];
    expect(lyricsOf(shareLyrics(withDonor(r)).parts[0], '1')).toEqual([
      'd0@0',
      'd1 d2 d3 d4 d5@1',
      'd6@6',
      'd7@7',
    ]);
  });

  it('lyricLoans: one loan per target and verse, in the order of their first syllable', () => {
    const r = quarters('1', 8)
      .slice(1)
      .filter((n) => n.startQuarter !== 4);
    const loans = lyricLoans(withDonor(r));
    expect(loans.map((l) => `${l.lyric.text}@${l.target.startQuarter}`)).toEqual([
      'd0 d1@1',
      'd2@2',
      'd3 d4@3',
      'd5@5',
      'd6@6',
      'd7@7',
    ]);
  });
});

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const loadHark = async () => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  const bytes = fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl');
  return loadScoreFile(new File([bytes as BlobPart], 'hark-herald-scan.mxl'));
};

/** Lines of the part's verse-`verse` syllables, joined with " / ". */
const verseLines = (s: Score, name: string, verse = '1') => {
  const p = s.parts.find((q) => q.name === name)!;
  const notes = p.notes.map((n) => ({
    ...n,
    lyrics: n.lyrics.filter((l) => l.verse === verse).map((l) => ({ ...l, verse: '1' })),
  }));
  const syllables = lyricSyllables(notes, s.measures);
  return lyricLines(syllables)
    .map((line) => line.words.map((w) => w.map((i) => syllables[i].text).join('')).join(' '))
    .join(' / ');
};

describe('VC-053 fixtures', () => {
  it('Hark verse 1: Tenor unchanged, Bass now equals Tenor; Tenor verse 4 has "power,"', async () => {
    const split = splitVoiceParts(shareLyrics(await loadHark()));
    expect(verseLines(split, 'Tenor')).toBe(
      'Hark! The herald angels / sing, ”G10ry / newborn King; Peace on / earth, and mercy mild, / ' +
        'God and sinners / reconciled!” Joyful, all / ye nations rise, / Join the tri of the / ' +
        'skies; With th’angelic / host proclaim, ”Christ / is born in Bethlehem!” / ' +
        'Hark! herald angels / sing, ”Glory to / newborn King!”',
    );
    expect(verseLines(split, 'Bass')).toBe(verseLines(split, 'Tenor'));
    expect(verseLines(split, 'Tenor', '4')).toContain('saving power, Ruined na');
    const tenor = split.parts.find((p) => p.name === 'Tenor')!;
    expect(
      tenor.notes.filter((n) => n.lyrics.some((l) => l.verse === '4' && l.text === 'power,')),
    ).toHaveLength(1);
  });

  it('Hark: one loan per target note and verse', async () => {
    const loans = lyricLoans(await loadHark());
    const keys = loans.map((l) => [l.target, l.lyric.verse] as const);
    const seen = new Map<Note, Set<string>>();
    for (const [target, verse] of keys) {
      const verses = seen.get(target) ?? new Set();
      expect(verses.has(verse)).toBe(false);
      seen.set(target, verses.add(verse));
    }
  });

  it('hymn-shared Tenor joins "Peace on" and "ringing"; Soprano, Alto and Bass unchanged', () => {
    const s = performed(hymnXml);
    expect(at(s, 'Tenor')).toBe(
      'Sing@0.5 we@1 now@2 Peace on@4 earth@6 Hear@8.5 the@9 bells@10 ringing@12 out@14',
    );
    const all =
      'Sing@0 we@1 now@2 Peace@4 on@5 earth@6 Hear@8 the@9 bells@10 ring@12 ing@13 out@14';
    for (const name of ['Soprano', 'Alto', 'Bass']) expect(at(s, name)).toBe(all);
  });

  it('satb-two-staves: Alto "Glo ry be to God on high now" on its half note; Bass unchanged', () => {
    const shared = splitVoiceParts(shareLyrics(parse(satbXml)));
    const texts = (name: string) =>
      syllablesOf(shared, name)
        .map((y) => y.text)
        .join(' ');
    expect(texts('Alto')).toBe('Glo ry be to God on high now');
    expect(texts('Bass')).toBe('Glo ry be to God on high now');
    const alto = shared.parts.find((p) => p.name === 'Alto')!;
    expect(alto.notes.find((n) => n.startQuarter === 0)?.lyrics).toEqual([
      { verse: '1', text: 'Glo ry', syllabic: 'single' },
    ]);
  });
});
