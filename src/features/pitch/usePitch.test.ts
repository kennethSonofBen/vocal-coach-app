import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { FakeMediaStream } from '../../test/fakeMediaStream.ts';
import { centsOff, harmonics, sine } from '../../test/signals.ts';
import { usePitch, type PitchReading } from './usePitch.ts';

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  frames = stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

const setup = (sampleRate = 48000) => {
  const ctx = new FakeAudioContext();
  ctx.sampleRate = sampleRate;
  const holder = createAudioContextHolder(() => ctx);
  const get = vi.fn(() => holder.get());
  const audio = { ...holder, get };
  const onReading = vi.fn<(r: PitchReading | null) => void>();
  const stream = new FakeMediaStream().asMediaStream();
  const hook = renderHook(
    ({ s }: { s: MediaStream | undefined }) => usePitch(s, { audio, onReading }),
    { initialProps: { s: undefined as MediaStream | undefined } },
  );
  return { ctx, get, onReading, stream, ...hook };
};

/** Every node that has the context's destination among its connections. */
const nodesIntoDestination = (ctx: FakeAudioContext) =>
  [
    ...ctx.mediaStreamSources,
    ...ctx.analysers,
    ...ctx.oscillators,
    ...ctx.gains,
    ...ctx.filters,
  ].filter((n) => n.connections.includes(ctx.destination));

describe('AC14: without a stream', () => {
  it('creates nothing, schedules no frame, and returns null', () => {
    const { ctx, get, onReading, result } = setup();
    expect(result.current).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(ctx.resumeCalls).toBe(0);
    expect(ctx.mediaStreamSources).toHaveLength(0);
    expect(ctx.analysers).toHaveLength(0);
    expect(frames.pending()).toBe(0);
    frames.runFrame();
    expect(onReading).not.toHaveBeenCalled();
  });
});

describe('AC15: with a stream, mic → analyser only', () => {
  for (const rate of [44100, 48000]) {
    it(`gets the shared context, resumes it, and wires source → analyser (fftSize 2048) at ${rate} Hz`, () => {
      const { ctx, get, stream, rerender } = setup(rate);
      rerender({ s: stream });
      expect(get).toHaveBeenCalled();
      expect(ctx.resumeCalls).toBe(1);
      expect(ctx.mediaStreamSources).toHaveLength(1);
      expect(ctx.analysers).toHaveLength(1);
      const [source] = ctx.mediaStreamSources;
      const [analyser] = ctx.analysers;
      expect(source.mediaStream).toBe(stream);
      expect(analyser.fftSize).toBe(2048);
      expect(source.connections).toEqual([analyser]);
      expect(analyser.connections).toEqual([]);
    });
  }

  it('connects nothing to the destination (no mic monitoring)', () => {
    const { ctx, stream, rerender } = setup();
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    frames.runFrame();
    expect(nodesIntoDestination(ctx)).toEqual([]);
  });

  it('a re-render with the same stream does not rebuild the graph', () => {
    const { ctx, stream, rerender } = setup();
    rerender({ s: stream });
    rerender({ s: stream });
    expect(ctx.mediaStreamSources).toHaveLength(1);
    expect(ctx.analysers).toHaveLength(1);
  });
});

describe('AC16: each animation frame returns the latest reading', () => {
  it('a 440 Hz sine gives a reading within ±5 cents, then silence gives null', () => {
    const { ctx, stream, result, rerender } = setup();
    rerender({ s: stream });
    expect(result.current).toBeNull();

    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    ctx.currentTime = 1.5;
    frames.runFrame();
    expect(result.current).not.toBeNull();
    expect(Math.abs(centsOff(result.current!.frequency, 440))).toBeLessThanOrEqual(5);
    expect(result.current!.clarity).toBeGreaterThanOrEqual(0.9);
    expect(result.current!.contextTime).toBe(1.5);

    ctx.analysers[0].signal = new Float32Array(2048);
    frames.runFrame();
    expect(result.current).toBeNull();
  });

  it('follows the signal from frame to frame (440 → 220 Hz)', () => {
    const { ctx, stream, result, rerender } = setup();
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    frames.runFrame();
    ctx.analysers[0].signal = harmonics(220, ctx.sampleRate, [0.5, 1, 0.5]);
    frames.runFrame();
    expect(Math.abs(centsOff(result.current!.frequency, 220))).toBeLessThanOrEqual(5);
  });

  it('uses ctx.sampleRate: a 44.1 kHz context still reads 440 Hz correctly', () => {
    const { ctx, stream, result, rerender } = setup(44100);
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, 44100);
    frames.runFrame();
    expect(Math.abs(centsOff(result.current!.frequency, 440))).toBeLessThanOrEqual(5);
  });

  it('keeps polling: one frame is scheduled after each analysed frame', () => {
    const { stream, rerender } = setup();
    rerender({ s: stream });
    expect(frames.pending()).toBe(1);
    frames.runFrame();
    expect(frames.pending()).toBe(1);
  });

  it('does not throw at 96 kHz (analyser grows so frames are long enough)', () => {
    const { ctx, stream, result, rerender } = setup(96000);
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, 96000, { length: ctx.analysers[0].fftSize });
    expect(() => frames.runFrame()).not.toThrow();
    expect(Math.abs(centsOff(result.current!.frequency, 440))).toBeLessThanOrEqual(5);
  });
});

