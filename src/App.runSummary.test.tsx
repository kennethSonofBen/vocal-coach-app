// VC-023: the run summary's "Loop bar(s) …" shortcut fills the transport's bar range and Loop.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Mic on at `frequency`, two-voices loaded (240 BPM, one bar: C5 over A4 quarters). */
async function setup(frequency: number) {
  const stream = new FakeMediaStream();
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
  });
  vi.stubGlobal('isSecureContext', true);
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
  fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
  await screen.findByRole('region', { name: 'Pitch' });
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  ctx.analysers[0].signal = sine(frequency, ctx.sampleRate);
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([twoVoices], 'two-voices.musicxml')] },
  });
  fireEvent.click(
    await screen.findByRole('radio', { name: /^Choir \(lower\)/ }, { timeout: 5000 }),
  );
  /** Plays the part to its natural end, grace period included. */
  const playThrough = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const until = ctx.currentTime + 1.2;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();
  };
  return { playThrough };
}

const scoring = () => screen.getByRole('region', { name: 'Scoring' });
const statuses = () =>
  [...scoring().querySelectorAll('.run-strip__note')].map((c) => c.getAttribute('data-status'));

describe('VC-023: run summary in the App', () => {
  it('a missed run, then "Loop bar 1", fills From bar, To bar and Loop and focuses Play', async () => {
    const { playThrough } = await setup(466.16);
    playThrough();
    expect(scoring()).toHaveTextContent('Run complete: 0 of 4 notes hit (0%)');
    expect(scoring()).toHaveTextContent('0% hit');
    expect(statuses()).toEqual(['miss', 'miss', 'miss', 'miss']);
    expect(screen.getByRole('img', { name: 'Note by note: 0 hit, 4 missed' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Loop bar 1' }));
    expect(screen.getByLabelText('From bar')).toHaveValue('1');
    expect(screen.getByLabelText('To bar')).toHaveValue('1');
    expect(screen.getByRole('checkbox', { name: 'Loop' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Play' })).toHaveFocus();
    // Nothing plays: the summary stays and Stop is disabled.
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    expect(statuses()).toHaveLength(4);
  });

  it('an all-hit run shows "100% hit" and "No missed bars"', async () => {
    const { playThrough } = await setup(440);
    playThrough();
    expect(scoring()).toHaveTextContent('100% hit');
    expect(statuses()).toEqual(['hit', 'hit', 'hit', 'hit']);
    expect(screen.getByText('No missed bars')).toBeInTheDocument();
  });

  it('changing the part removes the strip and does not refill the fields', async () => {
    const { playThrough } = await setup(466.16);
    playThrough();
    fireEvent.click(screen.getByRole('button', { name: 'Loop bar 1' }));
    expect(screen.getByLabelText('From bar')).toHaveValue('1');
    fireEvent.click(screen.getByRole('radio', { name: /^Choir \(upper\)/ }));
    await screen.findByRole('button', { name: 'Play' });
    expect(scoring().querySelector('.run-strip')).toBeNull();
    expect(scoring().querySelector('.run-summary')).toBeNull();
    expect(screen.getByLabelText('From bar')).toHaveValue('');
    expect(screen.getByLabelText('To bar')).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: 'Loop' })).not.toBeChecked();
    // The summary sentence keeps its current behaviour across a selection change.
    expect(scoring()).toHaveTextContent('Run complete: 0 of 4 notes hit (0%)');
  });
});
