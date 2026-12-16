// VC-012 acceptance tests for the Mix sliders, written from docs/specs/VC-012.md.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import type { MixPlayer, MixPlayerOptions } from '../../audio/mixPlayer.ts';
import type { AudioContextLike } from '../../audio/partPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import {
  FakeAudioContext,
  type FakeGain,
  type FakeOscillator,
} from '../../test/fakeAudioContext.ts';
import { PlaybackControls } from './PlaybackControls.tsx';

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

/** Tenor (voices 1 and 2), Bass, and an empty part. */
const score: Score = {
  parts: [
    { id: 'T', name: 'Tenor', notes: [note(55, 0, 8, '1'), note(52, 0, 8, '2')] },
    { id: 'B', name: 'Bass', notes: [note(43, 0, 8)] },
    { id: 'E', name: 'Empty', notes: [] },
  ],
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 8 }],
  tempos: [{ startQuarter: 0, bpm: 120 }],
};
const G3 = 195.9977;
const G2 = 97.9989;

function fakePlayer() {
  return {
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    setRate: vi.fn(),
    positionQuarter: () => 0,
    positionAtTime: () => 0,
    isPlaying: () => false,
    isPaused: () => false,
    onEnded: undefined as (() => void) | undefined,
    tracks: () => [],
    setTrackGain: vi.fn(),
    getTrackGain: () => undefined,
    setAccompanimentGain: vi.fn(),
    setSingVowels: vi.fn(),
  } satisfies MixPlayer;
}
type Factory = (
  ctx: AudioContextLike,
  score: Score,
  partId: string,
  voice?: string,
  options?: MixPlayerOptions,
) => MixPlayer;

const slider = (name: string) => screen.getByRole('slider', { name });
const sliderNames = () =>
  within(screen.getByRole('group', { name: 'Mix' }))
    .getAllByRole('slider')
    .map((s) => s.closest('label')!.textContent!.trim());
