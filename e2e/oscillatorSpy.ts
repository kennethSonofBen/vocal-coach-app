import type { Page } from '@playwright/test';

export interface Recorded {
  frequency: number;
  /** Oscillator waveform when start() was called. */
  type: string;
  /** AudioContext time passed to start(). */
  when: number;
  /** performance.now() when start() was called. */
  calledAt: number;
}

// Runs in the page before the app: records every oscillator's frequency and start() call.
// Written against `globalThis` because the e2e tsconfig has no DOM types.
export function spyOnOscillators() {
  const g = globalThis as unknown as {
    __oscillators: Recorded[];
    AudioContext: { prototype: { createOscillator(): unknown } };
    performance: { now(): number };
  };
  g.__oscillators = [];
  const proto = g.AudioContext.prototype;
  const original = proto.createOscillator;
  proto.createOscillator = function (this: unknown) {
    const osc = original.call(this) as {
      type: string;
      frequency: { value: number };
      start(when?: number): void;
    };
    const start = osc.start.bind(osc);
    osc.start = (when = 0) => {
      g.__oscillators.push({
        frequency: osc.frequency.value,
        type: osc.type,
        when,
        calledAt: g.performance.now(),
      });
      start(when);
    };
    return osc;
  };
}

/** Every oscillator start recorded so far. */
export const recorded = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __oscillators: Recorded[] }).__oscillators);
