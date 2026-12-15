import { expect, test } from '@playwright/test';

// VC-021: the dark studio theme and layout. No screenshot baselines; computed styles and
// layout facts only.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('dark theme colours and the heading font', async ({ page }) => {
  const body = page.locator('body');
  await expect(body).toHaveCSS('background-color', 'rgb(15, 18, 32)');
  await expect(body).toHaveCSS('color', 'rgb(232, 234, 242)');
  await expect(page.getByRole('heading', { level: 1, name: 'Vocal Coach' })).toHaveCSS(
    'font-family',
    /^"Space Grotesk"/,
  );
});

test('before loading: the hero and two open cards', async ({ page }) => {
  await expect(page.locator('.hero')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What are you singing today?' })).toBeVisible();
  await expect(page.locator('.open-cards .open-card')).toHaveCount(2);
  await expect(page.locator('.open-card').first()).toBeVisible();
});

test.describe('with four-a4.musicxml loaded', () => {
  test.beforeEach(async ({ page }) => {
    await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  });

  test('practice grid, transport and header chip', async ({ page }) => {
    await expect(page.locator('.hero')).toHaveCount(0);
    await expect(page.locator('.practice')).toBeVisible();
    await expect(page.locator('.transport')).toBeVisible();
    await expect(page.getByRole('banner').locator('.chip')).toBeVisible();
    await expect(page.getByRole('banner').locator('.chip')).toHaveText('Voice');
    await expect(
      page.locator('.practice__side').getByRole('region', { name: 'Scoring' }),
    ).toBeVisible();
  });

  test('the Play button shows a focus ring when focused with the keyboard', async ({ page }) => {
    const play = page.getByRole('button', { name: 'Play' });
    // The latency input precedes Play in the tab order (the progression switch is disabled for
    // a one-part score), so one Tab moves the keyboard focus onto Play.
    await page.getByLabel('Latency adjustment (ms)').focus();
    await page.keyboard.press('Tab');
    await expect(play).toBeFocused();
    await expect(play).not.toHaveCSS('outline-style', 'none');
  });
});

test('no horizontal scrolling at 360px with a part selected', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel('Open score').setInputFiles('e2e/fixtures/four-a4.musicxml');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 5000 });
  const { scrollWidth, innerWidth } = await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { scrollWidth: number } };
      innerWidth: number;
    };
    return { scrollWidth: g.document.documentElement.scrollWidth, innerWidth: g.innerWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});
