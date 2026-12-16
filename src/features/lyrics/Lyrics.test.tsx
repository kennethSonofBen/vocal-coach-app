import { act, render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lyricLines, type Syllable } from '../../score/lyrics.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { LaneData, ScoringSnapshot } from '../scoring/scoringController.ts';
import { Lyrics } from './Lyrics.tsx';

const syl = (text: string, startQuarter: number, measureIndex: number): Syllable => ({
  text,
  startQuarter,
  endQuarter: startQuarter + 1,
  measureIndex,
  wordStart: true,
});

/** The satb Soprano: "Glo ry be to God on high" (0..7) and "now" (7..8). */
const satb = ['Glo', 'ry', 'be', 'to', 'God', 'on', 'high', 'now'].map((t, i) =>
  syl(t, i, i < 4 ? 0 : 1),
);
/** "Hallelu ja": Hal 0-1, le 1-2, rest, lu 3-4, ja 4-9. */
const twoParts: Syllable[] = [
  { text: 'Hal', startQuarter: 0, endQuarter: 1, measureIndex: 0, wordStart: true },
  { text: 'le', startQuarter: 1, endQuarter: 2, measureIndex: 1, wordStart: false },
  { text: 'lu', startQuarter: 3, endQuarter: 4, measureIndex: 1, wordStart: false },
  { text: 'ja', startQuarter: 4, endQuarter: 9, measureIndex: 1, wordStart: true },
];

function stubController() {
  let snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
  const listeners = new Set<() => void>();
  let position: number | undefined;
  const controller = {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    getLane: () => undefined,
    positionAtTime: vi.fn((): number | undefined => position),
  };
  const setRunning = (running: boolean) =>
    act(() => {
      snapshot = { ...snapshot, running };
      listeners.forEach((l) => l());
    });
  return {
    controller,
    startRun: () => setRunning(true),
    endRun: () => setRunning(false),
    setPosition: (p: number | undefined) => (position = p),
  };
}

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  frames = stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

function setup(syllables = satb) {
  const stub = stubController();
  const renders = vi.fn();
  const element = (s: Syllable[]) => (
    <Profiler id="lyrics" onRender={renders}>
      <Lyrics
        controller={stub.controller}
        syllables={s}
        lines={lyricLines(s)}
        getContextTime={() => 0}
      />
    </Profiler>
  );
  const utils = render(element(syllables));
  const line = (which: 'current' | 'next') =>
    utils.container.querySelector(`.lyrics__line[data-line="${which}"]`)!;
  const states = (which: 'current' | 'next' = 'current') =>
    [...line(which).querySelectorAll('.lyrics__syllable')].map((s) => s.getAttribute('data-state'));
  /** Moves the playhead to `position` and runs one frame. */
  const frameAt = (position: number | undefined) => {
    stub.setPosition(position);
    frames.runFrame();
  };
  return {
    ...stub,
    ...utils,
    renders,
    line,
    states,
    frameAt,
    rerenderWith: (s: Syllable[]) => utils.rerender(element(s)),
  };
}

