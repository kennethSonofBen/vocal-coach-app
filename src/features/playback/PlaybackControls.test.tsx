import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import { LEAD_SEC } from '../../audio/partPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import { PlaybackControls } from './PlaybackControls.tsx';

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

/** 80 BPM; printed bar numbers differ from indices (pickup "0", then "1", "12a"). */
const score: Score = {
  parts: [
    { id: 'P1', name: 'Tenor', notes: [note(55, 0, 9)] },
    { id: 'P2', name: 'Bass', notes: [note(43, 0, 9)] },
    { id: 'E', name: 'Empty', notes: [] },
  ],
  measures: [
    { index: 0, number: '0', startQuarter: 0, durationQuarter: 1 },
    { index: 1, number: '1', startQuarter: 1, durationQuarter: 4 },
    { index: 2, number: '12a', startQuarter: 5, durationQuarter: 4 },
  ],
  tempos: [{ startQuarter: 0, bpm: 80 }],
};

function fakePlayer() {
  let position = 0;
  const calls: string[] = [];
  const player = {
    calls,
    play: vi.fn(() => void calls.push('play')),
    pause: vi.fn(() => void calls.push('pause')),
    stop: vi.fn(() => {
      calls.push('stop');
      position = 0;
    }),
    setRate: vi.fn((r: number) => void calls.push(`setRate ${r}`)),
    positionQuarter: () => position,
    positionAtTime: () => position,
    isPlaying: () => false,
    isPaused: () => false,
    onEnded: undefined as (() => void) | undefined,
    tracks: () => [],
    setTrackGain: vi.fn(),
    getTrackGain: () => undefined,
    setAccompanimentGain: () => {},
    setSingVowels: () => {},
    moveTo: (q: number) => (position = q),
  } satisfies MixPlayer & { moveTo(q: number): void; calls: string[] };
  return player;
}

/** FakeAudioContext that remembers every instance the component creates. */
let contexts: FakeAudioContext[] = [];
class RecordingAudioContext extends FakeAudioContext {
  constructor() {
    super();
    contexts.push(this);
  }
}

/** Pending animation frames by id; cancelAnimationFrame removes them like the browser. */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const runFrame = () =>
  act(() => {
    const pending = [...frames.values()];
    frames = new Map();
    pending.forEach((f) => f(0));
  });

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const renderWith = (player: ReturnType<typeof fakePlayer>, s = score, partId = 'P1') =>
  render(<PlaybackControls score={s} partId={partId} createPlayer={() => player} />);

beforeEach(() => {
  frames = new Map();
  contexts = [];
  vi.stubGlobal('AudioContext', RecordingAudioContext);
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    frames.set(nextFrame, f);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

describe('AC UI: controls shown for a selected part', () => {
  it('shows Play, a disabled Stop, the Tempo slider and the tempo text', () => {
    renderWith(fakePlayer());
    expect(button('Play')).toBeEnabled();
    expect(button('Stop')).toBeDisabled();
    const slider = screen.getByLabelText('Tempo');
    expect(slider).toHaveAttribute('type', 'range');
    expect(slider).toHaveAttribute('min', '50');
    expect(slider).toHaveAttribute('max', '100');
    expect(slider).toHaveAttribute('step', '5');
    expect(slider).toHaveValue('100');
    expect(screen.getByText('Tempo: 100% (80 BPM)')).toBeInTheDocument();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
  });

  it('uses 120 BPM when the score has no tempo mark', () => {
    renderWith(fakePlayer(), { ...score, tempos: [] });
    expect(screen.getByText('Tempo: 100% (120 BPM)')).toBeInTheDocument();
  });

  it('uses the first tempo mark and rounds to a whole BPM', () => {
    renderWith(fakePlayer(), {
      ...score,
      tempos: [
        { startQuarter: 0, bpm: 75 },
        { startQuarter: 4, bpm: 140 },
      ],
    });
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '55' } });
    expect(screen.getByText('Tempo: 55% (41 BPM)')).toBeInTheDocument(); // 41.25
  });

  it('shows nothing for a part with no notes or an unknown part', () => {
    const { unmount } = renderWith(fakePlayer(), score, 'E');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tempo')).not.toBeInTheDocument();
    unmount();
    renderWith(fakePlayer(), score, 'nope');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('AC UI: Play, Pause, Resume, Stop', () => {
  it('Play calls play() and becomes Pause; Stop is enabled', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(button('Pause')).toBeInTheDocument();
    expect(button('Stop')).toBeEnabled();
  });

  it('Pause calls pause(), becomes Resume and keeps the paused bar', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    player.moveTo(2);
    runFrame();
    click('Pause');
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(button('Resume')).toBeInTheDocument();
    expect(screen.getByText('Bar 1')).toBeInTheDocument();
    player.moveTo(7); // frames while paused must not move the bar
    runFrame();
    expect(screen.getByText('Bar 1')).toBeInTheDocument();
  });

  it('Resume calls play() again and becomes Pause', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    click('Pause');
    click('Resume');
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.calls.filter((c) => c === 'stop')).toHaveLength(0);
    expect(button('Pause')).toBeInTheDocument();
  });

  it.each([
    ['playing', ['Play']],
    ['paused', ['Play', 'Pause']],
  ])('Stop while %s calls stop(), shows Play, disables Stop, hides the bar', (_, steps) => {
    const player = fakePlayer();
    renderWith(player);
    steps.forEach(click);
    click('Stop');
    expect(player.stop).toHaveBeenCalledTimes(1);
    expect(button('Play')).toBeInTheDocument();
    expect(button('Stop')).toBeDisabled();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
  });
});

