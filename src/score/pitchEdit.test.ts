// VC-043: the pitch editor's pure rules, as tables, plus worked examples A-L on the real
// fixtures (two-parts, the Hark scan, the shared-lyrics hymn) and no-edit round trips.
import { describe, expect, it } from 'vitest';
import breathsXml from '../../e2e/fixtures/breaths.musicxml?raw';
import fourA4Xml from '../../e2e/fixtures/four-a4.musicxml?raw';
import hymnXml from '../../e2e/fixtures/hymn-shared-lyrics.musicxml?raw';
import repeatA4Xml from '../../e2e/fixtures/repeat-a4.musicxml?raw';
import satbXml from '../../e2e/fixtures/satb-two-staves.musicxml?raw';
import twoVoicesXml from '../../e2e/fixtures/two-voices.musicxml?raw';
import twoPartsXml from './fixtures/two-parts.musicxml?raw';
import { strToU8 } from 'fflate';
import { readMusicXmlFile, writeMusicXmlFile } from './musicXmlFile.ts';
import { parseMusicXmlDocument } from './parseMusicXml.ts';
import {
  accidentalName,
  applyPitchEdits,
  changedCount,
  changedNotes,
  chooseEdit,
  editKey,
  keyAlter,
  nearestStep,
  pitchName,
  readPitchParts,
  resolvePitches,
  STEPS,
  transposeText,
  type PitchEdit,
  type PitchPart,
  type Step,
} from './pitchEdit.ts';
import type { Note, Score } from './types.ts';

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

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

/** A one-part score (id P1); `attrs` goes into the first measure's `<attributes>`. */
const scoreOf = (measures: string[], attrs = '<divisions>1</divisions>', ns = '') =>
  parse(`<score-partwise version="4.0"${ns ? ` xmlns="${ns}"` : ''}>
  <part-list><score-part id="P1"><part-name>Solo</part-name></score-part></part-list>
  <part id="P1">${measures
    .map(
      (m, i) =>
        `<measure number="${i + 1}">${i === 0 ? `<attributes>${attrs}</attributes>` : ''}${m}</measure>`,
    )
    .join('')}</part>
</score-partwise>`);

interface NoteOptions {
  voice?: string;
  staff?: number;
  duration?: number;
  chord?: boolean;
  grace?: boolean;
  cue?: boolean;
  acc?: string;
  tie?: 'start' | 'stop' | 'both';
  extra?: string;
}

