// VC-046: the lane's edit mode. "Edit in lane" over the lane, the selected bar at the playhead,
// selection by pointer, bars following their (edited) MIDI, a range that covers edited pitches,
// the edit bar slot after the lane, and focus back on "Edit in lane" when editing ends.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { laneRange, laneY } from '../../audio/lane.ts';
import type { ScoringTarget } from '../../audio/scoring.ts';
import type { Measure, Note } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { LaneData, ScoringSnapshot } from '../scoring/scoringController.ts';
import { PitchLane, type LaneEditView } from './PitchLane.tsx';

const note = (midi: number, startQuarter: number, durationQuarter = 1): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** Listed out of order on purpose: the lane order is by start, then by the given order. */
const notes = [note(67, 2), note(60, 0), note(64, 1), note(72, 1), note(65, 3), note(50, 3, 0)];
const measures: Measure[] = [
  { index: 0, number: '1', startQuarter: 0, durationQuarter: 4 },
  { index: 1, number: '2', startQuarter: 4, durationQuarter: 4 },
];

function stubController() {
  let snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
  let lane: LaneData | undefined;
  const listeners = new Set<() => void>();
  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    getLane: () => lane,
    positionAtTime: () => undefined,
    /** A finished run's lane, which edit mode does not draw. */
    setLane: (targets: ScoringTarget[]) =>
      act(() => {
        lane = { targets, judgements: new Map(), trace: [], fromQuarter: 0, running: false };
        listeners.forEach((l) => l());
      }),
    /** Starts a run (snapshot and lane running), or ends it as Stop or a loop pass's end does. */
    setRunning: (running: boolean) =>
      act(() => {
        if (running) {
          lane = { targets: [], judgements: new Map(), trace: [], fromQuarter: 0, running: true };
        } else if (lane) {
          lane.running = false;
        }
        snapshot = { ...snapshot, running };
        listeners.forEach((l) => l());
      }),
  };
}

