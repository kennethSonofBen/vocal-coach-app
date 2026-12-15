import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note, Score } from '../score/types.ts';
import { FakeAudioContext, type FakeOscillator } from '../test/fakeAudioContext.ts';
import { createPartPlayer, LEAD_SEC } from './partPlayer.ts';
import { RELEASE_SEC } from './voiceTone.ts';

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

const C4 = 261.6256;
const E4 = 329.6276;

/** 60 BPM (1 quarter = 1 s). Part P: C4 at 0–2, E4 at 3–4. Part Q: one A4 (another part). */
const score: Score = {
  parts: [
    { id: 'P', name: 'Part', notes: [note(60, 0, 2), note(64, 3, 1)] },
    { id: 'Q', name: 'Other', notes: [note(69, 0, 4)] },
  ],
  measures: [],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

/** Gain node that the given node feeds into. */
const gainAfter = (ctx: FakeAudioContext, node: object) =>
  ctx.gains.find((g) => (node as { connections: unknown[] }).connections.includes(g));
const vibratoDepth = (ctx: FakeAudioContext, osc: FakeOscillator) =>
  ctx.gains.find((g) => g.connections.includes(osc.detune));
/** Oscillators whose sound is still scheduled after `time`. */
const notEnded = (ctx: FakeAudioContext, time: number) =>
  ctx.oscillators.filter((o) => o.stopTime === undefined || o.stopTime > time);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('AC player: API', () => {
  it('createPartPlayer returns the player interface', () => {
    const player = createPartPlayer(new FakeAudioContext(), score, 'P');
    for (const fn of ['play', 'pause', 'stop', 'setRate', 'positionQuarter'] as const) {
      expect(typeof player[fn]).toBe('function');
    }
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
  });

  it('creates no audio nodes before play()', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P');
    expect(ctx.oscillators).toHaveLength(0);
  });
});

describe('AC player: play()', () => {
  it('creates one oscillator per note of the selected part only, with their frequencies', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    expect(player.isPlaying()).toBe(true);
    const oscs = ctx.noteOscillators();
    expect(oscs).toHaveLength(2);
    expect(oscs.map((o) => o.frequency.value)).toEqual([
      expect.closeTo(C4, 3),
      expect.closeTo(E4, 3),
    ]);
    expect(oscs.some((o) => Math.abs(o.frequency.value - 440) < 1)).toBe(false); // part Q
  });

  it('starts each note at currentTime + 0.1 + startSec and stops it at endSec + release', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 7;
    createPartPlayer(ctx, score, 'P').play();
    const [c4, e4] = ctx.noteOscillators();
    expect(LEAD_SEC).toBe(0.1);
    expect(c4.startTime).toBeCloseTo(7.1, 9);
    expect(e4.startTime).toBeCloseTo(10.1, 9);
    expect(c4.stopTime).toBeCloseTo(7.1 + 1.95 + RELEASE_SEC, 9);
    expect(e4.stopTime).toBeCloseTo(10.1 + 0.95 + RELEASE_SEC, 9);
  });

  it('plays chord notes and every voice', () => {
    const ctx = new FakeAudioContext();
    const chordScore: Score = {
      ...score,
      parts: [
        {
          id: 'P',
          name: 'P',
          notes: [note(60, 0, 1), { ...note(64, 0, 1), chord: true }, note(48, 0, 1, '2')],
        },
      ],
    };
    createPartPlayer(ctx, chordScore, 'P').play();
    const oscs = ctx.noteOscillators();
    expect(oscs).toHaveLength(3);
    expect(new Set(oscs.map((o) => o.startTime)).size).toBe(1);
  });

  it('resumes the context', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P').play();
    expect(ctx.resumeCalls).toBeGreaterThan(0);
  });

  it('gives each note its own soft envelope into one shared chain and one master gain', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P').play();
    const [c4, e4] = ctx.noteOscillators();
    const env1 = gainAfter(ctx, c4)!;
    const env2 = gainAfter(ctx, e4)!;
    expect(env1).toBeDefined();
    expect(env2).toBeDefined();
    expect(env1).not.toBe(env2);
    // Both envelopes feed the same node (the shared voice chain).
    expect(env1.connections).toHaveLength(1);
    expect(env1.connections[0]).toBe(env2.connections[0]);
    // Exactly one gain goes to the destination.
    expect(ctx.gains.filter((g) => g.connections.includes(ctx.destination))).toHaveLength(1);

    // Soft attack: silent at the start, not yet at peak 5 ms in, sounding in the middle.
    const start = c4.startTime!;
    const stop = c4.stopTime!;
    const peak = env1.gain.valueAt(start + 1);
    expect(env1.gain.valueAt(start)).toBe(0);
    expect(peak).toBeGreaterThan(0);
    expect(env1.gain.valueAt(start + 0.005)).toBeLessThan(peak);
    // Soft release: still sounding at the shortened end, silent at stop.
    expect(env1.gain.valueAt(start + 1.95)).toBeGreaterThan(0);
    expect(env1.gain.valueAt(start + 1.95 + RELEASE_SEC / 2)).toBeLessThan(peak);
    expect(env1.gain.valueAt(stop)).toBeCloseTo(0, 9);
  });
});

