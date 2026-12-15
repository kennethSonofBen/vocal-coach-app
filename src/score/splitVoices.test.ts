// VC-019 acceptance tests for `splitVoiceParts` (docs/specs/VC-019.md, incl. the "more than
// 20%" amendment). Expected values are written out by hand from the spec.
import { describe, expect, it } from 'vitest';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import { playbackEndQuarter } from '../audio/schedule.ts';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from './parseMusicXml.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Note, Part, Score } from './types.ts';

const C5 = 72;
const A4 = 69;
const E3 = 52;
const C3 = 48;

const note = (midi: number, voice: string, startQuarter = 0, extra: Partial<Note> = {}): Note => ({
  midi,
  startQuarter,
  durationQuarter: 1,
  measureIndex: 0,
  voice,
  staff: 1,
  chord: false,
  lyrics: [],
  ...extra,
});

/** `count` quarter notes of one voice, one per quarter from 0. */
const run = (midi: number, voice: string, count: number, extra: Partial<Note> = {}): Note[] =>
  Array.from({ length: count }, (_, i) => note(midi, voice, i, extra));

const part = (id: string, name: string, notes: Note[]): Part => ({ id, name, notes });

/** A two-voice part on one staff with an even split (upper voice 1 at `high`, voice 2 at `low`). */
const duo = (id: string, name: string, high = C5, low = A4): Part =>
  part(id, name, [...run(high, '1', 4), ...run(low, '2', 4)]);

const solo = (id: string, name: string, midi = A4): Part => part(id, name, run(midi, '1', 4));

const makeScore = (...parts: Part[]): Score => ({
  title: 'T',
  parts,
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }],
  tempos: [{ startQuarter: 0, bpm: 120 }],
});

const names = (s: Score) => s.parts.map((p) => p.name);
const ids = (s: Score) => s.parts.map((p) => p.id);

// ---------------------------------------------------------------------------

