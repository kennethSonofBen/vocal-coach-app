import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TracePoint } from '../../audio/lane.ts';
import type { ScoringTarget } from '../../audio/scoring.ts';
import type { Measure, Note } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { LaneData, ScoringSnapshot } from '../scoring/scoringController.ts';
import { PitchLane } from './PitchLane.tsx';

const note = (midi: number, startQuarter: number): Note => ({
  midi,
  startQuarter,
  durationQuarter: 1,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** four-a4: one 4/4 bar of four A4 quarters. Width 10, range 63..75. */
const notes = [0, 1, 2, 3].map((q) => note(69, q));
const measures: Measure[] = [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }];
const targets: ScoringTarget[] = notes.map((n) => ({
  startQuarter: n.startQuarter,
  endQuarter: n.startQuarter + 1,
  judgeFromQuarter: n.startQuarter + 0.15,
  judgeToQuarter: n.startQuarter + 0.95,
  midis: [69],
}));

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
    startRun: (fromQuarter = 0) => {
      lane = { targets, judgements: new Map(), trace: [], fromQuarter, running: true };
      setRunning(true);
      return lane;
    },
    endRun: () => setRunning(false),
    /** Like the controller's clearLane (VC-034): no snapshot change, one notification. */
    clearLane: () =>
      act(() => {
        lane = undefined;
        listeners.forEach((l) => l());
      }),
    setPosition: (p: number | undefined) => (position = p),
    sing: (...points: TracePoint[]) => lane!.trace.push(...points),
  };
}

