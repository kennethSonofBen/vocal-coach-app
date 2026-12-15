import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { LATENCY_OFFSET_KEY } from './features/scoring/latencyStorage.ts';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { clickAnswers } from './test/calibration.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const input = () => screen.getByLabelText('Latency adjustment (ms)');
const measureButton = () => screen.getByRole('button', { name: 'Measure latency' });
const calibrationStatus = () => document.querySelector('.calibration__status')!;

/** Mic on (440 Hz on the pitch analyser) and four-a4 loaded (240 BPM, four A4 quarters, 1 s). */
async function setup() {
  const stream = new FakeMediaStream();
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
  });
  vi.stubGlobal('isSecureContext', true);
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  ctx.outputLatency = 0.03;
  const onRunResult = vi.fn();
  const view = render(
    <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
  await screen.findByRole('region', { name: 'Pitch' });
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([fourA4], 'four-a4.musicxml')] },
  });
  await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
  ctx.analysers[0].signal = sine(440, ctx.sampleRate);
  /** Animation frames at 60 fps for `seconds` of context time; `each` runs before each frame. */
  const playFor = (seconds: number, each?: () => void) => {
    const until = ctx.currentTime + seconds;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      each?.();
      frames.runFrame();
    }
  };
  /** Plays the run through; returns the time after Play when "On pitch" first shows. */
  const playThrough = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const start = ctx.currentTime;
    let firstOn: number | undefined;
    playFor(1.2, () => {
      if (firstOn === undefined && screen.queryByText('On pitch')) {
        firstOn = ctx.currentTime - start;
      }
    });
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();
    return firstOn!;
  };
  /** A full click test answered `delaySec` after each click (level 0: a silent mic). */
  const measure = (delaySec: number, level = 0.5) => {
    const answers = clickAnswers(ctx.currentTime, delaySec, { level });
    fireEvent.click(measureButton());
    playFor(7.9, () => answers.feed(ctx));
  };
  return { ctx, frames, view, onRunResult, playFor, playThrough, measure };
}

