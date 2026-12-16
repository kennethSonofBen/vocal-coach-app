import { act, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { describe, expect, it } from 'vitest';
import { midiToFrequency } from '../../audio/notes.ts';
import { buildTempoMap } from '../../audio/tempoMap.ts';
import type { Note } from '../../score/types.ts';
import { AdvicePanel } from './AdvicePanel.tsx';
import { createScoringController } from './scoringController.ts';

const IDLE = 'Advice on your singing appears here after a run.';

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

/** 60 BPM, four A4 quarters; the fake player maps context time straight to quarters. */
function setup() {
  const controller = createScoringController({
    getLatencyInputs: () => ({ analysisWindowSec: 0 }),
    getUserOffsetMs: () => 0,
  });
  let renders = 0;
  const { container } = render(
    <Profiler id="advice" onRender={() => renders++}>
      <AdvicePanel controller={controller} />
    </Profiler>,
  );
  const start = () =>
    act(() =>
      controller.startRun({
        player: { positionAtTime: (t) => t },
        notes: [0, 1, 2, 3].map(note),
        map: buildTempoMap([{ startQuarter: 0, bpm: 60 }]),
        rate: 1,
        fromQuarter: 0,
      }),
    );
  /** Sings at `cents` from A4, one frame every 10 ms over the four notes. */
  const sing = (cents: number) =>
    act(() => {
      for (let k = 0; k < 400; k++) {
        controller.addReading({ frequency: midiToFrequency(69 + cents / 100) }, k / 100);
      }
    });
  const stop = () => act(() => controller.endRun(false));
  return { controller, container, start, sing, stop, renders: () => renders };
}

describe('VC-029 AdvicePanel', () => {
  it('is a titled card, not a region, with the idle text before a run', () => {
    const { container } = setup();
    const card = container.querySelector('div.card.advice-card')!;
    expect(card).toBeInTheDocument();
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Advice' })).toHaveClass('card__title');
    expect(card.querySelector('.advice-card__body > p.muted')).toHaveTextContent(IDLE);
    expect(card.querySelector('.advice-list')).toBeNull();
  });

  it('shows the sharp tip after a 4-note run at +39 cents; idle again while running and after clearReport', () => {
    const { controller, container, start, sing, stop } = setup();
    start();
    sing(39);
    stop();
    const items = container.querySelectorAll('.advice-list > li');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-advice', 'sharp');
    expect(items[0]).toHaveTextContent(/^Your notes were 39 cents sharp on average\./);
    expect(screen.queryByText(IDLE)).toBeNull();

    start();
    expect(screen.getByText(IDLE)).toBeInTheDocument();
    expect(container.querySelector('[data-advice]')).toBeNull();
    sing(39);
    stop();
    expect(container.querySelector('[data-advice="sharp"]')).toBeInTheDocument();

    act(() => controller.clearReport());
    expect(screen.getByText(IDLE)).toBeInTheDocument();
    expect(container.querySelector('[data-advice]')).toBeNull();
  });

  it('shows the idle text after a run with nothing scored', () => {
    const { controller, start, stop } = setup();
    start();
    stop();
    expect(controller.getSnapshot().report?.result.scorable).toBe(0);
    expect(screen.getByText(IDLE)).toBeInTheDocument();
  });

  it('does not re-render when readings arrive during a run', () => {
    const { start, sing, stop, renders } = setup();
    start();
    const before = renders();
    sing(0); // judges all four notes and changes live, hits and last
    expect(renders()).toBe(before);
    stop();
    expect(renders()).toBe(before + 1);
    expect(screen.getByText(/^Every note hit/)).toBeInTheDocument();
  });
});
