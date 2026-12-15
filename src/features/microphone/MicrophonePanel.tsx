import { HEADPHONES_NOTICE, microphoneAlert } from './microphoneMessages.ts';
import type { useMicrophone } from './useMicrophone.ts';

export interface MicrophonePanelProps {
  mic: ReturnType<typeof useMicrophone>;
}

/** Turns the microphone on and off, explains failures and asks the user to wear headphones. */
export function MicrophonePanel({ mic }: MicrophonePanelProps) {
  const { status, errorMessage, enable, disable } = mic;
  const alert = microphoneAlert(status, errorMessage);

  return (
    <section aria-label="Microphone">
      <p>{HEADPHONES_NOTICE}</p>
      {alert && <p role="alert">{alert}</p>}
      {status === 'on' && (
        <>
          <p>Microphone on</p>
          <button type="button" onClick={disable}>
            Turn off microphone
          </button>
        </>
      )}
      {(status === 'idle' || status === 'ended') && (
        <button type="button" onClick={enable}>
          Turn on microphone
        </button>
      )}
      {status === 'requesting' && (
        <button type="button" disabled>
          Waiting for permission…
        </button>
      )}
      {(status === 'denied' ||
        status === 'no-device' ||
        status === 'busy' ||
        status === 'error') && (
        <button type="button" onClick={enable}>
          Try again
        </button>
      )}
    </section>
  );
}
