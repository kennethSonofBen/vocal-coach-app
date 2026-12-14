import { ScoreParseError } from './errors.ts';
import type { Lyric, Measure, Note, Part, Score, TempoMark, TimeSignature } from './types.ts';

const STEP_SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SYLLABIC = new Set(['single', 'begin', 'middle', 'end']);

/** A note or tempo whose position is still relative to its measure start (in quarters). */
interface RawNote extends Omit<Note, 'startQuarter'> {
  offsetQuarter: number;
}
interface RawTempo {
  measureIndex: number;
  offsetQuarter: number;
  bpm: number;
}
interface RawMeasure {
  number: string;
  durationQuarter: number;
  timeSignature?: TimeSignature;
}
interface RawPart {
  notes: RawNote[];
  measures: RawMeasure[];
  tempos: RawTempo[];
}

function childElements(el: Element, name: string): Element[] {
  return Array.from(el.children).filter((c) => c.localName === name);
}

function firstChild(el: Element, name: string): Element | undefined {
  return Array.from(el.children).find((c) => c.localName === name);
}

function childText(el: Element, name: string): string | undefined {
  const text = firstChild(el, name)?.textContent?.trim();
  return text ? text : undefined;
}

function childNumber(el: Element, name: string): number | undefined {
  const text = childText(el, name);
  if (text === undefined) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/** Sums a `<beats>` value such as "3" or "3+2". */
function parseBeats(text: string): number {
  return text.split('+').reduce((sum, part) => sum + (Number(part) || 0), 0);
}

function parseTimeSignature(attributes: Element): TimeSignature | undefined {
  const time = firstChild(attributes, 'time');
  if (!time) return undefined;
  const beats = childText(time, 'beats');
  const beatType = childNumber(time, 'beat-type');
  if (beats === undefined || beatType === undefined) return undefined;
  return { beats: parseBeats(beats), beatType };
}

/** Semitones to add to written pitch to get sounding pitch, from a `<transpose>` element. */
function parseTranspose(transpose: Element): number {
  const chromatic = childNumber(transpose, 'chromatic') ?? 0;
  const octaveChange = childNumber(transpose, 'octave-change') ?? 0;
  return chromatic + 12 * octaveChange;
}

/** Written pitch of a `<pitch>` element as a MIDI number, alter rounded to a semitone. */
export function pitchToMidi(step: string, octave: number, alter = 0): number {
  const semis = STEP_SEMITONES[step.toUpperCase()];
  if (semis === undefined)
    throw new ScoreParseError(`The score has an unknown note step "${step}".`);
  return (octave + 1) * 12 + semis + Math.round(alter);
}

function parseLyrics(note: Element): Lyric[] {
  const lyrics: Lyric[] = [];
  for (const lyric of childElements(note, 'lyric')) {
    const texts = childElements(lyric, 'text')
      .map((t) => t.textContent ?? '')
      .filter((t) => t !== '');
    if (texts.length === 0) continue;
    const entry: Lyric = { verse: lyric.getAttribute('number') || '1', text: texts.join(' ') };
    const syllabic = childText(lyric, 'syllabic');
    if (syllabic && SYLLABIC.has(syllabic)) entry.syllabic = syllabic as Lyric['syllabic'];
    lyrics.push(entry);
  }
  return lyrics;
}

function tieTypes(note: Element): Set<string> {
  return new Set(childElements(note, 'tie').map((t) => t.getAttribute('type') ?? ''));
}

function parsePart(part: Element): RawPart {
  const notes: RawNote[] = [];
  const measures: RawMeasure[] = [];
  const tempos: RawTempo[] = [];
  /** Open ties, keyed by voice and midi. */
  const openTies = new Map<string, RawNote>();
  let divisions = 1;
  let transpose = 0;

  childElements(part, 'measure').forEach((measure, measureIndex) => {
    // Position inside the measure, in divisions (exact integers for normal files).
    let pos = 0;
    let maxPos = 0;
    let lastStart = 0;
    let timeSignature: TimeSignature | undefined;
    const toQuarter = (d: number) => d / divisions;
    const move = (d: number) => {
      pos = Math.max(0, pos + d);
      maxPos = Math.max(maxPos, pos);
    };
    const addTempo = (sound: Element) => {
      const bpm = Number(sound.getAttribute('tempo'));
      if (sound.hasAttribute('tempo') && Number.isFinite(bpm) && bpm > 0) {
        tempos.push({ measureIndex, offsetQuarter: toQuarter(pos), bpm });
      }
    };

    for (const el of Array.from(measure.children)) {
      switch (el.localName) {
        case 'attributes': {
          const newDivisions = childNumber(el, 'divisions');
          if (newDivisions !== undefined && newDivisions > 0) {
            // Re-express the position in the new unit.
            const scale = newDivisions / divisions;
            pos *= scale;
            maxPos *= scale;
            lastStart *= scale;
            divisions = newDivisions;
          }
          timeSignature = parseTimeSignature(el) ?? timeSignature;
          const transposeEl = firstChild(el, 'transpose');
          if (transposeEl) transpose = parseTranspose(transposeEl);
          break;
        }
        case 'backup':
          move(-(childNumber(el, 'duration') ?? 0));
          break;
        case 'forward':
          move(childNumber(el, 'duration') ?? 0);
          break;
        case 'direction':
          for (const sound of Array.from(el.getElementsByTagName('sound'))) addTempo(sound);
          break;
        case 'sound':
          addTempo(el);
          break;
        case 'note': {
          if (firstChild(el, 'grace')) break;
          const isChord = !!firstChild(el, 'chord');
          const start = isChord ? lastStart : pos;
          const duration = childNumber(el, 'duration') ?? 0;
          if (!isChord) {
            lastStart = pos;
            move(duration);
          }
          const pitch = firstChild(el, 'pitch');
          if (!pitch || firstChild(el, 'cue') || firstChild(el, 'rest')) break;

          const step = childText(pitch, 'step') ?? '';
          const octave = childNumber(pitch, 'octave');
          if (octave === undefined) {
            throw new ScoreParseError('The score has a note without an octave.');
          }
          const midi = pitchToMidi(step, octave, childNumber(pitch, 'alter') ?? 0) + transpose;
          const voice = childText(el, 'voice') ?? '1';
          const durationQuarter = toQuarter(duration);
          const ties = tieTypes(el);
          const key = `${voice}|${midi}`;
          const open = openTies.get(key);

          if (ties.has('stop') && open) {
            open.durationQuarter += durationQuarter;
            if (!ties.has('start')) openTies.delete(key);
            break;
          }
          const note: RawNote = {
            midi,
            offsetQuarter: toQuarter(start),
            durationQuarter,
            measureIndex,
            voice,
            staff: childNumber(el, 'staff') ?? 1,
            chord: isChord,
            lyrics: parseLyrics(el),
          };
          notes.push(note);
          if (ties.has('start')) openTies.set(key, note);
          break;
        }
      }
    }

    measures.push({
      number: measure.getAttribute('number') ?? String(measureIndex + 1),
      durationQuarter: toQuarter(maxPos),
      timeSignature,
    });
  });

  return { notes, measures, tempos };
}

function partName(scorePart: Element, index: number): string {
  return (
    childText(scorePart, 'part-name') ??
    childText(scorePart, 'part-abbreviation') ??
    `Part ${index + 1}`
  );
}

/** Combines per-part measures into one measure list for the whole score. */
function buildMeasures(rawParts: RawPart[]): Measure[] {
  const count = Math.max(0, ...rawParts.map((p) => p.measures.length));
  const measures: Measure[] = [];
  let start = 0;
  let timeSignature: TimeSignature | undefined;
  for (let index = 0; index < count; index++) {
    const inParts = rawParts.map((p) => p.measures[index]).filter((m) => m !== undefined);
    const durationQuarter = Math.max(0, ...inParts.map((m) => m.durationQuarter));
    timeSignature = inParts.find((m) => m.timeSignature)?.timeSignature ?? timeSignature;
    measures.push({
      index,
      number: inParts[0]?.number ?? String(index + 1),
      startQuarter: start,
      durationQuarter,
      timeSignature,
    });
    start += durationQuarter;
  }
  return measures;
}

function buildTempos(rawParts: RawPart[], measures: Measure[]): TempoMark[] {
  const all = rawParts
    .flatMap((p) => p.tempos)
    .map((t) => ({
      startQuarter: measures[t.measureIndex].startQuarter + t.offsetQuarter,
      bpm: t.bpm,
    }));
  const sorted = all
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.startQuarter - b.t.startQuarter || a.i - b.i)
    .map(({ t }) => t);
  return sorted.filter((t, i) => i === 0 || t.startQuarter !== sorted[i - 1].startQuarter);
}

