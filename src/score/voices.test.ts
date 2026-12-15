import { describe, expect, it } from 'vitest';
import type { Note, Part } from './types.ts';
import { partVoices, selectNotes, voiceLabel } from './voices.ts';

const note = (midi: number, voice: string, startQuarter = 0, chord = false): Note => ({
  midi,
  startQuarter,
  durationQuarter: 1,
  measureIndex: 0,
  voice,
  staff: 1,
  chord,
  lyrics: [],
});
const part = (notes: Note[]): Part => ({ id: 'P', name: 'Choir', notes });

describe('partVoices', () => {
  it('gives [] for no notes and one entry without position for a single voice', () => {
    expect(partVoices(part([]))).toEqual([]);
    expect(partVoices(part([note(60, '1'), note(67, '1')]))).toEqual([
      { voice: '1', noteCount: 2, low: 60, high: 67, position: undefined },
    ]);
  });

  it('sorts numeric voices by number, then non-numeric alphabetically', () => {
    const notes = ['b', '10', '2', 'a', '1'].map((v) => note(60, v));
    expect(partVoices(part(notes)).map((v) => v.voice)).toEqual(['1', '2', '10', 'a', 'b']);
  });

  it('marks the highest mean upper and the lowest lower', () => {
    const v = partVoices(part([note(72, '1'), note(69, '2'), note(74, '1'), note(71, '2')]));
    expect(v.map((i) => i.position)).toEqual(['upper', 'lower']);
    const swapped = partVoices(part([note(60, '1'), note(72, '2')]));
    expect(swapped.map((i) => i.position)).toEqual(['lower', 'upper']);
    const three = partVoices(part([note(60, '1'), note(72, '2'), note(66, '3')]));
    expect(three.map((i) => i.position)).toEqual(['lower', 'upper', undefined]);
  });

  it('on equal means the earlier voice is upper', () => {
    const v = partVoices(part([note(60, '2'), note(60, '1')]));
    expect(v.map((i) => [i.voice, i.position])).toEqual([
      ['1', 'upper'],
      ['2', 'lower'],
    ]);
  });
});

describe('selectNotes', () => {
  const notes = [note(72, '1'), note(76, '1', 0, true), note(69, '2'), note(74, '1', 1)];
  const p = part(notes);

  it('returns the same array without a voice', () => {
    expect(selectNotes(p)).toBe(notes);
  });

  it('keeps only the voice, in order, chord notes included', () => {
    expect(selectNotes(p, '1')).toEqual([notes[0], notes[1], notes[3]]);
    expect(selectNotes(p, '2')).toEqual([notes[2]]);
    expect(selectNotes(p, '9')).toEqual([]);
  });
});

describe('voiceLabel', () => {
  it('shows position, count and range', () => {
    expect(voiceLabel({ voice: '1', noteCount: 12, low: 60, high: 79, position: 'upper' })).toBe(
      'Voice 1 (upper): 12 notes, C4–G5',
    );
    expect(voiceLabel({ voice: '2', noteCount: 1, low: 57, high: 57, position: 'lower' })).toBe(
      'Voice 2 (lower): 1 note, A3–A3',
    );
    expect(voiceLabel({ voice: '3', noteCount: 4, low: 64, high: 69, position: undefined })).toBe(
      'Voice 3: 4 notes, E4–A4',
    );
  });
});

describe('VC-017 AC voice helpers: extra cases', () => {
  it('partVoices reports count, low and high per voice', () => {
    const v = partVoices(part([note(72, '1'), note(69, '2'), note(74, '1'), note(67, '2')]));
    expect(v).toEqual([
      { voice: '1', noteCount: 2, low: 72, high: 74, position: 'upper' },
      { voice: '2', noteCount: 2, low: 67, high: 69, position: 'lower' },
    ]);
  });

  it('a part with only voice "1" gives one entry', () => {
    expect(partVoices(part([note(60, '1')]))).toHaveLength(1);
  });

  it('three voices with equal means: first is upper, last is lower, middle undefined', () => {
    const v = partVoices(part([note(64, '3'), note(64, '1'), note(64, '2')]));
    expect(v.map((i) => [i.voice, i.position])).toEqual([
      ['1', 'upper'],
      ['2', undefined],
      ['3', 'lower'],
    ]);
  });

  it('position uses the mean, not the highest note', () => {
    // Voice 1 reaches higher (C6) but its mean (C4..C6 → C5=72) is below voice 2 (all D5=74).
    const v = partVoices(part([note(48, '1'), note(96, '1'), note(74, '2'), note(74, '2')]));
    expect(v.map((i) => i.position)).toEqual(['lower', 'upper']);
  });

  it('selectNotes keeps the original interleaved order', () => {
    const notes = [note(60, '2', 0), note(72, '1', 0), note(62, '2', 1), note(74, '1', 1)];
    expect(selectNotes(part(notes), '2')).toEqual([notes[0], notes[2]]);
    expect(selectNotes(part([]), '1')).toEqual([]);
  });
});
