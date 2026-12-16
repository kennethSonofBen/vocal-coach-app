// VC-028: the user's voice sings the lyric vowels (formant automation per run), and
// `setSingVowels` turns it off and on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lyric, Measure, Note, Score } from '../score/types.ts';
import {
  FakeAudioContext,
  type FakeAudioNode,
  type FakeBiquadFilter,
} from '../test/fakeAudioContext.ts';
import { createMixPlayer, LEAD_SEC } from './mixPlayer.ts';
import { FORMANTS, VOWEL_FORMANT_HZ, VOWEL_GLIDE_SEC, type Vowel } from './voiceTone.ts';

const note = (
  midi: number,
  startQuarter: number,
  durationQuarter: number,
  lyrics: Lyric[] = [],
  extra: Partial<Note> = {},
): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics,
  ...extra,
});
const lyric = (text: string, verse = '1'): Lyric[] => [{ verse, text }];

/** 60 BPM (1 quarter = 1 s). Mine: Glo q0, ry q1, a melisma note q2 (no lyric), be q3.
 * Vowels: oh from 0, ee from 1 (ry and be are both ee). Other: a held note 0–4. */
const score: Score = {
  parts: [
    {
      id: 'P1',
      name: 'Mine',
      notes: [
        note(67, 0, 1, lyric('Glo')),
        note(69, 1, 1, lyric('ry')),
        note(71, 2, 1),
        note(72, 3, 1, lyric('be')),
      ],
    },
    { id: 'P2', name: 'Other', notes: [note(48, 0, 4)] },
  ],
  measures: [],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

const noLyrics: Score = {
  ...score,
  parts: score.parts.map((p) => ({ ...p, notes: p.notes.map((n) => ({ ...n, lyrics: [] })) })),
};

const setup = (s: Score = score) => {
  const ctx = new FakeAudioContext();
  const player = createMixPlayer(ctx, s, 'P1');
  const onEnded = vi.fn();
  player.onEnded = onEnded;
  const advance = (sec: number) => {
    ctx.advance(sec);
    vi.advanceTimersByTime(sec * 1000);
  };
  return { ctx, player, onEnded, advance };
};

/** The formant filters of the latest run. */
const bank = (ctx: FakeAudioContext): FakeBiquadFilter[] => ctx.filters.slice(-3);
const nodeCount = (ctx: FakeAudioContext) =>
  ctx.filters.length + ctx.gains.length + ctx.oscillators.length;
const expectAt = (filters: FakeBiquadFilter[], vowel: Vowel, time?: number) => {
  filters.forEach((f, i) => {
    const value = time === undefined ? f.frequency.value : f.frequency.valueAt(time);
    expect(value).toBeCloseTo(VOWEL_FORMANT_HZ[vowel][i], 6);
  });
};
const expectNoEvents = (filters: FakeBiquadFilter[]) => {
  for (const f of filters) expect(f.frequency.events).toEqual([]);
};
/** Expects each filter to glide from `from` to `to` at `time` and to have no other events. */
const expectGlides = (
  filters: FakeBiquadFilter[],
  glides: { time: number; from: Vowel; to: Vowel; glide?: number }[],
) => {
  filters.forEach((f, i) => {
    expect(f.frequency.events).toHaveLength(glides.length * 2);
    glides.forEach(({ time, from, to, glide = VOWEL_GLIDE_SEC }, k) => {
      const [set, ramp] = f.frequency.events.slice(2 * k, 2 * k + 2);
      expect(set.kind).toBe('set');
      expect(set.value).toBe(VOWEL_FORMANT_HZ[from][i]);
      expect(set.time).toBeCloseTo(time, 9);
      expect(ramp.kind).toBe('ramp');
      expect(ramp.value).toBe(VOWEL_FORMANT_HZ[to][i]);
      expect(ramp.time).toBeCloseTo(time + glide, 9);
    });
  });
};
const reached = (node: FakeAudioNode, seen = new Set<FakeAudioNode>()) => {
  seen.add(node);
  for (const c of node.connections) if ('connections' in c && !seen.has(c)) reached(c, seen);
  return seen;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('VC-028 vowel automation of the formant bank', () => {
  it('play from 0: starts at oh and glides to ee at LEAD_SEC + 1 only', () => {
    const { ctx, player } = setup();
    player.play(0);
    expect(ctx.filters).toHaveLength(3);
    const filters = bank(ctx);
    expectAt(filters, 'oh');
    filters.forEach((f, i) => {
      expect(f.type).toBe('bandpass');
      expect(f.Q.value).toBe(FORMANTS[i].q);
    });
    expectGlides(filters, [{ time: LEAD_SEC + 1, from: 'oh', to: 'ee' }]);
    expectAt(filters, 'oh', LEAD_SEC + 1 - 1e-6);
    expectAt(filters, 'ee', LEAD_SEC + 1 + VOWEL_GLIDE_SEC);
    expectAt(filters, 'ee', LEAD_SEC + 3.5);
  });

  it('keeps the gain after each filter unchanged', () => {
    const { ctx, player } = setup();
    player.play(0);
    bank(ctx).forEach((f, i) => {
      const gain = f.connections[0] as unknown as { gain: { value: number } };
      expect(gain.gain.value).toBe(FORMANTS[i].gain);
    });
  });

  it('pause in the melisma and resume: the new bank starts at ee with no events', () => {
    const { ctx, player, advance } = setup();
    player.play(0);
    advance(LEAD_SEC + 2.5);
    player.pause();
    player.play();
    expect(ctx.filters).toHaveLength(6);
    expectAt(bank(ctx), 'ee');
    expectNoEvents(bank(ctx));
  });

  it('setRate(0.5) mid-run: the new bank uses the new rate', () => {
    const { ctx, player, advance } = setup();
    player.play(0);
    advance(LEAD_SEC + 0.5);
    player.setRate(0.5);
    const startAt = ctx.currentTime + LEAD_SEC;
    expectAt(bank(ctx), 'oh');
    // From quarter 0.5 to 1 at half speed: 1 s.
    expectGlides(bank(ctx), [{ time: startAt + 1, from: 'oh', to: 'ee' }]);
  });

  it('a loop range schedules no change at or after its end', () => {
    const { ctx, player } = setup();
    player.play(0, 1);
    expectAt(bank(ctx), 'oh');
    expectNoEvents(bank(ctx));
  });

  it('a two-verse note in a repeated bar sings verse 1 on pass 1 and verse 2 on pass 2', () => {
    const measures: Measure[] = [
      { index: 0, number: '1', startQuarter: 0, durationQuarter: 1, writtenIndex: 0, pass: 1 },
      { index: 1, number: '1', startQuarter: 1, durationQuarter: 1, writtenIndex: 0, pass: 2 },
    ];
    const both: Lyric[] = [
      { verse: '1', text: 'Glo' },
      { verse: '2', text: 'to' },
    ];
    const repeated: Score = {
      parts: [
        {
          id: 'P1',
          name: 'Mine',
          notes: [note(67, 0, 1, both), note(67, 1, 1, both, { measureIndex: 1 })],
        },
      ],
      measures,
      tempos: [{ startQuarter: 0, bpm: 60 }],
    };
    const { ctx, player } = setup(repeated);
    player.play(0);
    expectAt(bank(ctx), 'oh');
    expectGlides(bank(ctx), [{ time: LEAD_SEC + 1, from: 'oh', to: 'oo' }]);
  });

  it('a chord on the mine track gets one vowel per start time', () => {
    const chord: Score = {
      parts: [
        {
          id: 'P1',
          name: 'Mine',
          notes: [
            note(67, 0, 1, lyric('Glo')),
            note(64, 0, 1, lyric('be'), { chord: true }),
            note(65, 1, 1, lyric('to')),
          ],
        },
      ],
      measures: [],
      tempos: [{ startQuarter: 0, bpm: 60 }],
    };
    const { ctx, player } = setup(chord);
    player.play(0);
    expect(ctx.filters).toHaveLength(3);
    expectAt(bank(ctx), 'oh');
    expectGlides(bank(ctx), [{ time: LEAD_SEC + 1, from: 'oh', to: 'oo' }]);
  });

  it('every event time is finite and at or after the run start', () => {
    const { ctx, player, advance } = setup();
    player.play(0);
    advance(LEAD_SEC + 0.3);
    player.setRate(1.5);
    const startAt = ctx.currentTime + LEAD_SEC;
    advance(0.2);
    player.pause();
    player.play(0.5, 3);
    const lastStart = ctx.currentTime + LEAD_SEC;
    const runs = [
      { filters: ctx.filters.slice(0, 3), startAt: LEAD_SEC },
      { filters: ctx.filters.slice(3, 6), startAt },
      { filters: ctx.filters.slice(6, 9), startAt: lastStart },
    ];
    for (const run of runs) {
      for (const f of run.filters) {
        for (const e of f.frequency.events) {
          expect(Number.isFinite(e.time)).toBe(true);
          expect(e.time).toBeGreaterThanOrEqual(run.startAt);
        }
      }
    }
  });

  it('accompaniment notes still reach no biquad filter', () => {
    const { ctx, player } = setup();
    player.play(0);
    const accompaniment = ctx.noteOscillators().filter((o) => o.type === 'triangle');
    expect(accompaniment.length).toBeGreaterThan(0);
    for (const osc of accompaniment) {
      expect([...reached(osc)].some((n) => n.kind === 'biquad')).toBe(false);
    }
  });

  it('no lyrics: three filters at ah, no automation events', () => {
    const { ctx, player } = setup(noLyrics);
    player.play(0);
    expect(ctx.filters).toHaveLength(3);
    expectAt(bank(ctx), 'ah');
    expectNoEvents(bank(ctx));
  });
});

describe('VC-028 setSingVowels', () => {
  it('off before play(0): three filters at ah, no events', () => {
    const { ctx, player } = setup();
    player.setSingVowels(false);
    player.play(0);
    expect(ctx.filters).toHaveLength(3);
    expectAt(bank(ctx), 'ah');
    expectNoEvents(bank(ctx));
  });

  it('off while playing restarts from the position with a plain ah bank, then on again', () => {
    const { ctx, player, onEnded, advance } = setup();
    player.play(0);
    advance(LEAD_SEC + 1.5);
    expect(player.positionQuarter()).toBeCloseTo(1.5, 6);
    const oldFilters = [...ctx.filters];
    const oldOscs = [...ctx.oscillators];

    player.setSingVowels(false);
    const startAt = ctx.currentTime + LEAD_SEC;
    expect(oldFilters.every((f) => f.disconnected)).toBe(true);
    expect(oldOscs.every((o) => o.disconnected)).toBe(true);
    const newOscs = ctx.noteOscillators().filter((o) => !oldOscs.includes(o));
    expect(newOscs.length).toBeGreaterThan(0);
    for (const o of newOscs) expect(o.startTime!).toBeGreaterThanOrEqual(startAt - 1e-9);
    expect(ctx.filters).toHaveLength(6);
    expectAt(bank(ctx), 'ah');
    expectNoEvents(bank(ctx));
    expect(player.isPlaying()).toBe(true);
    expect(onEnded).not.toHaveBeenCalled();
    expect(player.positionQuarter()).toBeCloseTo(1.5, 6);
    advance(LEAD_SEC + 0.5);
    expect(player.positionQuarter()).toBeCloseTo(2, 6);

    player.setSingVowels(true);
    expect(ctx.filters).toHaveLength(9);
    expectAt(bank(ctx), 'ee');
    expectNoEvents(bank(ctx));
    expect(player.isPlaying()).toBe(true);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('on again before a change: the new bank has the remaining changes', () => {
    const { ctx, player, advance } = setup();
    player.setSingVowels(false);
    player.play(0);
    advance(LEAD_SEC + 0.5);
    player.setSingVowels(true);
    const startAt = ctx.currentTime + LEAD_SEC;
    expectAt(bank(ctx), 'oh');
    expectGlides(bank(ctx), [{ time: startAt + 0.5, from: 'oh', to: 'ee' }]);
  });

  it('the current value, or a part with no lyrics, creates no new nodes', () => {
    const { ctx, player } = setup();
    player.play(0);
    const count = nodeCount(ctx);
    player.setSingVowels(true);
    expect(nodeCount(ctx)).toBe(count);

    const plain = setup(noLyrics);
    plain.player.play(0);
    const plainCount = nodeCount(plain.ctx);
    plain.player.setSingVowels(false);
    plain.player.setSingVowels(true);
    expect(nodeCount(plain.ctx)).toBe(plainCount);
    expect(plain.player.isPlaying()).toBe(true);
  });

  it('while paused: no new nodes; resume uses the stored flag', () => {
    const { ctx, player, advance } = setup();
    player.play(0);
    advance(LEAD_SEC + 0.5);
    player.pause();
    const count = nodeCount(ctx);
    player.setSingVowels(false);
    expect(nodeCount(ctx)).toBe(count);
    expect(player.isPaused()).toBe(true);
    player.play();
    expectAt(bank(ctx), 'ah');
    expectNoEvents(bank(ctx));
  });

  it('after stop() or a natural end, the next play() uses the stored flag', () => {
    const { ctx, player, onEnded, advance } = setup();
    player.play(0);
    player.stop();
    player.setSingVowels(false);
    player.play(0);
    expectAt(bank(ctx), 'ah');
    expectNoEvents(bank(ctx));

    advance(LEAD_SEC + 5);
    expect(onEnded).toHaveBeenCalledTimes(1);
    const count = nodeCount(ctx);
    player.setSingVowels(true);
    expect(nodeCount(ctx)).toBe(count);
    player.play(0);
    expectAt(bank(ctx), 'oh');
    expectGlides(bank(ctx), [{ time: ctx.currentTime + LEAD_SEC + 1, from: 'oh', to: 'ee' }]);
  });

  it('in a range run, a toggle restart keeps the range end', () => {
    const { ctx, player, onEnded, advance } = setup();
    player.play(0, 2);
    advance(LEAD_SEC + 0.5);
    player.setSingVowels(false);
    player.setSingVowels(true);
    // The restarted bank schedules the change at quarter 1 but nothing at or after quarter 2.
    expectGlides(bank(ctx), [{ time: ctx.currentTime + LEAD_SEC + 0.5, from: 'oh', to: 'ee' }]);
    advance(LEAD_SEC + 1.4);
    expect(onEnded).not.toHaveBeenCalled();
    advance(0.2);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(player.isPlaying()).toBe(false);
  });
});