describe('AC UI: Bar N', () => {
  it('shows the printed measure number of the position, updated on animation frames', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    expect(screen.getByText('Bar 0')).toBeInTheDocument();
    player.moveTo(1.5);
    runFrame();
    expect(screen.getByText('Bar 1')).toBeInTheDocument();
    player.moveTo(6);
    runFrame();
    expect(screen.getByText('Bar 12a')).toBeInTheDocument();
    expect(screen.queryByText('Bar 2')).not.toBeInTheDocument();
  });

  it('is not shown when stopped', () => {
    renderWith(fakePlayer());
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
  });
});

describe('AC UI: tempo slider', () => {
  it('50% while playing shows "Tempo: 50% (40 BPM)" and calls setRate(0.5)', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '50' } });
    expect(screen.getByText('Tempo: 50% (40 BPM)')).toBeInTheDocument();
    expect(player.setRate).toHaveBeenLastCalledWith(0.5);
    expect(button('Pause')).toBeInTheDocument();
  });

  it('50% while stopped (after a Stop) calls setRate(0.5)', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    click('Stop');
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '50' } });
    expect(screen.getByText('Tempo: 50% (40 BPM)')).toBeInTheDocument();
    expect(player.setRate).toHaveBeenLastCalledWith(0.5);
  });

  it('50% before the first Play is applied to the player before it plays', () => {
    const player = fakePlayer();
    renderWith(player);
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '50' } });
    expect(screen.getByText('Tempo: 50% (40 BPM)')).toBeInTheDocument();
    click('Play');
    const playAt = player.calls.indexOf('play');
    expect(player.calls.slice(0, playAt)).toContain('setRate 0.5');
  });
});

describe('AC UI: onEnded', () => {
  it('returns the button to Play, disables Stop and hides the bar', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    act(() => player.onEnded?.());
    expect(button('Play')).toBeInTheDocument();
    expect(button('Stop')).toBeDisabled();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
  });
});

