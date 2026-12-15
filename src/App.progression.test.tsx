// VC-013: a run ends only advance the stage while progressive mode is on and available.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { applyRun } from './features/progression/progression.ts';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';

vi.mock('./features/progression/progression.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/progression/progression.ts')>();
  return { ...actual, applyRun: vi.fn(actual.applyRun) };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(applyRun).mockClear();
});

async function setup() {
  const stream = new FakeMediaStream();
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
  });
  vi.stubGlobal('isSecureContext', true);
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  const onRunResult = vi.fn();
  render(
    <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
  await screen.findByRole('region', { name: 'Pitch' });
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  ctx.analysers[0].signal = sine(440, ctx.sampleRate);
  const load = async (xml: string, name: string) => {
    vi.useRealTimers();
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([xml], name)] },
    });
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
  };
  /** Plays a passing run (all A4) to its natural end, grace period included. */
  const playThrough = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const until = ctx.currentTime + 1.2;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    act(() => vi.advanceTimersByTime(2000));
  };
  return { onRunResult, load, playThrough };
}

const checkbox = () => screen.getByRole('checkbox', { name: 'Progressive accompaniment' });

describe('VC-013: stage advance needs progressive mode on and available', () => {
  it('a passing run on a selection without other parts does not advance the stage', async () => {
    const { onRunResult, load, playThrough } = await setup();
    await load(twoVoices, 'two-voices.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: /^Voice 2 \(lower\)/ }, { timeout: 5000 }),
    );
    fireEvent.click(checkbox()); // mode on
    await load(fourA4, 'four-a4.musicxml'); // one part: mode kept, but not available
    await waitFor(() => expect(checkbox()).toBeDisabled(), { timeout: 5000 });
    playThrough();
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ratio: 1, completed: true }),
    );
    expect(applyRun).not.toHaveBeenCalled();
  });

  it('the same run with the mode available does advance (control)', async () => {
    const { onRunResult, load, playThrough } = await setup();
    await load(twoVoices, 'two-voices.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: /^Voice 2 \(lower\)/ }, { timeout: 5000 }),
    );
    fireEvent.click(checkbox());
    playThrough();
    expect(onRunResult).toHaveBeenCalledOnce();
    expect(applyRun).toHaveBeenCalledOnce();
    expect(screen.getByRole('region', { name: 'Progression' })).toHaveTextContent('Stage 2 of 5');
  });
});
