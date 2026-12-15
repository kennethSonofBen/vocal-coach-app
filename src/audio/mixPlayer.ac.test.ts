// VC-012 acceptance tests for the mix player, written from docs/specs/VC-012.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note, Score } from '../score/types.ts';
import {
  FakeAudioContext,
  type FakeAudioNode,
  type FakeAudioParam,
  type FakeGain,
  type FakeOscillator,
} from '../test/fakeAudioContext.ts';
import { createMixPlayer, LEAD_SEC, mixTracks, type MixPlayer } from './mixPlayer.ts';
import { createPartPlayer } from './partPlayer.ts';
import { NOTE_GAP_SEC } from './schedule.ts';
import {
  ACCOMPANIMENT_PEAK_GAIN,
  ACCOMPANIMENT_WAVEFORM,
  ATTACK_SEC,
  DEFAULT_ACCOMPANIMENT_GAIN,
  RELEASE_SEC,
  VOICE_WAVEFORM,
} from './voiceTone.ts';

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

/**
 * 60 BPM (1 quarter = 1 s).
 * P1 Soprano: voice 1 C5 q0–2, E5 q2–3; voice 2 A4 q0–2.
 * P2 Tenor: G3 q0–1, C4 q2–4 (the latest note end of the score).
 * P3 Alto: no notes.
 */