describe('VC-019 AC "When a part splits"', () => {
  it('splits voices 1/2 with 52/49 notes on staff 1', () => {
    const p = part('P1', 'Choir', [...run(C5, '1', 52), ...run(A4, '2', 49)]);
    const out = splitVoiceParts(makeScore(p));
    expect(out.parts).toHaveLength(2);
    expect(out.parts.map((q) => q.notes.length)).toEqual([52, 49]);
  });

  it('does not split voices 1/2 with 97/3 notes (stray voice)', () => {
    const s = makeScore(part('P1', 'Choir', [...run(C5, '1', 97), ...run(A4, '2', 3)]));
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('does not split at exactly 20% (4/1 notes), per the amendment', () => {
    const s = makeScore(part('P1', 'Choir', [...run(C5, '1', 4), ...run(A4, '2', 1)]));
    expect(splitVoiceParts(s)).toBe(s);
    // 80/20 is also exactly 20%.
    const s2 = makeScore(part('P1', 'Choir', [...run(C5, '1', 80), ...run(A4, '2', 20)]));
    expect(splitVoiceParts(s2)).toBe(s2);
  });

  it('splits just above 20% (3/1 = 25%, 79/21 = 21%)', () => {
    const a = splitVoiceParts(
      makeScore(part('P1', 'Choir', [...run(C5, '1', 3), ...run(A4, '2', 1)])),
    );
    expect(a.parts).toHaveLength(2);
    const b = splitVoiceParts(
      makeScore(part('P1', 'Choir', [...run(C5, '1', 79), ...run(A4, '2', 21)])),
    );
    expect(b.parts).toHaveLength(2);
  });

  it('applies the share rule to the smaller voice whichever voice number it has', () => {
    // Voice 1 is the small one here.
    const s = makeScore(part('P1', 'Choir', [...run(C5, '1', 1), ...run(A4, '2', 4)]));
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('does not split the Tenor of two-parts.musicxml (4/1 notes, exactly 20%)', () => {
    const s = parseMusicXml(twoPartsXml);
    const tenor = s.parts.find((p) => p.name === 'Tenor')!;
    // Guard: the fixture really has the 4/1 voice layout the spec describes.
    const counts = new Map<string, number>();
    for (const n of tenor.notes) counts.set(n.voice, (counts.get(n.voice) ?? 0) + 1);
    expect([...counts.values()].sort()).toEqual([1, 4]);
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('does not split voices 1 and 5 on staves 1 and 2 (piano style)', () => {
    const s = makeScore(
      part('P1', 'Piano', [...run(C5, '1', 8), ...run(C3, '5', 8, { staff: 2 })]),
    );
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('does not split when one note of an otherwise even part is on another staff', () => {
    const notes = [...run(C5, '1', 4), ...run(A4, '2', 4)];
    notes[7] = { ...notes[7], staff: 2 };
    const s = makeScore(part('P1', 'Choir', notes));
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('splits two voices that are both on staff 2 (same staff, not necessarily 1)', () => {
    const p = part('P1', 'Choir', [
      ...run(C5, '1', 4, { staff: 2 }),
      ...run(A4, '2', 4, { staff: 2 }),
    ]);
    expect(splitVoiceParts(makeScore(p)).parts).toHaveLength(2);
  });

  it('does not split three voices, even when each has a large share', () => {
    const s = makeScore(
      part('P1', 'Choir', [...run(C5, '1', 4), ...run(A4, '2', 4), ...run(E3, '3', 4)]),
    );
    expect(splitVoiceParts(s)).toBe(s);
  });

  it('does not split one voice or no notes', () => {
    const one = makeScore(solo('P1', 'Choir'));
    expect(splitVoiceParts(one)).toBe(one);
    const empty = makeScore(part('P1', 'Choir', []));
    expect(splitVoiceParts(empty)).toBe(empty);
    const none: Score = { parts: [], measures: [], tempos: [] };
    expect(splitVoiceParts(none)).toBe(none);
  });
});

describe('VC-019 AC "What the split gives"', () => {
  it('replaces the part in place; other parts keep their place and stay the same object', () => {
    const before = solo('A', 'Solo');
    const after = solo('C', 'Bass', C3);
    const s = makeScore(before, duo('B', 'Choir'), after);
    const out = splitVoiceParts(s);
    expect(ids(out)).toEqual(['A', 'B~1', 'B~2', 'C']);
    expect(out.parts[0]).toBe(before);
    expect(out.parts[3]).toBe(after);
  });

  it('puts the upper voice (by mean pitch) first, not the lower voice number', () => {
    // Voice 1 is low (A4), voice 2 is high (C5).
    const p = part('P1', 'Choir', [...run(A4, '1', 4), ...run(C5, '2', 4)]);
    const out = splitVoiceParts(makeScore(p));
    expect(ids(out)).toEqual(['P1~2', 'P1~1']);
    expect(out.parts[0].notes.every((n) => n.midi === C5)).toBe(true);
    expect(out.parts[1].notes.every((n) => n.midi === A4)).toBe(true);
  });

  it('uses the mean pitch, not the highest note', () => {
    // Voice 1 has the single highest note but a lower mean: 60, 60, 60, 84 → mean 66.
    // Voice 2: 69 x4 → mean 69, so voice 2 is upper.
    const p = part('P1', 'Choir', [
      note(60, '1', 0),
      note(60, '1', 1),
      note(60, '1', 2),
      note(84, '1', 3),
      ...run(69, '2', 4),
    ]);
    expect(ids(splitVoiceParts(makeScore(p)))).toEqual(['P1~2', 'P1~1']);
  });

  it('on equal mean pitch the earlier voice comes first', () => {
    const p = part('P1', 'Choir', [...run(A4, '2', 4), ...run(A4, '1', 4)]);
    expect(ids(splitVoiceParts(makeScore(p)))).toEqual(['P1~1', 'P1~2']);
  });

  it("gives each half its voice's notes unchanged and in score order", () => {
    const lyric = { verse: '1', text: 'la', syllabic: 'single' as const };
    // Interleaved in score order; voice 1 has a chord note and lyrics, different measures.
    const n1 = note(C5, '1', 0, { lyrics: [lyric] });
    const n2 = note(76, '1', 0, { chord: true });
    const m1 = note(A4, '2', 0, { durationQuarter: 2 });
    const n3 = note(74, '1', 1, { durationQuarter: 3, measureIndex: 0 });
    const m2 = note(67, '2', 2, { durationQuarter: 2, lyrics: [lyric] });
    const n4 = note(C5, '1', 4, { measureIndex: 1, durationQuarter: 0.5 });
    const m3 = note(A4, '2', 4, { measureIndex: 1 });
    const p = part('P1', 'Choir', [n1, n2, m1, n3, m2, n4, m3]);
    const out = splitVoiceParts(makeScore(p));
    expect(out.parts[0].notes).toEqual([n1, n2, n3, n4]);
    expect(out.parts[1].notes).toEqual([m1, m2, m3]);
    // Every field the spec lists is kept, including voice and staff.
    expect(out.parts[0].notes[1]).toMatchObject({ chord: true, voice: '1', staff: 1 });
    expect(out.parts[0].notes[0].lyrics).toEqual([lyric]);
    expect(out.parts[1].notes[1]).toMatchObject({
      startQuarter: 2,
      durationQuarter: 2,
      measureIndex: 0,
      voice: '2',
      lyrics: [lyric],
    });
  });

  it('keeps measures, tempos and title as the same objects', () => {
    const s = makeScore(duo('P1', 'Choir'));
    const out = splitVoiceParts(s);
    expect(out).not.toBe(s);
    expect(out.measures).toBe(s.measures);
    expect(out.tempos).toBe(s.tempos);
    expect(out.title).toBe(s.title);
  });

  it('does not modify the input score', () => {
    const p = duo('P1', 'Choir');
    const s = makeScore(p);
    const snapshot = structuredClone(s);
    splitVoiceParts(s);
    expect(s).toEqual(snapshot);
    expect(s.parts[0]).toBe(p);
  });
});

describe('VC-019 AC "Ids"', () => {
  it('names split parts <part id>~<voice>', () => {
    expect(ids(splitVoiceParts(makeScore(duo('P1', 'Choir'))))).toEqual(['P1~1', 'P1~2']);
    const custom = part('Alt-9', 'Choir', [...run(C5, 'a', 3), ...run(A4, 'b', 3)]);
    expect(ids(splitVoiceParts(makeScore(custom)))).toEqual(['Alt-9~a', 'Alt-9~b']);
  });

  it('keeps all ids unique when an unsplit part already uses a generated id', () => {
    const clash = solo('P1~1', 'Solo');
    const out = splitVoiceParts(makeScore(duo('P1', 'Choir'), clash));
    expect(out.parts).toHaveLength(3);
    expect(new Set(ids(out)).size).toBe(3);
    // The unsplit part keeps its id (it stays the same object).
    expect(out.parts[2]).toBe(clash);
    expect(out.parts[2].id).toBe('P1~1');
  });

  it('keeps ids unique when the clashing part comes first', () => {
    const clash = solo('P1~2', 'Solo');
    const out = splitVoiceParts(makeScore(clash, duo('P1', 'Choir')));
    expect(new Set(ids(out)).size).toBe(3);
    expect(out.parts[0]).toBe(clash);
  });

  it('keeps ids unique when two split parts would generate the same id', () => {
    // Part "A~1" voice 1 vs part "A" voice "1~1" both give "A~1~1".
    const out = splitVoiceParts(
      makeScore(
        part('A~1', 'X', [...run(C5, '1', 3), ...run(A4, '2', 3)]),
        part('A', 'Y', [...run(C5, '1~1', 3), ...run(A4, '2', 3)]),
      ),
    );
    expect(out.parts).toHaveLength(4);
    expect(new Set(ids(out)).size).toBe(4);
  });
});

describe('VC-019 AC "No-op"', () => {
  it('returns the same object when no part splits', () => {
    const s = makeScore(solo('P1', 'Voice'), solo('P2', 'Voice', C3));
    expect(splitVoiceParts(s)).toBe(s);
  });
});

describe('VC-019 AC "Gaps"', () => {
  // Voice 1 = C5 half, C5 half; voice 2 = A4 quarter, (rest), A4 half.
  const gapPart = part('P1', 'Choir', [
    note(C5, '1', 0, { durationQuarter: 2 }),
    note(A4, '2', 0, { durationQuarter: 1 }),
    note(C5, '1', 2, { durationQuarter: 2 }),
    note(A4, '2', 2, { durationQuarter: 2 }),
  ]);

  it('keeps the rest as a gap: the lower part has 2 notes at quarters 0 and 2', () => {
    const [upper, lower] = splitVoiceParts(makeScore(gapPart)).parts;
    expect(lower.notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 1],
      [2, 2],
    ]);
    expect(upper.notes.map((n) => [n.startQuarter, n.durationQuarter])).toEqual([
      [0, 2],
      [2, 2],
    ]);
  });

  it("each split part's playbackEndQuarter is the end of its own last note", () => {
    const [upper, lower] = splitVoiceParts(makeScore(gapPart)).parts;
    expect(playbackEndQuarter(upper)).toBe(4);
    expect(playbackEndQuarter(lower)).toBe(4);
    // A lower voice that stops early ends early.
    const early = part('P1', 'Choir', [
      note(C5, '1', 0, { durationQuarter: 2 }),
      note(A4, '2', 0, { durationQuarter: 1 }),
      note(C5, '1', 2, { durationQuarter: 2 }),
      note(A4, '2', 2, { durationQuarter: 0.5 }),
    ]);
    const [u, l] = splitVoiceParts(makeScore(early)).parts;
    expect(playbackEndQuarter(u)).toBe(4);
    expect(playbackEndQuarter(l)).toBe(2.5);
  });
});

describe('VC-019 AC "SATB naming"', () => {
  it('the owner\'s case: 2 parts named "Voice" give Soprano, Alto, Tenor, Bass', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'Voice'), duo('P2', 'Voice', E3, C3)));
    expect(names(out)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(ids(out)).toEqual(['P1~1', 'P1~2', 'P2~1', 'P2~2']);
  });

  it.each([
    ['', ''],
    ['   ', 'voice'],
    ['VOICE', 'Voice 2'],
    ['  voice 12  ', 'part'],
    ['Part', 'PART 3'],
    ['Staff 1', 'staff 2'],
    ['P1', 'p2'],
  ])('generic names %j and %j count', (first, second) => {
    const out = splitVoiceParts(makeScore(duo('P1', first), duo('P2', second, E3, C3)));
    expect(names(out)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('applies when both parts have the same mean pitch (first is "at least" the second)', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'Voice'), duo('P2', 'Voice')));
    expect(names(out)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('does not apply when the first part is lower than the second', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'Voice', E3, C3), duo('P2', 'Voice')));
    expect(names(out)).toEqual([
      'Part 1 (upper)',
      'Part 1 (lower)',
      'Part 2 (upper)',
      'Part 2 (lower)',
    ]);
  });

  it('does not apply when only one of the 2 parts splits', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'Voice'), solo('P2', 'Voice', C3)));
    expect(names(out)).toEqual(['Part 1 (upper)', 'Part 1 (lower)', 'Voice']);
  });

  it('does not apply when one name is not generic', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'Voice'), duo('P2', 'Men', E3, C3)));
    expect(names(out)).toEqual(['Part 1 (upper)', 'Part 1 (lower)', 'Men (upper)', 'Men (lower)']);
  });

  it('does not apply with 3 parts, even when all are generic and split', () => {
    const out = splitVoiceParts(
      makeScore(duo('P1', 'Voice'), duo('P2', 'Voice', 64, 60), duo('P3', 'Voice', E3, C3)),
    );
    expect(names(out)).toEqual([
      'Part 1 (upper)',
      'Part 1 (lower)',
      'Part 2 (upper)',
      'Part 2 (lower)',
      'Part 3 (upper)',
      'Part 3 (lower)',
    ]);
  });

  it.each(['Voices', 'Voice A', 'Part one', 'Staff', 'P', 'Pa1', 'Voice 1 2'])(
    '%j is not generic, so it is kept in the fallback name',
    (name) => {
      const out = splitVoiceParts(makeScore(duo('P1', name), duo('P2', 'Voice', E3, C3)));
      expect(names(out).slice(0, 2)).toEqual([`${name} (upper)`, `${name} (lower)`]);
    },
  );
});

