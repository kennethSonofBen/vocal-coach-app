import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { Note, Score } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { PlaybackControls } from './PlaybackControls.tsx';

const note = (midi: number): Note => ({
  midi,
  startQuarter: 0,
  durationQuarter: 4,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

const score: Score = {
  parts: [
    { id: 'T', name: 'Tenor', notes: [note(55)] },
    { id: 'B', name: 'Bass', notes: [note(43)] },
  ],
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }],
  tempos: [{ startQuarter: 0, bpm: 80 }],
};

const fakePlayer = (): MixPlayer => ({
  play: vi.fn(),
  pause: vi.fn(),
  stop: vi.fn(),
  setRate: vi.fn(),
  positionQuarter: () => 0,
  positionAtTime: () => 0,
  isPlaying: () => false,
  isPaused: () => false,
  onEnded: undefined,
  tracks: () => [],
  setTrackGain: vi.fn(),
  getTrackGain: () => undefined,
  setAccompanimentGain: () => {},
  setSingVowels: () => {},
});

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('VC-021: transport', () => {
  it('round Play/Pause/Resume and Stop keep their exact names, with hidden icons', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    expect(screen.getByRole('region', { name: 'Playback' })).toHaveClass('transport');
    const play = screen.getByRole('button', { name: 'Play' });
    expect(play).toHaveClass('btn', 'btn--round', 'btn--primary');
    expect(play.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(play.querySelector('.visually-hidden')).toHaveTextContent(/^Play$/);
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(stop).toHaveClass('btn', 'btn--round', 'btn--secondary');
    fireEvent.click(play);
    expect(screen.getByRole('button', { name: 'Pause' })).toBe(play);
    fireEvent.click(play);
    expect(screen.getByRole('button', { name: 'Resume' })).toBe(play);
  });

  it('Loop is a switch-styled checkbox; the mix rows are in a mix grid', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    const loop = screen.getByRole('checkbox', { name: 'Loop' });
    expect(loop).toHaveClass('switch__input');
    expect(loop.closest('label')).toHaveClass('switch');
    const mix = screen.getByRole('group', { name: 'Mix' });
    expect(mix).toHaveClass('mix-grid');
    const sliders = within(mix).getAllByRole('slider');
    expect(sliders.map((s) => s.closest('label')!.textContent!.trim())).toEqual([
      'My part',
      'Bass',
    ]);
    expect(mix.lastElementChild).toHaveTextContent(
      'Use headphones so the microphone hears only you.',
    );
  });

  it('order: buttons, tempo, Bars, Mix', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    const order = [
      screen.getByRole('button', { name: 'Play' }),
      screen.getByRole('slider', { name: 'Tempo' }),
      screen.getByRole('group', { name: 'Bars' }),
      screen.getByRole('group', { name: 'Mix' }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('the "Bar n" and "Loop n" readouts follow the buttons and precede the tempo slider', () => {
    const frames = stubAnimationFrames();
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    frames.runFrame();
    const stop = screen.getByRole('button', { name: 'Stop' });
    const bar = screen.getByText('Bar 1');
    const loop = screen.getByText('Loop 1');
    const tempo = screen.getByRole('slider', { name: 'Tempo' });
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(stop, bar)).toBe(true);
    expect(follows(bar, loop)).toBe(true);
    expect(follows(loop, tempo)).toBe(true);
  });

  it('a bar-range error is an alert with the alert class', () => {
    render(<PlaybackControls score={score} partId="T" createPlayer={fakePlayer} />);
    fireEvent.change(screen.getByLabelText('To bar'), { target: { value: '99' } });
    expect(screen.getByRole('alert')).toHaveClass('alert');
  });
});
