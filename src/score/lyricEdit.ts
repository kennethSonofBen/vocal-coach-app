// VC-041: reading and patching the lyrics of a MusicXML document in place (DOM only), so the
// file keeps everything the `Score` model doesn't carry.

export type Syllabic = 'single' | 'begin' | 'middle' | 'end';

/** One editable place for a syllable: a written note (a chord counts once). */
export interface LyricSlot {
  /** Index of the slot in its voice, in document order. */
  index: number;
  /** Index of the slot's `<measure>` in its part. */
  measureIndex: number;
  /** Printed number of the bar (`<measure number>`). */
  bar: string;
  /** 1-based position of the slot among the voice's slots in its bar. */
  position: number;
  /** Written pitch of the first note, e.g. "F♯4". */
  pitch: string;
  /** The slot's `<note>` elements: the first, then its `<chord/>` notes. */
  notes: Element[];
}

export interface LyricVoice {
  voice: string;
  slots: LyricSlot[];
  /** Verse numbers with a lyric in this voice, numerically sorted; `['1']` when there are none. */
  verses: string[];
  /** How many slot lyrics (any verse) this voice has. */
  lyricCount: number;
}

export interface LyricPart {
  /** `<score-part id>`. */
  id: string;
  name: string;
  /** Voices with at least one slot, numerically sorted. */
  voices: LyricVoice[];
}

/** One field of the editor: the value typed for a slot of a part, voice and verse. */
export interface LyricEdit {
  partId: string;
  voice: string;
  verse: string;
  slot: number;
  value: string;
}

/** A parsed field value: the syllable text and whether the word continues after it. */
export interface LyricValue {
  text: string;
  continues: boolean;
}

const childElements = (el: Element, name: string) =>
  Array.from(el.children).filter((c) => c.localName === name);
const firstChild = (el: Element, name: string) =>
  Array.from(el.children).find((c) => c.localName === name);
const childText = (el: Element, name: string) => {
  const text = firstChild(el, name)?.textContent?.trim();
  return text ? text : undefined;
};

