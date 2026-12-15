import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MicrophoneResult } from '../../audio/microphone.ts';
import { FakeMediaStream } from '../../test/fakeMediaStream.ts';
import { MicrophonePanel } from './MicrophonePanel.tsx';
import { useMicrophone, type MicrophoneState, type MicrophoneStatus } from './useMicrophone.ts';

const HEADPHONES =
  'Wear headphones: the app plays your part while you sing, and speakers would leak into the microphone.';

const fakeMic = (status: MicrophoneStatus, errorMessage?: string): MicrophoneState => ({
  status,
  stream: undefined,
  errorMessage,
  enable: vi.fn(),
  disable: vi.fn(),
});

describe('MicrophonePanel', () => {
  it('idle: headphones notice and "Turn on microphone"', () => {
    const mic = fakeMic('idle');
    render(<MicrophonePanel mic={mic} />);
    expect(screen.getByText(HEADPHONES)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    expect(mic.enable).toHaveBeenCalledTimes(1);
  });

  it('requesting: disabled "Waiting for permission…"', () => {
    render(<MicrophonePanel mic={fakeMic('requesting')} />);
    expect(screen.getByRole('button', { name: 'Waiting for permission…' })).toBeDisabled();
  });

  it('on: "Microphone on", notice and "Turn off microphone"', () => {
    const mic = fakeMic('on');
    render(<MicrophonePanel mic={mic} />);
    expect(screen.getByText('Microphone on')).toBeInTheDocument();
    expect(screen.getByText(HEADPHONES)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
    expect(mic.disable).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'denied',
      "Microphone access was blocked. Allow it in your browser's site settings, then try again.",
    ],
    ['no-device', 'No microphone found. Connect one and try again.'],
    ['busy', 'The microphone is in use by another app. Close it and try again.'],
    ['error', 'Could not turn on the microphone: boom'],
  ] as const)('%s: alert and "Try again"', (status, text) => {
    const mic = fakeMic(status, 'boom');
    render(<MicrophonePanel mic={mic} />);
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Turn on microphone' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mic.enable).toHaveBeenCalledTimes(1);
  });

  it('ended: alert and "Turn on microphone"', () => {
    render(<MicrophonePanel mic={fakeMic('ended')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone was disconnected.');
    expect(screen.getByRole('button', { name: 'Turn on microphone' })).toBeInTheDocument();
  });

  it('unsupported: alert and no button', () => {
    render(<MicrophonePanel mic={fakeMic('unsupported')} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      "This browser can't use the microphone here. Use a recent Chrome, Edge, Firefox or Safari over https.",
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

/** The panel driven by the real hook with an injected request (no fake hook value). */
function ConnectedPanel({ request }: { request: () => Promise<MicrophoneResult> }) {
  const mic = useMicrophone({
    request,
    env: { mediaDevices: { getUserMedia: vi.fn() }, isSecureContext: true },
  });
  return <MicrophonePanel mic={mic} />;
}

describe('MicrophonePanel with useMicrophone', () => {
  it('before enabling: notice, "Turn on microphone", no alert', () => {
    render(<ConnectedPanel request={vi.fn()} />);
    expect(screen.getByText(HEADPHONES)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on microphone' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('while requesting: only a disabled "Waiting for permission…" button', () => {
    render(<ConnectedPanel request={() => new Promise(() => {})} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    expect(screen.getByRole('button', { name: 'Waiting for permission…' })).toBeDisabled();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('allowed, then "Turn off microphone" stops the tracks and returns to the idle view', async () => {
    const stream = new FakeMediaStream();
    render(
      <ConnectedPanel
        request={() => Promise.resolve({ status: 'on', stream: stream.asMediaStream() })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    expect(await screen.findByText('Microphone on')).toBeInTheDocument();
    expect(screen.getByText(HEADPHONES)).toBeInTheDocument();
    expect(stream.tracks[0].readyState).toBe('live');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
    expect(stream.tracks[0].readyState).toBe('ended');
    expect(screen.getByRole('button', { name: 'Turn on microphone' })).toBeInTheDocument();
    expect(screen.queryByText('Microphone on')).not.toBeInTheDocument();
    expect(screen.getByText(HEADPHONES)).toBeInTheDocument();
  });

  it('denied, then "Try again" asks again and can succeed', async () => {
    const stream = new FakeMediaStream();
    const request = vi
      .fn<() => Promise<MicrophoneResult>>()
      .mockResolvedValueOnce({ status: 'denied' })
      .mockResolvedValueOnce({ status: 'on', stream: stream.asMediaStream() });
    render(<ConnectedPanel request={request} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Microphone access was blocked. Allow it in your browser's site settings, then try again.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Microphone on')).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a disconnected track shows the ended alert and "Turn on microphone"', async () => {
    const stream = new FakeMediaStream();
    render(
      <ConnectedPanel
        request={() => Promise.resolve({ status: 'on', stream: stream.asMediaStream() })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    await screen.findByText('Microphone on');
    // Let the effect that listens for 'ended' attach before the track ends.
    await act(async () => {});
    act(() => stream.tracks[0].end());
    expect(await screen.findByRole('alert')).toHaveTextContent('The microphone was disconnected.');
    expect(screen.getByRole('button', { name: 'Turn on microphone' })).toBeInTheDocument();
  });
});

describe('VC-025: reserved message and controls rows', () => {
  it.each<MicrophoneStatus>(['idle', 'requesting', 'on'])(
    '%s: the message row holds the notice, the controls row the pill and buttons',
    (status) => {
      render(<MicrophonePanel mic={fakeMic(status)} />);
      const row = document.querySelector('.mic__message')!;
      expect(row).toContainElement(screen.getByText(HEADPHONES));
      expect(screen.getByText(HEADPHONES)).not.toHaveAttribute('aria-hidden');
      for (const button of screen.getAllByRole('button')) {
        expect(button.parentElement).toHaveClass('mic__controls');
      }
    },
  );

  it.each<MicrophoneStatus>(['denied', 'no-device', 'busy', 'error', 'ended', 'unsupported'])(
    '%s: the alert is in the message row and the covered notice is aria-hidden',
    (status) => {
      render(<MicrophonePanel mic={fakeMic(status, 'boom')} />);
      const row = document.querySelector('.mic__message')!;
      expect(row).toContainElement(screen.getByRole('alert'));
      expect(screen.getByText(HEADPHONES)).toHaveAttribute('aria-hidden', 'true');
      expect(document.querySelector('.mic__controls')).not.toBeNull();
    },
  );
});
