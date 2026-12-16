// VC-034: the Stop button reports `onStop`, after `onRunEnd(false)`, so App can reset the lane.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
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

const score: Score = {
  parts: [
    { id: 'P1', name: 'Tenor', notes: [note(55, 0, 8)] },
    { id: 'P2', name: 'Bass', notes: [note(43, 0, 8)] },
  ],
  measures: ['1', '2'].map((number, index) => ({
    index,
    number,
    startQuarter: index * 4,
    durationQuarter: 4,
  })),
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

function fakePlayer() {
  const player = {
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
    setAccompanimentGain: () => {},
    setSingVowels: () => {},
  } satisfies MixPlayer;
  return player;
}

const setup = () => {
  const player = fakePlayer();
  const calls: string[] = [];
  const onRunStart = vi.fn();
  const onRunEnd = vi.fn((completed: boolean) => calls.push(`end:${completed}`));
  const onStop = vi.fn(() => calls.push('stop'));
  const props = { createPlayer: () => player, onRunStart, onRunEnd, onStop };
  const view = render(<PlaybackControls score={score} partId="P1" {...props} />);
  const rerenderWith = (partId: string) =>
    view.rerender(<PlaybackControls score={score} partId={partId} {...props} />);
  return { player, calls, onRunEnd, onStop, unmount: view.unmount, rerenderWith };
};

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const loopBox = () => screen.getByRole('checkbox', { name: 'Loop' });
const end = (player: ReturnType<typeof fakePlayer>) => act(() => player.onEnded?.());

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

describe('VC-034 onStop', () => {
  it('Stop while playing calls onStop once, after onRunEnd(false)', () => {
    const { calls, onStop, player } = setup();
    click('Play');
    click('Stop');
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['end:false', 'stop']);
    expect(player.stop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('Stop while paused calls onStop once, after onRunEnd(false)', () => {
    const { calls, onStop } = setup();
    click('Play');
    click('Pause');
    click('Stop');
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['end:false', 'stop']);
  });

  it('Stop in a loop gap calls onStop once, with no further onRunEnd', () => {
    const { calls, onStop, player } = setup();
    fireEvent.click(loopBox());
    click('Play');
    end(player);
    expect(calls).toEqual(['end:true']);
    click('Stop');
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['end:true', 'stop']);
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000));
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('a natural end does not call onStop', () => {
    const { onStop, onRunEnd, player } = setup();
    click('Play');
    end(player);
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(true);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('Loop unticked in a gap does not call onStop', () => {
    const { onStop, player } = setup();
    fireEvent.click(loopBox());
    click('Play');
    end(player);
    fireEvent.click(loopBox());
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(onStop).not.toHaveBeenCalled();
  });

  it('a selection change or unmount during a run does not call onStop', () => {
    const first = setup();
    click('Play');
    first.rerenderWith('P2');
    expect(first.onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(first.onStop).not.toHaveBeenCalled();
    first.unmount();

    const second = setup();
    click('Play');
    second.unmount();
    expect(second.onRunEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(second.onStop).not.toHaveBeenCalled();
  });

  it('Pause and Resume do not call onStop', () => {
    const { onStop } = setup();
    click('Play');
    click('Pause');
    click('Resume');
    expect(onStop).not.toHaveBeenCalled();
  });
});
