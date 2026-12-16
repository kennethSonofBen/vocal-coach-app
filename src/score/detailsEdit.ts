// VC-044: the part names and tempo marks of a scan, read from and written to its MusicXML DOM.
import { parseMusicXmlDocument, readTempoSounds } from './parseMusicXml.ts';
import { splitVoiceParts } from './splitVoices.ts';
import type { Score } from './types.ts';

/** A written part (`<score-part>`) and the name the parser shows for it. */
export interface DetailPart {
  id: string;
  /** The parser's name with runs of whitespace shown as one space. */
  name: string;
}

/** One tempo mark: every `<sound tempo>` the parser dedupes into one `TempoMark`. */
export interface TempoField {
  /** The field's accessible name, e.g. "BPM from bar 1" or "BPM from bar 3 (2)". */
  label: string;
  startQuarter: number;
  bpm: number;
  sounds: Element[];
}

export interface ScoreDetails {
  /** The parsed score (not split), for the "Listed as" preview. */
  score: Score;
  parts: DetailPart[];
  /** In score order; empty when the score has no tempo mark. */
  marks: TempoField[];
  /** The label of the single field shown when there is no mark. */
  newMarkLabel: string;
}

/** The changes to write; only changed names and marks are listed. */
export interface DetailEdits {
  /** New names by part index. */
  names: { part: number; name: string }[];
  /** New BPMs by mark index. When the score has no mark, mark 0 inserts one. */
  tempos: { mark: number; bpm: number }[];
}

export const MIN_BPM = 20;
export const MAX_BPM = 400;
const BPM_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;

/** Quarters per beat unit (before dots). */
const BEAT_UNIT_QUARTERS: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
};

const childElements = (el: Element, name: string) =>
  Array.from(el.children).filter((c) => c.localName === name);

/** Runs of whitespace as one space, trimmed. */
export const collapseSpaces = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The name a field stands for: the typed value collapsed, or the shown name when blank. */
export function nameValue(typed: string, shown: string): string {
  return collapseSpaces(typed) || shown;
}

/** True when the typed BPM can be saved: unchanged, or a number of 20 to 400 (2 decimals). */
export function isValidBpm(typed: string, shown: string): boolean {
  const value = typed.trim();
  if (value === shown) return true;
  if (!BPM_PATTERN.test(value)) return false;
  const bpm = Number(value);
  return bpm >= MIN_BPM && bpm <= MAX_BPM;
}

/** The new BPM of a field, or undefined when it is unchanged or invalid. */
export function bpmChange(typed: string, shown: string): number | undefined {
  const value = typed.trim();
  return value !== shown && isValidBpm(typed, shown) ? Number(value) : undefined;
}

/** Field labels for marks in the given printed bars: the k-th mark of a bar (k ≥ 2) gets "(k)". */
export function tempoLabels(bars: string[]): string[] {
  return bars.map((bar, i) => {
    const k = bars.slice(0, i).filter((b) => b === bar).length + 1;
    return k === 1 ? `BPM from bar ${bar}` : `BPM from bar ${bar} (${k})`;
  });
}

/**
 * The `<per-minute>` for `bpm` quarters per minute in a metronome of `beatUnit` with `dots`
 * dots, rounded to 2 decimals; undefined for an unknown beat unit.
 */
export function perMinuteFor(bpm: number, beatUnit: string, dots: number): number | undefined {
  const quarters = BEAT_UNIT_QUARTERS[beatUnit.trim()];
  if (quarters === undefined) return undefined;
  const q = quarters * 1.5 ** dots;
  return Math.round((bpm / q) * 100) / 100;
}

/** Reads the parts and tempo marks shown in the dialog. Throws `ScoreParseError`. */
export function readScoreDetails(doc: Document): ScoreDetails {
  const score = parseMusicXmlDocument(doc);
  const parts = score.parts.map((p) => ({ id: p.id, name: collapseSpaces(p.name) }));
  const groups: { startQuarter: number; measureIndex: number; bpm: number; sounds: Element[] }[] =
    [];
  for (const t of readTempoSounds(doc)) {
    const last = groups[groups.length - 1];
    if (last && last.startQuarter === t.startQuarter) last.sounds.push(t.sound);
    else groups.push({ ...t, sounds: [t.sound] });
  }
  const barOf = (index: number) => score.measures[index]?.number ?? String(index + 1);
  const labels = tempoLabels(groups.map((g) => barOf(g.measureIndex)));
  const marks = groups.map(({ startQuarter, bpm, sounds }, i) => ({
    label: labels[i],
    startQuarter,
    bpm,
    sounds,
  }));
  return { score, parts, marks, newMarkLabel: tempoLabels([barOf(0)])[0] };
}

