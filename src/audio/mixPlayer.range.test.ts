// VC-014: the run end of `play(fromQuarter, toQuarter)`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note, Score } from '../score/types.ts';
import { FakeAudioContext } from '../test/fakeAudioContext.ts';
import { createMixPlayer, LEAD_SEC } from './mixPlayer.ts';
import { RELEASE_SEC } from './voiceTone.ts';

const note = (midi: number, startQuarter: number, durationQuarter: number): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** 60 BPM (1 quarter = 1 s). Mine: one note per quarter 0–7. Other: a held note 0–8. */
const score: Score = {
  parts: [
    { id: 'P1', name: 'Mine', notes: Array.from({ length: 8 }, (_, i) => note(60 + i, i, 1)) },
    { id: 'P2', name: 'Other', notes: [note(48, 0, 8)] },
  ],
  measures: [],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

const setup = () => {
  const ctx = new FakeAudioContext();
  const player = createMixPlayer(ctx, score, 'P1');
  const onEnded = vi.fn();
  player.onEnded = onEnded;
  /** Advances the audio clock and the timers together. */
  const advance = (sec: number) => {
    ctx.advance(sec);
    vi.advanceTimersByTime(sec * 1000);
  };
  return { ctx, player, onEnded, advance };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('VC-014 play(fromQuarter, toQuarter)', () => {
  it('schedules only notes before toQuarter, in every track, and cuts crossing notes', () => {
    const { ctx, player } = setup();
    player.play(2, 4);
    const freqs = ctx.noteOscillators().map((o) => Math.round(o.frequency.value));
    expect(freqs).toHaveLength(3); // mine 62, 63 and the cut held note
    const held = ctx.noteOscillators().find((o) => o.frequency.value < 200)!;
    expect(held.startTime).toBeCloseTo(LEAD_SEC, 9);
    expect(held.stopTime).toBeLessThan(LEAD_SEC + 2 + 0.5);
  });

  it('fires onEnded once at the range end, and clamps the position', () => {
    const { player, onEnded, advance } = setup();
    player.play(2, 4);
    advance(LEAD_SEC + 1.5);
    expect(player.positionQuarter()).toBeCloseTo(3.5, 6);
    expect(onEnded).not.toHaveBeenCalled();
    advance(0.6);
    expect(onEnded).toHaveBeenCalledTimes(1);
    advance(10);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('positionAtTime is undefined past the range end, also after the end', () => {
    const { player, advance } = setup();
    player.play(2, 4);
    expect(player.positionAtTime(LEAD_SEC + 1)).toBeCloseTo(3, 9);
    expect(player.positionAtTime(LEAD_SEC + 2.5)).toBeUndefined();
    advance(LEAD_SEC + 3);
    expect(player.isPlaying()).toBe(false);
    expect(player.positionAtTime(LEAD_SEC + 1)).toBeCloseTo(3, 9);
    expect(player.positionAtTime(LEAD_SEC + 2.5)).toBeUndefined();
  });

  it('keeps the range end across pause/resume and setRate', () => {
    const { ctx, player, onEnded, advance } = setup();
    player.play(2, 4);
    advance(LEAD_SEC + 0.5);
    player.pause();
    advance(5);
    const before = ctx.oscillators.length;
    player.play();
    const resumed = ctx.noteOscillators().filter((o) => ctx.oscillators.indexOf(o) >= before);
    expect(resumed).toHaveLength(3); // rest of 62, 63, cut held note
    player.setRate(0.5);
    advance(LEAD_SEC + 2.9); // 1.5 quarters left at half speed = 3 s
    expect(onEnded).not.toHaveBeenCalled();
    advance(0.2);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('stop() and play(from) without to clear the range end', () => {
    const { player, onEnded, advance } = setup();
    player.play(2, 4);
    player.stop();
    player.play(2);
    advance(LEAD_SEC + 3);
    expect(onEnded).not.toHaveBeenCalled();
    advance(3.1);
    expect(onEnded).toHaveBeenCalledTimes(1);

    player.play(0, 1);
    player.stop();
    player.play();
    advance(LEAD_SEC + 2);
    expect(player.isPlaying()).toBe(true);
  });

  it.each([
    ['at the start', 2, 2],
    ['before the start', 2, 1],
    ['not finite', 2, NaN],
    ['infinite', 2, Infinity],
  ])('ignores a toQuarter %s', (_, from, to) => {
    const { ctx, player } = setup();
    player.play(from, to);
    // Mine 62–67 plus the held note: the whole rest of the part.
    expect(ctx.noteOscillators()).toHaveLength(7);
  });

  it('a toQuarter past the part end ends at the part end', () => {
    const { player, onEnded, advance } = setup();
    player.play(6, 100);
    advance(LEAD_SEC + 2.1);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-014 AC player: range end', () => {
  it('a crossing note is cut at toQuarter with the usual note gap (held note 0–8, range 2..4)', () => {
    const { ctx, player } = setup();
    player.play(2, 4);
    const held = ctx.noteOscillators().find((o) => o.frequency.value < 200)!;
    // Cut length 2 s → gap min(0.05, 0.1 × 2) = 0.05 s, then the voice release.
    expect(held.stopTime).toBeCloseTo(LEAD_SEC + 2 - 0.05 + RELEASE_SEC, 6);
  });

  it('positionQuarter is clamped to the range end before the end timer fires', () => {
    const { ctx, player } = setup();
    player.play(2, 4);
    ctx.advance(LEAD_SEC + 2.04); // audio clock just past the range end, timers not yet run
    expect(player.positionQuarter()).toBeCloseTo(4, 6);
  });

  it('no note starting at toQuarter is scheduled (boundary is exclusive)', () => {
    const { ctx, player } = setup();
    player.play(0, 1);
    const mine = ctx.noteOscillators().filter((o) => o.frequency.value >= 200);
    expect(mine).toHaveLength(1); // only C4 (quarter 0); D at quarter 1 is not scheduled
  });

  it('play(from) without to after a ranged run plays to the part end', () => {
    const { ctx, player, onEnded, advance } = setup();
    player.play(2, 4);
    advance(LEAD_SEC + 3);
    expect(onEnded).toHaveBeenCalledTimes(1);
    const before = ctx.oscillators.length;
    player.play(2);
    const fresh = ctx.noteOscillators().filter((o) => ctx.oscillators.indexOf(o) >= before);
    expect(fresh).toHaveLength(7); // mine 62–67 + the held note
  });
});