describe('AC17: onReading is called for every analysed frame', () => {
  it('including null, with contextTime = ctx.currentTime at analysis', () => {
    const { ctx, onReading, stream, rerender } = setup();
    rerender({ s: stream });
    expect(onReading).not.toHaveBeenCalled();

    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    ctx.currentTime = 2.25;
    frames.runFrame();
    expect(onReading).toHaveBeenCalledTimes(1);
    const first = onReading.mock.calls[0][0]!;
    expect(first.contextTime).toBe(2.25);
    expect(Math.abs(centsOff(first.frequency, 440))).toBeLessThanOrEqual(5);

    ctx.currentTime = 2.27;
    frames.runFrame();
    expect(onReading).toHaveBeenCalledTimes(2);
    expect(onReading.mock.calls[1][0]!.contextTime).toBe(2.27);

    ctx.analysers[0].signal = new Float32Array(2048);
    frames.runFrame();
    frames.runFrame();
    expect(onReading).toHaveBeenCalledTimes(4);
    expect(onReading.mock.calls[2][0]).toBeNull();
    expect(onReading.mock.calls[3][0]).toBeNull();
  });

  it('the latest onReading callback is used after a re-render', () => {
    const ctx = new FakeAudioContext();
    const audio = createAudioContextHolder(() => ctx);
    const stream = new FakeMediaStream().asMediaStream();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ cb }: { cb: (r: PitchReading | null) => void }) =>
        usePitch(stream, { audio, onReading: cb }),
      { initialProps: { cb: first } },
    );
    rerender({ cb: second });
    frames.runFrame();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(ctx.analysers).toHaveLength(1);
  });
});

describe('AC18: cleanup without closing the context', () => {
  it('stream cleared: frame cancelled, nodes disconnected, reading null, context open', () => {
    const { ctx, onReading, stream, rerender, result } = setup();
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    frames.runFrame();
    expect(result.current).not.toBeNull();

    rerender({ s: undefined });
    expect(result.current).toBeNull();
    expect(frames.pending()).toBe(0);
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
    expect(ctx.analysers[0].disconnected).toBe(true);
    expect(ctx.closed).toBe(false);
    const calls = onReading.mock.calls.length;
    frames.runFrame();
    expect(onReading).toHaveBeenCalledTimes(calls);
  });

  it('unmount: frame cancelled, nodes disconnected, no more readings, context open', () => {
    const { ctx, onReading, stream, rerender, unmount } = setup();
    rerender({ s: stream });
    frames.runFrame();
    unmount();
    expect(frames.pending()).toBe(0);
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
    expect(ctx.analysers[0].disconnected).toBe(true);
    expect(ctx.closed).toBe(false);
    frames.runFrame();
    expect(onReading).toHaveBeenCalledTimes(1);
  });

  it('switching to a new stream tears down the old graph and does not show its reading', () => {
    const { ctx, stream, rerender, result } = setup();
    rerender({ s: stream });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    frames.runFrame();
    const next = new FakeMediaStream().asMediaStream();
    rerender({ s: next });
    expect(ctx.mediaStreamSources[0].disconnected).toBe(true);
    expect(ctx.analysers[0].disconnected).toBe(true);
    expect(ctx.mediaStreamSources[1].mediaStream).toBe(next);
    expect(result.current).toBeNull();
    expect(frames.pending()).toBe(1);
  });
});
