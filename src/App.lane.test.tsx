import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';

afterEach(() => vi.unstubAllGlobals());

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
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    for (let i = 0; i < 30; i++) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    // A stopped run with no readings: its notes are unscored, no longer preview bars.
    expect(statuses()).toContain('unscored');
    await pickPart(/^Tenor/);
    expect(statuses().length).toBeGreaterThan(0);
    expect(statuses().every((s) => s === 'upcoming')).toBe(true);
    expect(document.querySelector('.pitch-lane__trace')).toBeNull();
    await act(async () => {});
  });
});
