// VC-046: editing notes in the lane, wired through App. Entering edit mode (focus, first note,
// locked transport, hidden during a run, a loop-gap run stopped first), selecting, moving, saving through ScorePicker's
// opened-file save, discarding (Stop editing, Escape, a new part or file) and the mic toggle.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import App from './App.tsx';
import { laneRange, laneY } from './audio/lane.ts';
import fourA4 from '../e2e/fixtures/four-a4.musicxml?raw';
import fixture from './score/fixtures/two-parts.musicxml?raw';
import { stubAnimationFrames } from './test/animationFrames.ts';
import { FakeAudioContext } from './test/fakeAudioContext.ts';
import { FakeMediaStream } from './test/fakeMediaStream.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const APPLIED = 'Changes applied. Use Download score to keep the edited file.';

function renderApp() {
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
  return { ctx, frames, onRunResult };
}

const open = (text: string, name: string) =>
  fireEvent.change(screen.getByLabelText('Open score'), {
    target: { files: [new File([text], name)] },
  });

async function soprano() {
  const app = renderApp();
  open(fixture, 'two-parts.musicxml');
  fireEvent.click(await screen.findByRole('radio', { name: /^Soprano/ }, { timeout: 5000 }));
  return app;
}

const button = (name: string) => screen.getByRole('button', { name });
/** "Edit in lane", also while it is hidden. */
const editButton = () => screen.getByRole('button', { name: 'Edit in lane', hidden: true });

/**
 * Adds the real `.pitch-lane__edit[data-hidden='true']` rule from global.css (jsdom loads no
 * stylesheet), so the accessibility queries see what a browser sees.
 */
// The app's tsconfig has no Node types; Vitest runs in Node from the project root.
const NODE_FS = 'node:fs';
async function hideRuleInJsdom() {
  const fs = (await import(/* @vite-ignore */ NODE_FS)) as {
    readFileSync: (path: string, encoding: 'utf8') => string;
  };
  const css = fs.readFileSync('src/styles/global.css', 'utf8');
  const rule = /\.pitch-lane__edit\[data-hidden='true'\]\s*\{[^}]*\}/.exec(css)?.[0];
  expect(rule).toContain('visibility: hidden');
  const style = document.createElement('style');
  style.textContent = rule!;
  document.head.append(style);
  onTestFinished(() => style.remove());
}
const editBar = () => screen.getByRole('group', { name: 'Edit notes in the lane' });
const queryEditBar = () => screen.queryByRole('group', { name: 'Edit notes in the lane' });
const info = () => document.querySelector('.lane-edit__note')!.textContent;
const count = () => document.querySelector('.lane-edit__count')!.textContent;
const bars = () => [...document.querySelectorAll('.pitch-lane__bar')];
const selectedBar = () => document.querySelector('.pitch-lane__bar[data-selected="true"]')!;
const playheadX = () => Number(document.querySelector('.pitch-lane__playhead')!.getAttribute('x1'));

/** Every transport control. */
function transport() {
  const region = screen.getByRole('region', { name: 'Playback' });
  const r = within(region);
  return [
    r.getByRole('button', { name: 'Play' }),
    r.getByRole('button', { name: 'Stop' }),
    r.getByRole('button', { name: 'Full screen' }),
    r.getByRole('button', { name: /Hear first note/ }),
    r.getByRole('textbox', { name: 'From bar' }),
    r.getByRole('textbox', { name: 'To bar' }),
    r.getByRole('checkbox', { name: 'Loop' }),
    r.getByRole('slider', { name: 'Tempo' }),
    ...[...region.querySelectorAll('.mix-grid input')],
  ];
}

/** Presses Next note until the info line reads `text`. */
function nextUntil(text: string) {
  for (let i = 0; i < 20 && info() !== text; i++) fireEvent.click(button('Next note'));
  expect(info()).toBe(text);
}