describe('AC player: voice-like tone', () => {
  it('main oscillators are sawtooth at exactly the note frequency, never changed', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    const [c4] = ctx.noteOscillators();
    expect(c4.type).toBe('sawtooth');
    expect(c4.frequency.value).toBeCloseTo(C4, 3);
    expect(c4.frequency.events).toEqual([]); // no automation on frequency
    ctx.advance(3);
    player.setRate(0.5);
    for (const o of ctx.oscillators.filter((o) => o.type === 'sawtooth')) {
      expect(o.frequency.events).toEqual([]);
    }
  });

  it('uses three shared bandpass formants near 800, 1150 and 2900 Hz with decreasing gain', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P').play();
    expect(ctx.filters).toHaveLength(3); // shared, not per note
    const sorted = [...ctx.filters].sort((a, b) => a.frequency.value - b.frequency.value);
    expect(sorted.map((f) => f.type)).toEqual(['bandpass', 'bandpass', 'bandpass']);
    const [f1, f2, f3] = sorted.map((f) => f.frequency.value);
    expect(f1).toBeGreaterThan(700);
    expect(f1).toBeLessThan(900);
    expect(f2).toBeGreaterThan(1050);
    expect(f2).toBeLessThan(1250);
    expect(f3).toBeGreaterThan(2700);
    expect(f3).toBeLessThan(3100);
    // Each filter's output gain decreases with frequency.
    const gains = sorted.map((f) => {
      const direct = gainAfter(ctx, f);
      return direct ? direct.gain.value : 1;
    });
    expect(gains[0]).toBeGreaterThan(gains[1]);
    expect(gains[1]).toBeGreaterThan(gains[2]);
    // Every note envelope reaches every filter.
    const [c4] = ctx.noteOscillators();
    const chainInput = gainAfter(ctx, c4)!.connections[0];
    for (const f of ctx.filters) {
      expect((chainInput as { connections: unknown[] }).connections).toContain(f);
    }
  });

  it('adds a ~5.5 Hz vibrato on detune, 0 at note start, about ±15 cents later', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P').play();
    const [c4] = ctx.noteOscillators();
    const depth = vibratoDepth(ctx, c4)!;
    expect(depth).toBeDefined();
    const lfo = ctx.oscillators.find((o) => o.connections.includes(depth))!;
    expect(lfo).toBeDefined();
    expect(lfo.frequency.value).toBeGreaterThan(5);
    expect(lfo.frequency.value).toBeLessThan(6);
    const start = c4.startTime!;
    expect(depth.gain.valueAt(start)).toBe(0);
    expect(depth.gain.valueAt(start + 0.2)).toBe(0); // steady for the first ~0.25 s
    expect(depth.gain.valueAt(start + 1.5)).toBeCloseTo(15, 9);
  });

  it('keeps short notes steady (no vibrato while a 0.2 s note sounds)', () => {
    const ctx = new FakeAudioContext();
    const short: Score = { ...score, parts: [{ id: 'P', name: 'P', notes: [note(60, 0, 0.2)] }] };
    createPartPlayer(ctx, short, 'P').play();
    const [osc] = ctx.noteOscillators();
    const depth = vibratoDepth(ctx, osc)!;
    expect(depth.gain.valueAt(osc.startTime! + 0.2)).toBe(0);
  });
});

