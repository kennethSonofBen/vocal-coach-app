import { describe, expect, it } from 'vitest';
import type { Note } from '../score/types.ts';
import { firstNote } from './firstNote.ts';

const note = (
  midi: number,
  startQuarter: number,
  durationQuarter: number,
  chord = false,
): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord,
  lyrics: [],
});

describe('firstNote', () => {
  it('G3 at quarter 0 → G3', () => {
    expect(firstNote([note(55, 0, 1), note(60, 1, 1)], 0)?.midi).toBe(55);
  });

  it('a rest, then E4 at quarter 2 → E4', () => {
    expect(firstNote([note(64, 2, 1), note(67, 3, 1)], 0)?.midi).toBe(64);
  });

  it('from quarter 4, a note held from 2 to 6 counts', () => {
    const held = note(60, 2, 4);
    expect(firstNote([note(55, 0, 2), held, note(64, 6, 1)], 4)).toBe(held);
  });

  it('a chord C4+E4 at 0 (C4 main) → C4', () => {
    expect(firstNote([note(60, 0, 1), note(64, 0, 1, true)], 0)?.midi).toBe(60);
  });

  it('ties go to the earliest note in array order', () => {
    expect(firstNote([note(64, 2, 1), note(60, 2, 1)], 0)?.midi).toBe(64);
  });

  it('a held note and a later-listed note starting at fromQuarter tie; array order wins', () => {
    expect(firstNote([note(60, 2, 4), note(64, 4, 1)], 4)?.midi).toBe(60);
  });

  it('skips notes that end at or before fromQuarter and zero-length notes', () => {
    expect(firstNote([note(55, 0, 2), note(62, 3, 0), note(64, 3, 1)], 2)?.midi).toBe(64);
  });

  it('toQuarter before every note → undefined', () => {
    expect(firstNote([note(64, 2, 1)], 0, 2)).toBeUndefined();
  });

  it('notes starting before toQuarter still count', () => {
    expect(firstNote([note(64, 1, 4)], 0, 2)?.midi).toBe(64);
  });

  it('no matching note → undefined', () => {
    expect(firstNote([], 0)).toBeUndefined();
    expect(firstNote([note(55, 0, 1)], 4)).toBeUndefined();
  });
});
