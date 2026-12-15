import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';

describe('App', () => {
  it('renders the "Vocal Coach" heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Vocal Coach' })).toBeInTheDocument();
  });

  it('renders the microphone panel above the score picker', () => {
    render(<App />);
    const panel = screen.getByRole('region', { name: 'Microphone' });
    const picker = screen.getByLabelText('Open score');
    expect(panel.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows playback controls after picking a part, with the mic off', async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([fixture], 'two-parts.musicxml')] },
    });
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
    expect(screen.getByRole('region', { name: 'Microphone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  describe('with a (fake) browser microphone', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    const stubMic = () => {
      const stream = new FakeMediaStream();
      const getUserMedia = vi.fn().mockResolvedValue(stream.asMediaStream());
      vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } });
      vi.stubGlobal('isSecureContext', true);
      return { stream, getUserMedia };
    };

    const pickTenor = async () => {
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fixture], 'two-parts.musicxml')] },
      });
      fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
    };

    it('does not ask for the mic on page load', () => {
      const { getUserMedia } = stubMic();
      render(<App />);
      expect(getUserMedia).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Turn on microphone' })).toBeInTheDocument();
    });

    it('the mic can be turned on before picking a score and stays on after', async () => {
      const { stream, getUserMedia } = stubMic();
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      expect(await screen.findByText('Microphone on')).toBeInTheDocument();
      await pickTenor();
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
      expect(screen.getByText('Microphone on')).toBeInTheDocument();
      expect(stream.tracks[0].readyState).toBe('live');
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });

    it('the mic can be turned on after picking a score', async () => {
      stubMic();
      render(<App />);
      await pickTenor();
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      expect(await screen.findByText('Microphone on')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    });

    it('unmounting the app stops the mic', async () => {
      const { stream } = stubMic();
      const { unmount } = render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      await screen.findByText('Microphone on');
      unmount();
      expect(stream.tracks[0].readyState).toBe('ended');
    });
  });
});