const score: Score = {
  parts: [
    {
      id: 'P1',
      name: 'Soprano',
      notes: [note(72, 0, 2, '1'), note(76, 2, 1, '1'), note(69, 0, 2, '2')],
    },
    { id: 'P2', name: 'Tenor', notes: [note(55, 0, 1), note(60, 2, 2)] },
    { id: 'P3', name: 'Alto', notes: [] },
  ],
  measures: [],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

const C5 = 523.2511;
const E5 = 659.2551;
const A4 = 440;
const G3 = 195.9977;
const C4 = 261.6256;

const oscsAt = (oscs: FakeOscillator[], hz: number) =>
  oscs.filter((o) => o.type !== 'sine' && Math.abs(o.frequency.value - hz) < 0.5);
const oscAt = (ctx: FakeAudioContext, hz: number) => {
  const found = oscsAt(ctx.oscillators, hz);
  expect(found, `one oscillator at ${hz} Hz`).toHaveLength(1);
  return found[0];
};

/** True if `node` reaches `target` through its connections. */
const reaches = (node: FakeAudioNode, target: FakeAudioNode): boolean => {
  if (node === target) return true;
  return node.connections.some((c) => 'connections' in c && reaches(c, target));
};
const allReached = (node: FakeAudioNode, seen = new Set<FakeAudioNode>()) => {
  seen.add(node);
  for (const c of node.connections) if ('connections' in c && !seen.has(c)) allReached(c, seen);
  return seen;
};
/** The single master gain (the only gain connected to the destination). */
const masterOf = (ctx: FakeAudioContext) => {
  const masters = ctx.gains.filter((g) => g.connections.includes(ctx.destination));
  expect(masters).toHaveLength(1);
  return masters[0];
};
/** The track gain an oscillator feeds: the gain directly connected to the master that it reaches. */
const trackGainOf = (ctx: FakeAudioContext, osc: FakeOscillator): FakeGain => {
  const master = masterOf(ctx);
  const found = ctx.gains.filter((g) => g.connections.includes(master) && reaches(osc, g));
  expect(found).toHaveLength(1);
  return found[0];
};
/** Envelope gain: the gain the oscillator connects to directly. */
const envelopeOf = (osc: FakeOscillator) => osc.connections[0] as FakeGain;

/** Records the automation calls of a param, in order. */
const spyParam = (param: FakeAudioParam) => {
  const calls: string[] = [];
  const cancel = param.cancelScheduledValues.bind(param);
  const set = param.setValueAtTime.bind(param);
  const ramp = param.linearRampToValueAtTime.bind(param);
  param.cancelScheduledValues = (t: number) => (calls.push(`cancel@${t}`), cancel(t));
  param.setValueAtTime = (v: number, t: number) => (calls.push(`set ${v}@${t}`), set(v, t));
  param.linearRampToValueAtTime = (v: number, t: number) => (
    calls.push(`ramp ${v}@${t}`),
    ramp(v, t)
  );
  return calls;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('VC-012 AC tracks(): order, ids, labels', () => {
  it('voice 2 selected: mine, then voice 1 of the part, then other parts with notes', () => {
    const player = createMixPlayer(new FakeAudioContext(), score, 'P1', '2');
    expect(player.tracks()).toEqual([
      { id: 'mine', label: 'Soprano, voice 2', mine: true },
      { id: 'P1#1', label: 'Soprano, voice 1', mine: false },
      { id: 'P2', label: 'Tenor', mine: false },
    ]);
  });

  it('voice undefined: no extra voice tracks for the own part; the empty part has no track', () => {
    const player = createMixPlayer(new FakeAudioContext(), score, 'P1');
    expect(player.tracks().map((t) => t.id)).toEqual(['mine', 'P2']);
    expect(player.tracks().some((t) => t.label === 'Alto')).toBe(false);
  });

  it('another part selected: the other part is one track with all its voices', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P2');
    expect(player.tracks()).toEqual([
      { id: 'mine', label: 'Tenor', mine: true },
      { id: 'P1', label: 'Soprano', mine: false },
    ]);
    player.play();
    // both Soprano voices are played as accompaniment
    for (const hz of [C5, E5, A4]) expect(oscAt(ctx, hz).type).toBe('triangle');
  });

  it('mixTracks (pure) gives the same tracks as the player, without a context', () => {
    const player = createMixPlayer(new FakeAudioContext(), score, 'P1', '1');
    expect(mixTracks(score, 'P1', '1').map(({ id, label, mine }) => ({ id, label, mine }))).toEqual(
      player.tracks(),
    );
  });

  it('is a PartPlayer too (play, pause, stop, setRate, positions, state)', () => {
    const player: MixPlayer = createMixPlayer(new FakeAudioContext(), score, 'P1', '1');
    for (const key of [
      'play',
      'pause',
      'stop',
      'setRate',
      'positionQuarter',
      'positionAtTime',
      'isPlaying',
      'isPaused',
      'tracks',
      'setTrackGain',
      'getTrackGain',
      'setAccompanimentGain',
    ] as const) {
      expect(typeof player[key]).toBe('function');
    }
  });
});

describe('VC-012 AC sync: one anchor for every track', () => {
  // Mine (P1 voice 1) E5 and Tenor C4 both start at quarter 2.
  const both = (oscs: FakeOscillator[]) => {
    const [mine] = oscsAt(oscs, E5);
    const [tenor] = oscsAt(oscs, C4);
    expect(mine && tenor).toBeTruthy();
    return { mine, tenor };
  };

  it('rate 1: notes at the same startQuarter start at the same context time', () => {
    const ctx = new FakeAudioContext();
    ctx.advance(3.25);
    createMixPlayer(ctx, score, 'P1', '1').play();
    const { mine, tenor } = both(ctx.oscillators);
    expect(mine.startTime).toBeCloseTo(3.25 + LEAD_SEC + 2, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });

  it('rate 0.5: same start time, twice as late', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.setRate(0.5);
    player.play();
    const { mine, tenor } = both(ctx.oscillators);
    expect(mine.startTime).toBeCloseTo(LEAD_SEC + 4, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });

  it('after pause() then play(): the rescheduled notes stay in sync', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    player.pause();
    ctx.advance(7);
    const before = ctx.oscillators.length;
    player.play();
    const { mine, tenor } = both(ctx.oscillators.slice(before));
    expect(mine.startTime).toBeCloseTo(ctx.currentTime + LEAD_SEC + 0.5, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });

  it('after play(fromQuarter): in sync from the new anchor', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play(1);
    const { mine, tenor } = both(ctx.oscillators);
    expect(mine.startTime).toBeCloseTo(LEAD_SEC + 1, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });

  it('after a rate change while playing: in sync at the new rate', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 1);
    const before = ctx.oscillators.length;
    player.setRate(0.5);
    const { mine, tenor } = both(ctx.oscillators.slice(before));
    expect(mine.startTime).toBeCloseTo(ctx.currentTime + LEAD_SEC + 2, 9);
    expect(tenor.startTime).toBe(mine.startTime);
  });
});

