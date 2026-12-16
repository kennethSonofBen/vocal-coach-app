import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note, Score } from '../score/types.ts';
import {
  FakeAudioContext,
  type FakeAudioNode,
  type FakeGain,
  type FakeOscillator,
} from '../test/fakeAudioContext.ts';
import { createMixPlayer, LEAD_SEC, mixTracks } from './mixPlayer.ts';
import { DEFAULT_ACCOMPANIMENT_GAIN, RELEASE_SEC } from './voiceTone.ts';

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

/** 60 BPM. Soprano: voice 1 C5 0–2, voice 2 A4 0–2. Tenor: G3 0–1, C4 2–4. Empty P3. */
const score: Score = {
  parts: [
    { id: 'P1', name: 'Soprano', notes: [note(72, 0, 2, '1'), note(69, 0, 2, '2')] },
    { id: 'P2', name: 'Tenor', notes: [note(55, 0, 1), note(60, 2, 2)] },
    { id: 'P3', name: 'Alto', notes: [] },
  ],
  measures: [],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

const C5 = 523.2511;
const G3 = 195.9977;
const oscAt = (ctx: FakeAudioContext, hz: number) =>
  ctx.noteOscillators().filter((o) => Math.abs(o.frequency.value - hz) < 0.5);
/** Follows the first connection of each node until a node with `kind` 'destination'. */
const pathOf = (node: FakeAudioNode): FakeAudioNode[] => {
  const path: FakeAudioNode[] = [];
  let current: FakeAudioNode | undefined = node;
  while (current) {
    path.push(current);
    current = current.connections[0] as FakeAudioNode | undefined;
  }
  return path;
};
/** Track gain node of an oscillator: the gain just before the master. */
const trackGainOf = (osc: FakeOscillator) => {
  const path = pathOf(osc);
  return path[path.length - 3] as FakeGain;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('mixTracks', () => {
  it('lists mine, the other voices of the part, then other parts with notes', () => {
    expect(mixTracks(score, 'P1', '1').map(({ id, label, mine }) => [id, label, mine])).toEqual([
      ['mine', 'Soprano, voice 1', true],
      ['P1#2', 'Soprano, voice 2', false],
      ['P2', 'Tenor', false],
    ]);
  });

  it('has no voice tracks without a voice and skips empty parts', () => {
    expect(mixTracks(score, 'P1').map((t) => t.id)).toEqual(['mine', 'P2']);
    expect(mixTracks(score, 'P2').map((t) => t.id)).toEqual(['mine', 'P1']);
  });
});

describe('createMixPlayer', () => {
  it('tracks() lists the tracks without notes', () => {
    const player = createMixPlayer(new FakeAudioContext(), score, 'P1', '1');
    expect(player.tracks()).toEqual([
      { id: 'mine', label: 'Soprano, voice 1', mine: true },
      { id: 'P1#2', label: 'Soprano, voice 2', mine: false },
      { id: 'P2', label: 'Tenor', mine: false },
    ]);
  });

  it.each([
    ['rate 1', (p: ReturnType<typeof createMixPlayer>) => p.play()],
    [
      'rate 0.5',
      (p: ReturnType<typeof createMixPlayer>) => {
        p.setRate(0.5);
        p.play();
      },
    ],
    ['play(fromQuarter)', (p: ReturnType<typeof createMixPlayer>) => p.play(0)],
  ])('starts mine and accompaniment notes at the same time (%s)', (_, start) => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    start(player);
    const [mine] = oscAt(ctx, C5);
    const [tenor] = oscAt(ctx, G3);
    expect(mine.startTime).toBeCloseTo(LEAD_SEC, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });

  it('stays in sync after pause and resume', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 0.5);
    player.pause();
    ctx.advance(3);
    const before = ctx.oscillators.length;
    player.play();
    const fresh = ctx.oscillators.slice(before);
    const mine = fresh.find((o) => Math.abs(o.frequency.value - C5) < 0.5)!;
    const tenor = fresh.find((o) => Math.abs(o.frequency.value - G3) < 0.5)!;
    expect(mine.startTime).toBe(tenor.startTime);
  });

  it('uses the voice tone for mine and a plain triangle for the accompaniment', () => {
    const ctx = new FakeAudioContext();
    createMixPlayer(ctx, score, 'P1', '1').play();
    const [mine] = oscAt(ctx, C5);
    const [tenor] = oscAt(ctx, G3);
    expect(mine.type).toBe('sawtooth');
    expect(tenor.type).toBe('triangle');
    expect(ctx.gains.some((g) => g.connections.includes(tenor.detune))).toBe(false);
    // triangle -> envelope -> track gain -> master -> destination (no filters)
    const path = pathOf(tenor);
    expect(path.map((n) => n.kind)).toEqual(['oscillator', 'gain', 'gain', 'gain', 'destination']);
    const minePath = pathOf(mine);
    expect(minePath.some((n) => n.kind === 'biquad')).toBe(true);
    expect(minePath[minePath.length - 2]).toBe(path[path.length - 2]); // shared master
    expect(trackGainOf(mine)).not.toBe(trackGainOf(tenor));
  });

  it('sets initial gains from defaults and options, clamped, ignoring bad values', () => {
    const ctx = new FakeAudioContext();
    const defaults = createMixPlayer(ctx, score, 'P1', '1');
    expect(defaults.getTrackGain('mine')).toBe(1);
    expect(defaults.getTrackGain('P2')).toBe(DEFAULT_ACCOMPANIMENT_GAIN);
    const custom = createMixPlayer(ctx, score, 'P1', '1', {
      accompanimentGain: 0.2,
      gains: { P2: 3, mine: Number.NaN, nope: 0.1 },
    });
    expect(custom.getTrackGain('mine')).toBe(1);
    expect(custom.getTrackGain('P1#2')).toBe(0.2);
    expect(custom.getTrackGain('P2')).toBe(1);
    expect(custom.getTrackGain('nope')).toBeUndefined();
    custom.play();
    expect(trackGainOf(oscAt(ctx, G3)[0]).gain.value).toBe(1);
  });

  it('schedules muted tracks and ramps their gain mid-run', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1', { accompanimentGain: 0 });
    player.play();
    const [tenor] = oscAt(ctx, G3);
    expect(tenor).toBeDefined();
    const param = trackGainOf(tenor).gain;
    ctx.advance(1);
    player.setTrackGain('P2', 1, 2);
    expect(player.getTrackGain('P2')).toBe(1);
    expect(param.valueAt(2)).toBeCloseTo(0.5, 9);
    ctx.advance(1); // halfway: a new ramp starts from 0.5
    player.setAccompanimentGain(0, 1);
    expect(param.valueAt(2)).toBeCloseTo(0.5, 9);
    expect(param.valueAt(2.5)).toBeCloseTo(0.25, 9);
    expect(param.valueAt(3)).toBeCloseTo(0, 9);
    expect(player.getTrackGain('mine')).toBe(1);
  });

  it('only stores the gain when stopped, applied on the next play()', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1');
    player.setTrackGain('P2', 0.3);
    expect(ctx.gains).toHaveLength(0);
    player.play();
    expect(trackGainOf(oscAt(ctx, G3)[0]).gain.value).toBe(0.3);
  });

  it('positionAtTime is unchanged by gain changes, and the end covers all tracks', () => {
    const run = (change: boolean) => {
      const ctx = new FakeAudioContext();
      const player = createMixPlayer(ctx, score, 'P1', '1');
      player.play();
      ctx.advance(1);
      if (change) player.setAccompanimentGain(0.1, 0.5);
      return [0.5, 1.5, 3.5, 4.05, 4.2].map((t) => player.positionAtTime(LEAD_SEC + t));
    };
    const plain = run(false);
    expect(run(true)).toEqual(plain);
    expect(plain[2]).toBeCloseTo(3.5, 9); // Tenor ends at quarter 4, after the Soprano
    expect(plain[4]).toBeUndefined();
  });
});

