// VC-039 wiring: App computes the breath points of the selected part and passes them to the
// lane and the lyrics.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import breaths from '../e2e/fixtures/breaths.musicxml?raw';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import App from './App.tsx';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';

afterEach(() => vi.unstubAllGlobals());

function renderApp() {
  stubAnimationFrames();
  const ctx = new FakeAudioContext();
  render(<App createAudioContext={() => ctx as unknown as AudioContext} />);
}

const open = (text: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([text], name)] },
  });

const all = (selector: string) => [...document.querySelectorAll(selector)];

describe('VC-039: breaths in App', () => {
  it('breaths.musicxml: the lane gets the cue; on, and breathe have data-breath', async () => {
    renderApp();
    open(breaths, 'breaths.musicxml');
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    // The preview window is -5.875..4.125 (2.5 bars, playhead at 0), and the first breath starts
    // at 5.5, so no tint or mark is in view yet; they show once the playhead moves (e2e).
    expect(all('.pitch-lane__breath-mark')).toHaveLength(0);
    const cue = all('.pitch-lane__breath-cue');
    expect(cue).toHaveLength(1);
    expect(cue[0]).toHaveAttribute('data-active', 'false');
    expect(cue[0].closest('.pitch-lane')).not.toBeNull();
    // The lines are "Sing out and sing on," and "breathe deep" (24 characters at most per line).
    const marked = all('.lyrics__syllable[data-breath="true"]').map((s) => s.textContent);
    expect(marked).toEqual(['on,', 'breathe', 'deep']);
    expect(all('.lyrics__line').map((l) => l.textContent)).toEqual([
      'Sing out and sing on,',
      'breathe deep',
    ]);
  });

  it('four-a4 has no breaths: no tints, marks or cue', async () => {
    renderApp();
    open(fourA4, 'four-a4.musicxml');
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    expect(all('.pitch-lane__breath')).toHaveLength(0);
    expect(all('.pitch-lane__breath-mark')).toHaveLength(0);
    expect(all('.pitch-lane__breath-cue')).toHaveLength(0);
  });
});
