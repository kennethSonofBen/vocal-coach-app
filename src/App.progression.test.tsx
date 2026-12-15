// VC-013: a run ends only advance the stage while progressive mode is on and available.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { applyRun } from './features/progression/progression.ts';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';

vi.mock('./features/progression/progression.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/progression/progression.ts')>();
  return { ...actual, applyRun: vi.fn(actual.applyRun) };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(applyRun).mockClear();
});

async function setup() {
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
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  ctx.analysers[0].signal = sine(440, ctx.sampleRate);
  const load = async (xml: string, name: string) => {
    vi.useRealTimers();
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([xml], name)] },
    });
    // VC-019: two-voice scores split into parts and are no longer auto-selected, so wait for
    // the part list rather than the Play button.
    await screen.findByRole('group', { name: 'Parts' }, { timeout: 5000 });
  };
  /** Plays a passing run (all A4) to its natural end, grace period included. */
  const playThrough = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const until = ctx.currentTime + 1.2;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    act(() => vi.advanceTimersByTime(2000));
  };
  /** Advances the audio clock by `sec`, one frame at a time (readings are taken each frame). */
  const runFrames = (sec: number) => {
    const until = ctx.currentTime + sec;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
  };
  return { onRunResult, load, playThrough, runFrames };
}

const checkbox = () => screen.getByRole('checkbox', { name: 'Progressive accompaniment' });

describe('VC-013: stage advance needs progressive mode on and available', () => {
  it('a passing run on a selection without other parts does not advance the stage', async () => {
    const { onRunResult, load, playThrough } = await setup();
    await load(twoVoices, 'two-voices.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: /^Choir \(lower\)/ }, { timeout: 5000 }),
    );
    fireEvent.click(checkbox()); // mode on
    await load(fourA4, 'four-a4.musicxml'); // one part: mode kept, but not available
    await waitFor(() => expect(checkbox()).toBeDisabled(), { timeout: 5000 });
    playThrough();
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ratio: 1, completed: true }),
    );
    expect(applyRun).not.toHaveBeenCalled();
  });

  it('the same run with the mode available does advance (control)', async () => {
    const { onRunResult, load, playThrough } = await setup();
    await load(twoVoices, 'two-voices.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: /^Choir \(lower\)/ }, { timeout: 5000 }),
    );
    fireEvent.click(checkbox());
    playThrough();
    expect(onRunResult).toHaveBeenCalledOnce();
    expect(applyRun).toHaveBeenCalledOnce();
    expect(screen.getByRole('region', { name: 'Progression' })).toHaveTextContent('Stage 2 of 5');
  });
});

/** Two voices at 240 BPM (1 s per bar): voice 1 C5 and voice 2 A4 quarters, bars 1 and 2. */
const twoBars = (() => {
  const notes = (step: string, octave: number, voice: number) =>
    Array.from(
      { length: 4 },
      () =>
        `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type></note>`,
    ).join('');
  const bar = `${notes('C', 5, 1)}<backup><duration>4</duration></backup>${notes('A', 4, 2)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Choir</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>240</per-minute></metronome></direction-type><sound tempo="240"/></direction>
      ${bar}
    </measure>
    <measure number="2">${bar}</measure>
  </part>
</score-partwise>`;
})();

describe('VC-014: looping a bar range in progressive mode', () => {
  it('two passes of a one-bar loop give two completed runs and advance two stages', async () => {
    const { onRunResult, load, runFrames } = await setup();
    await load(twoBars, 'two-bars.musicxml');
    fireEvent.click(
      await screen.findByRole('radio', { name: /^Choir \(lower\)/ }, { timeout: 5000 }),
    );
    fireEvent.click(checkbox());
    fireEvent.change(screen.getByLabelText('From bar'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('To bar'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    const progression = screen.getByRole('region', { name: 'Progression' });
    expect(progression).toHaveTextContent('Stage 1 of 5');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));

    runFrames(1.2); // pass 1: lead-in + one bar
    act(() => vi.advanceTimersByTime(1200)); // natural end; the gap timer starts
    act(() => vi.advanceTimersByTime(1000)); // gap over: pass 2 starts
    expect(screen.getByText('Loop 2')).toBeInTheDocument();
    runFrames(1.2);
    act(() => vi.advanceTimersByTime(1200)); // pass 2 ends
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' })); // stop in the gap
    act(() => vi.advanceTimersByTime(2000)); // grace period

    expect(onRunResult).toHaveBeenCalledTimes(2);
    for (const [result] of onRunResult.mock.calls) {
      expect(result).toMatchObject({ completed: true, ratio: 1 });
      expect(result.judgements).toHaveLength(4); // only the looped bar's notes
    }
    expect(progression).toHaveTextContent('Stage 3 of 5');
  });
});
