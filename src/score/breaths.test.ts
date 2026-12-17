import { describe, expect, it } from 'vitest';
import breathsXml from '../../e2e/fixtures/breaths.musicxml?raw';
import fourA4 from '../../e2e/fixtures/four-a4.musicxml?raw';
import hymn from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import satb from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoParts from './fixtures/two-parts.musicxml?raw';
import { buildTempoMap } from '../audio/tempoMap.ts';
import { loadScoreFile } from './loadScoreFile.ts';
import {
  beatAt,
  breathBeat,
  breathCue,
  breathCuePhase,
  breathNotes,
  breathPoints,
  breathTintEnd,
  capitalised,
  COMMA_MIN_SECONDS,
  MIN_REST_QUARTERS,
  PHRASE_EDGE,
  PHRASE_MAX_SECONDS,
  punctuation,
  STEAL_QUARTERS,
  type BreathPoint,
} from './breaths.ts';
import { lyricSyllables } from './lyrics.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import { shareLyrics } from './shareLyrics.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Measure, Note, Score, TimeSignature } from './types.ts';
import { unrollScore } from './unroll.ts';

// ---------- helpers ----------

/** `[start, duration, "text/syllabic"]`; "-" (or no text) is a note without a lyric. */
type Spec = [number, number, string?];

const FOUR_FOUR: TimeSignature = { beats: 4, beatType: 4 };

/** Bars of `length` quarters from 0, enough to cover `until`. */
function bars(until: number, time: TimeSignature | null = FOUR_FOUR, length = 4): Measure[] {
  const measures: Measure[] = [];
  for (let i = 0; i * length < Math.max(until, length); i++) {
    measures.push({
      index: i,
      number: String(i + 1),
      startQuarter: i * length,
      durationQuarter: length,
      ...(time ? { timeSignature: time } : {}),
    });
  }
  return measures;
}

function toNotes(specs: Spec[], length = 4): Note[] {
  return specs.map(([start, duration, text]) => {
    const lyrics: Note['lyrics'] = [];
    if (text && text !== '-') {
      const slash = text.lastIndexOf('/');
      const [word, syllabic] =
        slash > 0 ? [text.slice(0, slash), text.slice(slash + 1)] : [text, 'single'];
      lyrics.push({ verse: '1', text: word, syllabic: syllabic as Note['lyrics'][0]['syllabic'] });
    }
    return {
      midi: 69,
      startQuarter: start,
      durationQuarter: duration,
      measureIndex: Math.floor(start / length),
      voice: '1',
      staff: 1,
      chord: false,
      lyrics,
    };
  });
}

interface Setup {
  bpm?: number;
  /** null: bars without a time signature. */
  time?: TimeSignature | null;
  length?: number;
  /** Marks `breathAfter` on these note indices. */
  marks?: number[];
}

/** Breath points of `specs`, plus the syllables, with 4/4 bars from 0 at `bpm` (default 120). */
function run(specs: Spec[], { bpm = 120, time = FOUR_FOUR, length = 4, marks = [] }: Setup = {}) {
  const notes = toNotes(specs, length);
  for (const i of marks) notes[i].breathAfter = true;
  const end = Math.max(...specs.map(([s, d]) => s + d));
  const measures = bars(end, time, length);
  const syllables = lyricSyllables(notes, measures);
  const points = breathPoints(
    notes,
    measures,
    syllables,
    buildTempoMap([{ startQuarter: 0, bpm }]),
  );
  return { points, syllables, notes, measures };
}

/** `source from–to after`, e.g. "phrase 14.5-15 Day". */
function describePoints({ points, syllables }: ReturnType<typeof run>): string[] {
  return points.map(
    (p) =>
      `${p.source} ${p.fromQuarter}-${p.toQuarter}${p.afterSyllable >= 0 ? ` ${syllables[p.afterSyllable].text}` : ''}`,
  );
}

const describeRun = (specs: Spec[], setup?: Setup) => describePoints(run(specs, setup));

/** Quarter notes of `texts`, one per quarter from `start`. */
const quarters = (texts: string[], start = 0): Spec[] =>
  texts.map((t, i) => [start + i, 1, t] as Spec);

function prepared(xml: string): Score {
  return unrollScore(splitVoiceParts(shareLyrics(parseMusicXml(xml))));
}

function fixturePoints(score: Score, partName: string) {
  const part = score.parts.find((p) => p.name === partName)!;
  const syllables = lyricSyllables(part.notes, score.measures);
  const points = breathPoints(part.notes, score.measures, syllables, buildTempoMap(score.tempos));
  return { points, syllables };
}