describe('VC-012 AC timbres and routing', () => {
  it('mine notes use the voice tone: sawtooth, vibrato LFO on detune, through formant filters', () => {
    const ctx = new FakeAudioContext();
    createMixPlayer(ctx, score, 'P1', '1').play();
    const mine = oscAt(ctx, C5);
    expect(mine.type).toBe(VOICE_WAVEFORM);
    expect(VOICE_WAVEFORM).toBe('sawtooth');
    expect(ctx.gains.some((g) => g.connections.includes(mine.detune))).toBe(true);
    expect([...allReached(mine)].some((n) => n.kind === 'biquad')).toBe(true);
  });

  it('every accompaniment note is a plain triangle: no LFO, no formant filters', () => {
    const ctx = new FakeAudioContext();
    createMixPlayer(ctx, score, 'P1', '1').play();
    expect(ACCOMPANIMENT_WAVEFORM).toBe('triangle');
    const accompaniment = [A4, G3, C4].map((hz) => oscAt(ctx, hz));
    for (const osc of accompaniment) {
      expect(osc.type).toBe(ACCOMPANIMENT_WAVEFORM);
      expect(ctx.gains.some((g) => g.connections.includes(osc.detune))).toBe(false);
      expect(ctx.oscillators.some((o) => o.connections.includes(osc.detune))).toBe(false);
      expect([...allReached(osc)].some((n) => n.kind === 'biquad')).toBe(false);
      expect(reaches(osc, ctx.destination)).toBe(true);
    }
    // LFOs (sine) exist only for the user's notes: one per mine note (C5, E5)
    expect(ctx.oscillators.filter((o) => o.type === 'sine')).toHaveLength(2);
  });

  it('accompaniment notes have an attack/release envelope like the voice', () => {
    const ctx = new FakeAudioContext();
    createMixPlayer(ctx, score, 'P1', '1').play();
    const tenor = oscAt(ctx, C4); // q2–4 at 60 BPM
    const start = LEAD_SEC + 2;
    const end = LEAD_SEC + 4 - NOTE_GAP_SEC; // sounding end (VC-008 note gap)
    expect(tenor.startTime).toBeCloseTo(start, 9);
    expect(tenor.stopTime).toBeCloseTo(end + RELEASE_SEC, 9);
    const env = envelopeOf(tenor).gain;
    expect(env.valueAt(start)).toBeCloseTo(0, 9);
    expect(env.valueAt(start + ATTACK_SEC)).toBeCloseTo(ACCOMPANIMENT_PEAK_GAIN, 9);
    expect(env.valueAt(end)).toBeCloseTo(ACCOMPANIMENT_PEAK_GAIN, 9);
    expect(env.valueAt(end + RELEASE_SEC / 2)).toBeCloseTo(ACCOMPANIMENT_PEAK_GAIN / 2, 9);
    expect(env.valueAt(end + RELEASE_SEC)).toBeCloseTo(0, 9);
  });

  it('each track has its own GainNode, all into one master connected to ctx.destination', () => {
    const ctx = new FakeAudioContext();
    createMixPlayer(ctx, score, 'P1', '1').play();
    const master = masterOf(ctx);
    const mine = trackGainOf(ctx, oscAt(ctx, C5));
    const voice2 = trackGainOf(ctx, oscAt(ctx, A4));
    const tenor = trackGainOf(ctx, oscAt(ctx, G3));
    expect(new Set([mine, voice2, tenor]).size).toBe(3);
    expect(trackGainOf(ctx, oscAt(ctx, E5))).toBe(mine);
    expect(trackGainOf(ctx, oscAt(ctx, C4))).toBe(tenor);
    expect(ctx.gains.filter((g) => g.connections.includes(master))).toHaveLength(3);
  });
});

