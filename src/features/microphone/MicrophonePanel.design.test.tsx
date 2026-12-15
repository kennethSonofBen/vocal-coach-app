// VC-021: header styling hooks of the microphone panel. The fake mic is a plain state object.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MicrophonePanel } from './MicrophonePanel.tsx';
import type { MicrophoneState, MicrophoneStatus } from './useMicrophone.ts';

const fakeMic = (status: MicrophoneStatus, errorMessage?: string): MicrophoneState => ({
  status,
  stream: undefined,
  errorMessage,
  enable: vi.fn(),
  disable: vi.fn(),
});

describe('VC-021: microphone panel in the header', () => {
  it('on: "Microphone on" is a blue pill with "Turn off microphone" next to it', () => {
    render(<MicrophonePanel mic={fakeMic('on')} />);
    const pill = screen.getByText('Microphone on');
    expect(pill).toHaveClass('pill', 'pill--on');
    expect(pill.nextElementSibling).toBe(
      screen.getByRole('button', { name: 'Turn off microphone' }),
    );
  });

  it.each<MicrophoneStatus>(['idle', 'requesting', 'denied'])(
    '%s: no pill; the existing button is shown',
    (status) => {
      render(<MicrophonePanel mic={fakeMic(status)} />);
      expect(document.querySelector('.pill')).toBeNull();
      expect(screen.getByRole('button')).toHaveAccessibleName(
        /^(Turn on microphone|Waiting for permission…|Try again)$/,
      );
    },
  );

  it.each<MicrophoneStatus>(['denied', 'no-device', 'busy', 'error'])(
    '%s: the mic error is an alert with the alert class',
    (status) => {
      render(<MicrophonePanel mic={fakeMic(status, 'boom')} />);
      expect(screen.getByRole('alert')).toHaveClass('alert');
    },
  );
});
