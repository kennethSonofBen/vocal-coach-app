import type { Part, Score } from './types.ts';
import { partVoices, selectNotes } from './voices.ts';

/** Each of the two voices needs more than this share of the part's notes for the part to split. */
export const MIN_VOICE_SHARE = 0.2;

/** Number of distinct voices a part needs to be split. */
const SPLIT_VOICE_COUNT = 2;

const SATB_NAMES = ['Soprano', 'Alto', 'Tenor', 'Bass'] as const;

const GENERIC_NAME = /^(voice|voice \d+|part|part \d+|staff \d+|p\d+)$/i;

/** True for names that say nothing about the singer, e.g. "", "Voice", "Part 2", "P1". */
export function isGenericPartName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed === '' || GENERIC_NAME.test(trimmed);
}

const VOICE_TOKENS: Record<string, string> = {
  s: 'Soprano',
  sop: 'Soprano',
  soprano: 'Soprano',
  a: 'Alto',
  alt: 'Alto',
  alto: 'Alto',
  t: 'Tenor',
  ten: 'Tenor',
  tenor: 'Tenor',
  b: 'Bass',
  bass: 'Bass',
};

const TOKEN_SEPARATOR = /(?:[\s./&,+]|\band\b)+/i;

/** The two voice names of a paired part name like "S. A." or "Tenor/Bass", else `undefined`. */
export function pairedVoiceNames(name: string): [string, string] | undefined {
  const tokens = name.split(TOKEN_SEPARATOR).filter((t) => t !== '');
  if (tokens.length !== 2) return undefined;
  const names = tokens.map((t) => VOICE_TOKENS[t.toLowerCase()]);
  if (names[0] === undefined || names[1] === undefined) return undefined;
  return [names[0], names[1]];
}

/** The voices of `part` as [upper, lower] when it splits, else `undefined`. */
export function splitVoicesOf(part: Part): [string, string] | undefined {
  const voices = partVoices(part);
  if (voices.length !== SPLIT_VOICE_COUNT) return undefined;
  const staff = part.notes[0].staff;
  if (!part.notes.every((n) => n.staff === staff)) return undefined;
  const total = part.notes.length;
  if (voices.some((v) => v.noteCount <= MIN_VOICE_SHARE * total)) return undefined;
  const upper = voices.find((v) => v.position === 'upper');
  const lower = voices.find((v) => v.position === 'lower');
  if (!upper || !lower) return undefined;
  return [upper.voice, lower.voice];
}

const meanMidi = (part: Part) => part.notes.reduce((sum, n) => sum + n.midi, 0) / part.notes.length;

/**
 * Replaces each part that has two voices on one staff (see `splitVoicesOf`) by two parts, the
 * upper voice first. Returns the same object when no part splits.
 */
export function splitVoiceParts(score: Score): Score {
  const splits = score.parts.map(splitVoicesOf);
  if (splits.every((s) => s === undefined)) return score;

  const satb =
    score.parts.length === 2 &&
    splits.every((s) => s !== undefined) &&
    score.parts.every((p) => isGenericPartName(p.name)) &&
    meanMidi(score.parts[0]) >= meanMidi(score.parts[1]);

  const halfNames = (part: Part, index: number): [string, string] => {
    if (satb) return [SATB_NAMES[index * 2], SATB_NAMES[index * 2 + 1]];
    const paired = pairedVoiceNames(part.name);
    if (paired) return paired;
    const base = isGenericPartName(part.name) ? `Part ${index + 1}` : part.name;
    return [`${base} (upper)`, `${base} (lower)`];
  };

  const usedIds = new Set(score.parts.filter((_, i) => !splits[i]).map((p) => p.id));
  const uniqueId = (wanted: string): string => {
    let id = wanted;
    for (let n = 2; usedIds.has(id); n++) id = `${wanted}~${n}`;
    usedIds.add(id);
    return id;
  };

  const parts = score.parts.flatMap((part, index): Part[] => {
    const split = splits[index];
    if (!split) return [part];
    const names = halfNames(part, index);
    return split.map((voice, k) => ({
      id: uniqueId(`${part.id}~${voice}`),
      name: names[k],
      notes: selectNotes(part, voice),
    }));
  });

  return { ...score, parts };
}