describe('VC-046: Edit in lane', () => {
  it('enters edit mode: bar focused, first note selected at the playhead, transport locked', async () => {
    await soprano();
    expect(button('Edit in lane')).toBeInTheDocument();
    fireEvent.click(button('Edit in lane'));
    expect(editBar()).toHaveFocus();
    expect(info()).toBe('Bar 0: G4');
    expect(count()).toBe('No notes changed');
    expect(Number(selectedBar().getAttribute('x'))).toBeCloseTo(playheadX());
    const controls = transport();
    expect(controls.length).toBeGreaterThanOrEqual(10);
    for (const control of controls) expect(control).toBeDisabled();
  });

  it('hides "Edit in lane" while a scoring run plays and while paused, and shows it after Stop', async () => {
    // The microphone is off here, and a scoring run still starts: Play calls `scoring.startRun`
    // whatever the mic does, so the cue's condition (`running && lane.running`) holds.
    const { ctx, frames } = renderApp();
    await hideRuleInJsdom();
    open(fourA4, 'four-a4.musicxml');
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    const edit = editButton();
    expect(edit).not.toHaveAttribute('data-hidden');
    fireEvent.click(button('Play'));
    while (ctx.currentTime < 0.3) {
      ctx.advance(1 / 60);
      frames.runFrame();
    }
    // Still mounted (no layout change), but out of the accessibility tree.
    expect(edit).toBeInTheDocument();
    expect(edit).toHaveAttribute('data-hidden', 'true');
    expect(screen.queryByRole('button', { name: 'Edit in lane' })).toBeNull();
    fireEvent.click(button('Pause'));
    expect(edit).toHaveAttribute('data-hidden', 'true');
    expect(screen.queryByRole('button', { name: 'Edit in lane' })).toBeNull();
    fireEvent.click(button('Stop'));
    expect(edit).not.toHaveAttribute('data-hidden');
    expect(button('Edit in lane')).toBe(edit);
  });

  it('in a loop gap it shows, and clicking it clears the lane and starts no next pass', async () => {
    const { ctx, frames, onRunResult } = renderApp();
    await hideRuleInJsdom();
    open(fourA4, 'four-a4.musicxml');
    await screen.findByRole('button', { name: 'Play' }, { timeout: 5000 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const playFor = (seconds: number) => {
      const until = ctx.currentTime + seconds;
      while (ctx.currentTime < until) {
        ctx.advance(1 / 60);
        frames.runFrame();
      }
    };
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
    fireEvent.click(button('Play'));
    playFor(0.6);
    expect(screen.queryByRole('button', { name: 'Edit in lane' })).toBeNull();
    // four-a4 lasts 1 s; the end check fires ~1.12 s after Play and the 1 s loop gap starts.
    playFor(0.6);
    act(() => vi.advanceTimersByTime(1130));
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    // In the grace period (VC-034) the run still counts as running: still hidden.
    expect(onRunResult).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Edit in lane' })).toBeNull();
    // After it (latency plus a 0.1 s margin, well under 0.3 s here), still in the gap: the pass
    // is reported and the button shows.
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByText('Loop 1')).toBeInTheDocument();
    expect(onRunResult).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ completed: true }),
    );
    expect(bars().some((b) => b.getAttribute('data-status') !== 'upcoming')).toBe(true);
    fireEvent.click(button('Edit in lane'));
    expect(editBar()).toBeInTheDocument();
    // The pass was already reported; stopping in the gap reports nothing more.
    expect(onRunResult).toHaveBeenCalledTimes(1);
    expect(button('Play')).toBeDisabled();
    expect(bars().every((b) => b.getAttribute('data-status') === 'upcoming')).toBe(true);
    expect(document.querySelector('.pitch-lane__trace')).toBeNull();
    // No next pass after the gap.
    act(() => vi.advanceTimersByTime(3000));
    playFor(0.5);
    expect(onRunResult).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Loop \d/)).toBeNull();
    expect(bars().every((b) => b.getAttribute('data-status') === 'upcoming')).toBe(true);
    vi.useRealTimers();
    fireEvent.click(button('Stop editing'));
    expect(button('Play')).toBeEnabled();
    expect(bars().every((b) => b.getAttribute('data-status') === 'upcoming')).toBe(true);
  });

  it('selects in lane order with Next, Previous, the arrows and a click on a bar', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    expect(button('Previous note')).toHaveAttribute('aria-disabled', 'true');
    const seen = [info()];
    for (let i = 0; i < 5; i++) {
      fireEvent.click(button('Next note'));
      seen.push(info());
    }
    expect(seen).toEqual([
      'Bar 0: G4',
      'Bar 1: C5',
      'Bar 1: E5',
      'Bar 1: C5',
      'Bar 1: G5',
      'Bar 2: F♯4',
    ]);
    const next = button('Next note');
    next.focus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    expect(next).toHaveFocus();
    expect(info()).toBe('Bar 2: F♯4');
    fireEvent.keyDown(editBar(), { key: 'ArrowLeft' });
    expect(info()).toBe('Bar 1: G5');
    fireEvent.keyDown(editBar(), { key: 'ArrowRight' });
    expect(info()).toBe('Bar 2: F♯4');
    fireEvent.click(button('Previous note'));
    expect(info()).toBe('Bar 1: G5');
    // Click (pointer down) on the first bar, which the window still shows.
    const first = bars().find((b) => b.getAttribute('data-selected') !== 'true')!;
    fireEvent.pointerDown(first);
    expect(selectedBar()).toBe(first);
  });

  it('moves the selected note a semitone, redrawing its bar and the info', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    nextUntil('Bar 2: F♯4');
    const y = () => Number(selectedBar().getAttribute('y'));
    const before = y();
    fireEvent.click(button('Semitone down'));
    expect(info()).toBe('Bar 2: F4, was F♯4');
    expect(count()).toBe('1 note changed');
    // Soprano MIDI 65-79 before; F4 = 65 still inside, so the range is unchanged.
    expect(y()).toBeCloseTo(laneY(65, laneRange([65, 79])) - 10);
    expect(y()).toBeGreaterThan(before);
    fireEvent.keyDown(editBar(), { key: 'ArrowDown' });
    expect(info()).toBe('Bar 2: E4, was F♯4');
    // The range grew to cover E4 (64) and keeps it after moving back up.
    const grown = laneRange([64, 66, 79]);
    expect(y()).toBeCloseTo(laneY(64, grown) - 10);
    fireEvent.keyDown(editBar(), { key: 'ArrowUp' });
    fireEvent.keyDown(editBar(), { key: 'ArrowUp' });
    expect(info()).toBe('Bar 2: F♯4');
    expect(count()).toBe('No notes changed');
    expect(y()).toBeCloseTo(laneY(66, grown) - 10);
    expect(info()).toBe('Bar 2: F♯4');
  });

  it('saves through the opened file: applied note, part card and unlocked transport', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    expect(button('Save changes')).toHaveAttribute('aria-disabled', 'true');
    nextUntil('Bar 2: F♯4');
    fireEvent.click(button('Semitone down'));
    expect(button('Save changes')).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button('Save changes'));
    expect(queryEditBar()).toBeNull();
    await screen.findByText(APPLIED);
    expect(screen.getByRole('radio', { name: 'Soprano: 6 notes, F4–G5' })).toBeChecked();
    // Everything but Stop (stopped) is enabled again.
    for (const control of transport().filter((_, i) => i !== 1)) expect(control).toBeEnabled();
    // The saved file is the next target: editing again starts from F4.
    fireEvent.click(button('Edit in lane'));
    nextUntil('Bar 2: F4');
    expect(count()).toBe('No notes changed');
  });

  it('Stop editing discards the edits, unlocks the transport and focuses Edit in lane', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    nextUntil('Bar 2: F♯4');
    fireEvent.click(button('Semitone up'));
    fireEvent.click(button('Stop editing'));
    expect(queryEditBar()).toBeNull();
    expect(button('Edit in lane')).toHaveFocus();
    expect(button('Play')).toBeEnabled();
    fireEvent.click(button('Edit in lane'));
    expect(count()).toBe('No notes changed');
  });

  it('Escape stops when nothing changed, and does nothing otherwise', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    fireEvent.click(button('Semitone up'));
    fireEvent.keyDown(editBar(), { key: 'Escape' });
    expect(queryEditBar()).not.toBeNull();
    fireEvent.click(button('Semitone down'));
    fireEvent.keyDown(editBar(), { key: 'Escape' });
    expect(queryEditBar()).toBeNull();
    expect(button('Edit in lane')).toHaveFocus();
  });

  it('picking another part, or loading a file, ends edit mode and discards the edits', async () => {
    await soprano();
    fireEvent.click(button('Edit in lane'));
    fireEvent.click(button('Semitone up'));
    fireEvent.click(screen.getByRole('radio', { name: /^Tenor/ }));
    expect(queryEditBar()).toBeNull();
    expect(button('Play')).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: /^Soprano/ }));
    fireEvent.click(button('Edit in lane'));
    expect(count()).toBe('No notes changed');
    fireEvent.click(button('Semitone up'));
    open(fixture, 'two-parts.musicxml');
    await waitFor(() => expect(queryEditBar()).toBeNull());
  });

  it('turning the mic on and off keeps the selection and the edits', async () => {
    const { ctx } = await soprano();
    fireEvent.click(button('Edit in lane'));
    nextUntil('Bar 2: F♯4');
    fireEvent.click(button('Semitone down'));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on microphone' }));
    await screen.findByRole('region', { name: 'Pitch' });
    await waitFor(() => expect(ctx.analysers).toHaveLength(1));
    expect(info()).toBe('Bar 2: F4, was F♯4');
    expect(count()).toBe('1 note changed');
    expect(selectedBar()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off microphone' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Pitch' })).toBeNull());
    expect(info()).toBe('Bar 2: F4, was F♯4');
    await act(async () => {});
  });

  it('the Tenor (an octave lower) names notes as the lane draws them', async () => {
    renderApp();
    open(fixture, 'two-parts.musicxml');
    fireEvent.click(await screen.findByRole('radio', { name: /^Tenor/ }, { timeout: 5000 }));
    fireEvent.click(button('Edit in lane'));
    expect(info()).toBe('Bar 0: G3');
    fireEvent.click(button('Semitone up'));
    expect(info()).toBe('Bar 0: G♯3, was G3');
  });
});
