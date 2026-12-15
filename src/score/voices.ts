import { midiToNoteName } from '../audio/notes.ts';
import type { Note, Part } from './types.ts';

export interface VoiceInfo {
  voice: string;
  noteCount: number;
  low: number;
  high: number;
  /** By mean pitch, when the part has 2 or more voices: highest is upper, lowest is lower. */
  position: 'upper' | 'lower' | undefined;
}

const isNumeric = (voice: string) => /^\d+$/.test(voice);

/** Numeric voices in number order, then non-numeric ones alphabetically. */
function compareVoices(a: string, b: string): number {
  const an = isNumeric(a);
  const bn = isNumeric(b);
  if (an && bn) return Number(a) - Number(b) || (a < b ? -1 : a > b ? 1 : 0);
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** One entry per distinct `note.voice` of the part, sorted by voice. */
export function partVoices(part: Pick<Part, 'notes'>): VoiceInfo[] {
  const byVoice = new Map<string, number[]>();
  for (const note of part.notes) {
    const midis = byVoice.get(note.voice);
    if (midis) midis.push(note.midi);
    else byVoice.set(note.voice, [note.midi]);
  }
  const voices = [...byVoice.keys()].sort(compareVoices);
  const infos = voices.map((voice) => {
    const midis = byVoice.get(voice) ?? [];
    return {
      info: {
        voice,
        noteCount: midis.length,
        low: Math.min(...midis),
        high: Math.max(...midis),
        position: undefined,
      } as VoiceInfo,
      mean: midis.reduce((sum, m) => sum + m, 0) / midis.length,
    };
  });
  if (infos.length >= 2) {
    // On equal means the earlier voice is upper and the later one is lower.
    let upper = infos[0];
    let lower = infos[infos.length - 1];
    for (const entry of infos) {
      if (entry.mean > upper.mean) upper = entry;
    }
    for (const entry of [...infos].reverse()) {
      if (entry.mean < lower.mean) lower = entry;
    }
    upper.info.position = 'upper';
    lower.info.position = 'lower';
  }
  return infos.map((entry) => entry.info);
}

/** The notes of one voice (in score order), or all notes (same array) when `voice` is undefined. */
export function selectNotes(part: Pick<Part, 'notes'>, voice?: string): Note[] {
  if (voice === undefined) return part.notes;
  return part.notes.filter((note) => note.voice === voice);
}

/** Label for the voice picker, e.g. "Voice 1 (upper): 12 notes, C4–G5". */
export function voiceLabel(info: VoiceInfo): string {
  const position = info.position ? ` (${info.position})` : '';
  const notes = `${info.noteCount} ${info.noteCount === 1 ? 'note' : 'notes'}`;
  return `Voice ${info.voice}${position}: ${notes}, ${midiToNoteName(info.low)}–${midiToNoteName(info.high)}`;
}