/** A note: `pitch` is step, optional alter, octave ("C4", "F#4", "Bb4", "Bbb4", "F##4"). */
const n = (pitch: string, o: NoteOptions = {}) => {
  const [, step, sign, octave] = /^([A-G])(#{1,2}|b{1,2})?(\d)$/.exec(pitch)!;
  const alter = !sign ? 0 : sign[0] === '#' ? sign.length : -sign.length;
  const ties =
    o.tie === 'both'
      ? '<tie type="stop"/><tie type="start"/>'
      : o.tie
        ? `<tie type="${o.tie}"/>`
        : '';
  return `<note>${o.grace ? '<grace/>' : ''}${o.cue ? '<cue/>' : ''}${o.chord ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>${o.grace ? '' : `<duration>${o.duration ?? 1}</duration>`}${ties}<voice>${o.voice ?? '1'}</voice><type>quarter</type>${o.acc ? `<accidental>${o.acc}</accidental>` : ''}${o.staff ? `<staff>${o.staff}</staff>` : ''}${o.extra ?? ''}</note>`;
};
const rest = (duration = 1, voice = '1') =>
  `<note><rest/><duration>${duration}</duration><voice>${voice}</voice></note>`;
const backup = (d: number) => `<backup><duration>${d}</duration></backup>`;

const names = (part: PitchPart, bar = 0) => part.bars[bar].notes.map((i) => part.notes[i].name);
const pitchesOf = (part: PitchPart, bar = 0) =>
  part.bars[bar].notes.map((i) => pitchName(part.notes[i].original));

/** The listed note of a part with the given bar number and row name. */
function noteAt(part: PitchPart, bar: string, name: string) {
  const found = part.bars
    .find((b) => b.number === bar)!
    .notes.map((i) => part.notes[i])
    .find((note) => note.name === name);
  if (!found) throw new Error(`No ${name} in bar ${bar}`);
  return found;
}

/** Edits after a choice made like the dialog does: from the note's current resolved pitch. */
function choose(
  parts: PitchPart[],
  edits: Map<string, PitchEdit>,
  partIndex: number,
  bar: string,
  name: string,
  choice: { step: Step } | { octave: number } | { alter: number },
): Map<string, PitchEdit> {
  const part = parts[partIndex];
  const note = noteAt(part, bar, name);
  const current = resolvePitches(part, edits)[note.index].pitch;
  const next = new Map(edits);
  const edit = chooseEdit(note, current, choice);
  const key = editKey(partIndex, note.index);
  if (edit) next.set(key, edit);
  else next.delete(key);
  return next;
}

/** Resolved pitch names of a bar's rows. */
const resolvedRow = (part: PitchPart, edits: Map<string, PitchEdit>, bar: string) => {
  const resolved = resolvePitches(part, edits);
  return part.bars.find((b) => b.number === bar)!.notes.map((i) => pitchName(resolved[i].pitch));
};

/** `step=… alter=… octave=…` of a note element's `<pitch>`, plus its accidental if any. */
const written = (note: Element) => {
  const pitch = Array.from(note.children).find((c) => c.localName === 'pitch')!;
  const parts = Array.from(pitch.children).map((c) => `${c.localName}=${c.textContent}`);
  const acc = Array.from(note.children).find((c) => c.localName === 'accidental');
  return [...parts, ...(acc ? [`accidental=${acc.textContent}`] : [])].join(' ');
};

/** Applies the edits, writes the file and reads it back. */
function roundTrip(bytes: Uint8Array, edits: Map<string, PitchEdit>) {
  const source = readMusicXmlFile(bytes);
  applyPitchEdits(source.doc, edits);
  const out = writeMusicXmlFile(source, source.doc);
  return {
    doc: readMusicXmlFile(out).doc,
    score: parseMusicXmlDocument(readMusicXmlFile(out).doc),
  };
}

const sortNotes = (notes: Note[]) =>
  notes.map((note) => JSON.stringify(note)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The parsed score equals the original except for the listed MIDI changes, given per part as
 * [startQuarter, before, after] (plus the voice when two notes share start and pitch); each
 * change applies to one note. Notes are compared as sorted sets.
 */
function expectChanges(
  original: Score,
  after: Score,
  changes: Record<number, [number, number, number, string?][]>,
) {
  expect(after.measures).toEqual(original.measures);
  expect(after.tempos).toEqual(original.tempos);
  original.parts.forEach((part, p) => {
    const left = [...(changes[p] ?? [])];
    const expected = part.notes.map((note) => {
      const i = left.findIndex(
        ([start, before, , voice]) =>
          note.startQuarter === start && note.midi === before && (!voice || note.voice === voice),
      );
      if (i < 0) return note;
      const [change] = left.splice(i, 1);
      return { ...note, midi: change[2] };
    });
    expect(left).toEqual([]);
    expect(sortNotes(after.parts[p].notes)).toEqual(sortNotes(expected));
  });
}

const twoParts = () => strToU8(twoPartsXml);
const hymn = () => strToU8(hymnXml);
const partsOf = (bytes: Uint8Array) => readPitchParts(readMusicXmlFile(bytes).doc);
const scoreOfBytes = (bytes: Uint8Array) => parseMusicXmlDocument(readMusicXmlFile(bytes).doc);
const noteElement = (doc: Document, partIndex: number, bar: string, name: string) =>
  noteAt(readPitchParts(doc)[partIndex], bar, name).element;

describe('listed notes', () => {
  it('lists pitched notes and skips rests, grace, cue and unpitched notes', () => {
    const doc = scoreOf([
      n('C4') +
        rest() +
        n('D4', { grace: true }) +
        n('E4', { cue: true }) +
        '<note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>1</duration><voice>1</voice></note>' +
        n('G4'),
    ]);
    const [part] = readPitchParts(doc);
    expect(pitchesOf(part)).toEqual(['C4', 'G4']);
    expect(names(part)).toEqual(['Voice 1, note 1', 'Voice 1, note 2']);
  });

  it('names chord notes by k and m, counts tie stops in k, and numbers each voice', () => {
    const doc = scoreOf([
      n('C4', { tie: 'start' }) +
        n('C4', { tie: 'stop' }) +
        n('E4') +
        n('G4', { chord: true }) +
        n('C5', { chord: true }) +
        backup(4) +
        n('A3', { voice: '2', duration: 4 }),
    ]);
    const [part] = readPitchParts(doc);
    expect(names(part)).toEqual([
      'Voice 1, note 1',
      'Voice 1, note 2',
      'Voice 1, note 3',
      'Voice 1, note 3, chord 2',
      'Voice 1, note 3, chord 3',
      'Voice 2, note 1',
    ]);
    expect(part.notes.map((note) => note.label)).toEqual([
      'Note 1',
      'Note 2',
      'Note 3',
      'Note 3, chord 2',
      'Note 3, chord 3',
      'Note 1',
    ]);
    expect(part.voices).toEqual(['1', '2']);
  });

  it('gives duplicated part names " (k)" and reads the first transpose', async () => {
    const hark = partsOf(await readBytes(HARK));
    expect(hark.map((p) => p.name)).toEqual(['Voice (1)', 'Voice (2)']);
    const two = partsOf(twoParts());
    expect(two.map((p) => [p.name, p.transpose])).toEqual([
      ['Soprano', 0],
      ['Tenor', -12],
    ]);
  });

  it('describes transposition', () => {
    expect(transposeText(0)).toBe('');
    expect(transposeText(-12)).toBe('This part sounds an octave lower than written.');
    expect(transposeText(24)).toBe('This part sounds 2 octaves higher than written.');
    expect(transposeText(-2)).toBe('This part sounds 2 semitones lower than written.');
    expect(transposeText(1)).toBe('This part sounds 1 semitone higher than written.');
  });
});

describe('tie stops', () => {
  it('a matching stop continues the chain; an unmatched stop is an ordinary note', () => {
    const doc = scoreOf([
      n('C4', { tie: 'start' }) + n('C4', { tie: 'stop' }) + n('D4', { tie: 'stop' }),
    ]);
    const [part] = readPitchParts(doc);
    expect(part.notes.map((note) => note.tieFrom)).toEqual([undefined, 0, undefined]);
  });

  it('follows a chain over two bars to its first note', () => {
    const doc = scoreOf([
      n('C4', { duration: 4, tie: 'start' }),
      n('C4', { duration: 4, tie: 'both' }),
      n('C4', { duration: 4, tie: 'stop' }),
    ]);
    const [part] = readPitchParts(doc);
    expect(part.notes.map((note) => note.tieFrom)).toEqual([undefined, 0, 0]);
    const edits = choose([part], new Map(), 0, '1', 'Voice 1, note 1', { step: 'D' });
    expect(resolvePitches(part, edits).map((r) => pitchName(r.pitch))).toEqual(['D4', 'D4', 'D4']);
  });

  it('matches by voice and sounding MIDI in a transposed part, as the parser does', () => {
    const doc = scoreOf(
      [
        n('C4', { tie: 'start' }) +
          // Same sounding pitch in another voice: no match.
          n('C4', { voice: '2', tie: 'stop' }) +
          n('C4', { tie: 'stop' }),
      ],
      '<divisions>1</divisions><transpose><chromatic>-2</chromatic></transpose>',
    );
    const [part] = readPitchParts(doc);
    expect(part.notes.map((note) => note.tieFrom)).toEqual([undefined, undefined, 0]);
  });
});

describe('key alter', () => {
  const sharps: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  const flats: Step[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
  for (let fifths = -7; fifths <= 7; fifths++) {
    it(`fifths ${fifths}`, () => {
      const expected = STEPS.map((step) => {
        if (fifths > 0) return sharps.indexOf(step) < fifths ? 1 : 0;
        if (fifths < 0) return flats.indexOf(step) < -fifths ? -1 : 0;
        return 0;
      });
      expect(STEPS.map((step) => keyAlter(fifths, step))).toEqual(expected);
    });
  }

  it('is 0 without fifths, and a key change mid-part applies from there', () => {
    const doc = scoreOf(
      [n('B4'), '<attributes><key><fifths>-1</fifths></key></attributes>' + n('B4')],
      '<divisions>1</divisions><key><mode>major</mode></key>',
    );
    const [part] = readPitchParts(doc);
    expect(part.notes.map((note) => note.fifths)).toEqual([0, -1]);
    // The second B4 is natural against the flat key: it does not follow.
    expect(part.notes.map((note) => note.follows)).toEqual([true, false]);
  });
});

describe('alter in effect', () => {
  const inEffect = (doc: Document) => {
    const [part] = readPitchParts(doc);
    return resolvePitches(part, new Map()).map((r) => r.inEffect);
  };

  it('comes from an earlier note of the same step and octave, else the key', () => {
    expect(inEffect(scoreOf([n('F#4', { acc: 'sharp' }) + n('F4') + n('F#4')]))).toEqual([0, 1, 0]);
  });

  it('another octave is not affected', () => {
    expect(inEffect(scoreOf([n('F#4', { acc: 'sharp' }) + n('F5')]))).toEqual([0, 0]);
  });

  it('another staff is not affected', () => {
    expect(
      inEffect(
        scoreOf([
          n('F#4', { acc: 'sharp', staff: 1 }) +
            backup(1) +
            n('F4', { voice: '2', staff: 2, duration: 2 }),
        ]),
      ),
    ).toEqual([0, 0]);
  });

  it('another voice on the same staff is affected', () => {
    expect(
      inEffect(
        scoreOf([
          n('F#4', { acc: 'sharp' }) +
            n('G4') +
            backup(2) +
            n('A4', { voice: '2' }) +
            n('F4', { voice: '2' }),
        ]),
      ),
    ).toEqual([0, 0, 0, 1]);
  });

  it('a grace note counts', () => {
    expect(inEffect(scoreOf([n('F#4', { grace: true, acc: 'sharp' }) + n('F4')]))).toEqual([1]);
  });

  it('a tie stop does not count', () => {
    const doc = scoreOf([
      n('F#4', { acc: 'sharp', tie: 'start', duration: 4 }),
      n('F#4', { tie: 'stop' }) + n('F4'),
    ]);
    expect(inEffect(doc)[2]).toBe(0);
  });

  it('is taken in onset order over document order after a backup', () => {
    // Voice 1: D4 at 0, C♯4 at 2 (with a sign). Voice 2, later in the file: C4 at 0 and 1.
    const doc = scoreOf(
      [
        n('D4', { duration: 2 }) +
          n('C#4', { duration: 2, acc: 'sharp' }) +
          backup(4) +
          n('C4', { voice: '2' }) +
          n('C4', { voice: '2', duration: 3 }),
      ],
      '<divisions>1</divisions>',
    );
    expect(inEffect(doc)).toEqual([0, 0, 0, 0]);
    const [part] = readPitchParts(doc);
    expect(part.notes.map((note) => note.follows)).toEqual([true, false, true, true]);
  });
});

describe('follows', () => {
  it('a note with no sign agreeing with the alter in effect follows', () => {
    const [part] = readPitchParts(scoreOf([n('F#4', { acc: 'sharp' }) + n('F#4')]));
    expect(part.notes.map((note) => note.follows)).toEqual([false, true]);
  });

  it('a note with its own sign does not follow', () => {
    const [part] = readPitchParts(scoreOf([n('F4', { acc: 'natural' })]));
    expect(part.notes[0].follows).toBe(false);
  });

  it('a note whose alter disagrees with the alter in effect does not follow', () => {
    const [part] = readPitchParts(
      scoreOf([n('F#4')], '<divisions>1</divisions><key><fifths>0</fifths></key>'),
    );
    expect(part.notes[0].follows).toBe(false);
  });
});

describe('resolved alter', () => {
  const doc = () => scoreOf([n('F#4', { acc: 'sharp' }) + n('F#4') + n('G#4')]);

  it('a picked accidental wins', () => {
    const parts = readPitchParts(doc());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { alter: 0 });
    expect(resolvedRow(parts[0], edits, '1')).toEqual(['F♯4', 'F♯4', 'G4']);
  });

  it('a moved note takes the alter in effect', () => {
    const parts = readPitchParts(doc());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { step: 'F' });
    expect(resolvedRow(parts[0], edits, '1')).toEqual(['F♯4', 'F♯4', 'F♯4']);
  });

  it('a following note takes the alter in effect', () => {
    const parts = readPitchParts(doc());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: 0 });
    expect(resolvedRow(parts[0], edits, '1')).toEqual(['F4', 'F4', 'G♯4']);
  });

  it('a note that does not follow keeps its alter', () => {
    const parts = readPitchParts(doc());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: -1 });
    // G♯4 has no sign but disagrees with the key: kept.
    expect(resolvedRow(parts[0], edits, '1')).toEqual(['F♭4', 'F♭4', 'G♯4']);
  });

  it('a step or octave choice clears the picked accidental; going back to the original drops the edit', () => {
    const parts = readPitchParts(doc());
    let edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { alter: 0 });
    edits = choose(parts, edits, 0, '1', 'Voice 1, note 3', { octave: 5 });
    expect(edits.get(editKey(0, 2))).toEqual({ step: 'G', octave: 5 });
    // Moved: it takes the alter in effect (the key's natural), not the file's sharp.
    expect(resolvedRow(parts[0], edits, '1')[2]).toBe('G5');
    edits = choose(parts, edits, 0, '1', 'Voice 1, note 3', { octave: 4 });
    expect(edits.size).toBe(0);
  });
});

