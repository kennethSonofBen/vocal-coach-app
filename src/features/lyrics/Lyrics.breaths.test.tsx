// VC-039: a ’ after the syllable before each breath, brighter while its cue is lit.
import { act, render } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BreathPoint } from '../../score/breaths.ts';
import { lyricLines, type Syllable } from '../../score/lyrics.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { ScoringSnapshot } from '../scoring/scoringController.ts';
import { Lyrics } from './Lyrics.tsx';

/** two-parts Soprano, "Hallelu ja": Hal 0-1, le 1-2, rest, lu 3-4, ja 4-9. */
const twoParts: Syllable[] = [
  { text: 'Hal', startQuarter: 0, endQuarter: 1, measureIndex: 0, wordStart: true },
  { text: 'le', startQuarter: 1, endQuarter: 2, measureIndex: 1, wordStart: false },
  { text: 'lu', startQuarter: 3, endQuarter: 4, measureIndex: 1, wordStart: false },
  { text: 'ja', startQuarter: 4, endQuarter: 9, measureIndex: 1, wordStart: true },
];

/** The rest after "le": breathPoints gives rest 2–3, cue 1–3. */
const REST: BreathPoint = {
  fromQuarter: 2,
  toQuarter: 3,
  source: 'rest',
  afterSyllable: 1,
  cueFromQuarter: 1,
  cueToQuarter: 3,
};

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

function setup(breaths?: BreathPoint[]) {
  const stub = stubController();
  const renders = vi.fn();
  const utils = render(
    <Profiler id="lyrics" onRender={renders}>
      <Lyrics
        controller={stub.controller}
        syllables={twoParts}
        lines={lyricLines(twoParts)}
        getContextTime={() => 0}
        breaths={breaths}
      />
    </Profiler>,
  );
  const syllables = () => [...utils.container.querySelectorAll('.lyrics__syllable')];
  const withAttr = (name: string) =>
    syllables()
      .filter((s) => s.getAttribute(name) === 'true')
      .map((s) => s.textContent);
  const currentLine = () =>
    utils.container.querySelector('.lyrics__line[data-line="current"]')!.textContent;
  const frameAt = (position: number) => {
    stub.setPosition(position);
    frames.runFrame();
  };
  return { ...stub, ...utils, renders, withAttr, currentLine, frameAt };
}

describe('Lyrics breaths (VC-039)', () => {
  it('two-parts Soprano: data-breath on "le"; the line text is unchanged', () => {
    const { withAttr, currentLine } = setup([REST]);
    expect(withAttr('data-breath')).toEqual(['le']);
    expect(withAttr('data-cue')).toEqual([]);
    expect(currentLine()).toBe('Hallelu ja');
  });

  it('no data-breath without breaths', () => {
    for (const breaths of [[], undefined]) {
      const { withAttr, currentLine, unmount } = setup(breaths);
      expect(withAttr('data-breath')).toEqual([]);
      expect(currentLine()).toBe('Hallelu ja');
      unmount();
    }
  });

  it('data-cue on "le" while the playhead is in the cue window, off after it and when stopped', () => {
    const { withAttr, startRun, endRun, frameAt, currentLine } = setup([REST]);
    startRun();
    frameAt(0.5);
    expect(withAttr('data-cue')).toEqual([]);
    frameAt(1);
    expect(withAttr('data-cue')).toEqual(['le']);
    frameAt(2.5);
    expect(withAttr('data-cue')).toEqual(['le']);
    expect(currentLine()).toBe('Hallelu ja');
    frameAt(3);
    expect(withAttr('data-cue')).toEqual([]);
    frameAt(2);
    expect(withAttr('data-cue')).toEqual(['le']);
    endRun();
    expect(withAttr('data-cue')).toEqual([]);
    expect(withAttr('data-breath')).toEqual(['le']);
  });

  it('re-renders only when the view or the cue changes', () => {
    const { renders, startRun, frameAt } = setup([REST]);
    startRun();
    frameAt(1.1); // le current, cue lit
    const count = renders.mock.calls.length;
    frameAt(1.5);
    frameAt(1.9);
    expect(renders.mock.calls.length).toBe(count);
    frameAt(2.2); // le sung, nothing current: the view changes, the cue stays
    expect(renders.mock.calls.length).toBe(count + 1);
    frameAt(2.6);
    expect(renders.mock.calls.length).toBe(count + 1);
  });
});