// ---------- constants ----------

describe('constants', () => {
  it('has the spec values', () => {
    expect([
      MIN_REST_QUARTERS,
      STEAL_QUARTERS,
      COMMA_MIN_SECONDS,
      PHRASE_MAX_SECONDS,
      PHRASE_EDGE,
    ]).toEqual([0.25, 0.5, 3, 7, 0.2]);
  });
});

// ---------- worked examples ----------

/** The Bell Carol, Soprano, verse 1 (108 bpm). */
const E1: Spec[] = [
  [7, 1, 'I/single'],
  [8, 1.5, 'heard/single'],
  [9.5, 0.5, 'the/single'],
  [10, 0.5, 'bells/single'],
  [10.5, 0.5, '-'],
  [11, 0.5, 'on/single'],
  [11.5, 0.5, '-'],
  [12, 1, 'Christ/begin'],
  [13, 1, 'mas/end'],
  [14, 1, 'Day/single'],
  [15, 1, 'Their/single'],
  [16, 0.5, 'old/single'],
  [16.5, 0.5, '-'],
  [17, 0.5, 'fa/begin'],
  [17.5, 0.5, '-'],
  [18, 0.5, 'mi/middle'],
  [18.5, 0.5, '-'],
  [19, 0.5, 'liar/end'],
  [19.5, 0.5, '-'],
  [20, 1.5, 'ca/begin'],
  [21.5, 0.5, 'rols/end'],
  [22, 1, 'play,/single'],
  [23, 1, 'And/single'],
  [24, 0.5, 'mild/single'],
  [24.5, 0.5, '-'],
  [25, 0.5, 'and/single'],
  [25.5, 0.5, '-'],
  [26, 1.5, 'sweet/single'],
  [27.5, 0.5, 'the/single'],
  [28, 0.5, 'words/single'],
  [28.5, 0.5, '-'],
  [29, 0.5, 're/begin'],
  [29.5, 0.5, '-'],
  [30, 1, 'peat/end'],
  [31, 0.5, 'Of/single'],
  [31.5, 0.5, '-'],
  [32, 0.5, 'peace/single'],
  [32.5, 0.5, '-'],
  [33, 0.5, 'on/single'],
  [33.5, 0.5, '-'],
  [34, 0.5, 'earth/single'],
  [34.5, 0.5, '-'],
  [35, 0.5, 'this/single'],
  [35.5, 0.5, '-'],
  [36, 3, 'Christ/begin'],
  [39, 1, 'mas/middle'],
  [40, 2, 'tide./end'],
];

describe('E1: Bell Carol Soprano verse 1', () => {
  const result = run(E1, { bpm: 108 });

  it('gives a phrase breath after Day, the comma after play, and a phrase breath after peat', () => {
    expect(describePoints(result)).toEqual([
      'phrase 14.5-15 Day',
      'punctuation 22.5-23 play,',
      'phrase 30.5-31 peat',
    ]);
  });

  it('has no breath after tide. (the last note); the first cue is 13.5–15', () => {
    expect(result.points.at(-1)!.toQuarter).toBe(31);
    expect(result.points[0]).toMatchObject({ cueFromQuarter: 13.5, cueToQuarter: 15 });
  });
});

describe('E2: Bell Carol Tenor, "and mocks the song Of peace on earth this Christmas tide.’"', () => {
  // Bar 17 beat 4 to bar 21 of the written score (bars start at 64, 68, …), 108 bpm, verse 3.
  const E2: Spec[] = [
    [67.5, 0.5, 'and'],
    [68, 0.5, 'mocks'],
    [68.5, 0.5, '-'],
    [69, 0.5, 'the'],
    [69.5, 0.5, '-'],
    [70, 1, 'song'],
    [71, 0.5, 'Of'],
    [71.5, 0.5, '-'],
    [72, 0.5, 'peace'],
    [72.5, 0.5, '-'],
    [73, 0.5, 'on'],
    [73.5, 0.5, '-'],
    [74, 0.5, 'earth'],
    [74.5, 0.5, '-'],
    [75, 0.5, 'this'],
    [75.5, 0.5, '-'],
    [76, 3, 'Christ/begin'],
    [79, 1, 'mas/middle'],
    [80, 2, 'tide.’/end'],
  ];

  it('the phrase breath goes after song, not after this', () => {
    expect(describeRun(E2, { bpm: 108 })).toEqual(['phrase 70.5-71 song']);
  });
});