describe('step choice', () => {
  it.each([
    ['C', 5, 'B', 4],
    ['G', 4, 'A', 4],
    ['G', 4, 'C', 5],
    ['A', 4, 'E', 4],
    ['C', 0, 'B', 0],
    ['B', 8, 'C', 8],
    ['D', 4, 'D', 4],
  ] as [Step, number, Step, number][])(
    '%s%i → %s gives octave %i',
    (step, octave, to, expected) => {
      expect(nearestStep({ step, octave }, to)).toBe(expected);
    },
  );
});

describe('writing', () => {
  it('inserts an alter before the octave, and removes it for 0', () => {
    const doc = scoreOf([n('F4') + n('B4', { extra: '' }) + n('Bb4', { acc: 'flat' })]);
    const parts = readPitchParts(doc);
    let edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: 1 });
    edits = choose(parts, edits, 0, '1', 'Voice 1, note 3', { alter: 0 });
    applyPitchEdits(doc, edits);
    const [a, , c] = readPitchParts(doc)[0].notes.map((note) => note.element);
    expect(written(a)).toBe('step=F alter=1 octave=4 accidental=sharp');
    // B4 after a natural B4 in C: no sign needed.
    expect(written(c)).toBe('step=B octave=4');
  });

  it('puts a new accidental before stem, staff, notations or lyric, else last', () => {
    const cases = [
      ['<stem>up</stem><staff>1</staff>', 'stem'],
      ['<notations/>', 'notations'],
      ['<lyric><text>a</text></lyric>', 'lyric'],
      ['', undefined],
    ] as const;
    for (const [extra, next] of cases) {
      const doc = scoreOf([n('F4', { extra })]);
      const parts = readPitchParts(doc);
      applyPitchEdits(doc, choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: 1 }));
      const acc = parts[0].notes[0].element.getElementsByTagName('accidental')[0];
      expect(acc.textContent).toBe('sharp');
      expect(acc.nextElementSibling?.localName).toBe(next);
    }
  });

  it('keeps an existing accidental element and its attributes', () => {
    const doc = scoreOf([
      n('F#4', { extra: '' }).replace(
        '<type>quarter</type>',
        '<type>quarter</type><accidental parentheses="yes">sharp</accidental>',
      ),
    ]);
    const parts = readPitchParts(doc);
    applyPitchEdits(doc, choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: -1 }));
    const acc = parts[0].notes[0].element.getElementsByTagName('accidental')[0];
    expect(acc.textContent).toBe('flat');
    expect(acc.getAttribute('parentheses')).toBe('yes');
  });

  it('removes a stale accidental, and a changed tie stop loses its sign', () => {
    const doc = scoreOf([
      n('F#4', { acc: 'sharp', tie: 'start' }) + n('F#4', { acc: 'sharp', tie: 'stop' }),
    ]);
    const parts = readPitchParts(doc);
    applyPitchEdits(doc, choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { step: 'G' }));
    const [start, stop] = parts[0].notes.map((note) => note.element);
    expect(written(start)).toBe('step=G octave=4');
    expect(written(stop)).toBe('step=G octave=4');
  });

  it("creates elements in the root's namespace", () => {
    const ns = 'urn:test-musicxml';
    const doc = scoreOf([n('F4')], '<divisions>1</divisions>', ns);
    const parts = readPitchParts(doc);
    expect(parts[0].notes).toHaveLength(1);
    applyPitchEdits(doc, choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: 1 }));
    const el = parts[0].notes[0].element;
    for (const name of ['alter', 'accidental']) {
      expect(el.getElementsByTagNameNS(ns, name)).toHaveLength(1);
    }
  });

  it('writes only changed or edited notes', () => {
    const doc = scoreOf([n('F#4', { acc: 'sharp' }) + n('F#4', { acc: 'sharp' }) + n('G4')]);
    const parts = readPitchParts(doc);
    applyPitchEdits(doc, choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { step: 'A' }));
    // The second F♯4 keeps its own (now courtesy) sign.
    expect(written(parts[0].notes[1].element)).toBe('step=F alter=1 octave=4 accidental=sharp');
  });

  it('names accidentals for -2 to 2 only', () => {
    expect([-2, -1, 0, 1, 2, 3].map(accidentalName)).toEqual([
      'flat-flat',
      'flat',
      'natural',
      'sharp',
      'double-sharp',
      undefined,
    ]);
  });
});

