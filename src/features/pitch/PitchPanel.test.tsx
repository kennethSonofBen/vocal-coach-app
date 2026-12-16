import { Profiler } from 'react';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { FakeMediaStream } from '../../test/fakeMediaStream.ts';
import { sine } from '../../test/signals.ts';
import { centsZoneText, formatPitch } from './formatPitch.ts';
import { PitchPanel } from './PitchPanel.tsx';
import type { PitchReading } from './usePitch.ts';

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  frames = stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

const renderPanel = (onReading?: (r: PitchReading | null) => void, fullScreen?: boolean) => {
  const ctx = new FakeAudioContext();
  const audio = createAudioContextHolder(() => ctx);
  const onRender = vi.fn();
  const utils = render(
    <Profiler id="pitch" onRender={onRender}>
      <PitchPanel
        stream={new FakeMediaStream().asMediaStream()}
        audio={audio}
        onReading={onReading}
        fullScreen={fullScreen}
      />
    </Profiler>,
  );
  const section = screen.getByRole('region', { name: 'Pitch' });
  const feed = (signal: Float32Array) => {
    ctx.analysers[0].signal = signal;
    frames.runFrame();
  };
  return { ctx, onRender, section, feed, ...utils };
};

describe('AC20: shows note, cents and frequency inside a section labelled "Pitch"', () => {
  it('formatPitch: spec examples', () => {
    expect(formatPitch(446)).toEqual({ note: 'A4 +23 cents', frequency: '446.0 Hz' });
    expect(formatPitch(435)).toEqual({ note: 'A4 -20 cents', frequency: '435.0 Hz' });
    expect(formatPitch(440)).toEqual({ note: 'A4 0 cents', frequency: '440.0 Hz' });
    expect(formatPitch(277.18).note).toBe('C#4 0 cents');
  });

  it('a 446 Hz signal shows "A4 +23 cents" and "446.0 Hz"', () => {
    const { section, feed } = renderPanel();
    feed(sine(446, 48000));
    expect(within(section).getByText('A4 +23 cents')).toBeInTheDocument();
    expect(within(section).getByText('446.0 Hz')).toBeInTheDocument();
  });

  it('a 435 Hz signal shows "A4 -20 cents" and "435.0 Hz"', () => {
    const { section, feed } = renderPanel();
    feed(sine(435, 48000));
    expect(within(section).getByText('A4 -20 cents')).toBeInTheDocument();
    expect(within(section).getByText('435.0 Hz')).toBeInTheDocument();
  });

  it('a 440 Hz signal shows "A4 0 cents" and "440.0 Hz"', () => {
    const { section, feed } = renderPanel();
    feed(sine(440, 48000));
    expect(within(section).getByText('A4 0 cents')).toBeInTheDocument();
    expect(within(section).getByText('440.0 Hz')).toBeInTheDocument();
    expect(section).not.toHaveTextContent('No pitch detected');
  });

  it('updates live when the pitch changes (A4 → A3)', () => {
    const { section, feed } = renderPanel();
    feed(sine(440, 48000));
    feed(sine(220, 48000));
    expect(within(section).getByText('A3 0 cents')).toBeInTheDocument();
    expect(within(section).getByText('220.0 Hz')).toBeInTheDocument();
    expect(section).not.toHaveTextContent('A4');
  });
});

describe('AC21: no reading shows "No pitch detected"', () => {
  it('before the first frame', () => {
    const { section } = renderPanel();
    expect(section).toHaveTextContent('No pitch detected');
    expect(section).not.toHaveTextContent('Hz');
  });

  it('for silence after a pitch, and for very quiet input', () => {
    const { section, feed } = renderPanel();
    feed(sine(440, 48000));
    expect(section).not.toHaveTextContent('No pitch detected');
    feed(new Float32Array(2048));
    expect(section).toHaveTextContent('No pitch detected');
    expect(section).not.toHaveTextContent('A4');
    feed(sine(440, 48000, { amplitude: 0.001 }));
    expect(section).toHaveTextContent('No pitch detected');
  });

  it('for an out-of-range pitch', () => {
    const { section, feed } = renderPanel();
    feed(sine(2000, 48000));
    expect(section).toHaveTextContent('No pitch detected');
  });
});