/**
 * The listed parts' names for each written part when the parts are named `names` (by index):
 * the result of `splitVoiceParts`, grouped by the written part they come from.
 */
export function listedNames(score: Score, names: string[]): string[][] {
  const renamed = { ...score, parts: score.parts.map((p, i) => ({ ...p, name: names[i] })) };
  const listed = splitVoiceParts(renamed).parts;
  return score.parts.map((p) =>
    listed.filter((l) => l.id === p.id || l.id.startsWith(`${p.id}~`)).map((l) => l.name),
  );
}

const create = (doc: Document, name: string) =>
  doc.createElementNS(doc.documentElement.namespaceURI, name);

/** Sets the `<part-name>` of a `<score-part>`, creating it when missing. */
export function writePartName(scorePart: Element, name: string): void {
  const existing = childElements(scorePart, 'part-name')[0];
  if (existing) {
    existing.textContent = name;
  } else {
    const el = create(scorePart.ownerDocument, 'part-name');
    el.textContent = name;
    const before = Array.from(scorePart.children).filter(
      (c) => c.localName === 'identification' || c.localName === 'part-link',
    );
    const after = before[before.length - 1];
    scorePart.insertBefore(el, after ? after.nextSibling : scorePart.firstChild);
  }
  for (const display of childElements(scorePart, 'part-name-display')) display.remove();
}

/** Rewrites the metronome of the `<direction>` holding `sound`, when it is a simple one. */
function writeMetronome(sound: Element, bpm: number): void {
  const direction = sound.parentElement;
  if (direction?.localName !== 'direction') return;
  const metronomes = childElements(direction, 'direction-type').flatMap((t) =>
    childElements(t, 'metronome'),
  );
  if (metronomes.length !== 1) return;
  const units = childElements(metronomes[0], 'beat-unit');
  const perMinute = childElements(metronomes[0], 'per-minute');
  if (units.length !== 1 || perMinute.length !== 1) return;
  const current = (perMinute[0].textContent ?? '').trim();
  if (current === '' || !Number.isFinite(Number(current))) return;
  const dots = childElements(metronomes[0], 'beat-unit-dot').length;
  const value = perMinuteFor(bpm, units[0].textContent ?? '', dots);
  if (value !== undefined) perMinute[0].textContent = String(value);
}

/** Sets every sound of a mark (and its simple metronome) to `bpm`. */
export function writeMark(sounds: Element[], bpm: number): void {
  for (const sound of sounds) {
    sound.setAttribute('tempo', String(bpm));
    writeMetronome(sound, bpm);
  }
}

/** Inserts a quarter-note metronome mark at the start of the first part's first measure. */
export function insertMark(doc: Document, bpm: number): void {
  const root = doc.documentElement;
  const part = childElements(root, 'part')[0];
  const measure = part && childElements(part, 'measure')[0];
  if (!measure) return;
  const el = (name: string, ...children: (Element | string)[]) => {
    const e = create(doc, name);
    e.append(...children);
    return e;
  };
  const sound = el('sound');
  sound.setAttribute('tempo', String(bpm));
  const direction = el(
    'direction',
    el(
      'direction-type',
      el('metronome', el('beat-unit', 'quarter'), el('per-minute', String(bpm))),
    ),
    sound,
  );
  direction.setAttribute('placement', 'above');
  const first = Array.from(measure.children).find((c) =>
    ['note', 'backup', 'forward', 'direction'].includes(c.localName),
  );
  measure.insertBefore(direction, first ?? null);
}

/** Writes the edits into `doc` in place. Throws `ScoreParseError` when the score can't be read. */
export function applyDetailEdits(doc: Document, edits: DetailEdits): void {
  const { marks } = readScoreDetails(doc);
  const partList = childElements(doc.documentElement, 'part-list')[0];
  const scoreParts = partList ? childElements(partList, 'score-part') : [];
  for (const { part, name } of edits.names) {
    if (scoreParts[part]) writePartName(scoreParts[part], name);
  }
  for (const { mark, bpm } of edits.tempos) {
    if (marks[mark]) writeMark(marks[mark].sounds, bpm);
    else if (marks.length === 0 && mark === 0) insertMark(doc, bpm);
  }
}
