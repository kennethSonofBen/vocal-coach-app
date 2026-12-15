import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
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
      // Turning the mic on starts pitch analysis, which needs Web Audio (absent in jsdom).
      vi.stubGlobal('AudioContext', FakeAudioContext);
      stubAnimationFrames();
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

  describe('VC-010 AC13/AC19: pitch panel and shared AudioContext', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const stubMic = () => {
      const stream = new FakeMediaStream();
      const getUserMedia = vi.fn().mockResolvedValue(stream.asMediaStream());
      vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } });
      vi.stubGlobal('isSecureContext', true);
    };

    it('shows the Pitch section below the mic panel only while the mic is on', async () => {
      stubMic();
      stubAnimationFrames();
      const ctx = new FakeAudioContext();
      render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
      expect(screen.queryByRole('region', { name: 'Pitch' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      const pitch = await screen.findByRole('region', { name: 'Pitch' });
      const micPanel = screen.getByRole('region', { name: 'Microphone' });
      expect(micPanel.nextElementSibling).toBe(pitch);
      expect(pitch).toHaveTextContent('No pitch detected');
      fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
      expect(screen.queryByRole('region', { name: 'Pitch' })).not.toBeInTheDocument();
    });

    it('playback and the mic share one AudioContext, closed on unmount', async () => {
      stubMic();
      stubAnimationFrames();
      const ctx = new FakeAudioContext();
      const create = vi.fn(() => ctx as unknown as AudioContext);
      const { unmount } = render(<App createAudioContext={create} />);
      expect(create).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fixture], 'two-parts.musicxml')] },
      });
      fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      await screen.findByRole('region', { name: 'Pitch' });
      expect(create).toHaveBeenCalledTimes(1);
      expect(ctx.analysers).toHaveLength(1);
      expect(ctx.oscillators.length).toBeGreaterThan(0);
      unmount();
      expect(ctx.closed).toBe(true);
    });

    it('mic first, then Play: still one context, used by both', async () => {
      stubMic();
      const frames = stubAnimationFrames();
      const ctx = new FakeAudioContext();
      const create = vi.fn(() => ctx as unknown as AudioContext);
      render(<App createAudioContext={create} />);
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      await screen.findByRole('region', { name: 'Pitch' });
      expect(create).toHaveBeenCalledTimes(1);
      expect(ctx.mediaStreamSources).toHaveLength(1);
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fixture], 'two-parts.musicxml')] },
      });
      fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      expect(create).toHaveBeenCalledTimes(1);
      expect(ctx.oscillators.length).toBeGreaterThan(0);
      frames.runFrame();
    });

    it('shows the live pitch from the shared context and closes nothing when the mic goes off', async () => {
      stubMic();
      const frames = stubAnimationFrames();
      const ctx = new FakeAudioContext();
      render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      const pitch = await screen.findByRole('region', { name: 'Pitch' });
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      frames.runFrame();
      expect(pitch).toHaveTextContent('A4 0 cents');
      expect(pitch).toHaveTextContent('440.0 Hz');
      fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
      expect(ctx.analysers[0].disconnected).toBe(true);
      expect(frames.pending()).toBe(0);
      expect(ctx.closed).toBe(false);
    });

    it('closes nothing on unmount if no context was ever created', () => {
      const create = vi.fn(() => new FakeAudioContext() as unknown as AudioContext);
      const { unmount } = render(<App createAudioContext={create} />);
      unmount();
      expect(create).not.toHaveBeenCalled();
    });
  });
});
