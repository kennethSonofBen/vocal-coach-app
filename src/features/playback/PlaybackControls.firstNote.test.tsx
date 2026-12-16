// VC-026: the first-note line and "Hear first note" button of PlaybackControls.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixPlayer } from '../../audio/mixPlayer.ts';
import type { AudioContextLike } from '../../audio/partPlayer.ts';
import { createAudioContextHolder } from '../../audio/audioContext.ts';
import fixture from '../../score/fixtures/two-parts.musicxml?raw';
import { parseMusicXml } from '../../score/parseMusicXml.ts';
import type { Note, Score } from '../../score/types.ts';
import { FakeAudioContext } from '../../test/fakeAudioContext.ts';
import { LOOP_GAP_SEC, PlaybackControls, type PlaybackControlsProps } from './PlaybackControls.tsx';

/** Tenor: G3 (bar 0), C4 + voice 2 A3 (bar 1), E4, D4 (bar 2). */
const twoParts = parseMusicXml(fixture);
const tenorId = twoParts.parts.find((p) => p.name === 'Tenor')!.id;
const sopranoId = twoParts.parts.find((p) => p.name === 'Soprano')!.id;

const note = (midi: number, startQuarter: number): Note => ({
  midi,
  startQuarter,
  durationQuarter: 4,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

const sharpScore: Score = {
  parts: [{ id: 'S', name: 'Soprano', notes: [note(73, 0)] }],
  measures: [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }],
  tempos: [{ startQuarter: 0, bpm: 60 }],
};

function fakePlayer() {
  const player = {
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    setRate: vi.fn(),
    positionQuarter: () => 0,
    positionAtTime: () => 0,
    isPlaying: () => false,
    isPaused: () => false,
    onEnded: undefined as (() => void) | undefined,
    tracks: () => [],
    setTrackGain: vi.fn(),
    getTrackGain: () => undefined,
    setAccompanimentGain: () => {},
    setSingVowels: () => {},
  } satisfies MixPlayer;
  return player;
}

/** A `playTone` spy whose handles record their `stop()` calls in `log`. */
function toneSpy() {
  const log: string[] = [];
  const handles: { stop: ReturnType<typeof vi.fn> }[] = [];
  const playTone = vi.fn((_ctx: AudioContextLike, midi: number) => {
    const n = handles.length;
    log.push(`tone ${n} ${midi}`);
    const handle = { stop: vi.fn(() => void log.push(`stop ${n}`)) };
    handles.push(handle);
    return handle;
  });
  return { playTone, handles, log };
}

let contexts: FakeAudioContext[] = [];
class RecordingAudioContext extends FakeAudioContext {
  constructor() {
    super();
    contexts.push(this);
  }
}

const setup = (overrides: Partial<PlaybackControlsProps> = {}) => {
  const player = fakePlayer();
  const tone = toneSpy();
  const createPlayer = vi.fn(() => player);
  const onRunStart = vi.fn();
  const props: PlaybackControlsProps = {
    score: twoParts,
    partId: tenorId,
    createPlayer,
    playTone: tone.playTone,
    onRunStart,
    ...overrides,
  };
  const view = render(<PlaybackControls {...props} />);
  const rerender = (changes: Partial<PlaybackControlsProps>) =>
    view.rerender(<PlaybackControls {...props} {...changes} />);
  return { player, tone, createPlayer, onRunStart, view, rerender };
};

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const hear = () => button('Hear first note');
const line = () => document.querySelector('.transport__first-note > p')!;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  contexts = [];
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', RecordingAudioContext);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('VC-026: first note', () => {
  it('shows "First note: G3" for the Tenor of two-parts.musicxml and a Hear first note button', () => {
    setup();
    expect(line()).toHaveTextContent(/^First note: G3$/);
    expect(hear()).toBeEnabled();
    expect(hear()).toHaveClass('btn', 'btn--secondary');
    expect(hear().querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(hear()).toHaveTextContent(/^Hear first note$/);
    expect(screen.getAllByRole('button', { name: 'Play' })).toHaveLength(1);
  });

  it('names sharps with midiToNoteName and the name sits in its fixed-width box', () => {
    setup({ score: sharpScore, partId: 'S' });
    expect(line()).toHaveTextContent('First note: C#5');
    expect(document.querySelector('.transport__first-note-name')).toHaveTextContent(/^C#5$/);
    expect(document.querySelector('.transport__first-note-label')).toHaveTextContent(
      /^First note:$/,
    );
  });

  it('follows the part and the voice', () => {
    const { rerender } = setup();
    rerender({ partId: sopranoId });
    expect(line()).toHaveTextContent('First note: G4');
    rerender({ partId: tenorId, voice: '2' });
    expect(line()).toHaveTextContent('First note: A3');
  });

  it('click: creates and resumes the context, plays the first note, starts no run', () => {
    const { tone, createPlayer, onRunStart } = setup();
    expect(contexts).toHaveLength(0);
    fireEvent.click(hear());
    expect(contexts).toHaveLength(1);
    expect(contexts[0].resumeCalls).toBe(1);
    expect(tone.playTone).toHaveBeenCalledTimes(1);
    expect(tone.playTone).toHaveBeenCalledWith(contexts[0], 55);
    expect(createPlayer).not.toHaveBeenCalled();
    expect(onRunStart).not.toHaveBeenCalled();
    expect(button('Play')).toBeInTheDocument();
  });

  it('uses the shared context when one is given', () => {
    const ctx = new FakeAudioContext();
    const audio = createAudioContextHolder(() => ctx);
    const { tone } = setup({ audio });
    fireEvent.click(hear());
    expect(tone.playTone).toHaveBeenCalledWith(ctx, 55);
    expect(contexts).toHaveLength(0);
  });

  it('plays only the selected voice', () => {
    const { tone } = setup({ voice: '2' });
    fireEvent.click(hear());
    expect(tone.playTone).toHaveBeenCalledWith(expect.anything(), 57);
  });

  it('plays even when "My part" is at 0% (progressive mode)', () => {
    const { tone } = setup({ mixOverride: { minePercent: 0, accompanimentPercent: 100 } });
    fireEvent.click(hear());
    expect(tone.playTone).toHaveBeenCalledWith(expect.anything(), 55);
  });

  it('From bar and To bar update the note', () => {
    const { tone } = setup();
    type('From bar', '1');
    expect(line()).toHaveTextContent('First note: C4');
    type('From bar', '2');
    expect(line()).toHaveTextContent('First note: D4');
    fireEvent.click(hear());
    expect(tone.playTone).toHaveBeenLastCalledWith(expect.anything(), 62);
    type('From bar', '');
    type('To bar', '1');
    expect(line()).toHaveTextContent('First note: G3');
  });

  it('a bar-range error shows "–" and disables the button', () => {
    setup();
    type('From bar', '9');
    expect(line()).toHaveTextContent(/^First note: –$/);
    expect(hear()).toBeDisabled();
    type('From bar', '2');
    type('To bar', '1');
    expect(line()).toHaveTextContent('First note: –');
    expect(hear()).toBeDisabled();
  });

  it('a range with no note of the part shows "–" and disables the button', () => {
    const rest: Score = {
      parts: [{ id: 'T', name: 'Tenor', notes: [note(55, 4)] }],
      measures: [
        { index: 0, number: '1', startQuarter: 0, durationQuarter: 4 },
        { index: 1, number: '2', startQuarter: 4, durationQuarter: 4 },
      ],
      tempos: [{ startQuarter: 0, bpm: 60 }],
    };
    setup({ score: rest, partId: 'T' });
    expect(line()).toHaveTextContent('First note: G3');
    type('To bar', '1');
    expect(line()).toHaveTextContent('First note: –');
    expect(hear()).toBeDisabled();
  });

  it('clicking again restarts the tone: the old one stops first', () => {
    const { tone } = setup();
    fireEvent.click(hear());
    fireEvent.click(hear());
    expect(tone.log).toEqual(['tone 0 55', 'stop 0', 'tone 1 55']);
  });

  it('Play stops the tone at once, then starts the run once', () => {
    const { tone, player, onRunStart } = setup();
    fireEvent.click(hear());
    player.play.mockImplementation(() => void tone.log.push('play'));
    click('Play');
    expect(tone.log).toEqual(['tone 0 55', 'stop 0', 'play']);
    expect(onRunStart).toHaveBeenCalledTimes(1);
  });

  it('is disabled while playing, paused or in a loop gap, and enabled after Stop or an end', () => {
    const { player } = setup();
    click('Play');
    expect(hear()).toBeDisabled();
    click('Pause');
    expect(hear()).toBeDisabled();
    click('Resume');
    click('Stop');
    expect(hear()).toBeEnabled();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    click('Play');
    act(() => player.onEnded?.());
    expect(hear()).toBeDisabled(); // in the gap
    click('Pause');
    expect(hear()).toBeDisabled(); // paused in the gap
    click('Resume');
    act(() => vi.advanceTimersByTime(LOOP_GAP_SEC * 1000));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    act(() => player.onEnded?.());
    expect(button('Play')).toBeInTheDocument();
    expect(hear()).toBeEnabled(); // natural end
  });

  it('changing score, part or voice stops a sounding tone', () => {
    const { tone, rerender } = setup();
    fireEvent.click(hear());
    rerender({ partId: sopranoId });
    expect(tone.handles[0].stop).toHaveBeenCalledTimes(1);
    fireEvent.click(hear());
    rerender({ partId: tenorId });
    expect(tone.handles[1].stop).toHaveBeenCalledTimes(1);
    fireEvent.click(hear());
    rerender({ partId: tenorId, voice: '1' });
    expect(tone.handles[2].stop).toHaveBeenCalledTimes(1);
    fireEvent.click(hear());
    rerender({ score: sharpScore, partId: 'S' });
    expect(tone.handles[3].stop).toHaveBeenCalledTimes(1);
  });

  it('unmounting stops a sounding tone', () => {
    const { tone, view } = setup();
    fireEvent.click(hear());
    view.unmount();
    expect(tone.handles[0].stop).toHaveBeenCalledTimes(1);
  });

  it('the block stays rendered while playing, between the readouts and the tempo slider', () => {
    setup();
    const block = document.querySelector('.transport__first-note')!;
    click('Play');
    expect(document.querySelector('.transport__first-note')).toBe(block);
    expect(block.previousElementSibling).toHaveClass('transport__readouts');
    expect(block.nextElementSibling).toHaveClass('transport__tempo');
    expect(line()).toHaveTextContent('First note: G3');
  });

  it('with the default playTone, the click plays a sawtooth on a real-like context', () => {
    setup({ playTone: undefined });
    fireEvent.click(hear());
    const osc = contexts[0].oscillators;
    expect(osc).toHaveLength(1);
    expect(osc[0].type).toBe('sawtooth');
    expect(osc[0].frequency.value).toBeCloseTo(196.0, 1);
  });
});
