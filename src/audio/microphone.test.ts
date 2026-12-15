import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeMediaStream, FakeMediaStreamTrack } from '../test/fakeMediaStream.ts';
import {
  isMicrophoneSupported,
  MIC_CONSTRAINTS,
  requestMicrophone,
  stopMicrophone,
  type MicrophoneEnv,
} from './microphone.ts';

const envWith = (getUserMedia: MediaDevices['getUserMedia'], isSecureContext = true) =>
  ({ mediaDevices: { getUserMedia }, isSecureContext }) satisfies MicrophoneEnv;

const rejectWith = (name: string, message = name) =>
  vi.fn<MediaDevices['getUserMedia']>().mockRejectedValue(new DOMException(message, name));

describe('isMicrophoneSupported', () => {
  it('is false without mediaDevices, getUserMedia or a secure context', () => {
    expect(isMicrophoneSupported({ isSecureContext: true })).toBe(false);
    expect(
      isMicrophoneSupported({
        mediaDevices: {} as Pick<MediaDevices, 'getUserMedia'>,
        isSecureContext: true,
      }),
    ).toBe(false);
    expect(isMicrophoneSupported(envWith(vi.fn(), false))).toBe(false);
  });

  it('is true with getUserMedia in a secure context', () => {
    expect(isMicrophoneSupported(envWith(vi.fn()))).toBe(true);
  });

  describe('default env reads navigator.mediaDevices and window.isSecureContext', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const stubBrowser = (mediaDevices: unknown, isSecureContext: boolean) => {
      vi.stubGlobal('navigator', { ...navigator, mediaDevices });
      vi.stubGlobal('isSecureContext', isSecureContext);
    };

    it('true when the browser has getUserMedia in a secure context', () => {
      stubBrowser({ getUserMedia: vi.fn() }, true);
      expect(isMicrophoneSupported()).toBe(true);
    });

    it('false when the page is not a secure context', () => {
      stubBrowser({ getUserMedia: vi.fn() }, false);
      expect(isMicrophoneSupported()).toBe(false);
    });

    it('false when navigator.mediaDevices is missing', () => {
      stubBrowser(undefined, true);
      expect(isMicrophoneSupported()).toBe(false);
    });
  });
});

describe('requestMicrophone', () => {
  it('calls getUserMedia once with raw-input constraints and returns the stream', async () => {
    const stream = new FakeMediaStream().asMediaStream();
    const getUserMedia = vi.fn<MediaDevices['getUserMedia']>().mockResolvedValue(stream);
    expect(await requestMicrophone(envWith(getUserMedia))).toEqual({ status: 'on', stream });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
      video: false,
    });
    expect(getUserMedia.mock.calls[0][0]).toBe(MIC_CONSTRAINTS);
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'no-device'],
    ['OverconstrainedError', 'no-device'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'busy'],
  ])('maps %s to %s', async (name, status) => {
    expect(await requestMicrophone(envWith(rejectWith(name)))).toEqual({ status });
  });

  it('maps plain objects by name too', async () => {
    const getUserMedia = vi.fn<MediaDevices['getUserMedia']>().mockRejectedValue({
      name: 'NotAllowedError',
    });
    expect(await requestMicrophone(envWith(getUserMedia))).toEqual({ status: 'denied' });
  });

  it('maps any other error to error with its message', async () => {
    expect(await requestMicrophone(envWith(rejectWith('TypeError', 'bad constraints')))).toEqual({
      status: 'error',
      message: 'bad constraints',
    });
  });

  it.each([
    ['an Error', new Error('plain failure'), 'plain failure'],
    ['a plain object with a message', { name: 'Weird', message: 'odd' }, 'odd'],
  ])('maps %s to error with its message', async (_label, rejection, message) => {
    const getUserMedia = vi.fn<MediaDevices['getUserMedia']>().mockRejectedValue(rejection);
    expect(await requestMicrophone(envWith(getUserMedia))).toEqual({ status: 'error', message });
  });

  it.each([null, undefined, 'a string', 42])(
    'never throws, even when rejected with %s',
    async (rejection) => {
      const getUserMedia = vi.fn<MediaDevices['getUserMedia']>().mockRejectedValue(rejection);
      const result = await requestMicrophone(envWith(getUserMedia));
      expect(result.status).toBe('error');
      expect(typeof (result as { message: unknown }).message).toBe('string');
    },
  );

  it('returns unsupported without mediaDevices', async () => {
    expect(await requestMicrophone({ isSecureContext: true })).toEqual({ status: 'unsupported' });
  });

  it('returns unsupported without calling getUserMedia', async () => {
    const getUserMedia = vi.fn<MediaDevices['getUserMedia']>();
    expect(await requestMicrophone(envWith(getUserMedia, false))).toEqual({
      status: 'unsupported',
    });
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe('stopMicrophone', () => {
  it('stops every track once, even when called twice', () => {
    const stream = new FakeMediaStream();
    stopMicrophone(stream.asMediaStream());
    stopMicrophone(stream.asMediaStream());
    expect(stream.tracks.map((t) => [t.readyState, t.stopCalls])).toEqual([['ended', 1]]);
  });

  it('stops every track of a stream with several tracks', () => {
    const stream = new FakeMediaStream([
      new FakeMediaStreamTrack('audio'),
      new FakeMediaStreamTrack('audio'),
      new FakeMediaStreamTrack('video'),
    ]);
    stopMicrophone(stream.asMediaStream());
    stopMicrophone(stream.asMediaStream());
    expect(stream.tracks.map((t) => [t.readyState, t.stopCalls])).toEqual([
      ['ended', 1],
      ['ended', 1],
      ['ended', 1],
    ]);
  });

  it('does nothing for a stream without tracks', () => {
    expect(() => stopMicrophone(new FakeMediaStream([]).asMediaStream())).not.toThrow();
  });
});
