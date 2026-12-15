import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MicrophoneEnv, MicrophoneResult } from '../../audio/microphone.ts';
import { FakeMediaStream } from '../../test/fakeMediaStream.ts';
import { useMicrophone } from './useMicrophone.ts';

const supportedEnv: MicrophoneEnv = {
  mediaDevices: { getUserMedia: vi.fn() },
  isSecureContext: true,
};

/** A request whose result the test resolves by hand. */
function deferredRequest() {
  let resolve!: (r: MicrophoneResult) => void;
  const request = vi.fn(
    () =>
      new Promise<MicrophoneResult>((r) => {
        resolve = r;
      }),
  );
  return { request, resolve: (r: MicrophoneResult) => act(async () => resolve(r)) };
}

const setup = () => {
  const d = deferredRequest();
  const hook = renderHook(() => useMicrophone({ request: d.request, env: supportedEnv }));
  return { ...d, ...hook };
};

describe('useMicrophone', () => {
  it('starts idle, or unsupported when the browser cannot use the mic', () => {
    const { result } = setup();
    expect(result.current.status).toBe('idle');
    expect(result.current.stream).toBeUndefined();
    const unsupported = renderHook(() =>
      useMicrophone({ request: vi.fn(), env: { isSecureContext: false } }),
    );
    expect(unsupported.result.current.status).toBe('unsupported');
  });

  it('enable() goes requesting, then the result; a second enable() does not re-request', async () => {
    const { result, request, resolve } = setup();
    act(() => result.current.enable());
    expect(result.current.status).toBe('requesting');
    act(() => result.current.enable());
    expect(request).toHaveBeenCalledTimes(1);
    const stream = new FakeMediaStream().asMediaStream();
    await resolve({ status: 'on', stream });
    expect(result.current.status).toBe('on');
    expect(result.current.stream).toBe(stream);
  });

  it('keeps the error message for other errors', async () => {
    const { result, resolve } = setup();
    act(() => result.current.enable());
    await resolve({ status: 'error', message: 'boom' });
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toBe('boom');
  });

  it('disable() stops tracks, clears the stream and returns to idle', async () => {
    const { result, resolve } = setup();
    act(() => result.current.enable());
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    act(() => result.current.disable());
    expect(stream.tracks[0].readyState).toBe('ended');
    expect(result.current.stream).toBeUndefined();
    expect(result.current.status).toBe('idle');
  });

  it('a track ending sets ended and clears the stream', async () => {
    const { result, resolve } = setup();
    act(() => result.current.enable());
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    act(() => stream.tracks[0].end());
    expect(result.current.status).toBe('ended');
    expect(result.current.stream).toBeUndefined();
  });

  it('unmounting stops the tracks', async () => {
    const { result, resolve, unmount } = setup();
    act(() => result.current.enable());
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    unmount();
    expect(stream.tracks[0].readyState).toBe('ended');
  });

  it('a result arriving after unmount is stopped at once', async () => {
    const { result, resolve, unmount } = setup();
    act(() => result.current.enable());
    unmount();
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    expect(stream.tracks[0].readyState).toBe('ended');
  });

  it('disable() while requesting returns to idle and stops the late stream', async () => {
    const { result, resolve } = setup();
    act(() => result.current.enable());
    act(() => result.current.disable());
    expect(result.current.status).toBe('idle');
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    expect(stream.tracks[0].readyState).toBe('ended');
    expect(result.current.status).toBe('idle');
    expect(result.current.stream).toBeUndefined();
  });

  it.each(['denied', 'no-device', 'busy'] as const)(
    'a %s result is shown, and enable() afterwards requests again',
    async (status) => {
      const { result, request, resolve } = setup();
      act(() => result.current.enable());
      await resolve({ status });
      expect(result.current.status).toBe(status);
      expect(result.current.stream).toBeUndefined();
      act(() => result.current.enable());
      expect(result.current.status).toBe('requesting');
      expect(request).toHaveBeenCalledTimes(2);
    },
  );

  it('a rejected request becomes an error instead of throwing', async () => {
    const request = vi.fn(() => Promise.reject(new Error('kaput')));
    const { result } = renderHook(() => useMicrophone({ request, env: supportedEnv }));
    await act(async () => result.current.enable());
    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toContain('kaput');
  });

  it('after ended, enable() requests again', async () => {
    const { result, request, resolve } = setup();
    act(() => result.current.enable());
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    act(() => stream.tracks[0].end());
    act(() => result.current.enable());
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('requesting');
  });

  it('disable() removes the ended listener, so a later end does not change status', async () => {
    const { result, resolve } = setup();
    act(() => result.current.enable());
    const stream = new FakeMediaStream();
    await resolve({ status: 'on', stream: stream.asMediaStream() });
    act(() => result.current.disable());
    act(() => stream.tracks[0].end());
    expect(result.current.status).toBe('idle');
    expect(stream.tracks[0].listenerCount('ended')).toBe(0);
  });

  it('unmounting while idle does not throw', () => {
    const { unmount } = setup();
    expect(() => unmount()).not.toThrow();
  });

  it('starts unsupported without mediaDevices even in a secure context', () => {
    const request = vi.fn();
    const { result } = renderHook(() => useMicrophone({ request, env: { isSecureContext: true } }));
    expect(result.current.status).toBe('unsupported');
    expect(result.current.stream).toBeUndefined();
  });
});
