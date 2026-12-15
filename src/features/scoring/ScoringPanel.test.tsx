import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Note } from '../../score/types.ts';
import { createScoringController } from './scoringController.ts';
import { ScoringPanel } from './ScoringPanel.tsx';
import type { ScoringSnapshot } from './scoringController.ts';
import type { RunResult } from '../../audio/scoring.ts';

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

/** 60 BPM, five A4 quarters; the fake player maps context time straight to quarters. */
function setup() {
  const controller = createScoringController({
    getLatencyInputs: () => ({ analysisWindowSec: 0 }),
    getUserOffsetMs: () => 0,
  });
  const onOffset = vi.fn();
  render(<ScoringPanel controller={controller} onUserOffsetMsChange={onOffset} />);
  const start = () =>
    act(() =>
      controller.startRun({
        player: { positionAtTime: (t) => t },
        notes: [0, 1, 2, 3, 4].map((q) => note(69, q)),
        map: buildTempoMap([{ startQuarter: 0, bpm: 60 }]),
        rate: 1,
        fromQuarter: 0,
      }),
    );
  const sing = (time: number, frequency: number | null) =>
    act(() => controller.addReading(frequency === null ? null : { frequency }, time));
  // flush(): a natural end otherwise finishes after a grace period (VC-013).
  const end = (completed: boolean) =>
    act(() => {
      controller.endRun(completed);
      controller.flush();
    });
  return { onOffset, start, sing, end };
}

const region = () => screen.getByRole('region', { name: 'Scoring' });

describe('ScoringPanel', () => {
  it('invites a run before any run', () => {
    setup();
    expect(region()).toHaveTextContent('Play with the microphone on to be scored.');
  });

  it('shows hits, the live line and the last note while running', () => {
    const { start, sing } = setup();
    start();
    expect(region()).toHaveTextContent('Hits: 0 of 0');
    expect(region().querySelector('[data-live]')).toBeNull();
    sing(0.5, 440);
    expect(screen.getByText('On pitch')).toHaveAttribute('data-live', 'on');
    sing(0.6, 300);
    expect(screen.getByText('Off pitch')).toHaveAttribute('data-live', 'off');
    sing(1.05, 440); // between windows: judges note 0, 1 on and 1 off → hit
    expect(region()).toHaveTextContent('Hits: 1 of 1');
    expect(region()).toHaveTextContent('Last note: Hit');
    sing(1.5, null);
    sing(2.05, null); // judges note 1: miss
    expect(region()).toHaveTextContent('Hits: 1 of 2');
    expect(region()).toHaveTextContent('Last note: Miss');
  });

  it('shows a polite summary after a stopped or completed run, until the next run', () => {
    const { start, sing, end } = setup();
    start();
    for (const t of [0.5, 1.5, 2.5, 3.5, 4.5]) sing(t, t === 4.5 ? null : 440);
    end(false);
    const summary = screen.getByText('Run stopped: 4 of 4 notes hit (100%)');
    expect(summary.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByText('Play with the microphone on to be scored.')).toBeNull();
    start();
    expect(screen.queryByText(/^Run /)).toBeNull();
    for (const t of [0.5, 1.5, 2.5, 3.5, 4.5]) sing(t, t === 4.5 ? null : 440);
    end(true);
    expect(screen.getByText('Run complete: 4 of 5 notes hit (80%)')).toBeInTheDocument();
    start();
    end(true);
    expect(screen.getByText('No notes scored. Was the microphone on?')).toBeInTheDocument();
  });

  it('has a latency adjustment input that reports its value', () => {
    const { onOffset } = setup();
    const input = screen.getByLabelText('Latency adjustment (ms)');
    expect(input).toHaveValue(0);
    expect(input).toHaveAttribute('min', '-200');
    expect(input).toHaveAttribute('max', '500');
    expect(input).toHaveAttribute('step', '10');
    fireEvent.change(input, { target: { value: '120' } });
    expect(onOffset).toHaveBeenLastCalledWith(120);
  });
});

// Additional acceptance-criterion tests (test-writer), driving the panel with a hand-set snapshot.

function fakeController(initial: ScoringSnapshot) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    set: (next: ScoringSnapshot) =>
      act(() => {
        snapshot = next;
        listeners.forEach((l) => l());
      }),
  };
}

const result = (hits: number, scorable: number, completed: boolean): RunResult => ({
  hits,
  scorable,
  ratio: scorable === 0 ? 0 : hits / scorable,
  completed,
  judgements: [],
});

