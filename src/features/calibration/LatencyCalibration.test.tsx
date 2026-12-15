import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { clickAnswers, type ClickAnswers } from '../../test/calibration.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { fakeMediaStream } from '../../test/fakeMediaStream.ts';
import type { ScoringSnapshot } from '../scoring/scoringController.ts';
import { LatencyCalibration } from './LatencyCalibration.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

const IDLE_TEXT = 'Wear headphones. Sing "ta" on each click.';

/** A scoring controller stand-in whose `running` the test sets. */
function fakeController() {
  let snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setRunning(running: boolean) {
      act(() => {
        snapshot = { ...snapshot, running };
        listeners.forEach((l) => l());
      });
    },
  };
}

function setup({ withStream = true } = {}) {
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  ctx.outputLatency = 0.03;
  const audio = createAudioContextHolder(() => ctx);
  const controller = fakeController();
  const onMeasured = vi.fn();
  const stream = fakeMediaStream().asMediaStream();
  const ui = (s: MediaStream | undefined) => (
    <LatencyCalibration audio={audio} stream={s} controller={controller} onMeasured={onMeasured} />
  );
  const view = render(ui(withStream ? stream : undefined));
  const setStream = (s: MediaStream | undefined) => view.rerender(ui(s));
  let signal: ClickAnswers | undefined;
  const step = () => {
    ctx.advance(1 / 60);
    signal?.feed(ctx);
    frames.runFrame();
  };
  const measure = (answers?: ClickAnswers) => {
    signal = answers;
    fireEvent.click(button());
  };
  /** Frames until the session has read past its end (7.8 s). */
  const runToEnd = (until = 7.9) => {
    while (ctx.currentTime < until) step();
  };
  return { ctx, frames, controller, onMeasured, stream, setStream, step, measure, runToEnd, view };
}

const button = () => screen.getByRole('button', { name: /Measure latency|Cancel measuring/ });
const status = () => document.querySelector('.calibration__status')!;
/** Every click oscillator is silent now: stopped at or before the current time. */
const noClickSounding = (ctx: FakeAudioContext) =>
  ctx.oscillators.every((o) => o.stopTime !== undefined && o.stopTime <= ctx.currentTime + 1e-9);
/** Natural stop times are click + 0.04 s; a cancelled click was stopped at the cancel time. */
const stoppedAtCancel = (ctx: FakeAudioContext, at: number) =>
  ctx.oscillators.every((o) => o.stopTime! <= Math.max(at, o.startTime! + 0.04) + 1e-9);

