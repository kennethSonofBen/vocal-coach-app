// VC-046: the lane editor's pure rules. The trace from drawn notes to the file on every fixture,
// the semitone spelling table, worked examples A-I on the real fixtures, and the move property.
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import breathsXml from '../../e2e/fixtures/breaths.musicxml?raw';
import fourA4Xml from '../../e2e/fixtures/four-a4.musicxml?raw';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import repeatA4Xml from '../../e2e/fixtures/repeat-a4.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import {
  checkTrace,
  editedNotes,
  laneNoteName,
  laneOrder,
  moveSemitone,
  noteInfo,
  spellSemitone,
  type Direction,
} from './laneEdit.ts';
import { readMusicXmlFile, writeMusicXmlFile } from './musicXmlFile.ts';
import { parseMusicXmlDocument, pitchToMidi } from './parseMusicXml.ts';
import {
  applyPitchEdits,
  changedCount,
  pitchName,
  readPitchParts,
  resolvePitches,
  samePitch,
  type PitchEdits,
  type PitchPart,
  type PitchValue,
  type Step,
} from './pitchEdit.ts';
import { shareLyrics } from './shareLyrics.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Note, Score } from './types.ts';
import { unrollScore } from './unroll.ts';

// The app's tsconfig has no Node types; Vitest runs in Node (from the project root), so load
// node:fs untyped.
const NODE_FS = 'node:fs';
const readBytes = async (path: string) => {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string) => Uint8Array;
  };
  return new Uint8Array(fs.readFileSync(path));
};
const HARK = 'e2e/fixtures/hark-herald-scan.mxl';
const TWO_PARTS_MXL = 'e2e/fixtures/two-parts.mxl';

const twoParts = () => strToU8(twoPartsXml);

const FIXTURES: [string, () => Uint8Array | Promise<Uint8Array>][] = [
  ['two-parts', twoParts],
  ['hymn-shared-lyrics', () => strToU8(hymnXml)],
  ['breaths', () => strToU8(breathsXml)],
  ['four-a4', () => strToU8(fourA4Xml)],
  ['repeat-a4', () => strToU8(repeatA4Xml)],
  ['satb-two-staves', () => strToU8(satbXml)],
  ['two-voices', () => strToU8(twoVoicesXml)],
  ['hark-herald-scan', () => readBytes(HARK)],
  ['two-parts.mxl', () => readBytes(TWO_PARTS_MXL)],
];

const partsOf = (bytes: Uint8Array) => readPitchParts(readMusicXmlFile(bytes).doc);
const scoreOf = (bytes: Uint8Array) => parseMusicXmlDocument(readMusicXmlFile(bytes).doc);
/** The score as the app shows it: split, lyrics shared, repeats unrolled. */
const performed = (bytes: Uint8Array) => unrollScore(splitVoiceParts(shareLyrics(scoreOf(bytes))));
/** Every part's drawn (sounding) notes in lane order. */
const drawnOf = (score: Score) => score.parts.map((p) => laneOrder(p.notes));

const p = (step: Step, octave: number, alter = 0): PitchValue => ({ step, alter, octave });

/** A listed note by part, printed bar, voice, note k and chord position m. */
function find(part: PitchPart, bar: string, k: number, m = 1, voice = '1') {
  const note = part.notes.find(
    (n) => part.bars[n.measureIndex].number === bar && n.voice === voice && n.k === k && n.m === m,
  );
  if (!note) throw new Error(`no note ${bar}/${voice}/${k}/${m}`);
  return note;
}

/** Applies the edits to the bytes and returns the written file's document and parsed score. */
function write(bytes: Uint8Array, edits: PitchEdits) {
  const source = readMusicXmlFile(bytes);
  applyPitchEdits(source.doc, edits);
  const out = writeMusicXmlFile(source, source.doc);
  const doc = readMusicXmlFile(out).doc;
  return { doc, score: parseMusicXmlDocument(doc), parts: readPitchParts(doc) };
}