describe('VC-011 AC ScoringPanel', () => {
  it('AC running: "Hits: 3 of 5", live line with data-live, last note; no invite or summary', () => {
    const c = fakeController({ hits: 3, judged: 5, live: 'off', last: 'miss', running: true });
    render(<ScoringPanel controller={c} />);
    expect(region()).toHaveTextContent('Hits: 3 of 5');
    expect(screen.getByText('Off pitch')).toHaveAttribute('data-live', 'off');
    expect(region()).toHaveTextContent('Last note: Miss');
    expect(screen.queryByText('Play with the microphone on to be scored.')).toBeNull();
    expect(screen.queryByText(/^Run /)).toBeNull();
    c.set({ hits: 4, judged: 6, live: 'on', last: 'hit', running: true });
    expect(screen.getByText('On pitch')).toHaveAttribute('data-live', 'on');
    expect(region()).toHaveTextContent('Last note: Hit');
    c.set({ hits: 4, judged: 6, last: 'hit', running: true });
    expect(region().querySelector('[data-live]')).toBeNull();
    expect(screen.queryByText(/pitch$/)).toBeNull();
  });

  it('AC running: no "Last note" line before the first judgement', () => {
    const c = fakeController({ hits: 0, judged: 0, running: true });
    render(<ScoringPanel controller={c} />);
    expect(screen.queryByText(/Last note/)).toBeNull();
  });

  it('AC summary: spec texts for complete, stopped and empty runs', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false, summary: result(12, 15, true) });
    render(<ScoringPanel controller={c} />);
    expect(screen.getByText('Run complete: 12 of 15 notes hit (80%)')).toBeInTheDocument();
    c.set({ hits: 4, judged: 5, running: false, summary: result(4, 5, false) });
    expect(screen.getByText('Run stopped: 4 of 5 notes hit (80%)')).toBeInTheDocument();
    c.set({ hits: 0, judged: 0, running: false, summary: result(0, 0, true) });
    expect(screen.getByText('No notes scored. Was the microphone on?')).toBeInTheDocument();
    c.set({ hits: 0, judged: 0, running: false, summary: result(0, 0, false) });
    expect(screen.getByText('No notes scored. Was the microphone on?')).toBeInTheDocument();
  });

  it('AC summary: percentage is a whole number (2 of 3 → 67%)', () => {
    const c = fakeController({ hits: 2, judged: 3, running: false, summary: result(2, 3, true) });
    render(<ScoringPanel controller={c} />);
    expect(screen.getByText('Run complete: 2 of 3 notes hit (67%)')).toBeInTheDocument();
  });

  it('AC summary: inside an aria-live="polite" region; the live line is not', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false, summary: result(1, 1, true) });
    render(<ScoringPanel controller={c} />);
    const summary = screen.getByText('Run complete: 1 of 1 notes hit (100%)');
    expect(summary.closest('[aria-live="polite"]')).not.toBeNull();
    c.set({ hits: 0, judged: 0, live: 'on', running: true });
    const live = screen.getByText('On pitch');
    expect(live.closest('[aria-live]')).toBeNull();
    expect(screen.getByText('Hits: 0 of 0').closest('[aria-live]')).toBeNull();
  });

  it('AC latency input: default 0, negative values and clamping to -200..500', () => {
    const onChange = vi.fn();
    const c = fakeController({ hits: 0, judged: 0, running: false });
    render(<ScoringPanel controller={c} onUserOffsetMsChange={onChange} />);
    const input = screen.getByRole('spinbutton', { name: 'Latency adjustment (ms)' });
    expect(input).toHaveValue(0);
    fireEvent.change(input, { target: { value: '-150' } });
    expect(onChange).toHaveBeenLastCalledWith(-150);
    fireEvent.change(input, { target: { value: '900' } });
    expect(onChange).toHaveBeenLastCalledWith(500);
    fireEvent.change(input, { target: { value: '-900' } });
    expect(onChange).toHaveBeenLastCalledWith(-200);
    onChange.mockClear();
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('VC-013 AC ScoringPanel userOffsetMs prop', () => {
  it('the input starts from userOffsetMs, and partial input such as "-" still works', () => {
    const onChange = vi.fn();
    const c = fakeController({ hits: 0, judged: 0, running: false });
    render(<ScoringPanel controller={c} userOffsetMs={120} onUserOffsetMsChange={onChange} />);
    const input = screen.getByRole('spinbutton', { name: 'Latency adjustment (ms)' });
    expect(input).toHaveValue(120);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '-80' } });
    expect(onChange).toHaveBeenLastCalledWith(-80);
    expect(input).toHaveValue(-80);
  });

  it('a negative userOffsetMs is shown as is', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    render(<ScoringPanel controller={c} userOffsetMs={-150} />);
    expect(screen.getByRole('spinbutton', { name: 'Latency adjustment (ms)' })).toHaveValue(-150);
  });
});

