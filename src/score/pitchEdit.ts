// VC-043: reading and correcting the written pitches of a MusicXML document in place (DOM
// only). Accidentals carry through the bar as on the page, and tied continuations follow the
// note they continue. See docs/specs/VC-043.md for the rules.

import { pitchToMidi } from './parseMusicXml.ts';

export const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Step = (typeof STEPS)[number];

/** A written pitch: step, alter in whole semitones and octave. */
export interface PitchValue {
  step: Step;
  alter: number;
  octave: number;
}

/** The singer's choices for one note. A step or octave choice clears `alter`. */
export interface PitchEdit {
  step?: Step;
  octave?: number;
  alter?: number;
}

/** Edits keyed by `editKey(partIndex, noteIndex)`. */
export type PitchEdits = ReadonlyMap<string, PitchEdit>;

export const editKey = (partIndex: number, noteIndex: number) => `${partIndex}/${noteIndex}`;

/** A listed note: pitched, not a rest, cue or grace note. */
export interface PitchNote {
  /** Index among the part's listed notes, in document order. */
  index: number;
  measureIndex: number;
  voice: string;
  staff: number;
  /** Position among the voice's non-chord listed notes in the bar, from 1. */
  k: number;
  /** Position in its chord, from 1 (1 for a note that is not a chord note). */
  m: number;
  /** Accessible row name, e.g. "Voice 1, note 2, chord 2". */
  name: string;
  /** Visible row label, e.g. "Note 2, chord 2". */
  label: string;
  original: PitchValue;
  /** The note has its own `<accidental>` element. */
  hasAccidental: boolean;
  /** `<key><fifths>` in effect at the note. */
  fifths: number;
  /** An unedited note takes the alter in effect (no sign of its own, and it agrees with it). */
  follows: boolean;
  /** For a tie stop: index of its chain's first note. */
  tieFrom?: number;
  element: Element;
}

/** A pitched note of a bar in onset order: a listed note or a grace note. */
interface BarEntry {
  onset: number;
  order: number;
  staff: number;
  /** Listed note index, or undefined for a grace note. */
  listed?: number;
  /** A grace note's pitch (listed notes take theirs from the note). */
  pitch?: PitchValue;
}

export interface PitchBar {
  measureIndex: number;
  /** Printed bar number (`<measure number>`). */
  number: string;
  /** Indices of the bar's listed notes, in document order. */
  notes: number[];
  /** Pitched notes in onset order, then document order. */
  entries: BarEntry[];
}

export interface PitchPart {
  index: number;
  id: string;
  /** Part name, with " (k)" when several parts share it. */
  name: string;
  /** Semitones from the part's first `<transpose>`; 0 without one. */
  transpose: number;
  /** Voices with a listed note, numerically sorted. */
  voices: string[];
  bars: PitchBar[];
  notes: PitchNote[];
}

/** A note's pitch after the edits, and the alter in effect at it (from the resolved notes). */
export interface ResolvedNote {
  pitch: PitchValue;
  inEffect: number;
}

const childElements = (el: Element, name: string) =>
  Array.from(el.children).filter((c) => c.localName === name);
const firstChild = (el: Element, name: string) =>
  Array.from(el.children).find((c) => c.localName === name);
