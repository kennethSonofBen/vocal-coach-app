// Microphone access: support check, permission request and stopping. No React, no AudioContext;
// the only output is a MediaStream for pitch detection (VC-010) to consume.

export interface MicrophoneEnv {
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
  isSecureContext: boolean;
}

export type MicrophoneResult =
  | { status: 'on'; stream: MediaStream }
  | { status: 'denied' }
  | { status: 'no-device' }
  | { status: 'busy' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

/** Raw input: echo cancellation, noise suppression and auto gain distort pitch and levels. */
export const MIC_CONSTRAINTS = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1,
  },
  video: false,
} as const satisfies MediaStreamConstraints;

/** The browser's environment, read lazily so importing this module never touches `navigator`. */
export function defaultMicrophoneEnv(): MicrophoneEnv {
  return {
    mediaDevices: typeof navigator === 'undefined' ? undefined : navigator.mediaDevices,
    isSecureContext: typeof window === 'undefined' ? false : window.isSecureContext,
  };
}

export function isMicrophoneSupported(env: MicrophoneEnv = defaultMicrophoneEnv()): boolean {
  return env.isSecureContext && typeof env.mediaDevices?.getUserMedia === 'function';
}

/** Maps a `getUserMedia` rejection to a result, by the error's `name`. */
export function mapMicrophoneError(err: unknown): MicrophoneResult {
  const name = (err as { name?: unknown } | null | undefined)?.name;
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return { status: 'denied' };
    case 'NotFoundError':
    case 'OverconstrainedError':
      return { status: 'no-device' };
    case 'NotReadableError':
    case 'AbortError':
      return { status: 'busy' };
    default:
      return { status: 'error', message: errorMessage(err) };
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  const message = (err as { message?: unknown } | null | undefined)?.message;
  if (typeof message === 'string' && message) return message;
  return String(err);
}

/** Asks for the microphone. Never throws; every outcome is a result. */
export async function requestMicrophone(
  env: MicrophoneEnv = defaultMicrophoneEnv(),
): Promise<MicrophoneResult> {
  if (!isMicrophoneSupported(env)) return { status: 'unsupported' };
  try {
    const stream = await env.mediaDevices!.getUserMedia(MIC_CONSTRAINTS);
    return { status: 'on', stream };
  } catch (err) {
    return mapMicrophoneError(err);
  }
}

/** Stops every track of `stream`. Safe to call more than once. */
export function stopMicrophone(stream: Pick<MediaStream, 'getTracks'>): void {
  for (const track of stream.getTracks()) {
    if (track.readyState !== 'ended') track.stop();
  }
}
