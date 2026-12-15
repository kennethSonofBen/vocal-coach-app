import { expect, test } from '@playwright/test';

// VC-024: the latency adjustment is saved in the browser.

test('the latency adjustment survives a reload', async ({ page }) => {
  await page.goto('/');
  const load = async () => {
    await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  };
  await load();
  const input = page.getByLabel('Latency adjustment (ms)');
  await expect(input).toHaveValue('0');
  await input.fill('120');
  await page.reload();
  await load();
  await expect(page.getByLabel('Latency adjustment (ms)')).toHaveValue('120');
});
