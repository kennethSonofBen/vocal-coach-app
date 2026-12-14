import { expect, test, type Page } from '@playwright/test';

interface Recorded {
  frequency: number;
  /** AudioContext time passed to start(). */
  when: number;
  /** performance.now() when start() was called. */
  calledAt: number;
}

// Runs in the page before the app: records every oscillator's frequency and start() call.
// Written against `globalThis` because the e2e tsconfig has no DOM types.
function spyOnOscillators() {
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
      frequency: { value: number };
      start(when?: number): void;
    };
    const start = osc.start.bind(osc);
    osc.start = (when = 0) => {
      g.__oscillators.push({
        frequency: osc.frequency.value,
        when,
        calledAt: g.performance.now(),
      });
      start(when);
    };
    return osc;
  };
}

const recorded = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __oscillators: Recorded[] }).__oscillators);

const near = (values: number[], target: number) => values.some((f) => Math.abs(f - target) < 0.5);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(spyOnOscillators);
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('src/score/fixtures/two-parts.musicxml');
  await page.getByRole('radio', { name: /^Tenor/ }).check();
});

test('plays the Tenor part and ends by itself', async ({ page }) => {
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByText(/^Bar [01]$/)).toBeVisible();
  const frequencies = (await recorded(page)).map((o) => o.frequency);
  expect(near(frequencies, 196.0)).toBe(true); // G3, first Tenor note
  expect(near(frequencies, 392.0)).toBe(false); // G4, Soprano only
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 15_000 });
});

test('Pause stops new notes, Resume starts them again', async ({ page }) => {
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  const atPause = (await recorded(page)).length;
  await page.waitForTimeout(1000);
  expect((await recorded(page)).length).toBe(atPause);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(async () => (await recorded(page)).length).toBeGreaterThan(atPause);
});

test('Stop right after Play returns to Play with no bar shown', async ({ page }) => {
  await page.getByRole('button', { name: 'Play' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByText(/^Bar /)).toHaveCount(0);
});
