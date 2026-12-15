import { useEffect, useRef, useState } from 'react';
import { detectPitch, minFrameLength } from '../../audio/pitch.ts';

export interface PitchReading {
  frequency: number;
  clarity: number;
  /** `ctx.currentTime` when the frame was analysed (the frame ends about then). */
  contextTime: number;
}

export interface AnalyserLike {
  fftSize: number;
  getFloatTimeDomainData(array: Float32Array<ArrayBuffer>): void;
  disconnect(): void;
}

export interface MediaStreamSourceLike {
  /** Typed `never` so both real nodes and test fakes fit; only an analyser is ever passed. */
  connect(destination: never): unknown;
  disconnect(): void;
}

/** The parts of an AudioContext that mic analysis uses; tests pass a fake. */
export interface PitchAudioContextLike {
  readonly sampleRate: number;
  readonly currentTime: number;
  resume(): Promise<void>;
  createMediaStreamSource(stream: MediaStream): MediaStreamSourceLike;
  createAnalyser(): AnalyserLike;
}

export interface UsePitchOptions {
  /** Shared context holder (see src/audio/audioContext.ts). */
  audio: { get(): PitchAudioContextLike };
  /** Called for every analysed frame, `null` included. */
  onReading?: (reading: PitchReading | null) => void;
}

/** Standard analyser size; grows only for sample rates above 48 kHz so detectPitch never throws. */
export function analyserSize(sampleRate: number): number {
  let size = 2048;
  while (size < minFrameLength(sampleRate)) size *= 2;
  return size;
}

/**
 * Analyses `stream` once per animation frame and calls `onReading` with each result. Holds no
 * React state, so callers decide when to re-render. Nothing is connected to the speakers.
 */
export function usePitchAnalysis(stream: MediaStream | undefined, options: UsePitchOptions) {
  const { audio } = options;
  const onReadingRef = useRef(options.onReading);
  useEffect(() => {
    onReadingRef.current = options.onReading;
  });

  useEffect(() => {
    if (!stream) return;
    const ctx = audio.get();
    void Promise.resolve(ctx.resume()).catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = analyserSize(ctx.sampleRate);
    source.connect(analyser as never);
    const buffer = new Float32Array(analyser.fftSize);

    let frame = requestAnimationFrame(function analyse() {
      analyser.getFloatTimeDomainData(buffer);
      const pitch = detectPitch(buffer, ctx.sampleRate);
      const reading = pitch && { ...pitch, contextTime: ctx.currentTime };
      onReadingRef.current?.(reading);
      frame = requestAnimationFrame(analyse);
    });

    return () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      analyser.disconnect();
    };
  }, [stream, audio]);
}

/** Live pitch of `stream`: the latest reading, or `null` (no stream, silence, no clear pitch). */
export function usePitch(
  stream: MediaStream | undefined,
  { audio, onReading }: UsePitchOptions,
): PitchReading | null {
  const [latest, setLatest] = useState<{ stream: MediaStream; reading: PitchReading | null }>();
  usePitchAnalysis(stream, {
    audio,
    onReading: (reading) => {
      if (stream) setLatest({ stream, reading });
      onReading?.(reading);
    },
  });
  // A reading from an earlier stream is not shown.
  return stream && latest?.stream === stream ? latest.reading : null;
}
