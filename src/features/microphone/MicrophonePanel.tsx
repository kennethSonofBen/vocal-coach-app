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
    <section aria-label="Microphone" className="mic">
      {/* One reserved message row (VC-025): a mic problem is laid over the headphones notice in
          the same space, so the header never changes height. The covered notice is hidden from
          assistive technology while the alert shows. */}
      <div className="mic__message">
        <p className="mic__notice" aria-hidden={alert ? true : undefined}>
          {HEADPHONES_NOTICE}
        </p>
        {alert && (
          <p role="alert" className="alert mic__alert">
            {alert}
          </p>
        )}
      </div>
      <div className="mic__controls">
        {status === 'on' && (
          <>
            <p className="pill pill--on">Microphone on</p>
            <button type="button" className="btn btn--secondary" onClick={disable}>
              Turn off microphone
            </button>
          </>
        )}
        {(status === 'idle' || status === 'ended') && (
          <button type="button" className="btn btn--primary" onClick={enable}>
            Turn on microphone
          </button>
        )}
        {status === 'requesting' && (
          <button type="button" className="btn btn--primary" disabled>
            Waiting for permission…
          </button>
        )}
        {(status === 'denied' ||
          status === 'no-device' ||
          status === 'busy' ||
          status === 'error') && (
          <button type="button" className="btn btn--primary" onClick={enable}>
            Try again
          </button>
        )}
      </div>
    </section>
  );
}
