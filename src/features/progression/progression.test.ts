import { describe, expect, it } from 'vitest';
import {
  ADVANCE_THRESHOLD,
  applyRun,
  initialProgress,
  nextStepText,
  PROGRESSION_RAMP_SEC,
  PROGRESSION_STAGES,
  stageGains,
} from './progression.ts';

const run = (ratio: number, completed = true, scorable = 10) => ({ ratio, completed, scorable });

describe('progression', () => {
  it('has five stages, a 0.8 threshold and a 1 s ramp', () => {
    expect(PROGRESSION_STAGES).toEqual([
      { minePercent: 100, accompanimentPercent: 0 },
      { minePercent: 100, accompanimentPercent: 25 },
      { minePercent: 100, accompanimentPercent: 50 },
      { minePercent: 100, accompanimentPercent: 100 },
      { minePercent: 0, accompanimentPercent: 100 },
    ]);
    expect(ADVANCE_THRESHOLD).toBe(0.8);
    expect(PROGRESSION_RAMP_SEC).toBe(1);
    expect(initialProgress()).toEqual({ stage: 0 });
  });

  it('a completed run at 0.8 advances; 0.79 does not, and never goes back', () => {
    const start = { stage: 1, lastRatio: 0.5 };
    expect(applyRun(start, run(0.8))).toEqual({
      progress: { stage: 2, lastRatio: 0.8 },
      advanced: true,
    });
    expect(applyRun(start, run(0.79))).toEqual({
      progress: { stage: 1, lastRatio: 0.79 },
      advanced: false,
    });
    expect(applyRun(start, run(0)).progress.stage).toBe(1);
    expect(start).toEqual({ stage: 1, lastRatio: 0.5 });
  });

  it('stopped runs and runs with nothing scorable are ignored', () => {
    const start = Object.freeze({ stage: 2, lastRatio: 0.6 });
    for (const result of [run(1, false), run(0, true, 0)]) {
      const next = applyRun(start, result);
      expect(next).toEqual({ progress: start, advanced: false });
      expect(next.progress).not.toBe(start);
    }
  });

  it('stays at the last stage on a passing run', () => {
    expect(applyRun({ stage: 4 }, run(1))).toEqual({
      progress: { stage: 4, lastRatio: 1 },
      advanced: false,
    });
  });

  it('stageGains gives 0..1 gains and clamps the stage', () => {
    expect(stageGains(1)).toEqual({ mine: 1, accompaniment: 0.25 });
    expect(stageGains(4)).toEqual({ mine: 0, accompaniment: 1 });
    expect(stageGains(-3)).toEqual({ mine: 1, accompaniment: 0 });
    expect(stageGains(99)).toEqual({ mine: 0, accompaniment: 1 });
  });

  it('nextStepText names the next step', () => {
    const lead = 'Hit at least 80% of your notes in a complete run to';
    expect(nextStepText({ stage: 0 })).toBe(`${lead} raise the accompaniment to 25%.`);
    expect(nextStepText({ stage: 1 })).toBe(`${lead} raise the accompaniment to 50%.`);
    expect(nextStepText({ stage: 2 })).toBe(`${lead} raise the accompaniment to 100%.`);
    expect(nextStepText({ stage: 3 })).toBe(`${lead} mute your part.`);
    expect(nextStepText({ stage: 4 })).toBe(
      'Final stage: your part is muted. Sing with the accompaniment only.',
    );
  });

  it('AC applyRun: never mutates a (frozen) input, also when advancing or failing', () => {
    const start = Object.freeze({ stage: 0 });
    const passed = applyRun(start, run(0.95));
    expect(passed).toEqual({ progress: { stage: 1, lastRatio: 0.95 }, advanced: true });
    expect(passed.progress).not.toBe(start);
    expect(applyRun(start, run(0.2)).progress).not.toBe(start);
    expect(start).toEqual({ stage: 0 });
  });

  it('AC applyRun: five passing runs climb one stage each and stop at the last', () => {
    let progress = initialProgress();
    const advanced: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      const next = applyRun(progress, run(1));
      advanced.push(next.advanced);
      progress = next.progress;
    }
    expect(advanced).toEqual([true, true, true, true, false, false]);
    expect(progress.stage).toBe(PROGRESSION_STAGES.length - 1);
  });

  it('AC applyRun: a failing run after passing ones never moves back', () => {
    const atThree = { stage: 3, lastRatio: 1 };
    expect(applyRun(atThree, run(0)).progress).toEqual({ stage: 3, lastRatio: 0 });
  });

  it('AC stageGains: every stage is within 0..1 and matches the stage table', () => {
    expect([0, 1, 2, 3, 4].map(stageGains)).toEqual([
      { mine: 1, accompaniment: 0 },
      { mine: 1, accompaniment: 0.25 },
      { mine: 1, accompaniment: 0.5 },
      { mine: 1, accompaniment: 1 },
      { mine: 0, accompaniment: 1 },
    ]);
  });
});