describe('VC-012 AC gain 0 tracks are still scheduled', () => {
  it('all tracks at 0 schedule the same notes as at the defaults', () => {
    const muted = new FakeAudioContext();
    createMixPlayer(muted, score, 'P1', '1', {
      gains: { mine: 0, 'P1#2': 0, P2: 0 },
    }).play();
    const normal = new FakeAudioContext();
    createMixPlayer(normal, score, 'P1', '1').play();
    const freqs = (ctx: FakeAudioContext) =>
      ctx
        .noteOscillators()
        .map((o) => [o.frequency.value, o.startTime])
        .sort((a, b) => a[0]! - b[0]!);
    expect(freqs(muted)).toEqual(freqs(normal));
    expect(muted.noteOscillators()).toHaveLength(5);
  });

  it('a later gain change on a muted track is heard mid-run', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1', { gains: { P2: 0 } });
    player.play();
    const tenorGain = trackGainOf(ctx, oscAt(ctx, C4)).gain;
    expect(tenorGain.valueAt(ctx.currentTime)).toBe(0);
    ctx.advance(LEAD_SEC + 1);
    player.setTrackGain('P2', 0.8, 0.1);
    // C4 sounds q2–4, i.e. after this ramp has ended
    expect(tenorGain.valueAt(LEAD_SEC + 2.5)).toBeCloseTo(0.8, 9);
  });
});

describe('VC-012 AC initial gains', () => {
  const ids = ['mine', 'P1#2', 'P2'];
  const gainsOf = (p: MixPlayer) => ids.map((id) => p.getTrackGain(id));
  const ctx = () => new FakeAudioContext();

  it('defaults: mine 1, every other track DEFAULT_ACCOMPANIMENT_GAIN (0.5)', () => {
    expect(DEFAULT_ACCOMPANIMENT_GAIN).toBe(0.5);
    expect(gainsOf(createMixPlayer(ctx(), score, 'P1', '1'))).toEqual([1, 0.5, 0.5]);
  });

  it('options.accompanimentGain sets every non-mine track, clamped to [0, 1]', () => {
    expect(gainsOf(createMixPlayer(ctx(), score, 'P1', '1', { accompanimentGain: 0.3 }))).toEqual([
      1, 0.3, 0.3,
    ]);
    expect(gainsOf(createMixPlayer(ctx(), score, 'P1', '1', { accompanimentGain: -2 }))).toEqual([
      1, 0, 0,
    ]);
    expect(gainsOf(createMixPlayer(ctx(), score, 'P1', '1', { accompanimentGain: 7 }))).toEqual([
      1, 1, 1,
    ]);
  });

  it('non-finite accompanimentGain is ignored', () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(gainsOf(createMixPlayer(ctx(), score, 'P1', '1', { accompanimentGain: bad }))).toEqual(
        [1, 0.5, 0.5],
      );
    }
  });

  it('options.gains overrides per id (including mine), clamped; wins over accompanimentGain', () => {
    const p = createMixPlayer(ctx(), score, 'P1', '1', {
      accompanimentGain: 0.2,
      gains: { mine: 0.4, P2: -1, 'P1#2': 1.5 },
    });
    expect(gainsOf(p)).toEqual([0.4, 1, 0]);
  });

  it('non-finite values and unknown ids in options.gains are ignored', () => {
    const p = createMixPlayer(ctx(), score, 'P1', '1', {
      gains: { mine: Number.NaN, P2: Infinity, P3: 0.1, nope: 0.2 },
    });
    expect(gainsOf(p)).toEqual([1, 0.5, 0.5]);
    expect(p.getTrackGain('P3')).toBeUndefined();
    expect(p.getTrackGain('nope')).toBeUndefined();
  });

  it('initial gains are the track gain node values on play()', () => {
    const c = ctx();
    createMixPlayer(c, score, 'P1', '1', { gains: { mine: 0.4, P2: 0.9 } }).play();
    expect(trackGainOf(c, oscAt(c, C5)).gain.value).toBe(0.4);
    expect(trackGainOf(c, oscAt(c, A4)).gain.value).toBe(0.5);
    expect(trackGainOf(c, oscAt(c, G3)).gain.value).toBe(0.9);
  });
});

