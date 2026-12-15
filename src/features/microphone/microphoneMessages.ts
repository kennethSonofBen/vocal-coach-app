import type { MicrophoneStatus } from './useMicrophone.ts';

export const HEADPHONES_NOTICE =
  'Wear headphones: the app plays your part while you sing, and speakers would leak into the microphone.';

/** Alert text for each problem status; `undefined` when there is nothing to report. */
export function microphoneAlert(
  status: MicrophoneStatus,
  errorMessage?: string,
): string | undefined {
  switch (status) {
    case 'denied':
      return "Microphone access was blocked. Allow it in your browser's site settings, then try again.";
    case 'no-device':
      return 'No microphone found. Connect one and try again.';
    case 'busy':
      return 'The microphone is in use by another app. Close it and try again.';
    case 'error':
      return `Could not turn on the microphone: ${errorMessage ?? 'unknown error'}`;
    case 'ended':
      return 'The microphone was disconnected.';
    case 'unsupported':
      return "This browser can't use the microphone here. Use a recent Chrome, Edge, Firefox or Safari over https.";
    default:
      return undefined;
  }
}