describe('VC-019 AC "Paired names"', () => {
  it.each([
    ['S. A.', 'Soprano', 'Alto'],
    ['T.B.', 'Tenor', 'Bass'],
    ['Soprano & Alto', 'Soprano', 'Alto'],
    ['Tenor/Bass', 'Tenor', 'Bass'],
    ['Sop, Alt', 'Soprano', 'Alto'],
    ['Ten + Bass', 'Tenor', 'Bass'],
    ['S and A', 'Soprano', 'Alto'],
    ['Tenor and Bass', 'Tenor', 'Bass'],
    ['SOPRANO/alto', 'Soprano', 'Alto'],
    ['t b', 'Tenor', 'Bass'],
    // Order follows the name: upper takes the first.
    ['A. S.', 'Alto', 'Soprano'],
    ['Bass/Tenor', 'Bass', 'Tenor'],
  ])('%j → %s, %s', (name, upper, lower) => {
    const out = splitVoiceParts(makeScore(duo('P1', name)));
    expect(names(out)).toEqual([upper, lower]);
    expect(out.parts[0].notes.every((n) => n.midi === C5)).toBe(true);
  });

  it('the upper half (by pitch) takes the first name even when it is voice 2', () => {
    const p = part('P1', 'S. A.', [...run(A4, '1', 4), ...run(C5, '2', 4)]);
    const out = splitVoiceParts(makeScore(p));
    expect(out.parts.map((q) => [q.name, q.id])).toEqual([
      ['Soprano', 'P1~2'],
      ['Alto', 'P1~1'],
    ]);
  });

  it('a 2-part SATB score with paired names gives Soprano, Alto, Tenor, Bass', () => {
    const out = splitVoiceParts(makeScore(duo('P1', 'S. A.'), duo('P2', 'T. B.', E3, C3)));
    expect(names(out)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it.each(['S', 'Soprano', 'Soprano Alto Tenor', 'S. X.', 'Sopr. Alto', 'Choir'])(
    '%j is not paired: fallback names',
    (name) => {
      expect(names(splitVoiceParts(makeScore(duo('P1', name))))).toEqual([
        `${name} (upper)`,
        `${name} (lower)`,
      ]);
    },
  );
});

describe('VC-019 AC "Fallback names"', () => {
  it('"Choir" gives "Choir (upper)", "Choir (lower)"', () => {
    expect(names(splitVoiceParts(makeScore(duo('P1', 'Choir'))))).toEqual([
      'Choir (upper)',
      'Choir (lower)',
    ]);
  });

  it('one part named "Voice" gives "Part 1 (upper)", "Part 1 (lower)"', () => {
    expect(names(splitVoiceParts(makeScore(duo('P1', 'Voice'))))).toEqual([
      'Part 1 (upper)',
      'Part 1 (lower)',
    ]);
  });

  it('n is the 1-based place of the original part in the score', () => {
    const out = splitVoiceParts(
      makeScore(solo('P1', 'Solo'), solo('P2', 'Organ', C3), duo('P3', 'Voice')),
    );
    expect(names(out)).toEqual(['Solo', 'Organ', 'Part 3 (upper)', 'Part 3 (lower)']);
  });
});

describe('VC-019 AC: parts that do not split keep their names', () => {
  it('a single-voice "Voice" part is not renamed', () => {
    const v = solo('P2', 'Voice', C3);
    const out = splitVoiceParts(makeScore(duo('P1', 'Choir'), v));
    expect(out.parts[2]).toBe(v);
    expect(out.parts[2].name).toBe('Voice');
  });

  it('non-splitting parts with paired names keep them', () => {
    const sa = part('P2', 'S. A.', [...run(C5, '1', 9), ...run(A4, '2', 1)]);
    const out = splitVoiceParts(makeScore(duo('P1', 'Choir'), sa));
    expect(out.parts[2].name).toBe('S. A.');
  });
});

describe('VC-019 AC: the SATB fixture, parsed and split', () => {
  const written = parseMusicXml(satbXml);
  const out = splitVoiceParts(written);

  it('gives Soprano, Alto, Tenor, Bass with ids P1~1, P1~2, P2~1, P2~2', () => {
    expect(out.parts.map((p) => [p.name, p.id])).toEqual([
      ['Soprano', 'P1~1'],
      ['Alto', 'P1~2'],
      ['Tenor', 'P2~1'],
      ['Bass', 'P2~2'],
    ]);
  });

  it('each part is its own line: C5, A4 (one note fewer), E3, C3', () => {
    const pitches = out.parts.map((p) => [...new Set(p.notes.map((n) => n.midi))]);
    expect(pitches).toEqual([[C5], [A4], [E3], [C3]]);
    expect(out.parts.map((p) => p.notes.length)).toEqual([8, 7, 8, 8]);
  });

  it('the Alto keeps its rest as a gap (bar 1, beat 2) and ends at the end of bar 2', () => {
    const alto = out.parts[1];
    expect(alto.notes.map((n) => n.startQuarter)).toEqual([0, 2, 3, 4, 5, 6, 7]);
    expect(playbackEndQuarter(alto)).toBe(8);
  });

  it('lyrics stay on voice 1 only (Soprano and Tenor), as Audiveris writes them', () => {
    expect(out.parts[0].notes.every((n) => n.lyrics.length === 1)).toBe(true);
    expect(out.parts[2].notes.every((n) => n.lyrics.length === 1)).toBe(true);
    expect(out.parts[1].notes.every((n) => n.lyrics.length === 0)).toBe(true);
    expect(out.parts[3].notes.every((n) => n.lyrics.length === 0)).toBe(true);
  });

  it('matches the fixture description: 2 "Voice" parts, 240 BPM, 2 bars of 4/4', () => {
    expect(written.parts.map((p) => p.name)).toEqual(['Voice', 'Voice']);
    expect(written.tempos.map((t) => t.bpm)).toEqual([240]);
    expect(written.measures).toHaveLength(2);
    expect(written.measures[0].timeSignature).toEqual({ beats: 4, beatType: 4 });
    expect(out.measures).toBe(written.measures);
    expect(out.tempos).toBe(written.tempos);
  });
});
