// VC-028: the "Sing vowels" switch in the Mix.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { PlaybackControls } from './PlaybackControls.tsx';

const note = (midi: number, startQuarter: number, durationQuarter: number, voice = '1'): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice,
  staff: 1,
  chord: false,
  lyrics: [{ verse: '1', text: 'Glo' }],
});

const score: Score = {
  parts: [
    { id: 'T', name: 'Tenor', notes: [note(55, 0, 8, '1'), note(52, 0, 8, '2')] },
    { id: 'B', name: 'Bass', notes: [note(43, 0, 8)] },
  ],
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 8 }],
  tempos: [{ startQuarter: 0, bpm: 120 }],
};

function fakePlayer() {
  const calls: string[] = [];
  return {
    calls,
    play: vi.fn(() => void calls.push('play')),
    pause: vi.fn(() => void calls.push('pause')),
    stop: vi.fn(() => void calls.push('stop')),
    setRate: vi.fn((r: number) => void calls.push(`setRate ${r}`)),
    positionQuarter: () => 0,
    positionAtTime: () => 0,
    isPlaying: () => false,
    isPaused: () => false,
    onEnded: undefined as (() => void) | undefined,
    tracks: () => [],
    setTrackGain: vi.fn(),
    getTrackGain: () => undefined,
    setAccompanimentGain: vi.fn(),
    setSingVowels: vi.fn((on: boolean) => void calls.push(`setSingVowels ${on}`)),
  } satisfies MixPlayer & { calls: string[] };
}
type Fake = ReturnType<typeof fakePlayer>;

const mix = () => screen.getByRole('group', { name: 'Mix' });
const vowelSwitch = () => screen.getByRole('checkbox', { name: 'Sing vowels' });
const toggle = () => fireEvent.click(vowelSwitch());
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** Renders with a factory that hands out a new fake player per call. */
function renderControls(props: Partial<Parameters<typeof PlaybackControls>[0]> = {}) {
  const players: Fake[] = [];
  const createPlayer = vi.fn(() => {
    const p = fakePlayer();
    players.push(p);
    return p;
  });
  const onRunStart = vi.fn();
  const onRunEnd = vi.fn();
  const utils = render(
    <PlaybackControls
      score={score}
      partId="T"
      createPlayer={createPlayer}
      onRunStart={onRunStart}
      onRunEnd={onRunEnd}
      {...props}
    />,
  );
  return { ...utils, players, createPlayer, onRunStart, onRunEnd };
}

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VC-028 Sing vowels switch', () => {
  it('is a checked switch in the Mix, after the last slider and before the hint', () => {
    renderControls();
    const input = within(mix()).getByRole('checkbox', { name: 'Sing vowels' });
    expect(input).toBeChecked();
    expect(input).toHaveClass('switch__input');
    expect(input.closest('label')).toHaveClass('switch');
    const sliders = within(mix()).getAllByRole('slider');
    const last = sliders[sliders.length - 1];
    expect(last.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mix().lastElementChild).toHaveTextContent(
      'Use headphones so the microphone hears only you.',
    );
  });

  it('on by default: the player is created as today and setSingVowels is never called', () => {
    const { players, createPlayer } = renderControls();
    click('Play');
    expect(createPlayer).toHaveBeenCalledTimes(1);
    expect(createPlayer.mock.calls[0]).toHaveLength(3);
    expect(players[0].setSingVowels).not.toHaveBeenCalled();
    click('Pause');
    click('Resume');
    click('Stop');
    expect(players[0].setSingVowels).not.toHaveBeenCalled();
  });

  it('unchecked before the first Play: setSingVowels(false) before play', () => {
    const { players } = renderControls();
    toggle();
    expect(vowelSwitch()).not.toBeChecked();
    click('Play');
    expect(players[0].calls).toEqual(['setRate 1', 'setSingVowels false', 'play']);
  });

  it('toggling while playing calls setSingVowels and keeps the run', () => {
    const { players, onRunStart, onRunEnd } = renderControls();
    click('Play');
    expect(onRunStart).toHaveBeenCalledTimes(1);
    toggle();
    expect(players[0].setSingVowels).toHaveBeenCalledTimes(1);
    expect(players[0].setSingVowels).toHaveBeenLastCalledWith(false);
    toggle();
    expect(players[0].setSingVowels).toHaveBeenCalledTimes(2);
    expect(players[0].setSingVowels).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunEnd).not.toHaveBeenCalled();
    expect(players).toHaveLength(1);
  });

  it('toggling while paused or stopped calls setSingVowels and keeps the status', () => {
    const { players, onRunStart, onRunEnd } = renderControls();
    click('Play');
    click('Pause');
    toggle();
    expect(players[0].setSingVowels).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    click('Stop');
    onRunEnd.mockClear();
    toggle();
    expect(players[0].setSingVowels).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(onRunEnd).not.toHaveBeenCalled();
  });

  it('keeps its value across part, voice and score changes', () => {
    const { players, rerender, createPlayer } = renderControls();
    const props = { createPlayer };
    click('Play');
    toggle();
    rerender(<PlaybackControls score={score} partId="B" {...props} />);
    expect(vowelSwitch()).not.toBeChecked();
    click('Play');
    expect(players[1].calls).toEqual(['setRate 1', 'setSingVowels false', 'play']);

    rerender(<PlaybackControls score={score} partId="T" voice="2" {...props} />);
    expect(vowelSwitch()).not.toBeChecked();
    const other: Score = { ...score, title: 'Other' };
    rerender(<PlaybackControls score={other} partId="T" voice="2" {...props} />);
    expect(vowelSwitch()).not.toBeChecked();
    click('Play');
    expect(players[players.length - 1].setSingVowels).toHaveBeenCalledWith(false);
  });

  it('is on again after unmount and a fresh mount, and never touches localStorage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const first = renderControls();
    toggle();
    toggle();
    toggle();
    expect(vowelSwitch()).not.toBeChecked();
    first.unmount();
    renderControls();
    expect(vowelSwitch()).toBeChecked();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('is enabled while stopped, playing, paused and with a mixOverride', () => {
    const { rerender, createPlayer } = renderControls();
    expect(vowelSwitch()).toBeEnabled();
    click('Play');
    expect(vowelSwitch()).toBeEnabled();
    click('Pause');
    expect(vowelSwitch()).toBeEnabled();
    rerender(
      <PlaybackControls
        score={score}
        partId="T"
        createPlayer={createPlayer}
        mixOverride={{ minePercent: 100, accompanimentPercent: 0 }}
      />,
    );
    expect(vowelSwitch()).toBeEnabled();
  });

  it('layout: toggling and Play/Pause/Stop never add or remove a Mix element', () => {
    renderControls();
    const group = mix();
    const count = group.querySelectorAll('*').length;
    const children = group.children.length;
    const node = vowelSwitch();
    const same = () => {
      expect(mix()).toBe(group);
      expect(group.querySelectorAll('*').length).toBe(count);
      expect(group.children.length).toBe(children);
      expect(vowelSwitch()).toBe(node);
    };
    toggle();
    same();
    click('Play');
    same();
    toggle();
    same();
    click('Pause');
    same();
    click('Stop');
    same();
  });
});
