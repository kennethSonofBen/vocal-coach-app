import { describe, expect, it } from 'vitest';
import { parseMusicXml } from './parseMusicXml.ts';
import type { Score } from './types.ts';
import { unrollScore } from './unroll.ts';
import { selectNotes } from './voices.ts';

// ---------- helpers: hand-written MusicXML ----------

const fwd = '<barline location="left"><repeat direction="forward"/></barline>';
const bwd = (times?: number) =>
  `<barline location="right"><repeat direction="backward"${times === undefined ? '' : ` times="${times}"`}/></barline>`;
const endStart = (n: string) =>
  `<barline location="left"><ending number="${n}" type="start"/></barline>`;
const endStop = (n: string) =>
  `<barline location="right"><ending number="${n}" type="stop"/></barline>`;
const sound = (attrs: string) => `<sound ${attrs}/>`;
const whole = (step = 'C', extra = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration>${extra}</note>`;

/** A 4/4 bar with one whole note (or `notes`), and `marks` XML around it. */
const bar = (number: string | number, marks = '', notes = whole()) =>
  `<measure number="${number}"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${marks}${notes}</measure>`;

const score = (...bars: string[]) =>
  parseMusicXml(
    `<score-partwise><work><work-title>T</work-title></work><part-list><score-part id="P1"><part-name>X</part-name></score-part></part-list><part id="P1">${bars.join('')}</part></score-partwise>`,
  );

const order = (s: Score) => unrollScore(s).measures.map((m) => Number(m.number));

// ---------- tests ----------

describe('unrollScore: identity', () => {
  it('returns the same object when no measure has marks', () => {
    const s = score(bar(1), bar(2));
    expect(unrollScore(s)).toBe(s);
  });
});

describe('unrollScore: order', () => {
  it.each<[string, string[], number[]]>([
    ['simple repeat', [bar(1), bar(2, fwd), bar(3, bwd()), bar(4)], [1, 2, 3, 2, 3, 4]],
    [
      'repeats without forward sign',
      [bar(1), bar(2, bwd()), bar(3), bar(4, bwd())],
      [1, 2, 1, 2, 3, 4, 3, 4],
    ],
    ['times=3', [bar(1, fwd), bar(2, bwd(3))], [1, 2, 1, 2, 1, 2]],
    [
      'voltas',
      [
        bar(1),
        bar(2, fwd),
        bar(3, endStart('1') + endStop('1') + bwd()),
        bar(4, endStart('2') + endStop('2')),
        bar(5),
      ],
      [1, 2, 3, 2, 4, 5],
    ],
    [
      'repeat inside ending 1, 2',
      [
        bar(2, fwd),
        bar(3, endStart('1, 2') + endStop('1, 2') + bwd()),
        bar(4, endStart('3') + endStop('3')),
      ],
      [2, 3, 2, 3, 2, 4],
    ],
    [
      'two-bar ending',
      [
        bar(1, fwd),
        bar(2, endStart('1')),
        bar(3, endStop('1') + bwd()),
        bar(4, endStart('2') + endStop('2')),
      ],
      [1, 2, 3, 1, 4],
    ],
    ['D.C.', [bar(1), bar(2), bar(3, sound('dacapo="yes"'))], [1, 2, 3, 1, 2, 3]],
    [
      'D.C. al Fine',
      [bar(1), bar(2, sound('fine="yes"')), bar(3, sound('dacapo="yes"'))],
      [1, 2, 3, 1, 2],
    ],
    [
      'D.S. al Coda',
      [
        bar(1),
        bar(2, sound('segno="s"')),
        bar(3, sound('tocoda="c"')),
        bar(4, sound('dalsegno="s"')),
        bar(5, sound('coda="c"')),
      ],
      [1, 2, 3, 4, 2, 3, 5],
    ],
    [
      'no repeats and last volta after D.C.',
      [
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(3, endStart('2') + endStop('2')),
        bar(4, sound('dacapo="yes"')),
      ],
      [1, 2, 1, 3, 4, 1, 3, 4],
    ],
    [
      'dalsegno with unknown name uses the first segno',
      [bar(1), bar(2, sound('segno="a"')), bar(3, sound('dalsegno="zzz"'))],
      [1, 2, 3, 2, 3],
    ],
    ['dalsegno without segno is ignored', [bar(1), bar(2, sound('dalsegno="s"'))], [1, 2]],
    [
      'tocoda with unknown name uses the next coda',
      [
        bar(1, sound('tocoda="x"')),
        bar(2, sound('dacapo="yes"')),
        bar(3),
        bar(4, sound('coda="c"')),
      ],
      [1, 2, 1, 4],
    ],
    [
      'tocoda without coda is ignored',
      [bar(1, sound('tocoda="x"')), bar(2, sound('dacapo="yes"'))],
      [1, 2, 1, 2],
    ],
  ])('%s', (_name, bars, expected) => {
    expect(order(score(...bars))).toEqual(expected);
  });

  it('falls back to the written score past the safety limit', () => {
    const s = score(bar(1, fwd), bar(2, bwd(100000)));
    expect(unrollScore(s)).toBe(s);
  });
});

describe('unrollScore: measures, notes, tempos', () => {
  it('sets performed fields and contiguous starts; copies title and parts', () => {
    const u = unrollScore(score(bar(1), bar(2, fwd), bar(3, bwd())));
    expect(u.title).toBe('T');
    expect(u.parts.map((p) => [p.id, p.name])).toEqual([['P1', 'X']]);
    expect(
      u.measures.map((m) => [m.index, m.number, m.writtenIndex, m.pass, m.startQuarter]),
    ).toEqual([
      [0, '1', 0, 1, 0],
      [1, '2', 1, 1, 4],
      [2, '3', 2, 1, 8],
      [3, '2', 1, 2, 12],
      [4, '3', 2, 2, 16],
    ]);
    expect(u.measures[0].timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(u.parts[0].notes.map((n) => [n.measureIndex, n.startQuarter])).toEqual([
      [0, 0],
      [1, 4],
      [2, 8],
      [3, 12],
      [4, 16],
    ]);
  });

  it('cuts a tie at a jump and keeps it otherwise', () => {
    const u = unrollScore(
      score(
        bar(1),
        bar(2, fwd + bwd(), whole('C', '<tie type="start"/>')),
        bar(3, '', whole('C', '<tie type="stop"/>')),
      ),
    );
    expect(u.parts[0].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 4],
      [4, 4],
      [8, 8],
    ]);
  });

  it('copies tempos and restores the tempo after a jump', () => {
    const u = unrollScore(
      score(bar(1, sound('tempo="120"')), bar(2, sound('tempo="60" dacapo="yes"'))),
    );
    expect(u.tempos).toEqual([
      { startQuarter: 0, bpm: 120 },
      { startQuarter: 4, bpm: 60 },
      { startQuarter: 8, bpm: 120 },
      { startQuarter: 12, bpm: 60 },
    ]);
  });

  it('keeps voices so selectNotes picks voice 2 in performed order', () => {
    const twoVoices = (a: string, b: string) =>
      whole(a, '<voice>1</voice>') +
      '<backup><duration>4</duration></backup>' +
      whole(b, '<voice>2</voice>');
    const u = unrollScore(
      score(bar(1, fwd, twoVoices('E', 'C')), bar(2, bwd(), twoVoices('F', 'D'))),
    );
    expect(selectNotes(u.parts[0], '2').map((n) => [n.midi, n.startQuarter])).toEqual([
      [60, 0],
      [62, 4],
      [60, 8],
      [62, 12],
    ]);
  });
});

// ---------- VC-018 acceptance criteria: additional cases (test-writer) ----------

const half = (step: string, extra = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>2</duration>${extra}</note>`;
const scoreParts = (...parts: [string, string, string[]][]) =>
  parseMusicXml(
    `<score-partwise><part-list>${parts
      .map(([id, name]) => `<score-part id="${id}"><part-name>${name}</part-name></score-part>`)
      .join('')}</part-list>${parts
      .map(([id, , bars]) => `<part id="${id}">${bars.join('')}</part>`)
      .join('')}</score-partwise>`,
  );
/** A 4/4 bar with no notes (just a whole rest). */
const restBar = (number: number, marks = '') =>
  bar(number, marks, '<note><rest/><duration>4</duration></note>');

describe('AC repeats: more order cases', () => {
  it.each<[string, string[], number[]]>([
    ['times="1" plays the section once', [bar(1, fwd), bar(2, bwd(1)), bar(3)], [1, 2, 3]],
    [
      'times="3" with a forward repeat in the middle',
      [bar(1), bar(2, fwd), bar(3, bwd(3)), bar(4)],
      [1, 2, 3, 2, 3, 2, 3, 4],
    ],
    [
      'two separate sections, each with its own counter',
      [bar(1, fwd), bar(2, bwd()), bar(3, fwd), bar(4, bwd()), bar(5)],
      [1, 2, 1, 2, 3, 4, 3, 4, 5],
    ],
    [
      'forward and backward repeat on the same bar',
      [bar(1), bar(2, fwd + bwd()), bar(3)],
      [1, 2, 2, 3],
    ],
  ])('%s', (_name, bars, expected) => {
    expect(order(score(...bars))).toEqual(expected);
  });
});

describe('AC voltas: more order cases', () => {
  it.each<[string, string[], number[]]>([
    [
      'three endings, each with its own repeat',
      [
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(3, endStart('2') + endStop('2') + bwd()),
        bar(4, endStart('3') + endStop('3')),
        bar(5),
      ],
      [1, 2, 1, 3, 1, 4, 5],
    ],
    [
      'repeat in ending "1-3" runs 4 times when times is missing',
      [
        bar(1, fwd),
        bar(2, endStart('1-3') + endStop('1-3') + bwd()),
        bar(3, endStart('4') + endStop('4')),
      ],
      [1, 2, 1, 2, 1, 2, 1, 3],
    ],
    [
      'two-bar second ending is played as a whole, then the score continues',
      [
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(3, endStart('2')),
        bar(4, endStop('2')),
        bar(5),
      ],
      [1, 2, 1, 3, 4, 5],
    ],
    [
      'ending closed with type="discontinue"',
      [
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(
          3,
          `<barline><ending number="2" type="start"/></barline><barline><ending number="2" type="discontinue"/></barline>`,
        ),
        bar(4),
      ],
      [1, 2, 1, 3, 4],
    ],
    [
      'a repeat after a volta group still works',
      [
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(3, endStart('2') + endStop('2')),
        bar(4, fwd),
        bar(5, bwd()),
      ],
      [1, 2, 1, 3, 4, 5, 4, 5],
    ],
  ])('%s', (_name, bars, expected) => {
    expect(order(score(...bars))).toEqual(expected);
  });
});

describe('AC D.C./D.S./Fine/Coda: more order cases', () => {
  it.each<[string, string[], number[]]>([
    [
      'D.S. al Fine',
      [
        bar(1),
        bar(2, sound('segno="s"')),
        bar(3, sound('fine="yes"')),
        bar(4, sound('dalsegno="s"')),
      ],
      [1, 2, 3, 4, 2, 3],
    ],
    [
      'D.C. al Coda',
      [
        bar(1),
        bar(2, sound('tocoda="c"')),
        bar(3, sound('dacapo="yes"')),
        bar(4, sound('coda="c"')),
      ],
      [1, 2, 3, 1, 2, 4],
    ],
    [
      'D.S. without a name',
      [bar(1, sound('segno=""')), bar(2, sound('dalsegno=""'))],
      [1, 2, 1, 2],
    ],
    ['Fine without any jump is ignored', [bar(1, sound('fine="yes"')), bar(2)], [1, 2]],
    [
      'To Coda without any jump is ignored',
      [bar(1, sound('tocoda="c"')), bar(2), bar(3, sound('coda="c"'))],
      [1, 2, 3],
    ],
    [
      'each D.C. is taken once: two D.C. marks',
      [bar(1), bar(2, sound('dacapo="yes"')), bar(3, sound('dacapo="yes"'))],
      [1, 2, 1, 2, 3, 1, 2, 3],
    ],
    [
      'each D.S. is taken once even when the segno is in the same bar',
      [bar(1), bar(2, sound('segno="s" dalsegno="s"')), bar(3)],
      [1, 2, 2, 3],
    ],
    [
      'dalsegno picks the segno with the matching name',
      [bar(1, sound('segno="a"')), bar(2, sound('segno="b"')), bar(3, sound('dalsegno="b"'))],
      [1, 2, 3, 2, 3],
    ],
    [
      'tocoda picks the coda with the matching name',
      [
        bar(1, sound('tocoda="y"')),
        bar(2, sound('dacapo="yes"')),
        bar(3, sound('coda="x"')),
        bar(4, sound('coda="y"')),
      ],
      [1, 2, 1, 4],
    ],
    [
      'tocoda with unknown name ignores codas before the current bar',
      [bar(1, sound('coda="c"')), bar(2, sound('tocoda="x"')), bar(3, sound('dacapo="yes"'))],
      [1, 2, 3, 1, 2, 3],
    ],
    [
      'repeats are not taken again after D.S.',
      [bar(1, sound('segno="s"') + fwd), bar(2, bwd()), bar(3, sound('dalsegno="s"'))],
      [1, 2, 1, 2, 3, 1, 2, 3],
    ],
    [
      'last ending only after D.S. with three endings',
      [
        bar(1, fwd + sound('segno="s"')),
        bar(2, endStart('1') + endStop('1') + bwd()),
        bar(3, endStart('2') + endStop('2') + bwd()),
        bar(4, endStart('3') + endStop('3')),
        bar(5, sound('dalsegno="s"')),
      ],
      [1, 2, 1, 3, 1, 4, 5, 1, 4, 5],
    ],
  ])('%s', (_name, bars, expected) => {
    expect(order(score(...bars))).toEqual(expected);
  });

  it('jumps take effect at the end of their bar: the jump bar is played in full', () => {
    const u = unrollScore(score(bar(1), bar(2, sound('dacapo="yes"'), half('D') + half('E'))));
    // bar 2 (D, E) is played before jumping back to bar 1
    expect(u.parts[0].notes.map((n) => [n.midi, n.startQuarter])).toEqual([
      [60, 0],
      [62, 4],
      [64, 6],
      [60, 8],
      [62, 12],
      [64, 14],
    ]);
  });

  it('missing targets never throw', () => {
    expect(() =>
      unrollScore(
        score(
          bar(1, sound('tocoda="nope"')),
          bar(2, sound('dalsegno="nope"')),
          bar(3, endStop('1') + bwd()),
          bar(4, sound('dacapo="yes" fine="yes"')),
        ),
      ),
    ).not.toThrow();
  });
});

describe('AC safety limit', () => {
  it('allows exactly max(1000, 20 x n) performed bars and falls back above it', () => {
    // 1 written bar: limit is 1000
    const ok = score(bar(1, fwd + bwd(1000)));
    expect(unrollScore(ok).measures).toHaveLength(1000);
    const over = score(bar(1, fwd + bwd(1001)));
    expect(unrollScore(over)).toBe(over);
  });

  it('uses 20 x the written bar count when that is above 1000', () => {
    // 60 written bars: limit is 1200. Repeating the whole score 20 times gives exactly 1200.
    const bars = (times: number) =>
      Array.from({ length: 60 }, (_, i) => bar(i + 1, i === 59 ? bwd(times) : ''));
    expect(unrollScore(score(...bars(20))).measures).toHaveLength(1200);
    const over = score(...bars(21));
    expect(unrollScore(over)).toBe(over);
  });
});

describe('AC performed measures and notes: more cases', () => {
  it('pass counts each written bar separately, and timeSignature is copied', () => {
    const u = unrollScore(
      score(
        bar(1, fwd),
        bar(2, endStart('1') + endStop('1') + bwd()),
        `<measure number="3"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes><barline><ending number="2" type="start"/></barline><barline><ending number="2" type="stop"/></barline><note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration></note></measure>`,
      ),
    );
    expect(
      u.measures.map((m) => [
        m.index,
        m.number,
        m.writtenIndex,
        m.pass,
        m.startQuarter,
        m.durationQuarter,
        m.timeSignature,
      ]),
    ).toEqual([
      [0, '1', 0, 1, 0, 4, { beats: 4, beatType: 4 }],
      [1, '2', 1, 1, 4, 4, { beats: 4, beatType: 4 }],
      [2, '1', 0, 2, 8, 4, { beats: 4, beatType: 4 }],
      [3, '3', 2, 1, 12, 3, { beats: 3, beatType: 4 }],
    ]);
    // contiguous
    u.measures.forEach((m, i) => {
      if (i > 0) {
        const prev = u.measures[i - 1];
        expect(m.startQuarter).toBe(prev.startQuarter + prev.durationQuarter);
      }
    });
  });

  it('keeps lyrics, voice, staff and chord; sorts notes by start then midi descending', () => {
    const lyric = '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>';
    const chordBar =
      whole('C', `<voice>1</voice><staff>2</staff>${lyric}`) +
      `<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><staff>2</staff></note>`;
    const written = score(bar(1, fwd + bwd(), chordBar));
    const u = unrollScore(written);
    const [c, e] = written.parts[0].notes.slice().sort((a, b) => a.midi - b.midi);
    expect(u.parts[0].notes).toEqual([
      { ...e, measureIndex: 0, startQuarter: 0 },
      { ...c, measureIndex: 0, startQuarter: 0 },
      { ...e, measureIndex: 1, startQuarter: 4 },
      { ...c, measureIndex: 1, startQuarter: 4 },
    ]);
    expect(u.parts[0].notes[0].chord).toBe(true);
    expect(u.parts[0].notes[1].lyrics).toEqual([{ verse: '1', text: 'la', syllabic: 'single' }]);
  });

  it('each written note appears once per performed copy, in every part', () => {
    const u = unrollScore(
      scoreParts(
        ['P1', 'A', [bar(1, fwd, half('C') + half('D')), bar(2, bwd(3))]],
        ['P2', 'B', [bar(1, '', whole('G')), bar(2, '', whole('A'))]],
      ),
    );
    expect(u.measures.map((m) => m.number)).toEqual(['1', '2', '1', '2', '1', '2']);
    expect(u.parts.map((p) => [p.id, p.name, p.notes.length])).toEqual([
      ['P1', 'A', 9],
      ['P2', 'B', 6],
    ]);
    for (const p of u.parts) {
      for (const n of p.notes) {
        const m = u.measures[n.measureIndex];
        expect(n.startQuarter).toBeGreaterThanOrEqual(m.startQuarter);
        expect(n.startQuarter).toBeLessThan(m.startQuarter + m.durationQuarter);
      }
    }
  });

  it('a bar with no notes is still performed (rest bars keep time)', () => {
    const u = unrollScore(score(restBar(1, fwd), bar(2, bwd())));
    expect(u.parts[0].notes.map((n) => [n.measureIndex, n.startQuarter])).toEqual([
      [1, 4],
      [3, 12],
    ]);
  });

  it('copies an undefined title as undefined', () => {
    const u = unrollScore(scoreParts(['P1', 'A', [bar(1, fwd + bwd())]]));
    expect(u.title).toBeUndefined();
    expect(u.parts[0].id).toBe('P1');
  });
});

describe('AC ties across jumps', () => {
  const tieStart = '<tie type="start"/>';
  const tieStop = '<tie type="stop"/>';

  it('a tie into a D.C. bar keeps its full length on both passes', () => {
    const u = unrollScore(
      score(bar(1, '', whole('C', tieStart)), bar(2, sound('dacapo="yes"'), whole('C', tieStop))),
    );
    expect(u.parts[0].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 8],
      [8, 8],
    ]);
  });

  it('a tie into the first ending is cut before the second ending', () => {
    const u = unrollScore(
      score(
        bar(1, fwd, whole('C', tieStart)),
        bar(2, endStart('1') + endStop('1') + bwd(), whole('C', tieStop)),
        bar(3, endStart('2') + endStop('2'), whole('C', tieStop)),
      ),
    );
    // performed: 1 2 1 3. First pass: bar 1 -> bar 2 (full 8). Second pass: bar 1 -> bar 3 (cut).
    expect(u.parts[0].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 8],
      [8, 4],
      [12, 4],
    ]);
  });

  it('a three-bar tie chain is cut at the first bar that is not its written successor', () => {
    const u = unrollScore(
      score(
        bar(1, fwd, whole('C', tieStart)),
        bar(2, '', whole('C', tieStop + tieStart)),
        bar(3, bwd(), whole('C', tieStop)),
      ),
    );
    // 1 2 3 1 2 3: no jump inside the chain on either pass, so both keep 12
    expect(u.parts[0].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 12],
      [12, 12],
    ]);
    const cut = unrollScore(
      score(
        bar(1, fwd, whole('C', tieStart)),
        bar(2, bwd(), whole('C', tieStop + tieStart)),
        bar(3, '', whole('C', tieStop)),
      ),
    );
    // 1 2 1 2 3: first pass cut at the end of bar 2 (8), second pass keeps 12
    expect(cut.parts[0].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 8],
      [8, 12],
    ]);
  });
});

