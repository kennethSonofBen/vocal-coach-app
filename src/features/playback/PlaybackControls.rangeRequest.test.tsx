// VC-023: a range request (the "Loop bar(s) …" shortcut) fills From bar, To bar and Loop,
// stopping playback first, and focuses Play without starting it.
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
  parts: [{ id: 'P1', name: 'Tenor', notes: [note(55, 0, 4), note(57, 4, 4), note(59, 8, 4)] }],
  measures: ['1', '2', '3'].map((number, index) => ({
    index,
    number,
    startQuarter: index * 4,
    durationQuarter: 4,
  })),
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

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
    setAccompanimentGain: () => {},
    setSingVowels: () => {},
  } satisfies MixPlayer;
}

type Request = { from: string; to: string } | undefined;

const setup = (initial?: Request) => {
  const player = fakePlayer();
  const calls: string[] = [];
  const onRunStart = vi.fn();
  const onRunEnd = vi.fn((completed: boolean) => calls.push(`end:${completed}`));
  const onStop = vi.fn(() => calls.push('stop'));
  const props = { createPlayer: () => player, onRunStart, onRunEnd, onStop };
  const view = render(
    <PlaybackControls score={score} partId="P1" {...props} rangeRequest={initial} />,
  );
  const request = (rangeRequest: Request) =>
    view.rerender(
      <PlaybackControls score={score} partId="P1" {...props} rangeRequest={rangeRequest} />,
    );
  return { player, calls, onRunStart, onRunEnd, onStop, request };
};

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const fromBar = () => screen.getByLabelText('From bar') as HTMLInputElement;
const toBar = () => screen.getByLabelText('To bar') as HTMLInputElement;
const loopBox = () => screen.getByRole('checkbox', { name: 'Loop' });
const playButton = () => screen.getByRole('button', { name: 'Play' });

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

const expectApplied = (from: string, to: string) => {
  expect(fromBar()).toHaveValue(from);
  expect(toBar()).toHaveValue(to);
  expect(loopBox()).toBeChecked();
  expect(playButton()).toHaveFocus();
};

describe('VC-023 rangeRequest', () => {
  it('undefined does nothing', () => {
    const { request, onStop } = setup();
    request(undefined);
    expect(fromBar()).toHaveValue('');
    expect(loopBox()).not.toBeChecked();
    expect(playButton()).not.toHaveFocus();
    expect(onStop).not.toHaveBeenCalled();
  });

  it('while stopped: sets the fields and Loop, focuses Play, does not play or stop', () => {
    const { request, player, onRunStart, onStop, onRunEnd } = setup();
    request({ from: '2', to: '3' });
    expectApplied('2', '3');
    expect(player.play).not.toHaveBeenCalled();
    expect(player.stop).not.toHaveBeenCalled();
    expect(onRunStart).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
    expect(onRunEnd).not.toHaveBeenCalled();
    // Play then loops the requested range.
    click('Play');
    expect(player.play).toHaveBeenCalledWith(4, 12);
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
  });

  it('a request present at mount applies once', () => {
    setup({ from: '1', to: '1' });
    expectApplied('1', '1');
  });

  it('while playing: stops first (onRunEnd(false) once, onStop), then sets the fields', () => {
    const { request, player, calls, onRunEnd } = setup();
    click('Play');
    request({ from: '1', to: '2' });
    expect(calls).toEqual(['end:false', 'stop']);
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    expect(player.stop).toHaveBeenCalledTimes(1);
    expectApplied('1', '2');
    expect(fromBar()).toBeEnabled();
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('while paused: stops first, then sets the fields', () => {
    const { request, player, calls } = setup();
    click('Play');
    click('Pause');
    request({ from: '3', to: '3' });
    expect(calls).toEqual(['end:false', 'stop']);
    expect(player.stop).toHaveBeenCalledTimes(1);
    expectApplied('3', '3');
  });

  it('in a loop gap: stops (no run running, so no onRunEnd(false)), the next pass never starts', () => {
    const { request, player, calls, onRunStart } = setup();
    fireEvent.click(loopBox());
    click('Play');
    act(() => player.onEnded?.());
    expect(calls).toEqual(['end:true']);
    request({ from: '2', to: '2' });
    expect(calls).toEqual(['end:true', 'stop']);
    expectApplied('2', '2');
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000 * 3));
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('the same values in a new object apply again after the user edits the fields', () => {
    const { request } = setup();
    const first = { from: '1', to: '2' };
    request(first);
    expectApplied('1', '2');
    fireEvent.change(fromBar(), { target: { value: '3' } });
    fireEvent.change(toBar(), { target: { value: '' } });
    fireEvent.click(loopBox());
    fromBar().focus();
    // The same object again: nothing happens.
    request(first);
    expect(fromBar()).toHaveValue('3');
    expect(loopBox()).not.toBeChecked();
    // A new object with the same values: applied again.
    request({ ...first });
    expectApplied('1', '2');
  });
});
