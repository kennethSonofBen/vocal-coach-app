// VC-032 acceptance tests: hymn staves written as chords split into SATB (docs/specs/VC-032.md).
// Expected values are written out by hand from the spec's rules and worked examples.
import { describe, expect, it } from 'vitest';
import fourA4Xml from '../../e2e/fixtures/four-a4.musicxml?raw';
import repeatA4Xml from '../../e2e/fixtures/repeat-a4.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import { midiToNoteName } from '../audio/notes.ts';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { loadScoreFile } from './loadScoreFile.ts';
import { parseMusicXml } from './parseMusicXml.ts';
import { partLabel } from './partLabel.ts';
import { shareLyrics } from './shareLyrics.ts';
import {
  hymnHalves,
  isHymnStaff,
  MIN_CHORD_SHARE,
  MIN_OTHER_VOICE_SHARE,
  splitVoiceParts,
  staffHalves,
} from './splitVoices.ts';
import type { Lyric, Note, Part, Score } from './types.ts';
import { partVoices, selectNotes } from './voices.ts';

const C5 = 72;
const A4 = 69;
const G4 = 67;
const F4 = 65;
const D6 = 86;

const note = (
  midi: number,
  voice: string,
  startQuarter: number,
  extra: Partial<Note> = {},
): Note => ({
  midi,
  startQuarter,
  durationQuarter: 1,
  measureIndex: Math.floor(startQuarter / 4),
  voice,
  staff: 1,
  chord: false,
  lyrics: [],
  ...extra,
});

const up = { stem: 'up' } as const;
const down = { stem: 'down' } as const;
const word = (text: string, verse = '1'): Lyric => ({ verse, text, syllabic: 'single' });

/** A voice-1 chord at `start`, listed top-down (or bottom-up), stems up. */
const chord = (start: number, high = C5, low = A4, bottomUp = false): Note[] => {
  const [first, second] = bottomUp ? [low, high] : [high, low];
  return [note(first, '1', start, up), note(second, '1', start, { ...up, chord: true })];
};

/**
 * A hymn staff: voice-1 chords at 0..5, and at 8 and 9 a voice-1 C5 over a voice-2 A4 (stem down).
 * 6 of 8 primary onsets are chords and 2 of 16 notes are secondary.
 */
const base = (): Note[] => [
  ...[0, 1, 2, 3, 4, 5].flatMap((t) => chord(t)),
  note(C5, '1', 8, up),
  note(A4, '2', 8, down),
  note(C5, '1', 9, up),
  note(A4, '2', 9, down),
];

const part = (notes: Note[], id = 'P1', name = 'Voice'): Part => ({ id, name, notes });

const makeScore = (...parts: Part[]): Score => ({
  title: 'T',
  parts,
  measures: [0, 1, 2].map((i) => ({
    index: i,
    number: String(i + 1),
    startQuarter: i * 4,
    durationQuarter: 4,
  })),
  tempos: [{ startQuarter: 0, bpm: 120 }],
});

/** "midi@start" (plus "+duration" when not 1) of a half's notes from `from` on. */
const line = (notes: Note[], from = 0) =>
  notes
    .filter((n) => n.startQuarter >= from)
    .map(
      (n) => `${n.midi}@${n.startQuarter}${n.durationQuarter === 1 ? '' : `+${n.durationQuarter}`}`,
    )
    .join(' ');

const halvesOf = (notes: Note[]) => {
  const halves = hymnHalves(part(notes));
  if (!halves) throw new Error('not a hymn staff');
  return halves;
};

// ---------------------------------------------------------------------------

describe('VC-032 AC parser: Note.stem', () => {
  const xml = `<score-partwise><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${[
    '<stem>up</stem>',
    '<stem>down</stem>',
    '<stem>none</stem>',
    '',
  ]
    .map(
      (stem, i) =>
        `<note><pitch><step>C</step><octave>${4 + i}</octave></pitch><duration>1</duration>${stem}</note>`,
    )
    .join('')}</measure></part></score-partwise>`;

  it('reads up and down, and leaves the key out for none and a missing stem', () => {
    const notes = [...parseMusicXml(xml).parts[0].notes].sort((a, b) => a.midi - b.midi);
    expect(notes.map((n) => n.stem)).toEqual(['up', 'down', undefined, undefined]);
    expect('stem' in notes[2]).toBe(false);
    expect('stem' in notes[3]).toBe(false);
  });
});

