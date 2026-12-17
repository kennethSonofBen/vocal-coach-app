import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext, type FakeAudioNode, type FakeGain } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';
import satb from '../e2e/fixtures/satb-two-staves.musicxml?raw';

/**
 * Renders of the Scoring and Pitch panels only (VC-011 re-render test). An App-wide <Profiler>
 * would also count the pitch lane (VC-022), which re-renders once per frame by design.
 */
const panelRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('./features/scoring/ScoringPanel.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./features/scoring/ScoringPanel.tsx')>();
  return {
    ...original,
    ScoringPanel: (props: Parameters<typeof original.ScoringPanel>[0]) => {
      panelRenders.count++;
      return original.ScoringPanel(props);
    },
  };
});
vi.mock('./features/pitch/PitchPanel.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./features/pitch/PitchPanel.tsx')>();
  return {
    ...original,
    PitchPanel: (props: Parameters<typeof original.PitchPanel>[0]) => {
      panelRenders.count++;
      return original.PitchPanel(props);
    },
  };
});

/**
 * Turns the mic on and waits until pitch analysis runs. `findBy*` polls outside `act`, so the
 * Pitch region can be in the DOM before the effect that creates the analyser has run.
 */
async function turnMicOn(ctx: FakeAudioContext) {
  fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
  const pitch = await screen.findByRole('region', { name: 'Pitch' });
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  return pitch;
}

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
      // Unmount before unstubbing, so an effect that starts pitch analysis after the last
      // assertion still finds the fake AudioContext (it flaked on CI otherwise).
      cleanup();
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

    it('shows the Pitch section in the practice area only while the mic is on', async () => {
      stubMic();
      stubAnimationFrames();
      const ctx = new FakeAudioContext();
      render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
      expect(screen.queryByRole('region', { name: 'Pitch' })).not.toBeInTheDocument();
      const pitch = await turnMicOn(ctx);
      const micPanel = screen.getByRole('region', { name: 'Microphone' });
      expect(screen.getByRole('banner')).toContainElement(micPanel);
      expect(pitch.closest('.practice__main')).not.toBeNull();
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
      await turnMicOn(ctx);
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
      await turnMicOn(ctx);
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
      const pitch = await turnMicOn(ctx);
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
      render(
        <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
      );
      await turnMicOn(ctx);
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fourA4], 'four-a4.musicxml')] },
      });
      await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      return { ctx, frames, onRunResult, renderCount: () => panelRenders.count };
    };

    it('shows the Scoring section in the practice side column', async () => {
      await setup();
      const scoring = screen.getByRole('region', { name: 'Scoring' });
      const side = scoring.closest('.practice__side');
      expect(side).not.toBeNull();
      const progression = screen.getByRole('region', { name: 'Progression' });
      expect(side).toContainElement(progression);
      expect(
        scoring.compareDocumentPosition(progression) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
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
      await turnMicOn(ctx);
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
      const onRunResult = await runVoice(/^Choir \(lower\)/);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 4, scorable: 4, completed: true }),
      );
    });

    it('voice 1 (C5) selected: the same readings hit nothing', async () => {
      const onRunResult = await runVoice(/^Choir \(upper\)/);
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hits: 0, scorable: 4, completed: true }),
      );
    });
  });

  describe('VC-013: latency offset held in App', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('survives a ScoringPanel remount and is used for the next run', async () => {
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
      await turnMicOn(ctx);
      const load = () =>
        fireEvent.change(screen.getByLabelText('Open score'), {
          target: { files: [new File([fourA4], 'four-a4.musicxml')] },
        });
      /** Plays the run through; returns the time after Play when "On pitch" first shows. */
      const playThrough = () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fireEvent.click(screen.getByRole('button', { name: 'Play' }));
        const start = ctx.currentTime;
        let firstOn: number | undefined;
        while (ctx.currentTime < start + 1.2) {
          ctx.advance(1 / 60);
          frames.runFrame();
          if (firstOn === undefined && screen.queryByText('On pitch')) {
            firstOn = ctx.currentTime - start;
          }
        }
        act(() => vi.advanceTimersByTime(2000));
        vi.useRealTimers();
        return firstOn!;
      };
      load();
      await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      const before = playThrough();

      fireEvent.change(screen.getByLabelText('Latency adjustment (ms)'), {
        target: { value: '120' },
      });
      // A two-part score clears the selection (ScoringPanel unmounts) and selects nothing.
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([fixture], 'two-parts.musicxml')] },
      });
      await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 });
      expect(screen.queryByRole('region', { name: 'Scoring' })).not.toBeInTheDocument();
      load(); // selects again: a new ScoringPanel
      await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
      expect(screen.getByLabelText('Latency adjustment (ms)')).toHaveValue(120);
      const after = playThrough();
      // Readings are mapped 120 ms earlier, so the first judged frame comes 120 ms later.
      expect(after - before).toBeCloseTo(0.12, 1);
      expect(onRunResult).toHaveBeenCalledTimes(2);
    });
  });

  describe('VC-013: progressive accompaniment', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    const C5 = 523.2511;
    /** Track gain of an accompaniment oscillator: osc → envelope → track gain → master. */
    const trackGainOf = (node: FakeAudioNode) =>
      (node.connections[0] as FakeAudioNode).connections[0] as FakeGain;

    /** Mic on at 440 Hz; the two-voice fixture (240 BPM, 1 s) with voice 2 (A4) picked. */
    const setup = async () => {
      const stream = new FakeMediaStream();
      vi.stubGlobal('navigator', {
        ...navigator,
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
      });
      vi.stubGlobal('isSecureContext', true);
      const frames = stubAnimationFrames();
      const ctx = new FakeAudioContext();
      const onRunResult = vi.fn();
      const { unmount } = render(
        <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
      );
      await turnMicOn(ctx);
      fireEvent.change(screen.getByLabelText('Open score'), {
        target: { files: [new File([twoVoices], 'two-voices.musicxml')] },
      });
      fireEvent.click(
        await screen.findByRole('radio', { name: /^Choir \(lower\)/ }, { timeout: 5000 }),
      );
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      /** Plays to the natural end; `grace` false stops before the grace period is over. */
      const playThrough = (grace = true) => {
        fireEvent.click(screen.getByRole('button', { name: 'Play' }));
        const until = ctx.currentTime + 1.2;
        while (ctx.currentTime < until) {
          ctx.advance(1 / 60);
          frames.runFrame();
        }
        // The end check fires ~1.12 s after Play; the grace period (≥ 0.1 s) follows it.
        act(() => vi.advanceTimersByTime(grace ? 2000 : 1130));
      };
      return { ctx, frames, onRunResult, playThrough, unmount };
    };

    const checkbox = () => screen.getByRole('checkbox', { name: 'Progressive accompaniment' });
    const other = () => screen.getByRole('slider', { name: 'Choir (upper)' });
    const panel = () => screen.getByRole('region', { name: 'Progression' });

    it('starts at stage 1 with fixed, disabled sliders and advances on a passing run', async () => {
      const { ctx, onRunResult, playThrough } = await setup();
      expect(checkbox()).not.toBeChecked();
      expect(other()).toHaveValue('50');
      fireEvent.click(checkbox());
      expect(panel()).toHaveTextContent('Stage 1 of 5: accompaniment 0%');
      expect(screen.getByRole('slider', { name: 'My part' })).toHaveValue('100');
      expect(screen.getByRole('slider', { name: 'My part' })).toBeDisabled();
      expect(other()).toHaveValue('0');
      expect(other()).toBeDisabled();
      playThrough();
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ ratio: 1, completed: true }),
      );
      expect(panel()).toHaveTextContent('Stage 2 of 5: accompaniment 25%');
      expect(panel()).toHaveTextContent('Last run: 100% (need 80%)');
      expect(other()).toHaveValue('25');
      const count = ctx.noteOscillators().length;
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      const c5 = ctx
        .noteOscillators()
        .slice(count)
        .find((o) => Math.abs(o.frequency.value - C5) < 0.5)!;
      expect(trackGainOf(c5).gain.value).toBe(0.25);
    });

    it('failed, stopped and unscored runs leave the stage unchanged', async () => {
      const { ctx, frames, onRunResult, playThrough } = await setup();
      fireEvent.click(checkbox());
      ctx.analysers[0].signal = sine(466.16, ctx.sampleRate); // misses
      playThrough();
      expect(onRunResult.mock.calls.at(-1)?.[0]).toMatchObject({ ratio: 0, completed: true });
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      expect(panel()).toHaveTextContent('Last run: 0% (need 80%)');
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      ctx.advance(0.6);
      frames.runFrame();
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
      expect(onRunResult.mock.calls.at(-1)?.[0]).toMatchObject({ completed: false });
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
      playThrough();
      expect(onRunResult.mock.calls.at(-1)?.[0]).toMatchObject({ scorable: 0, completed: true });
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      expect(onRunResult).toHaveBeenCalledTimes(3);
    });

    it('toggling off keeps the stage values; on again resumes the stage; Start over resets', async () => {
      const { playThrough } = await setup();
      fireEvent.click(checkbox());
      playThrough();
      expect(other()).toHaveValue('25');
      fireEvent.click(checkbox());
      expect(other()).toBeEnabled();
      expect(other()).toHaveValue('25');
      expect(screen.queryByText(/^Stage /)).not.toBeInTheDocument();
      fireEvent.click(checkbox());
      expect(panel()).toHaveTextContent('Stage 2 of 5');
      fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      expect(other()).toHaveValue('0');
    });

    it('switching to the other split part flushes a pending run and resets the stage, keeping the mode', async () => {
      const { onRunResult, playThrough } = await setup();
      fireEvent.click(checkbox());
      playThrough(false); // ended; the result is still in its grace period
      expect(onRunResult).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('radio', { name: /^Choir \(upper\)/ }));
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ ratio: 1, completed: true }),
      );
      expect(checkbox()).toBeChecked();
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      expect(screen.getByRole('slider', { name: 'Choir (lower)' })).toHaveValue('0');
    });

    it('unmounting flushes a run in its grace period; no timer reports it later', async () => {
      const { onRunResult, playThrough, unmount } = await setup();
      fireEvent.click(checkbox());
      playThrough(false); // ended; the result is still in its grace period
      expect(onRunResult).not.toHaveBeenCalled();
      unmount();
      expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ ratio: 1, completed: true }),
      );
      act(() => vi.advanceTimersByTime(5000));
      expect(onRunResult).toHaveBeenCalledTimes(1);
    });
  });

  describe('VC-013 AC: part and score changes reset the stage (test-writer)', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /** Four A4 at 240 BPM in two parts, "Voice" (P1) and "Harmony" (P2), both A4. */
    const partP1 = fourA4.slice(fourA4.indexOf('<part id="P1">'), fourA4.indexOf('</part>') + 7);
    const twoPartsA4 = fourA4
      .replace(
        '</score-part>',
        '</score-part><score-part id="P2"><part-name>Harmony</part-name></score-part>',
      )
      .replace('</score-partwise>', `${partP1.replace('id="P1"', 'id="P2"')}</score-partwise>`);

    const setup = async () => {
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
      await turnMicOn(ctx);
      ctx.analysers[0].signal = sine(440, ctx.sampleRate);
      const load = async (part: RegExp) => {
        vi.useRealTimers();
        fireEvent.change(screen.getByLabelText('Open score'), {
          target: { files: [new File([twoPartsA4], 'two-parts-a4.musicxml')] },
        });
        fireEvent.click(await screen.findByRole('radio', { name: part }, { timeout: 5000 }));
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      };
      /** Plays to the natural end; `grace` false stops before the grace period is over. */
      const playThrough = (grace = true) => {
        fireEvent.click(screen.getByRole('button', { name: 'Play' }));
        const until = ctx.currentTime + 1.2;
        while (ctx.currentTime < until) {
          ctx.advance(1 / 60);
          frames.runFrame();
        }
        act(() => vi.advanceTimersByTime(grace ? 2000 : 1130));
      };
      return { onRunResult, load, playThrough };
    };

    const checkbox = () => screen.getByRole('checkbox', { name: 'Progressive accompaniment' });
    const panel = () => screen.getByRole('region', { name: 'Progression' });
    const slider = (name: string) => screen.getByRole('slider', { name });

    it('part change: flushes the pending run, resets to stage 1, keeps the mode; no late advance', async () => {
      const { onRunResult, load, playThrough } = await setup();
      await load(/^Voice/);
      fireEvent.click(checkbox());
      playThrough();
      expect(panel()).toHaveTextContent('Stage 2 of 5');
      expect(slider('Harmony')).toHaveValue('25');

      playThrough(false); // a passing run, still in its grace period
      expect(onRunResult).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('radio', { name: /^Harmony/ }));
      expect(onRunResult).toHaveBeenCalledTimes(2);
      expect(onRunResult.mock.calls[1][0]).toMatchObject({ ratio: 1, completed: true });
      expect(checkbox()).toBeChecked();
      expect(panel()).toHaveTextContent('Stage 1 of 5: accompaniment 0%');
      expect(slider('Voice')).toHaveValue('0');
      expect(slider('Voice')).toBeDisabled();

      act(() => vi.advanceTimersByTime(5000)); // nothing from the old selection arrives later
      expect(onRunResult).toHaveBeenCalledTimes(2);
      expect(panel()).toHaveTextContent('Stage 1 of 5');
    });

    it('score change: flushes the pending run, resets to stage 1 and keeps the mode', async () => {
      const { onRunResult, load, playThrough } = await setup();
      await load(/^Voice/);
      fireEvent.click(checkbox());
      playThrough();
      playThrough(false); // stage 2 → would reach 3, but is pending
      expect(panel()).toHaveTextContent('Stage 2 of 5');
      await load(/^Voice/);
      expect(onRunResult).toHaveBeenCalledTimes(2);
      expect(checkbox()).toBeChecked();
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      expect(slider('Harmony')).toHaveValue('0');
      act(() => vi.advanceTimersByTime(5000));
      expect(onRunResult).toHaveBeenCalledTimes(2);
      expect(panel()).toHaveTextContent('Stage 1 of 5');
    });

    it('the next run after a reset advances from stage 1 again', async () => {
      const { load, playThrough } = await setup();
      await load(/^Voice/);
      fireEvent.click(checkbox());
      playThrough();
      fireEvent.click(screen.getByRole('radio', { name: /^Harmony/ }));
      expect(panel()).toHaveTextContent('Stage 1 of 5');
      playThrough();
      expect(panel()).toHaveTextContent('Stage 2 of 5');
      expect(slider('Voice')).toHaveValue('25');
    });
  });

  it('VC-013: a score without other parts disables progressive mode', async () => {
    render(<App createAudioContext={() => new FakeAudioContext() as unknown as AudioContext} />);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([fourA4], 'four-a4.musicxml')] },
    });
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    expect(screen.getByRole('checkbox', { name: 'Progressive accompaniment' })).toBeDisabled();
    expect(
      screen.getByText('Progressive accompaniment needs a score with other parts.'),
    ).toBeInTheDocument();
  });
});