describe('E3: comma spacing (120 bpm: 3 s = 6 quarters)', () => {
  const specs: Spec[] = [
    [0, 1, 'Till,'],
    [1, 1, 'ring/begin'],
    [2, 1, 'ing,/end'],
    [3, 4, 'on'],
    [7, 1, 'way,'],
    [8, 1, 'The'],
  ];

  it('drops Till, (1 q) and ing, (3 q), keeps way, (8 q)', () => {
    expect(describeRun(specs)).toEqual(['punctuation 7.5-8 way,']);
  });

  it('a full stop at 1 q is kept (and restarts the count: way, is then 3.5 s later)', () => {
    const strong: Spec[] = [[0, 1, 'Till.'], ...specs.slice(1)];
    expect(describeRun(strong)).toEqual(['punctuation 0.5-1 Till.', 'punctuation 7.5-8 way,']);
  });

  it('counts from where singing resumed after the previous kept breath', () => {
    // A rest at 4–5 resumes singing at 5; way, ends at 8: 3 q = 1.5 s, dropped.
    const afterRest: Spec[] = [
      [0, 4, 'Long'],
      [5, 2, 'and'],
      [7, 1, 'way,'],
      [8, 1, 'go'],
    ];
    expect(describeRun(afterRest)).toEqual(['rest 4-5 Long']);
  });

  it('a strong breath also restarts the count', () => {
    const afterStop: Spec[] = [
      [0, 6, 'Long.'],
      [6, 1, 'and'],
      [7, 1, 'way,'],
      [8, 1, 'go'],
    ];
    expect(describeRun(afterStop)).toEqual(['punctuation 5.5-6 Long.']);
  });

  it('dashes are weak punctuation too', () => {
    expect(describeRun(quarters(['a', 'b', 'c', 'd', 'e', 'f', 'g—', 'h']))).toEqual([
      'punctuation 6.5-7 g—',
    ]);
    expect(describeRun(quarters(['a', 'b', 'c', 'd', 'e', 'f', 'g–', 'h']))).toEqual([
      'punctuation 6.5-7 g–',
    ]);
  });
});

describe('E4: closing and opening quotes', () => {
  it('earth,’ and tide.’ count as punctuation; ‘God counts as a line start', () => {
    expect(punctuation('earth,’')).toBe('weak');
    expect(punctuation('tide.’')).toBe('strong');
    expect(punctuation('said,"')).toBe('weak');
    expect(punctuation('(so!)')).toBe('strong');
    expect(punctuation('»end…»')).toBe('strong');
    expect(punctuation('word')).toBeUndefined();
    expect(capitalised('‘God')).toBe(true);
    expect(capitalised('“¡Hola')).toBe(true);
    expect(capitalised('god')).toBe(false);
  });

  it('in a score: tide.’ gives a breath, ‘God is chosen as a line start', () => {
    expect(describeRun([...quarters(['a', 'b', 'tide.’', 'c'])])).toEqual([
      'punctuation 2.5-3 tide.’',
    ]);
    // 60 bpm, 12 s; ‘God (beat 2 of bar 2) beats the midpoint boundary at 6.
    const specs = quarters(['a', 'b', 'c', 'd', 'e', '‘God', 'f', 'g', 'h', 'i', 'j', 'k']);
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 4.5-5 e']);
  });
});