describe('VC-032 AC isHymnStaff', () => {
  it('MIN_CHORD_SHARE is 0.5 and MIN_OTHER_VOICE_SHARE is 0.05', () => {
    expect(MIN_CHORD_SHARE).toBe(0.5);
    expect(MIN_OTHER_VOICE_SHARE).toBe(0.05);
  });

  it('a staff of chords and a second voice is a hymn staff', () => {
    expect(isHymnStaff(part(base()))).toBe(true);
  });

  it('exactly half the onsets as chords is enough', () => {
    // 4 chords and 4 singles (each over a voice-2 note): 4/8.
    const notes = [
      ...[0, 1, 2, 3].flatMap((t) => chord(t)),
      ...[4, 5, 6, 7].flatMap((t) => [note(C5, '1', t), note(A4, '2', t, down)]),
    ];
    expect(isHymnStaff(part(notes))).toBe(true);
  });

  it('chords on 40% of onsets: false', () => {
    const notes = [
      ...[0, 1, 2, 3].flatMap((t) => chord(t)),
      ...[4, 5, 6, 7, 8, 9].flatMap((t) => [note(C5, '1', t), note(A4, '2', t, down)]),
    ];
    expect(isHymnStaff(part(notes))).toBe(false);
  });

  it('a one-voice part with chords: false (the Soprano of two-parts)', () => {
    const soprano = parseMusicXml(twoPartsXml).parts[0];
    expect(soprano.notes.some((n) => n.chord)).toBe(true);
    expect(isHymnStaff(soprano)).toBe(false);
    expect(isHymnStaff(part([0, 1, 2].flatMap((t) => chord(t))))).toBe(false);
  });

  it('a three-note chord: false', () => {
    expect(isHymnStaff(part([...base(), note(F4, '1', 0, { chord: true })]))).toBe(false);
  });

  it('2 secondary notes out of 60 (3.3%): false', () => {
    const notes = [
      ...Array.from({ length: 29 }, (_, t) => chord(t)).flat(),
      note(A4, '2', 29, down),
      note(A4, '2', 30, down),
    ];
    expect(notes).toHaveLength(60);
    expect(isHymnStaff(part(notes))).toBe(false);
  });

  it('voices on staves 1 and 2: false', () => {
    const notes = base().map((n) => (n.voice === '2' ? { ...n, staff: 2 } : n));
    expect(isHymnStaff(part(notes))).toBe(false);
  });

  it('ignores zero-length notes', () => {
    // A zero-length voice-2 note on staff 2 does not count.
    expect(isHymnStaff(part([...base(), note(A4, '3', 0, { staff: 2, durationQuarter: 0 })]))).toBe(
      true,
    );
  });

  it.each([
    ['satb-two-staves', satbXml],
    ['two-voices', twoVoicesXml],
    ['four-a4', fourA4Xml],
    ['repeat-a4', repeatA4Xml],
    ['two-parts', twoPartsXml],
  ])('%s: false for every part', (_, xml) => {
    expect(
      parseMusicXml(xml)
        .parts.map(isHymnStaff)
        .every((h) => !h),
    ).toBe(true);
  });
});

