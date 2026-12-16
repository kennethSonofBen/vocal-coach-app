import { describe, expect, it } from 'vitest';
import fixture from './fixtures/two-parts.musicxml?raw';
import { ScoreParseError } from './errors.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import type { Note } from './types.ts';

// ---------- helpers to build small MusicXML documents ----------

/** A pitched note. `extra` is inserted after `<duration>` (voice, tie, lyric, staff, ...). */
const note = (step: string, octave: number, duration: number, extra = '', alter?: number) =>
  `<note><pitch><step>${step}</step>${alter === undefined ? '' : `<alter>${alter}</alter>`}<octave>${octave}</octave></pitch><duration>${duration}</duration>${extra}</note>`;
const rest = (duration: number, extra = '') =>
  `<note><rest/><duration>${duration}</duration>${extra}</note>`;
const divisions = (d: number) => `<attributes><divisions>${d}</divisions></attributes>`;
const measure = (number: string, body: string) => `<measure number="${number}">${body}</measure>`;

/** One-part score; `measures` is the inner XML of `<part id="P1">`. */
const onePart = (measures: string, head = '') =>
  `<score-partwise>${head}<part-list><score-part id="P1"><part-name>X</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;

/** Two-part score. */
const twoParts = (p1: string, p2: string) =>
  `<score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part></part-list><part id="P1">${p1}</part><part id="P2">${p2}</part></score-partwise>`;

const notesOf = (xml: string, part = 0): Note[] => parseMusicXml(xml).parts[part].notes;
const midis = (xml: string) => notesOf(xml).map((n) => n.midi);

function parseError(xml: string): ScoreParseError {
  try {
    parseMusicXml(xml);
  } catch (e) {
    expect(e).toBeInstanceOf(ScoreParseError);
    return e as ScoreParseError;
  }
  throw new Error('parseMusicXml did not throw');
}

// ---------- fixture file ----------

describe('fixture two-parts.musicxml', () => {
  const score = parseMusicXml(fixture);

  it('reads title, parts, measures and tempos', () => {
    expect(score.title).toBe('Two Parts');
    expect(score.parts.map((p) => [p.id, p.name])).toEqual([
      ['P1', 'Soprano'],
      ['P2', 'Tenor'],
    ]);
    expect(score.measures).toEqual([
      {
        index: 0,
        number: '0',
        startQuarter: 0,
        durationQuarter: 1,
        timeSignature: { beats: 4, beatType: 4 },
      },
      {
        index: 1,
        number: '1',
        startQuarter: 1,
        durationQuarter: 4,
        timeSignature: { beats: 4, beatType: 4 },
      },
      {
        index: 2,
        number: '2',
        startQuarter: 5,
        durationQuarter: 4,
        timeSignature: { beats: 4, beatType: 4 },
      },
    ]);
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 80 }]);
  });

  it('soprano: lyrics, rest, grace skipped, chord, tie across barline', () => {
    const notes = score.parts[0].notes.map((n) => [
      n.midi,
      n.startQuarter,
      n.durationQuarter,
      n.measureIndex,
      n.chord,
    ]);
    expect(notes).toEqual([
      [67, 0, 1, 0, false], // G4 pickup
      [72, 1, 1, 1, false], // C5, then a rest (1 beat), grace D5 skipped
      [76, 3, 1, 1, false], // E5
      [72, 3, 1, 1, true], // C5 chord under E5
      [79, 4, 3, 1, false], // G5 tied 1 + 2
      [66, 7, 2, 2, false], // F#4
    ]);
    expect(score.parts[0].notes[0].lyrics).toEqual([
      { verse: '1', text: 'Hal', syllabic: 'begin' },
    ]);
    expect(score.parts[0].notes[4].lyrics).toEqual([
      { verse: '1', text: 'ja', syllabic: 'single' },
    ]);
    expect(score.parts[0].notes[3].lyrics).toEqual([]);
  });

  it('tenor: sounding pitch an octave below written, two voices via backup', () => {
    const notes = score.parts[1].notes.map((n) => [
      n.midi,
      n.startQuarter,
      n.durationQuarter,
      n.voice,
    ]);
    expect(notes).toEqual([
      [55, 0, 1, '1'],
      [60, 1, 2, '1'],
      [57, 1, 4, '2'],
      [64, 3, 2, '1'],
      [62, 5, 4, '1'],
    ]);
  });
});

// ---------- acceptance criteria ----------

describe('AC parts: part-list order, id, name and fallbacks', () => {
  it('returns two parts in part-list order with id and part-name', () => {
    const score = parseMusicXml(
      `<score-partwise><part-list>
        <score-part id="S"><part-name>Soprano</part-name></score-part>
        <score-part id="T"><part-name>Tenor</part-name></score-part>
      </part-list>
      <part id="T">${measure('1', note('C', 4, 1))}</part>
      <part id="S">${measure('1', note('E', 4, 1))}</part></score-partwise>`,
    );
    expect(score.parts.map((p) => [p.id, p.name])).toEqual([
      ['S', 'Soprano'],
      ['T', 'Tenor'],
    ]);
    // Notes follow the part id, not the <part> element order.
    expect(score.parts[0].notes[0].midi).toBe(64);
    expect(score.parts[1].notes[0].midi).toBe(60);
  });

  it('falls back to part-abbreviation when part-name is empty or missing, then to "Part N"', () => {
    const score = parseMusicXml(
      `<score-partwise><part-list>
        <score-part id="A"><part-name></part-name><part-abbreviation>Ab</part-abbreviation></score-part>
        <score-part id="B"><part-abbreviation>Bb</part-abbreviation></score-part>
        <score-part id="C"><part-name>   </part-name></score-part>
        <score-part id="D"></score-part>
      </part-list></score-partwise>`,
    );
    expect(score.parts.map((p) => p.name)).toEqual(['Ab', 'Bb', 'Part 3', 'Part 4']);
  });

  it('a score-part with no matching <part> element has no notes', () => {
    const score = parseMusicXml(onePart('').replace('<part id="P1"></part>', ''));
    expect(score.parts).toHaveLength(1);
    expect(score.parts[0].notes).toEqual([]);
  });
});

describe('AC title: work-title, then movement-title, else undefined', () => {
  it('uses work/work-title over movement-title', () => {
    const xml = onePart(
      '',
      '<work><work-title>Work</work-title></work><movement-title>Mv</movement-title>',
    );
    expect(parseMusicXml(xml).title).toBe('Work');
  });

  it('uses movement-title when there is no work-title', () => {
    expect(parseMusicXml(onePart('', '<movement-title>Mv</movement-title>')).title).toBe('Mv');
    expect(
      parseMusicXml(
        onePart('', '<work><work-title></work-title></work><movement-title>Mv</movement-title>'),
      ).title,
    ).toBe('Mv');
  });

  it('is undefined when there is neither', () => {
    expect(parseMusicXml(onePart('')).title).toBeUndefined();
  });
});

describe('AC pitch: step, octave, alter', () => {
  const one = (step: string, octave: number, alter?: number) =>
    midis(onePart(measure('1', note(step, octave, 1, '', alter))))[0];

  it('C4 is 60, F#4 (alter 1) is 66, Bb3 (alter -1) is 58', () => {
    expect(one('C', 4)).toBe(60);
    expect(one('F', 4, 1)).toBe(66);
    expect(one('B', 3, -1)).toBe(58);
  });

  it('other reference pitches', () => {
    expect(one('A', 4)).toBe(69);
    expect(one('B', 3)).toBe(59);
    expect(one('C', 5)).toBe(72);
    expect(one('C', 4, 2)).toBe(62);
  });

  it('rounds fractional alter to the nearest semitone and returns integers', () => {
    expect(one('C', 4, 0.6)).toBe(61);
    expect(one('C', 4, 0.4)).toBe(60);
    expect(one('D', 4, -0.6)).toBe(61);
    expect(one('D', 4, -0.4)).toBe(62);
    for (const m of [one('C', 4, 0.6), one('D', 4, -0.6)]) expect(Number.isInteger(m)).toBe(true);
  });
});

describe('AC sounding pitch: transpose', () => {
  const withAttrs = (attrs: string, body = note('G', 4, 1)) =>
    onePart(measure('1', `<attributes><divisions>1</divisions>${attrs}</attributes>${body}`));

  it('octave-change -1 reports written G4 as 55', () => {
    expect(
      midis(
        withAttrs(
          '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>',
        ),
      ),
    ).toEqual([55]);
  });

  it('chromatic -2 lowers by 2 semitones', () => {
    expect(
      midis(withAttrs('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>')),
    ).toEqual([65]);
  });

  it('clef-octave-change on its own does not change midi', () => {
    expect(
      midis(
        withAttrs(
          '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>',
        ),
      ),
    ).toEqual([67]);
  });

  it('transpose applies to later measures too, and only to its own part', () => {
    const xml = twoParts(
      measure(
        '1',
        `<attributes><divisions>1</divisions><transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose></attributes>${note('G', 4, 1)}`,
      ) + measure('2', note('G', 4, 1)),
      measure('1', divisions(1) + note('G', 4, 1)) + measure('2', note('G', 4, 1)),
    );
    const score = parseMusicXml(xml);
    expect(score.parts[0].notes.map((n) => n.midi)).toEqual([55, 55]);
    expect(score.parts[1].notes.map((n) => n.midi)).toEqual([67, 67]);
  });
});

describe('AC timing: divisions and quarter notes', () => {
  it('with divisions 2, duration 2 is one quarter and the next note starts 1 later', () => {
    const notes = notesOf(
      onePart(measure('1', divisions(2) + note('C', 4, 2) + note('D', 4, 2) + note('E', 4, 1))),
    );
    expect(notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 1],
      [1, 1],
      [2, 0.5],
    ]);
  });

  it('honours a divisions change in a later measure', () => {
    const notes = notesOf(
      onePart(
        measure('1', divisions(1) + note('C', 4, 4)) +
          measure('2', divisions(4) + note('D', 4, 2) + note('E', 4, 4)) +
          measure('3', note('F', 4, 8)),
      ),
    );
    expect(notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 4],
      [4, 0.5],
      [4.5, 1],
      [5.5, 2],
    ]);
  });

  it('handles tuplet timing through <duration> (3 triplet eighths = 1 quarter)', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(3) + note('C', 4, 1) + note('D', 4, 1) + note('E', 4, 1) + note('F', 4, 3),
        ),
      ),
    );
    expect(notes[3].startQuarter).toBe(1);
    notes.slice(0, 3).forEach((n) => expect(n.durationQuarter).toBeCloseTo(1 / 3));
  });
});

describe('AC backup/forward, voice and staff', () => {
  it('a second voice after <backup> gets the same startQuarter values as the first voice', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('E', 5, 1, '<voice>1</voice>') +
            note('D', 5, 1, '<voice>1</voice>') +
            '<backup><duration>2</duration></backup>' +
            note('C', 4, 1, '<voice>2</voice>') +
            note('B', 3, 1, '<voice>2</voice>'),
        ),
      ),
    );
    const v1 = notes.filter((n) => n.voice === '1').map((n) => n.startQuarter);
    const v2 = notes.filter((n) => n.voice === '2').map((n) => n.startQuarter);
    expect(v1).toEqual([0, 1]);
    expect(v2).toEqual(v1);
  });

  it('<forward> moves the position without making a note', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(2) +
            note('C', 4, 2) +
            '<forward><duration>4</duration></forward>' +
            note('D', 4, 2),
        ),
      ),
    );
    expect(notes.map((n) => [n.midi, n.startQuarter])).toEqual([
      [60, 0],
      [62, 3],
    ]);
  });

  it('voice defaults to "1" and staff to 1; explicit values are kept', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) + note('C', 5, 1) + note('C', 3, 1, '<voice>5</voice><staff>2</staff>'),
        ),
      ),
    );
    expect(notes.map((n) => [n.voice, n.staff])).toEqual([
      ['1', 1],
      ['5', 2],
    ]);
    expect(typeof notes[0].voice).toBe('string');
    expect(typeof notes[1].staff).toBe('number');
  });
});

describe('AC chord', () => {
  it('a <chord/> note shares the previous startQuarter, has chord: true and does not move the position', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('C', 4, 1) +
            note('E', 4, 2) +
            note('G', 4, 2, '', undefined).replace('<pitch>', '<chord/><pitch>') +
            note('C', 5, 1),
        ),
      ),
    );
    expect(notes.map((n) => [n.midi, n.startQuarter, n.durationQuarter, n.chord])).toEqual([
      [60, 0, 1, false],
      [67, 1, 2, true],
      [64, 1, 2, false],
      [72, 3, 1, false],
    ]);
  });
});

describe('AC skipped notes: rests, grace, cue, unpitched', () => {
  it('rests produce no Note but move the position', () => {
    const notes = notesOf(onePart(measure('1', divisions(1) + rest(2) + note('C', 4, 1))));
    expect(notes.map((n) => [n.midi, n.startQuarter])).toEqual([[60, 2]]);
  });

  it('grace notes produce no Note and do not take time', () => {
    const grace =
      '<note><grace/><pitch><step>D</step><octave>4</octave></pitch><type>eighth</type></note>';
    const notes = notesOf(
      onePart(measure('1', divisions(1) + note('C', 4, 1) + grace + note('E', 4, 1))),
    );
    expect(notes.map((n) => [n.midi, n.startQuarter])).toEqual([
      [60, 0],
      [64, 1],
    ]);
  });

  it('cue notes produce no Note', () => {
    const cue =
      '<note><cue/><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>';
    const notes = notesOf(onePart(measure('1', divisions(1) + cue + note('E', 4, 1))));
    expect(notes.map((n) => n.midi)).toEqual([64]);
  });

  it('unpitched notes produce no Note', () => {
    const unpitched =
      '<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration></note>';
    const notes = notesOf(onePart(measure('1', divisions(1) + unpitched + note('E', 4, 1))));
    expect(notes.map((n) => [n.midi, n.startQuarter])).toEqual([[64, 1]]);
  });

  it('a measure of only rests gives a part with no notes', () => {
    expect(notesOf(onePart(measure('1', divisions(1) + rest(4))))).toEqual([]);
  });
});

describe('AC ties', () => {
  it('start + stop on the same voice and midi becomes one Note with summed duration', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(2) +
            note('A', 4, 2, '<tie type="start"/><lyric><text>la</text></lyric>') +
            note('A', 4, 4, '<tie type="stop"/>') +
            note('B', 4, 2),
        ),
      ),
    );
    expect(notes.map((n) => [n.midi, n.startQuarter, n.durationQuarter])).toEqual([
      [69, 0, 3],
      [71, 3, 1],
    ]);
    expect(notes[0].lyrics).toEqual([{ verse: '1', text: 'la' }]);
  });

  it('a chain of three tied notes across barlines keeps measureIndex and lyrics of the first', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('C', 4, 3) +
            note(
              'G',
              4,
              1,
              '<tie type="start"/><lyric number="1"><syllabic>single</syllabic><text>Oh</text></lyric>',
            ),
        ) +
          measure('2', note('G', 4, 4, '<tie type="stop"/><tie type="start"/>')) +
          measure('3', note('G', 4, 2, '<tie type="stop"/>') + note('E', 4, 2)),
      ),
    );
    expect(notes.map((n) => [n.midi, n.startQuarter, n.durationQuarter, n.measureIndex])).toEqual([
      [60, 0, 3, 0],
      [67, 3, 7, 0],
      [64, 10, 2, 2],
    ]);
    expect(notes[1].lyrics).toEqual([{ verse: '1', text: 'Oh', syllabic: 'single' }]);
  });

  it('does not merge across different midi or different voices', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('C', 4, 1, '<voice>1</voice><tie type="start"/>') +
            note('D', 4, 1, '<voice>1</voice><tie type="stop"/>') +
            '<backup><duration>2</duration></backup>' +
            note('E', 4, 1, '<voice>2</voice><tie type="start"/>') +
            note('E', 4, 1, '<voice>3</voice><tie type="stop"/>'),
        ),
      ),
    );
    expect(notes).toHaveLength(4);
  });

  it('does not merge across parts', () => {
    const score = parseMusicXml(
      twoParts(
        measure('1', divisions(1) + note('C', 4, 1, '<tie type="start"/>')),
        measure('1', divisions(1) + rest(1) + note('C', 4, 1, '<tie type="stop"/>')),
      ),
    );
    expect(score.parts[0].notes.map((n) => n.durationQuarter)).toEqual([1]);
    expect(score.parts[1].notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([[1, 1]]);
  });

  it('a tie stop with no open start is kept as its own note', () => {
    const notes = notesOf(
      onePart(measure('1', divisions(1) + note('C', 4, 2, '<tie type="stop"/>'))),
    );
    expect(notes.map((n) => [n.midi, n.durationQuarter])).toEqual([[60, 2]]);
  });
});

describe('AC lyrics', () => {
  const lyricsOf = (extra: string) =>
    notesOf(onePart(measure('1', divisions(1) + note('C', 4, 1, extra))))[0].lyrics;

  it('reads verse, text and syllabic', () => {
    expect(
      lyricsOf('<lyric number="1"><syllabic>begin</syllabic><text>Hal</text></lyric>'),
    ).toEqual([{ verse: '1', text: 'Hal', syllabic: 'begin' }]);
  });

  it('several <lyric> elements give several entries', () => {
    expect(
      lyricsOf(
        '<lyric number="1"><syllabic>single</syllabic><text>one</text></lyric><lyric number="2"><syllabic>end</syllabic><text>two</text></lyric>',
      ),
    ).toEqual([
      { verse: '1', text: 'one', syllabic: 'single' },
      { verse: '2', text: 'two', syllabic: 'end' },
    ]);
  });

  it('a missing number gives verse "1"', () => {
    expect(lyricsOf('<lyric><text>x</text></lyric>')).toEqual([{ verse: '1', text: 'x' }]);
  });

  it('a note without lyrics has lyrics: []', () => {
    expect(lyricsOf('')).toEqual([]);
  });

  it('keeps non-ASCII lyric text', () => {
    expect(lyricsOf('<lyric><text>Ré</text></lyric>')[0].text).toBe('Ré');
  });
});

describe('AC measures', () => {
  it('a 1-beat pickup in 4/4 has duration 1 and measure 1 starts at quarter 1', () => {
    const score = parseMusicXml(
      onePart(
        measure(
          '0',
          '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
            note('G', 4, 1),
        ) +
          measure('1', note('C', 5, 4)) +
          measure('12a', note('D', 5, 2) + note('E', 5, 2)),
      ),
    );
    expect(score.measures).toEqual([
      {
        index: 0,
        number: '0',
        startQuarter: 0,
        durationQuarter: 1,
        timeSignature: { beats: 4, beatType: 4 },
      },
      {
        index: 1,
        number: '1',
        startQuarter: 1,
        durationQuarter: 4,
        timeSignature: { beats: 4, beatType: 4 },
      },
      {
        index: 2,
        number: '12a',
        startQuarter: 5,
        durationQuarter: 4,
        timeSignature: { beats: 4, beatType: 4 },
      },
    ]);
    expect(score.parts[0].notes.map((n) => n.measureIndex)).toEqual([0, 1, 2, 2]);
  });

  it('timeSignature is undefined before the first one and follows changes', () => {
    const score = parseMusicXml(
      onePart(
        measure('1', divisions(1) + note('C', 4, 4)) +
          measure(
            '2',
            '<attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>' +
              note('C', 4, 3),
          ) +
          measure('3', note('C', 4, 3)) +
          measure(
            '4',
            '<attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' +
              note('C', 4, 3),
          ),
      ),
    );
    expect(score.measures.map((m) => m.timeSignature)).toEqual([
      undefined,
      { beats: 3, beatType: 4 },
      { beats: 3, beatType: 4 },
      { beats: 6, beatType: 8 },
    ]);
  });

  it('duration is the furthest position reached across all parts', () => {
    const score = parseMusicXml(
      twoParts(
        measure('1', divisions(1) + note('C', 4, 2)) + measure('2', note('C', 4, 1)),
        measure('1', divisions(2) + note('C', 3, 6)) + measure('2', note('C', 3, 2)),
      ),
    );
    expect(score.measures.map((m) => [m.startQuarter, m.durationQuarter])).toEqual([
      [0, 3],
      [3, 1],
    ]);
    expect(score.parts[0].notes.map((n) => n.startQuarter)).toEqual([0, 3]);
    expect(score.parts[1].notes.map((n) => n.startQuarter)).toEqual([0, 3]);
  });

  it('a backup at the end of a measure does not shorten it', () => {
    const score = parseMusicXml(
      onePart(
        measure('1', divisions(1) + note('C', 4, 4) + '<backup><duration>4</duration></backup>') +
          measure('2', note('D', 4, 1)),
      ),
    );
    expect(score.measures[0].durationQuarter).toBe(4);
    expect(score.parts[0].notes[1].startQuarter).toBe(4);
  });

  it('every note has the measureIndex it starts in', () => {
    const score = parseMusicXml(fixture);
    for (const part of score.parts) {
      for (const n of part.notes) {
        const m = score.measures[n.measureIndex];
        expect(n.startQuarter).toBeGreaterThanOrEqual(m.startQuarter);
        expect(n.startQuarter).toBeLessThan(m.startQuarter + m.durationQuarter);
      }
    }
  });
});

describe('AC tempo', () => {
  it('reads <sound tempo> inside <direction> and directly in a measure, sorted', () => {
    const score = parseMusicXml(
      onePart(
        measure(
          '1',
          divisions(1) +
            '<direction><direction-type><words>x</words></direction-type><sound tempo="72"/></direction>' +
            note('C', 4, 2) +
            '<sound tempo="96.5"/>' +
            note('C', 4, 2),
        ) +
          measure(
            '2',
            note('C', 4, 1) + '<direction><sound tempo="60"/></direction>' + note('C', 4, 1),
          ),
      ),
    );
    expect(score.tempos).toEqual([
      { startQuarter: 0, bpm: 72 },
      { startQuarter: 2, bpm: 96.5 },
      { startQuarter: 5, bpm: 60 },
    ]);
  });

  it('sorts tempos from several parts and removes duplicates at the same position', () => {
    const score = parseMusicXml(
      twoParts(
        measure(
          '1',
          divisions(1) +
            '<sound tempo="100"/>' +
            note('C', 4, 2) +
            '<sound tempo="80"/>' +
            note('C', 4, 2),
        ),
        measure(
          '1',
          divisions(1) +
            note('C', 4, 1) +
            '<sound tempo="90"/>' +
            note('C', 4, 1) +
            '<sound tempo="80"/>' +
            note('C', 4, 2),
        ),
      ),
    );
    const positions = score.tempos.map((t) => t.startQuarter);
    expect(positions).toEqual([0, 1, 2]);
    expect(score.tempos[0].bpm).toBe(100);
    expect(score.tempos[1].bpm).toBe(90);
    expect(score.tempos[2].bpm).toBe(80);
  });

  it('is [] when there is no tempo', () => {
    expect(parseMusicXml(onePart(measure('1', divisions(1) + note('C', 4, 1)))).tempos).toEqual([]);
  });

  it('ignores <sound> without a tempo attribute', () => {
    expect(
      parseMusicXml(
        onePart(measure('1', divisions(1) + '<sound dynamics="80"/>' + note('C', 4, 1))),
      ).tempos,
    ).toEqual([]);
  });
});

describe('AC sorting', () => {
  it('part.notes is sorted by startQuarter, then midi descending', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('C', 4, 2, '<voice>2</voice>') +
            note('D', 4, 2, '<voice>2</voice>') +
            '<backup><duration>4</duration></backup>' +
            note('G', 4, 1, '<voice>1</voice>') +
            note('B', 4, 1, '<voice>1</voice>').replace('<pitch>', '<chord/><pitch>') +
            note('A', 4, 3, '<voice>1</voice>'),
        ),
      ),
    );
    expect(notes.map((n) => [n.startQuarter, n.midi])).toEqual([
      [0, 71],
      [0, 67],
      [0, 60],
      [1, 69],
      [2, 62],
    ]);
  });
});

describe('AC errors: ScoreParseError with readable messages', () => {
  it('text that is not well-formed XML', () => {
    expect(parseError('hello').message).toContain('not a valid MusicXML file');
    expect(parseError('<score-partwise><part-list>').message).toContain(
      'not a valid MusicXML file',
    );
  });

  it('empty input', () => {
    expect(parseError('').message).toContain('not a valid MusicXML file');
  });

  it('score-timewise root', () => {
    expect(parseError('<score-timewise><part-list/></score-timewise>').message).toContain(
      'timewise MusicXML is not supported',
    );
  });

  it('any other root element', () => {
    expect(parseError('<html><body/></html>').message).toContain('not a MusicXML score');
    expect(parseError('<container/>').message).toContain('not a MusicXML score');
  });

  it('a score with no parts', () => {
    expect(parseError('<score-partwise><part-list/></score-partwise>').message).toContain(
      'contains no parts',
    );
    expect(parseError('<score-partwise/>').message).toContain('contains no parts');
  });

  it('the error has name ScoreParseError and is an Error', () => {
    const e = parseError('hello');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ScoreParseError');
  });
});

describe('purity', () => {
  it('parsing the same input twice gives equal results', () => {
    expect(parseMusicXml(fixture)).toEqual(parseMusicXml(fixture));
  });
});

// ---------- VC-018: repeat and jump marks ----------

describe('VC-018 repeat marks', () => {
  const marksOf = (body: string) =>
    parseMusicXml(onePart(measure('1', divisions(1) + note('C', 4, 4) + body))).measures[0].marks;
  const barline = (inner: string) => `<barline>${inner}</barline>`;

  it('leaves marks unset when a measure has none', () => {
    const score = parseMusicXml(onePart(measure('1', divisions(1) + note('C', 4, 4))));
    expect('marks' in score.measures[0]).toBe(false);
  });

  it('reads forward and backward repeats, times defaulting to 2', () => {
    expect(marksOf(barline('<repeat direction="forward"/>'))).toEqual({ forwardRepeat: true });
    expect(marksOf(barline('<repeat direction="backward" times="3"/>'))).toEqual({
      backwardRepeat: { times: 3 },
    });
    expect(marksOf(barline('<repeat direction="backward"/>'))).toEqual({
      backwardRepeat: { times: 2 },
    });
    expect(marksOf(barline('<repeat direction="backward" times="x"/>'))).toEqual({
      backwardRepeat: { times: 2 },
    });
  });

  it.each([
    ['1, 2', [1, 2]],
    ['1-3', [1, 2, 3]],
    ['', [1]],
    ['abc', [1]],
  ])('reads ending number "%s"', (number, expected) => {
    expect(marksOf(barline(`<ending number="${number}" type="start"/>`))).toEqual({
      endingStart: expected,
    });
  });

  it('reads ending stop and discontinue', () => {
    expect(marksOf(barline('<ending number="1" type="stop"/>'))).toEqual({ endingStop: true });
    expect(marksOf(barline('<ending number="2" type="discontinue"/>'))).toEqual({
      endingStop: true,
    });
  });

  it('reads <sound> jumps at measure level and inside <direction>, keeping tempo', () => {
    const score = parseMusicXml(
      onePart(
        measure(
          '1',
          divisions(1) +
            '<sound segno="s" coda="c" tempo="90"/>' +
            '<direction><direction-type><words>x</words></direction-type><sound tocoda="c" dalsegno="s" dacapo="yes" fine="yes"/></direction>' +
            note('C', 4, 4),
        ),
      ),
    );
    expect(score.measures[0].marks).toEqual({
      segno: 's',
      coda: 'c',
      tocoda: 'c',
      dalsegno: 's',
      dacapo: true,
      fine: true,
    });
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 90 }]);
  });

  it('merges marks of a measure across parts', () => {
    const score = parseMusicXml(
      twoParts(
        measure(
          '1',
          divisions(1) + note('C', 4, 4) + '<barline><repeat direction="forward"/></barline>',
        ),
        measure('1', divisions(1) + note('C', 4, 4) + '<sound dacapo="yes"/>'),
      ),
    );
    expect(score.measures[0].marks).toEqual({ forwardRepeat: true, dacapo: true });
  });
});

describe('VC-018 repeat marks: more cases (test-writer)', () => {
  const marksOf = (body: string) =>
    parseMusicXml(onePart(measure('1', divisions(1) + note('C', 4, 4) + body))).measures[0].marks;
  const barline = (inner: string) => `<barline>${inner}</barline>`;

  it('scores without marks have no marks on any measure (fixture)', () => {
    expect(parseMusicXml(fixture).measures.every((m) => !('marks' in m))).toBe(true);
  });

  it('a barline with only a bar-style, or a <sound> with only tempo, sets no marks', () => {
    const score = parseMusicXml(
      onePart(
        measure(
          '1',
          divisions(1) +
            '<sound tempo="100"/>' +
            note('C', 4, 4) +
            '<barline><bar-style>light-heavy</bar-style></barline>',
        ),
      ),
    );
    expect('marks' in score.measures[0]).toBe(false);
    expect(score.tempos).toEqual([{ startQuarter: 0, bpm: 100 }]);
  });

  it.each(['0', '-1', '2.5', ''])('times="%s" is invalid and gives 2', (times) => {
    expect(marksOf(barline(`<repeat direction="backward" times="${times}"/>`))).toEqual({
      backwardRepeat: { times: 2 },
    });
  });

  it('a forward (left) and a backward (right) repeat on one measure are both read', () => {
    expect(
      marksOf(
        '<barline location="left"><repeat direction="forward"/></barline>' +
          '<barline location="right"><repeat direction="backward" times="4"/></barline>',
      ),
    ).toEqual({ forwardRepeat: true, backwardRepeat: { times: 4 } });
  });

  it('an ending start and stop on the same measure are both read', () => {
    expect(
      marksOf(
        '<barline location="left"><ending number="1" type="start"/></barline>' +
          '<barline location="right"><ending number="1" type="stop"/></barline>',
      ),
    ).toEqual({ endingStart: [1], endingStop: true });
  });

  it.each([
    ['1,2', [1, 2]],
    ['2', [2]],
  ])('reads ending number "%s"', (number, expected) => {
    expect(marksOf(barline(`<ending number="${number}" type="start"/>`))?.endingStart).toEqual(
      expected,
    );
  });

  it('a missing ending number gives [1]', () => {
    expect(marksOf(barline('<ending type="start"/>'))).toEqual({ endingStart: [1] });
  });

  it('dacapo other than "yes" is ignored; any fine value counts', () => {
    expect(marksOf('<sound dacapo="no"/>')).toBeUndefined();
    expect(marksOf('<sound fine=""/>')).toEqual({ fine: true });
    expect(marksOf('<sound fine="2"/>')).toEqual({ fine: true });
  });

  it('a <sound> after the notes (end of measure) is read', () => {
    expect(
      marksOf(
        '<direction><direction-type><words>D.C.</words></direction-type><sound dacapo="yes"/></direction>',
      ),
    ).toEqual({ dacapo: true });
  });

  it('marks only in the second part still mark the measure; other measures stay unmarked', () => {
    const score = parseMusicXml(
      twoParts(
        measure('1', divisions(1) + note('C', 4, 4)) + measure('2', note('C', 4, 4)),
        measure('1', divisions(1) + note('C', 4, 4)) +
          measure('2', note('C', 4, 4) + '<sound segno="s"/>'),
      ),
    );
    expect('marks' in score.measures[0]).toBe(false);
    expect(score.measures[1].marks).toEqual({ segno: 's' });
  });

  it('ending numbers from several parts are combined', () => {
    const score = parseMusicXml(
      twoParts(
        measure(
          '1',
          divisions(1) + '<barline><ending number="1" type="start"/></barline>' + note('C', 4, 4),
        ),
        measure(
          '1',
          divisions(1) + '<barline><ending number="2" type="start"/></barline>' + note('C', 4, 4),
        ),
      ),
    );
    expect(score.measures[0].marks?.endingStart?.slice().sort()).toEqual([1, 2]);
  });
});

describe('VC-039 breath marks and caesuras', () => {
  const mark = (name: string) => `<notations><articulations><${name}/></articulations></notations>`;

  it('<breath-mark/> sets breathAfter', () => {
    const notes = notesOf(
      onePart(measure('1', divisions(1) + note('A', 4, 1, mark('breath-mark')) + note('B', 4, 1))),
    );
    expect(notes[0].breathAfter).toBe(true);
    expect('breathAfter' in notes[1]).toBe(false);
  });

  it('<caesura/> sets breathAfter', () => {
    const notes = notesOf(onePart(measure('1', divisions(1) + note('A', 4, 1, mark('caesura')))));
    expect(notes[0].breathAfter).toBe(true);
  });

  it('a mark on the second half of a tie is set on the merged note', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('A', 4, 2, '<tie type="start"/>') +
            note('A', 4, 2, `<tie type="stop"/>${mark('breath-mark')}`),
        ) + measure('2', note('B', 4, 4)),
      ),
    );
    expect(notes.map((n) => [n.midi, n.durationQuarter, n.breathAfter])).toEqual([
      [69, 4, true],
      [71, 4, undefined],
    ]);
  });

  it('a mark on the first half of a tie is kept on the merged note', () => {
    const notes = notesOf(
      onePart(
        measure(
          '1',
          divisions(1) +
            note('A', 4, 2, `<tie type="start"/>${mark('caesura')}`) +
            note('A', 4, 2, '<tie type="stop"/>'),
        ),
      ),
    );
    expect(notes).toHaveLength(1);
    expect(notes[0].breathAfter).toBe(true);
  });

  it('no mark: the property is absent', () => {
    const notes = notesOf(
      onePart(measure('1', divisions(1) + note('A', 4, 1, '<notations><fermata/></notations>'))),
    );
    expect('breathAfter' in notes[0]).toBe(false);
  });

  it('a mark on a rest is ignored; rests are still dropped', () => {
    const notes = notesOf(
      onePart(measure('1', divisions(1) + note('A', 4, 1) + rest(1, mark('breath-mark')))),
    );
    expect(notes).toHaveLength(1);
    expect('breathAfter' in notes[0]).toBe(false);
  });
});
