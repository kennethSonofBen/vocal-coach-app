import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import { breathNotes, type BreathPoint } from '../../score/breaths.ts';
import type { Note } from '../../score/types.ts';
import { createScoringController, RUN_END_MARGIN_SEC } from './scoringController.ts';

const note = (midi: number, startQuarter: number, durationQuarter: number): Note => ({
  midi,
  startQuarter,
  durationQuarter,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

/** 60 BPM: 1 quarter = 1 s. Two A4 quarters, judged [0.15, 0.95) and [1.15, 1.95). */
const map = buildTempoMap([{ startQuarter: 0, bpm: 60 }]);
const notes = [note(69, 0, 1), note(69, 1, 1)];

/** Fake player: quarter = context time (from 0), undefined outside [0, 2]. */
const player = {
  positionAtTime: vi.fn((t: number) => (t >= 0 && t <= 2 ? t : undefined)),
};

function setup(latency = { analysisWindowSec: 0 }) {
  let offsetMs = 0;
  const onRunEnd = vi.fn();
  const controller = createScoringController({
    getLatencyInputs: () => latency,
    getUserOffsetMs: () => offsetMs,
    onRunEnd,
  });
  const listener = vi.fn();
  controller.subscribe(listener);
  const start = () => controller.startRun({ player, notes, map, rate: 1, fromQuarter: 0 });
  return { controller, onRunEnd, listener, start, setOffset: (ms: number) => (offsetMs = ms) };
}

const A4 = { frequency: 440 };

// endRun(true) finishes after a grace period (VC-013); `vi.advanceTimersByTime(1000)` ends it.
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('scoringController', () => {
  it('ignores readings and endRun without a run', () => {
    const { controller, onRunEnd, listener } = setup();
    controller.addReading(A4, 0.5);
    controller.endRun(true);
    expect(onRunEnd).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({ hits: 0, judged: 0, running: false });
  });

  it('60 identical on-pitch frames in one target notify at most twice', () => {
    const { controller, listener, start } = setup();
    start();
    listener.mockClear();
    for (let i = 0; i < 60; i++) controller.addReading(A4, 0.15 + (i * 0.8) / 60);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({ live: 'on', running: true, judged: 0 });
    controller.addReading(A4, 1.05); // between windows: judges the first note
    expect(listener).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({ hits: 1, judged: 1, last: 'hit' });
    expect(controller.getSnapshot().live).toBeUndefined();
  });

  it('maps context time minus latency through the player; undefined positions are ignored', () => {
    const { controller, start } = setup({ analysisWindowSec: 0.2 }); // 0.1 s latency
    start();
    controller.addReading(A4, 0.2); // quarter 0.1: settle window
    expect(controller.getSnapshot().live).toBeUndefined();
    controller.addReading(A4, 0.3);
    expect(player.positionAtTime).toHaveBeenLastCalledWith(expect.closeTo(0.2));
    expect(controller.getSnapshot().live).toBe('on');
    controller.addReading(null, 5); // past the end: ignored
    expect(controller.getSnapshot().live).toBe('on');
  });

  it('reads the user offset at each reading', () => {
    const { controller, start, setOffset } = setup();
    start();
    setOffset(300);
    controller.addReading(A4, 0.6);
    expect(player.positionAtTime).toHaveBeenLastCalledWith(expect.closeTo(0.3));
  });

  it('endRun finishes the run, reports the result and keeps the summary', () => {
    const { controller, onRunEnd, start } = setup();
    start();
    controller.addReading(A4, 0.5);
    controller.addReading(null, 1.5);
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    const result = onRunEnd.mock.calls[0][0];
    expect(result).toMatchObject({ hits: 1, scorable: 2, ratio: 0.5, completed: true });
    expect(controller.getSnapshot()).toMatchObject({ running: false, summary: result });
    controller.addReading(A4, 0.5);
    controller.endRun(true);
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    start();
    expect(controller.getSnapshot()).toEqual({ hits: 0, judged: 0, running: true });
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-011 AC controller', () => {
  const linear = () => ({
    positionAtTime: vi.fn((t: number) => (t >= 0 && t <= 4 ? t : undefined)),
  });

  it('AC startRun: fromQuarter excludes earlier notes from the run', () => {
    const onRunEnd = vi.fn();
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
      onRunEnd,
    });
    controller.startRun({ player: linear(), notes, map, rate: 1, fromQuarter: 1 });
    controller.addReading(A4, 0.5); // inside note 0's window, but note 0 is not a target
    controller.addReading(A4, 1.5);
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    expect(onRunEnd.mock.calls[0][0]).toMatchObject({ hits: 1, scorable: 1 });
    expect(onRunEnd.mock.calls[0][0].judgements).toHaveLength(1);
  });

  it('AC startRun: the rate is used for the judged windows', () => {
    // At 60 BPM rate 0.5 a quarter lasts 2 s: settle 0.15 s = 0.075 q, so 0.1 q is judged.
    // At rate 1 settle is 0.15 q, so 0.1 q would be ignored.
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
    });
    controller.startRun({ player: linear(), notes, map, rate: 0.5, fromQuarter: 0 });
    controller.addReading(A4, 0.1);
    expect(controller.getSnapshot().live).toBe('on');
    controller.startRun({ player: linear(), notes, map, rate: 1, fromQuarter: 0 });
    controller.addReading(A4, 0.1);
    expect(controller.getSnapshot().live).toBeUndefined();
  });

  it('AC addReading: uses outputLatency, baseLatency and half the analysis window', () => {
    const p = linear();
    const controller = createScoringController({
      getLatencyInputs: () => ({ outputLatency: 0.05, baseLatency: 0.5, analysisWindowSec: 0.1 }),
      getUserOffsetMs: () => 20,
    });
    controller.startRun({ player: p, notes, map, rate: 1, fromQuarter: 0 });
    controller.addReading(A4, 1);
    // 1 - (0.05 + 0.05 + 0.02)
    expect(p.positionAtTime).toHaveBeenLastCalledWith(expect.closeTo(0.88, 6));
  });

  it('AC addReading: readings whose position is undefined change nothing and notify nobody', () => {
    const { controller, listener, start } = setup();
    start();
    listener.mockClear();
    const before = controller.getSnapshot();
    controller.addReading(A4, -1); // lead-in
    controller.addReading(A4, 10); // past the end
    expect(listener).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toBe(before);
  });

  it('AC addReading: a null reading (silence) counts as an off-pitch frame', () => {
    const { controller, start, onRunEnd } = setup();
    start();
    controller.addReading(null, 0.5);
    expect(controller.getSnapshot().live).toBe('off');
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    expect(onRunEnd.mock.calls[0][0]).toMatchObject({ hits: 0, scorable: 1 });
  });

  it('AC snapshot: identical frames keep the same snapshot object', () => {
    const { controller, start } = setup();
    start();
    controller.addReading(A4, 0.3);
    const snap = controller.getSnapshot();
    for (let i = 0; i < 20; i++) controller.addReading(A4, 0.31 + i * 0.01);
    expect(controller.getSnapshot()).toBe(snap);
  });

  it('AC snapshot: live switches on/off/undefined and each change notifies once', () => {
    const { controller, listener, start } = setup();
    start();
    listener.mockClear();
    controller.addReading(A4, 0.3);
    controller.addReading({ frequency: 466.16 }, 0.4);
    controller.addReading({ frequency: 466.16 }, 0.5);
    controller.addReading(A4, 0.97); // release trim of note 0
    expect(listener).toHaveBeenCalledTimes(3);
    expect(controller.getSnapshot().live).toBeUndefined();
  });

  it('AC snapshot: unsubscribe stops notifications', () => {
    const { controller, start } = setup();
    const other = vi.fn();
    const unsubscribe = controller.subscribe(other);
    unsubscribe();
    start();
    expect(other).not.toHaveBeenCalled();
  });

  it('AC user offset: changing it between two readings of one run applies to the next reading', () => {
    const { controller, start, setOffset } = setup();
    start();
    controller.addReading(A4, 1.5);
    expect(player.positionAtTime).toHaveBeenLastCalledWith(expect.closeTo(1.5));
    setOffset(-200);
    controller.addReading(A4, 1.5);
    expect(player.positionAtTime).toHaveBeenLastCalledWith(expect.closeTo(1.7));
  });

  it('AC endRun(false): stopped run reports only finished notes, completed false', () => {
    const { controller, onRunEnd, start } = setup();
    start();
    controller.addReading(A4, 0.5);
    controller.addReading(A4, 1.5); // note 1 still open when stopped
    controller.endRun(false);
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    expect(onRunEnd.mock.calls[0][0]).toMatchObject({
      hits: 1,
      scorable: 1,
      ratio: 1,
      completed: false,
    });
    expect(controller.getSnapshot()).toMatchObject({ running: false, hits: 1, judged: 1 });
  });

  it('AC endRun: onRunEnd sees the finished snapshot and readings after it are ignored', () => {
    let seen: unknown;
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
      onRunEnd: (result) => (seen = { result, snapshot: controller.getSnapshot() }),
    });
    controller.startRun({ player: linear(), notes, map, rate: 1, fromQuarter: 0 });
    controller.addReading(A4, 0.5);
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    const { result, snapshot } = seen as { result: unknown; snapshot: { summary?: unknown } };
    expect(snapshot.summary).toBe(result);
    const after = controller.getSnapshot();
    controller.addReading(A4, 1.5);
    expect(controller.getSnapshot()).toBe(after);
  });
});