/** Compares verse or voice numbers numerically, falling back to text order. */
export function compareNumbers(a: string, b: string): number {
  const [x, y] = [Number(a), Number(b)];
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Verse of a `<lyric>` (its `number`, `1` when missing, as in the parser). */
export const lyricVerse = (lyric: Element) => lyric.getAttribute('number') || '1';

/** The lyric's `<text>` contents joined with a space; empty when it has no text. */
const lyricText = (lyric: Element) =>
  childElements(lyric, 'text')
    .map((t) => t.textContent ?? '')
    .filter((t) => t !== '')
    .join(' ');

/** The lyric's syllabic; a missing or unknown one counts as `single`. */
function lyricSyllabic(lyric: Element): Syllabic {
  const value = childText(lyric, 'syllabic');
  return value === 'begin' || value === 'middle' || value === 'end' ? value : 'single';
}

/** The first `<lyric>` of `verse` with text on the note, if any. */
const noteLyric = (note: Element, verse: string) =>
  childElements(note, 'lyric').find((l) => lyricVerse(l) === verse && lyricText(l) !== '');

/** The slot's lyric for a verse: from the first of its notes that has one. */
export function slotLyric(slot: LyricSlot, verse: string): Element | undefined {
  for (const note of slot.notes) {
    const lyric = noteLyric(note, verse);
    if (lyric) return lyric;
  }
  return undefined;
}

/** Written pitch name: step, `♯`/`♭` per semitone of `<alter>`, octave. */
function pitchName(pitch: Element): string {
  const alter = Math.round(Number(childText(pitch, 'alter') ?? 0)) || 0;
  const accidental = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
  return `${childText(pitch, 'step') ?? '?'}${accidental}${childText(pitch, 'octave') ?? ''}`;
}

/** True for a pitched, non-grace, non-cue note that may hold a syllable (chord notes included). */
const isSung = (note: Element) =>
  !!firstChild(note, 'pitch') && !firstChild(note, 'grace') && !firstChild(note, 'cue');

const isTieStop = (note: Element) =>
  childElements(note, 'tie').some((t) => t.getAttribute('type') === 'stop');

/** The slots of every voice of a `<part>`, keyed by voice. */
function partSlots(part: Element): Map<string, LyricSlot[]> {
  const byVoice = new Map<string, LyricSlot[]>();
  childElements(part, 'measure').forEach((measure, measureIndex) => {
    const bar = measure.getAttribute('number') ?? String(measureIndex + 1);
    const inBar = new Map<string, number>();
    /** The slot started by the last non-chord note, which its `<chord/>` notes join. */
    let lead: { slot: LyricSlot; voice: string } | undefined;
    for (const note of childElements(measure, 'note')) {
      const voice = childText(note, 'voice') ?? '1';
      if (firstChild(note, 'chord')) {
        if (lead && lead.voice === voice && isSung(note)) lead.slot.notes.push(note);
        continue;
      }
      lead = undefined;
      if (!isSung(note) || isTieStop(note)) continue;
      const slots = byVoice.get(voice) ?? [];
      byVoice.set(voice, slots);
      const position = (inBar.get(voice) ?? 0) + 1;
      inBar.set(voice, position);
      const slot: LyricSlot = {
        index: slots.length,
        measureIndex,
        bar,
        position,
        pitch: pitchName(firstChild(note, 'pitch')!),
        notes: [note],
      };
      slots.push(slot);
      lead = { slot, voice };
    }
  });
  return byVoice;
}

function partName(scorePart: Element, index: number): string {
  return (
    childText(scorePart, 'part-name') ??
    childText(scorePart, 'part-abbreviation') ??
    `Part ${index + 1}`
  );
}

/** The written parts (as in `<part-list>`), their voices and slots. */
export function readLyricChains(doc: Document): LyricPart[] {
  const root = doc.documentElement;
  const partList = firstChild(root, 'part-list');
  const scoreParts = partList ? childElements(partList, 'score-part') : [];
  const partElements = childElements(root, 'part');
  return scoreParts.map((scorePart, i) => {
    const id = scorePart.getAttribute('id') ?? '';
    const part = partElements.find((p) => p.getAttribute('id') === id);
    const byVoice = part ? partSlots(part) : new Map<string, LyricSlot[]>();
    const voices = [...byVoice.entries()]
      .sort(([a], [b]) => compareNumbers(a, b))
      .map(([voice, slots]): LyricVoice => {
        const found = new Set<string>();
        let lyricCount = 0;
        for (const slot of slots) {
          for (const note of slot.notes) {
            for (const lyric of childElements(note, 'lyric')) {
              if (lyricText(lyric) === '') continue;
              found.add(lyricVerse(lyric));
              lyricCount++;
            }
          }
        }
        const verses = found.size > 0 ? [...found].sort(compareNumbers) : ['1'];
        return { voice, slots, verses, lyricCount };
      });
    return { id, name: partName(scorePart, i), voices };
  });
}

/** Where a written `<note>` sits among the lyric slots (VC-052). */
export interface NoteSlot {
  partId: string;
  voice: string;
  slot: LyricSlot;
  /** Written pitch of this note (not the slot's first note), e.g. "A3". */
  pitch: string;
}

/** VC-052: every sung `<note>` of the parts' slots (chord notes included), with its slot. */
export function slotsByNote(parts: LyricPart[]): Map<Element, NoteSlot> {
  const map = new Map<Element, NoteSlot>();
  for (const part of parts) {
    for (const { voice, slots } of part.voices) {
      for (const slot of slots) {
        for (const note of slot.notes) {
          const pitch = firstChild(note, 'pitch');
          map.set(note, {
            partId: part.id,
            voice,
            slot,
            pitch: pitch ? pitchName(pitch) : slot.pitch,
          });
        }
      }
    }
  }
  return map;
}

/** The editor's defaults: first part with a lyric, its voice with most lyrics, verse 1. */
export function defaultPartIndex(parts: LyricPart[]): number {
  const index = parts.findIndex((p) => p.voices.some((v) => v.lyricCount > 0));
  return index >= 0 ? index : 0;
}

/** The voice with the most lyrics (ties: the lowest voice number), if the part has any. */
export function defaultVoice(part: LyricPart | undefined): LyricVoice | undefined {
  let best: LyricVoice | undefined;
  for (const voice of part?.voices ?? []) {
    if (!best || voice.lyricCount > best.lyricCount) best = voice;
  }
  return best;
}

/** Verse 1 if the voice has it, else its lowest verse. */
export function defaultVerse<T extends Pick<LyricVoice, 'verses'>>(voice: T | undefined): string {
  const verses = voice?.verses ?? ['1'];
  return verses.includes('1') ? '1' : verses[0];
}

/** The field's text for a lyric: its text plus `-` when the word continues. */
export function displayValue(lyric: Element | undefined): string {
  if (!lyric) return '';
  const syllabic = lyricSyllabic(lyric);
  return lyricText(lyric) + (syllabic === 'begin' || syllabic === 'middle' ? '-' : '');
}

/**
 * Parses a field: trimmed; trailing hyphens mean the word continues, a leading hyphen is
 * ignored. Undefined when no text is left (the slot has no lyric).
 */
export function parseValue(value: string): LyricValue | undefined {
  const trimmed = value.trim();
  const withoutTrailing = trimmed.replace(/-+$/, '');
  const text = withoutTrailing.replace(/^-+/, '').trim();
  if (text === '') return undefined;
  return { text, continues: withoutTrailing !== trimmed };
}

/** Syllabic of each lyric of a chain, from whether each one continues its word. */
export function deriveSyllabic(continues: boolean[]): Syllabic[] {
  return continues.map((next, i) => {
    const open = i > 0 && continues[i - 1];
    if (open) return next ? 'middle' : 'end';
    return next ? 'begin' : 'single';
  });
}

function createIn(doc: Document, name: string, text?: string): Element {
  const el = doc.createElementNS(doc.documentElement.namespaceURI, name);
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Replaces the lyric's syllabic, text and elision with one `<syllabic>` and one `<text>`, first. */
function rewriteLyric(lyric: Element, text: string, syllabic: Syllabic): void {
  const doc = lyric.ownerDocument;
  for (const child of Array.from(lyric.children)) {
    if (['syllabic', 'text', 'elision'].includes(child.localName)) child.remove();
  }
  const before = lyric.firstChild;
  lyric.insertBefore(createIn(doc, 'syllabic', syllabic), before);
  lyric.insertBefore(createIn(doc, 'text', text), before);
}

/**
 * Adds a `<lyric number>` to a note: after its lyrics of lower verse numbers and before its
 * higher ones, else before `<play>`/`<listen>`, else last.
 */
function insertLyric(note: Element, verse: string, text: string, syllabic: Syllabic): void {
  const doc = note.ownerDocument;
  const lyric = createIn(doc, 'lyric');
  lyric.setAttribute('number', verse);
  lyric.append(createIn(doc, 'syllabic', syllabic), createIn(doc, 'text', text));
  const lyrics = childElements(note, 'lyric');
  const children = Array.from(note.children);
  const reference =
    lyrics.length > 0
      ? (lyrics.find((l) => compareNumbers(lyricVerse(l), verse) > 0) ??
        lyrics[lyrics.length - 1].nextElementSibling)
      : children.find((c) => c.localName === 'play' || c.localName === 'listen');
  note.insertBefore(lyric, reference ?? null);
}

/** Removes the slot's lyrics with text for the verse (from every note of a chord). */
function removeLyric(slot: LyricSlot, verse: string): void {
  for (const note of slot.notes) {
    for (const lyric of childElements(note, 'lyric')) {
      if (lyricVerse(lyric) === verse && lyricText(lyric) !== '') lyric.remove();
    }
  }
}

/** Applies one chain's values (one per slot) to the document; only changed lyrics are written. */
function applyChain(slots: LyricSlot[], verse: string, values: string[]): void {
  const parsed = values.map(parseValue);
  const withLyric = parsed.flatMap((value, i) => (value ? [{ value, slot: slots[i] }] : []));
  const syllabics = deriveSyllabic(withLyric.map(({ value }) => value.continues));
  withLyric.forEach(({ value, slot }, i) => {
    const lyric = slotLyric(slot, verse);
    if (!lyric) insertLyric(slot.notes[0], verse, value.text, syllabics[i]);
    else if (lyricText(lyric) !== value.text || lyricSyllabic(lyric) !== syllabics[i]) {
      rewriteLyric(lyric, value.text, syllabics[i]);
    }
  });
  parsed.forEach((value, i) => {
    if (!value) removeLyric(slots[i], verse);
  });
}

/**
 * Applies the editor's fields to the document in place. A field equal to the slot's current
 * display value is no change; chains (part, voice, verse) with no changed field are untouched.
 */
export function applyLyricEdits(doc: Document, edits: LyricEdit[]): void {
  const parts = readLyricChains(doc);
  const chains = new Map<string, { slots: LyricSlot[]; verse: string; values: string[] }>();
  for (const edit of edits) {
    const slots = parts
      .find((p) => p.id === edit.partId)
      ?.voices.find((v) => v.voice === edit.voice)?.slots;
    const slot = slots?.[edit.slot];
    if (!slots || !slot || edit.value === displayValue(slotLyric(slot, edit.verse))) continue;
    const key = JSON.stringify([edit.partId, edit.voice, edit.verse]);
    let chain = chains.get(key);
    if (!chain) {
      chain = {
        slots,
        verse: edit.verse,
        values: slots.map((s) => displayValue(slotLyric(s, edit.verse))),
      };
      chains.set(key, chain);
    }
    chain.values[edit.slot] = edit.value;
  }
  for (const { slots, verse, values } of chains.values()) applyChain(slots, verse, values);
}

/** VC-042: true when a field holds no syllable (blank, spaces, `-` alone). */
export const isEmptyValue = (value: string) => parseValue(value) === undefined;

/**
 * VC-042: moves the values from slot `from` on one slot later (`1`) or earlier (`-1`), verbatim,
 * gaps included. Undefined when not possible: a syllable would be overwritten or dropped, there
 * is nothing to move, or there is no slot to move onto.
 */
export function shiftValues(
  values: string[],
  from: number,
  direction: -1 | 1,
): string[] | undefined {
  const n = values.length;
  if (!Number.isInteger(from) || from < 0 || from >= n) return undefined;
  if (values.slice(from).every(isEmptyValue)) return undefined;
  if (direction === 1) {
    if (!isEmptyValue(values[n - 1])) return undefined;
    return [...values.slice(0, from), '', ...values.slice(from, n - 1)];
  }
  if (from === 0 || !isEmptyValue(values[from - 1])) return undefined;
  return [...values.slice(0, from - 1), ...values.slice(from), ''];
}