describe('AC ties into a jump target', () => {
  const tieStart = '<tie type="start"/>';
  const tieStop = '<tie type="stop"/>';
  const triples = (s: Score) =>
    unrollScore(s).parts[0].notes.map((n) => [n.measureIndex, n.startQuarter, n.durationQuarter]);

  it('a tie into the first bar of a repeat gets a continuation on the repeated pass', () => {
    const s = score(
      bar(1, '', whole('C', tieStart + '<lyric><text>la</text></lyric>')),
      bar(2, fwd, whole('C', tieStop)),
      bar(3, bwd(), whole('C')),
    );
    // performed: 1 2 3 2 3
    expect(triples(s)).toEqual([
      [0, 0, 8],
      [2, 8, 4],
      [3, 12, 4],
      [4, 16, 4],
    ]);
    const cont = unrollScore(s).parts[0].notes[2];
    expect(cont.lyrics).toEqual([]);
    expect(cont.midi).toBe(60);
  });

  it('a D.S. target whose first note is a tie stop gets a continuation', () => {
    const s = score(
      bar(1, '', whole('C', tieStart)),
      bar(2, sound('segno="s"'), whole('C', tieStop)),
      bar(3, sound('dalsegno="s"'), whole('D')),
    );
    // performed: 1 2 3 2 3
    expect(triples(s)).toEqual([
      [0, 0, 8],
      [2, 8, 4],
      [3, 12, 4],
      [4, 16, 4],
    ]);
  });

  it('a continuation runs on through written successors and is cut at the next jump', () => {
    const through = score(
      bar(1, '', whole('C', tieStart)),
      bar(2, fwd + bwd(), whole('C', tieStop + tieStart)),
      bar(3, '', whole('C', tieStop)),
    );
    // performed: 1 2 2 3. Merged note spans bars 1-3 (0..12); first pass cut at the repeat,
    // continuation at the second bar 2 runs on into bar 3.
    expect(triples(through)).toEqual([
      [0, 0, 8],
      [2, 8, 8],
    ]);
    const cut = score(
      bar(1, '', whole('C', tieStart)),
      bar(2, fwd, whole('C', tieStop + tieStart)),
      bar(3, endStart('1') + endStop('1') + bwd(), whole('C', tieStop)),
      bar(4, endStart('2') + endStop('2'), whole('D')),
    );
    // performed: 1 2 3 2 4. The continuation at the second bar 2 is cut before the second ending.
    expect(triples(cut)).toEqual([
      [0, 0, 12],
      [3, 12, 4],
      [4, 16, 4],
    ]);
  });

  it('D.C. back to bar 1 adds nothing', () => {
    const s = score(
      bar(1, '', whole('C', tieStart)),
      bar(2, sound('dacapo="yes"'), whole('C', tieStop)),
    );
    expect(triples(s)).toEqual([
      [0, 0, 8],
      [2, 8, 8],
    ]);
  });
});