describe('AC UI: with the real player and a fake AudioContext', () => {
  const sixty: Score = {
    ...score,
    parts: [{ id: 'P1', name: 'Tenor', notes: [note(60, 0, 2), note(64, 3, 1)] }],
    tempos: [{ startQuarter: 0, bpm: 60 }],
  };

  it('creates the AudioContext lazily on the first Play, resumes it, closes it on unmount', () => {
    const { unmount } = render(<PlaybackControls score={sixty} partId="P1" />);
    expect(contexts).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '50' } });
    expect(contexts).toHaveLength(0);
    click('Play');
    expect(contexts).toHaveLength(1);
    expect(contexts[0].resumeCalls).toBeGreaterThan(0);
    click('Pause');
    click('Resume');
    expect(contexts).toHaveLength(1);
    unmount();
    expect(contexts[0].closed).toBe(true);
  });

  it('Resume continues from the paused position', () => {
    render(<PlaybackControls score={sixty} partId="P1" />);
    click('Play');
    const ctx = contexts[0];
    ctx.advance(LEAD_SEC + 1.5);
    click('Pause');
    ctx.advance(10);
    const before = ctx.noteOscillators().length;
    click('Resume');
    const resumed = ctx.noteOscillators().slice(before);
    expect(resumed.map((o) => o.startTime! - ctx.currentTime - LEAD_SEC)).toEqual([
      expect.closeTo(0, 9), // rest of the first note
      expect.closeTo(1.5, 9), // second note, 1.5 quarters after the pause point
    ]);
  });

  it('the next Play after Stop starts from the beginning', () => {
    render(<PlaybackControls score={sixty} partId="P1" />);
    click('Play');
    const ctx = contexts[0];
    ctx.advance(LEAD_SEC + 2.5);
    click('Pause');
    click('Stop');
    ctx.advance(1);
    const before = ctx.noteOscillators().length;
    click('Play');
    const fresh = ctx.noteOscillators().slice(before);
    expect(fresh).toHaveLength(2);
    expect(fresh[0].startTime).toBeCloseTo(ctx.currentTime + LEAD_SEC, 9);
    expect(fresh[1].startTime).toBeCloseTo(ctx.currentTime + LEAD_SEC + 3, 9);
    expect(screen.getByText('Bar 0')).toBeInTheDocument();
  });

  it('Stop silences every scheduled oscillator', () => {
    render(<PlaybackControls score={sixty} partId="P1" />);
    click('Play');
    const ctx = contexts[0];
    ctx.advance(LEAD_SEC + 0.5);
    click('Stop');
    for (const o of ctx.oscillators) {
      expect(o.stopTime).toBeLessThanOrEqual(ctx.currentTime);
      expect(o.disconnected).toBe(true);
    }
  });
});

describe('AC selection fix: new part or score stops the old playback', () => {
  it('stops the player when the part changes, and shows Play', () => {
    const player = fakePlayer();
    const { rerender } = renderWith(player);
    click('Play');
    rerender(<PlaybackControls score={score} partId="P2" createPlayer={() => player} />);
    expect(player.stop).toHaveBeenCalled();
    expect(button('Play')).toBeInTheDocument();
    expect(button('Stop')).toBeDisabled();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
  });

  it('stops the player when the score changes', () => {
    const player = fakePlayer();
    const { rerender } = renderWith(player);
    click('Play');
    click('Pause');
    rerender(<PlaybackControls score={{ ...score }} partId="P1" createPlayer={() => player} />);
    expect(player.stop).toHaveBeenCalled();
    expect(button('Play')).toBeInTheDocument();
  });

  it('uses a new player for the new part', () => {
    const players = [fakePlayer(), fakePlayer()];
    const factory = vi.fn((_ctx: unknown, _s: Score, id: string) =>
      id === 'P1' ? players[0] : players[1],
    );
    const { rerender } = render(
      <PlaybackControls score={score} partId="P1" createPlayer={factory} />,
    );
    click('Play');
    rerender(<PlaybackControls score={score} partId="P2" createPlayer={factory} />);
    click('Play');
    expect(factory).toHaveBeenLastCalledWith(expect.anything(), score, 'P2');
    expect(players[1].play).toHaveBeenCalledTimes(1);
    expect(players[0].play).toHaveBeenCalledTimes(1);
  });

  it('stops the player on unmount', () => {
    const player = fakePlayer();
    const { unmount } = renderWith(player);
    click('Play');
    unmount();
    expect(player.stop).toHaveBeenCalled();
  });
});

