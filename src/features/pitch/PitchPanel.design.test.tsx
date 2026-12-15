import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import { tuningMeter } from '../../components/meters.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { FakeMediaStream } from '../../test/fakeMediaStream.ts';
import { sine } from '../../test/signals.ts';
import { PitchPanel } from './PitchPanel.tsx';

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  frames = stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

const renderPanel = () => {
  const ctx = new FakeAudioContext();
  render(
    <PitchPanel
      stream={new FakeMediaStream().asMediaStream()}
      audio={createAudioContextHolder(() => ctx)}
    />,
  );
  const section = screen.getByRole('region', { name: 'Pitch' });
  const feed = (signal: Float32Array) => {
    ctx.analysers[0].signal = signal;
    frames.runFrame();
  };
  return { section, feed };
};

describe('VC-021: pitch card', () => {
  it('no pitch: eyebrow, meter labels, no big note and no marker', () => {
    const { section } = renderPanel();
    expect(section).toHaveClass('pitch-card');
    expect(section).toHaveTextContent('You are singing');
    expect(section).toHaveTextContent('No pitch detected');
    expect(section.querySelector('.pitch-card__note')).toBeNull();
    const meter = section.querySelector('.tuning-meter')!;
    expect(meter).toHaveAttribute('aria-hidden', 'true');
    expect(meter).toHaveTextContent('FlatIn tuneSharp');
    expect(section.querySelector('.tuning-meter__marker')).toBeNull();
  });

  it('446 Hz: big hidden note A4, the existing lines, and a sharp marker at 73%', () => {
    const { section, feed } = renderPanel();
    feed(sine(446, 48000));
    const note = section.querySelector('.pitch-card__note')!;
    expect(note).toHaveTextContent(/^A4$/);
    expect(note).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('A4 +23 cents').tagName).toBe('P');
    expect(screen.getByText('446.0 Hz').tagName).toBe('P');
    const marker = section.querySelector<HTMLElement>('.tuning-meter__marker')!;
    expect(marker.style.left).toBe(`${tuningMeter(23).percent}%`);
    expect(marker.style.left).toBe('73%');
    expect(marker).toHaveAttribute('data-zone', 'sharp');
  });

  it('435 Hz: flat marker; 440 Hz: in tune at 50%', () => {
    const { section, feed } = renderPanel();
    feed(sine(435, 48000));
    const marker = () => section.querySelector<HTMLElement>('.tuning-meter__marker')!;
    expect(marker().style.left).toBe('30%');
    expect(marker()).toHaveAttribute('data-zone', 'flat');
    feed(sine(440, 48000));
    expect(marker().style.left).toBe('50%');
    expect(marker()).toHaveAttribute('data-zone', 'in-tune');
  });
});
