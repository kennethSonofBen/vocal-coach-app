import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import twoVoices from '../e2e/fixtures/two-voices.musicxml?raw';

const PLACEHOLDER = 'Your pitch shows here while the mic listens.';

const open = (content: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([content], name)] },
  });

describe('VC-021: App layout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the banner holds the heading, the logo mark and the Microphone region', () => {
    render(<App />);
    const banner = screen.getByRole('banner');
    expect(banner).toHaveClass('app-header');
    expect(within(banner).getByRole('heading', { level: 1, name: 'Vocal Coach' })).toBeVisible();
    expect(banner.querySelector('.brand__mark')).toHaveAttribute('aria-hidden', 'true');
    expect(within(banner).getByRole('region', { name: 'Microphone' })).toBeInTheDocument();
    expect(
      within(banner).getByText(
        'Wear headphones: the app plays your part while you sing, and speakers would leak into the microphone.',
      ),
    ).toBeVisible();
  });

  it('no practice area, title or chip before a part is selected', () => {
    render(<App />);
    expect(document.querySelector('.practice')).toBeNull();
    expect(document.querySelector('.app-header__title')).toBeNull();
    expect(document.querySelector('.chip')).toBeNull();
  });

  it('after a part is selected: title (not a heading), chip and the practice slots', async () => {
    render(<App />);
    open(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
    const banner = screen.getByRole('banner');
    expect(banner.querySelector('.app-header__title')).toHaveTextContent('Two Parts');
    expect(banner.querySelector('.chip')).toHaveTextContent(/^Tenor$/);
    expect(screen.getAllByRole('heading', { name: 'Two Parts' })).toHaveLength(1);

    const main = document.querySelector('.practice__main')!;
    const side = document.querySelector('.practice__side')!;
    expect(main).toHaveTextContent(PLACEHOLDER);
    expect(within(main as HTMLElement).queryByRole('region')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Pitch' })).not.toBeInTheDocument();
    const regions = within(side as HTMLElement)
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'));
    expect(regions).toEqual(['Scoring', 'Progression']);
    const transport = screen.getByRole('region', { name: 'Playback' });
    expect(transport).toHaveClass('transport');
    expect(transport.parentElement).toHaveClass('practice');
  });

  it('the chip adds ", voice N" when a voice is picked', async () => {
    render(<App />);
    const twoStaves = twoVoices.replaceAll('<voice>2</voice>', '<voice>2</voice><staff>2</staff>');
    open(twoStaves, 'two-staves.musicxml');
    const voices = await screen.findByRole('group', { name: 'Voices' }, { timeout: 5000 });
    expect(document.querySelector('.chip')).toHaveTextContent(/^Choir$/);
    fireEvent.click(within(voices).getByRole('radio', { name: /^Voice 2/ }));
    expect(document.querySelector('.chip')).toHaveTextContent(/^Choir, voice 2$/);
  });

  it('with the mic on and no part: the Pitch region fills the main slot, no placeholder', async () => {
    const stream = new FakeMediaStream();
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream.asMediaStream()) },
    });
    vi.stubGlobal('isSecureContext', true);
    stubAnimationFrames();
    const ctx = new FakeAudioContext();
    render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    const pitch = await screen.findByRole('region', { name: 'Pitch' });
    await waitFor(() => expect(ctx.analysers).toHaveLength(1));
    expect(pitch.parentElement).toHaveClass('practice__main');
    expect(screen.queryByText(PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.getByText('Microphone on')).toHaveClass('pill', 'pill--on');
    expect(document.querySelector('.chip')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Scoring' })).not.toBeInTheDocument();
  });
});
