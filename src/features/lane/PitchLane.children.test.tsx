import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Measure, Note } from '../../score/types.ts';
import { stubAnimationFrames } from '../../test/animationFrames.ts';
import type { ScoringSnapshot } from '../scoring/scoringController.ts';
import { PitchLane } from './PitchLane.tsx';

const notes: Note[] = [0, 1, 2, 3].map((q) => ({
  midi: 69,
  startQuarter: q,
  durationQuarter: 1,
  measureIndex: 0,
  voice: '1',
  staff: 1,
  chord: false,
  lyrics: [],
}));
const measures: Measure[] = [{ index: 0, number: '1', startQuarter: 0, durationQuarter: 4 }];
const snapshot: ScoringSnapshot = { hits: 0, judged: 0, running: false };
const controller = {
  subscribe: () => () => {},
  getSnapshot: () => snapshot,
  getLane: () => undefined,
  positionAtTime: () => undefined,
};

afterEach(() => vi.unstubAllGlobals());

const renderLane = (children?: React.ReactNode) => {
  stubAnimationFrames();
  return render(
    <PitchLane
      controller={controller}
      notes={notes}
      measures={measures}
      partLabel="Voice"
      getContextTime={() => 0}
    >
      {children}
    </PitchLane>,
  );
};

describe('PitchLane children (VC-027)', () => {
  it('renders children between the lane and the legend', () => {
    const { container } = renderLane(<div data-testid="slot" />);
    const block = container.querySelector('.pitch-lane-block')!;
    expect([...block.children].map((c) => c.className || c.getAttribute('data-testid'))).toEqual([
      'pitch-lane',
      'slot',
      'pitch-lane__legend',
    ]);
  });

  it('without children, the block holds only the lane and the legend', () => {
    const { container } = renderLane();
    const block = container.querySelector('.pitch-lane-block')!;
    expect([...block.children].map((c) => c.className)).toEqual([
      'pitch-lane',
      'pitch-lane__legend',
    ]);
  });
});