describe('VC-013 grace period after a natural end', () => {
  /** 0.1 s latency (analysis window 0.2 s): grace = 0.1 s + RUN_END_MARGIN_SEC = 0.2 s. */
  const withLatency = () => setup({ analysisWindowSec: 0.2 });

  it('a reading delivered 0.15 s after endRun(true) still counts toward the last note', () => {
    const { controller, onRunEnd, start } = withLatency();
    start();
    controller.addReading(A4, 0.6); // note 0
    controller.endRun(true);
    expect(controller.getSnapshot().running).toBe(true);
    vi.advanceTimersByTime(150);
    controller.addReading(A4, 1.6); // corrected time 1.5: inside the last note
    expect(onRunEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(51); // grace 0.2 s in total
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    expect(onRunEnd.mock.calls[0][0]).toMatchObject({ hits: 2, scorable: 2, completed: true });
    expect(controller.getSnapshot()).toMatchObject({ running: false, hits: 2 });
    vi.advanceTimersByTime(5000);
    controller.endRun(true);
    vi.advanceTimersByTime(5000);
    expect(onRunEnd).toHaveBeenCalledTimes(1);
  });

  it('the grace is latency + margin, at least the margin and capped at 1 s', () => {
    expect(RUN_END_MARGIN_SEC).toBe(0.1);
    const grace = (offsetMs: number) => {
      const { controller, onRunEnd, start, setOffset } = setup();
      setOffset(offsetMs);
      start();
      controller.endRun(true);
      let ms = 0;
      while (onRunEnd.mock.calls.length === 0 && ms < 5000) {
        vi.advanceTimersByTime(10);
        ms += 10;
      }
      return ms;
    };
    expect(grace(0)).toBe(100);
    expect(grace(-200)).toBe(100);
    expect(grace(300)).toBe(400);
    expect(grace(5000)).toBe(1000);
  });

  it('endRun(false) finishes at once', () => {
    const { controller, onRunEnd, start } = withLatency();
    start();
    controller.endRun(false);
    expect(onRunEnd).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ completed: false }));
  });

  it('startRun during the grace finishes the pending run first', () => {
    const order: string[] = [];
    const ctrl = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0.2 }),
      getUserOffsetMs: () => 0,
      onRunEnd: (r) => order.push(`end:${r.completed}:${ctrl.getSnapshot().running}`),
    });
    ctrl.subscribe(() => order.push(`running:${ctrl.getSnapshot().running}`));
    ctrl.startRun({ player, notes, map, rate: 1, fromQuarter: 0 });
    ctrl.endRun(true);
    order.length = 0;
    ctrl.startRun({ player, notes, map, rate: 1, fromQuarter: 0 });
    expect(order).toEqual(['running:false', 'end:true:false', 'running:true']);
    vi.advanceTimersByTime(5000);
    expect(order).toHaveLength(3);
    expect(ctrl.getSnapshot().running).toBe(true);
  });

  it('flush() finishes a pending run at once and does nothing otherwise', () => {
    const { controller, onRunEnd, listener, start } = withLatency();
    controller.flush();
    expect(listener).not.toHaveBeenCalled();
    start();
    controller.flush(); // running, not pending
    expect(controller.getSnapshot().running).toBe(true);
    controller.endRun(true);
    controller.flush();
    expect(onRunEnd).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().running).toBe(false);
    vi.advanceTimersByTime(5000);
    controller.flush();
    expect(onRunEnd).toHaveBeenCalledTimes(1);
  });
});