describe('VC-012 AC setTrackGain while playing', () => {
  const playing = () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1', { gains: { P2: 0 } });
    player.play();
    const param = trackGainOf(ctx, oscAt(ctx, G3)).gain;
    return { ctx, player, param };
  };

  it('cancels, sets the current value at now, then ramps to the target over rampSec', () => {
    const { ctx, player, param } = playing();
    ctx.advance(1);
    const calls = spyParam(param);
    player.setTrackGain('P2', 1, 2);
    expect(calls).toEqual(['cancel@1', 'set 0@1', 'ramp 1@3']);
    expect(param.valueAt(2)).toBeCloseTo(0.5, 9); // halfway through 0 → 1 over 2 s
    expect(param.valueAt(3)).toBeCloseTo(1, 9);
  });

  it('the default ramp is 0.05 s', () => {
    const { ctx, player, param } = playing();
    ctx.advance(1);
    const calls = spyParam(param);
    player.setTrackGain('P2', 0.6);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toBe(`ramp 0.6@${1 + 0.05}`);
  });

  it('a new ramp halfway through an earlier one starts from the interpolated value (no jump)', () => {
    const { ctx, player, param } = playing();
    ctx.advance(1);
    player.setTrackGain('P2', 1, 2);
    ctx.advance(1); // value 0.5 now
    const calls = spyParam(param);
    player.setTrackGain('P2', 0.1, 0.5);
    expect(calls[0]).toBe('cancel@2');
    expect(calls[1]).toMatch(/^set 0\.5(0*\d*)?@2$/);
    expect(param.valueAt(2)).toBeCloseTo(0.5, 9);
    expect(param.valueAt(2.25)).toBeCloseTo(0.3, 9);
    expect(param.valueAt(2.5)).toBeCloseTo(0.1, 9);
    expect(param.valueAt(5)).toBeCloseTo(0.1, 9); // the earlier ramp to 1 is cancelled
  });

  it('getTrackGain returns the target, also mid-ramp', () => {
    const { ctx, player } = playing();
    ctx.advance(1);
    player.setTrackGain('P2', 0.7, 2);
    ctx.advance(0.5);
    expect(player.getTrackGain('P2')).toBe(0.7);
  });

  it('clamps the target to [0, 1]', () => {
    const { ctx, player, param } = playing();
    ctx.advance(1);
    player.setTrackGain('P2', 5, 0.1);
    expect(player.getTrackGain('P2')).toBe(1);
    expect(param.valueAt(2)).toBe(1);
    player.setTrackGain('P2', -3, 0.1);
    expect(player.getTrackGain('P2')).toBe(0);
  });

  it('ignores non-finite gains and unknown ids', () => {
    const { ctx, player, param } = playing();
    ctx.advance(1);
    const calls = spyParam(param);
    player.setTrackGain('P2', Number.NaN);
    player.setTrackGain('P2', Infinity);
    player.setTrackGain('nope', 0.3);
    expect(() => player.setTrackGain('P3', 0.3)).not.toThrow();
    expect(calls).toEqual([]);
    expect(player.getTrackGain('P2')).toBe(0);
    expect(player.getTrackGain('nope')).toBeUndefined();
  });

  it('changes only the named track', () => {
    const { ctx, player } = playing();
    const mineParam = trackGainOf(ctx, oscAt(ctx, C5)).gain;
    const calls = spyParam(mineParam);
    player.setTrackGain('P2', 1);
    expect(calls).toEqual([]);
    expect(player.getTrackGain('mine')).toBe(1);
  });
});

