import { expect, test } from '@playwright/test';
import { recorded, spyOnOscillators } from './oscillatorSpy.ts';

// repeat-a4: 240 BPM (1 s per bar), performed bars 1 2 1 2.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(spyOnOscillators);
  await page.goto('/');
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/repeat-a4.musicxml');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
});

test('loops bar 2 and stops scheduling notes on Pause', async ({ page }) => {
  await page.getByLabel('From bar').fill('2');
  await page.getByLabel('To bar').fill('2');
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByText('Bar 2', { exact: true })).toBeVisible();

  // Poll for ~3 s: the second pass starts, and bar 1 never shows.
  let sawLoop2 = false;
  for (let i = 0; i < 30; i++) {
    expect(await page.getByText('Bar 1', { exact: true }).count()).toBe(0);
    if ((await page.getByText('Loop 2', { exact: true }).count()) > 0) sawLoop2 = true;
    await page.waitForTimeout(100);
  }
  expect(sawLoop2).toBe(true);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  const atPause = (await recorded(page)).length;
  await page.waitForTimeout(2500); // two passes plus gaps
  expect((await recorded(page)).length).toBe(atPause);
});
