import { act, fireEvent, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';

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

  describe('VC-011: scoring', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /** Mic on (440 Hz) and the four-A4 fixture (240 BPM, 1 s) loaded; it auto-selects. */
    const setup = async (onRunResult = vi.fn()) => {
      const stream = new FakeMediaStream();
      vi.stubGlobal('navigator', {
        ...navigator,
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
      });
      vi.stubGlobal('isSecureContext', true);
      const frames = stubAnimationFrames();
      const ctx = new FakeAudioContext();
      ctx.outputLatency = 0.02;
      let renders = 0;
      render(
        <Profiler id="app" onRender={() => renders++}>
          <App
            createAudioContext={() => ctx as unknown as AudioContext}
            onRunResult={onRunResult}
          />
        </Profiler>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      await screen.findByRole('region', { name: 'Pitch' });
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fourA4], 'four-a4.musicxml')] },
      });
      await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      return { ctx, frames, onRunResult, renderCount: () => renders };
    };

    it('shows the Scoring section below the playback controls', async () => {
      await setup();
      const scoring = screen.getByRole('region', { name: 'Scoring' });
      expect(screen.getByRole('region', { name: 'Playback' }).nextElementSibling).toBe(scoring);
      expect(scoring).toHaveTextContent('Play with the microphone on to be scored.');
    });

    it('a sung run to the end reports a completed result through onRunResult', async () => {
      const { ctx, frames, onRunResult } = await setup();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      while (ctx.currentTime < 1.2) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
      act(() => vi.advanceTimersByTime(2000));
      expect(onRunResult).toHaveBeenCalledTimes(1);
      expect(onRunResult.mock.calls[0][0]).toMatchObject({
        hits: 4,
        scorable: 4,
        ratio: 1,
        completed: true,
      });
      expect(screen.getByText('Run complete: 4 of 4 notes hit (100%)')).toBeInTheDocument();
    });

    it('does not re-render on identical pitch frames', async () => {
      const { ctx, frames, renderCount } = await setup();
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      ctx.advance(0.25); // first note's judged window, after latency
      frames.runFrame();
      frames.runFrame();
      expect(screen.getByText('On pitch')).toBeInTheDocument();
      const before = renderCount();
      for (let i = 0; i < 5; i++) {
        ctx.advance(0.01);
        frames.runFrame();
      }
      expect(renderCount()).toBe(before);
    });

    /** Runs pitch frames at 60 fps until context time `until`, then lets timers fire onEnded. */
    const playThrough = (
      ctx: FakeAudioContext,
      frames: ReturnType<typeof stubAnimationFrames>,
      until = 1.2,
    ) => {
      while (ctx.currentTime < until) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
      act(() => vi.advanceTimersByTime(2000));
    };

    it('AC e2e-equivalent: an A#4 mic (+100 cents) misses all four A4 notes', async () => {
      const { ctx, frames, onRunResult } = await setup();
      ctx.analysers[0].signal = sine(466.16, ctx.sampleRate);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      playThrough(ctx, frames);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 0, scorable: 4, ratio: 0, completed: true }),
      );
      expect(screen.getByText('Run complete: 0 of 4 notes hit (0%)')).toBeInTheDocument();
    });

    it('AC App wiring: null readings (silence) are timed with audio.peek().currentTime and score as misses', async () => {
      const { ctx, frames, onRunResult } = await setup();
      ctx.analysers[0].signal = new Float32Array(4096); // silence → null readings
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      playThrough(ctx, frames);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 0, scorable: 4, completed: true }),
      );
    });

    it('AC App wiring: Stop mid-run reports a stopped run through onRunResult', async () => {
      const { ctx, frames, onRunResult } = await setup();
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      while (ctx.currentTime < 0.6) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
      expect(screen.getByRole('region', { name: 'Scoring' })).toHaveTextContent(/Hits: \d of \d/);
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
      expect(onRunResult).toHaveBeenCalledTimes(1);
      const result = onRunResult.mock.calls[0][0];
      expect(result.completed).toBe(false);
      expect(result.scorable).toBeGreaterThan(0);
      expect(result.scorable).toBeLessThan(4);
      expect(result.hits).toBe(result.scorable);
      expect(
        screen.getByText(`Run stopped: ${result.hits} of ${result.scorable} notes hit (100%)`),
      ).toBeInTheDocument();
    });

    it('AC latency input: the adjustment feeds userOffsetMs (500 ms shifts late notes out of the run)', async () => {
      const { ctx, frames, onRunResult } = await setup();
      fireEvent.change(screen.getByLabelText('Latency adjustment (ms)'), {
        target: { value: '500' },
      });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      playThrough(ctx, frames);
      const result = onRunResult.mock.calls[0][0];
      expect(result.completed).toBe(true);
      expect(result.scorable).toBeLessThan(4);
    });

    it('AC latency input: after loading a score again, the shown adjustment is the one used', async () => {
      const { ctx, frames, onRunResult } = await setup();
      const input = () => screen.getByLabelText('Latency adjustment (ms)');
      fireEvent.change(input(), { target: { value: '500' } });
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fourA4], 'four-a4.musicxml')] },
      });
      // let the reload finish (onClear + automatic selection)
      await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
      const shown = (input() as HTMLInputElement).value;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      playThrough(ctx, frames, ctx.currentTime + 1.2);
      const result = onRunResult.mock.calls.at(-1)?.[0];
      // 0 ms → all four notes scorable; 500 ms → the late notes fall outside the run
      expect({ shown, allScorable: result.scorable === 4 }).toEqual({
        shown,
        allScorable: shown === '0',
      });
    });

    it('AC App wiring: the Scoring section is absent until a part is selected', () => {
      render(<App createAudioContext={() => new FakeAudioContext() as unknown as AudioContext} />);
      expect(screen.queryByRole('region', { name: 'Scoring' })).not.toBeInTheDocument();
    });
  });

  describe('VC-017: scoring a chosen voice', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /** Mic on at 440 Hz, the two-voice fixture loaded (240 BPM), a voice picked, played through. */
    const runVoice = async (voiceName: RegExp) => {
      const stream = new FakeMediaStream();
      vi.stubGlobal('navigator', {
        ...navigator,
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
      });
      vi.stubGlobal('isSecureContext', true);
      const frames = stubAnimationFrames();
      const ctx = new FakeAudioContext();
      const onRunResult = vi.fn();
      render(
        <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
      await screen.findByRole('region', { name: 'Pitch' });
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([twoVoices], 'two-voices.musicxml')] },
      });
      fireEvent.click(await screen.findByRole('radio', { name: voiceName }, { timeout: 5000 }));
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      while (ctx.currentTime < 1.2) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
      act(() => vi.advanceTimersByTime(2000));
      return onRunResult;
    };

    it('voice 2 (A4) selected: a 440 Hz mic hits every note', async () => {
      const onRunResult = await runVoice(/^Voice 2 \(lower\)/);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 4, scorable: 4, completed: true }),
      );
    });

    it('voice 1 (C5) selected: the same readings hit nothing', async () => {
      const onRunResult = await runVoice(/^Voice 1 \(upper\)/);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 0, scorable: 4, completed: true }),
      );
    });
  });
});