// Additional acceptance-criterion tests (test-writer).
describe('VC-014 AC startRun: toQuarter', () => {
  it('passes toQuarter on: notes at or after it are not targets', () => {
    const onRunEnd = vi.fn();
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
      onRunEnd,
    });
    const p = { positionAtTime: vi.fn((t: number) => (t >= 0 && t <= 2 ? t : undefined)) };
    controller.startRun({ player: p, notes, map, rate: 1, fromQuarter: 0, toQuarter: 1 });
    controller.addReading(A4, 0.5);
    controller.addReading(A4, 1.5); // inside note 1's window, but note 1 is past the range end
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    expect(onRunEnd.mock.calls[0][0]).toMatchObject({ hits: 1, scorable: 1 });
    expect(onRunEnd.mock.calls[0][0].judgements).toHaveLength(1);
  });
});

describe('VC-022 lane data', () => {
  it('records latency-corrected quarters and fractional MIDI; null readings give null', () => {
    const { controller, start } = setup({ analysisWindowSec: 0.2 }); // 0.1 s latency
    start();
    controller.addReading(A4, 0.5);
    controller.addReading(null, 0.6);
    controller.addReading({ frequency: 466.16 }, 0.7);
    controller.addReading(A4, 5); // position undefined: not recorded
    const trace = controller.getLane()!.trace;
    expect(trace).toHaveLength(3);
    expect(trace[0]).toEqual({ quarter: expect.closeTo(0.4), midi: 69 });
    expect(trace[1]).toEqual({ quarter: expect.closeTo(0.5), midi: null });
    expect(trace[2]).toEqual({ quarter: expect.closeTo(0.6), midi: expect.closeTo(70, 3) });
  });

  it('drops points more than 16 quarters behind the newest', () => {
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
    });
    controller.startRun({
      player: { positionAtTime: (t) => t },
      notes,
      map,
      rate: 1,
      fromQuarter: 0,
    });
    for (const t of [0, 1, 16, 17, 18])
      // 18 drops 0 and 1
      controller.addReading(A4, t);
    expect(controller.getLane()!.trace.map((p) => p.quarter)).toEqual([16, 17, 18]);
    controller.addReading(A4, 33);
    expect(controller.getLane()!.trace.map((p) => p.quarter)).toEqual([17, 18, 33]);
  });

  it('getLane: undefined before the first run, kept after it, replaced by the next run', () => {
    const { controller, start } = setup();
    expect(controller.getLane()).toBeUndefined();
    start();
    const first = controller.getLane()!;
    expect(first).toMatchObject({ fromQuarter: 0, running: true, trace: [] });
    expect(first.targets).toHaveLength(2);
    controller.addReading(A4, 0.5);
    controller.addReading(null, 1.05); // judges target 0 as hit
    expect(first.judgements.get(0)).toBe(true);
    controller.addReading(null, 1.5);
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    const ended = controller.getLane()!;
    expect(ended).toBe(first);
    expect(ended.running).toBe(false);
    expect([...ended.judgements]).toEqual([
      [0, true],
      [1, false],
    ]);
    expect(ended.trace).toHaveLength(3);
    start();
    const next = controller.getLane()!;
    expect(next).not.toBe(first);
    expect(next).toMatchObject({ running: true, trace: [] });
    expect(next.judgements.size).toBe(0);
  });

  it('positionAtTime: the player position without latency, undefined with no run', () => {
    const { controller, start } = setup({ analysisWindowSec: 0.2 });
    expect(controller.positionAtTime(0.5)).toBeUndefined();
    start();
    expect(controller.positionAtTime(0.5)).toBe(0.5);
    controller.endRun(false);
    expect(controller.positionAtTime(0.5)).toBeUndefined();
  });

  it('clearLane makes getLane undefined; the snapshot is unchanged', () => {
    const { controller, start } = setup();
    start();
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    const snap = controller.getSnapshot();
    controller.clearLane();
    expect(controller.getLane()).toBeUndefined();
    expect(controller.getSnapshot()).toBe(snap);
  });

  it('clearLane with a lane notifies every subscriber once and keeps the snapshot (VC-034)', () => {
    const { controller, listener, start } = setup();
    const other = vi.fn();
    controller.subscribe(other);
    start();
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    const snap = controller.getSnapshot();
    listener.mockClear();
    other.mockClear();
    controller.clearLane();
    expect(controller.getLane()).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toBe(snap);
  });

  it('clearLane without a lane notifies no subscriber (VC-034)', () => {
    const { controller, listener, start } = setup();
    controller.clearLane();
    expect(listener).not.toHaveBeenCalled();
    start();
    controller.endRun(false);
    controller.clearLane();
    listener.mockClear();
    controller.clearLane();
    expect(controller.getLane()).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('VC-023: run report', () => {
  it('a stopped run sets report with report.result === summary and the run targets', () => {
    const { controller, start } = setup();
    start();
    expect(controller.getSnapshot().report).toBeUndefined();
    controller.addReading(A4, 0.5);
    controller.addReading(null, 1.05);
    controller.endRun(false);
    const snap = controller.getSnapshot();
    expect(snap.report).toBeDefined();
    expect(snap.report!.result).toBe(snap.summary);
    expect(snap.report!.targets.map((t) => t.startQuarter)).toEqual([0, 1]);
    expect(snap.report!.fromQuarter).toBe(0);
    expect(snap.report!.toQuarter).toBeUndefined();
    expect(snap.report!.result.completed).toBe(false);
  });

  it('a completed run sets the report after the grace period, not before', () => {
    const { controller, start } = setup({ analysisWindowSec: 0.2 });
    start();
    controller.addReading(A4, 0.6);
    controller.endRun(true);
    expect(controller.getSnapshot().report).toBeUndefined();
    vi.advanceTimersByTime(1000);
    const snap = controller.getSnapshot();
    expect(snap.report!.result).toBe(snap.summary);
    expect(snap.report!.result.completed).toBe(true);
  });

  it('a bar-range run keeps only that range in report.targets', () => {
    const { controller } = setup();
    const four = [0, 1, 2, 3].map((q) => ({ ...notes[0], startQuarter: q }));
    controller.startRun({ player, notes: four, map, rate: 1, fromQuarter: 1, toQuarter: 3 });
    controller.endRun(false);
    const report = controller.getSnapshot().report!;
    expect(report.targets.map((t) => t.startQuarter)).toEqual([1, 2]);
    expect(report).toMatchObject({ fromQuarter: 1, toQuarter: 3 });
  });

  it('startRun drops the report', () => {
    const { controller, start } = setup();
    start();
    controller.endRun(false);
    expect(controller.getSnapshot().report).toBeDefined();
    start();
    expect(controller.getSnapshot().report).toBeUndefined();
    expect('report' in controller.getSnapshot()).toBe(false);
  });

  it('clearReport drops only the report and notifies; without a report it does nothing', () => {
    const { controller, listener, start } = setup();
    controller.clearReport();
    expect(listener).not.toHaveBeenCalled();
    start();
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    const before = controller.getSnapshot();
    const lane = controller.getLane();
    listener.mockClear();
    controller.clearReport();
    expect(listener).toHaveBeenCalledTimes(1);
    const after = controller.getSnapshot();
    expect(after.report).toBeUndefined();
    expect(after.summary).toBe(before.summary);
    expect(after).toMatchObject({ hits: before.hits, judged: before.judged, running: false });
    expect(controller.getLane()).toBe(lane);
    listener.mockClear();
    controller.clearReport();
    expect(listener).not.toHaveBeenCalled();
  });

  it('clearLane keeps the report', () => {
    const { controller, start } = setup();
    start();
    controller.endRun(false);
    const report = controller.getSnapshot().report;
    controller.clearLane();
    expect(controller.getSnapshot().report).toBe(report);
  });
});

describe('VC-029: run performance', () => {
  const longRun = () => {
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
    });
    const longPlayer = { positionAtTime: (t: number) => t };
    controller.startRun({ player: longPlayer, notes, map, rate: 1, fromQuarter: 0 });
    return controller;
  };

  it('keeps an unpruned trace; the lane trace is still pruned to 16 quarters', () => {
    const controller = longRun();
    for (const t of [0.5, 1, 16, 17, 18, 33]) controller.addReading(A4, t);
    controller.addReading(null, 34);
    controller.endRun(false);
    const performance = controller.getSnapshot().report!.performance!;
    expect(performance.trace[0]).toEqual({ quarter: 0.5, midi: 69 });
    expect(performance.trace.map((p) => p.quarter)).toEqual([0.5, 1, 16, 17, 18, 33, 34]);
    expect(performance.trace[6].midi).toBeNull();
    const laneQuarters = controller.getLane()!.trace.map((p) => p.quarter);
    expect(laneQuarters).not.toContain(0.5);
    expect(laneQuarters).toEqual([18, 33, 34]);
  });

  it('carries the map and rate given to startRun (the same objects)', () => {
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
    });
    const ownMap = buildTempoMap([{ startQuarter: 0, bpm: 90 }]);
    controller.startRun({ player, notes, map: ownMap, rate: 0.75, fromQuarter: 0 });
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    const performance = controller.getSnapshot().report!.performance!;
    expect(performance.map).toBe(ownMap);
    expect(performance.rate).toBe(0.75);
  });

  it('a stopped run and a completed run (after the grace period) both carry performance', () => {
    const { controller, start } = setup();
    start();
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    expect(controller.getSnapshot().report!.performance!.trace).toHaveLength(1);

    start();
    controller.addReading(A4, 0.5);
    controller.addReading(A4, 1.5);
    controller.endRun(true);
    expect(controller.getSnapshot().report).toBeUndefined();
    vi.advanceTimersByTime(1000);
    const report = controller.getSnapshot().report!;
    expect(report.result.completed).toBe(true);
    expect(report.performance!.trace.map((p) => p.quarter)).toEqual([0.5, 1.5]);
  });

  it('startRun drops the report and starts an empty trace', () => {
    const { controller, start } = setup();
    start();
    controller.addReading(A4, 0.5);
    controller.endRun(false);
    start();
    expect(controller.getSnapshot().report).toBeUndefined();
    controller.endRun(false);
    expect(controller.getSnapshot().report!.performance!.trace).toEqual([]);
  });

  it('readings that do not change the shown values do not notify', () => {
    const { controller, listener, start } = setup();
    start();
    controller.addReading(A4, 0.2);
    listener.mockClear();
    for (let i = 0; i < 30; i++) controller.addReading(A4, 0.25 + i * 0.02);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('VC-039 breaths: scoring the notes with the breath cut out', () => {
  // A breath taken from the first quarter: 0.5–1 (half the note, as for a phrase breath).
  const breath: BreathPoint = {
    fromQuarter: 0.5,
    toQuarter: 1,
    source: 'phrase',
    afterSyllable: -1,
    cueFromQuarter: -0.5,
    cueToQuarter: 1,
  };

  /** Sings A4 except during the breath, where it is silent; returns the finished snapshot. */
  function singWithBreath(scored: Note[]) {
    const { controller } = setup();
    controller.startRun({ player, notes: scored, map, rate: 1, fromQuarter: 0 });
    for (let t = 0; t < 2; t += 0.02) {
      const inBreath = t >= breath.fromQuarter && t < breath.toQuarter;
      controller.addReading(inBreath ? null : A4, t);
    }
    controller.endRun(true);
    vi.advanceTimersByTime(1000);
    return controller.getSnapshot();
  }

  it('breathing in the gap costs no hit with the shortened notes', () => {
    const shortened = breathNotes(notes, [breath]);
    expect(shortened.map((n) => n.durationQuarter)).toEqual([0.5, 1]);
    expect(singWithBreath(shortened)).toMatchObject({ hits: 2, judged: 2 });
  });

  it('(the full-length notes would have cost the first note)', () => {
    expect(singWithBreath(notes)).toMatchObject({ hits: 1, judged: 2 });
  });
});
