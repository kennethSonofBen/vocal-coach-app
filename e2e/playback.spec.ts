import { expect, test } from '@playwright/test';
import { recorded, spyOnOscillators, type Recorded } from './oscillatorSpy.ts';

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

test('VC-028: "Sing vowels" in the Mix is on, and toggling it mid-run keeps playing in place', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/'); // a fresh page instead of the two-parts score of beforeEach
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/satb-two-staves.musicxml');
  const soprano = page.getByRole('radio', { name: /^Soprano/ });
  await expect(soprano).toBeVisible({ timeout: 5000 });
  await soprano.check();
  await expect(page.locator('.lyrics')).toContainText('Glo ry be to God on high');
  await page.getByLabel('Tempo').fill('50'); // 2 bars at 120 BPM: about 4 s

  const sing = page.getByRole('group', { name: 'Mix' }).getByRole('checkbox', {
    name: 'Sing vowels',
  });
  await expect(sing).toBeVisible();
  await expect(sing).toBeChecked();

  // Page coordinates (viewport box plus scroll), so scrolling the switch into view is no change.
  // A string expression because the e2e tsconfig has no DOM types.
  const boxes = () =>
    page.evaluate(`['.transport', '.mix-grid'].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
    })`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByText('Bar 1', { exact: true })).toBeVisible();
  const before = await boxes();
  await sing.uncheck();
  await expect(sing).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await sing.check();
  await expect(sing).toBeChecked();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  expect(await boxes()).toEqual(before);
  await expect(page.getByText('Bar 2', { exact: true })).toBeVisible({ timeout: 5000 });
  expect(await boxes()).toEqual(before);
  expect(errors).toEqual([]);
});