describe('VC-025 ScoringPanel reserved slots', () => {
  it('while running, the live slot is rendered with no [data-live] until a judgement sets live', () => {
    const c = fakeController({ hits: 0, judged: 0, running: true });
    render(<ScoringPanel controller={c} />);
    const slot = region().querySelector('.scoring-card__live');
    expect(slot).not.toBeNull();
    expect(slot).toBeEmptyDOMElement();
    expect(region().querySelector('[data-live]')).toBeNull();
    c.set({ hits: 0, judged: 0, live: 'on', running: true });
    expect(region().querySelector('.scoring-card__live')).toContainElement(
      screen.getByText('On pitch'),
    );
    c.set({ hits: 1, judged: 1, last: 'hit', running: true });
    expect(region().querySelector('.scoring-card__live')).toBeEmptyDOMElement();
  });

  it('the status block and the run line are rendered in idle, running and summary states', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    render(<ScoringPanel controller={c} />);
    const slots = () => ({
      status: region().querySelector('.scoring-card__status'),
      runLine: region().querySelector('.card__settings > .scoring-card__run-line'),
    });
    expect(slots().status).toHaveTextContent('Play with the microphone on to be scored.');
    expect(slots().runLine).not.toBeNull();
    expect(slots().runLine).toHaveTextContent(/^$/);
    c.set({ hits: 1, judged: 1, last: 'hit', running: true });
    expect(slots().status).toHaveTextContent('Hits: 1 of 1');
    expect(slots().runLine).toHaveTextContent('Last note: Hit');
    c.set({ hits: 1, judged: 1, running: false, summary: result(1, 1, true) });
    expect(slots().status).not.toBeNull();
    expect(slots().status).toBeEmptyDOMElement();
    expect(slots().runLine).toHaveTextContent('Run complete: 1 of 1 notes hit (100%)');
    expect(slots().runLine!.querySelector('[aria-live="polite"]')).toHaveTextContent(
      'Run complete: 1 of 1 notes hit (100%)',
    );
  });
});

describe('VC-024 ScoringPanel prop sync and children', () => {
  const input = () => screen.getByRole('spinbutton', { name: 'Latency adjustment (ms)' });

  it('a changed userOffsetMs prop (0 → 120) is shown in the input', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    const { rerender } = render(<ScoringPanel controller={c} userOffsetMs={0} />);
    expect(input()).toHaveValue(0);
    rerender(<ScoringPanel controller={c} userOffsetMs={120} />);
    expect(input()).toHaveValue(120);
  });

  it('partial input ("-", empty) is kept while the prop does not change', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    const { rerender } = render(<ScoringPanel controller={c} userOffsetMs={30} />);
    fireEvent.change(input(), { target: { value: '' } });
    rerender(<ScoringPanel controller={c} userOffsetMs={30} />);
    expect(input()).toHaveValue(null);
    rerender(<ScoringPanel controller={c} userOffsetMs={40} />);
    expect(input()).toHaveValue(40);
  });

  it('a clamped value coming back as the prop replaces the typed text (900 → 500)', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    function Holder() {
      const [ms, setMs] = useState(0);
      return <ScoringPanel controller={c} userOffsetMs={ms} onUserOffsetMsChange={setMs} />;
    }
    render(<Holder />);
    fireEvent.change(input(), { target: { value: '900' } });
    expect(input()).toHaveValue(500);
    fireEvent.change(input(), { target: { value: '-80' } });
    expect(input()).toHaveValue(-80);
  });

  it('children are the last item of the settings row', () => {
    const c = fakeController({ hits: 0, judged: 0, running: false });
    render(
      <ScoringPanel controller={c}>
        <div data-testid="extra" />
      </ScoringPanel>,
    );
    const settings = region().querySelector('.card__settings')!;
    expect(settings.lastElementChild).toBe(screen.getByTestId('extra'));
    expect(settings.querySelector(':scope > .scoring-card__run-line')).not.toBeNull();
  });
});