describe('E5: "I" and downbeats are not line starts', () => {
  // 60 bpm, 12 quarters = 12 s, midpoint 6. Lord is on beat 1 (4), I on beat 2 (5).
  it('a boundary before I on beat 2 and one before Lord on beat 1 lose to the midpoint', () => {
    const specs = quarters([
      'we',
      'go',
      'now',
      'there',
      'Lord',
      'I',
      'so',
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 5.5-6 I']);
  });

  it("I’m and I'll are not line starts either", () => {
    expect(capitalised('I')).toBe(false);
    expect(capitalised('I’m')).toBe(false);
    expect(capitalised("I'll")).toBe(false);
    expect(capitalised('In')).toBe(true);
    expect(capitalised('Ice')).toBe(true);
  });

  it('a capital off the downbeat does win (control)', () => {
    const specs = quarters([
      'we',
      'go',
      'now',
      'there',
      'lord',
      'Lord',
      'so',
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 4.5-5 lord']);
  });
});

describe('E6: rests', () => {
  it('a gap of 0.25 is a rest (span = the gap); a gap of 0.2 is not', () => {
    expect(
      describeRun([
        [0, 1.75, 'a'],
        [2, 1, 'b'],
      ]),
    ).toEqual(['rest 1.75-2 a']);
    expect(
      describeRun([
        [0, 1.8, 'a'],
        [2, 1, 'b'],
      ]),
    ).toEqual([]);
  });

  it('two-parts Soprano: a rest inside Hal-le-lu-ja gives rest 2–3 after le, cue 1–3', () => {
    const { points, syllables } = fixturePoints(prepared(twoParts), 'Soprano');
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      source: 'rest',
      fromQuarter: 2,
      toQuarter: 3,
      cueFromQuarter: 1,
      cueToQuarter: 3,
    });
    expect(syllables[points[0].afterSyllable].text).toBe('le');
  });

  it('a rest wins over punctuation at the same boundary', () => {
    expect(
      describeRun([
        [0, 1, 'a,'],
        [2, 1, 'b'],
      ]),
    ).toEqual(['rest 1-2 a,']);
  });
});

describe('E7: marks', () => {
  it('a mark on a note followed by a rest: source mark, span = the rest', () => {
    expect(
      describeRun(
        [
          [0, 1, 'a'],
          [2, 1, 'b'],
        ],
        { marks: [0] },
      ),
    ).toEqual(['mark 1-2 a']);
  });

  it('a mark on a note followed directly by the next: mark, steal span', () => {
    expect(describeRun(quarters(['a', 'b', 'c']), { marks: [1] })).toEqual(['mark 1.5-2 b']);
  });

  it('a mark on the last note gives nothing', () => {
    expect(describeRun(quarters(['a', 'b', 'c']), { marks: [2] })).toEqual([]);
  });

  it('a mark on a chord note at the same boundary as a comma: one breath, mark', () => {
    const specs: Spec[] = [...quarters(['a', 'b', 'c', 'd', 'e', 'f', 'g,', 'h']), [6, 1]];
    expect(describeRun(specs, { marks: [8] })).toEqual(['mark 6.5-7 g,']);
  });

  it('a mark goes to the first boundary at or after the note ends', () => {
    // A 2-quarter note in a lower voice marked at 0–2, with quarter notes over it.
    const specs: Spec[] = [...quarters(['a', 'b', 'c', 'd']), [0, 2]];
    expect(describeRun(specs, { marks: [4] })).toEqual(['mark 1.5-2 b']);
  });

  it('works without lyrics (afterSyllable -1)', () => {
    const { points } = run(quarters(['-', '-', '-']), { marks: [0] });
    expect(points).toEqual([
      {
        fromQuarter: 0.5,
        toQuarter: 1,
        source: 'mark',
        afterSyllable: -1,
        cueFromQuarter: -0.5,
        cueToQuarter: 1,
      },
    ]);
  });
});

describe('E8: steal length', () => {
  it('a 0.5-quarter note before a phrase breath gives a 0.25 span', () => {
    // 60 bpm, 8 s. The longest-note rule picks… all eighths, so the midpoint boundary (4).
    const specs: Spec[] = Array.from({ length: 16 }, (_, i) => [i * 0.5, 0.5, `w${i}`] as Spec);
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 3.75-4 w7']);
  });
});

describe('E9: no lyrics', () => {
  it('20 quarter notes at 60 bpm: split at 10 first, then 5 and 15', () => {
    const specs: Spec[] = Array.from({ length: 20 }, (_, i) => [i, 1] as Spec);
    const { points } = run(specs, { bpm: 60 });
    expect(points.map((p) => [p.source, p.fromQuarter, p.toQuarter])).toEqual([
      ['phrase', 4.5, 5],
      ['phrase', 9.5, 10],
      ['phrase', 14.5, 15],
    ]);
  });

  it('uses the longer note before the boundary when there are no syllables', () => {
    // 60 bpm, 9 s. The 2-quarter note at 2 makes the boundary at 4 win over the midpoint 4.5.
    const specs: Spec[] = [
      [0, 1],
      [1, 1],
      [2, 2],
      [4, 1],
      [5, 1],
      [6, 1],
      [7, 1],
      [8, 1],
    ];
    expect(run(specs, { bpm: 60 }).points.map((p) => p.toQuarter)).toEqual([4]);
  });
});

describe('E10: compound metre', () => {
  it('in 6/8 the beat is 1.5 quarters', () => {
    const { points } = run(
      [
        [0, 1.5, 'a'],
        [2, 1, 'b'],
      ],
      { time: { beats: 6, beatType: 8 }, length: 3 },
    );
    expect(points[0]).toMatchObject({ fromQuarter: 1.5, cueFromQuarter: 0, cueToQuarter: 2 });
  });

  it('beatAt: 4/4 → 1, 2/2 → 2, 3/8 → 0.5, 6/8 → 1.5, 9/8 and 12/8 → 1.5, 6/4 → 1, none → 1', () => {
    const at = (time: TimeSignature | null) => beatAt(bars(4, time), 0);
    expect(at(FOUR_FOUR)).toBe(1);
    expect(at({ beats: 2, beatType: 2 })).toBe(2);
    expect(at({ beats: 3, beatType: 8 })).toBe(0.5);
    expect(at({ beats: 6, beatType: 8 })).toBe(1.5);
    expect(at({ beats: 9, beatType: 8 })).toBe(1.5);
    expect(at({ beats: 12, beatType: 8 })).toBe(1.5);
    expect(at({ beats: 6, beatType: 16 })).toBe(0.75);
    expect(at({ beats: 6, beatType: 4 })).toBe(1);
    expect(at(null)).toBe(1);
    expect(beatAt([], 0)).toBe(1);
  });

  it('the beat comes from the bar containing fromQuarter', () => {
    const measures: Measure[] = [
      { index: 0, number: '1', startQuarter: 0, durationQuarter: 4, timeSignature: FOUR_FOUR },
      {
        index: 1,
        number: '2',
        startQuarter: 4,
        durationQuarter: 4,
        timeSignature: { beats: 2, beatType: 2 },
      },
    ];
    expect(beatAt(measures, 3.5)).toBe(1);
    expect(beatAt(measures, 4)).toBe(2);
  });
});

describe('E11: existing fixtures', () => {
  it('satb-two-staves Soprano → [], Alto → one rest 1–2 after Glo ry', () => {
    const score = prepared(satb);
    expect(fixturePoints(score, 'Soprano').points).toEqual([]);
    const alto = fixturePoints(score, 'Alto');
    expect(alto.points.map((p) => [p.source, p.fromQuarter, p.toQuarter])).toEqual([
      ['rest', 1, 2],
    ]);
    expect(alto.syllables[alto.points[0].afterSyllable].text).toBe('Glo ry');
  });

  it('hymn-shared-lyrics (performed) Soprano → one phrase 7.5–8 after earth', () => {
    const { points, syllables } = fixturePoints(prepared(hymn), 'Soprano');
    expect(points.map((p) => [p.source, p.fromQuarter, p.toQuarter])).toEqual([['phrase', 7.5, 8]]);
    expect(syllables[points[0].afterSyllable].text).toBe('earth');
  });

  it('four-a4 → []', () => {
    const score = prepared(fourA4);
    expect(fixturePoints(score, 'Voice').points).toEqual([]);
  });
});

describe('E12: breathCue', () => {
  const point = (cueFromQuarter: number, cueToQuarter: number): BreathPoint => ({
    fromQuarter: cueFromQuarter + 1,
    toQuarter: cueToQuarter,
    source: 'rest',
    afterSyllable: -1,
    cueFromQuarter,
    cueToQuarter,
  });

  it('-1 just before cueFromQuarter, the index at it, -1 at cueToQuarter', () => {
    const points = [point(1, 3), point(5, 7)];
    expect(breathCue(points, 0.999)).toBe(-1);
    expect(breathCue(points, 1)).toBe(0);
    expect(breathCue(points, 2.5)).toBe(0);
    expect(breathCue(points, 3)).toBe(-1);
    expect(breathCue(points, 5)).toBe(1);
    expect(breathCue([], 1)).toBe(-1);
  });

  it('with two overlapping windows: the first', () => {
    expect(breathCue([point(1, 3), point(2, 4)], 2.5)).toBe(0);
  });
});

// ---------- one test per rule branch ----------

describe('onsets and boundaries', () => {
  it('ignores zero-length notes', () => {
    expect(
      describeRun([
        [0, 1, 'a'],
        [1, 0, 'x'],
        [2, 1, 'b'],
      ]),
    ).toEqual(['rest 1-2 a']);
  });

  it('chords share an onset: no breath between chord notes', () => {
    expect(
      describeRun([
        [0, 1, 'a'],
        [0, 1],
        [1, 1, 'b'],
        [1, 1],
      ]),
    ).toEqual([]);
  });

  it('end_i is the latest end of the notes so far: an overlapping voice hides a gap', () => {
    // Voice 2 holds 0–3 while voice 1 has a gap at 1–2: no rest.
    expect(
      describeRun([
        [0, 1, 'a'],
        [0, 3],
        [2, 1, 'b'],
      ]),
    ).toEqual([]);
  });

  it('an empty part has no breaths', () => {
    expect(describeRun([[0, 0, 'a']])).toEqual([]);
    expect(breathPoints([], bars(4), [], buildTempoMap([{ startQuarter: 0, bpm: 120 }]))).toEqual(
      [],
    );
  });

  it('a boundary inside a melisma is not a punctuation end: the breath waits for the next syllable', () => {
    // a. at 0 is held over a melisma note at 1; the syllable ends at 2.
    const specs: Spec[] = [
      [0, 1, 'a.'],
      [1, 1, '-'],
      [2, 1, 'b'],
    ];
    expect(describeRun(specs)).toEqual(['punctuation 1.5-2 a.']);
  });

  it('a phrase breath only goes at a word end: not inside a word or a melisma', () => {
    // 60 bpm, 10 s; the only word end is before "end" at 8.
    const specs: Spec[] = [
      [0, 2, 'lo/begin'],
      [2, 2, 'ng/middle'],
      [4, 2, '-'],
      [6, 2, 'er/end'],
      [8, 2, 'end'],
    ];
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 7.5-8 er']);
  });
});

describe('phrase fallback', () => {
  it('no breath when the stretch lasts exactly 7 s', () => {
    // 60 bpm, 7 quarters.
    expect(describeRun(quarters(['a', 'b', 'c', 'd', 'e', 'f', 'g']), { bpm: 60 })).toEqual([]);
  });

  it('stops when no candidate is left', () => {
    // One long word over a melisma, 15 s.
    const specs: Spec[] = [
      [0, 5, 'long'],
      [5, 5, '-'],
      [10, 5, '-'],
    ];
    expect(describeRun(specs, { bpm: 60 })).toEqual([]);
  });

  it('uses all candidates when none leaves the edge clear', () => {
    // 60 bpm, 20 s. Candidates at 1 and 19 only, both in the 4-quarter edges; b is longer.
    const specs: Spec[] = [
      [0, 1, 'a'],
      [1, 18, 'b'],
      [19, 1, 'c'],
    ];
    // 19 wins (longer syllable before it); then 0–19 is still 19 s, and 1 is the only candidate.
    expect(describeRun(specs, { bpm: 60 })).toEqual(['phrase 0.5-1 a', 'phrase 18.5-19 b']);
  });

  // 60 bpm, 10 quarters = 10 s; the edges are 2 quarters. b, (at 2) comes 2 s in, so it is
  // dropped; long (5–7) is the longest syllable; the midpoint is 5.
  const ranked = (b: string, d: string): Spec[] => [
    ...quarters(['a', b, 'c', d, 'e']),
    [5, 2, 'long'],
    ...quarters(['g', 'h', 'i'], 7),
  ];

  it('rank 1: a line start beats a dropped comma and a longer syllable', () => {
    // Then at 3 is beat 4 of bar 1.
    expect(describeRun(ranked('b,', 'Then'), { bpm: 60 })).toEqual(['phrase 2.5-3 c']);
  });

  it('rank 2: a dropped comma beats a longer syllable and the midpoint', () => {
    // Then 2–10 is still 8 s: long wins there.
    expect(describeRun(ranked('b,', 'then'), { bpm: 60 })).toEqual([
      'phrase 1.5-2 b,',
      'phrase 6.5-7 long',
    ]);
  });

  it('rank 3: a longer previous syllable beats the midpoint', () => {
    expect(describeRun(ranked('b', 'then'), { bpm: 60 })).toEqual(['phrase 6.5-7 long']);
  });

  it('rank 4: nearer the midpoint wins', () => {
    expect(describeRun(quarters('abcdefghijkl'.split('')), { bpm: 60 })).toEqual([
      'phrase 5.5-6 f',
    ]);
  });

  it('rank 5: on an equal distance, the earlier wins', () => {
    // 60 bpm, 11 quarters: midpoint 5.5, boundaries at 5 and 6 tie.
    expect(describeRun(quarters('abcdefghijk'.split('')), { bpm: 60 })).toEqual(['phrase 4.5-5 e']);
  });

  it('runs on both halves until no stretch is too long', () => {
    // 60 bpm, 30 quarters.
    const points = run(quarters(Array.from({ length: 30 }, (_, i) => `w${i}`)), { bpm: 60 }).points;
    // 0–30 splits at 15; 0–15 at 7 (7 and 8 tie, the earlier wins); 7–15 at 11; 15–30 at 22;
    // 22–30 at 26.
    expect(points.map((p) => p.toQuarter)).toEqual([7, 11, 15, 22, 26]);
  });

  it('a stretch runs from the previous breath to the next; short ones get no phrase breath', () => {
    // 60 bpm: a rest at 6–7 splits 13 s into 6 s and 6 s.
    const specs: Spec[] = [...quarters('abcdef'.split('')), ...quarters('ghijkl'.split(''), 7)];
    expect(describeRun(specs, { bpm: 60 })).toEqual(['rest 6-7 f']);
  });

  it('seconds are at score tempo, across tempo changes', () => {
    // 12 quarters: at 120 bpm it is 6 s (no breath), at 60 bpm 12 s (one breath).
    const specs = quarters('abcdefghijkl'.split(''));
    expect(describeRun(specs, { bpm: 120 })).toEqual([]);
    const notes = toNotes(specs);
    const measures = bars(12);
    const map = buildTempoMap([
      { startQuarter: 0, bpm: 120 },
      { startQuarter: 4, bpm: 60 },
    ]);
    // 0–4: 2 s, 4–12: 8 s; 10 s in all, the midpoint is 6.
    const points = breathPoints(notes, measures, lyricSyllables(notes, measures), map);
    expect(points.map((p) => [p.source, p.toQuarter])).toEqual([['phrase', 6]]);
  });
});

describe('span and cue', () => {
  it('a small gap (< 0.25) steals from the note, ending at its end', () => {
    // Gap 0.2 after a mark: at = end_i = 0.8.
    const { points } = run(
      [
        [0, 0.8, 'a'],
        [1, 1, 'b'],
      ],
      { marks: [0] },
    );
    expect(points[0]).toMatchObject({ fromQuarter: 0.4, toQuarter: 0.8 });
  });

  it('cueToQuarter is capped at the next note for a short breath', () => {
    const { points } = run(quarters(['a', 'b', 'c']), { marks: [1] });
    expect(points[0]).toMatchObject({ cueFromQuarter: 0.5, cueToQuarter: 2 });
  });

  it('cueToQuarter is capped at two beats into a long rest (where the tint ends)', () => {
    const { points } = run([
      [0, 1, 'a'],
      [5, 1, 'b'],
    ]);
    expect(points[0]).toMatchObject({
      fromQuarter: 1,
      toQuarter: 5,
      cueFromQuarter: 0,
      cueToQuarter: 3,
    });
    expect(points[0].cueToQuarter).toBe(breathTintEnd(points[0]));
  });
});

describe('fixture breaths.musicxml', () => {
  it('gives the four expected breaths', () => {
    const score = parseMusicXml(breathsXml);
    const notes = score.parts[0].notes;
    const syllables = lyricSyllables(notes, score.measures);
    const points = breathPoints(notes, score.measures, syllables, buildTempoMap(score.tempos));
    expect(
      points.map((p) => [
        p.source,
        syllables[p.afterSyllable].text,
        p.fromQuarter,
        p.toQuarter,
        p.cueFromQuarter,
        p.cueToQuarter,
      ]),
    ).toEqual([
      ['punctuation', 'on,', 5.5, 6, 4.5, 6],
      ['mark', 'breathe', 7.5, 8, 6.5, 8],
      ['rest', 'deep', 10, 12, 9, 12],
      ['phrase', 'on', 18.5, 19, 17.5, 19],
    ]);
  });
});

describe('breathBeat and breathTintEnd', () => {
  it('the tint covers a short breath and at most two beats of a long rest', () => {
    const { points } = run(
      [
        [0, 1, 'a'],
        [5, 1, 'b'],
        [6, 1, 'c'],
      ],
      { marks: [1] },
    );
    expect(points.map((p) => [breathBeat(p), breathTintEnd(p)])).toEqual([
      [1, 3],
      [1, 6],
    ]);
  });
});

describe('breathCuePhase', () => {
  const { points } = run(quarters(['a', 'b', 'c']), { marks: [1] });
  // A mark after "b" (1–2), taken from it: breath 1.5–2, cue 0.5–2.

  it('"next" during the beat before the breath, "now" during the breath, undefined outside', () => {
    expect(points[0]).toMatchObject({ fromQuarter: 1.5, toQuarter: 2 });
    expect(breathCuePhase(points, 0.49)).toBeUndefined();
    expect(breathCuePhase(points, 0.5)).toEqual({ index: 0, phase: 'next' });
    expect(breathCuePhase(points, 1.49)).toEqual({ index: 0, phase: 'next' });
    expect(breathCuePhase(points, 1.5)).toEqual({ index: 0, phase: 'now' });
    expect(breathCuePhase(points, 1.99)).toEqual({ index: 0, phase: 'now' });
    expect(breathCuePhase(points, 2)).toBeUndefined();
  });
});

describe('breathNotes', () => {
  const note = (startQuarter: number, durationQuarter: number, midi = 69): Note => ({
    midi,
    startQuarter,
    durationQuarter,
    measureIndex: 0,
    voice: '1',
    staff: 1,
    chord: false,
    lyrics: [],
  });
  const at = (fromQuarter: number, toQuarter: number): BreathPoint => ({
    fromQuarter,
    toQuarter,
    source: 'phrase',
    afterSyllable: -1,
    cueFromQuarter: fromQuarter - 1,
    cueToQuarter: toQuarter,
  });

  it('ends the note sounding across a taken-from-note breath at its start', () => {
    const notes = [note(0, 1), note(1, 1), note(2, 1)];
    const result = breathNotes(notes, [at(1.5, 2)]);
    expect(result.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 1],
      [1, 0.5],
      [2, 1],
    ]);
    // Copies only the changed note and keeps its other fields.
    expect(result[0]).toBe(notes[0]);
    expect(result[2]).toBe(notes[2]);
    expect(notes[1].durationQuarter).toBe(1);
  });

  it('keeps every other field of a shortened note', () => {
    const lyric: Note = {
      ...note(0, 2),
      lyrics: [{ verse: '1', text: 'on,', syllabic: 'single' }],
      breathAfter: true,
    };
    expect(breathNotes([lyric, note(2, 1)], [at(1.5, 2)])[0]).toEqual({
      ...lyric,
      durationQuarter: 1.5,
    });
  });

  it('shortens every note of a chord sounding across the breath', () => {
    const notes = [note(0, 2, 60), note(0, 2, 64), note(2, 1)];
    expect(breathNotes(notes, [at(1.5, 2)]).map((n) => n.durationQuarter)).toEqual([1.5, 1.5, 1]);
  });

  it('returns the same array when every breath sits in a rest', () => {
    const notes = [note(0, 1), note(2, 1)];
    expect(breathNotes(notes, [at(1, 2)])).toBe(notes);
    expect(breathNotes(notes, [])).toBe(notes);
  });

  it('on the fixture, cuts the taken-from-note breaths and leaves the rest alone', () => {
    const score = parseMusicXml(breathsXml);
    const notes = score.parts[0].notes;
    const syllables = lyricSyllables(notes, score.measures);
    const points = breathPoints(notes, score.measures, syllables, buildTempoMap(score.tempos));
    const result = breathNotes(notes, points);
    const changed = result
      .map((n, i) => [
        n.lyrics[0]?.text,
        n.startQuarter,
        n.durationQuarter,
        notes[i].durationQuarter,
      ])
      .filter(([, , d, was]) => d !== was);
    expect(changed).toEqual([
      ['on,', 4, 1.5, 2],
      ['breathe', 6, 1.5, 2],
      ['on', 17, 1.5, 2],
    ]);
    // No sung note overlaps a breath span any more.
    for (const p of points) {
      for (const n of result) {
        const end = n.startQuarter + n.durationQuarter;
        expect(n.startQuarter < p.toQuarter && end > p.fromQuarter).toBe(false);
      }
    }
  });
});

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';

describe('VC-054: Hark Alto', () => {
  it('the breath after "rise," is at 39.5-40 (verse 4 "wer," no longer starts a syllable at 39)', async () => {
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
      readFileSync: (path: string) => Uint8Array;
    };
    const bytes = fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl');
    const file = new File([bytes as BlobPart], 'hark-herald-scan.mxl');
    const score = unrollScore(splitVoiceParts(shareLyrics(await loadScoreFile(file))));
    const { points, syllables } = fixturePoints(score, 'Alto');
    const rise = points.find((p) => syllables[p.afterSyllable].text === 'rise,')!;
    expect([rise.fromQuarter, rise.toQuarter]).toEqual([39.5, 40]);
    expect(syllables.some((s) => s.text === 'wer,')).toBe(false);
  });
});
