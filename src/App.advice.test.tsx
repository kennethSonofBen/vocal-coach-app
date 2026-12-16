// VC-029: the Advice card in the App.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import { sine } from './test/signals.ts';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';

const IDLE = 'Advice on your singing appears here after a run.';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const openFourA4 = () =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([fourA4], 'four-a4.musicxml')] },
  });

const adviceCard = () => document.querySelector('.advice-card')!;

describe('VC-029: Advice card in the App', () => {
  it('sits in .practice__main after the placeholder once a part is selected', async () => {
    render(<App createAudioContext={() => new FakeAudioContext() as unknown as AudioContext} />);
    expect(document.querySelector('.advice-card')).toBeNull();
    openFourA4();
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    const main = document.querySelector('.practice__main')!;
    const placeholder = main.querySelector('.placeholder')!;
    expect(main).toContainElement(adviceCard() as HTMLElement);
    expect(
      placeholder.compareDocumentPosition(adviceCard()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(adviceCard()).toHaveTextContent(IDLE);
  });

  it('shows "clean" after a 440 Hz run; a new selection brings back the idle text', async () => {
    const stream = new FakeMediaStream();
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
    });
    vi.stubGlobal('isSecureContext', true);
    const frames = stubAnimationFrames();
    const ctx = new FakeAudioContext();
    render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    await screen.findByRole('region', { name: 'Pitch' });
    await waitFor(() => expect(ctx.analysers).toHaveLength(1));
    ctx.analysers[0].signal = sine(440, ctx.sampleRate);
    openFourA4();
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    const until = ctx.currentTime + 1.2;
    while (ctx.currentTime < until) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();

    expect(adviceCard().querySelector('[data-advice="clean"]')).toHaveTextContent(
      'Every note hit and nothing stood out.',
    );
    expect(screen.queryByText(IDLE)).toBeNull();

    // Loading the score again clears the selection and picks its only part anew.
    openFourA4();
    await waitFor(() => expect(screen.getByText(IDLE)).toBeInTheDocument());
    expect(adviceCard().querySelector('[data-advice]')).toBeNull();
  });
});