function compareNotes(a: Note, b: Note): number {
  return a.startQuarter - b.startQuarter || b.midi - a.midi;
}

/** Parses a partwise MusicXML document into a `Score`. Throws `ScoreParseError` on bad input. */
export function parseMusicXml(xml: string): Score {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || !doc.documentElement) {
    throw new ScoreParseError('This file is not a valid MusicXML file.');
  }
  const root = doc.documentElement;
  if (root.localName === 'score-timewise') {
    throw new ScoreParseError('Cannot open this score: timewise MusicXML is not supported.');
  }
  if (root.localName !== 'score-partwise') {
    throw new ScoreParseError('Cannot open this file: it is not a MusicXML score.');
  }

  const partList = firstChild(root, 'part-list');
  const scoreParts = partList ? childElements(partList, 'score-part') : [];
  if (scoreParts.length === 0) {
    throw new ScoreParseError('This score contains no parts.');
  }

  const partElements = childElements(root, 'part');
  const rawParts = scoreParts.map((sp) => {
    const id = sp.getAttribute('id') ?? '';
    const el = partElements.find((p) => p.getAttribute('id') === id);
    return el ? parsePart(el) : { notes: [], measures: [], tempos: [] };
  });

  const measures = buildMeasures(rawParts);
  const parts: Part[] = scoreParts.map((sp, i) => ({
    id: sp.getAttribute('id') ?? `P${i + 1}`,
    name: partName(sp, i),
    notes: rawParts[i].notes
      .map(({ offsetQuarter, ...rest }) => ({
        ...rest,
        startQuarter: measures[rest.measureIndex].startQuarter + offsetQuarter,
      }))
      .sort(compareNotes),
  }));

  const work = firstChild(root, 'work');
  const title = (work && childText(work, 'work-title')) ?? childText(root, 'movement-title');

  return { title, parts, measures, tempos: buildTempos(rawParts, measures) };
}
