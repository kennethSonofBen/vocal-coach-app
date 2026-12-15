import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';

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

const open = (text: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([text], name)] },
  });

const pickPart = async (name: RegExp) =>
  fireEvent.click(await screen.findByRole('radio', { name }, { timeout: 5000 }));

const lyrics = () => document.querySelector<HTMLElement>('.lyrics');
const currentLine = () => lyrics()?.querySelector('[data-line="current"]')?.textContent;

describe('VC-027: lyrics placement', () => {
  it('two-parts Soprano, mic off: "Hallelu ja" inside the placeholder card, under the lane', async () => {
    renderApp();
    open(fixture, 'two-parts.musicxml');
    await pickPart(/^Soprano/);
    const card = screen.getByText(PLACEHOLDER).closest('.card')!;
    expect(card.tagName).toBe('DIV');
    expect(card).toContainElement(lyrics());
    expect(currentLine()).toBe('Hallelu ja');
    const block = card.querySelector('.pitch-lane-block')!;
    expect([...block.children].map((c) => c.className)).toEqual([
      'pitch-lane',
      'lyrics',
      'pitch-lane__legend',
    ]);
  });

  it('two-parts Soprano, mic on: the lyrics are inside the Pitch region', async () => {
    const { ctx } = renderApp();
    open(fixture, 'two-parts.musicxml');
    await pickPart(/^Soprano/);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    const pitch = await screen.findByRole('region', { name: 'Pitch' });
    await waitFor(() => expect(ctx.analysers).toHaveLength(1));
    expect(pitch).toContainElement(lyrics());
    expect(within(pitch).getByText('Hal')).toHaveAttribute('data-state', 'upcoming');
    expect(currentLine()).toBe('Hallelu ja');
  });

  it('selecting Tenor (no lyrics) removes the lyrics', async () => {
    renderApp();
    open(fixture, 'two-parts.musicxml');
    await pickPart(/^Soprano/);
    expect(lyrics()).not.toBeNull();
    await pickPart(/^Tenor/);
    expect(document.querySelector('.pitch-lane')).not.toBeNull();
    expect(lyrics()).toBeNull();
  });

  it('four-a4 has no lyrics block and requests no frame before a run', async () => {
    const { frames } = renderApp();
    open(fourA4, 'four-a4.musicxml');
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    expect(document.querySelector('.pitch-lane')).not.toBeNull();
    expect(lyrics()).toBeNull();
    expect(frames.pending()).toBe(0);
  });
});
