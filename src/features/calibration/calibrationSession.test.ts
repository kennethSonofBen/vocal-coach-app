import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { fakeMediaStream } from '../../test/fakeMediaStream.ts';
import { clickAnswers, type ClickAnswers } from '../../test/calibration.ts';
import { createCalibrationSession, type CalibrationResult } from './calibrationSession.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(signal?: ClickAnswers) {
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  ctx.outputLatency = 0.03;
  const onEnd = vi.fn<(result: CalibrationResult) => void>();
  const session = createCalibrationSession({
    ctx,
    stream: fakeMediaStream().asMediaStream(),
    onEnd,
  });
  const listener = vi.fn();
  session.subscribe(listener);
  /** One animation frame: the clock moves 1/60 s and the analyser holds the latest samples. */
  const step = () => {
    ctx.advance(1 / 60);
    signal?.feed(ctx);
    frames.runFrame();
  };
  const runUntilEnded = () => {
    for (let i = 0; i < 1000 && session.getState().kind === 'running'; i++) step();
  };
  return { ctx, frames, session, onEnd, listener, step, runUntilEnded };
}

describe('calibration session', () => {
  it('is idle before start', () => {
    const { session, frames } = setup();
    expect(session.getState()).toEqual({ kind: 'idle' });
    expect(frames.pending()).toBe(0);
  });

  it('start() schedules 10 clicks from currentTime + 0.5 and listens with a silent analyser', () => {
    const { ctx, session, frames } = setup();
    ctx.currentTime = 2;
    session.start();
    expect(ctx.oscillators).toHaveLength(10);
    ctx.oscillators.forEach((osc, i) => {
      const t = 2.5 + i * 0.75;
      expect(osc.type).toBe('sine');
      expect(osc.frequency.value).toBe(1000);
      expect(osc.startTime).toBeCloseTo(t, 9);
      expect(osc.stopTime).toBeCloseTo(t + 0.04, 9);
      const gain = ctx.gains[i];
      expect(osc.connections).toEqual([gain]);
      expect(gain.connections).toEqual([ctx.destination]);
      expect(gain.gain.valueAt(t)).toBeCloseTo(0.3, 9);
      expect(gain.gain.valueAt(t + 0.015)).toBeCloseTo(0.15, 9);
      expect(gain.gain.valueAt(t + 0.03)).toBe(0);
    });
    expect(ctx.mediaStreamSources).toHaveLength(1);
    expect(ctx.analysers).toHaveLength(1);
    const analyser = ctx.analysers[0];
    expect(analyser.fftSize).toBe(8192);
    expect(ctx.mediaStreamSources[0].connections).toEqual([analyser]);
    expect(analyser.connections).toEqual([]);
    expect(session.getState()).toEqual({ kind: 'running', heard: 0 });
    expect(frames.pending()).toBe(1);
  });

  it('notifies only when heard changes, up to 8', () => {
    const { session, listener, step, ctx } = setup();
    session.start();
    expect(listener).toHaveBeenCalledTimes(1);
    const seen: number[] = [];
    while (ctx.currentTime < 7.3) {
      step();
      const state = session.getState();
      if (state.kind === 'running' && seen.at(-1) !== state.heard) seen.push(state.heard);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // One for start, one per change of heard (1..8); none per frame.
    expect(listener).toHaveBeenCalledTimes(9);
  });

  it('measures bursts 150 ms after each click: done, 150 ± 3 ms, offset 120', () => {
    const { session, ctx, onEnd, frames, runUntilEnded } = setup(clickAnswers(0, 0.15));
    session.start();
    runUntilEnded();
    const state = session.getState();
    expect(state.kind).toBe('done');
    if (state.kind !== 'done') return;
    expect(Math.abs(state.delayMs - 150)).toBeLessThanOrEqual(3);
    expect(state.offsetMs).toBe(120);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(state);
    // The recording ends 0.55 s after the last click.
    expect(ctx.currentTime).toBeGreaterThan(0.5 + 9 * 0.75 + 0.55);
    expect(ctx.currentTime).toBeLessThan(0.5 + 9 * 0.75 + 0.55 + 0.02);
    expect(frames.pending()).toBe(0);
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
    expect(ctx.analysers[0].disconnected).toBe(true);
  });

  it('a silent mic fails with too-few', () => {
    const { session, onEnd, runUntilEnded } = setup(clickAnswers(0, 0, { level: 0 }));
    session.start();
    runUntilEnded();
    expect(session.getState()).toEqual({ kind: 'failed', reason: 'too-few' });
    expect(onEnd).toHaveBeenCalledExactlyOnceWith({ kind: 'failed', reason: 'too-few' });
  });

  it('cancel() stops unfinished clicks, disconnects everything and returns to idle', () => {
    const { session, ctx, frames, step, listener, onEnd } = setup();
    session.start();
    while (ctx.currentTime < 2.2) step(); // clicks at 0.5, 1.25, 2.0 are over
    const now = ctx.currentTime;
    session.cancel();
    expect(session.getState()).toEqual({ kind: 'idle' });
    expect(frames.pending()).toBe(0);
    ctx.oscillators.forEach((osc, i) => {
      if (i < 3) expect(osc.stopCalls).toHaveLength(1);
      else expect(osc.stopTime).toBe(now);
      expect(osc.stopTime!).toBeLessThanOrEqual(0.5 + i * 0.75 + 0.04);
      expect(osc.disconnected).toBe(true);
    });
    ctx.gains.forEach((g) => expect(g.disconnected).toBe(true));
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
    expect(ctx.analysers[0].disconnected).toBe(true);

    const calls = listener.mock.calls.length;
    session.cancel();
    expect(listener).toHaveBeenCalledTimes(calls);
    expect(session.getState()).toEqual({ kind: 'idle' });
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('cancel() after the session ended does nothing', () => {
    const { session, ctx, listener, runUntilEnded } = setup(clickAnswers(0, 0, { level: 0 }));
    session.start();
    runUntilEnded();
    const calls = listener.mock.calls.length;
    const stops = ctx.oscillators.map((o) => o.stopCalls.length);
    session.cancel();
    expect(session.getState()).toEqual({ kind: 'failed', reason: 'too-few' });
    expect(listener).toHaveBeenCalledTimes(calls);
    expect(ctx.oscillators.map((o) => o.stopCalls.length)).toEqual(stops);
  });
});