const childText = (el: Element, name: string) => {
  const text = firstChild(el, name)?.textContent?.trim();
  return text ? text : undefined;
};
const childNumber = (el: Element, name: string) => {
  const text = childText(el, name);
  if (text === undefined) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

const compareNumbers = (a: string, b: string) => {
  const [x, y] = [Number(a), Number(b)];
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
};

const SHARP_ORDER: Step[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: Step[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

/** The key signature's alter for a step: +1, -1 or 0. */
export function keyAlter(fifths: number, step: Step): number {
  if (fifths > 0) return SHARP_ORDER.indexOf(step) < fifths ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.indexOf(step) < -fifths ? -1 : 0;
  return 0;
}

/** Pitch name: step, ♯ or ♭ per semitone of alter, octave (natural shows no sign). */
export function pitchName({ step, alter, octave }: PitchValue): string {
  const sign = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
  return `${step}${sign}${octave}`;
}

export const samePitch = (a: PitchValue, b: PitchValue) =>
  a.step === b.step && a.alter === b.alter && a.octave === b.octave;

export const MIN_OCTAVE = 0;
export const MAX_OCTAVE = 8;

/**
 * Step choice: the new step 0-3 steps up or down from the current pitch, whichever is nearer,
 * going the other way when that leaves octaves 0-8. Returns the new octave.
 */
export function nearestStep(current: { step: Step; octave: number }, step: Step): number {
  const from = STEPS.indexOf(current.step);
  const up = (STEPS.indexOf(step) - from + 7) % 7;
  if (up === 0) return current.octave;
  const abs = current.octave * 7 + from;
  const octaveOf = (target: number) => Math.floor(target / 7);
  const upOctave = octaveOf(abs + up);
  const downOctave = octaveOf(abs + up - 7);
  const preferred = up <= 3 ? upOctave : downOctave;
  const other = up <= 3 ? downOctave : upOctave;
  return preferred >= MIN_OCTAVE && preferred <= MAX_OCTAVE ? preferred : other;
}

const ACCIDENTALS: Record<string, string> = {
  '-2': 'flat-flat',
  '-1': 'flat',
  '0': 'natural',
  '1': 'sharp',
  '2': 'double-sharp',
};

/** The `<accidental>` value for an alter, if it has one. */
export const accidentalName = (alter: number): string | undefined => ACCIDENTALS[String(alter)];

/** "This part sounds …" for a transposition in semitones; empty for 0. */
export function transposeText(semitones: number): string {
  if (semitones === 0) return '';
  const n = Math.abs(semitones);
  let amount: string;
  if (n % 12 === 0) amount = n === 12 ? 'an octave' : `${n / 12} octaves`;
  else amount = n === 1 ? '1 semitone' : `${n} semitones`;
  return `This part sounds ${amount} ${semitones < 0 ? 'lower' : 'higher'} than written.`;
}

function readPitch(pitch: Element): PitchValue {
  const step = (childText(pitch, 'step') ?? '').toUpperCase() as Step;
  if (!STEPS.includes(step)) throw new Error(`Unknown note step "${step}".`);
  const octave = childNumber(pitch, 'octave');
  if (octave === undefined) throw new Error('A note has no octave.');
  return { step, alter: Math.round(childNumber(pitch, 'alter') ?? 0), octave };
}

const transposeOf = (transpose: Element) =>
  (childNumber(transpose, 'chromatic') ?? 0) + 12 * (childNumber(transpose, 'octave-change') ?? 0);

const tieTypes = (note: Element) =>
  new Set(childElements(note, 'tie').map((t) => t.getAttribute('type') ?? ''));

const effectKey = (staff: number, step: Step, octave: number) => `${staff}|${step}|${octave}`;

/** Reads one written part with the parser's walk (divisions, backup, forward, chord, grace). */
function readPart(part: Element | undefined, index: number, id: string, name: string): PitchPart {
  const notes: PitchNote[] = [];
  const bars: PitchBar[] = [];
  const voices = new Set<string>();
  /** Open ties keyed by voice and sounding MIDI, as in the parser: the chain's first note. */
  const openTies = new Map<string, number>();
  let divisions = 1;
  let transpose = 0;
  let firstTranspose: number | undefined;
  let fifths = 0;

  (part ? childElements(part, 'measure') : []).forEach((measure, measureIndex) => {
    let pos = 0;
    let lastStart = 0;
    let order = 0;
    const entries: BarEntry[] = [];
    const barNotes: number[] = [];
    const kByVoice = new Map<string, number>();
    /** The last non-chord listed note, which its `<chord/>` notes join. */
    let lead: { voice: string; k: number; count: number } | undefined;
    const move = (d: number) => {
      pos = Math.max(0, pos + d);
    };

    for (const el of Array.from(measure.children)) {
      switch (el.localName) {
        case 'attributes': {
          const newDivisions = childNumber(el, 'divisions');
          if (newDivisions !== undefined && newDivisions > 0) {
            const scale = newDivisions / divisions;
            pos *= scale;
            lastStart *= scale;
            divisions = newDivisions;
          }
          for (const key of childElements(el, 'key')) {
            const value = childNumber(key, 'fifths');
            if (value !== undefined) fifths = value;
          }
          const transposeEl = firstChild(el, 'transpose');
          if (transposeEl) {
            transpose = transposeOf(transposeEl);
            firstTranspose ??= transpose;
          }
          break;
        }
        case 'backup':
          move(-(childNumber(el, 'duration') ?? 0));
          break;
        case 'forward':
          move(childNumber(el, 'duration') ?? 0);
          break;
        case 'note': {
          const grace = !!firstChild(el, 'grace');
          const chord = !!firstChild(el, 'chord');
          let start = pos;
          if (!grace) {
            start = chord ? lastStart : pos;
            if (!chord) {
              lastStart = pos;
              move(childNumber(el, 'duration') ?? 0);
              lead = undefined;
            }
          }
          const pitchEl = firstChild(el, 'pitch');
          if (!pitchEl || firstChild(el, 'rest') || firstChild(el, 'cue')) break;
          const staff = childNumber(el, 'staff') ?? 1;
          const onset = start / divisions;
          if (grace) {
            entries.push({ onset, order: order++, staff, pitch: readPitch(pitchEl) });
            break;
          }

          const original = readPitch(pitchEl);
          const voice = childText(el, 'voice') ?? '1';
          voices.add(voice);
          const noteIndex = notes.length;
          const midi = pitchToMidi(original.step, original.octave, original.alter) + transpose;
          const tieKey = `${voice}|${midi}`;
          const ties = tieTypes(el);
          const open = openTies.get(tieKey);
          let tieFrom: number | undefined;
          if (ties.has('stop') && open !== undefined) {
            tieFrom = open;
            if (!ties.has('start')) openTies.delete(tieKey);
          } else if (ties.has('start')) {
            openTies.set(tieKey, noteIndex);
          }

          let k: number;
          let m = 1;
          if (chord && lead && lead.voice === voice) {
            k = lead.k;
            m = ++lead.count;
          } else {
            k = (kByVoice.get(voice) ?? 0) + 1;
            kByVoice.set(voice, k);
            if (!chord) lead = { voice, k, count: 1 };
          }
          const label = m > 1 ? `Note ${k}, chord ${m}` : `Note ${k}`;
          notes.push({
            index: noteIndex,
            measureIndex,
            voice,
            staff,
            k,
            m,
            name: `Voice ${voice}, ${label.replace('Note', 'note')}`,
            label,
            original,
            hasAccidental: !!firstChild(el, 'accidental'),
            fifths,
            follows: false,
            ...(tieFrom !== undefined ? { tieFrom } : {}),
            element: el,
          });
          barNotes.push(noteIndex);
          entries.push({ onset, order: order++, staff, listed: noteIndex });
          break;
        }
      }
    }

    entries.sort((a, b) => a.onset - b.onset || a.order - b.order);
    bars.push({
      measureIndex,
      number: measure.getAttribute('number') ?? String(measureIndex + 1),
      notes: barNotes,
      entries,
    });
  });

  const result: PitchPart = {
    index,
    id,
    name,
    transpose: firstTranspose ?? 0,
    voices: [...voices].sort(compareNumbers),
    bars,
    notes,
  };
  // Follows: no sign of its own, and its alter agrees with the alter in effect in the file.
  resolvePitches(result, new Map()).forEach(({ inEffect }, i) => {
    const note = notes[i];
    note.follows = !note.hasAccidental && note.original.alter === inEffect;
  });
  return result;
}

function partName(scorePart: Element, index: number): string {
  return (
    childText(scorePart, 'part-name') ??
    childText(scorePart, 'part-abbreviation') ??
    `Part ${index + 1}`
  );
}

/** The written parts in `<part-list>` order, bar by bar, with their listed notes. */
export function readPitchParts(doc: Document): PitchPart[] {
  const root = doc.documentElement;
  const partList = firstChild(root, 'part-list');
  const scoreParts = partList ? childElements(partList, 'score-part') : [];
  const partElements = childElements(root, 'part');
  const names = scoreParts.map(partName);
  const seen = new Map<string, number>();
  return scoreParts.map((scorePart, i) => {
    const id = scorePart.getAttribute('id') ?? '';
    const element = partElements.find((p) => p.getAttribute('id') === id);
    let name = names[i];
    if (names.filter((n) => n === name).length > 1) {
      const k = (seen.get(name) ?? 0) + 1;
      seen.set(name, k);
      name = `${name} (${k})`;
    }
    return readPart(element, i, id, name);
  });
}

/**
 * Every listed note's pitch after the edits, bar by bar in onset order, so each note sees the
 * resolved pitches before it. Tie stops take their chain's first note's pitch.
 */
export function resolvePitches(part: PitchPart, edits: PitchEdits): ResolvedNote[] {
  const resolved: ResolvedNote[] = new Array<ResolvedNote>(part.notes.length);
  for (const bar of part.bars) {
    const current = new Map<string, number>();
    for (const entry of bar.entries) {
      if (entry.listed === undefined) {
        const { step, octave, alter } = entry.pitch!;
        current.set(effectKey(entry.staff, step, octave), alter);
        continue;
      }
      const note = part.notes[entry.listed];
      if (note.tieFrom !== undefined) continue;
      const edit = edits.get(editKey(part.index, note.index));
      const { original } = note;
      const step = edit?.step ?? original.step;
      const octave = edit?.octave ?? original.octave;
      const key = effectKey(note.staff, step, octave);
      const inEffect = current.get(key) ?? keyAlter(note.fifths, step);
      const moved = step !== original.step || octave !== original.octave;
      const alter =
        edit?.alter !== undefined ? edit.alter : moved || note.follows ? inEffect : original.alter;
      resolved[note.index] = { pitch: { step, alter, octave }, inEffect };
      current.set(key, alter);
    }
  }
  for (const note of part.notes) {
    if (note.tieFrom !== undefined) {
      resolved[note.index] = { pitch: resolved[note.tieFrom].pitch, inEffect: 0 };
    }
  }
  return resolved;
}

/** Listed notes that are not tie stops and whose resolved pitch differs from the original. */
export function changedNotes(part: PitchPart, resolved: ResolvedNote[]): number[] {
  return part.notes
    .filter((n) => n.tieFrom === undefined && !samePitch(resolved[n.index].pitch, n.original))
    .map((n) => n.index);
}

/** How many notes the edits change, over all parts. */
export function changedCount(parts: PitchPart[], edits: PitchEdits): number {
  return parts.reduce(
    (sum, part) => sum + changedNotes(part, resolvePitches(part, edits)).length,
    0,
  );
}

/**
 * The edit after a choice, or undefined when it is the same as no edit (the original step and
 * octave with no accidental picked). A step or octave choice clears the picked accidental.
 */
export function chooseEdit(
  note: PitchNote,
  current: PitchValue,
  choice: { step: Step } | { octave: number } | { alter: number },
): PitchEdit | undefined {
  let edit: PitchEdit;
  if ('step' in choice) {
    edit = { step: choice.step, octave: nearestStep(current, choice.step) };
  } else if ('octave' in choice) {
    edit = { step: current.step, octave: choice.octave };
  } else {
    edit = { step: current.step, octave: current.octave, alter: choice.alter };
  }
  const { original } = note;
  if (edit.alter === undefined && edit.step === original.step && edit.octave === original.octave) {
    return undefined;
  }
  return edit;
}

function createIn(doc: Document, name: string, text?: string): Element {
  const el = doc.createElementNS(doc.documentElement.namespaceURI, name);
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Sets a child's text, creating it before `before` (or last) when missing. */
function setChild(parent: Element, name: string, text: string, before?: Element | null) {
  const el = firstChild(parent, name);
  if (el) el.textContent = text;
  else parent.insertBefore(createIn(parent.ownerDocument, name, text), before ?? null);
}

/** Writes step, alter and octave into the note's `<pitch>`. */
function writePitch(note: Element, { step, alter, octave }: PitchValue) {
  const pitch = firstChild(note, 'pitch')!;
  setChild(pitch, 'step', step, pitch.firstElementChild);
  setChild(pitch, 'octave', String(octave));
  if (alter === 0) childElements(pitch, 'alter').forEach((a) => a.remove());
  else setChild(pitch, 'alter', String(alter), firstChild(pitch, 'octave'));
}

/** Children an `<accidental>` goes before (MusicXML order), when the note has none. */
const AFTER_ACCIDENTAL = new Set([
  'time-modification',
  'stem',
  'notehead',
  'notehead-text',
  'staff',
  'beam',
  'notations',
  'lyric',
  'play',
  'listen',
]);

function setAccidental(note: Element, name: string) {
  const existing = firstChild(note, 'accidental');
  if (existing) {
    existing.textContent = name;
    return;
  }
  const before = Array.from(note.children).find((c) => AFTER_ACCIDENTAL.has(c.localName));
  note.insertBefore(createIn(note.ownerDocument, 'accidental', name), before ?? null);
}

const removeAccidentals = (note: Element) =>
  childElements(note, 'accidental').forEach((a) => a.remove());

/**
 * Applies the edits to the document in place. Only notes that changed or were edited, and tie
 * stops whose pitch changed, are written: `<step>`, `<alter>`, `<octave>` and `<accidental>`.
 */
export function applyPitchEdits(doc: Document, edits: PitchEdits): void {
  for (const part of readPitchParts(doc)) {
    const resolved = resolvePitches(part, edits);
    for (const note of part.notes) {
      const { pitch, inEffect } = resolved[note.index];
      const changed = !samePitch(pitch, note.original);
      if (note.tieFrom !== undefined) {
        if (changed) {
          writePitch(note.element, pitch);
          removeAccidentals(note.element);
        }
        continue;
      }
      if (!changed && !edits.has(editKey(part.index, note.index))) continue;
      writePitch(note.element, pitch);
      if (pitch.alter === inEffect) removeAccidentals(note.element);
      else {
        const name = accidentalName(pitch.alter);
        if (name) setAccidental(note.element, name);
      }
    }
  }
}