describe('AC22: state updates only when the shown text changes', () => {
  it('unchanged note and cents across frames cause no re-render', () => {
    const { onRender, feed } = renderPanel();
    feed(sine(440, 48000));
    const renders = onRender.mock.calls.length;
    feed(sine(440, 48000));
    feed(sine(440, 48000));
    feed(sine(440, 48000));
    expect(onRender).toHaveBeenCalledTimes(renders);
  });

  it('repeated silence causes no re-render', () => {
    const { onRender, feed } = renderPanel();
    const renders = onRender.mock.calls.length;
    feed(new Float32Array(2048));
    feed(new Float32Array(2048));
    expect(onRender).toHaveBeenCalledTimes(renders);
  });

  it('a change of text does re-render', () => {
    const { onRender, feed } = renderPanel();
    feed(sine(440, 48000));
    const renders = onRender.mock.calls.length;
    feed(sine(446, 48000));
    expect(onRender.mock.calls.length).toBeGreaterThan(renders);
  });

  it('onReading still fires every frame even when nothing re-renders', () => {
    const onReading = vi.fn();
    const { feed } = renderPanel(onReading);
    feed(sine(440, 48000));
    feed(sine(440, 48000));
    feed(new Float32Array(2048));
    expect(onReading).toHaveBeenCalledTimes(3);
    expect(onReading.mock.calls[2][0]).toBeNull();
  });
});

describe('VC-022: children', () => {
  it('renders children inside the Pitch section, after the tuning meter', () => {
    const ctx = new FakeAudioContext();
    render(
      <PitchPanel
        stream={new FakeMediaStream().asMediaStream()}
        audio={createAudioContextHolder(() => ctx)}
      >
        <div data-testid="child" />
      </PitchPanel>,
    );
    const section = screen.getByRole('region', { name: 'Pitch' });
    const child = screen.getByTestId('child');
    expect(section).toContainElement(child);
    expect(section.lastElementChild).toBe(child);
    const meter = section.querySelector('.tuning-meter')!;
    expect(meter.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('VC-038: the full-screen cents and zone line', () => {
  it('centsZoneText: on pitch within ±10 cents, else flat or sharp', () => {
    expect(centsZoneText(6, 'in-tune')).toBe('+6 cents · on pitch');
    expect(centsZoneText(0, 'in-tune')).toBe('0 cents · on pitch');
    expect(centsZoneText(-20, 'flat')).toBe('-20 cents · flat');
    expect(centsZoneText(23, 'sharp')).toBe('+23 cents · sharp');
  });

  it('with fullScreen, 446 Hz shows "+23 cents · sharp", aria-hidden, zone sharp', () => {
    const { section, feed } = renderPanel(undefined, true);
    feed(sine(446, 48000));
    const line = within(section).getByText('+23 cents · sharp');
    expect(line).toHaveAttribute('aria-hidden', 'true');
    expect(line).toHaveAttribute('data-zone', 'sharp');
    // The screen-reader text stays as before.
    expect(within(section).getByText('A4 +23 cents')).toBeInTheDocument();
  });

  it('with fullScreen, 440 Hz shows "0 cents · on pitch"', () => {
    const { section, feed } = renderPanel(undefined, true);
    feed(sine(440, 48000));
    expect(within(section).getByText('0 cents · on pitch')).toHaveAttribute('data-zone', 'in-tune');
  });

  it('without fullScreen the line is not rendered', () => {
    const { section, feed } = renderPanel();
    feed(sine(446, 48000));
    expect(section.querySelector('.pitch-card__zone')).toBeNull();
    expect(within(section).queryByText('+23 cents · sharp')).toBeNull();
  });
});
