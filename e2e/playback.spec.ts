import { expect, test, type Page } from '@playwright/test';

interface Recorded {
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

const recorded = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __oscillators: Recorded[] }).__oscillators);

const near = (values: number[], target: number) => values.some((f) => Math.abs(f - target) < 0.5);
const nearOfType = (oscs: Recorded[], target: number, type: string) =>
  near(
    oscs.filter((o) => o.type === type).map((o) => o.frequency),
    target,
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(spyOnOscillators);
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('src/score/fixtures/two-parts.musicxml');
  const tenor = page.getByRole('radio', { name: /^Tenor/ });
  await expect(tenor).toBeVisible({ timeout: 5000 }); // score loaded
  await tenor.check();
});

test('plays the Tenor part mixed with the Soprano and ends by itself', async ({ page }) => {
  const mix = page.getByRole('group', { name: 'Mix' });
  await expect(mix.getByRole('slider', { name: 'My part' })).toHaveValue('100');
  await expect(mix.getByRole('slider', { name: 'Soprano', exact: true })).toHaveValue('50');
  await expect(mix).toContainText(/Soprano\s*50%/);
  await expect(mix).toContainText('Use headphones so the microphone hears only you.');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByText(/^Bar [01]$/)).toBeVisible();
  const oscs = await recorded(page);
  expect(nearOfType(oscs, 196.0, 'sawtooth')).toBe(true); // G3, first Tenor note (my part)
  expect(nearOfType(oscs, 392.0, 'triangle')).toBe(true); // G4, Soprano accompaniment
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

test('progressive accompaniment fixes the Mix at stage 1 until turned off', async ({ page }) => {
  const soprano = page.getByRole('group', { name: 'Mix' }).getByRole('slider', {
    name: 'Soprano',
    exact: true,
  });
  await page.getByRole('checkbox', { name: 'Progressive accompaniment' }).check();
  await expect(page.getByText('Stage 1 of 5')).toBeVisible();
  await expect(soprano).toHaveValue('0');
  await expect(soprano).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Progressive accompaniment' }).uncheck();
  await expect(soprano).toBeEnabled();
});