describe('AC12 (VC-010): optional shared AudioContext holder', () => {
  it('uses the holder on the first Play, lazily, and does not close it on unmount', () => {
    const ctx = new FakeAudioContext();
    const create = vi.fn(() => ctx);
    const audio = createAudioContextHolder(create);
    const createPlayer = vi.fn(() => fakePlayer());
    const { unmount } = render(
      <PlaybackControls score={score} partId="P1" createPlayer={createPlayer} audio={audio} />,
    );
    expect(create).not.toHaveBeenCalled();
    click('Play');
    expect(create).toHaveBeenCalledTimes(1);
    expect(createPlayer).toHaveBeenCalledWith(ctx, score, 'P1');
    expect(ctx.resumeCalls).toBe(1);
    expect(contexts).toHaveLength(0);
    unmount();
    expect(ctx.closed).toBe(false);
  });

  it('with a holder, Pause and Resume reuse the holder context and resume it', () => {
    const ctx = new FakeAudioContext();
    const create = vi.fn(() => ctx);
    const audio = createAudioContextHolder(create);
    const player = fakePlayer();
    render(
      <PlaybackControls score={score} partId="P1" createPlayer={() => player} audio={audio} />,
    );
    click('Play');
    click('Pause');
    click('Resume');
    expect(create).toHaveBeenCalledTimes(1);
    expect(ctx.resumeCalls).toBe(2);
    expect(contexts).toHaveLength(0);
  });

  it('with the real player, plays through the holder context and leaves it open on unmount', () => {
    const ctx = new FakeAudioContext();
    const audio = createAudioContextHolder(() => ctx);
    const { unmount } = render(<PlaybackControls score={score} partId="P1" audio={audio} />);
    expect(audio.peek()).toBeUndefined();
    click('Play');
    expect(audio.peek()).toBe(ctx);
    expect(ctx.oscillators.length).toBeGreaterThan(0);
    expect(contexts).toHaveLength(0);
    unmount();
    expect(ctx.closed).toBe(false);
  });

  it('without a holder it still creates its own context on Play and closes it on unmount', () => {
    const { unmount } = render(
      <PlaybackControls score={score} partId="P1" createPlayer={() => fakePlayer()} />,
    );
    expect(contexts).toHaveLength(0);
    click('Play');
    expect(contexts).toHaveLength(1);
    unmount();
    expect(contexts[0].closed).toBe(true);
  });
});