describe('Lyrics', () => {
  it('before any run: line 0 and the next line, every syllable upcoming, no frame requested', () => {
    const { container, line, states } = setup();
    const root = container.querySelector('.lyrics')!;
    expect(root.querySelectorAll('p.lyrics__line')).toHaveLength(2);
    expect(line('current').textContent).toBe('Glo ry be to God on high');
    expect(line('next').textContent).toBe('now');
    expect(states()).toEqual(Array(7).fill('upcoming'));
    expect(states('next')).toEqual(['upcoming']);
    expect(root).not.toHaveAttribute('role');
    expect(root).not.toHaveAttribute('aria-live');
    expect(root).not.toHaveAttribute('aria-label');
    expect(frames.pending()).toBe(0);
  });

  it('syllables of a word sit together; words are separated by one space text node', () => {
    const { line } = setup(twoParts);
    const p = line('current');
    expect(p.textContent).toBe('Hallelu ja');
    const nodes = [...p.childNodes];
    expect(nodes.map((n) => (n.nodeType === Node.TEXT_NODE ? n.textContent : n.nodeName))).toEqual([
      'SPAN',
      ' ',
      'SPAN',
    ]);
    const word = nodes[0] as HTMLElement;
    expect(word).toHaveClass('lyrics__word');
    expect([...word.childNodes].map((n) => n.nodeName)).toEqual(['SPAN', 'SPAN', 'SPAN']);
    expect(line('next').childNodes).toHaveLength(0);
  });

  it('the highlight follows the playhead frame by frame', () => {
    const { startRun, frameAt, states } = setup(twoParts);
    startRun();
    expect(frames.pending()).toBe(1);
    frameAt(0);
    expect(states()).toEqual(['current', 'upcoming', 'upcoming', 'upcoming']);
    frameAt(1.5);
    expect(states()).toEqual(['sung', 'current', 'upcoming', 'upcoming']);
    frameAt(2.5); // the rest
    expect(states()).toEqual(['sung', 'sung', 'upcoming', 'upcoming']);
    frameAt(3);
    expect(states()).toEqual(['sung', 'sung', 'current', 'upcoming']);
    frameAt(8.9);
    expect(states()).toEqual(['sung', 'sung', 'sung', 'current']);
  });

  it('switches to the next line; the next line is empty on the last line', () => {
    const { startRun, frameAt, line, states } = setup();
    startRun();
    frameAt(6.5);
    expect(line('current').textContent).toBe('Glo ry be to God on high');
    expect(states().at(-1)).toBe('current');
    frameAt(7);
    expect(line('current').textContent).toBe('now');
    expect(states()).toEqual(['current']);
    expect(line('next').textContent).toBe('');
    expect(line('next').childNodes).toHaveLength(0);
  });

  it('keeps the view when the position is undefined (lead-in, pause)', () => {
    const { startRun, frameAt, states, controller } = setup();
    startRun();
    frameAt(undefined);
    expect(states()).toEqual(Array(7).fill('upcoming'));
    frameAt(2.5);
    const before = states();
    frameAt(undefined);
    frameAt(undefined);
    expect(states()).toEqual(before);
    expect(states()[2]).toBe('current');
    expect(controller.positionAtTime).toHaveBeenCalledWith(0);
  });

  it('after the run ends: line kept, nothing current, earlier syllables stay sung, no frames', () => {
    const { startRun, endRun, frameAt, line, states } = setup();
    startRun();
    frameAt(7.5);
    endRun();
    expect(frames.pending()).toBe(0);
    expect(line('current').textContent).toBe('now');
    expect(states()).toEqual(['upcoming']);
    expect(document.querySelector('[data-state="current"]')).toBeNull();
  });

  it('a stopped run keeps the syllables before the last position sung', () => {
    const { startRun, endRun, frameAt, states } = setup();
    startRun();
    frameAt(3.5);
    endRun();
    expect(states()).toEqual([
      'sung',
      'sung',
      'sung',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
  });

  it('a new run starts over from its own positions', () => {
    const { startRun, endRun, frameAt, line, states } = setup();
    startRun();
    frameAt(7.5);
    endRun();
    startRun();
    frameAt(0.5);
    expect(line('current').textContent).toBe('Glo ry be to God on high');
    expect(states()[0]).toBe('current');
    expect(states().slice(1)).toEqual(Array(6).fill('upcoming'));
  });

  it('new syllables reset the view to line 0', () => {
    const { startRun, frameAt, line, states, rerenderWith } = setup();
    startRun();
    frameAt(7.5);
    expect(line('current').textContent).toBe('now');
    rerenderWith(twoParts);
    expect(line('current').textContent).toBe('Hallelu ja');
    expect(states()).toEqual(['upcoming', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('requests no frame while no run is running', () => {
    const { startRun, endRun } = setup();
    expect(frames.pending()).toBe(0);
    startRun();
    expect(frames.pending()).toBe(1);
    endRun();
    expect(frames.pending()).toBe(0);
  });

  it('re-renders only on change: five frames within one syllable cause no render', () => {
    const { startRun, frameAt, renders } = setup();
    startRun();
    frameAt(2.0);
    const count = renders.mock.calls.length;
    for (const p of [2.1, 2.3, 2.5, 2.7, 2.9]) frameAt(p);
    expect(renders).toHaveBeenCalledTimes(count);
    frameAt(3.1);
    expect(renders).toHaveBeenCalledTimes(count + 1);
  });

  it('a cleared lane resets a stopped run to line 0, every syllable upcoming (VC-034)', () => {
    // A stub with a lane: a run sets one, and clearing it notifies with no snapshot change.
    let snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
    let lane: LaneData | undefined;
    const position = 7.5; // read only on frames while running
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach((l) => l());
    const controller = {
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      getSnapshot: () => snapshot,
      getLane: () => lane,
      positionAtTime: () => position,
    };
    const { container } = render(
      <Lyrics
        controller={controller}
        syllables={satb}
        lines={lyricLines(satb)}
        getContextTime={() => 0}
      />,
    );
    const current = () => container.querySelector('.lyrics__line[data-line="current"]')!;
    const states = () =>
      [...current().querySelectorAll('.lyrics__syllable')].map((n) => n.getAttribute('data-state'));
    act(() => {
      lane = { targets: [], judgements: new Map(), trace: [], fromQuarter: 0, running: true };
      snapshot = { ...snapshot, running: true };
      notify();
    });
    frames.runFrame();
    act(() => {
      snapshot = { ...snapshot, running: false };
      notify();
    });
    expect(current().textContent).toBe('now'); // stopped, not cleared: line kept
    act(() => {
      lane = undefined;
      notify();
    });
    expect(current().textContent).toBe('Glo ry be to God on high');
    expect(states()).toEqual(Array(7).fill('upcoming'));
    expect(frames.pending()).toBe(0);
  });
});