describe('AC player: stop()', () => {
  it('stops and disconnects every oscillator that has not ended, and resets', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1);
    const live = notEnded(ctx, ctx.currentTime);
    expect(live.length).toBeGreaterThan(0);
    player.stop();
    for (const o of live) {
      expect(o.stopTime).toBeCloseTo(ctx.currentTime, 9);
      expect(o.disconnected).toBe(true);
    }
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
    ctx.advance(3);
    expect(player.positionQuarter()).toBe(0);
  });

  it('does nothing before play() or when called twice', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    expect(() => player.stop()).not.toThrow();
    expect(ctx.oscillators).toHaveLength(0);
    player.play();
    ctx.advance(0.5);
    player.stop();
    const calls = ctx.oscillators.map((o) => o.stopCalls.length);
    player.stop();
    expect(ctx.oscillators.map((o) => o.stopCalls.length)).toEqual(calls);
    expect(player.positionQuarter()).toBe(0);
  });

  it('stops while paused, and the next play() starts at 0', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    player.pause();
    player.stop();
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
    const before = ctx.noteOscillators().length;
    player.play();
    const [first] = ctx.noteOscillators().slice(before);
    expect(first.startTime).toBeCloseTo(ctx.currentTime + LEAD_SEC, 9);
    expect(first.stopTime).toBeCloseTo(ctx.currentTime + LEAD_SEC + 1.95 + RELEASE_SEC, 9);
  });
});

describe('AC player: pause() and resume', () => {
  it('silences everything but keeps and freezes the position', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    const live = notEnded(ctx, ctx.currentTime);
    player.pause();
    expect(player.isPaused()).toBe(true);
    expect(player.isPlaying()).toBe(false);
    for (const o of live) {
      expect(o.stopTime).toBeCloseTo(ctx.currentTime, 9);
      expect(o.disconnected).toBe(true);
    }
    expect(player.positionQuarter()).toBeCloseTo(1.5, 9);
    ctx.advance(5);
    expect(player.positionQuarter()).toBeCloseTo(1.5, 9);
  });

  it('play() resumes from the paused position, restarting the sounding note cut to it', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    player.pause();
    ctx.advance(5);
    const before = ctx.noteOscillators().length;
    player.play();
    expect(player.isPlaying()).toBe(true);
    expect(player.isPaused()).toBe(false);
    const [c4, e4] = ctx.noteOscillators().slice(before);
    const t0 = ctx.currentTime + LEAD_SEC;
    expect(c4.frequency.value).toBeCloseTo(C4, 3);
    expect(c4.startTime).toBeCloseTo(t0, 9);
    expect(c4.stopTime).toBeCloseTo(t0 + 0.5 - 0.05 + RELEASE_SEC, 9); // rest of C4: q1.5–2
    expect(e4.startTime).toBeCloseTo(t0 + 1.5, 9);
    ctx.advance(LEAD_SEC + 1);
    expect(player.positionQuarter()).toBeCloseTo(2.5, 9);
  });

  it('pause() when not playing does nothing', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.pause();
    expect(player.isPaused()).toBe(false);
    player.play();
    ctx.advance(1);
    player.stop();
    player.pause();
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
  });

  it('pausing twice keeps the first paused position', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1);
    player.pause();
    ctx.advance(2);
    player.pause();
    expect(player.isPaused()).toBe(true);
    expect(player.positionQuarter()).toBeCloseTo(1, 9);
  });

  it('setRate while paused only stores the rate, used on resume', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    player.pause();
    const before = ctx.oscillators.length;
    player.setRate(0.5);
    expect(ctx.oscillators).toHaveLength(before);
    expect(player.isPaused()).toBe(true);
    expect(player.positionQuarter()).toBeCloseTo(1.5, 9);
    player.play();
    const [, e4] = ctx.noteOscillators().slice(before / 2);
    expect(e4.startTime! - ctx.currentTime - LEAD_SEC).toBeCloseTo(3, 9); // 1.5 quarters at half speed
  });
});

