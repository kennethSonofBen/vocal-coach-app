import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Note } from '../../score/types.ts';
import { createScoringController } from './scoringController.ts';
import { ScoringPanel } from './ScoringPanel.tsx';

const note = (startQuarter: number): Note => ({
  midi: 69,
  startQuarter,
  durationQuarter: 1,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
});

describe('VC-021: scoring card', () => {
  it('titled "This run"; the progress fill follows hitPercent; live pills', () => {
    const controller = createScoringController({
      getLatencyInputs: () => ({ analysisWindowSec: 0 }),
      getUserOffsetMs: () => 0,
    });
    render(<ScoringPanel controller={controller} />);
    const region = screen.getByRole('region', { name: 'Scoring' });
    expect(screen.getByRole('heading', { level: 2, name: 'This run' })).toBeInTheDocument();
    act(() =>
      controller.startRun({
        player: { positionAtTime: (t) => t },
        notes: [0, 1, 2].map(note),
        map: buildTempoMap([{ startQuarter: 0, bpm: 60 }]),
        rate: 1,
        fromQuarter: 0,
      }),
    );
    const fill = () => region.querySelector<HTMLElement>('.progress-bar__fill')!;
    expect(region.querySelector('.progress-bar')).toHaveAttribute('aria-hidden', 'true');
    expect(fill().style.width).toBe('0%');
    const sing = (time: number, frequency: number | null) =>
      act(() => controller.addReading(frequency === null ? null : { frequency }, time));
    sing(0.5, 440);
    expect(screen.getByText('On pitch')).toHaveClass('pill', 'pill--on');
    sing(1.05, 440); // judges note 0: hit
    sing(1.5, null);
    sing(2.05, null); // judges note 1: miss
    expect(screen.getByText('Hits: 1 of 2')).toHaveClass('scoring-card__hits');
    expect(fill().style.width).toBe('50%');
    sing(2.5, 300);
    expect(screen.getByText('Off pitch')).toHaveClass('pill', 'pill--off');
    const settings = region.querySelector('.card__settings')!;
    expect(settings).toContainElement(screen.getByText(/^Last note/));
    expect(settings).toContainElement(screen.getByLabelText('Latency adjustment (ms)'));
  });
});