const move = (name: string, value: number) =>
  fireEvent.change(slider(name), { target: { value: String(value) } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('VC-012 AC controls: default createPlayer is createMixPlayer', () => {
  /** Track gain of an oscillator: the gain feeding the single master (the gain into destination). */
  const trackGain = (ctx: FakeAudioContext, osc: FakeOscillator): FakeGain => {
    const master = ctx.gains.find((g) => g.connections.includes(ctx.destination))!;
    let node: { connections: unknown[] } = osc;
    while (!node.connections.includes(master)) node = node.connections[0] as typeof node;
    return node as FakeGain;
  };
  const at = (ctx: FakeAudioContext, hz: number) =>
    ctx.noteOscillators().find((o) => Math.abs(o.frequency.value - hz) < 0.5)!;

  it('without createPlayer, Play mixes the user part (voice tone) with the others (triangle)', () => {
    const ctx = new FakeAudioContext();
    render(
      <PlaybackControls
        score={score}
        partId="T"
        voice="1"
        audio={createAudioContextHolder(() => ctx)}
      />,
    );
    click('Play');
    expect(at(ctx, G3).type).toBe('sawtooth');
    expect(at(ctx, G2).type).toBe('triangle');
    expect(at(ctx, 164.8138).type).toBe('triangle'); // E3, Tenor voice 2
  });

  it('a slider moved before the first Play sets that track gain in the real player', () => {
    const ctx = new FakeAudioContext();
    render(
      <PlaybackControls score={score} partId="T" audio={createAudioContextHolder(() => ctx)} />,
    );
    move('Bass', 20);
    click('Play');
    expect(trackGain(ctx, at(ctx, G2)).gain.value).toBeCloseTo(0.2, 9);
    expect(trackGain(ctx, at(ctx, G3)).gain.value).toBe(1);
  });

  it('a slider moved while playing ramps the real track gain', () => {
    const ctx = new FakeAudioContext();
    render(
      <PlaybackControls score={score} partId="T" audio={createAudioContextHolder(() => ctx)} />,
    );
    click('Play');
    const param = trackGain(ctx, at(ctx, G2)).gain;
    expect(param.value).toBe(0.5);
    ctx.advance(1);
    move('Bass', 100);
    expect(param.valueAt(2)).toBeCloseTo(1, 9);
  });
});

describe('VC-012 AC controls: Mix group with one slider per track', () => {
  it('no voice: "My part" then each other part with notes; empty parts have no slider', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    expect(sliderNames()).toEqual(['My part', 'Bass']);
  });

  it('with a voice: "My part", the other voice of the part, then the other parts', () => {
    render(<PlaybackControls score={score} partId="T" voice="1" createPlayer={fakePlayer} />);
    expect(sliderNames()).toEqual(['My part', 'Tenor, voice 2', 'Bass']);
  });

  it('each slider is a 0–100 range with step 5; defaults My part 100%, others 50%', () => {
    render(<PlaybackControls score={score} partId="T" voice="2" createPlayer={fakePlayer} />);
    const group = screen.getByRole('group', { name: 'Mix' });
    for (const s of within(group).getAllByRole('slider')) {
      expect(s).toHaveAttribute('type', 'range');
      expect(s).toHaveAttribute('min', '0');
      expect(s).toHaveAttribute('max', '100');
      expect(s).toHaveAttribute('step', '5');
    }
    expect(slider('My part')).toHaveValue('100');
    expect(slider('Tenor, voice 1')).toHaveValue('50');
    expect(slider('Bass')).toHaveValue('50');
    expect(within(group).getAllByText('50%')).toHaveLength(2);
    expect(within(group).getAllByText('100%')).toHaveLength(1);
  });

  it('each slider shows its own % value, updated when moved', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    move('Bass', 35);
    const row = slider('Bass').closest('label')!.parentElement!;
    expect(row).toHaveTextContent('35%');
    expect(slider('My part').closest('label')!.parentElement!).toHaveTextContent('100%');
  });

  it('a single-part score with no voice selected shows only My part', () => {
    const solo: Score = { ...score, parts: [score.parts[1]] };
    render(<PlaybackControls score={solo} partId="B" createPlayer={fakePlayer} />);
    expect(sliderNames()).toEqual(['My part']);
  });

  it('shows the headphones hint under the sliders, inside the Mix group', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    const group = screen.getByRole('group', { name: 'Mix' });
    const hint = within(group).getByText('Use headphones so the microphone hears only you.');
    const sliders = within(group).getAllByRole('slider');
    // the hint follows the last slider in document order
    expect(
      sliders.at(-1)!.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('VC-012 AC controls: slider moves and options', () => {
  it('moving sliders while playing calls setTrackGain(id, percent / 100)', () => {
    const player = fakePlayer();
    render(<PlaybackControls score={score} partId="T" voice="1" createPlayer={() => player} />);
    click('Play');
    move('My part', 80);
    expect(player.setTrackGain).toHaveBeenLastCalledWith('mine', 0.8);
    move('Tenor, voice 2', 5);
    expect(player.setTrackGain).toHaveBeenLastCalledWith('T#2', 0.05);
    move('Bass', 0);
    expect(player.setTrackGain).toHaveBeenLastCalledWith('B', 0);
  });

  it('sliders moved before the first Play are passed as options.gains (fractions)', () => {
    const factory = vi.fn<Factory>(() => fakePlayer());
    render(<PlaybackControls score={score} partId="T" voice="1" createPlayer={factory} />);
    move('My part', 70);
    move('Bass', 15);
    click('Play');
    expect(factory).toHaveBeenCalledTimes(1);
    const options = factory.mock.calls[0][4];
    expect(options?.gains).toEqual({ mine: 0.7, B: 0.15 });
  });

  it('with no slider moved the player gets the defaults (no gains option)', () => {
    const factory = vi.fn<Factory>(() => fakePlayer());
    render(<PlaybackControls score={score} partId="T" createPlayer={factory} />);
    click('Play');
    expect(factory.mock.calls[0].slice(1, 3)).toEqual([score, 'T']);
    expect(factory.mock.calls[0][4]?.gains ?? {}).toEqual({});
  });

  it('createPlayer keeps the (ctx, score, partId, voice) signature', () => {
    const factory = vi.fn<Factory>(() => fakePlayer());
    const ctx = new FakeAudioContext();
    render(
      <PlaybackControls
        score={score}
        partId="T"
        voice="2"
        createPlayer={factory}
        audio={createAudioContextHolder(() => ctx)}
      />,
    );
    click('Play');
    expect(factory.mock.calls[0].slice(0, 4)).toEqual([ctx, score, 'T', '2']);
  });
});

describe('VC-012 AC controls: changing score, part or voice resets the sliders', () => {
  const defaultsShown = () => {
    for (const name of sliderNames()) {
      expect(slider(name)).toHaveValue(name === 'My part' ? '100' : '50');
    }
  };

  it('part change', () => {
    const { rerender } = render(
      <PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />,
    );
    move('My part', 10);
    move('Bass', 10);
    rerender(<PlaybackControls score={score} partId="B" createPlayer={fakePlayer} />);
    expect(sliderNames()).toEqual(['My part', 'Tenor']);
    defaultsShown();
  });

  it('voice change, and the next Play gets no stale gains', () => {
    const factory = vi.fn<Factory>(() => fakePlayer());
    const { rerender } = render(
      <PlaybackControls score={score} partId="T" voice="1" createPlayer={factory} />,
    );
    move('Bass', 10);
    move('Tenor, voice 2', 0);
    rerender(<PlaybackControls score={score} partId="T" voice="2" createPlayer={factory} />);
    expect(sliderNames()).toEqual(['My part', 'Tenor, voice 1', 'Bass']);
    defaultsShown();
    click('Play');
    expect(factory.mock.calls.at(-1)![4]?.gains ?? {}).toEqual({});
  });

  it('score change', () => {
    const { rerender } = render(
      <PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />,
    );
    move('Bass', 90);
    const other: Score = { ...score, parts: score.parts.map((p) => ({ ...p })) };
    rerender(<PlaybackControls score={other} partId="T" createPlayer={fakePlayer} />);
    defaultsShown();
    expect(slider('Bass')).toHaveValue('50');
  });
});

describe('VC-012 AC controls: scoring unchanged', () => {
  it('onRunStart receives the MixPlayer that createPlayer returned', () => {
    const player = fakePlayer();
    const onRunStart = vi.fn();
    render(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={() => player}
        onRunStart={onRunStart}
      />,
    );
    click('Play');
    expect(onRunStart).toHaveBeenCalledExactlyOnceWith(player, 0, 1);
  });
});

describe('VC-013 mixOverride', () => {
  const stage = (minePercent: number, accompanimentPercent: number) => ({
    minePercent,
    accompanimentPercent,
  });
  const percentOf = (name: string) => (slider(name) as HTMLInputElement).value;

  it('disables every slider and shows the override values', () => {
    render(
      <PlaybackControls
        score={score}
        partId="T"
        voice="1"
        createPlayer={fakePlayer}
        mixOverride={stage(100, 25)}
      />,
    );
    expect(sliderNames()).toEqual(['My part', 'Tenor, voice 2', 'Bass']);
    for (const name of sliderNames()) expect(slider(name)).toBeDisabled();
    expect([percentOf('My part'), percentOf('Tenor, voice 2'), percentOf('Bass')]).toEqual([
      '100',
      '25',
      '25',
    ]);
    expect(screen.getByRole('group', { name: 'Mix' })).toHaveTextContent(/Bass\s*25%/);
  });

  it('a new player gets the override as options.gains; a live player gets ramped changes', () => {
    const player = fakePlayer();
    const factory = vi.fn<Factory>(() => player);
    const { rerender } = render(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={factory}
        mixOverride={stage(100, 0)}
      />,
    );
    click('Play');
    expect(factory.mock.calls[0][4]).toEqual({ gains: { mine: 1, B: 0 } });
    player.setTrackGain.mockClear();
    rerender(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={factory}
        mixOverride={stage(0, 100)}
      />,
    );
    expect(player.setTrackGain.mock.calls).toEqual([
      ['mine', 0, 1],
      ['B', 1, 1],
    ]);
  });

  it('turning the override off keeps its values and enables the sliders', () => {
    const player = fakePlayer();
    const factory = vi.fn<Factory>(() => player);
    const { rerender } = render(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={factory}
        mixOverride={stage(100, 50)}
      />,
    );
    rerender(<PlaybackControls score={score} partId="T" createPlayer={factory} />);
    expect(slider('Bass')).toBeEnabled();
    expect(percentOf('Bass')).toBe('50');
    rerender(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={factory}
        mixOverride={stage(100, 25)}
      />,
    );
    rerender(<PlaybackControls score={score} partId="T" createPlayer={factory} />);
    expect(percentOf('Bass')).toBe('25');
    expect(percentOf('My part')).toBe('100');
    move('Bass', 70);
    click('Play');
    expect(factory.mock.calls[0][4]).toEqual({ gains: { mine: 1, B: 0.7 } });
    expect(player.setTrackGain).not.toHaveBeenCalled();
  });

  it('a new selection with the override turned off in the same render starts from the defaults', () => {
    const solo: Score = { ...score, parts: [score.parts[1]] };
    const player = fakePlayer();
    const factory = vi.fn<Factory>(() => player);
    const { rerender } = render(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={factory}
        mixOverride={stage(0, 100)}
      />,
    );
    expect(percentOf('My part')).toBe('0');
    rerender(<PlaybackControls score={solo} partId="B" createPlayer={factory} />);
    expect(sliderNames()).toEqual(['My part']);
    expect(percentOf('My part')).toBe('100');
    expect(slider('My part')).toBeEnabled();
    click('Play');
    expect(factory).toHaveBeenCalledOnce();
    expect(factory.mock.calls[0][4]).toBeUndefined();
  });
});
