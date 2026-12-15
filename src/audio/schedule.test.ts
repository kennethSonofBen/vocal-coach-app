import { describe, expect, it } from 'vitest';
import type { Note } from '../score/types.ts';
import { playbackEndQuarter, scheduleNotes } from './schedule.ts';
import { buildTempoMap } from './tempoMap.ts';

const note = (midi: number, startQuarter: number, durationQuarter: number, voice = '1'): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice,
  staff: 1,
  chord: false,
  lyrics: [],
});
const sixty = buildTempoMap([{ startQuarter: 0, bpm: 60 }]);
const sixtyThen120 = buildTempoMap([
  { startQuarter: 0, bpm: 60 },
  { startQuarter: 4, bpm: 120 },
]);
const from0 = { fromQuarter: 0, rate: 1 };

describe('AC schedule: one entry per note, sorted', () => {
  it('returns midi, frequency, startSec, endSec and noteIndex, sorted by startSec', () => {
    const notes = [note(64, 2, 1), note(69, 0, 1), note(60, 1, 1)];
    const result = scheduleNotes(notes, sixty, from0);
    expect(result).toHaveLength(3);
    expect(result.map((n) => n.noteIndex)).toEqual([1, 2, 0]);
    expect(result.map((n) => n.startSec)).toEqual([0, 1, 2]);
    expect(result[0]).toEqual({
      midi: 69,
      frequency: 440,
      startSec: 0,
      endSec: 0.95,
      noteIndex: 1,
    });
    expect(result[1].frequency).toBeCloseTo(261.6256, 3); // C4
    expect(result[2].frequency).toBeCloseTo(329.6276, 3); // E4
  });

  it('returns [] for no notes', () => {
    expect(scheduleNotes([], sixty, from0)).toEqual([]);
  });

  it('rate 0.5 doubles the times', () => {
    const [a, b] = scheduleNotes([note(60, 0, 1), note(62, 2, 1)], sixty, {
      fromQuarter: 0,
      rate: 0.5,
    });
    expect(b.startSec).toBe(4);
    expect(a.endSec).toBeCloseTo(2 - 0.05, 9);
  });
});

describe('AC schedule: chords and voices', () => {
  it('includes every chord note and every voice', () => {
    const notes = [note(60, 0, 1), { ...note(64, 0, 1), chord: true }, note(48, 0, 2, '2')];
    const result = scheduleNotes(notes, sixty, from0);
    expect(result).toHaveLength(3);
    expect(result.map((n) => n.startSec)).toEqual([0, 0, 0]);
    expect(result.map((n) => n.midi).sort()).toEqual([48, 60, 64]);
  });
});

describe('AC schedule: fromQuarter', () => {
  const notes = [note(60, 0, 4), note(61, 2, 1.5), note(62, 3, 2), note(64, 6, 1)];
  const result = scheduleNotes(notes, sixty, { fromQuarter: 4, rate: 1 });

  it('skips notes that end at or before fromQuarter', () => {
    expect(result.map((n) => n.midi)).toEqual([62, 64]);
  });

  it('clips a note sounding across fromQuarter: starts at 0, ends at quarter 5', () => {
    expect(result[0].startSec).toBe(0);
    expect(result[0].noteIndex).toBe(2);
    expect(result[0].endSec).toBeCloseTo(1 - 0.05, 9); // quarter 5 = 1 s after quarter 4
  });

  it('a note starting at quarter 6 at 60 BPM starts at 2 s', () => {
    expect(result[1].startSec).toBe(2);
  });

  it('a fromQuarter past every note gives []', () => {
    expect(scheduleNotes(notes, sixty, { fromQuarter: 7, rate: 1 })).toEqual([]);
  });
});

describe('AC schedule: shortened end (gap)', () => {
  it('long notes lose 0.05 s', () => {
    const [n] = scheduleNotes([note(60, 0, 2)], sixty, from0);
    expect(n.endSec).toBeCloseTo(1.95, 9);
  });

  it('short notes lose 10% of their length', () => {
    const [n] = scheduleNotes([note(60, 0, 0.25)], sixty, from0); // 0.25 s
    expect(n.endSec).toBeCloseTo(0.225, 9);
  });

  it('repeated notes of the same pitch are separated', () => {
    const [a, b] = scheduleNotes([note(60, 0, 1), note(60, 1, 1)], sixty, from0);
    expect(a.endSec).toBeLessThan(b.startSec);
  });

  it('honours a tempo change inside a note', () => {
    // Start 3 (3 s), end 5: 4 s + 1 quarter at 120 BPM = 4.5 s.
    const [n] = scheduleNotes([note(60, 3, 2)], sixtyThen120, from0);
    expect(n.startSec).toBe(3);
    expect(n.endSec).toBeCloseTo(4.5 - 0.05, 9);
  });
});

describe('AC schedule: playbackEndQuarter', () => {
  it('is the largest note end, not the last note end', () => {
    const part = { id: 'P', name: 'P', notes: [note(60, 0, 6), note(62, 3, 2)] };
    expect(playbackEndQuarter(part)).toBe(6);
  });

  it('is 0 with no notes', () => {
    expect(playbackEndQuarter({ id: 'P', name: 'P', notes: [] })).toBe(0);
  });
});

describe('VC-017 AC schedule: playbackEndQuarter accepts Pick<Part, "notes">', () => {
  it('works on a bare { notes } object', () => {
    expect(playbackEndQuarter({ notes: [note(60, 1, 2), note(62, 0, 1)] })).toBe(3);
    expect(playbackEndQuarter({ notes: [] })).toBe(0);
  });
});

describe('VC-014 schedule: toQuarter', () => {
  it('skips notes starting at or after toQuarter and cuts notes crossing it', () => {
    const notes = [note(60, 0, 1), note(62, 1, 2), note(64, 2, 1), note(65, 3, 1)];
    const scheduled = scheduleNotes(notes, sixty, { fromQuarter: 0, rate: 1, toQuarter: 2 });
    expect(scheduled.map((n) => n.midi)).toEqual([60, 62]);
    // The cut note lasts 1 s, so its gap is min(0.05, 0.1 × 1).
    expect(scheduled[1].startSec).toBeCloseTo(1);
    expect(scheduled[1].endSec).toBeCloseTo(2 - 0.05);
  });

  it('applies the gap to the cut length', () => {
    const [cut] = scheduleNotes([note(60, 0, 4)], sixty, {
      fromQuarter: 0,
      rate: 1,
      toQuarter: 0.2,
    });
    expect(cut.endSec).toBeCloseTo(0.2 - 0.02);
  });
});
