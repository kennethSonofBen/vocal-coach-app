import { expect, test } from '@playwright/test';

test('home page shows the Vocal Coach heading', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Vocal Coach X', exact: true }),
  ).toBeVisible();
});