describe('VC-032 AC hymnHalves', () => {
  it('is undefined unless the part is a hymn staff', () => {
    expect(hymnHalves(part([0, 1].flatMap((t) => chord(t))))).toBeUndefined();
  });

  it('a chord listed top-down and one listed bottom-up give the same halves', () => {
    const topDown = halvesOf([...chord(6, C5, A4), ...base()]);
    const bottomUp = halvesOf([...chord(6, C5, A4, true), ...base()]);
    expect(bottomUp).toEqual(topDown);
    expect(line(topDown[0], 6)).toBe('72@6 72@8 72@9');
    expect(line(topDown[1], 6)).toBe('69@6 69@8 69@9');
  });

  it('chords: the higher note goes up, the lower down; base staff halves', () => {
    const [upper, lower] = halvesOf(base());
    expect(line(upper)).toBe('72@0 72@1 72@2 72@3 72@4 72@5 72@8 72@9');
    expect(line(lower)).toBe('69@0 69@1 69@2 69@3 69@4 69@5 69@8 69@9');
  });

  it('a single note with voice 2 sounding at its onset goes to the upper half only', () => {
    const [upper, lower] = halvesOf([...base(), note(C5, '1', 6), note(F4, '2', 6, down)]);
    expect(line(upper, 6)).toBe('72@6 72@8 72@9');
    expect(line(lower, 6)).toBe('65@6 69@8 69@9');
  });

  it('a single note with voice 2 held from earlier goes to the upper half only', () => {
    const notes = [...base(), note(F4, '2', 6, { ...down, durationQuarter: 2 }), note(C5, '1', 7)];
    const [upper, lower] = halvesOf(notes);
    expect(line(upper, 6)).toBe('72@7 72@8 72@9');
    expect(line(lower, 6)).toBe('65@6+2 69@8 69@9');
  });

  it('a single note with an upper voice-3 note sounding goes to the lower half only', () => {
    const [upper, lower] = halvesOf([...base(), note(D6, '3', 6, up), note(F4, '1', 6)]);
    expect(line(upper, 6)).toBe('86@6 72@8 72@9');
    expect(line(lower, 6)).toBe('65@6 69@8 69@9');
  });

  it('a single note with nothing sounding goes to both halves, lyrics on both', () => {
    const [upper, lower] = halvesOf([...base(), note(F4, '1', 6, { lyrics: [word('Glo')] })]);
    expect(line(upper, 6)).toBe('65@6 72@8 72@9');
    expect(line(lower, 6)).toBe('65@6 69@8 69@9');
    expect(upper[6].lyrics).toEqual([word('Glo')]);
    expect(lower[6].lyrics).toEqual([word('Glo')]);
    expect(upper[6]).not.toBe(lower[6]);
  });

  it('a tied chord note holds the upper half, so the next single note goes to the lower half', () => {
    const notes = [
      ...base(),
      note(C5, '1', 6, { ...up, durationQuarter: 2 }),
      note(A4, '1', 6, { ...up, chord: true }),
      note(G4, '1', 7, up),
    ];
    const [upper, lower] = halvesOf(notes);
    expect(line(upper, 6)).toBe('72@6+2 72@8 72@9');
    expect(line(lower, 6)).toBe('69@6 67@7 69@8 69@9');
  });

  it('a secondary voice without stems goes by mean pitch', () => {
    const noStem = (n: Note): Note => {
      const copy = { ...n };
      delete copy.stem;
      return copy;
    };
    const below = base().map((n) => (n.voice === '2' ? noStem(n) : n));
    expect(line(halvesOf(below)[1], 8)).toBe('69@8 69@9');
    const above = base().map((n) => (n.voice === '2' ? { ...noStem(n), midi: D6 } : n));
    const [upper, lower] = halvesOf(above);
    // Above the primary voice: voice 2 joins the upper half...
    expect(line(upper, 8)).toBe('86@8 86@9');
    // ...so the single C5s go to the lower half, as only the upper half is sounding.
    expect(line(lower, 8)).toBe('72@8 72@9');
  });

  it('same-onset duplicates: the primary note wins, else the earlier one in score order', () => {
    const notes = [
      ...base(),
      note(G4, '2', 0, down), // shares onset 0 with the chord's A4
      note(G4, '2', 6, down),
      note(F4, '3', 6, down),
    ];
    const [upper, lower] = halvesOf(notes);
    expect(line(lower, 0)).toBe('69@0 69@1 69@2 69@3 69@4 69@5 67@6 69@8 69@9');
    expect(line(upper, 6)).toBe('72@8 72@9');
  });

  it('a note that starts while the previous one sounds shortens it', () => {
    const notes = [...base(), note(F4, '2', 6, { ...down, durationQuarter: 3 })];
    const [, lower] = halvesOf(notes);
    expect(line(lower, 6)).toBe('65@6+2 69@8 69@9');
  });

  it('chord lyrics: both notes get those of the first chord note (score order) that has any', () => {
    const bottomUp = [
      note(A4, '1', 6, { ...up, lyrics: [word('Hark!'), word('Christ', '2')] }),
      note(C5, '1', 6, { ...up, chord: true }),
    ];
    const both = [
      note(C5, '1', 7, { ...up, lyrics: [word('first')] }),
      note(A4, '1', 7, { ...up, chord: true, lyrics: [word('second')] }),
    ];
    const [upper, lower] = halvesOf([...base(), ...bottomUp, ...both]);
    const at = (h: Note[], t: number) => h.find((n) => n.startQuarter === t)?.lyrics;
    expect(at(upper, 6)).toEqual([word('Hark!'), word('Christ', '2')]);
    expect(at(lower, 6)).toEqual([word('Hark!'), word('Christ', '2')]);
    expect(at(upper, 7)).toEqual([word('first')]);
    expect(at(lower, 7)).toEqual([word('first')]);
  });

  it('secondary notes keep their own lyrics', () => {
    const notes = [
      ...base(),
      note(C5, '1', 6),
      note(F4, '2', 6, { ...down, lyrics: [word('sing')] }),
    ];
    const [upper, lower] = halvesOf(notes);
    expect(lower.find((n) => n.startQuarter === 6)?.lyrics).toEqual([word('sing')]);
    expect(upper.find((n) => n.startQuarter === 6)?.lyrics).toEqual([]);
  });

  it('output notes are new copies: chord false, voice 1 or 2, other fields from the source', () => {
    const source = note(C5, '1', 6, { ...up, staff: 3, durationQuarter: 0.5, measureIndex: 7 });
    const lowerSource = note(A4, '1', 6, { ...up, staff: 3, chord: true, measureIndex: 7 });
    const notes = [...base(), source, lowerSource].map((n) => ({ ...n, staff: 3 }));
    const [upper, lower] = halvesOf(notes);
    const u = upper.find((n) => n.startQuarter === 6);
    const l = lower.find((n) => n.startQuarter === 6);
    expect(u).toEqual({ ...source, voice: '1', chord: false });
    expect(l).toEqual({ ...lowerSource, voice: '2', chord: false });
    expect(upper.every((n) => n.voice === '1' && !n.chord)).toBe(true);
    expect(lower.every((n) => n.voice === '2' && !n.chord && n.stem !== undefined)).toBe(true);
  });

  it('never mutates the input', () => {
    const p = part([...base(), note(F4, '1', 6, { lyrics: [word('x')] })]);
    const before = structuredClone(p);
    const [upper, lower] = halvesOf(p.notes);
    expect(p).toEqual(before);
    for (const n of [...upper, ...lower]) expect(p.notes).not.toContain(n);
    for (const n of [...upper, ...lower]) {
      for (const src of p.notes) expect(n.lyrics).not.toBe(src.lyrics);
    }
  });
});

