import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Measure, Note } from '../../score/types.ts';
import { createScoringController } from './scoringController.ts';
import { ScoringPanel } from './ScoringPanel.tsx';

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

/** Bars of four quarters numbered "1", "2", … */
const bars = (count: number): Measure[] =>
  Array.from({ length: count }, (_, i) => ({
    index: i,
    number: String(i + 1),
    startQuarter: i * 4,
    durationQuarter: 4,
  }));

/** 60 BPM, `count` A4 quarters; the fake player maps context time straight to quarters. */
function setup(
  options: {
    count?: number;
    measures?: Measure[];
    onLoopBars?: (range: { from: string; to: string }) => void;
  } = {},
) {
  // An explicit `undefined` means "no prop", so `in` is checked rather than defaults.
  const count = options.count ?? 4;
  const measures = 'measures' in options ? options.measures : bars(1);
  const onLoopBars = 'onLoopBars' in options ? options.onLoopBars : vi.fn();
  const controller = createScoringController({
    getLatencyInputs: () => ({ analysisWindowSec: 0 }),
    getUserOffsetMs: () => 0,
  });
  render(<ScoringPanel controller={controller} measures={measures} onLoopBars={onLoopBars} />);
  const start = () =>
    act(() =>
      controller.startRun({
        player: { positionAtTime: (t) => t },
        notes: Array.from({ length: count }, (_, q) => note(69, q)),
        map: buildTempoMap([{ startQuarter: 0, bpm: 60 }]),
        rate: 1,
        fromQuarter: 0,
      }),
    );
  /** Sings each listed target (index → frequency or null for silence), then ends the run. */
  const run = (sung: (number | null)[], completed = true) => {
    start();
    act(() => {
      sung.forEach((f, i) => controller.addReading(f === null ? null : { frequency: f }, i + 0.5));
      controller.endRun(completed);
      controller.flush();
    });
  };
  return { controller, start, run, onLoopBars };
}

const block = () => document.querySelector('.run-summary');
const cells = () => [...document.querySelectorAll('.run-strip__note')];
const statuses = () => cells().map((c) => c.getAttribute('data-status'));

describe('VC-023: ScoringPanel run summary', () => {
  it('a missed run: percent, miss cells with bars, strip name and "Loop bar 1"', () => {
    const { run, onLoopBars } = setup();
    run([300, 300, 300, 300]);
    expect(screen.getByText('Run complete: 0 of 4 notes hit (0%)')).toBeInTheDocument();
    const percent = document.querySelector('.run-summary__percent')!;
    expect(percent).toHaveTextContent('0% hit');
    expect(percent).toHaveAttribute('aria-hidden', 'true');
    expect(statuses()).toEqual(['miss', 'miss', 'miss', 'miss']);
    expect(cells().every((c) => c.getAttribute('data-bar') === '1')).toBe(true);
    expect(cells().every((c) => c.textContent === '')).toBe(true);
    expect(cells()[0]).toHaveAttribute('title', 'Bar 1: A4, missed');
    const strip = screen.getByRole('img', { name: 'Note by note: 0 hit, 4 missed' });
    expect(strip).not.toHaveAttribute('data-dense');
    const button = screen.getByRole('button', { name: 'Loop bar 1' });
    fireEvent.click(button);
    expect(onLoopBars).toHaveBeenCalledExactlyOnceWith({ from: '1', to: '1' });
  });

  it('the block sits in the status slot, in order: percent, strip, action row', () => {
    const { run } = setup();
    run([440, 300, 440, 440]);
    const slot = document.querySelector('.scoring-card__status')!;
    expect(slot).toContainElement(block() as HTMLElement);
    expect([...block()!.children].map((c) => c.className)).toEqual([
      'run-summary__percent',
      'run-strip',
      'run-summary__action',
    ]);
    expect(block()).toHaveTextContent('75% hit');
  });

  it('an all-hit run shows "100% hit" and "No missed bars"', () => {
    const { run } = setup();
    run([440, 440, 440, 440]);
    expect(document.querySelector('.run-summary__percent')).toHaveTextContent('100% hit');
    expect(statuses()).toEqual(['hit', 'hit', 'hit', 'hit']);
    expect(screen.getByText('No missed bars')).toHaveClass('muted');
    expect(screen.queryByRole('button', { name: /^Loop/ })).toBeNull();
  });

  it('a stopped run marks the rest unscored and names them', () => {
    const { run } = setup();
    run([440, 300, null], false); // the silent frame in target 2 judges target 1
    expect(statuses()).toEqual(['hit', 'miss', 'unscored', 'unscored']);
    expect(
      screen.getByRole('img', { name: 'Note by note: 1 hit, 1 missed, 2 not scored' }),
    ).toBeInTheDocument();
    expect(cells()[3]).toHaveAttribute('title', 'Bar 1: A4, not scored');
  });

  it('misses across bars give "Loop bars 2–3"', () => {
    const { run, onLoopBars } = setup({ count: 12, measures: bars(3) });
    run([440, 440, 440, 440, 440, 300, 440, 440, 440, 440, 300, 440]);
    expect(cells().map((c) => c.getAttribute('data-bar'))).toEqual(
      ['1', '2', '3'].flatMap((b) => [b, b, b, b]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Loop bars 2–3' }));
    expect(onLoopBars).toHaveBeenCalledWith({ from: '2', to: '3' });
  });

  it('sets data-dense above 48 notes only', () => {
    const { run } = setup({ count: 49, measures: bars(13) });
    run(Array.from({ length: 49 }, () => 440));
    expect(cells()).toHaveLength(49);
    expect(screen.getByRole('img')).toHaveAttribute('data-dense', 'true');
  });

  it('48 notes are not dense', () => {
    const { run } = setup({ count: 48, measures: bars(12) });
    run(Array.from({ length: 48 }, () => 440));
    expect(screen.getByRole('img')).not.toHaveAttribute('data-dense');
  });

  it('no block when nothing was scored, or while running', () => {
    const { run, start } = setup();
    run([]);
    expect(screen.getByText('No notes scored. Was the microphone on?')).toBeInTheDocument();
    expect(block()).toBeNull();
    run([300, 300, 300, 300]);
    expect(block()).not.toBeNull();
    start();
    expect(block()).toBeNull();
    expect(screen.getByText('Hits: 0 of 0')).toBeInTheDocument();
  });

  it('without onLoopBars, the action row is there but empty after a missed run', () => {
    const { run } = setup({ onLoopBars: undefined });
    run([300, 440, 440, 440]);
    const action = document.querySelector('.run-summary__action')!;
    expect(action).toBeInTheDocument();
    expect(action).toBeEmptyDOMElement();
  });

  it('without measures, cells have no bar and the action row is empty after a miss', () => {
    const { run } = setup({ measures: undefined });
    run([300, 440, 440, 440]);
    expect(cells()[0]).not.toHaveAttribute('data-bar');
    expect(document.querySelector('.run-summary__action')).toBeEmptyDOMElement();
  });

  it('clearReport removes the block but keeps the summary line', () => {
    const { run, controller } = setup();
    run([300, 300, 300, 300]);
    act(() => controller.clearReport());
    expect(block()).toBeNull();
    expect(screen.getByText('Run complete: 0 of 4 notes hit (0%)')).toBeInTheDocument();
  });
});