/** "step=F alter=1 octave=4 accidental=sharp" for a note element. */
function written(note: Element): string {
  const text = (name: string) => note.getElementsByTagName(name)[0]?.textContent;
  return [
    `step=${text('step')}`,
    text('alter') !== undefined ? `alter=${text('alter')}` : '',
    `octave=${text('octave')}`,
    text('accidental') !== undefined ? `accidental=${text('accidental')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** [start, midi before, midi after] of each parsed note of a part whose MIDI changed. */
function changes(before: Score, after: Score, partIndex: number) {
  const a = before.parts[partIndex].notes;
  const b = after.parts[partIndex].notes;
  expect(b).toHaveLength(a.length);
  return a.flatMap((n, i) => (n.midi === b[i].midi ? [] : [[n.startQuarter, n.midi, b[i].midi]]));
}

const move = (part: PitchPart, edits: PitchEdits, index: number, dir: Direction) =>
  moveSemitone(part, edits, index, dir);

describe('the trace (fileRef)', () => {
  it.each(FIXTURES)(
    '%s: parsed refs are the listed notes that are not tie stops',
    async (_, get) => {
      const bytes = await get();
      const parts = partsOf(bytes);
      const score = scoreOf(bytes);
      expect(score.parts).toHaveLength(parts.length);
      score.parts.forEach((part, i) => {
        expect(part.notes.every((n) => n.fileRef?.partIndex === i)).toBe(true);
        const refs = part.notes.map((n) => n.fileRef!.noteIndex).sort((a, b) => a - b);
        const listed = parts[i].notes.filter((n) => n.tieFrom === undefined).map((n) => n.index);
        expect(refs).toEqual(listed);
      });
    },
  );

  it.each(FIXTURES)('%s: every performed note traces to its written pitch', async (_, get) => {
    const bytes = await get();
    const parts = partsOf(bytes);
    for (const part of performed(bytes).parts) {
      for (const note of part.notes) {
        const ref = note.fileRef!;
        expect(ref).toBeDefined();
        const listed = parts[ref.partIndex].notes[ref.noteIndex];
        expect(listed.tieFrom).toBeUndefined();
        const { step, octave, alter } = listed.original;
        expect(pitchToMidi(step, octave, alter) + parts[ref.partIndex].transpose).toBe(note.midi);
      }
      expect(checkTrace(part.notes, parts)).toBe(true);
    }
  });

  it('drawn note counts match the prototype', async () => {
    const count = async (bytes: Uint8Array | Promise<Uint8Array>) =>
      drawnOf(performed(await bytes)).reduce((sum, notes) => sum + notes.length, 0);
    const hark = performed(await readBytes(HARK));
    expect(new Set(hark.parts.map((part) => part.notes[0].fileRef!.partIndex)).size).toBe(2);
    expect(hark.parts).toHaveLength(4);
    expect(await count(readBytes(HARK))).toBe(289);
    expect(await count(strToU8(hymnXml))).toBe(48);
    expect(await count(strToU8(satbXml))).toBe(31);
    expect(await count(twoParts())).toBe(11);
    expect(await count(strToU8(twoVoicesXml))).toBe(8);
    expect(await count(strToU8(repeatA4Xml))).toBe(16);
    expect(await count(strToU8(breathsXml))).toBe(20);
    expect(await count(strToU8(fourA4Xml))).toBe(4);
  });

  it('checkTrace fails for notes of another score', () => {
    const parts = partsOf(strToU8(hymnXml));
    expect(checkTrace(scoreOf(twoParts()).parts[0].notes, parts)).toBe(false);
    expect(checkTrace([{ midi: 60 }], parts)).toBe(false);
  });
});

describe('spellSemitone', () => {
  it.each([
    [0, p('E', 4), 1, p('F', 4)],
    [0, p('F', 4), -1, p('E', 4)],
    [0, p('C', 4), 1, p('C', 4, 1)],
    [0, p('D', 4), -1, p('D', 4, -1)],
    [0, p('B', 4), 1, p('C', 5)],
    [1, p('F', 4), 1, p('F', 4, 1)],
    [1, p('F', 4, 1), -1, p('F', 4)],
    [-1, p('B', 4, -1), 1, p('B', 4)],
    [-1, p('A', 4), 1, p('B', 4, -1)],
    [-1, p('G', 4), -1, p('G', 4, -1)],
    [-1, p('E', 4), -1, p('E', 4, -1)],
  ] as const)('fifths %i: %o by %i → %o', (fifths, current, dir, expected) => {
    expect(spellSemitone({ fifths }, current, dir)).toEqual(expected);
  });

  it('C0 down and B8 up do not move', () => {
    expect(spellSemitone({ fifths: 0 }, p('C', 0), -1)).toBeUndefined();
    expect(spellSemitone({ fifths: 0 }, p('B', 8), 1)).toBeUndefined();
  });
});

describe('laneNoteName', () => {
  it('shifts whole-octave transpositions, marks others as written', () => {
    expect(laneNoteName(p('G', 4, 1), -12)).toBe('G♯3');
    expect(laneNoteName(p('G', 4), 0)).toBe('G4');
    expect(laneNoteName(p('B', 4, -1), -2)).toBe('B♭4 written');
  });
});

describe('moves on the fixtures', () => {
  it('A: two-parts Soprano bar 2 note 2 F♯4, Down', () => {
    const parts = partsOf(twoParts());
    const note = find(parts[0], '2', 2);
    expect(pitchName(note.original)).toBe('F♯4');
    const edits = move(parts[0], new Map(), note.index, -1);
    expect(changedCount(parts, edits)).toBe(1);
    expect(noteInfo(parts[0], edits, note.index)).toBe('Bar 2: F4, was F♯4');
    const out = write(twoParts(), edits);
    expect(written(out.parts[0].notes[note.index].element)).toBe('step=F octave=4');
    expect(changes(scoreOf(twoParts()), out.score, 0)).toEqual([[7, 66, 65]]);
  });

  it('B: the same note, Up', () => {
    const parts = partsOf(twoParts());
    const note = find(parts[0], '2', 2);
    const edits = move(parts[0], new Map(), note.index, 1);
    const out = write(twoParts(), edits);
    expect(written(out.parts[0].notes[note.index].element)).toBe('step=G octave=4');
    expect(changes(scoreOf(twoParts()), out.score, 0)).toEqual([[7, 66, 67]]);
    // Down from G4 spells G♭4, which only respells the original F♯4: no edits are left.
    expect(move(parts[0], edits, note.index, -1).size).toBe(0);
  });

  it('C: bar 1 note 1 C5, Up (the chord C5 is pinned)', () => {
    const parts = partsOf(twoParts());
    const note = find(parts[0], '1', 1);
    const chord = find(parts[0], '1', 2, 2);
    const edits = move(parts[0], new Map(), note.index, 1);
    expect(edits.size).toBe(2);
    expect(changedCount(parts, edits)).toBe(1);
    const out = write(twoParts(), edits);
    expect(written(out.parts[0].notes[note.index].element)).toBe(
      'step=C alter=1 octave=5 accidental=sharp',
    );
    expect(written(out.parts[0].notes[chord.index].element)).toBe(
      'step=C octave=5 accidental=natural',
    );
    expect(changes(scoreOf(twoParts()), out.score, 0)).toEqual([[1, 72, 73]]);
  });

  it('D: bar 1 note 3 G5 (tie start), Up then Down', () => {
    const parts = partsOf(twoParts());
    const note = find(parts[0], '1', 3);
    const edits = move(parts[0], new Map(), note.index, 1);
    const drawn = editedNotes(performed(twoParts()).parts[0].notes, parts, edits);
    const bar = drawn.filter((n) => n.fileRef?.noteIndex === note.index);
    expect(bar.map((n) => [n.startQuarter, n.durationQuarter, n.midi])).toEqual([[4, 3, 80]]);
    const out = write(twoParts(), edits);
    expect(written(out.parts[0].notes[note.index].element)).toBe(
      'step=G alter=1 octave=5 accidental=sharp',
    );
    expect(written(out.parts[0].notes[find(parts[0], '2', 1).index].element)).toMatch(
      /^step=G alter=1 octave=5/,
    );
    const back = move(parts[0], edits, note.index, -1);
    expect(back.size).toBe(0);
    expect(changedCount(parts, back)).toBe(0);
  });

  it('E: Tenor bar 0 note 1 G4 (transpose -12), Up', () => {
    const parts = partsOf(twoParts());
    const note = find(parts[1], '0', 1);
    const edits = move(parts[1], new Map(), note.index, 1);
    expect(pitchName(resolvePitches(parts[1], edits)[note.index].pitch)).toBe('G♯4');
    expect(noteInfo(parts[1], edits, note.index)).toBe('Bar 0: G♯3, was G3');
    const tenor = performed(twoParts()).parts[1].notes;
    const drawn = editedNotes(tenor, parts, edits);
    const i = tenor.findIndex((n) => n.fileRef?.noteIndex === note.index);
    expect([tenor[i].midi, drawn[i].midi]).toEqual([55, 56]);
  });

  it('F: Hark P1 bar 14 note 1 G4, Up (note 3 pinned), then Down', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const note = find(parts[0], '14', 1);
    const third = find(parts[0], '14', 3);
    expect([pitchName(note.original), pitchName(third.original)]).toEqual(['G4', 'G4']);
    const edits = move(parts[0], new Map(), note.index, 1);
    expect(changedCount(parts, edits)).toBe(1);
    const out = write(bytes, edits);
    expect(written(out.parts[0].notes[note.index].element)).toBe(
      'step=G alter=1 octave=4 accidental=sharp',
    );
    expect(written(out.parts[0].notes[third.index].element)).toBe(
      'step=G octave=4 accidental=natural',
    );
    expect(changes(scoreOf(bytes), out.score, 0)).toEqual([[52, 67, 68]]);
    expect(move(parts[0], edits, note.index, -1).size).toBe(0);
  });

  it('G: Hark P1 bar 15 note 1 chord 2 G4, Up and Down', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const note = find(parts[0], '15', 1, 2);
    expect(pitchName(note.original)).toBe('G4');
    const up = write(bytes, move(parts[0], new Map(), note.index, 1));
    expect(changes(scoreOf(bytes), up.score, 0)).toEqual([[56, 67, 68]]);
    const down = write(bytes, move(parts[0], new Map(), note.index, -1));
    expect(written(down.parts[0].notes[note.index].element)).toBe(
      'step=G alter=-1 octave=4 accidental=flat',
    );
    expect(changes(scoreOf(bytes), down.score, 0)).toEqual([[56, 67, 66]]);
  });

  it('H: Hark P1 bar 15 note 2 A4 and bar 4 note 2 E4, Down', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const a = find(parts[0], '15', 2);
    expect(pitchName(a.original)).toBe('A4');
    const outA = write(bytes, move(parts[0], new Map(), a.index, -1));
    expect(written(outA.parts[0].notes[a.index].element)).toBe(
      'step=A alter=-1 octave=4 accidental=flat',
    );
    expect(changes(scoreOf(bytes), outA.score, 0)).toEqual([[57, 69, 68]]);
    const e = find(parts[0], '4', 2);
    expect(pitchName(e.original)).toBe('E4');
    const outE = write(bytes, move(parts[0], new Map(), e.index, -1));
    expect(written(outE.parts[0].notes[e.index].element)).toBe(
      'step=E alter=-1 octave=4 accidental=flat',
    );
    expect(changes(scoreOf(bytes), outE.score, 0)).toEqual([[13, 64, 63]]);
  });

  it('I: Hark P2 bar 19 voice 1 note 1 chord 2 C4, Down (voice 2 B♭3 pinned)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const note = find(parts[1], '19', 1, 2, '1');
    const other = find(parts[1], '19', 1, 1, '2');
    expect([pitchName(note.original), pitchName(other.original)]).toEqual(['C4', 'B♭3']);
    expect(other.hasAccidental).toBe(false);
    const edits = move(parts[1], new Map(), note.index, -1);
    expect(changedCount(parts, edits)).toBe(1);
    const out = write(bytes, edits);
    expect(written(out.parts[1].notes[note.index].element)).toBe(
      'step=B octave=3 accidental=natural',
    );
    expect(written(out.parts[1].notes[other.index].element)).toBe(
      'step=B alter=-1 octave=3 accidental=flat',
    );
    expect(changes(scoreOf(bytes), out.score, 1)).toEqual([[72, 60, 59]]);
  });
});

describe('the move property', () => {
  it.each(FIXTURES)(
    '%s: one move changes one written note, the opposite move undoes it',
    async (_, get) => {
      const bytes = await get();
      const parts = partsOf(bytes);
      const score = performed(bytes);
      for (const part of score.parts) {
        const drawn = laneOrder(part.notes);
        for (const selected of drawn.slice(0, 20)) {
          const ref = selected.fileRef!;
          const pitchPart = parts[ref.partIndex];
          const before = resolvePitches(pitchPart, new Map());
          for (const dir of [1, -1] as const) {
            const edits = moveSemitone(pitchPart, new Map(), ref.noteIndex, dir);
            if (edits.size === 0) continue;
            const after = resolvePitches(pitchPart, edits);
            pitchPart.notes.forEach((n) => {
              if (n.index === ref.noteIndex || n.tieFrom === ref.noteIndex) return;
              expect(samePitch(after[n.index].pitch, before[n.index].pitch)).toBe(true);
            });
            const moved = editedNotes(drawn, parts, edits);
            const differs = drawn.filter((n, i) => moved[i].midi !== n.midi);
            expect(differs.length).toBeGreaterThan(0);
            for (const n of differs) {
              expect(n.fileRef).toEqual(ref);
              expect(moved[drawn.indexOf(n)].midi - n.midi).toBe(dir);
            }
            // Every drawn note of this written note moved (every pass of a repeated bar).
            const passes = drawn.filter(
              (n) =>
                n.fileRef?.partIndex === ref.partIndex && n.fileRef.noteIndex === ref.noteIndex,
            );
            expect(differs).toEqual(passes);
            expect(moveSemitone(pitchPart, edits, ref.noteIndex, dir === 1 ? -1 : 1).size).toBe(0);
          }
        }
      }
    },
  );
});

describe('editedNotes', () => {
  it('returns the same array without edits', () => {
    const notes: Note[] = scoreOf(twoParts()).parts[0].notes;
    expect(editedNotes(notes, partsOf(twoParts()), new Map())).toBe(notes);
  });
});
