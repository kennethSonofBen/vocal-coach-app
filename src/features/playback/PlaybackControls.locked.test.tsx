// VC-046: `locked` (edit mode in the lane) stops a run as Stop does when it turns true, and
// disables every control while it stays true.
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
  } satisfies MixPlayer;
}

const setup = () => {
  const player = fakePlayer();
  const calls: string[] = [];
  const tone = { stop: vi.fn() };
  const props = {
    createPlayer: () => player,
    onRunStart: vi.fn(),
    onRunEnd: vi.fn((completed: boolean) => calls.push(`end:${completed}`)),
    onStop: vi.fn(() => calls.push('stop')),
    onEnterFullScreen: vi.fn(),
    playTone: vi.fn(() => tone),
  };
  const view = render(<PlaybackControls score={score} partId="P1" {...props} />);
  const lock = (locked: boolean) =>
    view.rerender(<PlaybackControls score={score} partId="P1" {...props} locked={locked} />);
  return { player, calls, props, tone, lock };
};

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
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

describe('VC-046 locked', () => {
  it('locking while playing stops the run like Stop: onRunEnd(false), then onStop', () => {
    const { calls, player, lock } = setup();
    click('Play');
    lock(true);
    expect(calls).toEqual(['end:false', 'stop']);
    expect(player.stop).toHaveBeenCalledTimes(1);
    expect(button('Play')).toBeDisabled();
  });

  it('locking while paused stops the run', () => {
    const { calls, lock } = setup();
    click('Play');
    click('Pause');
    lock(true);
    expect(calls).toEqual(['end:false', 'stop']);
    expect(button('Play')).toBeDisabled();
  });

  it('locking in a loop gap stops, and no next pass starts', () => {
    const { calls, player, lock } = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    click('Play');
    end(player);
    lock(true);
    expect(calls).toEqual(['end:true', 'stop']);
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000 * 2));
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('locking while stopped reports nothing', () => {
    const { calls, lock } = setup();
    lock(true);
    expect(calls).toEqual([]);
  });

  it('locking stops a sounding first note', () => {
    const { tone, lock } = setup();
    click('Hear first note');
    lock(true);
    expect(tone.stop).toHaveBeenCalledTimes(1);
  });

  it('disables every control while locked, and enables them again after', () => {
    const { lock } = setup();
    lock(true);
    const controls = [
      button('Play'),
      button('Stop'),
      button('Full screen'),
      button('Hear first note'),
      screen.getByRole('textbox', { name: 'From bar' }),
      screen.getByRole('textbox', { name: 'To bar' }),
      screen.getByRole('checkbox', { name: 'Loop' }),
      screen.getByRole('slider', { name: 'Tempo' }),
      ...screen.getAllByRole('slider').filter((s) => s.closest('.mix-grid')),
    ];
    expect(controls.length).toBeGreaterThanOrEqual(10);
    for (const control of controls) expect(control).toBeDisabled();
    lock(false);
    for (const control of [
      button('Play'),
      button('Full screen'),
      button('Hear first note'),
      screen.getByRole('textbox', { name: 'From bar' }),
      screen.getByRole('checkbox', { name: 'Loop' }),
      screen.getByRole('slider', { name: 'Tempo' }),
    ]) {
      expect(control).toBeEnabled();
    }
  });
});