describe('count', () => {
  it('counts changed notes over all parts, not tie stops', () => {
    const parts = partsOf(twoParts());
    let edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { step: 'A' });
    edits = choose(parts, edits, 1, '0', 'Voice 1, note 1', { step: 'A' });
    expect(changedCount(parts, edits)).toBe(2);
    expect(changedNotes(parts[0], resolvePitches(parts[0], edits))).toHaveLength(1);
    expect(changedCount(parts, new Map())).toBe(0);
  });
});

describe('the fixtures', () => {
  it('two-parts rows', () => {
    const [soprano, tenor] = partsOf(twoParts());
    const rows = (part: PitchPart, bar: number) =>
      part.bars[bar].notes.map((i) => {
        const note = part.notes[i];
        const pitch = pitchName(note.original);
        return note.tieFrom !== undefined
          ? `${note.name}: ${pitch}, tied from bar ${part.notes[note.tieFrom].measureIndex}`
          : `${note.name}: ${pitch}`;
      });
    expect(rows(soprano, 0)).toEqual(['Voice 1, note 1: G4']);
    expect(rows(soprano, 1)).toEqual([
      'Voice 1, note 1: C5',
      'Voice 1, note 2: E5',
      'Voice 1, note 2, chord 2: C5',
      'Voice 1, note 3: G5',
    ]);
    expect(rows(soprano, 2)).toEqual([
      'Voice 1, note 1: G5, tied from bar 1',
      'Voice 1, note 2: F♯4',
    ]);
    expect(rows(tenor, 1)).toEqual([
      'Voice 1, note 1: C5',
      'Voice 1, note 2: E5',
      'Voice 2, note 1: A4',
    ]);
  });

  it('Hark row counts equal the parser note counts', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const score = scoreOfBytes(bytes);
    expect(parts.map((p) => p.notes.length)).toEqual([149, 142]);
    expect(score.parts.map((p) => p.notes.length)).toEqual([149, 142]);
    const bar19 = parts[0].bars.find((b) => b.number === '19')!;
    expect([...new Set(bar19.notes.map((i) => parts[0].notes[i].voice))]).toEqual(['1', '2', '3']);
    expect(parts[0].bars.find((b) => b.number === '15')!.notes).toHaveLength(9);
  });

  it.each([
    ['two-parts', () => twoParts()],
    ['hymn-shared-lyrics', () => hymn()],
    ['breaths', () => strToU8(breathsXml)],
    ['four-a4', () => strToU8(fourA4Xml)],
    ['repeat-a4', () => strToU8(repeatA4Xml)],
    ['satb-two-staves', () => strToU8(satbXml)],
    ['two-voices', () => strToU8(twoVoicesXml)],
  ])('no edits round-trip %s to an equal Score', (_, bytes) => {
    expect(roundTrip(bytes(), new Map()).score).toEqual(scoreOfBytes(bytes()));
  });

  it('no edits round-trip the Hark scan and two-parts.mxl to an equal Score', async () => {
    for (const path of [HARK, 'e2e/fixtures/two-parts.mxl']) {
      const bytes = await readBytes(path);
      expect(roundTrip(bytes, new Map()).score).toEqual(scoreOfBytes(bytes));
    }
  });
});