describe('VC-012 AC setTrackGain when stopped or paused', () => {
  it('stopped: only stored (no nodes, no automation) and applied on the next play()', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.setTrackGain('P1#2', 0.2, 2);
    expect(ctx.gains).toHaveLength(0);
    expect(player.getTrackGain('P1#2')).toBe(0.2);
    player.play();
    const param = trackGainOf(ctx, oscAt(ctx, A4)).gain;
    expect(param.value).toBe(0.2);
    expect(param.valueAt(ctx.currentTime + 1)).toBe(0.2); // no ramp from an old value
  });

  it('after stop(): the old node gets no automation, the next play() uses the value', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    const old = trackGainOf(ctx, oscAt(ctx, G3)).gain;
    ctx.advance(1);
    player.stop();
    const calls = spyParam(old);
    player.setTrackGain('P2', 0.9);
    expect(calls).toEqual([]);
    const before = ctx.oscillators.length;
    player.play();
    const fresh = oscsAt(ctx.oscillators.slice(before), G3)[0];
    expect(trackGainOf(ctx, fresh).gain.value).toBe(0.9);
  });

  it('paused: only stored, applied on resume', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 0.5);
    const old = trackGainOf(ctx, oscAt(ctx, G3)).gain;
    player.pause();
    const calls = spyParam(old);
    player.setTrackGain('P2', 0.1, 1);
    expect(calls).toEqual([]);
    expect(player.getTrackGain('P2')).toBe(0.1);
    ctx.advance(5);
    const before = ctx.oscillators.length;
    player.play();
    const fresh = oscsAt(ctx.oscillators.slice(before), C4)[0];
    const param = trackGainOf(ctx, fresh).gain;
    expect(param.value).toBe(0.1);
    expect(param.valueAt(ctx.currentTime + 0.5)).toBe(0.1);
  });
});

describe('VC-012 AC setAccompanimentGain', () => {
  it('applies setTrackGain to every track except mine', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(1);
    const mineCalls = spyParam(trackGainOf(ctx, oscAt(ctx, C5)).gain);
    const voice2 = trackGainOf(ctx, oscAt(ctx, A4)).gain;
    const tenor = trackGainOf(ctx, oscAt(ctx, G3)).gain;
    player.setAccompanimentGain(0, 2);
    expect(mineCalls).toEqual([]);
    for (const p of [voice2, tenor]) {
      expect(p.valueAt(2)).toBeCloseTo(0.25, 9); // 0.5 → 0 over 2 s, halfway
      expect(p.valueAt(3)).toBeCloseTo(0, 9);
    }
    expect(player.getTrackGain('mine')).toBe(1);
    expect(player.getTrackGain('P1#2')).toBe(0);
    expect(player.getTrackGain('P2')).toBe(0);
  });

  it('uses the default ramp when rampSec is omitted, and stores the value when stopped', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.setAccompanimentGain(0.25);
    expect(player.getTrackGain('P2')).toBe(0.25);
    expect(player.getTrackGain('mine')).toBe(1);
    player.play();
    ctx.advance(1);
    const tenor = trackGainOf(ctx, oscAt(ctx, G3)).gain;
    player.setAccompanimentGain(0.75);
    expect(tenor.valueAt(1 + 0.025)).toBeCloseTo(0.5, 9);
    expect(tenor.valueAt(1 + 0.05)).toBeCloseTo(0.75, 9);
  });
});

