import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

// AC e2e 1 (.musicxml) and AC e2e 2 (.mxl with real deflate, made with the zip CLI).
for (const path of ['src/score/fixtures/two-parts.musicxml', 'e2e/fixtures/two-parts.mxl']) {
  test(`lists the parts of ${path} and selects Tenor`, async ({ page }) => {
    await page.getByLabel('Open score').setInputFiles(path);
    await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Soprano/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Tenor/ })).toBeVisible();
    await expect(page.getByText('Pick your part')).toBeVisible();
    await page.getByRole('radio', { name: /^Tenor/ }).check();
    await expect(page.getByText('Selected part: Tenor')).toBeVisible();
  });
}

// AC e2e 3.
test('shows an alert for a plain text file', async ({ page }) => {
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/not-a-score.txt');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('not a valid MusicXML file');
});

test('a bad file after a good one keeps the score, a new good file clears the alert', async ({
  page,
}) => {
  const input = page.getByLabel('Open score');
  await input.setInputFiles('e2e/fixtures/two-parts.mxl');
  await page.getByRole('radio', { name: /^Tenor/ }).check();
  await input.setInputFiles('e2e/fixtures/not-a-score.txt');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Two Parts' })).toBeVisible();
  await input.setInputFiles('src/score/fixtures/two-parts.musicxml');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Pick your part')).toBeVisible();
});