beforeEach(() => {
  stubAnimationFrames();
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const controller = stubController();
  const onEditStart = vi.fn();
  const onSelect = vi.fn();
  const onKeyDown = vi.fn();
  const view = (props: { notes?: Note[]; edit?: Partial<LaneEditView> | null } = {}) => (
    <PitchLane
      controller={controller}
      notes={props.notes ?? notes}
      measures={measures}
      partLabel="Voice"
      getContextTime={() => 0}
      onEditStart={onEditStart}
      edit={
        props.edit === null
          ? undefined
          : { selected: 0, onSelect, low: 60, high: 72, onKeyDown, ...props.edit }
      }
      editBar={
        <div role="group" aria-label="Edit notes in the lane" tabIndex={-1}>
          bar
        </div>
      }
    >
      <p className="lyrics">Lyrics</p>
    </PitchLane>
  );
  const utils = render(view({ edit: null }));
  const q = (selector: string) => [...utils.container.querySelectorAll(selector)];
  const bars = () => q('.pitch-lane__bar');
  const playheadX = () => Number(q('.pitch-lane__playhead')[0].getAttribute('x1'));
  const rerender = (props: Parameters<typeof view>[0]) => utils.rerender(view(props));
  return { ...utils, controller, onEditStart, onSelect, onKeyDown, q, bars, playheadX, rerender };
}

const editButton = () => screen.getByRole('button', { name: 'Edit in lane' });

describe('VC-046: PitchLane edit mode', () => {
  it('shows "Edit in lane" inside the lane, and calls onEditStart', () => {
    const { onEditStart } = setup();
    expect(editButton()).toHaveClass('btn', 'btn--secondary', 'pitch-lane__edit');
    expect(editButton().closest('.pitch-lane')).not.toBeNull();
    fireEvent.click(editButton());
    expect(onEditStart).toHaveBeenCalledTimes(1);
  });

  it('hides "Edit in lane" while a run plays, keeping it mounted, and shows it when the run ends', () => {
    const { controller } = setup();
    const button = editButton();
    expect(button).not.toHaveAttribute('data-hidden');
    controller.setRunning(true);
    // Still mounted (it keeps its space); the CSS gives it visibility: hidden.
    const hidden = screen.getByRole('button', { name: 'Edit in lane', hidden: true });
    expect(hidden).toBe(button);
    expect(hidden).toHaveAttribute('data-hidden', 'true');
    controller.setRunning(false);
    expect(editButton()).not.toHaveAttribute('data-hidden');
  });

  it('has no button without onEditStart', () => {
    render(
      <PitchLane
        controller={stubController()}
        notes={notes}
        measures={measures}
        partLabel="Voice"
        getContextTime={() => 0}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Edit in lane' })).toBeNull();
  });

  it('renders the edit bar just after the lane only while editing', () => {
    const { q, rerender } = setup();
    expect(screen.queryByRole('group', { name: 'Edit notes in the lane' })).toBeNull();
    rerender({});
    const group = screen.getByRole('group', { name: 'Edit notes in the lane' });
    expect(q('.pitch-lane')[0].nextElementSibling).toBe(group);
    expect(group.nextElementSibling).toHaveClass('lyrics');
  });

  it('marks the selected bar in lane order and places it at the playhead', () => {
    const { bars, playheadX, rerender } = setup();
    rerender({});
    // Sounding notes by start, then given order: 60@0, 64@1, 72@1, 67@2, 65@3.
    expect(bars()).toHaveLength(5);
    const selected = () => bars().filter((b) => b.getAttribute('data-selected') === 'true');
    expect(selected()).toHaveLength(1);
    expect(Number(selected()[0].getAttribute('x'))).toBeCloseTo(playheadX());
    rerender({ edit: { selected: 2 } });
    expect(selected()).toHaveLength(1);
    expect(Number(selected()[0].getAttribute('x'))).toBeCloseTo(playheadX());
    const range = laneRange([60, 64, 72, 67, 65, 60, 72]);
    expect(Number(selected()[0].getAttribute('y'))).toBeCloseTo(laneY(72, range) - 10);
  });

  it('places the selected note at the playhead with reduced motion too', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const { bars, playheadX, rerender } = setup();
    rerender({ edit: { selected: 4 } });
    const selected = bars().find((b) => b.getAttribute('data-selected') === 'true')!;
    expect(Number(selected.getAttribute('x'))).toBeCloseTo(playheadX());
  });

  it('selects a bar on pointer down', () => {
    const { bars, onSelect, rerender } = setup();
    rerender({});
    fireEvent.pointerDown(bars()[3]);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('draws an edited note at its new pitch, and the range covers low and high', () => {
    const { bars, q, rerender } = setup();
    rerender({ edit: { selected: 0 } });
    const yOf = () => Number(bars()[0].getAttribute('y'));
    const before = yOf();
    const edited = notes.map((n, i) => (i === 1 ? { ...n, midi: 61 } : n));
    rerender({ notes: edited, edit: { selected: 0 } });
    expect(yOf()).toBeLessThan(before);
    expect(yOf()).toBeCloseTo(laneY(61, laneRange([67, 61, 64, 72, 65, 60, 72])) - 10);
    // A lower pitch seen earlier keeps the range wide.
    rerender({ notes: edited, edit: { selected: 0, low: 40 } });
    expect(yOf()).toBeCloseTo(laneY(61, laneRange([40, 72])) - 10);
    expect(q('.pitch-lane__label[data-kind="pitch"]').length).toBeGreaterThan(0);
  });

  it('draws the notes, not the last run, while editing', () => {
    const { controller, bars, rerender } = setup();
    controller.setLane([
      { startQuarter: 0, endQuarter: 1, judgeFromQuarter: 0, judgeToQuarter: 1, midis: [60] },
    ]);
    expect(bars()).toHaveLength(1);
    rerender({});
    expect(bars()).toHaveLength(5);
    expect(bars().every((b) => b.getAttribute('data-status') === 'upcoming')).toBe(true);
  });

  it('passes keys in the lane block to onKeyDown', () => {
    const { q, onKeyDown, rerender } = setup();
    rerender({});
    const block = q('.pitch-lane-block')[0] as HTMLElement;
    expect(block.tabIndex).toBe(-1);
    fireEvent.keyDown(block, { key: 'ArrowRight' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it('returns focus to "Edit in lane" when editing ends with focus in the lane', () => {
    const { rerender } = setup();
    rerender({});
    screen.getByRole('group', { name: 'Edit notes in the lane' }).focus();
    rerender({ edit: null });
    expect(editButton()).toHaveFocus();
  });

  it('leaves focus alone when editing ends with focus elsewhere', () => {
    const { rerender } = setup();
    const outside = document.createElement('button');
    document.body.append(outside);
    rerender({});
    outside.focus();
    rerender({ edit: null });
    expect(outside).toHaveFocus();
    outside.remove();
  });
});