describe('VC-012 AC transport and end quarter over all tracks', () => {
  it('the run ends at the latest note end of any track, not at the end of mine', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '2'); // mine (A4) ends at q2, Tenor at q4
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 3);
    vi.advanceTimersByTime(3500);
    expect(onEnded).not.toHaveBeenCalled();
    expect(player.isPlaying()).toBe(true);
    expect(player.positionQuarter()).toBeCloseTo(3, 9);
    expect(player.positionAtTime(LEAD_SEC + 3.9)).toBeCloseTo(3.9, 9);
    ctx.advance(1.01);
    vi.advanceTimersByTime(2000);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(false);
  });

  it('pause freezes the position; isPlaying/isPaused follow; stop resets to 0', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(LEAD_SEC + 1.5);
    player.pause();
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(true);
    ctx.advance(10);
    expect(player.positionQuarter()).toBeCloseTo(1.5, 9);
    expect(player.positionAtTime(ctx.currentTime)).toBeUndefined();
    player.stop();
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
  });

  it('positionAtTime is the same with and without a gain change mid-run (rate 0.5)', () => {
    const run = (change: boolean) => {
      const ctx = new FakeAudioContext();
      const player = createMixPlayer(ctx, score, 'P1', '1');
      player.setRate(0.5);
      player.play();
      ctx.advance(2);
      if (change) {
        player.setTrackGain('P2', 0, 1);
        player.setTrackGain('mine', 0.3);
      }
      return [0, 1, 3, 5, 7.9, 8.2].map((t) => player.positionAtTime(LEAD_SEC + t));
    };
    const plain = run(false);
    expect(run(true)).toEqual(plain);
    expect(plain[1]).toBeCloseTo(0.5, 9);
    expect(plain[4]).toBeCloseTo(3.95, 9);
    expect(plain[5]).toBeUndefined(); // past quarter 4
  });

  it('track gains survive a rate change while playing', () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    player.play();
    ctx.advance(1);
    player.setTrackGain('P2', 0.2, 0.1);
    ctx.advance(0.5); // ramp done
    const before = ctx.oscillators.length;
    player.setRate(0.75);
    const fresh = oscsAt(ctx.oscillators.slice(before), C4)[0];
    expect(trackGainOf(ctx, fresh).gain.valueAt(ctx.currentTime)).toBeCloseTo(0.2, 9);
  });
});