describe('VC-011: run events', () => {
  const renderRun = (player = fakePlayer()) => {
    const onRunStart = vi.fn();
    const onRunEnd = vi.fn();
    const props = { createPlayer: () => player, onRunStart, onRunEnd };
    const view = render(<PlaybackControls score={score} partId="P1" {...props} />);
    const rerenderWith = (s: Score, partId: string) =>
      view.rerender(<PlaybackControls score={s} partId={partId} {...props} />);
    return { player, onRunStart, onRunEnd, unmount: view.unmount, rerenderWith };
  };

  it('Play starts a run; Pause, Resume and tempo changes do not; Stop ends it', () => {
    const { player, onRunStart, onRunEnd } = renderRun();
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '80' } });
    click('Play');
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunStart).toHaveBeenCalledWith(player, 0, 0.8);
    click('Pause');
    click('Resume');
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '60' } });
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunEnd).not.toHaveBeenCalled();
    click('Stop');
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    click('Play');
    expect(onRunStart).toHaveBeenCalledTimes(2);
  });

  it('the player ending by itself ends the run as completed', () => {
    const { player, onRunEnd } = renderRun();
    click('Play');
    act(() => player.onEnded?.());
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('a part change or unmount during a run ends it as not completed', () => {
    const first = renderRun();
    click('Play');
    first.rerenderWith(score, 'P2');
    expect(first.onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    first.unmount();
    expect(first.onRunEnd).toHaveBeenCalledTimes(1); // no run was active

    const second = renderRun();
    click('Play');
    click('Pause');
    second.unmount();
    expect(second.onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-011 AC playback events', () => {
  it('AC events: Play from stopped at default tempo → onRunStart(player, 0, 1) once', () => {
    const player = fakePlayer();
    const onRunStart = vi.fn();
    render(
      <PlaybackControls
        score={score}
        partId="P1"
        createPlayer={() => player}
        onRunStart={onRunStart}
      />,
    );
    click('Play');
    expect(onRunStart).toHaveBeenCalledExactlyOnceWith(player, 0, 1);
  });

  it('AC events: a natural end then Play starts a new run; nothing ends twice', () => {
    const player = fakePlayer();
    const onRunStart = vi.fn();
    const onRunEnd = vi.fn();
    const { unmount } = render(
      <PlaybackControls
        score={score}
        partId="P1"
        createPlayer={() => player}
        onRunStart={onRunStart}
        onRunEnd={onRunEnd}
      />,
    );
    click('Play');
    act(() => player.onEnded?.());
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
    expect(button('Play')).toBeInTheDocument();
    click('Play');
    expect(onRunStart).toHaveBeenCalledTimes(2);
    click('Stop');
    expect(onRunEnd).toHaveBeenLastCalledWith(false);
    expect(onRunEnd).toHaveBeenCalledTimes(2);
    unmount(); // no run active any more
    expect(onRunEnd).toHaveBeenCalledTimes(2);
  });

  it('AC events: loading a different score during a run ends it with false', () => {
    const player = fakePlayer();
    const onRunEnd = vi.fn();
    const { rerender } = render(
      <PlaybackControls
        score={score}
        partId="P1"
        createPlayer={() => player}
        onRunEnd={onRunEnd}
      />,
    );
    click('Play');
    rerender(
      <PlaybackControls
        score={{ ...score }}
        partId="P1"
        createPlayer={() => player}
        onRunEnd={onRunEnd}
      />,
    );
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('AC events: pausing then stopping ends the run once with false', () => {
    const player = fakePlayer();
    const onRunEnd = vi.fn();
    const onRunStart = vi.fn();
    render(
      <PlaybackControls
        score={score}
        partId="P1"
        createPlayer={() => player}
        onRunStart={onRunStart}
        onRunEnd={onRunEnd}
      />,
    );
    click('Play');
    click('Pause');
    click('Stop');
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });

  it('AC events: the latest onRunEnd prop is used when the player ends', () => {
    const player = fakePlayer();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <PlaybackControls score={score} partId="P1" createPlayer={() => player} onRunEnd={first} />,
    );
    click('Play');
    rerender(
      <PlaybackControls score={score} partId="P1" createPlayer={() => player} onRunEnd={second} />,
    );
    act(() => player.onEnded?.());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('AC events: without run callbacks the controls still work', () => {
    const player = fakePlayer();
    render(<PlaybackControls score={score} partId="P1" createPlayer={() => player} />);
    click('Play');
    act(() => player.onEnded?.());
    expect(button('Play')).toBeInTheDocument();
  });
});

describe('VC-017: voice prop', () => {
  const withVoices = (n: (midi: number, s: number, d: number) => Note): Score => ({
    ...score,
    parts: [
      {
        id: 'C',
        name: 'Choir',
        notes: [
          { ...n(72, 0, 4), voice: '1' },
          { ...n(69, 0, 4), voice: '2' },
        ],
      },
    ],
  });
  const choir = withVoices(note);

  it('passes the voice to the player factory', () => {
    const factory = vi.fn(() => fakePlayer());
    render(<PlaybackControls score={choir} partId="C" voice="2" createPlayer={factory} />);
    click('Play');
    expect(factory).toHaveBeenCalledWith(expect.anything(), choir, 'C', '2');
  });

  it('a voice change stops the player and ends the run as not completed', () => {
    const player = fakePlayer();
    const onRunEnd = vi.fn();
    const props = { score: choir, partId: 'C', createPlayer: () => player, onRunEnd };
    const { rerender } = render(<PlaybackControls {...props} voice="1" />);
    click('Play');
    rerender(<PlaybackControls {...props} voice="2" />);
    expect(player.stop).toHaveBeenCalled();
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(button('Play')).toBeInTheDocument();
  });

  it('renders nothing when the selected voice has no notes', () => {
    const { container } = render(
      <PlaybackControls score={choir} partId="C" voice="9" createPlayer={() => fakePlayer()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('VC-017 AC controls: extra cases', () => {
  const choir: Score = {
    ...score,
    parts: [
      {
        id: 'C',
        name: 'Choir',
        notes: [
          { ...note(72, 0, 4), voice: '1' },
          { ...note(69, 0, 4), voice: '2' },
        ],
      },
    ],
  };

  it('without a voice the factory gets no voice (all voices)', () => {
    const factory = vi.fn(() => fakePlayer());
    render(<PlaybackControls score={choir} partId="C" createPlayer={factory} />);
    click('Play');
    expect(factory).toHaveBeenCalledTimes(1);
    expect((factory.mock.lastCall as unknown[])[2]).toBe('C');
    expect((factory.mock.lastCall as unknown[])[3]).toBeUndefined();
  });

  it('after a voice change, Play creates a new player with the new voice', () => {
    const factory = vi.fn(() => fakePlayer());
    const { rerender } = render(
      <PlaybackControls score={choir} partId="C" voice="1" createPlayer={factory} />,
    );
    click('Play');
    rerender(<PlaybackControls score={choir} partId="C" voice="2" createPlayer={factory} />);
    click('Play');
    expect(factory).toHaveBeenCalledTimes(2);
    expect((factory.mock.lastCall as unknown[])[3]).toBe('2');
  });

  it('switching from a voice back to all voices while playing ends the run', () => {
    const player = fakePlayer();
    const onRunEnd = vi.fn();
    const props = { score: choir, partId: 'C', createPlayer: () => player, onRunEnd };
    const { rerender } = render(<PlaybackControls {...props} voice="2" />);
    click('Play');
    rerender(<PlaybackControls {...props} />);
    expect(player.stop).toHaveBeenCalled();
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(button('Play')).toBeInTheDocument();
  });

  it('renders controls for an existing voice', () => {
    render(
      <PlaybackControls score={choir} partId="C" voice="1" createPlayer={() => fakePlayer()} />,
    );
    expect(button('Play')).toBeInTheDocument();
  });
});

describe('VC-012: Mix sliders', () => {
  const slider = (name: string) => screen.getByRole('slider', { name });

  it('shows one slider per track with defaults, and the headphones hint', () => {
    renderWith(fakePlayer());
    const group = screen.getByRole('group', { name: 'Mix' });
    expect(group).toBeInTheDocument();
    expect(slider('My part')).toHaveValue('100');
    expect(slider('Bass')).toHaveValue('50');
    expect(slider('Bass')).toHaveAttribute('step', '5');
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Empty' })).not.toBeInTheDocument();
    expect(
      screen.getByText('Use headphones so the microphone hears only you.'),
    ).toBeInTheDocument();
  });

  it('a single-part score shows only My part', () => {
    renderWith(fakePlayer(), { ...score, parts: [score.parts[0]] });
    const group = screen.getByRole('group', { name: 'Mix' });
    expect(within(group).getAllByRole('slider')).toEqual([slider('My part')]);
  });

  it('a move while playing calls setTrackGain', () => {
    const player = fakePlayer();
    renderWith(player);
    click('Play');
    fireEvent.change(slider('Bass'), { target: { value: '25' } });
    expect(player.setTrackGain).toHaveBeenLastCalledWith('P2', 0.25);
    expect(screen.getByText('25%')).toBeInTheDocument();
  });

  it('a move before the first Play is passed as options.gains', () => {
    const factory = vi.fn(() => fakePlayer());
    render(<PlaybackControls score={score} partId="P1" createPlayer={factory} />);
    fireEvent.change(slider('Bass'), { target: { value: '0' } });
    click('Play');
    expect(factory).toHaveBeenCalledWith(expect.anything(), score, 'P1', undefined, {
      gains: { P2: 0 },
    });
  });

  it('a part change resets the sliders to the defaults', () => {
    const player = fakePlayer();
    const { rerender } = renderWith(player);
    fireEvent.change(slider('My part'), { target: { value: '40' } });
    rerender(<PlaybackControls score={score} partId="P2" createPlayer={() => player} />);
    expect(slider('My part')).toHaveValue('100');
    expect(slider('Tenor')).toHaveValue('50');
  });
});