describe('worked examples', () => {
  it('A: two-parts bar 2 note 2 F♯4, Accidental ♮', () => {
    const parts = partsOf(twoParts());
    const edits = choose(parts, new Map(), 0, '2', 'Voice 1, note 2', { alter: 0 });
    expect(resolvedRow(parts[0], edits, '2')).toEqual(['G5', 'F4']);
    expect(changedCount(parts, edits)).toBe(1);
    const { doc, score } = roundTrip(twoParts(), edits);
    expect(written(noteElement(doc, 0, '2', 'Voice 1, note 2'))).toBe('step=F octave=4');
    expectChanges(scoreOfBytes(twoParts()), score, { 0: [[7, 66, 65]] });
  });

  it('B: two-parts bar 1 note 3 G5 (tie start), Step A', () => {
    const parts = partsOf(twoParts());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 3', { step: 'A' });
    expect(resolvedRow(parts[0], edits, '1')[3]).toBe('A5');
    expect(resolvedRow(parts[0], edits, '2')[0]).toBe('A5');
    expect(changedCount(parts, edits)).toBe(1);
    const { doc, score } = roundTrip(twoParts(), edits);
    expect(written(noteElement(doc, 0, '1', 'Voice 1, note 3'))).toBe('step=A octave=5');
    expect(written(noteElement(doc, 0, '2', 'Voice 1, note 1'))).toBe('step=A octave=5');
    const original = scoreOfBytes(twoParts());
    expectChanges(original, score, { 0: [[4, 79, 81]] });
    expect(score.parts[0].notes.find((note) => note.midi === 81)!.durationQuarter).toBe(3);
  });

  it('C: two-parts bar 1 note 1 C5, Accidental ♯ (the chord C5 follows)', () => {
    const parts = partsOf(twoParts());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 1', { alter: 1 });
    expect(resolvedRow(parts[0], edits, '1')).toEqual(['C♯5', 'E5', 'C♯5', 'G5']);
    expect(changedCount(parts, edits)).toBe(2);
    const { doc, score } = roundTrip(twoParts(), edits);
    const first = noteElement(doc, 0, '1', 'Voice 1, note 1');
    expect(written(first)).toBe('step=C alter=1 octave=5 accidental=sharp');
    expect(first.getElementsByTagName('accidental')[0].nextElementSibling?.localName).toBe('lyric');
    expect(written(noteElement(doc, 0, '1', 'Voice 1, note 2, chord 2'))).toBe(
      'step=C alter=1 octave=5',
    );
    expectChanges(scoreOfBytes(twoParts()), score, {
      0: [
        [1, 72, 73],
        [3, 72, 73],
      ],
    });
  });

  it('D: two-parts Tenor bar 0 note 1 G4, Step A (written A4, sounds A3)', () => {
    const parts = partsOf(twoParts());
    const edits = choose(parts, new Map(), 1, '0', 'Voice 1, note 1', { step: 'A' });
    const { doc, score } = roundTrip(twoParts(), edits);
    expect(written(noteElement(doc, 1, '0', 'Voice 1, note 1'))).toBe('step=A octave=4');
    expectChanges(scoreOfBytes(twoParts()), score, { 1: [[0, 55, 57]] });
  });

  it('E: two-parts bar 1 note 2 chord 2 C5, Step B (B4, down)', () => {
    const parts = partsOf(twoParts());
    const edits = choose(parts, new Map(), 0, '1', 'Voice 1, note 2, chord 2', { step: 'B' });
    expect(resolvedRow(parts[0], edits, '1')[2]).toBe('B4');
    const { score } = roundTrip(twoParts(), edits);
    expectChanges(scoreOfBytes(twoParts()), score, { 0: [[3, 72, 71]] });
  });

  it('F: Hark P1 bar 14 note 3 G4, Step F (the sharp of note 2 carries)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 0, '14', 'Voice 1, note 3', { step: 'F' });
    expect(resolvedRow(parts[0], edits, '14')[4]).toBe('F♯4');
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '14', 'Voice 1, note 3'))).toBe('step=F alter=1 octave=4');
    expectChanges(scoreOfBytes(bytes), score, { 0: [[54, 67, 66]] });
  });

  it('G: Hark P1 bar 8 note 3 C4, Step B (the natural of note 2 carries)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 0, '8', 'Voice 1, note 3', { step: 'B' });
    expect(resolvedRow(parts[0], edits, '8')[4]).toBe('B3');
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '8', 'Voice 1, note 3'))).toBe('step=B octave=3');
    expectChanges(scoreOfBytes(bytes), score, { 0: [[30, 60, 59, '1']] });
  });

  it("H: Hark P1 bar 3 note 3 C5, Step B (the key's flat)", async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 0, '3', 'Voice 1, note 3', { step: 'B' });
    expect(resolvedRow(parts[0], edits, '3')[4]).toBe('B♭4');
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '3', 'Voice 1, note 3'))).toBe('step=B alter=-1 octave=4');
    expectChanges(scoreOfBytes(bytes), score, { 0: [[10, 72, 70]] });
  });

  it('I: Hark P1 bar 13 note 1 B♭4, Accidental ♮ (notes 2 and 3 follow)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 0, '13', 'Voice 1, note 1', { alter: 0 });
    expect(changedCount(parts, edits)).toBe(3);
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '13', 'Voice 1, note 1'))).toBe(
      'step=B octave=4 accidental=natural',
    );
    expect(written(noteElement(doc, 0, '13', 'Voice 1, note 2'))).toBe('step=B octave=4');
    expect(written(noteElement(doc, 0, '13', 'Voice 1, note 3'))).toBe('step=B octave=4');
    expectChanges(scoreOfBytes(bytes), score, {
      0: [
        [48, 70, 71],
        [49, 70, 71],
        [50, 70, 71],
      ],
    });
  });

  it('I variant: note 2 set to ♭ first keeps B♭4 with a flat, and note 3 follows it', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    let edits = choose(parts, new Map(), 0, '13', 'Voice 1, note 2', { alter: -1 });
    edits = choose(parts, edits, 0, '13', 'Voice 1, note 1', { alter: 0 });
    expect(
      resolvedRow(parts[0], edits, '13')
        .filter((_, i) => i % 2 === 0)
        .slice(0, 3),
    ).toEqual(['B4', 'B♭4', 'B♭4']);
    expect(changedCount(parts, edits)).toBe(1);
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '13', 'Voice 1, note 2'))).toBe(
      'step=B alter=-1 octave=4 accidental=flat',
    );
    expect(written(noteElement(doc, 0, '13', 'Voice 1, note 3'))).toBe('step=B alter=-1 octave=4');
    expectChanges(scoreOfBytes(bytes), score, { 0: [[48, 70, 71]] });
  });

  it('J: Hark P1 bar 14 note 2 F♯4, Step G (stale sharp removed)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 0, '14', 'Voice 1, note 2', { step: 'G' });
    expect(resolvedRow(parts[0], edits, '14')[2]).toBe('G4');
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 0, '14', 'Voice 1, note 2'))).toBe('step=G octave=4');
    expectChanges(scoreOfBytes(bytes), score, { 0: [[53, 66, 67]] });
  });

  it('K: Hark P2 bar 18 voice 1 note 2 F♯3, Accidental ♮ (voice 2 keeps its own sign)', async () => {
    const bytes = await readBytes(HARK);
    const parts = partsOf(bytes);
    const edits = choose(parts, new Map(), 1, '18', 'Voice 1, note 2', { alter: 0 });
    expect(changedCount(parts, edits)).toBe(1);
    const { doc, score } = roundTrip(bytes, edits);
    expect(written(noteElement(doc, 1, '18', 'Voice 1, note 2'))).toBe('step=F octave=3');
    expect(written(noteElement(doc, 1, '18', 'Voice 2, note 2'))).toBe(
      'step=F octave=3 accidental=natural',
    );
    expectChanges(scoreOfBytes(bytes), score, { 1: [[69, 54, 53]] });
  });

  it('L: hymn P2 bar 2 voice 1 note 1 A3 (tie in the bar), Step B', () => {
    const parts = partsOf(hymn());
    const edits = choose(parts, new Map(), 1, '2', 'Voice 1, note 1', { step: 'B' });
    expect(resolvedRow(parts[1], edits, '2').slice(0, 2)).toEqual(['B3', 'B3']);
    const stop = noteAt(parts[1], '2', 'Voice 1, note 2');
    expect(parts[1].bars[stop.measureIndex].number).toBe('2');
    expect(stop.tieFrom).toBe(noteAt(parts[1], '2', 'Voice 1, note 1').index);
    const { score } = roundTrip(hymn(), edits);
    expectChanges(scoreOfBytes(hymn()), score, { 1: [[4, 57, 59]] });
    expect(
      score.parts[1].notes.find((note) => note.midi === 59 && note.startQuarter === 4)!
        .durationQuarter,
    ).toBe(2);
  });

  it('choosing the original step and octave again restores the file pitch', () => {
    const parts = partsOf(twoParts());
    let edits = choose(parts, new Map(), 0, '2', 'Voice 1, note 2', { step: 'G' });
    expect(changedCount(parts, edits)).toBe(1);
    edits = choose(parts, edits, 0, '2', 'Voice 1, note 2', { step: 'F' });
    expect(edits.size).toBe(0);
    expect(resolvedRow(parts[0], edits, '2')).toEqual(['G5', 'F♯4']);
    expect(changedCount(parts, edits)).toBe(0);
  });
});