describe('AC player: positionQuarter()', () => {
  it('advancing the clock 1.5 s after the lead at 60 BPM gives 1.5', () => {
    const ctx = new FakeAudioContext();
    ctx.currentTime = 20;
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    expect(player.positionQuarter()).toBe(0);
    ctx.advance(LEAD_SEC / 2);
    expect(player.positionQuarter()).toBe(0); // still in the lead
    ctx.advance(LEAD_SEC / 2 + 1.5);
    expect(player.positionQuarter()).toBeCloseTo(1.5, 9);
  });

  it('play(fromQuarter) starts there', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play(3);
    const oscs = ctx.noteOscillators();
    expect(oscs).toHaveLength(1);
    expect(oscs[0].frequency.value).toBeCloseTo(E4, 3);
    expect(oscs[0].startTime).toBeCloseTo(LEAD_SEC, 9);
    ctx.advance(LEAD_SEC + 0.5);
    expect(player.positionQuarter()).toBeCloseTo(3.5, 9);
  });
});

describe('AC player: setRate()', () => {
  it('while playing keeps the position, stops old notes and reschedules at the new rate', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 2);
    const old = [...ctx.oscillators];
    const oldLive = notEnded(ctx, ctx.currentTime);
    expect(oldLive.length).toBeGreaterThan(0); // E4 still scheduled
    player.setRate(0.5);
    for (const o of oldLive) {
      expect(o.stopTime).toBeCloseTo(ctx.currentTime, 9);
      expect(o.disconnected).toBe(true);
    }
    expect(player.isPlaying()).toBe(true);
    expect(player.positionQuarter()).toBeCloseTo(2, 9);
    const fresh = ctx.noteOscillators().filter((o) => !old.includes(o));
    expect(fresh).toHaveLength(1);
    expect(fresh[0].frequency.value).toBeCloseTo(E4, 3);
    // Quarter 3 from position 2 at half speed: 2 s later instead of 1 s.
    expect(fresh[0].startTime! - ctx.currentTime - LEAD_SEC).toBeCloseTo(2, 9);
    ctx.advance(LEAD_SEC + 1);
    expect(player.positionQuarter()).toBeCloseTo(2.5, 9);
  });

  it('while stopped only stores the rate, used by the next play()', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.setRate(0.5);
    expect(ctx.oscillators).toHaveLength(0);
    expect(player.isPlaying()).toBe(false);
    player.play();
    const [, e4] = ctx.noteOscillators();
    expect(e4.startTime).toBeCloseTo(LEAD_SEC + 6, 9);
  });
});

