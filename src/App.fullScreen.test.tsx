// VC-038: entering and leaving full screen from the app. jsdom has no Fullscreen API, so the
// CSS fallback is used unless a test adds a fake.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { FULLSCREEN_LOCK_CLASS } from './features/fullscreen/useFullScreen.ts';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import satb from '../e2e/fixtures/satb-two-staves.musicxml?raw';

/** `stop` spies of every player the app creates. */
const playerStops = vi.hoisted(() => [] as { mock: { calls: unknown[][] } }[]);
vi.mock('./audio/mixPlayer.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./audio/mixPlayer.ts')>();
  return {
    ...actual,
    createMixPlayer: (...args: Parameters<typeof actual.createMixPlayer>) => {
      const player = actual.createMixPlayer(...args);
      playerStops.push(vi.spyOn(player, 'stop'));
      return player;
    },
  };
});
const stopCalls = () => playerStops.reduce((n, s) => n + s.mock.calls.length, 0);

let frames: ReturnType<typeof stubAnimationFrames>;
let ctx: FakeAudioContext;

beforeEach(() => {
  frames = stubAnimationFrames();
  ctx = new FakeAudioContext();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
    delete (document as unknown as Record<string, unknown>)[key];
  }
});

async function openSoprano() {
  const utils = render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([satb], 'satb.musicxml')] },
  });
  fireEvent.click(await screen.findByRole('radio', { name: /^Soprano/ }, { timeout: 5000 }));
  return utils;
}

const practice = () => document.querySelector<HTMLElement>('.practice')!;
const button = (name: string) => screen.getByRole('button', { name });
const isLocked = () => document.documentElement.classList.contains(FULLSCREEN_LOCK_CLASS);

describe('VC-038: full screen in the app', () => {
  it('fallback: enter while playing, then Esc; nothing remounts or stops', async () => {
    playerStops.length = 0;
    await openSoprano();
    fireEvent.change(screen.getByLabelText('Tempo'), { target: { value: '75' } });
    const lane = document.querySelector('.pitch-lane');
    const lyrics = document.querySelector('.lyrics');
    fireEvent.click(button('Play'));
    ctx.advance(0.1);
    frames.runFrame();

    fireEvent.click(button('Full screen'));
    expect(practice()).toHaveAttribute('data-fullscreen', 'css');
    expect(isLocked()).toBe(true);
    expect(button('Pause')).toHaveFocus();
    expect(document.querySelector('.fs-top__title')).toHaveTextContent('SATB on Two Staves');
    expect(document.querySelector('.fs-top .chip')).toHaveTextContent('Soprano');
    expect(document.querySelector('.fs-top__hit')).toHaveTextContent('Hit so far –');
    expect(screen.getByText('Tempo 75%')).toBeInTheDocument();
    expect(document.querySelector('.pitch-lane')).toBe(lane);
    expect(document.querySelector('.lyrics')).toBe(lyrics);

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(practice()).not.toHaveAttribute('data-fullscreen');
    expect(isLocked()).toBe(false);
    expect(button('Full screen')).toHaveFocus();
    expect(document.querySelector('.fs-top')).toBeNull();
    expect(button('Pause')).toBeInTheDocument();
    expect(screen.getByLabelText('Tempo')).toHaveValue('75');
    expect(document.querySelector('.pitch-lane')).toBe(lane);
    expect(playerStops.length).toBe(1);
    expect(stopCalls()).toBe(0);
  });

  it('fallback: the Exit button leaves full screen', async () => {
    await openSoprano();
    fireEvent.click(button('Full screen'));
    expect(button('Play')).toHaveFocus();
    fireEvent.click(button('Exit full screen (Esc)'));
    expect(practice()).not.toHaveAttribute('data-fullscreen');
    expect(button('Full screen')).toHaveFocus();
  });

  it('API mode: data-fullscreen="api" once the element is full screen', async () => {
    let current: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => current,
    });
    const exitFullscreen = vi.fn(async () => {
      current = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });
    HTMLElement.prototype.requestFullscreen = vi.fn(async () => {
      current = document.querySelector('.practice');
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const { unmount } = await openSoprano();
    await act(async () => fireEvent.click(button('Full screen')));
    expect(current).toBe(practice());
    expect(practice()).toHaveAttribute('data-fullscreen', 'api');
    expect(isLocked()).toBe(false);
    unmount();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('unmounting in the fallback removes the lock class', async () => {
    const { unmount } = await openSoprano();
    fireEvent.click(button('Full screen'));
    expect(isLocked()).toBe(true);
    unmount();
    expect(isLocked()).toBe(false);
  });

  it('the mic-off placeholder is used in full screen; no zone line is rendered', async () => {
    await openSoprano();
    fireEvent.click(button('Full screen'));
    expect(screen.getByText('Your pitch shows here while the mic listens.')).toBeInTheDocument();
    expect(document.querySelector('.pitch-card__zone')).toBeNull();
  });
});
