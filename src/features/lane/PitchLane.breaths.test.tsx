// VC-039: breath tints, marks and the "Breathe" cue in the pitch lane.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScoringTarget } from '../../audio/scoring.ts';
import type { BreathPoint } from '../../score/breaths.ts';
import type { Measure, Note } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { LaneData, ScoringSnapshot } from '../scoring/scoringController.ts';
import { PitchLane } from './PitchLane.tsx';

const note = (startQuarter: number): Note => ({
  midi: 69,
  startQuarter,
  durationQuarter: 1,
  measureIndex: Math.floor(startQuarter / 4),
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** Eight A4 quarters over two 4/4 bars: width 10, preview window -5.875..4.125. */
const notes = [0, 1, 2, 3, 4, 5, 6, 7].map(note);
const measures: Measure[] = [0, 1].map((i) => ({
  index: i,
  number: String(i + 1),
  startQuarter: i * 4,
  durationQuarter: 4,
}));
const targets: ScoringTarget[] = notes.map((n) => ({
  startQuarter: n.startQuarter,
  endQuarter: n.startQuarter + 1,
  judgeFromQuarter: n.startQuarter + 0.15,
  judgeToQuarter: n.startQuarter + 0.95,
  midis: [69],
}));

const breath = (
  source: BreathPoint['source'],
  fromQuarter: number,
  toQuarter: number,
): BreathPoint => ({
  fromQuarter,
  toQuarter,
  source,
  afterSyllable: -1,
  cueFromQuarter: fromQuarter - 1,
  cueToQuarter: Math.min(toQuarter, fromQuarter + 2),
});

/** A 4-quarter rest (tinted for two beats), a short breath, and one out of the preview window. */
const BREATHS = [breath('rest', 1, 5), breath('punctuation', 2.5, 3), breath('phrase', 6.5, 7)];

function stubController() {
  let snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
  let lane: LaneData | undefined;
  const listeners = new Set<() => void>();
  let position: number | undefined;
  const controller = {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    getLane: () => lane,
    positionAtTime: vi.fn((): number | undefined => position),
  };
  const setRunning = (running: boolean) =>
    act(() => {
      snapshot = { ...snapshot, running };
      if (lane) lane.running = running;
      listeners.forEach((l) => l());
    });
  return {
    controller,
    startRun: () => {
      lane = { targets, judgements: new Map(), trace: [], fromQuarter: 0, running: true };
      setRunning(true);
    },
    endRun: () => setRunning(false),
    clearLane: () =>
      act(() => {
        lane = undefined;
        listeners.forEach((l) => l());
      }),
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
  const utils = render(
    <PitchLane
      controller={stub.controller}
      notes={notes}
      measures={measures}
      partLabel="Voice"
      getContextTime={() => 0}
      breaths={breaths}
    />,
  );
  const q = (selector: string) => [...utils.container.querySelectorAll(selector)];
  const tints = () =>
    q('.pitch-lane__breath').map((t) => ({
      source: t.getAttribute('data-source'),
      x: Number(t.getAttribute('x')),
      width: Number(t.getAttribute('width')),
      cue: t.getAttribute('data-cue'),
    }));
  const marks = () =>
    q('.pitch-lane__breath-mark').map((m) => ({
      left: parseFloat((m as HTMLElement).style.left),
      top: parseFloat((m as HTMLElement).style.top),
      cue: m.getAttribute('data-cue'),
    }));
  const cue = () => q('.pitch-lane__breath-cue')[0]?.getAttribute('data-active');
  const phase = () => q('.pitch-lane__breath-cue')[0]?.getAttribute('data-phase');
  /** Moves the playhead to `position` and runs one frame. */
  const frameAt = (position: number) => {
    stub.setPosition(position);
    frames.runFrame();
  };
  return { ...stub, ...utils, q, tints, marks, cue, phase, frameAt };
}

describe('PitchLane breaths (VC-039)', () => {
  it('preview: tints and marks for the breaths in the window, with source and position', () => {
    const { tints, marks, q } = setup(BREATHS);
    // laneX(q) = (q + 5.875) / 10 * 800.
    const expected = [
      // The rest is tinted for two beats only: 1–3.
      { source: 'rest', x: 550, width: 160, cue: null },
      { source: 'punctuation', x: 670, width: 40, cue: null },
    ];
    tints().forEach((t, i) => {
      expect(t.source).toBe(expected[i].source);
      expect(t.x).toBeCloseTo(expected[i].x);
      expect(t.width).toBeCloseTo(expected[i].width);
      expect(t.cue).toBeNull();
    });
    expect(tints()).toHaveLength(2);
    // Marks at the tint centres (2 and 2.75), at PLOT_TOP / 2 of the 280 height.
    const lefts = marks().map((m) => m.left);
    expect(lefts[0]).toBeCloseTo(78.75);
    expect(lefts[1]).toBeCloseTo(86.25);
    for (const m of marks()) expect(m.top).toBeCloseTo((10 / 280) * 100);
    // Marks are in the aria-hidden label overlay and are not pitch or bar labels.
    for (const m of q('.pitch-lane__breath-mark')) {
      expect(m.closest('.pitch-lane__labels')).toHaveAttribute('aria-hidden', 'true');
      expect(m).not.toHaveClass('pitch-lane__label');
      expect(m).toHaveAttribute('data-label', '’');
      expect(m.textContent).toBe('');
    }
    expect(q('svg')[0].textContent).toBe('');
  });

  it('tints are drawn after the barlines and before the note bars', () => {
    const { q } = setup(BREATHS);
    const children = [...q('svg')[0].children].map((c) => c.getAttribute('class'));
    const lastBarline = children.lastIndexOf('pitch-lane__barline');
    const firstTint = children.indexOf('pitch-lane__breath');
    const firstBar = children.indexOf('pitch-lane__bar');
    expect(lastBarline).toBeLessThan(firstTint);
    expect(children.lastIndexOf('pitch-lane__breath')).toBeLessThan(firstBar);
  });

  it('none when breaths is empty or missing: no tint, mark or cue', () => {
    for (const breaths of [[], undefined]) {
      const { q, unmount } = setup(breaths);
      expect(q('.pitch-lane__breath')).toHaveLength(0);
      expect(q('.pitch-lane__breath-mark')).toHaveLength(0);
      expect(q('.pitch-lane__breath-cue')).toHaveLength(0);
      unmount();
    }
  });

  it('the cue sits inside .pitch-lane, aria-hidden, with its word in data-label only', () => {
    const { q } = setup(BREATHS);
    const cue = q('.pitch-lane__breath-cue')[0];
    expect(cue.parentElement).toHaveClass('pitch-lane');
    expect(cue).toHaveAttribute('aria-hidden', 'true');
    expect(cue).toHaveAttribute('data-label', 'Breathe');
    expect(cue).toHaveAttribute('data-label-next', 'Breathe next');
    expect(cue).toHaveAttribute('data-phase', 'none');
    expect(cue.textContent).toBe('');
    const block = q('.pitch-lane-block')[0];
    expect([...block.children].map((c) => c.className)).toEqual([
      'pitch-lane',
      'pitch-lane__legend',
    ]);
  });

  it('cue: false while stopped; "next" the beat before a breath, "now" during it; false after', () => {
    const { cue, phase, startRun, endRun, clearLane, frameAt, tints, marks } = setup(BREATHS);
    expect(cue()).toBe('false');
    expect(phase()).toBe('none');
    startRun();
    frameAt(-0.5);
    expect(cue()).toBe('false');
    expect(phase()).toBe('none');
    frameAt(0.5); // the beat before the rest at 1: the pre-cue
    expect(cue()).toBe('true');
    expect(phase()).toBe('next');
    expect(tints().map((t) => t.cue)).toEqual(['true', null]);
    expect(marks().map((m) => m.cue)).toEqual(['true', null]);
    frameAt(1); // the rest has started: lit
    expect(phase()).toBe('now');
    frameAt(2); // still the rest (first window wins over the punctuation's pre-cue 1.5–2.5)
    expect(phase()).toBe('now');
    expect(tints().find((t) => t.cue === 'true')?.source).toBe('rest');
    frameAt(3.2); // both windows are over
    expect(cue()).toBe('false');
    expect(phase()).toBe('none');
    expect(tints().every((t) => t.cue === null)).toBe(true);
    frameAt(6); // the beat before the phrase breath at 6.5
    expect(phase()).toBe('next');
    frameAt(6.6);
    expect(phase()).toBe('now');
    endRun();
    expect(cue()).toBe('false');
    expect(phase()).toBe('none');
    clearLane();
    expect(cue()).toBe('false');
  });

  it('the punctuation breath lights on its own once the rest window is over', () => {
    const { phase, startRun, frameAt, tints } = setup([
      breath('rest', 1, 2),
      breath('punctuation', 2.5, 3),
    ]);
    startRun();
    frameAt(2); // the rest's window 0–2 has ended; the punctuation's pre-cue runs 1.5–2.5
    expect(phase()).toBe('next');
    expect(tints().find((t) => t.cue === 'true')?.source).toBe('punctuation');
    frameAt(2.5);
    expect(phase()).toBe('now');
  });

  it('marks move with the window while running', () => {
    const { marks, startRun, frameAt } = setup(BREATHS);
    startRun();
    frameAt(0);
    const at0 = marks().map((m) => m.left);
    frameAt(1);
    const at1 = marks().map((m) => m.left);
    // One quarter is 80 of 800, 10%.
    expect(at1[0]).toBeCloseTo(at0[0] - 10);
    expect(at1[1]).toBeCloseTo(at0[1] - 10);
    // At 3 the window is -2.875..7.125 and the phrase breath at 6.5 comes into view.
    frameAt(3);
    expect(marks()).toHaveLength(3);
  });
});