describe('natural end', () => {
  it('lets the last release ring out, fires onEnded once, then disconnects', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    const scheduledStops = ctx.oscillators.map((o) => o.stopTime!);
    ctx.advance(LEAD_SEC + 4.001);
    vi.advanceTimersByTime(4200);
    expect(onEnded).toHaveBeenCalledTimes(1);
    ctx.oscillators.forEach((o, i) => {
      expect(o.stopCalls).toEqual([scheduledStops[i]]);
    });
    const last = ctx.noteOscillators().at(-1)!;
    expect(last.disconnected).toBe(false);
    ctx.advance(RELEASE_SEC + 0.05);
    vi.advanceTimersByTime((RELEASE_SEC + 0.05) * 1000 + 1);
    expect(ctx.oscillators.every((o) => o.disconnected)).toBe(true);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('a play() during the tail disconnects the old nodes at once', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 4.001);
    vi.advanceTimersByTime(4200);
    const old = [...ctx.oscillators];
    player.play();
    expect(old.every((o) => o.disconnected)).toBe(true);
    expect(player.isPlaying()).toBe(true);
  });
});

describe('positionAtTime after a natural end (VC-013)', () => {
  const ended = () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    const before = [0.5, 3.5, 4].map((t) => player.positionAtTime(LEAD_SEC + t));
    ctx.advance(LEAD_SEC + 4.001);
    vi.advanceTimersByTime(4200);
    return { ctx, player, before };
  };

  it('still maps times of the finished run, and later times return undefined', () => {
    const { player, before } = ended();
    expect(player.isPlaying()).toBe(false);
    expect([0.5, 3.5, 4].map((t) => player.positionAtTime(LEAD_SEC + t))).toEqual(before);
    expect(player.positionAtTime(LEAD_SEC + 4.2)).toBeUndefined();
    expect(player.positionAtTime(0)).toBeUndefined();
  });

  it('stop() and play() clear the finished run', () => {
    const { player } = ended();
    player.stop();
    expect(player.positionAtTime(LEAD_SEC + 3.5)).toBeUndefined();

    const other = ended();
    other.player.play();
    // The new run starts later on the clock; an old run time maps to nothing.
    expect(other.player.positionAtTime(LEAD_SEC + 3.5)).toBeUndefined();
  });
});

describe('createMixPlayer mineNotes (VC-039: the guide voice stops at a breath)', () => {
  it("plays mineNotes on the user's track and leaves accompaniment unchanged", () => {
    const C4 = 261.6256;
    const full = new FakeAudioContext();
    createMixPlayer(full, score, 'P2').play();
    const ctx = new FakeAudioContext();
    // Tenor's C4 2–4 shortened to 2–3.5, as a breath taken from it would.
    const mineNotes = [note(55, 0, 1), note(60, 2, 1.5)];
    createMixPlayer(ctx, score, 'P2', undefined, { mineNotes }).play();
    const [shortC4] = oscAt(ctx, C4);
    const [fullC4] = oscAt(full, C4);
    expect(oscAt(ctx, C4)).toHaveLength(1);
    expect(shortC4.startTime).toBeCloseTo(fullC4.startTime!);
    // At 60 BPM, half a beat is 0.5 s: the voice stops that much earlier.
    expect(shortC4.stopTime!).toBeCloseTo(fullC4.stopTime! - 0.5);
    // The Soprano accompaniment is unchanged.
    expect(oscAt(ctx, C5).map((o) => o.stopTime)).toEqual(oscAt(full, C5).map((o) => o.stopTime));
  });
});