describe('AC player: end of playback', () => {
  it('stops by itself after playbackEndQuarter and calls onEnded once', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 4.01);
    vi.advanceTimersByTime(10_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(false);
    ctx.advance(10);
    vi.advanceTimersByTime(60_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('the audio clock decides: timers alone do not end playback', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 3.5); // before the end (quarter 4)
    vi.advanceTimersByTime(30_000);
    expect(onEnded).not.toHaveBeenCalled();
    expect(player.isPlaying()).toBe(true);
    ctx.advance(1);
    vi.advanceTimersByTime(30_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('ends later after slowing down', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 2);
    player.setRate(0.5);
    ctx.advance(LEAD_SEC + 3.9); // 1.95 quarters at half speed: q3.95
    vi.advanceTimersByTime(30_000);
    expect(onEnded).not.toHaveBeenCalled();
    ctx.advance(0.2);
    vi.advanceTimersByTime(30_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('does not call onEnded after stop() or while paused', () => {
    const ctx = new FakeAudioContext();
    const stopped = createPartPlayer(ctx, score, 'P');
    const paused = createPartPlayer(ctx, score, 'P');
    const onEnded = vi.fn();
    stopped.onEnded = onEnded;
    paused.onEnded = onEnded;
    stopped.play();
    paused.play();
    ctx.advance(1);
    stopped.stop();
    paused.pause();
    ctx.advance(20);
    vi.advanceTimersByTime(60_000);
    expect(onEnded).not.toHaveBeenCalled();
    expect(paused.isPaused()).toBe(true);
  });

  it('a part with no notes (or an unknown id) plays nothing and ends', () => {
    const ctx = new FakeAudioContext();
    const empty: Score = { ...score, parts: [{ id: 'E', name: 'Empty', notes: [] }] };
    for (const [s, id] of [
      [empty, 'E'],
      [score, 'missing'],
    ] as const) {
      const player = createPartPlayer(ctx, s, id);
      const onEnded = vi.fn();
      player.onEnded = onEnded;
      expect(() => player.play()).not.toThrow();
      ctx.advance(1);
      vi.advanceTimersByTime(1_000);
      expect(onEnded).toHaveBeenCalledTimes(1);
      expect(player.isPlaying()).toBe(false);
    }
    expect(ctx.noteOscillators()).toHaveLength(0);
  });
});

describe('VC-011: positionAtTime', () => {
  it('is undefined before play, during the lead-in, when paused or stopped, and past the end', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P'); // 60 BPM, ends at quarter 4
    expect(player.positionAtTime(0)).toBeUndefined();
    player.play();
    expect(player.positionAtTime(LEAD_SEC / 2)).toBeUndefined();
    expect(player.positionAtTime(LEAD_SEC)).toBe(0);
    expect(player.positionAtTime(LEAD_SEC + 1.5)).toBeCloseTo(1.5);
    expect(player.positionAtTime(LEAD_SEC + 4)).toBeCloseTo(4);
    expect(player.positionAtTime(LEAD_SEC + 4.5)).toBeUndefined();
    ctx.advance(LEAD_SEC + 1);
    player.pause();
    expect(player.positionAtTime(ctx.currentTime)).toBeUndefined();
    player.play();
    expect(player.positionAtTime(ctx.currentTime + LEAD_SEC)).toBeCloseTo(1);
    player.stop();
    expect(player.positionAtTime(ctx.currentTime + LEAD_SEC)).toBeUndefined();
  });

  it('follows a rate change from the new anchor', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P');
    player.play();
    ctx.advance(LEAD_SEC + 1);
    player.setRate(0.5);
    const anchor = ctx.currentTime + LEAD_SEC;
    expect(player.positionAtTime(anchor)).toBeCloseTo(1);
    expect(player.positionAtTime(anchor + 1)).toBeCloseTo(1.5);
  });
});

describe('VC-017: voice parameter', () => {
  // Voice 1 = C5 at 0–1, voice 2 = A4 at 0–2 (voice 1 ends first).
  const choir: Score = {
    parts: [{ id: 'C', name: 'Choir', notes: [note(72, 0, 1, '1'), note(69, 0, 2, '2')] }],
    measures: [],
    tempos: [{ startQuarter: 0, bpm: 60 }],
  };
  const voiceFrequencies = (ctx: FakeAudioContext) =>
    ctx.oscillators.filter((o) => o.type !== 'sine').map((o) => Math.round(o.frequency.value));

  it('plays only the chosen voice, or both without one', () => {
    const one = new FakeAudioContext();
    createPartPlayer(one, choir, 'C', '2').play();
    expect(voiceFrequencies(one)).toEqual([440]);
    const all = new FakeAudioContext();
    createPartPlayer(all, choir, 'C').play();
    expect(voiceFrequencies(all)).toEqual([523, 440]);
  });

  it('ends at the end of the selected notes', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, choir, 'C', '1');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 1.01);
    vi.advanceTimersByTime(2000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});

describe('VC-017 AC player: end quarter follows the selected notes', () => {
  // Voice 1 = C5 at 0–1, voice 2 = A4 at 0–2, 60 BPM.
  const choir: Score = {
    parts: [{ id: 'C', name: 'Choir', notes: [note(72, 0, 1, '1'), note(69, 0, 2, '2')] }],
    measures: [],
    tempos: [{ startQuarter: 0, bpm: 60 }],
  };
  const endedAfter = (voice: string | undefined, seconds: number) => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, choir, 'C', voice);
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + seconds);
    vi.advanceTimersByTime(seconds * 1000 + 500);
    return onEnded.mock.calls.length;
  };

  it('voice 1 (ends at quarter 1) has ended after 1.1 s', () => {
    expect(endedAfter('1', 1.1)).toBe(1);
  });

  it('voice 2 and all voices (end at quarter 2) have not ended after 1.1 s', () => {
    expect(endedAfter('2', 1.1)).toBe(0);
    expect(endedAfter(undefined, 1.1)).toBe(0);
  });

  it('voice 1 alone creates only C5 voice oscillators', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, choir, 'C', '1').play();
    const freqs = ctx.oscillators
      .filter((o) => o.type !== 'sine')
      .map((o) => Math.round(o.frequency.value));
    expect(freqs).toEqual([523]);
  });
});