describe('AC tempos: more cases', () => {
  const tempo = (bpm: number, extra = '') => sound(`tempo="${bpm}"${extra}`);

  it('restores the tempo after a backward repeat', () => {
    const u = unrollScore(score(bar(1, tempo(120)), bar(2, fwd), bar(3, tempo(60) + bwd())));
    // performed 1 2 3 2 3
    expect(u.tempos).toEqual([
      { startQuarter: 0, bpm: 120 },
      { startQuarter: 8, bpm: 60 },
      { startQuarter: 12, bpm: 120 },
      { startQuarter: 16, bpm: 60 },
    ]);
  });

  it('restores the tempo at a D.S. target and a coda', () => {
    const u = unrollScore(
      score(
        bar(1, tempo(100)),
        bar(2, sound('segno="s"')),
        bar(3, tempo(80) + sound('tocoda="c"')),
        bar(4, tempo(50) + sound('dalsegno="s"')),
        bar(5, sound('coda="c"')),
      ),
    );
    // performed 1 2 3 4 2 3 5 -> starts 0 4 8 12 16 20 24
    expect(u.tempos).toEqual([
      { startQuarter: 0, bpm: 100 },
      { startQuarter: 8, bpm: 80 },
      { startQuarter: 12, bpm: 50 },
      { startQuarter: 16, bpm: 100 },
      { startQuarter: 20, bpm: 80 },
      { startQuarter: 24, bpm: 50 },
    ]);
  });

  it('copies a mid-bar tempo change into every pass at the shifted time', () => {
    const u = unrollScore(score(bar(1, fwd + bwd(), half('C') + tempo(90) + half('D'))));
    expect(u.tempos).toEqual([
      { startQuarter: 2, bpm: 90 },
      { startQuarter: 6, bpm: 90 },
    ]);
  });

  it('adds no mark at a jump when the tempo does not change, and none when there are no tempos', () => {
    const same = unrollScore(score(bar(1, tempo(120) + fwd), bar(2, bwd())));
    expect(same.tempos).toEqual([
      { startQuarter: 0, bpm: 120 },
      { startQuarter: 8, bpm: 120 },
    ]);
    expect(unrollScore(score(bar(1, fwd), bar(2, bwd()))).tempos).toEqual([]);
  });

  it('removes duplicates at the same time (the copied mark wins over nothing extra)', () => {
    const u = unrollScore(score(bar(1, tempo(120)), bar(2, tempo(60) + fwd), bar(3, bwd())));
    // performed 1 2 3 2 3; the jump to bar 2 lands on bar 2's own 60 mark
    const starts = u.tempos.map((t) => t.startQuarter);
    expect(new Set(starts).size).toBe(starts.length);
    expect(u.tempos).toEqual([
      { startQuarter: 0, bpm: 120 },
      { startQuarter: 4, bpm: 60 },
      { startQuarter: 12, bpm: 60 },
    ]);
  });
});