describe('VC-032 AC splitVoiceParts and staffHalves', () => {
  it('splits two generic hymn staves into Soprano, Alto, Tenor, Bass with ~upper/~lower ids', () => {
    const lowerStaff = base().map((n) => ({ ...n, midi: n.midi - 24 }));
    const out = splitVoiceParts(makeScore(part(base()), part(lowerStaff, 'P2')));
    expect(out.parts.map((p) => p.id)).toEqual(['P1~upper', 'P1~lower', 'P2~upper', 'P2~lower']);
    expect(out.parts.map((p) => p.name)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    for (const p of out.parts) expect(partVoices(p)).toHaveLength(1);
  });

  it('SATB naming when one staff splits by chords and the other by VC-019 voices', () => {
    const vc019 = part(
      [...[0, 1, 2, 3].map((t) => note(52, '1', t)), ...[0, 1, 2, 3].map((t) => note(48, '2', t))],
      'P2',
    );
    const out = splitVoiceParts(makeScore(part(base()), vc019));
    expect(out.parts.map((p) => p.id)).toEqual(['P1~upper', 'P1~lower', 'P2~1', 'P2~2']);
    expect(out.parts.map((p) => p.name)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
  });

  it('chord-split ids are made unique', () => {
    const solo = part([note(A4, '1', 0)], 'P1~upper', 'Descant');
    const out = splitVoiceParts(makeScore(part(base(), 'P1', 'Choir'), solo));
    expect(out.parts.map((p) => p.id)).toEqual(['P1~upper~2', 'P1~lower', 'P1~upper']);
    expect(out.parts.map((p) => p.name)).toEqual(['Choir (upper)', 'Choir (lower)', 'Descant']);
  });

  it('staffHalves: chord split, else VC-019 halves, else undefined', () => {
    expect(staffHalves(part(base()))).toEqual(hymnHalves(part(base())));
    const vc019 = part([
      ...[0, 1].map((t) => note(C5, '1', t)),
      ...[0, 1].map((t) => note(A4, '2', t)),
    ]);
    expect(staffHalves(vc019)).toEqual([selectNotes(vc019, '1'), selectNotes(vc019, '2')]);
    expect(staffHalves(part([note(A4, '1', 0)]))).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The real fixture

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const loadHark = async (): Promise<Score> => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  const bytes = fs.readFileSync('e2e/fixtures/hark-herald-scan.mxl');
  return loadScoreFile(new File([bytes as BlobPart], 'hark-herald-scan.mxl'));
};

const name = (midi: number) => midiToNoteName(midi);
const bar1 = (p: Part) =>
  p.notes
    .filter((n) => n.startQuarter < 4)
    .map((n) => `${name(n.midi)}@${n.startQuarter}`)
    .join(' ');
const verse1 = (p: Part, to = 4) =>
  p.notes
    .filter((n) => n.startQuarter < to)
    .flatMap((n) =>
      n.lyrics.filter((l) => l.verse === '1').map((l) => `${l.text}@${n.startQuarter}`),
    )
    .join(' ');

describe('VC-032 worked example: hark-herald-scan.mxl', () => {
  it('both staves are hymn staves', async () => {
    const s = await loadHark();
    expect(s.parts.map(isHymnStaff)).toEqual([true, true]);
  });

  it('loads as Soprano, Alto, Tenor, Bass, each a single line in one voice', async () => {
    const out = splitVoiceParts(await loadHark());
    expect(out.parts.map((p) => p.id)).toEqual(['P1~upper', 'P1~lower', 'P2~upper', 'P2~lower']);
    expect(out.parts.map(partLabel)).toEqual([
      'Soprano: 75 notes, C4–D5',
      'Alto: 72 notes, A3–A#4',
      'Tenor: 70 notes, E3–D4',
      'Bass: 72 notes, F2–C4',
    ]);
    for (const p of out.parts) {
      expect(p.notes.some((n) => n.chord)).toBe(false);
      expect(partVoices(p)).toHaveLength(1);
      p.notes.forEach((n, i) => {
        const next = p.notes[i + 1];
        if (!next) return;
        expect(next.startQuarter).toBeGreaterThan(n.startQuarter);
        expect(n.startQuarter + n.durationQuarter).toBeLessThanOrEqual(next.startQuarter);
      });
    }
  });

  it('bar 1 notes', async () => {
    const [s, a, t, b] = splitVoiceParts(await loadHark()).parts;
    expect(bar1(s)).toBe('C4@0 F4@1 F4@2 E4@3.5');
    expect(bar1(a)).toBe('C4@0 C4@1 C4@2 C4@3.5');
    expect(bar1(t)).toBe('A3@0 A3@1 A3@2 G3@3.5');
    expect(bar1(b)).toBe('F3@0 F3@1 F3@2 C3@3');
  });

  it('bar 1 lyrics, verse 1; Tenor and Bass have none', async () => {
    const [s, a, t, b] = splitVoiceParts(await loadHark()).parts;
    expect(verse1(a)).toBe('Hark!@0 The@1 her@2 ald@3.5');
    expect(verse1(s)).toBe('The@1 her@2 ald@3.5');
    expect(t.notes.every((n) => n.lyrics.length === 0)).toBe(true);
    expect(b.notes.every((n) => n.lyrics.length === 0)).toBe(true);
  });

  it('bar 19 at quarter 74: the voice-3 and voice-2 F4 duplicates are dropped', async () => {
    const written = await loadHark();
    const at74 = written.parts[0].notes.filter((n) => n.startQuarter === 74);
    expect(at74.map((n) => `${name(n.midi)}/${n.voice}`).sort()).toEqual([
      'C5/1',
      'F4/1',
      'F4/2',
      'F4/3',
    ]);
    const [s, a] = splitVoiceParts(written).parts;
    expect(s.notes.filter((n) => n.startQuarter === 74).map((n) => name(n.midi))).toEqual(['C5']);
    expect(a.notes.filter((n) => n.startQuarter === 74).map((n) => name(n.midi))).toEqual(['F4']);
  });
});

describe('VC-030 on chord staves (amended to use staffHalves)', () => {
  it('hark: Tenor and Bass borrow the words of the staff above', async () => {
    const [s, a, t, b] = splitVoiceParts(shareLyrics(await loadHark())).parts;
    expect(verse1(s)).toBe('The@1 her@2 ald@3.5');
    expect(verse1(a)).toBe('Hark!@0 The@1 her@2 ald@3.5');
    expect(verse1(t)).toBe('Hark!@0 The@1 her@2 ald@3.5');
    expect(verse1(b)).toBe('Hark!@0 The@1 her@2 ald@3');
  });

  it('a note given to both halves gets a borrowed verse once', () => {
    // Upper staff: a VC-019 two-voice staff with words. Lower staff: a hymn staff whose single
    // note at 6 goes to both halves; both halves borrow "w6" for it, joined with "w7" (VC-053:
    // the lower staff has no note at 7, so w7 joins the note sounding then).
    const words = (t: number) => [word(`w${t}`)];
    const top = part(
      [
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((t) => note(C5 + 12, '1', t, { lyrics: words(t) })),
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((t) => note(A4 + 12, '2', t)),
      ],
      'P1',
    );
    const lowerStaff = [...base(), note(F4, '1', 6)].map((n) => ({ ...n, midi: n.midi - 24 }));
    const shared = shareLyrics(makeScore(top, part(lowerStaff, 'P2')));
    const single = shared.parts[1].notes.find((n) => n.startQuarter === 6);
    expect(single?.lyrics).toEqual([word('w6 w7')]);
    const [, , tenor, bass] = splitVoiceParts(shared).parts;
    expect(verse1(tenor, 7)).toBe('w0@0 w1@1 w2@2 w3@3 w4@4 w5@5 w6 w7@6');
    expect(verse1(bass, 7)).toBe('w0@0 w1@1 w2@2 w3@3 w4@4 w5@5 w6 w7@6');
  });

  it('a chord whose own words are on its second note keeps them and borrows the next verse', () => {
    // Upper staff: a VC-019 staff with verses 1 and 2. Lower staff: a hymn staff whose chord at 0
    // is listed bottom-up with its own verse-1 "own" on the second (higher) note.
    const top = part(
      [
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((t) =>
          note(C5 + 12, '1', t, { lyrics: [word(`a${t}`), word(`b${t}`, '2')] }),
        ),
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((t) => note(A4 + 12, '2', t)),
      ],
      'P1',
    );
    const lowerStaff = [
      note(A4, '1', 0, up),
      note(C5, '1', 0, { ...up, chord: true, lyrics: [word('own')] }),
      ...base().filter((n) => n.startQuarter !== 0),
    ].map((n) => ({ ...n, midi: n.midi - 24 }));
    const [, , tenor, bass] = splitVoiceParts(
      shareLyrics(makeScore(top, part(lowerStaff, 'P2'))),
    ).parts;
    for (const half of [tenor, bass]) {
      expect(half.notes.find((n) => n.startQuarter === 0)?.lyrics).toEqual([
        word('own'),
        word('b0', '2'),
      ]);
    }
  });
});