let frames: ReturnType<typeof stubAnimationFrames>;
beforeEach(() => {
  frames = stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

function setup(partLabel = 'Voice') {
  const stub = stubController();
  const utils = render(
    <PitchLane
      controller={stub.controller}
      notes={notes}
      measures={measures}
      partLabel={partLabel}
      getContextTime={() => 0}
    />,
  );
  const q = (selector: string) => [...utils.container.querySelectorAll(selector)];
  const statuses = () => q('.pitch-lane__bar').map((b) => b.getAttribute('data-status'));
  const playheadX = () => Number(q('.pitch-lane__playhead')[0].getAttribute('x1'));
  return { ...stub, ...utils, q, statuses, playheadX };
}

describe('PitchLane', () => {
  it('shows preview bars before any run, with no trace and no dot', () => {
    const { q, statuses, playheadX } = setup();
    expect(statuses()).toEqual(['upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(playheadX()).toBeCloseTo(470); // position 0, window -5.875..4.125
    expect(q('.pitch-lane__trace')).toHaveLength(0);
    expect(q('.pitch-lane__dot')).toHaveLength(0);
    expect(frames.pending()).toBe(0);
  });

  it('names the img after the part, with the voice when one is selected', () => {
    setup();
    expect(
      screen.getByRole('img', {
        name: 'Pitch lane: the Voice line as bars, your sung pitch as a line over it',
      }),
    ).toBeInTheDocument();
  });

  it('stretches the 800 × 280 svg to the lane box (VC-038)', () => {
    const { q } = setup();
    const svg = q('svg')[0];
    expect(svg.getAttribute('viewBox')).toBe('0 0 800 280');
    expect(svg.getAttribute('preserveAspectRatio')).toBe('none');
    expect(svg.getAttribute('height')).toBe('100%');
  });

  it('names the img with a voice', () => {
    setup('Choir voice 2');
    expect(
      screen.getByRole('img', {
        name: 'Pitch lane: the Choir voice 2 line as bars, your sung pitch as a line over it',
      }),
    ).toBeInTheDocument();
  });

  it('labels are data attributes shown by CSS, with no text in the DOM', () => {
    const { q } = setup();
    expect(
      q('.pitch-lane__label[data-kind="pitch"]').map((s) => s.getAttribute('data-label')),
    ).toEqual(['A4']);
    expect(
      q('.pitch-lane__label[data-kind="bar"]').map((s) => s.getAttribute('data-label')),
    ).toEqual(['Bar 1']);
    expect(screen.queryByText(/^Bar |^[A-G]♯?\d$/)).toBeNull();
    expect(q('svg')[0].textContent).toBe('');
    for (const word of ['Hit', 'Missed', 'Coming up', 'Your voice']) {
      expect(screen.getByText(word)).toBeInTheDocument();
    }
  });

  it('moves the playhead each frame; keeps the last position when undefined', () => {
    const { startRun, setPosition, playheadX } = setup();
    setPosition(undefined);
    startRun(1);
    expect(playheadX()).toBeCloseTo(470); // fromQuarter before the first position
    frames.runFrame();
    expect(playheadX()).toBeCloseTo(470);
    setPosition(2);
    frames.runFrame();
    expect(playheadX()).toBeCloseTo(470); // scroll mode: the playhead stays, the lane moves
    const bar = (i: number) =>
      Number(document.querySelectorAll('.pitch-lane__bar')[i].getAttribute('x'));
    expect(bar(0)).toBeCloseTo(470 - 2 * 80); // 80 per quarter
    setPosition(undefined);
    frames.runFrame();
    expect(bar(0)).toBeCloseTo(310);
  });

  it('shows statuses from judgements and the live bar', () => {
    const { startRun, setPosition, sing, statuses, q } = setup();
    const lane = startRun();
    setPosition(1.5);
    sing({ quarter: 0.5, midi: 69 }, { quarter: 1.25, midi: 69.2 });
    (lane.judgements as Map<number, boolean>).set(0, true);
    frames.runFrame();
    expect(statuses()).toEqual(['hit', 'upcoming', 'upcoming', 'upcoming']);
    expect(q('[data-live="true"]')).toEqual([q('.pitch-lane__bar')[1]]);
    sing({ quarter: 1.35, midi: 57 }); // an octave low is not live
    frames.runFrame();
    expect(q('[data-live="true"]')).toHaveLength(0);
  });

  it('draws the trace, and the dot only while running', () => {
    const { startRun, endRun, setPosition, sing, q } = setup();
    startRun();
    setPosition(1.5);
    sing({ quarter: 1, midi: 69 }, { quarter: 1.25, midi: 69 });
    frames.runFrame();
    expect(q('.pitch-lane__trace')).toHaveLength(1);
    const dot = q('.pitch-lane__dot');
    expect(dot).toHaveLength(1);
    // An HTML span over the stretched svg (VC-038), placed in percent of the 800 × 280 lane.
    expect(dot[0].tagName).toBe('SPAN');
    expect(parseFloat((dot[0] as HTMLElement).style.top)).toBeCloseTo((130 / 280) * 100, 3);
    const x1 = Number(q('.pitch-lane__playhead')[0].getAttribute('x1'));
    expect(parseFloat((dot[0] as HTMLElement).style.left)).toBeCloseTo((x1 / 800) * 100, 3);
    endRun();
    expect(q('.pitch-lane__dot')).toHaveLength(0);
    expect(q('.pitch-lane__trace')).toHaveLength(1);
  });

  it('after the run: final statuses, the last position kept and no more frames', () => {
    const { startRun, endRun, setPosition, sing, statuses, playheadX } = setup();
    const lane = startRun();
    setPosition(3);
    sing({ quarter: 0.5, midi: 69 }, { quarter: 1.5, midi: 69 });
    frames.runFrame();
    const judgements = lane.judgements as Map<number, boolean>;
    judgements.set(0, true);
    judgements.set(1, false);
    setPosition(undefined);
    endRun();
    expect(statuses()).toEqual(['hit', 'miss', 'unscored', 'unscored']);
    expect(playheadX()).toBeCloseTo(470);
    expect(frames.pending()).toBe(0);
  });

  it('a cleared lane redraws the pre-run preview with no frames pending (VC-034)', () => {
    const { startRun, endRun, clearLane, setPosition, sing, statuses, playheadX, q } = setup();
    const barX = () => q('.pitch-lane__bar').map((b) => Number(b.getAttribute('x')));
    const before = { x: playheadX(), bars: barX() };
    const lane = startRun();
    setPosition(2.5);
    sing({ quarter: 2.25, midi: 69 }, { quarter: 2.4, midi: 69 });
    (lane.judgements as Map<number, boolean>).set(0, true);
    (lane.judgements as Map<number, boolean>).set(1, false);
    frames.runFrame();
    expect(statuses()).toContain('hit');
    expect(q('.pitch-lane__trace')).toHaveLength(1);
    expect(q('[data-live="true"]')).toHaveLength(1);
    expect(barX()).not.toEqual(before.bars);
    endRun();
    clearLane();
    expect(statuses()).toEqual(['upcoming', 'upcoming', 'upcoming', 'upcoming']);
    expect(q('[data-live]')).toHaveLength(0);
    expect(q('.pitch-lane__trace')).toHaveLength(0);
    expect(q('.pitch-lane__dot')).toHaveLength(0);
    expect(playheadX()).toBeCloseTo(470);
    expect(playheadX()).toBe(before.x);
    expect(barX()).toEqual(before.bars);
    expect(frames.pending()).toBe(0);
  });

  it('page mode when reduced motion is preferred', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })),
    );
    const { startRun, setPosition, playheadX } = setup();
    startRun();
    setPosition(4);
    frames.runFrame();
    expect(playheadX()).toBeCloseTo(((4 + 5.875) / 10) * 800); // window -5.875..4.125
    setPosition(4.125);
    frames.runFrame();
    expect(playheadX()).toBeCloseTo(470); // next page: -1.75..8.25
  });
});
