// VC-038: the "Full screen" button, and the top bar and time row PlaybackControls renders in
// full screen.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { LOOP_GAP_SEC, PlaybackControls, type FullScreenInfo } from './PlaybackControls.tsx';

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

/** Bars "1".."3" of 4 quarters at 60 bpm: 12 s in all. */
const score: Score = {
  title: 'Three Bars',
  parts: [{ id: 'P1', name: 'Tenor', notes: [note(55, 0, 12)] }],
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
    moveTo: (q: number) => (position = q),
  } satisfies MixPlayer & { moveTo(q: number): void };
  return player;
}

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  frames = stubAnimationFrames();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const info = (overrides: Partial<FullScreenInfo> = {}): FullScreenInfo => ({
  title: 'Three Bars',
  partLabel: 'Tenor',
  status: <span data-testid="status">Hit so far 50%</span>,
  onExit: vi.fn(),
  ...overrides,
});

const setup = (fullScreen?: FullScreenInfo) => {
  const player = fakePlayer();
  const onEnter = vi.fn();
  const props = { createPlayer: () => player, onEnterFullScreen: onEnter };
  const view = render(
    <PlaybackControls score={score} partId="P1" {...props} fullScreen={fullScreen} />,
  );
  const setFullScreen = (next?: FullScreenInfo) =>
    view.rerender(<PlaybackControls score={score} partId="P1" {...props} fullScreen={next} />);
  return { player, onEnter, setFullScreen, ...view };
};

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const elapsed = () => document.querySelector('[data-time="elapsed"]')?.textContent;
const total = () => document.querySelector('[data-time="total"]')?.textContent;
const fill = () => document.querySelector<HTMLElement>('.transport__progress-fill')!;
const barValue = () => document.querySelector('.fs-top__bar-value')?.textContent;

describe('the Full screen button', () => {
  it('is shown after Stop only when onEnterFullScreen is given, and calls it', () => {
    const { onEnter } = setup();
    const buttons = document.querySelector('.transport__buttons')!;
    const enter = button('Full screen');
    expect(buttons.lastElementChild).toBe(enter);
    expect(enter).toHaveClass('btn', 'btn--secondary');
    fireEvent.click(enter);
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it('works while playing and paused without changing playback', () => {
    const { player, onEnter } = setup();
    click('Play');
    click('Full screen');
    expect(button('Pause')).toBeInTheDocument();
    click('Pause');
    click('Full screen');
    expect(button('Resume')).toBeInTheDocument();
    expect(onEnter).toHaveBeenCalledTimes(2);
    expect(player.stop).not.toHaveBeenCalled();
  });

  it('without the prop there is no button and no full-screen DOM', () => {
    render(<PlaybackControls score={score} partId="P1" createPlayer={() => fakePlayer()} />);
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
    expect(document.querySelector('.fs-top')).toBeNull();
    expect(document.querySelector('.transport__fs')).toBeNull();
  });
});

describe('in full screen', () => {
  it('renders no top bar or time row on the normal page', () => {
    setup();
    expect(document.querySelector('.fs-top')).toBeNull();
    expect(document.querySelector('.transport__fs')).toBeNull();
  });

  it('top bar: title, pill, "Bar – of 3" while stopped, the status slot and Exit', () => {
    const fs = info();
    setup(fs);
    const top = document.querySelector('.fs-top')!;
    expect(top.querySelector('.fs-top__title')).toHaveTextContent('Three Bars');
    expect(top.querySelector('.chip')).toHaveTextContent('Tenor');
    expect(top.querySelector('.fs-top__bar')).toHaveTextContent('Bar – of 3');
    expect(screen.getByTestId('status')).toHaveTextContent('Hit so far 50%');
    const exit = button('Exit full screen (Esc)');
    fireEvent.click(exit);
    expect(fs.onExit).toHaveBeenCalledTimes(1);
  });

  it('entering focuses Play (or Pause); the tempo keeps its value', () => {
    const { setFullScreen } = setup();
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '75' } });
    setFullScreen(info());
    expect(button('Play')).toHaveFocus();
    expect(screen.getByLabelText('Tempo')).toHaveValue('75');
    expect(screen.getByText('Tempo 75%')).toBeInTheDocument();
    setFullScreen(undefined);
    click('Play');
    setFullScreen(info());
    expect(button('Pause')).toHaveFocus();
  });

  it('times: stopped 0:00 of the total; playing follows the playhead; paused is frozen', () => {
    const { player } = setup(info());
    expect(elapsed()).toBe('0:00');
    expect(total()).toBe('0:12');
    click('Play');
    player.moveTo(6.5);
    frames.runFrame();
    expect(elapsed()).toBe('0:06');
    expect(parseFloat(fill().style.width)).toBeCloseTo((6.5 / 12) * 100, 3);
    expect(barValue()).toBe('2');
    click('Pause');
    player.moveTo(9);
    frames.runFrame();
    expect(elapsed()).toBe('0:06');
    expect(parseFloat(fill().style.width)).toBeCloseTo((6.5 / 12) * 100, 3);
    click('Stop');
    expect(elapsed()).toBe('0:00');
    expect(fill().style.width).toBe('0%');
    expect(barValue()).toBe('–');
  });

  it('times follow the From–To range and the tempo', () => {
    const { player } = setup(info());
    fireEvent.change(screen.getByLabelText('From bar'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('To bar'), { target: { value: '3' } });
    expect(total()).toBe('0:08');
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '50' } });
    expect(total()).toBe('0:16');
    click('Play');
    player.moveTo(6);
    frames.runFrame();
    expect(elapsed()).toBe('0:04');
  });

  it('a paused remount of the row keeps the fill', () => {
    const { player, setFullScreen } = setup(info());
    click('Play');
    player.moveTo(3);
    frames.runFrame();
    click('Pause');
    setFullScreen(undefined);
    setFullScreen(info());
    expect(elapsed()).toBe('0:03');
    expect(fill().style.width).toBe('25%');
  });

  it('in a loop gap: elapsed = total, "Bar –", then the next pass starts at 0:00', () => {
    const { player } = setup(info());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    expect(screen.getByText('Loop whole piece')).toBeInTheDocument();
    click('Play');
    player.moveTo(11);
    frames.runFrame();
    act(() => player.onEnded?.());
    expect(elapsed()).toBe('0:12');
    expect(fill().style.width).toBe('100%');
    expect(barValue()).toBe('–');
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000));
    expect(elapsed()).toBe('0:00');
  });

  it('loop text: off, whole piece, bars', () => {
    setup(info());
    expect(screen.getByText('Loop off')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    fireEvent.change(screen.getByLabelText('From bar'), { target: { value: '2' } });
    expect(screen.getByText('Loop bars 2–3')).toBeInTheDocument();
  });

  it('sets the elapsed text state at most once a second', () => {
    const { player } = setup(info());
    click('Play');
    const node = document.querySelector('[data-time="elapsed"]')!;
    const changes: string[] = [];
    const observer = new MutationObserver(() => changes.push(node.textContent ?? ''));
    observer.observe(node, { characterData: true, childList: true, subtree: true });
    for (const q of [0.1, 0.4, 0.8, 1.1, 1.5, 1.9]) {
      player.moveTo(q);
      frames.runFrame();
    }
    observer.disconnect();
    expect(node.textContent).toBe('0:01');
    expect(changes.length).toBeLessThanOrEqual(1);
  });
});
