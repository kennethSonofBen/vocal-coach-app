// VC-014: the Bars group (range, start from bar, loop) of PlaybackControls.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { LOOP_GAP_SEC, PlaybackControls } from './PlaybackControls.tsx';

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

/** Bars "1", "2", "3" of 4 quarters. */
const score: Score = {
  parts: [
    { id: 'P1', name: 'Tenor', notes: [note(55, 0, 12)] },
    { id: 'P2', name: 'Bass', notes: [note(43, 0, 12)] },
  ],
  measures: ['1', '2', '3'].map((number, index) => ({
    index,
    number,
    startQuarter: index * 4,
    durationQuarter: 4,
  })),
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

function fakePlayer() {
  let position = 0;
  const player = {
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    setRate: vi.fn(),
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
  } satisfies MixPlayer & { moveTo(q: number): void };
  return player;
}

const setup = () => {
  const player = fakePlayer();
  const onRunStart = vi.fn();
  const onRunEnd = vi.fn();
  const props = { createPlayer: () => player, onRunStart, onRunEnd };
  const view = render(<PlaybackControls score={score} partId="P1" {...props} />);
  const rerenderWith = (partId: string) =>
    view.rerender(<PlaybackControls score={score} partId={partId} {...props} />);
  return { player, onRunStart, onRunEnd, unmount: view.unmount, rerenderWith };
};

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const loopBox = () => screen.getByRole('checkbox', { name: 'Loop' });
const end = (player: ReturnType<typeof fakePlayer>) => act(() => player.onEnded?.());
const gap = () => act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('VC-014 Bars inputs', () => {
  it('shows empty From/To bar inputs and an unchecked Loop', () => {
    setup();
    expect(screen.getByLabelText('From bar')).toHaveValue('');
    expect(screen.getByLabelText('To bar')).toHaveValue('');
    expect(loopBox()).not.toBeChecked();
  });

  it('invalid input shows the error and disables Play', () => {
    setup();
    type('From bar', '99');
    expect(screen.getByText('Bar 99 is not in this score.')).toBeInTheDocument();
    expect(button('Play')).toBeDisabled();
    type('From bar', '3');
    type('To bar', '2');
    expect(screen.getByText('Bar 2 does not come after bar 3.')).toBeInTheDocument();
    type('To bar', '3');
    expect(button('Play')).toBeEnabled();
  });

  it('inputs are disabled unless stopped; Loop stays enabled', () => {
    setup();
    click('Play');
    expect(screen.getByLabelText('From bar')).toBeDisabled();
    expect(screen.getByLabelText('To bar')).toBeDisabled();
    expect(loopBox()).toBeEnabled();
    click('Pause');
    expect(screen.getByLabelText('From bar')).toBeDisabled();
    click('Stop');
    expect(screen.getByLabelText('From bar')).toBeEnabled();
  });

  it('resets on part change', () => {
    const { rerenderWith } = setup();
    type('From bar', '2');
    type('To bar', '3');
    fireEvent.click(loopBox());
    rerenderWith('P2');
    expect(screen.getByLabelText('From bar')).toHaveValue('');
    expect(screen.getByLabelText('To bar')).toHaveValue('');
    expect(loopBox()).not.toBeChecked();
  });
});

describe('VC-014 Play with a range', () => {
  it('empty inputs: play(0) and onRunStart without toQuarter', () => {
    const { player, onRunStart } = setup();
    click('Play');
    expect(player.play).toHaveBeenCalledExactlyOnceWith(0);
    expect(onRunStart).toHaveBeenCalledExactlyOnceWith(player, 0, 1);
  });

  it('From–To: plays the range and passes toQuarter', () => {
    const { player, onRunStart } = setup();
    type('From bar', '2');
    type('To bar', '2');
    click('Play');
    expect(player.play).toHaveBeenCalledExactlyOnceWith(4, 8);
    expect(onRunStart).toHaveBeenCalledExactlyOnceWith(player, 4, 1, 8);
  });

  it('From only, Loop off: start from bar N, plays to the end once', () => {
    const { player, onRunEnd } = setup();
    type('From bar', '2');
    click('Play');
    expect(player.play).toHaveBeenCalledExactlyOnceWith(4);
    end(player);
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
    expect(button('Play')).toBeInTheDocument();
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
  });
});

describe('VC-014 Loop', () => {
  const startLoop = () => {
    const ctx = setup();
    type('From bar', '2');
    type('To bar', '2');
    fireEvent.click(loopBox());
    click('Play');
    return ctx;
  };

  it('restarts after the gap, stays playing, counts passes', () => {
    const { player, onRunStart, onRunEnd } = startLoop();
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    player.moveTo(5);
    end(player);
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
    expect(button('Pause')).toBeInTheDocument();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000 - 1));
    expect(player.play).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenLastCalledWith(4, 8);
    expect(onRunStart).toHaveBeenCalledTimes(2);
    expect(onRunStart).toHaveBeenLastCalledWith(player, 4, 1, 8);
    expect(screen.getByText('Loop 2')).toBeInTheDocument();
  });

  it('Pause in the gap cancels the restart; Resume starts the next pass at once', () => {
    const { player, onRunStart } = startLoop();
    end(player);
    click('Pause');
    expect(button('Resume')).toBeInTheDocument();
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
    click('Resume');
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenLastCalledWith(4, 8);
    expect(onRunStart).toHaveBeenCalledTimes(2);
    expect(button('Pause')).toBeInTheDocument();
    expect(screen.getByText('Loop 2')).toBeInTheDocument();
  });

  it('Stop in the gap cancels the restart without another onRunEnd', () => {
    const { player, onRunEnd } = startLoop();
    end(player);
    click('Stop');
    expect(button('Play')).toBeInTheDocument();
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('Loop off while playing: the pass ends normally and playback stops', () => {
    const { player } = startLoop();
    fireEvent.click(loopBox());
    expect(button('Pause')).toBeInTheDocument();
    end(player);
    expect(button('Play')).toBeInTheDocument();
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('Loop off in the gap stops at once', () => {
    const { player } = startLoop();
    end(player);
    fireEvent.click(loopBox());
    expect(button('Play')).toBeInTheDocument();
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('Loop on while playing: the next natural end restarts at the range start', () => {
    const { player } = setup();
    type('From bar', '2');
    type('To bar', '3');
    click('Play');
    fireEvent.click(loopBox());
    end(player);
    gap();
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenLastCalledWith(4, 12);
  });

  it('unmount or a part change in the gap cancels the timer', () => {
    const first = startLoop();
    end(first.player);
    first.unmount();
    gap();
    expect(first.player.play).toHaveBeenCalledTimes(1);

    const second = startLoop();
    end(second.player);
    second.rerenderWith('P2');
    gap();
    expect(second.player.play).toHaveBeenCalledTimes(1);
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-014 AC controls: bar display, passes, resets', () => {
  const startLoop = (from = '2', to = '2') => {
    const ctx = setup();
    type('From bar', from);
    type('To bar', to);
    fireEvent.click(loopBox());
    click('Play');
    return ctx;
  };

  it('"Bar N" stays on the last bar of the range when the position reaches toQuarter', () => {
    const frames = stubAnimationFrames();
    const { player } = startLoop(); // bar 2 = quarters 4..8
    player.moveTo(6);
    frames.runFrame();
    expect(screen.getByText('Bar 2')).toBeInTheDocument();
    player.moveTo(8); // clamped range end = start of bar 3
    frames.runFrame();
    expect(screen.getByText('Bar 2')).toBeInTheDocument();
    expect(screen.queryByText('Bar 3')).not.toBeInTheDocument();
  });

  it('no "Bar" text during the gap, even while frames keep running', () => {
    const frames = stubAnimationFrames();
    const { player } = startLoop();
    player.moveTo(8);
    end(player);
    frames.runFrame();
    frames.runFrame();
    expect(screen.queryByText(/^Bar /)).not.toBeInTheDocument();
    expect(button('Pause')).toBeInTheDocument();
    player.moveTo(4);
    gap(); // next pass
    frames.runFrame();
    expect(screen.getByText('Bar 2')).toBeInTheDocument();
  });

  it('counts Loop 1, 2, 3 over three passes', () => {
    const { player, onRunStart, onRunEnd } = startLoop();
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    end(player);
    gap();
    expect(screen.getByText('Loop 2')).toBeInTheDocument();
    end(player);
    gap();
    expect(screen.getByText('Loop 3')).toBeInTheDocument();
    expect(player.play).toHaveBeenCalledTimes(3);
    for (const call of player.play.mock.calls) expect(call).toEqual([4, 8]);
    expect(onRunStart).toHaveBeenCalledTimes(3);
    expect(onRunEnd).toHaveBeenCalledTimes(2);
    expect(onRunEnd.mock.calls.every(([completed]) => completed === true)).toBe(true);
  });

  it('no "Loop n" text when Loop is off', () => {
    setup();
    type('From bar', '2');
    click('Play');
    expect(screen.queryByText(/^Loop \d/)).not.toBeInTheDocument();
  });

  it('Pause/Resume within a pass stays in the same run (no new onRunStart)', () => {
    const { player, onRunStart } = startLoop();
    click('Pause');
    click('Resume');
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenLastCalledWith();
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });

  it('Stop mid-pass ends the run as not completed and the next Play restarts at Loop 1', () => {
    const { player, onRunEnd } = startLoop();
    end(player);
    gap();
    click('Stop');
    expect(onRunEnd).toHaveBeenLastCalledWith(false);
    click('Play');
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    expect(player.play).toHaveBeenLastCalledWith(4, 8);
  });

  it('only "To bar" set plays from the start of the score to the end of that bar', () => {
    const { player, onRunStart } = setup();
    type('To bar', '2');
    click('Play');
    expect(player.play).toHaveBeenCalledExactlyOnceWith(0, 8);
    expect(onRunStart).toHaveBeenCalledExactlyOnceWith(player, 0, 1, 8);
  });

  it('the error is cleared and Play re-enabled when the input becomes valid', () => {
    setup();
    type('To bar', '99');
    expect(button('Play')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Bar 99 is not in this score.');
    type('To bar', '');
    expect(button('Play')).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['score', { score: { ...score } }],
    ['voice', { voice: '1' }],
  ])('resets From/To/Loop on %s change', (_, change) => {
    const player = fakePlayer();
    const props = { createPlayer: () => player, score, partId: 'P1' };
    const view = render(<PlaybackControls {...props} />);
    type('From bar', '2');
    type('To bar', '3');
    fireEvent.click(loopBox());
    view.rerender(<PlaybackControls {...props} {...change} />);
    expect(screen.getByLabelText('From bar')).toHaveValue('');
    expect(screen.getByLabelText('To bar')).toHaveValue('');
    expect(loopBox()).not.toBeChecked();
  });

  it('a score change in the gap cancels the restart', () => {
    const player = fakePlayer();
    const props = { createPlayer: () => player, score, partId: 'P1' };
    const view = render(<PlaybackControls {...props} />);
    type('From bar', '2');
    type('To bar', '2');
    fireEvent.click(loopBox());
    click('Play');
    end(player);
    view.rerender(<PlaybackControls {...props} score={{ ...score }} />);
    gap();
    expect(player.play).toHaveBeenCalledTimes(1);
  });
});

describe('VC-014 AC controls: Pause right as a pass ends', () => {
  it('Pause clicked after onEnded but before React re-renders still cancels the restart', () => {
    // In the browser, onEnded runs in a timer and React commits its state later (a scheduler
    // task); a click can land in between. Reproduced here by calling onEnded outside act.
    const { player, onRunStart } = setup();
    type('From bar', '2');
    type('To bar', '2');
    fireEvent.click(loopBox());
    click('Play');
    const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    g.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      player.onEnded?.();
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = true;
    }
    click('Pause');
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000 + 50));
    expect(button('Resume')).toBeInTheDocument();
    expect(player.play).toHaveBeenCalledTimes(1); // no new pass while paused
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });

  it('Loop turned off after onEnded but before React re-renders stops without a restart', () => {
    const { player, onRunStart } = setup();
    type('From bar', '2');
    type('To bar', '2');
    fireEvent.click(loopBox());
    click('Play');
    const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    g.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      player.onEnded?.();
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = true;
    }
    fireEvent.click(loopBox());
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000 + 50));
    expect(button('Play')).toBeInTheDocument();
    expect(loopBox()).not.toBeChecked();
    expect(player.play).toHaveBeenCalledTimes(1); // no new pass after Loop off
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });
});