describe('VC-012 AC natural end', () => {
  /** Last release of the score: Tenor C4 written to q4, sounding until q4 − gap, plus release. */
  const LAST_STOP = LEAD_SEC + 4 - NOTE_GAP_SEC + RELEASE_SEC;
  /** Plays to just past the end quarter (q4 = LEAD + 4 s) and lets the end timer fire. */
  const runToEnd = () => {
    const ctx = new FakeAudioContext();
    const player = createMixPlayer(ctx, score, 'P1', '1');
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    const scheduled = new Map(ctx.oscillators.map((o) => [o, o.stopTime!]));
    ctx.advance(LEAD_SEC + 4.001);
    vi.advanceTimersByTime((LEAD_SEC + 4) * 1000 + 25); // end timer fires at ~LEAD + 4 s + 20 ms
    expect(onEnded).toHaveBeenCalledTimes(1);
    return { ctx, player, onEnded, scheduled };
  };

  it('no oscillator is stopped earlier than its own scheduled stop (note end + release)', () => {
    const { ctx, onEnded, scheduled } = runToEnd();
    expect(onEnded).toHaveBeenCalledTimes(1);
    for (const osc of ctx.oscillators) {
      for (const when of osc.stopCalls) expect(when).toBeGreaterThanOrEqual(scheduled.get(osc)!);
    }
    const last = oscAt(ctx, C4);
    expect(last.stopTime).toBeCloseTo(LAST_STOP, 9);
    expect(last.stopCalls).toHaveLength(1);
  });

  it('onEnded fires once; nodes are disconnected only after the last release', () => {
    const { ctx, onEnded } = runToEnd();
    const last = oscAt(ctx, C4);
    const master = masterOf(ctx);
    expect(last.disconnected).toBe(false);
    expect(master.disconnected).toBe(false);
    expect(reaches(last, ctx.destination)).toBe(true);
    // Still connected while the release of C4 rings (until LAST_STOP).
    const toLastStop = LAST_STOP - ctx.currentTime;
    expect(toLastStop).toBeGreaterThan(0);
    ctx.advance(toLastStop / 2);
    vi.advanceTimersByTime((toLastStop / 2) * 1000);
    expect(last.disconnected).toBe(false);
    // Past the last release (plus a margin): everything is disconnected.
    ctx.advance(RELEASE_SEC + 0.1);
    vi.advanceTimersByTime((RELEASE_SEC + 0.2) * 1000);
    expect(ctx.oscillators.every((o) => o.disconnected)).toBe(true);
    expect(ctx.gains.every((g) => g.disconnected)).toBe(true);
    expect(ctx.filters.every((f) => f.disconnected)).toBe(true);
    ctx.advance(10);
    vi.advanceTimersByTime(20_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('after the natural end the player is stopped at position 0', () => {
    const { player } = runToEnd();
    expect(player.isPlaying()).toBe(false);
    expect(player.isPaused()).toBe(false);
    expect(player.positionQuarter()).toBe(0);
  });

  it('a play() during the tail disconnects the old nodes immediately; the new run is untouched', () => {
    const { ctx, player } = runToEnd();
    const old = [...ctx.oscillators];
    const oldGains = [...ctx.gains];
    player.play();
    expect(old.every((o) => o.disconnected)).toBe(true);
    expect(oldGains.every((g) => g.disconnected)).toBe(true);
    const fresh = ctx.oscillators.slice(old.length);
    expect(fresh.length).toBeGreaterThan(0);
    // the old tail's timer must not disconnect the new run
    ctx.advance(0.5);
    vi.advanceTimersByTime(500);
    expect(fresh.some((o) => o.disconnected)).toBe(false);
    expect(player.isPlaying()).toBe(true);
  });

  it('stop() during the tail silences at once and disconnects', () => {
    const { ctx, player, onEnded } = runToEnd();
    const now = ctx.currentTime;
    player.stop();
    const last = oscAt(ctx, C4);
    expect(last.stopTime).toBeCloseTo(now, 9);
    expect(ctx.oscillators.every((o) => o.disconnected)).toBe(true);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('stop() and pause() during a run still cut every sounding note at once', () => {
    for (const action of ['stop', 'pause'] as const) {
      const ctx = new FakeAudioContext();
      const player = createMixPlayer(ctx, score, 'P1', '1');
      player.play();
      ctx.advance(LEAD_SEC + 0.5);
      const now = ctx.currentTime;
      player[action]();
      for (const osc of ctx.oscillators) {
        expect(osc.stopTime, action).toBeLessThanOrEqual(now + 1e-9);
        expect(osc.disconnected, action).toBe(true);
      }
    }
  });
});

describe('VC-012 AC createPartPlayer wraps the mix player with no accompaniment', () => {
  it('plays only the user notes (no triangle oscillators)', () => {
    const ctx = new FakeAudioContext();
    createPartPlayer(ctx, score, 'P1', '1').play();
    const notes = ctx.noteOscillators();
    expect(notes.map((o) => o.type)).toEqual(['sawtooth', 'sawtooth']);
    expect(oscsAt(notes, C5)).toHaveLength(1);
    expect(oscsAt(notes, E5)).toHaveLength(1);
  });

  it('ends at the end of the user notes, not the other parts', () => {
    const ctx = new FakeAudioContext();
    const player = createPartPlayer(ctx, score, 'P1', '2'); // A4 ends at q2
    const onEnded = vi.fn();
    player.onEnded = onEnded;
    player.play();
    ctx.advance(LEAD_SEC + 2.01);
    vi.advanceTimersByTime(3000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});