describe('VC-024: latency calibration in the app', () => {
  it('renders inside the Scoring card settings, after the latency input', async () => {
    await setup();
    const settings = screen
      .getByRole('region', { name: 'Scoring' })
      .querySelector('.card__settings')!;
    const block = settings.lastElementChild!;
    expect(block).toHaveClass('calibration');
    expect(block).toContainElement(measureButton());
    expect(
      input().compareDocumentPosition(measureButton()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(measureButton()).toBeEnabled();
    expect(calibrationStatus()).toHaveTextContent('Wear headphones. Sing "ta" on each click.');
  });

  it('with the mic off, the button is disabled and asks for the mic', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
    expect(measureButton()).toBeDisabled();
    expect(calibrationStatus()).toHaveTextContent('Turn the mic on to measure.');
  });

  it('a measurement sets the input, saves it, and the next run uses it', async () => {
    const { ctx, playThrough, measure, onRunResult } = await setup();
    const before = playThrough();
    expect(ctx.analysers).toHaveLength(1); // no calibration analyser until measuring
    measure(0.15);
    expect(ctx.analysers[0]).not.toBe(ctx.analysers.at(-1));
    expect(calibrationStatus().textContent).toMatch(
      /^Measured 1(4[7-9]|5[0-3]) ms\. Adjustment set to 120 ms\.$/,
    );
    expect(input()).toHaveValue(120);
    expect(localStorage.getItem(LATENCY_OFFSET_KEY)).toBe('120');
    const after = playThrough();
    // Readings are mapped 120 ms earlier, so the first judged frame comes 120 ms later.
    expect(after - before).toBeCloseTo(0.12, 1);
    expect(onRunResult).toHaveBeenCalledTimes(2);
  });

  it('a failed measurement leaves the adjustment alone', async () => {
    const { measure } = await setup();
    fireEvent.change(input(), { target: { value: '40' } });
    measure(0, 0);
    expect(calibrationStatus()).toHaveTextContent('Too few clicks heard. Try again.');
    expect(input()).toHaveValue(40);
  });

  it('Play while measuring cancels it; no click keeps sounding', async () => {
    const { ctx, playFor } = await setup();
    fireEvent.click(measureButton());
    playFor(2.2);
    expect(calibrationStatus()).toHaveTextContent('Sing "ta" on each click: 1 of 8');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const clicks = ctx.oscillators.filter((o) => o.frequency.value === 1000);
    expect(clicks).toHaveLength(10);
    for (const o of clicks)
      expect(o.stopTime!).toBeLessThanOrEqual(Math.max(ctx.currentTime, o.startTime! + 0.04));
    expect(measureButton()).toBeDisabled();
    expect(calibrationStatus()).toHaveTextContent('Wear headphones. Sing "ta" on each click.');
    act(() => vi.advanceTimersByTime(3000));
  });

  it('turning the mic off while measuring cancels it', async () => {
    const { ctx, playFor } = await setup();
    fireEvent.click(measureButton());
    playFor(1);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
    const clicks = ctx.oscillators.filter((o) => o.frequency.value === 1000);
    for (const o of clicks)
      expect(o.stopTime!).toBeLessThanOrEqual(Math.max(ctx.currentTime, o.startTime! + 0.04));
    expect(ctx.analysers.at(-1)!.disconnected).toBe(true);
    expect(calibrationStatus()).toHaveTextContent('Turn the mic on to measure.');
  });

  it('unmounting the app while measuring cancels it', async () => {
    const { ctx, view, playFor } = await setup();
    fireEvent.click(measureButton());
    playFor(1);
    view.unmount();
    const clicks = ctx.oscillators.filter((o) => o.frequency.value === 1000);
    for (const o of clicks)
      expect(o.stopTime!).toBeLessThanOrEqual(Math.max(ctx.currentTime, o.startTime! + 0.04));
  });
});

describe('VC-024: the latency adjustment is saved', () => {
  it('starts from the saved value and saves every change', async () => {
    localStorage.setItem(LATENCY_OFFSET_KEY, '100');
    await setup();
    expect(input()).toHaveValue(100);
    fireEvent.change(input(), { target: { value: '-50' } });
    expect(localStorage.getItem(LATENCY_OFFSET_KEY)).toBe('-50');
  });

  it('typing 900 shows (and saves) the clamped 500', async () => {
    await setup();
    fireEvent.change(input(), { target: { value: '900' } });
    expect(input()).toHaveValue(500);
    expect(localStorage.getItem(LATENCY_OFFSET_KEY)).toBe('500');
  });

  /** Quarters between the playhead and the newest trace point, 0.5 s into a run. */
  const traceLag = async () => {
    const { playFor } = await setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    playFor(0.5);
    const traces = document.querySelectorAll('.pitch-lane__trace');
    const points = traces[traces.length - 1].getAttribute('points')!.split(' ');
    const lastX = Number(points.at(-1)!.split(',')[0]);
    const playheadX = Number(document.querySelector('.pitch-lane__playhead')!.getAttribute('x1'));
    // Each four-a4 bar is one quarter long.
    const quarterPx = Number(document.querySelector('.pitch-lane__bar')!.getAttribute('width'));
    act(() => vi.advanceTimersByTime(3000));
    vi.useRealTimers();
    cleanup();
    vi.unstubAllGlobals();
    return (playheadX - lastX) / quarterPx;
  };

  it('a saved 100 ms places lane trace points 100 ms (0.4 quarters at 240 BPM) earlier', async () => {
    const without = await traceLag();
    localStorage.setItem(LATENCY_OFFSET_KEY, '100');
    const withPreset = await traceLag();
    expect(withPreset - without).toBeCloseTo(0.4, 2);
  });
});
