import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { MAX_RUN_END_GRACE_SEC } from './features/scoring/scoringController.ts';
import { sine } from './test/signals.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import satb from '../e2e/fixtures/satb-two-staves.musicxml?raw';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PLACEHOLDER = 'Your pitch shows here while the mic listens.';

function renderApp() {
  const stream = new FakeMediaStream();
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
  });
  vi.stubGlobal('isSecureContext', true);
  const frames = stubAnimationFrames();
  const ctx = new FakeAudioContext();
  render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
  return { ctx, frames };
}

async function turnMicOn(ctx: FakeAudioContext) {
  fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
  const pitch = await screen.findByRole('region', { name: 'Pitch' });
  await waitFor(() => expect(ctx.analysers).toHaveLength(1));
  return pitch;
}

async function pickPart(name: RegExp) {
  fireEvent.click(await screen.findByRole('radio', { name }, { timeout: 5000 }));
}

function openTwoParts() {
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([fixture], 'two-parts.musicxml')] },
  });
}

const lane = () => document.querySelector('.pitch-lane');
const statuses = () =>
  [...document.querySelectorAll('.pitch-lane__bar')].map((b) => b.getAttribute('data-status'));

describe('VC-022: pitch lane placement', () => {
  it('with a part and the mic off, the lane is inside the placeholder card, below its text', async () => {
    renderApp();
    openTwoParts();
    await pickPart(/^Tenor/);
    const card = screen.getByText(PLACEHOLDER).closest('.card')!;
    expect(card).toHaveClass('placeholder');
    expect(card.tagName).toBe('DIV');
    expect(card).toContainElement(lane() as HTMLElement);
    expect(
      screen.getByText(PLACEHOLDER).compareDocumentPosition(lane()!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Pitch' })).not.toBeInTheDocument();
  });

  it('with a part and the mic on, the lane is inside the Pitch region', async () => {
    const { ctx } = renderApp();
    openTwoParts();
    await pickPart(/^Tenor/);
    const pitch = await turnMicOn(ctx);
    expect(pitch).toContainElement(lane() as HTMLElement);
    expect(screen.queryByText(PLACEHOLDER)).not.toBeInTheDocument();
  });

  it('with the mic on and no part, there is no lane', async () => {
    const { ctx } = renderApp();
    await turnMicOn(ctx);
    expect(lane()).toBeNull();
  });

  it('changing the part clears the lane back to preview bars', async () => {
    const { ctx, frames } = renderApp();
    openTwoParts();
    await pickPart(/^Soprano/);
    expect(statuses().every((s) => s === 'upcoming')).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    for (let i = 0; i < 30; i++) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    // Played to its natural end (VC-034: a Stop would reset the lane), then the grace period.
    for (let i = 0; i < 1200 && screen.queryByRole('button', { name: 'Play' }) === null; i++) {
      ctx.advance(1 / 60);
      frames.runFrame();
      act(() => vi.advanceTimersByTime(1000 / 60));
    }
    act(() => vi.advanceTimersByTime(MAX_RUN_END_GRACE_SEC * 1000));
    vi.useRealTimers();
    // A finished run with no readings: its notes are unscored, no longer preview bars.
    expect(statuses()).toContain('unscored');
    await pickPart(/^Tenor/);
    expect(statuses().length).toBeGreaterThan(0);
    expect(statuses().every((s) => s === 'upcoming')).toBe(true);
    expect(document.querySelector('.pitch-lane__trace')).toBeNull();
    await act(async () => {});
  });
});

describe('VC-034: Stop resets the lane to the pre-run preview', () => {
  /** Mic on at 440 Hz, a score loaded (four-a4: 240 BPM, four A4 quarters, 1 s). */
  async function setup(text = fourA4, name = 'four-a4.musicxml', part?: RegExp) {
    const stream = new FakeMediaStream();
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
    });
    vi.stubGlobal('isSecureContext', true);
    const frames = stubAnimationFrames();
    const ctx = new FakeAudioContext();
    ctx.outputLatency = 0.02;
    const onRunResult = vi.fn();
    render(
      <App createAudioContext={() => ctx as unknown as AudioContext} onRunResult={onRunResult} />,
    );
    await turnMicOn(ctx);
    fireEvent.change(screen.getByLabelText('Open score'), {
      target: { files: [new File([text], name)] },
    });
    if (part) await pickPart(part);
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    /** Pitch frames at 60 fps for `seconds` of context time. */
    const playFor = (seconds: number) => {
      const until = ctx.currentTime + seconds;
      while (ctx.currentTime < until) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
    };
    return { ctx, frames, onRunResult, playFor };
  }

  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const playheadX = () => document.querySelector('.pitch-lane__playhead')!.getAttribute('x1');
  const expectPreview = (x: string | null) => {
    expect(statuses()).toEqual(['upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(document.querySelector('.pitch-lane__trace')).toBeNull();
    expect(document.querySelector('.pitch-lane__dot')).toBeNull();
    expect(document.querySelector('.pitch-lane__bar[data-live]')).toBeNull();
    expect(playheadX()).toBe(x);
  };

  it('Stop while playing: all bars upcoming, no trace or dot, playhead as before Play', async () => {
    const { playFor } = await setup();
    const before = playheadX();
    click('Play');
    playFor(0.6);
    expect(statuses()).toContain('hit');
    expect(document.querySelector('.pitch-lane__trace')).not.toBeNull();
    click('Stop');
    expectPreview(before);
    expect(screen.getByRole('region', { name: 'Scoring' })).toHaveTextContent('Run stopped');
  });

  it('Stop while paused resets the lane', async () => {
    const { playFor } = await setup();
    const before = playheadX();
    click('Play');
    playFor(0.6);
    click('Pause');
    expect(statuses()).toContain('hit');
    click('Stop');
    expectPreview(before);
  });

  it('Stop in a loop gap resets the lane and reports the finished pass once', async () => {
    const { playFor, frames, onRunResult } = await setup();
    const before = playheadX();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    click('Play');
    playFor(1.2);
    act(() => vi.advanceTimersByTime(1130)); // the end check fires ~1.12 s after Play
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    expect(statuses()).toContain('hit');
    click('Stop');
    expectPreview(before);
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ completed: true }),
    );
    act(() => vi.advanceTimersByTime(3000));
    frames.runFrame();
    expect(onRunResult).toHaveBeenCalledTimes(1);
    expectPreview(before);
  });

  it('a natural end with Loop off keeps the final statuses', async () => {
    const { playFor, onRunResult } = await setup();
    click('Play');
    playFor(1.2);
    act(() => vi.advanceTimersByTime(2000));
    expect(onRunResult).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(statuses()).toEqual(['hit', 'hit', 'hit', 'hit']);
    expect(document.querySelector('.pitch-lane__trace')).not.toBeNull();
  });

  it('lyrics: after a Stop mid-run, line 0 shows with no syllable sung or current', async () => {
    const { playFor } = await setup(satb, 'satb-two-staves.musicxml', /^Soprano:/);
    const current = () => document.querySelector('.lyrics [data-line="current"]')!;
    const lineZero = current().textContent;
    click('Play');
    playFor(1.9); // quarter 7.6 of 8: the last syllable
    expect(current().textContent).not.toBe(lineZero);
    click('Stop');
    expect(current().textContent).toBe(lineZero);
    const states = [...document.querySelectorAll('.lyrics__syllable')].map((n) =>
      n.getAttribute('data-state'),
    );
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((state) => state === 'upcoming')).toBe(true);
  });
});