describe('LatencyCalibration', () => {
  it('mic off: the button is disabled (not focusable) and the text asks for the mic', () => {
    setup({ withStream: false });
    expect(button()).toHaveTextContent('Measure latency');
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute('disabled');
    expect(status()).toHaveTextContent('Turn the mic on to measure.');
  });

  it('mic on and idle: enabled, with the headphones text', () => {
    setup();
    expect(button()).toBeEnabled();
    expect(status()).toHaveTextContent(IDLE_TEXT);
  });

  it('is disabled while a scoring run is running or in its grace period', () => {
    const { controller } = setup();
    controller.setRunning(true);
    expect(button()).toBeDisabled();
    controller.setRunning(false);
    expect(button()).toBeEnabled();
  });

  it('measuring: Listen… during the count-in, then the heard count, then the result', () => {
    const { ctx, measure, step, runToEnd, onMeasured } = setup();
    measure(clickAnswers(0, 0.15));
    expect(ctx.resumeCalls).toBe(1);
    expect(button()).toHaveTextContent('Cancel measuring');
    expect(status()).toHaveTextContent('Listen…');
    while (ctx.currentTime < 2.1) step(); // measured clicks at 2.0, 2.75, …
    expect(status()).toHaveTextContent('Sing "ta" on each click: 1 of 8');
    while (ctx.currentTime < 7.3) step();
    expect(status()).toHaveTextContent('Sing "ta" on each click: 8 of 8');
    runToEnd();
    expect(status().textContent).toMatch(
      /^Measured 1(4[7-9]|5[0-3]) ms\. Adjustment set to 120 ms\.$/,
    );
    expect(button()).toHaveTextContent('Measure latency');
    expect(onMeasured).toHaveBeenCalledExactlyOnceWith(120);
  });

  it('a silent mic: too few clicks heard; onMeasured is not called', () => {
    const { measure, runToEnd, onMeasured } = setup();
    measure(clickAnswers(0, 0, { level: 0 }));
    runToEnd();
    expect(status()).toHaveTextContent('Too few clicks heard. Try again.');
    expect(onMeasured).not.toHaveBeenCalled();
  });

  it('uneven answers: timing was uneven', () => {
    const { measure, runToEnd, onMeasured } = setup();
    measure(clickAnswers(0, [0.05, 0.25, 0.05, 0.25, 0.05, 0.25, 0.05, 0.25, 0.05, 0.25]));
    runToEnd();
    expect(status()).toHaveTextContent('Timing was uneven. Try again.');
    expect(onMeasured).not.toHaveBeenCalled();
  });

  it('Cancel measuring returns to the idle text and silences the clicks', () => {
    const { ctx, measure, step, frames } = setup();
    measure(clickAnswers(0, 0.15));
    while (ctx.currentTime < 1) step();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel measuring' }));
    expect(status()).toHaveTextContent(IDLE_TEXT);
    expect(button()).toHaveTextContent('Measure latency');
    expect(noClickSounding(ctx)).toBe(true);
    expect(frames.pending()).toBe(0);
  });

  it('a scoring run starting cancels the measurement', () => {
    const { ctx, measure, step, controller, onMeasured, frames } = setup();
    measure(clickAnswers(0, 0.15));
    while (ctx.currentTime < 3) step();
    const at = ctx.currentTime;
    controller.setRunning(true);
    expect(noClickSounding(ctx)).toBe(true);
    expect(stoppedAtCancel(ctx, at)).toBe(true);
    expect(frames.pending()).toBe(0);
    expect(ctx.analysers[0].disconnected).toBe(true);
    controller.setRunning(false);
    expect(status()).toHaveTextContent(IDLE_TEXT);
    expect(onMeasured).not.toHaveBeenCalled();
  });

  it('the mic turning off cancels the measurement', () => {
    const { ctx, measure, step, setStream, frames } = setup();
    measure(clickAnswers(0, 0.15));
    while (ctx.currentTime < 3) step();
    const at = ctx.currentTime;
    setStream(undefined);
    expect(noClickSounding(ctx)).toBe(true);
    expect(stoppedAtCancel(ctx, at)).toBe(true);
    expect(frames.pending()).toBe(0);
    expect(status()).toHaveTextContent('Turn the mic on to measure.');
    expect(button()).toBeDisabled();
    setStream(fakeMediaStream().asMediaStream());
    expect(status()).toHaveTextContent(IDLE_TEXT);
  });

  it('unmounting cancels the measurement', () => {
    const { ctx, measure, step, view, frames } = setup();
    measure(clickAnswers(0, 0.15));
    while (ctx.currentTime < 3) step();
    view.unmount();
    expect(noClickSounding(ctx)).toBe(true);
    expect(frames.pending()).toBe(0);
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
  });

  it('measuring again after a result starts a new session', () => {
    const { ctx, measure, runToEnd, onMeasured } = setup();
    measure(clickAnswers(0, 0, { level: 0 }));
    runToEnd();
    const start = ctx.currentTime;
    measure(clickAnswers(start, 0.15));
    expect(status()).toHaveTextContent('Listen…');
    expect(ctx.oscillators).toHaveLength(20);
    runToEnd(start + 7.9);
    expect(onMeasured).toHaveBeenCalledExactlyOnceWith(120);
  });
});