describe('VC-019: split parts in the App', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Mic on at 440 Hz with the fake mic and audio context; `xml` loaded as `name`. */
  const setup = async (xml: string, name: string) => {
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
    await turnMicOn(ctx);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([xml], name)] },
    });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    /** Plays for `seconds` of audio time, then lets `graceMs` of timers run. */
    const playFor = (seconds: number, graceMs: number) => {
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      const until = ctx.currentTime + seconds;
      while (ctx.currentTime < until) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
      act(() => vi.advanceTimersByTime(graceMs));
    };
    return { ctx, onRunResult, playFor };
  };

  it('SATB fixture: with "Alto" picked, a 440 Hz mic hits every Alto note', async () => {
    const { onRunResult, playFor } = await setup(satb, 'satb-two-staves.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Alto:/ }, { timeout: 5000 }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // 2 bars of 4/4 at 240 BPM: 2 s.
    playFor(2.2, 3500); // the end check fires ~2.1 s after Play, then the grace period
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ hits: 7, scorable: 7, completed: true }),
    );
  });

  it('SATB fixture: with "Alto" picked, the mix has one slider each for Soprano, Tenor, Bass', async () => {
    await setup(satb, 'satb-two-staves.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Alto:/ }, { timeout: 5000 }));
    const mix = screen.getByRole('group', { name: 'Mix' });
    const sliders = within(mix).getAllByRole('slider');
    expect(sliders.map((s) => s.closest('label')?.textContent?.trim())).toEqual([
      'My part',
      'Soprano',
      'Tenor',
      'Bass',
    ]);
  });

  it('VC-017 regression: changing the voice of a single non-splitting part in the grace period flushes the run and resets the stage', async () => {
    // The two-voice "Choir" with voice 2 on staff 2 (piano style), so the part stays whole and
    // the VC-017 voice picker is the way to choose a voice.
    const twoStaves = twoVoices.replaceAll('<voice>2</voice>', '<voice>2</voice><staff>2</staff>');
    const { onRunResult, playFor } = await setup(twoStaves, 'two-staves.musicxml');
    // One part: auto-selected, with the Voices picker.
    const voices = await screen.findByRole('group', { name: 'Voices' }, { timeout: 5000 });
    expect(screen.getAllByRole('radio', { name: /^Choir/ })).toHaveLength(1);
    fireEvent.click(within(voices).getByRole('radio', { name: /^Voice 2 \(lower\)/ }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const checkbox = screen.getByRole('checkbox', { name: 'Progressive accompaniment' });
    fireEvent.click(checkbox);
    const panel = () => screen.getByRole('region', { name: 'Progression' });
    expect(panel()).toHaveTextContent('Stage 1 of 5');
    // The run ends ~1.12 s after Play; stop timers before the grace period is over.
    playFor(1.2, 1130);
    expect(onRunResult).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /^Voice 1 \(upper\)/ }));
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ratio: 1, completed: true }),
    );
    expect(checkbox).toBeChecked();
    expect(panel()).toHaveTextContent('Stage 1 of 5');
    expect(screen.getByRole('slider', { name: 'Choir, voice 2' })).toHaveValue('0');
    // No timer reports it a second time.
    act(() => vi.advanceTimersByTime(5000));
    expect(onRunResult).toHaveBeenCalledTimes(1);
  });
});
